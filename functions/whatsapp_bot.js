const crypto = require('crypto');
const { sendErpPdfReports, normalizeReportTypes, isCreditOrReturnSalesRow } = require('./whatsapp_pdf');

const STORAGE_BUCKET = 'durga-sarees.firebasestorage.app';
const GRAPH_VERSION = 'v25.0';
const CATALOG_CACHE_TTL_MS = 60 * 1000;

const DEFAULT_BOT_CONFIG = {
    enabled: true,
    cooldownHours: 6,
    humanPauseMinutes: 30,
    catalogConnected: false,
    reportsFlowId: '',
    categoriesFlowId: '',
    enableProductBrowser: true,
    enableErpReports: true,
    enableGuidedOrders: true,
    welcomeMessage: 'Namaste {{party}} 🙏\nWelcome to *Durga Sarees, Surat*.\nBrowse wholesale designs, check live O/S, Ledger, Sales, LR & Bills, or place orders directly below:',
    productCaptionTemplate: '*{{name}}*\nSKU: {{sku}}\nRate: ₹{{rate}} | Packing: {{packing}}\n{{specs}}\nReady Designs: {{readyCount}}\n\nView all HD designs & order on App:\n{{appLink}}',
    officeAddress: '1st Floor, Durga House, FP 48, Behind Sai Khati Market, Near Water Tank, Umarwada, Ring Road, Surat',
    officeHours: 'Mon–Sat, 10:00 AM – 7:30 PM IST',
    officeLocationUrl: 'https://www.google.com/maps/search/?api=1&query=Durga+House+FP+48+Umarwada+Ring+Road+Surat',
    catalogUrl: 'https://durga-sarees.web.app',
    playStoreUrl: 'https://play.google.com/store/apps/details?id=com.durgasarees.catalog',
    instagramUrl: 'https://www.instagram.com/durgasarees__/'
};

let _productsCache = { ts: 0, all: [], active: [], cats: [], byId: new Map(), byIdLower: new Map(), bySku: new Map() };
let _folderFilesCache = new Map(); // folder -> { ts, files: [{ name, lower, ext }] }

function sanitizeDocId(raw) {
    return String(raw || '').trim().replace(/[/.#$[\]]+/g, '_');
}

async function logWhatsAppSystemError(db, src, msg, phone, plat) {
    try {
        if (!db) return;
        const p10 = getPhone10(phone || '');
        await db.collection('SystemLogs').add({
            ts: Date.now(),
            src: String(src || 'WhatsApp Error').slice(0, 110),
            msg: String(msg || 'Unknown WhatsApp error').slice(0, 1450),
            phone: p10 ? ('+91' + p10) : String(phone || '').slice(0, 20),
            ver: 'cloud-fn',
            role: 'bot',
            name: '',
            plat: String(plat || 'whatsapp-cloud').slice(0, 30)
        });
    } catch (e) { /* non-blocking system log */ }
}

const JPG_FOLDER_MAP_TTL_MS = 20 * 60 * 1000;
const WA_FOLDER_INDEX_TTL_MS = 30 * 60 * 1000;
let _jpgFolderMapCache = { ts: 0, map: null };
let _folderIndexRefreshPromise = null;

const WA_IMAGE_MEDIA_CACHE_TTL_MS = 25 * 24 * 60 * 60 * 1000;
const _waImageMediaCache = new Map(); // cacheKey -> { ts, expiresAtMs, mediaId }

function createWaClickToken(ctx) {
    const secret = String(process.env.WA_APP_SECRET || '').trim();
    if (!secret || !ctx || !ctx.chatId) return '';
    try {
        const payload = {
            c: String(ctx.chatId),
            r: String(ctx.recipientId || ctx.chatId),
            p: String(ctx.phone10 || ''),
            t: String(ctx.tier || 'retail'),
            e: Math.floor(Date.now() / 60000) + 1440
        };
        const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
        const sig = crypto.createHmac('sha256', secret).update(body).digest('base64url').slice(0, 22);
        return `${body}.${sig}`;
    } catch (e) {
        return '';
    }
}

function verifyWaClickToken(token) {
    const secret = String(process.env.WA_APP_SECRET || '').trim();
    const raw = String(token || '').trim();
    if (!secret || !raw || !raw.includes('.')) return null;
    try {
        const dotIdx = raw.lastIndexOf('.');
        const body = raw.slice(0, dotIdx);
        const sig = raw.slice(dotIdx + 1);
        if (!body || !sig) return null;
        const expected = crypto.createHmac('sha256', secret).update(body).digest('base64url').slice(0, 22);
        const sigBuf = Buffer.from(sig, 'utf8');
        const expBuf = Buffer.from(expected, 'utf8');
        if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
        const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
        if (!parsed || !parsed.c || !parsed.e) return null;
        const expEpochMin = Number(parsed.e) || 0;
        if (expEpochMin < Math.floor(Date.now() / 60000)) return null;
        return {
            chatId: String(parsed.c),
            recipientId: String(parsed.r || parsed.c),
            phone10: String(parsed.p || ''),
            tier: String(parsed.t || 'retail'),
            expEpochMin
        };
    } catch (e) {
        return null;
    }
}

function hydrateFolderMapFromCompact(foldersObj) {
    const folderMap = new Map();
    if (!foldersObj || typeof foldersObj !== 'object') return folderMap;
    for (const [k, arr] of Object.entries(foldersObj)) {
        if (!Array.isArray(arr)) continue;
        folderMap.set(
            k,
            arr.map(row => ({
                fullPath: String(row[0] || ''),
                name: String(row[1] || ''),
                updatedMs: Number(row[2]) || 0,
                size: Number(row[3]) || 0,
                priorityRank: Number(row[4]) || 0,
                isWebp: false
            })).filter(it => it.fullPath)
        );
    }
    return folderMap;
}

function serializeFolderMapCompact(folderMap) {
    const compact = {};
    for (const [k, list] of folderMap.entries()) {
        compact[k] = list.map(it => [it.fullPath, it.name, it.updatedMs || 0, it.size || 0, it.priorityRank || 0]);
    }
    return JSON.stringify(compact);
}

async function scanAndPersistFolderMap(admin) {
    const bucket = admin.storage().bucket(STORAGE_BUCKET);
    const [jpgFilesRes, inputFilesRes, zoomFilesRes] = await Promise.all([
        bucket.getFiles({ prefix: 'Jpg/' }).catch(() => [[]]),
        bucket.getFiles({ prefix: 'Input/' }).catch(() => [[]]),
        bucket.getFiles({ prefix: 'Zoom/' }).catch(() => [[]])
    ]);
    const folderMap = new Map();
    const ingestJpgFiles = (files, priorityRank) => {
        for (const f of (files || [])) {
            const fullPath = String(f.name || '');
            if (!/\.(jpe?g|png)$/i.test(fullPath)) continue;
            const lastSlash = fullPath.lastIndexOf('/');
            if (lastSlash <= 0) continue;
            const folderKey = fullPath.slice(0, lastSlash).toLowerCase();
            const name = fullPath.slice(lastSlash + 1);
            const meta = f.metadata || {};
            const updatedMs = Date.parse(meta.updated || meta.timeCreated || '') || 0;
            const size = Number(meta.size) || 0;
            if (!folderMap.has(folderKey)) folderMap.set(folderKey, []);
            folderMap.get(folderKey).push({
                fullPath,
                name,
                updatedMs,
                size,
                priorityRank: priorityRank || 0,
                isWebp: false
            });
        }
    };
    ingestJpgFiles(jpgFilesRes[0], 3);
    ingestJpgFiles(inputFilesRes[0], 2);
    ingestJpgFiles(zoomFilesRes[0], 1);
    const now = Date.now();
    _jpgFolderMapCache = { ts: now, map: folderMap };
    try {
        const foldersJson = serializeFolderMapCompact(folderMap);
        if (foldersJson.length < 900000) {
            await admin.firestore().collection('Settings').doc('WhatsAppFolderIndex').set({
                updatedAtMs: now,
                foldersJson
            }, { merge: true }).catch(() => null);
        }
    } catch (e) { }
    return folderMap;
}

async function getJpgFolderMap(admin, forceRefresh) {
    const now = Date.now();
    if (!forceRefresh && _jpgFolderMapCache.map && (now - _jpgFolderMapCache.ts) < JPG_FOLDER_MAP_TTL_MS) {
        return _jpgFolderMapCache.map;
    }
    if (!forceRefresh) {
        try {
            const idxSnap = await admin.firestore().collection('Settings').doc('WhatsAppFolderIndex').get();
            if (idxSnap.exists) {
                const idxData = idxSnap.data() || {};
                const updatedAtMs = Number(idxData.updatedAtMs) || 0;
                const rawJson = String(idxData.foldersJson || '');
                if (rawJson) {
                    const folderMap = hydrateFolderMapFromCompact(JSON.parse(rawJson));
                    if (folderMap.size > 0) {
                        _jpgFolderMapCache = { ts: updatedAtMs || now, map: folderMap };
                        if ((now - updatedAtMs) >= WA_FOLDER_INDEX_TTL_MS && !_folderIndexRefreshPromise) {
                            _folderIndexRefreshPromise = scanAndPersistFolderMap(admin)
                                .catch(() => null)
                                .finally(() => { _folderIndexRefreshPromise = null; });
                        }
                        return folderMap;
                    }
                }
            }
        } catch (e) { }
    }
    return scanAndPersistFolderMap(admin);
}

function getProductJpgPoolFromMap(p, folderMap) {
    const folders = getProductFolders(p);
    const searchFolders = [...folders.jpgFolders, folders.zoom, folders.grid]
        .filter((v, i, a) => v && a.indexOf(v) === i);
    const jpgPool = [];
    const seenFull = new Set();
    searchFolders.forEach(fld => {
        const list = folderMap.get(String(fld).toLowerCase());
        if (!list) return;
        list.forEach(it => {
            if (!seenFull.has(it.fullPath)) {
                seenFull.add(it.fullPath);
                jpgPool.push(it);
            }
        });
    });
    return jpgPool;
}

function resolveCoverFileObjFromPool(p, jpgPool) {
    if (!Array.isArray(jpgPool) || jpgPool.length === 0) return null;
    const ranked = jpgPool.slice().sort((a, b) => ((b.priorityRank || 0) - (a.priorityRank || 0)) || ((b.updatedMs || 0) - (a.updatedMs || 0)));
    const stemOf = (fname) => String(fname || '').replace(/\.[^/.]+$/, '').trim().toLowerCase();

    let coverObj = null;
    if (p && p.coverDesignId && String(p.coverDesignId).toLowerCase() !== 'none') {
        const covStem = stemOf(p.coverDesignId);
        coverObj = ranked.find(it => stemOf(it.name) === covStem)
            || ranked.find(it => isSameDesign(it.name, p.coverDesignId))
            || null;
    }
    if (!coverObj) {
        coverObj = ranked.find(it => /^cover1?$/i.test(stemOf(it.name))) || null;
    }
    if (!coverObj) {
        const byNewest = jpgPool.slice().sort((a, b) => ((b.updatedMs || 0) - (a.updatedMs || 0)) || ((b.priorityRank || 0) - (a.priorityRank || 0)));
        coverObj = byNewest[0] || ranked[0];
    }
    if (!coverObj || !coverObj.fullPath || /\.webp$/i.test(coverObj.fullPath)) return null;
    return Object.assign({}, coverObj, { url: encodeStorageObjectUrl(coverObj.fullPath) });
}

function resolveCoverFileObjFromMap(p, folderMap) {
    return resolveCoverFileObjFromPool(p, getProductJpgPoolFromMap(p, folderMap));
}

function resolveCoverJpgUrlFromMap(p, folderMap) {
    const hit = resolveCoverFileObjFromMap(p, folderMap);
    return hit ? hit.url : '';
}

function getMediaCacheKeyAndDocId(phoneNumberId, fileObj) {
    const cacheKey = `${phoneNumberId}|${fileObj.fullPath}|${fileObj.updatedMs || 0}`;
    const docId = crypto.createHash('sha1').update(cacheKey).digest('hex');
    return { cacheKey, docId };
}

async function uploadImageFileObjToMetaMedia(admin, fileObj, accessToken, phoneNumberId) {
    if (!fileObj || !fileObj.fullPath || !accessToken || !phoneNumberId) return '';
    if (fileObj.size && fileObj.size > 4.8 * 1024 * 1024) return '';
    try {
        const bucket = admin.storage().bucket(STORAGE_BUCKET);
        const [buf] = await bucket.file(fileObj.fullPath).download();
        if (!buf || buf.length === 0 || buf.length > 4.9 * 1024 * 1024) return '';
        const ext = /\.png$/i.test(fileObj.fullPath) ? 'image/png' : 'image/jpeg';
        const form = new FormData();
        form.append('messaging_product', 'whatsapp');
        form.append('type', ext);
        form.append('file', new Blob([buf], { type: ext }), fileObj.name || 'design.jpg');

        const mediaUrl = `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(phoneNumberId)}/media`;
        const res = await fetch(mediaUrl, {
            method: 'POST',
            headers: { Authorization: `Bearer ${accessToken}` },
            body: form,
            signal: AbortSignal.timeout(15000)
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.id) return '';
        return String(json.id);
    } catch (e) {
        return '';
    }
}

async function ensureImageMediaId(admin, fileObj) {
    const ids = await ensureImagesMediaBatch(admin, [fileObj], 1);
    return ids[0] || '';
}

async function ensureImagesMediaBatch(admin, fileObjs, concurrency = 10) {
    const list = Array.isArray(fileObjs) ? fileObjs : [];
    const out = new Array(list.length).fill('');
    if (list.length === 0) return out;

    const accessToken = String(process.env.WA_ACCESS_TOKEN || '').trim();
    const phoneNumberId = String(process.env.WA_PHONE_NUMBER_ID || '').trim();
    if (!accessToken || !phoneNumberId) return out;

    const now = Date.now();
    const missMap = new Map(); // cacheKey -> { docId, fileObj, indices: [] }

    for (let i = 0; i < list.length; i++) {
        const f = list[i];
        if (!f || !f.fullPath) continue;
        const { cacheKey, docId } = getMediaCacheKeyAndDocId(phoneNumberId, f);
        const cached = _waImageMediaCache.get(cacheKey);
        if (cached && Number(cached.expiresAtMs || (cached.ts + WA_IMAGE_MEDIA_CACHE_TTL_MS)) > now && cached.mediaId) {
            out[i] = cached.mediaId;
            continue;
        }
        let entry = missMap.get(cacheKey);
        if (!entry) {
            entry = { cacheKey, docId, fileObj: f, indices: [] };
            missMap.set(cacheKey, entry);
        }
        entry.indices.push(i);
    }

    if (missMap.size === 0) return out;

    const db = admin.firestore();
    const cacheCol = db.collection('WhatsAppMediaCache');
    const missEntries = Array.from(missMap.values());
    const toUpload = [];

    try {
        for (let off = 0; off < missEntries.length; off += 100) {
            const slice = missEntries.slice(off, off + 100);
            const refs = slice.map(e => cacheCol.doc(e.docId));
            const snaps = await db.getAll(...refs);
            for (let j = 0; j < slice.length; j++) {
                const entry = slice[j];
                const snap = snaps[j];
                const data = snap && snap.exists ? (snap.data() || {}) : null;
                if (data && data.mediaId && Number(data.expiresAtMs || 0) > now) {
                    const mid = String(data.mediaId);
                    if (_waImageMediaCache.size >= 1200) {
                        const oldestKey = _waImageMediaCache.keys().next().value;
                        if (oldestKey) _waImageMediaCache.delete(oldestKey);
                    }
                    _waImageMediaCache.set(entry.cacheKey, { ts: now, expiresAtMs: Number(data.expiresAtMs), mediaId: mid });
                    entry.indices.forEach(idx => { out[idx] = mid; });
                } else {
                    toUpload.push(entry);
                }
            }
        }
    } catch (readErr) {
        missEntries.forEach(e => {
            if (!out[e.indices[0]]) toUpload.push(e);
        });
    }

    if (toUpload.length === 0) return out;

    const uploadedEntries = [];
    let cursor = 0;
    const workerCount = Math.min(Math.max(1, Number(concurrency) || 10), toUpload.length);
    const workers = Array.from({ length: workerCount }, async () => {
        while (cursor < toUpload.length) {
            const entry = toUpload[cursor++];
            const mediaId = await uploadImageFileObjToMetaMedia(admin, entry.fileObj, accessToken, phoneNumberId);
            if (mediaId) {
                const expiresAtMs = Date.now() + WA_IMAGE_MEDIA_CACHE_TTL_MS;
                if (_waImageMediaCache.size >= 1200) {
                    const oldestKey = _waImageMediaCache.keys().next().value;
                    if (oldestKey) _waImageMediaCache.delete(oldestKey);
                }
                _waImageMediaCache.set(entry.cacheKey, { ts: Date.now(), expiresAtMs, mediaId });
                entry.indices.forEach(idx => { out[idx] = mediaId; });
                uploadedEntries.push({
                    docId: entry.docId,
                    cacheKey: entry.cacheKey,
                    fullPath: entry.fileObj.fullPath,
                    mediaId,
                    expiresAtMs,
                    updatedMs: Date.now()
                });
            }
        }
    });
    await Promise.all(workers);

    if (uploadedEntries.length > 0) {
        try {
            for (let off = 0; off < uploadedEntries.length; off += 450) {
                const batch = db.batch();
                uploadedEntries.slice(off, off + 450).forEach(u => {
                    batch.set(cacheCol.doc(u.docId), {
                        cacheKey: u.cacheKey,
                        fullPath: u.fullPath,
                        mediaId: u.mediaId,
                        expiresAtMs: u.expiresAtMs,
                        updatedMs: u.updatedMs
                    }, { merge: true });
                });
                await batch.commit();
            }
        } catch (batchErr) {
            console.warn('WhatsAppMediaCache batch write warn:', batchErr.message);
        }
    }

    return out;
}

function normalizePartyDocId(rawCode) {
    if (!rawCode) return 'UNKNOWN';
    return String(rawCode).trim().toUpperCase()
        .replace(/\//g, '__SLASH__')
        .replace(/\.+$/g, m => '__DOT'.repeat(m.length))
        .replace(/^\.+/g, m => '__DOT'.repeat(m.length))
        .replace(/\./g, '_DOT_')
        .replace(/\s{2,}/g, m => '__SP'.repeat(m.length))
        .replace(/\s/g, '_');
}

function getPhone10(raw) {
    const d = String(raw || '').replace(/\D/g, '');
    return d.length >= 10 ? d.slice(-10) : d;
}

function normPath(raw) {
    if (!raw || String(raw).trim().toLowerCase() === 'none') return '';
    return decodeURIComponent(String(raw)).trim().replace(/\\/g, '/').split('/').filter(Boolean).map(s => s.trim()).join('/');
}

function encodeStorageObjectUrl(objectPath) {
    const clean = String(objectPath || '').replace(/^\/+/, '');
    const enc = clean.split('/').map(encodeURIComponent).join('%2F');
    return `https://firebasestorage.googleapis.com/v0/b/${STORAGE_BUCKET}/o/${enc}?alt=media`;
}

function getProductFolders(p) {
    const grid = normPath(p && p.gridUrl);
    let zoom = normPath(p && p.zoomUrl);
    if (!zoom && grid) {
        zoom = /^Grid\//i.test(grid) ? grid.replace(/^Grid\//i, 'Zoom/') : grid;
    }
    const baseList = [zoom, zoom.replace(/_HD$/i, ''), grid, grid.replace(/_HD$/i, '')]
        .filter((v, i, a) => v && a.indexOf(v) === i);
    const jpgFolders = [];
    const inputFolders = [];
    for (const base of baseList) {
        if (/^Images\//i.test(base)) {
            jpgFolders.push(base.replace(/^Images\//i, 'Jpg/Ready Designs/').replace(/\/(Grid|Zoom)$/i, ''));
            jpgFolders.push(base.replace(/^Images\//i, 'Jpg/').replace(/\/(Grid|Zoom)$/i, ''));
            inputFolders.push(base.replace(/^Images\//i, 'Input/Ready Designs/').replace(/\/(Grid|Zoom)$/i, ''));
            inputFolders.push(base.replace(/^Images\//i, 'Input/').replace(/\/(Grid|Zoom)$/i, ''));
        } else {
            jpgFolders.push(base.replace(/^(Grid|Zoom)\//i, 'Jpg/Ready Designs/'));
            jpgFolders.push(base.replace(/^(Grid|Zoom)\//i, 'Jpg/'));
            jpgFolders.push(base.replace(/^(Grid|Zoom)\//i, 'Jpg/Ready Designs/Ready Designs/'));
            inputFolders.push(base.replace(/^(Grid|Zoom)\//i, 'Input/Ready Designs/'));
            inputFolders.push(base.replace(/^(Grid|Zoom)\//i, 'Input/'));
            inputFolders.push(base.replace(/^(Grid|Zoom)\//i, 'Input/Ready Designs/Ready Designs/'));
        }
    }
    const dedup = arr => arr.filter((v, i, a) => v && a.indexOf(v) === i);
    const jpgCandidates = dedup([].concat(jpgFolders, inputFolders));
    return {
        grid,
        zoom,
        jpgFolders: jpgCandidates,
        mediaFolders: dedup([].concat(jpgCandidates, [zoom, grid]))
    };
}

function isProductOutOfStock(p) {
    if (!p) return true;
    if (Number(p.totalStock) === 0) return true;
    if (p.stock && Number(p.stock.FULLY_PACKED) === 1) return true;
    return false;
}

function parseReadyDesigns(readyStr) {
    if (!readyStr || typeof readyStr !== 'string') return [];
    const str = readyStr.trim();
    if (!str) return [];
    if (str.includes('GMT') || str.includes('India Standard Time')) {
        const d = new Date(str);
        if (!isNaN(d.getTime())) {
            const nums = [d.getDate(), d.getMonth() + 1];
            const sy = d.getFullYear() % 100;
            if (d.getFullYear() < 2020 && sy > 0 && sy < 50) nums.push(sy);
            return Array.from(new Set(nums)).sort((a, b) => a - b).map(n => String(n).padStart(2, '0'));
        }
    }
    return str.split(',').map(s => s.trim().replace(/\.[^/.]+$/, '')).filter(Boolean);
}

function getReadyDesignNames(p) {
    if (!p) return [];
    const out = [];
    if (p.stock && typeof p.stock === 'object') {
        Object.keys(p.stock).forEach(k => {
            if (k !== 'DIRECT' && k !== 'FULLY_PACKED' && !/^cover\d*$/i.test(k) && Number(p.stock[k]) > 0) {
                out.push(String(k).trim());
            }
        });
    }
    if (out.length === 0 && p.ready) {
        parseReadyDesigns(p.ready).forEach(k => {
            if (k !== 'DIRECT' && k !== 'FULLY_PACKED' && !/^cover\d*$/i.test(k)) out.push(k);
        });
    }
    return Array.from(new Set(out));
}

function isSameDesign(a, b) {
    if (!a || !b) return false;
    const c1 = String(a).replace(/\.[^/.]+$/, '').trim().toLowerCase();
    const c2 = String(b).replace(/\.[^/.]+$/, '').trim().toLowerCase();
    if (c1 === c2) return true;
    const isCov1 = /^cover\d*$/i.test(c1);
    const isCov2 = /^cover\d*$/i.test(c2);
    if (isCov1 || isCov2) {
        return (c1 === 'cover' || c1 === 'cover1') && (c2 === 'cover' || c2 === 'cover1');
    }
    const n1 = parseInt(c1.replace(/\D/g, ''), 10);
    const n2 = parseInt(c2.replace(/\D/g, ''), 10);
    return !isNaN(n1) && !isNaN(n2) && n1 === n2;
}

async function listFolderFiles(admin, folderPath) {
    if (!folderPath) return [];
    const now = Date.now();
    const cached = _folderFilesCache.get(folderPath);
    if (cached && (now - cached.ts) < CATALOG_CACHE_TTL_MS) return cached.files;

    try {
        const bucket = admin.storage().bucket(STORAGE_BUCKET);
        const prefix = folderPath.replace(/\/+$/, '') + '/';
        const [files] = await bucket.getFiles({ prefix, maxResults: 80 });
        const list = (files || [])
            .map(f => {
                const name = String(f.name || '').split('/').pop();
                if (!/\.(jpe?g|png|webp)$/i.test(name)) return null;
                const meta = f.metadata || {};
                const updatedMs = Date.parse(meta.updated || meta.timeCreated || '') || 0;
                const size = Number(meta.size) || 0;
                return {
                    fullPath: f.name,
                    name,
                    lower: name.toLowerCase(),
                    updatedMs,
                    size,
                    isWebp: /\.webp$/i.test(name)
                };
            })
            .filter(Boolean);
        _folderFilesCache.set(folderPath, { ts: now, files: list });
        return list;
    } catch (err) {
        console.warn('Storage folder list warning:', folderPath, err.message);
        return [];
    }
}

async function resolveProductMedia(admin, p, preferJpgOnlyForWa) {
    const folders = getProductFolders(p);
    const allFiles = [];

    // Check Jpg/ folders sequentially starting with Jpg/Ready Designs/... and stop on first match
    const primaryJpg = folders.jpgFolders.filter(f => /^Jpg\//i.test(f));
    const fallbackFolders = [
        ...folders.jpgFolders.filter(f => !/^Jpg\//i.test(f)),
        folders.zoom,
        folders.grid
    ].filter((v, i, a) => v && a.indexOf(v) === i);

    const hasUsable = list => list.some(it => (preferJpgOnlyForWa ? !it.isWebp : true));

    for (const fld of primaryJpg) {
        const list = await listFolderFiles(admin, fld);
        if (list.length > 0 && hasUsable(list)) {
            allFiles.push(...list);
            break;
        }
    }
    if (allFiles.length === 0) {
        for (const fld of fallbackFolders) {
            const list = await listFolderFiles(admin, fld);
            if (list.length > 0 && hasUsable(list)) {
                allFiles.push(...list);
                break;
            }
        }
    }

    const pickBestForTarget = (designName) => {
        const jpgMatch = allFiles.find(it => !it.isWebp && isSameDesign(it.name, designName));
        if (jpgMatch) return jpgMatch.fullPath;
        if (!preferJpgOnlyForWa) {
            const anyMatch = allFiles.find(it => isSameDesign(it.name, designName));
            if (anyMatch) return anyMatch.fullPath;
        }
        return '';
    };

    const nonWebpAll = allFiles.filter(it => !it.isWebp);
    const pool = nonWebpAll.length > 0 ? nonWebpAll : (preferJpgOnlyForWa ? [] : allFiles);

    let coverPath = '';
    if (p.coverDesignId && String(p.coverDesignId).toLowerCase() !== 'none') {
        coverPath = pickBestForTarget(p.coverDesignId);
    }
    if (!coverPath) coverPath = pickBestForTarget('cover');
    if (!coverPath) coverPath = pickBestForTarget('cover1');
    if (!coverPath && pool.length > 0) coverPath = pool[0].fullPath;

    // Deterministic fallback URL when bucket scan misses or folder only has standard files
    if (!coverPath && !preferJpgOnlyForWa) {
        const fbFolder = folders.zoom || folders.grid;
        const fbFile = p.coverDesignId && String(p.coverDesignId).toLowerCase() !== 'none'
            ? (String(p.coverDesignId).includes('.') ? p.coverDesignId : `${p.coverDesignId}.webp`)
            : 'cover.webp';
        if (fbFolder) coverPath = `${fbFolder}/${fbFile}`;
    }

    const readyNames = getReadyDesignNames(p);
    const designs = [];
    for (const dName of readyNames) {
        let dPath = pickBestForTarget(dName);
        if (!dPath && !preferJpgOnlyForWa) {
            const fbFolder = folders.zoom || folders.grid;
            if (fbFolder) dPath = `${fbFolder}/${String(dName).includes('.') ? dName : dName + '.webp'}`;
        }
        if (dPath) {
            designs.push({ name: dName, url: encodeStorageObjectUrl(dPath), fullPath: dPath });
        }
    }

    if (designs.length === 0 && pool.length > 0) {
        pool.filter(it => !/^cover\d*\./i.test(it.name)).slice(0, 20).forEach(it => {
            designs.push({
                name: it.name.replace(/\.[^/.]+$/, ''),
                url: encodeStorageObjectUrl(it.fullPath),
                fullPath: it.fullPath
            });
        });
    }

    return {
        coverUrl: coverPath ? encodeStorageObjectUrl(coverPath) : '',
        designs
    };
}

function parseProdTimestampMs(v) {
    if (!v) return 0;
    if (typeof v === 'number') return v;
    if (typeof v.toMillis === 'function') return v.toMillis();
    if (v._seconds) return v._seconds * 1000;
    const t = Date.parse(String(v));
    return Number.isNaN(t) ? 0 : t;
}

async function getProductsCatalog(db, forceRefresh) {
    const now = Date.now();
    if (!forceRefresh && _productsCache.all.length > 0 && (now - _productsCache.ts) < CATALOG_CACHE_TTL_MS) {
        return _productsCache;
    }
    const snap = await db.collection('Products').get();
    const all = [];
    const active = [];
    const byId = new Map();
    const byIdLower = new Map();
    const bySku = new Map();
    const catMap = new Map();

    snap.forEach(doc => {
        const d = doc.data() || {};
        const docUpMs = doc.updateTime && typeof doc.updateTime.toMillis === 'function' ? doc.updateTime.toMillis() : 0;
        const updatedMs = Math.max(docUpMs, parseProdTimestampMs(d.latestImageAddedAt), parseProdTimestampMs(d.updateTime), parseProdTimestampMs(d.updatedAt));
        const prod = Object.assign({ docId: doc.id, updatedMs }, d);
        all.push(prod);
        byId.set(doc.id, prod);
        byIdLower.set(String(doc.id).toLowerCase(), prod);
        const skuUpper = String(d.sku || '').trim().toUpperCase();
        if (skuUpper) bySku.set(skuUpper, prod);

        if (!isProductOutOfStock(prod) && String(d.name || '').trim()) {
            active.push(prod);
            const catName = String(d.cat || 'Sarees').trim() || 'Sarees';
            if (!catMap.has(catName)) catMap.set(catName, []);
            catMap.get(catName).push(prod);
        }
    });

    const sortByLatest = (a, b) => (b.updatedMs - a.updatedMs) || String(a.name || '').localeCompare(String(b.name || ''));
    active.sort(sortByLatest);
    const cats = Array.from(catMap.entries())
        .map(([name, items]) => ({
            name,
            items: items.slice().sort(sortByLatest)
        }))
        .sort((a, b) => a.name.localeCompare(b.name));

    _productsCache = { ts: now, all, active, cats, byId, byIdLower, bySku };
    return _productsCache;
}

function findProductInCatalog(catalog, rawId) {
    const id = String(rawId || '').trim();
    if (!id || !catalog) return null;
    return catalog.byId.get(id)
        || (catalog.byIdLower && catalog.byIdLower.get(id.toLowerCase()))
        || catalog.bySku.get(id.toUpperCase())
        || null;
}

let _prewarmPromise = null;
function prewarmBotCaches(db, admin) {
    if (_prewarmPromise) return _prewarmPromise;
    const now = Date.now();
    const tasks = [];
    if (!_productsCache.all.length || (now - _productsCache.ts) >= (CATALOG_CACHE_TTL_MS - 15000)) {
        tasks.push(getProductsCatalog(db, false).catch(() => null));
    }
    if (!_jpgFolderMapCache.map || (now - _jpgFolderMapCache.ts) >= (JPG_FOLDER_MAP_TTL_MS - 60000)) {
        tasks.push(getJpgFolderMap(admin, false).catch(() => null));
    }
    if (!_botConfigCache.cfg) {
        tasks.push(getBotConfig(db).catch(() => null));
    }
    if (tasks.length === 0) return Promise.resolve();
    _prewarmPromise = Promise.all(tasks).finally(() => { _prewarmPromise = null; });
    return _prewarmPromise;
}

async function resolveCustomerTier(db, phone10, opts) {
    const resolvedPartyCode = String((opts && opts.resolvedPartyCode) || '').trim();
    const hasVerifiedArr = Array.isArray(opts && opts.verifiedAccounts);
    const hasVerifiedAccounts = hasVerifiedArr && opts.verifiedAccounts.length > 0;
    if (!phone10 || phone10.length !== 10) {
        return (hasVerifiedAccounts || resolvedPartyCode) ? 'b2b' : 'retail';
    }
    try {
        const e164 = `+91${phone10}`;
        const [u1, u2, dirSnap] = await Promise.all([
            db.collection('Users').doc(e164).get().catch(() => null),
            db.collection('Users').doc(phone10).get().catch(() => null),
            hasVerifiedArr ? Promise.resolve(null) : db.collection('PhoneDirectory').doc(phone10).get().catch(() => null)
        ]);
        const d = (u1 && u1.exists ? u1.data() : null) || (u2 && u2.exists ? u2.data() : null);
        if (d) {
            const roleStr = String(d.role || '').trim().toLowerCase();
            const isApproved = Boolean(
                d.isApproved === true ||
                d.approvalStatus === 'approved' ||
                d.isAdmin === true ||
                d.isSuperAdmin === true ||
                d.isStaff === true ||
                d.isAgent === true ||
                ['admin', 'superadmin', 'staff', 'agent'].includes(roleStr)
            );
            if (isApproved) {
                const tier = String(d.pricingTier || '').trim().toLowerCase();
                if (tier === 'super_b2b' || tier === 'b2b' || tier === 'retail') return tier;
                if (d.isAgent === true || d.isAdmin === true || d.isSuperAdmin === true || d.isStaff === true || ['admin', 'superadmin', 'staff', 'agent'].includes(roleStr)) {
                    return 'b2b';
                }
            }
        }
        const dirData = dirSnap && dirSnap.exists ? (dirSnap.data() || {}) : null;
        const hasDirMatch = Boolean(
            dirData && (
                dirData.partyCode ||
                (Array.isArray(dirData.matchedAccounts) && dirData.matchedAccounts.length > 0) ||
                dirData.matchedAccountsJson
            )
        );
        if (hasVerifiedAccounts || resolvedPartyCode || hasDirMatch) {
            return 'b2b';
        }
        return 'retail';
    } catch (e) {
        return (hasVerifiedAccounts || resolvedPartyCode) ? 'b2b' : 'retail';
    }
}

function getTierPriceForProduct(p, tier) {
    const retail = Number(p && p.price) || 0;
    const b2b = Number(p && p.b2bPrice) || 0;
    const superB2b = Number(p && p.superB2bPrice) || 0;
    if (tier === 'super_b2b') return superB2b > 0 ? superB2b : (b2b > 0 ? b2b : retail);
    if (tier === 'b2b') return b2b > 0 ? b2b : retail;
    return retail;
}

const BOT_CONFIG_CACHE_TTL_MS = 15 * 1000;
let _botConfigCache = { ts: 0, cfg: null };

async function getBotConfig(db) {
    const now = Date.now();
    if (_botConfigCache.cfg && (now - _botConfigCache.ts) < BOT_CONFIG_CACHE_TTL_MS) {
        return _botConfigCache.cfg;
    }
    try {
        const snap = await db.collection('Settings').doc('WhatsAppBot').get();
        const cfg = snap.exists
            ? Object.assign({}, DEFAULT_BOT_CONFIG, snap.data() || {})
            : Object.assign({}, DEFAULT_BOT_CONFIG);
        _botConfigCache = { ts: now, cfg };
        return cfg;
    } catch (err) {
        console.warn('Settings/WhatsAppBot read warning:', err.message);
        return _botConfigCache.cfg || Object.assign({}, DEFAULT_BOT_CONFIG);
    }
}

function buildProductSpecsLine(p) {
    const fields = [
        ['Fabric', p.fabric],
        ['Work', p.work],
        ['Jari', p.jari],
        ['Border', p.border],
        ['Pallu', p.pallu],
        ['Blouse', p.blouse],
        ['Cut', p.cut]
    ];
    return fields
        .filter(([, val]) => val !== undefined && val !== null && String(val).trim() !== '' && String(val).trim() !== '-')
        .map(([lbl, val]) => `${lbl}: ${String(val).trim()}`)
        .join(' | ');
}

function buildAppShareStyleProductMessage(p, tier, readyCount, appLink, opts) {
    const hideLink = Boolean(opts && opts.hideLink);
    const lines = [`*${String(p.name || p.docId)}*`, ''];
    if (readyCount > 0) lines.push(`Designs : *${readyCount}*`);
    if (p.mult) {
        lines.push(`Colours : ${p.mult} Selected Colour Matching`, '');
    }
    const fabJari = [p.fabric, p.jari].filter(v => v && v !== 'None' && v !== '-');
    if (fabJari.length > 0) lines.push(`Fabric : ${fabJari.join(' & ')}`, '');
    const optFields = [
        ['Work', p.work],
        ['Border', p.border],
        ['Blouse', p.blouse],
        ['Pallu', p.pallu],
        ['Cut', p.cut]
    ];
    optFields.forEach(([lbl, v]) => {
        if (v && v !== 'None' && v !== '-') lines.push(`${lbl} : ${String(v).trim()}`, '');
    });
    if (!hideLink && appLink) {
        lines.push('Check Live Designs & Stock here', appLink, '');
    }
    const rate = getTierPriceForProduct(p, tier);
    const priceLabel = (tier === 'b2b' || tier === 'super_b2b') ? 'Rate' : 'Price';
    lines.push(priceLabel);
    const rp = [];
    if (rate > 0) rp.push(`${rate}/-`);
    if (p.packing && p.packing !== 'None' && p.packing !== '-') rp.push(p.packing);
    if (rp.length > 0) lines.push(`*${rp.join(' ')}*`);
    lines.push('', '**Limited Stock', '', 'Thank You,', '*Durga Sarees, Surat*');
    return lines.join('\n').replace(/\n{3,}/g, '\n\n').slice(0, 1020);
}

function formatProductCaption(botCfg, p, tier, readyCount, opts) {
    const hideLink = Boolean(opts && opts.hideLink);
    const baseApp = String((botCfg && botCfg.catalogUrl) || 'https://durga-sarees.web.app').replace(/\/+$/, '');
    const appLink = hideLink ? '' : `${baseApp}/?pid=${encodeURIComponent(p.docId)}`;
    const tpl = String((botCfg && botCfg.productCaptionTemplate) || DEFAULT_BOT_CONFIG.productCaptionTemplate);
    if (!tpl || tpl.trim() === DEFAULT_BOT_CONFIG.productCaptionTemplate.trim()) {
        return buildAppShareStyleProductMessage(p, tier, readyCount, appLink, { hideLink });
    }

    const rate = getTierPriceForProduct(p, tier);
    const specs = buildProductSpecsLine(p);
    const vars = {
        name: String(p.name || p.docId),
        sku: String(p.sku || '—'),
        rate: rate > 0 ? rate.toLocaleString('en-IN') : 'On Request',
        packing: String(p.packing || 'Standard'),
        specs: specs || 'Wholesale Quality',
        readyCount: String(readyCount || 0),
        appLink
    };

    let out = tpl.replace(/\{\{(\w+)\}\}/g, (_, k) => (vars[k] !== undefined ? vars[k] : ''));
    if (hideLink) {
        out = out.replace(/View all HD designs.*$/gim, '').replace(/Check Live Designs.*$/gim, '');
    }
    out = out.replace(/\n{3,}/g, '\n\n').trim();
    return out.slice(0, 1020);
}

function calcLiveOverdueDaysFromBill(o) {
    const dt = (o && (o.dt || (Array.isArray(o) ? o[0] : ''))) || '';
    if (dt) {
        const t = new Date(dt).getTime();
        if (!isNaN(t)) return Math.max(0, Math.floor((Date.now() - t) / 86400000));
    }
    return parseInt((o && (o.du !== undefined ? o.du : (o.days !== undefined ? o.days : (Array.isArray(o) ? o[7] : 0)))) || 0, 10) || 0;
}

function makeOrderId() {
    const ist = new Date(Date.now() + 19800000);
    const yy = String(ist.getUTCFullYear()).slice(-2);
    const mm = String(ist.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(ist.getUTCDate()).padStart(2, '0');
    const rand = crypto.randomBytes(2).toString('hex').toUpperCase();
    return `WA-${yy}${mm}${dd}-${rand}`;
}

async function sendSuperAdminOrderAlert(admin, title, body, dataObj) {
    try {
        await admin.messaging().send({
            topic: 'super_admin_alerts',
            notification: { title, body },
            data: Object.assign({ type: 'whatsapp_order' }, dataObj || {}),
            android: {
                priority: 'high',
                notification: { channelId: 'ds_new_user_channel', sound: 'default' }
            }
        });
    } catch (err) {
        console.warn('Order FCM alert warning:', err.message);
    }
}

async function sendBotMessageAndLog(ctx, apiPayload, summaryText, msgType, extraChatFields, extraMsgFields) {
    const { db, admin, http, chatId, phone10, waId, bsuid } = ctx;
    const accessToken = String(process.env.WA_ACCESS_TOKEN || '').trim();
    const phoneNumberId = String(process.env.WA_PHONE_NUMBER_ID || '').trim();
    if (!accessToken || !phoneNumberId) return null;

    const graphUrl = `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(phoneNumberId)}/messages`;
    const metaRes = await http.post(graphUrl, apiPayload, {
        headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json'
        },
        timeout: 15000
    });

    const metaData = metaRes.data || {};
    const wamid = String(
        (metaData.messages && metaData.messages[0] && metaData.messages[0].id) ||
        `bot_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
    );
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    const chatRef = db.collection('WhatsAppChats').doc(chatId);
    const msgDoc = Object.assign({
        wamid,
        direction: 'outbound',
        type: msgType,
        text: summaryText,
        body: summaryText,
        to: String(apiPayload.to || ''),
        phone10: phone10 || '',
        staffName: 'Durga Bot',
        isBot: true,
        status: 'sent',
        sentAtMs: nowMs,
        sentAt: nowIso,
        timestampMs: nowMs,
        timestamp: nowIso,
        createdAt: admin.firestore.FieldValue.serverTimestamp()
    }, extraMsgFields || {});

    const chatPatch = Object.assign({
        phone10: phone10 || '',
        waId: waId || '',
        lastMessage: summaryText.slice(0, 500),
        lastMessageAt: nowIso,
        lastMessageMs: nowMs,
        lastOutboundAt: nowIso,
        lastDirection: 'outbound',
        lastStaffName: 'Durga Bot',
        lastBotReplyAtMs: nowMs,
        lastBotError: '',
        updatedAt: admin.firestore.FieldValue.serverTimestamp()
    }, extraChatFields || {});
    if (bsuid) chatPatch.bsuid = bsuid;

    await Promise.all([
        chatRef.collection('messages').doc(sanitizeDocId(wamid)).set(msgDoc, { merge: true }),
        chatRef.set(chatPatch, { merge: true })
    ]);
    return wamid;
}

async function sendTextBotReply(ctx, text, previewUrl, extraChatFields) {
    return sendBotMessageAndLog(
        ctx,
        {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: ctx.recipientId,
            type: 'text',
            text: { preview_url: Boolean(previewUrl), body: text }
        },
        text,
        'text',
        extraChatFields,
        null
    );
}

async function sendButtonBotReply(ctx, bodyText, buttons, footerText) {
    const cleanBtns = buttons.slice(0, 3).map(b => ({
        type: 'reply',
        reply: { id: String(b.id), title: String(b.title).slice(0, 20) }
    }));
    const rawBody = String(bodyText || 'Choose an option:');
    const safeBody = rawBody.length > 1024 ? `${rawBody.slice(0, 1020)}...` : rawBody;
    const interactive = {
        type: 'button',
        body: { text: safeBody },
        action: { buttons: cleanBtns }
    };
    if (footerText) interactive.footer = { text: String(footerText).slice(0, 60) };
    return sendBotMessageAndLog(
        ctx,
        {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: ctx.recipientId,
            type: 'interactive',
            interactive
        },
        safeBody,
        'interactive',
        null,
        null
    );
}

async function sendProductOrderCta(ctx, p, customBodyText, footerText, sendOpts) {
    const { db, admin, http, chatId, phone10, waId, bsuid } = ctx;
    const baseAppUrl = String((ctx.botCfg && ctx.botCfg.catalogUrl) || DEFAULT_BOT_CONFIG.catalogUrl).replace(/\/+$/, '');
    const orderUrl = `${baseAppUrl}/?pid=${encodeURIComponent(p.docId)}`;
    const rawBody = String(customBodyText || `*${String(p.name || p.docId)}*`).trim();
    const safeBody = rawBody.length > 1024 ? `${rawBody.slice(0, 1020)}...` : rawBody;
    const interactive = {
        type: 'cta_url',
        body: { text: safeBody },
        action: {
            name: 'cta_url',
            parameters: {
                display_text: '🛒 Order Now',
                url: orderUrl
            }
        }
    };
    if (footerText) interactive.footer = { text: String(footerText).slice(0, 60) };
    const apiPayload = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: ctx.recipientId,
        type: 'interactive',
        interactive
    };
    if (sendOpts && sendOpts.skipFirestoreLog) {
        const accessToken = String(process.env.WA_ACCESS_TOKEN || '').trim();
        const phoneNumberId = String(process.env.WA_PHONE_NUMBER_ID || '').trim();
        if (!accessToken || !phoneNumberId) return null;
        const graphUrl = `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(phoneNumberId)}/messages`;
        try {
            const metaRes = await http.post(graphUrl, apiPayload, {
                headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
                timeout: 15000
            });
            const metaData = metaRes.data || {};
            const wamid = String((metaData.messages && metaData.messages[0] && metaData.messages[0].id) || `bot_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
            const nowMs = Date.now();
            const nowIso = new Date(nowMs).toISOString();
            const msgDoc = {
                wamid, direction: 'outbound', type: 'interactive', text: safeBody, body: safeBody,
                to: String(apiPayload.to || ''), phone10: phone10 || '', staffName: 'Durga Bot',
                isBot: true, status: 'sent', sentAtMs: nowMs, sentAt: nowIso, timestampMs: nowMs, timestamp: nowIso,
                createdAt: admin.firestore.FieldValue.serverTimestamp()
            };
            return { wamid, msgDoc, summaryText: safeBody, nowMs, nowIso };
        } catch (ctaErr) {
            console.warn('Product CTA URL fallback to text:', ctaErr.message);
            logWhatsAppSystemError(db, 'WhatsApp Product CTA Fallback', `${p.name || p.docId}: ${ctaErr.message}`, phone10, 'whatsapp-bot');
            const fallbackBody = safeBody.includes(orderUrl) ? safeBody : `${safeBody}\n\n🛒 Order Now: ${orderUrl}`;
            const txtRes = await http.post(graphUrl, {
                messaging_product: 'whatsapp', recipient_type: 'individual', to: ctx.recipientId,
                type: 'text', text: { preview_url: true, body: fallbackBody }
            }, {
                headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
                timeout: 15000
            });
            const metaData = txtRes.data || {};
            const wamid = String((metaData.messages && metaData.messages[0] && metaData.messages[0].id) || `bot_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
            const nowMs = Date.now();
            const nowIso = new Date(nowMs).toISOString();
            const msgDoc = {
                wamid, direction: 'outbound', type: 'text', text: fallbackBody, body: fallbackBody,
                to: String(ctx.recipientId || ''), phone10: phone10 || '', staffName: 'Durga Bot',
                isBot: true, status: 'sent', sentAtMs: nowMs, sentAt: nowIso, timestampMs: nowMs, timestamp: nowIso,
                createdAt: admin.firestore.FieldValue.serverTimestamp()
            };
            return { wamid, msgDoc, summaryText: fallbackBody, nowMs, nowIso };
        }
    }
    try {
        return await sendBotMessageAndLog(
            ctx,
            apiPayload,
            safeBody,
            'interactive',
            null,
            null
        );
    } catch (ctaErr) {
        console.warn('Product CTA URL fallback to text:', ctaErr.message);
        logWhatsAppSystemError(db, 'WhatsApp Product CTA Fallback', `${p.name || p.docId}: ${ctaErr.message}`, phone10, 'whatsapp-bot');
        const fallbackBody = safeBody.includes(orderUrl) ? safeBody : `${safeBody}\n\n🛒 Order Now: ${orderUrl}`;
        return sendTextBotReply(ctx, fallbackBody, true);
    }
}

async function sendListBotReply(ctx, headerTitle, bodyText, footerText, buttonLabel, sectionTitle, rows, extraChatFields) {
    const cleanRows = rows.slice(0, 10).map(r => {
        const obj = { id: String(r.id).slice(0, 200), title: String(r.title).slice(0, 24) };
        if (r.description) obj.description = String(r.description).slice(0, 72);
        return obj;
    });
    const rawBody = String(bodyText || 'Choose an option:');
    const safeBody = rawBody.length > 1024 ? `${rawBody.slice(0, 1020)}...` : rawBody;
    const interactive = {
        type: 'list',
        body: { text: safeBody },
        action: {
            button: String(buttonLabel || 'Select').slice(0, 20),
            sections: [{ title: String(sectionTitle || 'Options').slice(0, 24), rows: cleanRows }]
        }
    };
    if (headerTitle) interactive.header = { type: 'text', text: String(headerTitle).slice(0, 60) };
    if (footerText) interactive.footer = { text: String(footerText).slice(0, 60) };

    return sendBotMessageAndLog(
        ctx,
        {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: ctx.recipientId,
            type: 'interactive',
            interactive
        },
        `[Menu] ${String(bodyText).replace(/\n+/g, ' ').slice(0, 200)}`,
        'interactive',
        extraChatFields,
        null
    );
}

async function sendMainMenu(ctx) {
    const { botCfg, resolvedPartyName } = ctx;
    const partyTag = resolvedPartyName ? `*${resolvedPartyName}*` : '';
    const tpl = String(botCfg.welcomeMessage || DEFAULT_BOT_CONFIG.welcomeMessage);
    const bodyText = tpl
        .replace(/\{\{party\}\}/g, partyTag)
        .replace(/Namaste\s+🙏/g, 'Namaste 🙏')
        .trim();

    const rows = [];
    if (botCfg.enableProductBrowser !== false) {
        rows.push({ id: 'menu_categories', title: '🛍️ Browse Catalog', description: 'Swipe ready saree collections, rates & designs' });
    }
    if (botCfg.enableErpReports !== false) {
        rows.push({ id: 'menu_reports', title: '📊 My Reports & Bills', description: 'Live O/S, Ledger, Finish Sales, LR & Bills' });
    }
    rows.push({ id: 'menu_office', title: '📍 Office & Support', description: 'Surat office location, timings & support' });

    return sendListBotReply(
        ctx,
        'Durga Sarees Self-Service',
        bodyText,
        'Type reports / os / ledger / bill / catalog or design name anytime',
        'Choose Option',
        'Durga Sarees Menu',
        rows,
        { lastBotMenuAtMs: Date.now() }
    );
}

async function sendOfficeSupportReply(ctx) {
    const { botCfg } = ctx;
    const lines = [
        '📍 *Durga Sarees — Office & Support*',
        '',
        `*Address:* ${botCfg.officeAddress}`,
        `*Hours:* ${botCfg.officeHours}`
    ];
    if (botCfg.officeLocationUrl) lines.push('', `📍 *Google Maps Location:*\n${botCfg.officeLocationUrl}`);
    if (botCfg.playStoreUrl) lines.push('', `📱 *Play Store App:*\n${botCfg.playStoreUrl}`);
    if (botCfg.catalogUrl) lines.push('', `🌐 *Web Catalog:*\n${botCfg.catalogUrl}`);
    if (botCfg.instagramUrl) lines.push('', `📸 *Instagram:*\n${botCfg.instagramUrl}`);
    lines.push('', 'Our team will assist you shortly. Type *menu* anytime.');
    return sendTextBotReply(ctx, lines.join('\n'), true);
}

async function sendCategoriesFlow(ctx) {
    const catalog = await getProductsCatalog(ctx.db, false);
    if (catalog.cats.length === 0) {
        return sendTextBotReply(ctx, 'No active in-stock categories found right now. Visit: ' + ctx.botCfg.catalogUrl, true);
    }
    const flowId = String((ctx.botCfg && ctx.botCfg.categoriesFlowId) || '').trim();
    const mapCatItem = (c) => ({
        id: String(c.name).slice(0, 200),
        title: String(c.name).slice(0, 30),
        description: `${c.items.length} ready catalog${c.items.length > 1 ? 's' : ''}`
    });
    const categories = catalog.cats.slice(0, 20).map(mapCatItem);
    const hasMore = catalog.cats.length > 20;
    const categoriesMore = hasMore
        ? catalog.cats.slice(20, 40).map(mapCatItem)
        : [{ id: '__none__', title: 'None' }];

    const payload = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: ctx.recipientId,
        type: 'interactive',
        interactive: {
            type: 'flow',
            header: { type: 'text', text: 'Durga Sarees Catalog' },
            body: {
                text: '🛍️ *Browse Saree Collections*\nTap *Select Categories* below to tick 1 or more categories and swipe ready catalogs:'
            },
            footer: { text: 'Swipe HD Carousels' },
            action: {
                name: 'flow',
                parameters: {
                    flow_message_version: '3',
                    flow_token: `cat_pick_${ctx.chatId}_${Date.now()}`,
                    flow_id: flowId,
                    flow_cta: 'Select Categories',
                    flow_action: 'navigate',
                    flow_action_payload: {
                        screen: 'SELECT_CATEGORIES',
                        data: {
                            categories,
                            has_more: hasMore,
                            categories_more: categoriesMore
                        }
                    }
                }
            }
        }
    };
    return sendBotMessageAndLog(
        ctx,
        payload,
        `[Flow: Select Catalog Categories (${catalog.cats.length})]`,
        'interactive',
        null,
        null
    );
}

async function sendCategoriesPage(ctx, pageNum) {
    const page = Math.max(0, Number(pageNum) || 0);
    const flowId = String((ctx.botCfg && ctx.botCfg.categoriesFlowId) || '').trim();
    if (flowId && page === 0) {
        try {
            return await sendCategoriesFlow(ctx);
        } catch (flowErr) {
            console.warn('Categories Flow failed, falling back to list:', flowErr.message);
            logWhatsAppSystemError(ctx.db, 'WhatsApp Categories Flow Fallback', flowErr.message, ctx.phone10, 'whatsapp-bot');
        }
    }
    const catalog = await getProductsCatalog(ctx.db, false);
    if (catalog.cats.length === 0) {
        return sendTextBotReply(ctx, 'No active in-stock categories found right now. Visit: ' + ctx.botCfg.catalogUrl, true);
    }
    const perPage = 8;
    const start = page * perPage;
    const slice = catalog.cats.slice(start, start + perPage);
    if (slice.length === 0) return sendCategoriesPage(ctx, 0);

    const rows = [
        {
            id: 'cat_multi_open:0',
            title: '☑️ Select Multiple Cats',
            description: 'Tick 2+ categories & browse latest designs together'
        }
    ];
    slice.forEach((c, idx) => {
        rows.push({
            id: `cat:${start + idx}`,
            title: c.name.slice(0, 24),
            description: `${c.items.length} ready catalog${c.items.length > 1 ? 's' : ''}`
        });
    });
    if (start + perPage < catalog.cats.length) {
        rows.push({
            id: `cat_page:${page + 1}`,
            title: 'Next Page ➡️',
            description: `More categories (${catalog.cats.length - start - slice.length} remaining)`.slice(0, 72)
        });
    }
    return sendListBotReply(
        ctx,
        'Durga Sarees Categories',
        `Select a category (Page ${page + 1}/${Math.ceil(catalog.cats.length / perPage)}) or tap *Select Multiple Cats* to combine categories:`,
        'Reply "menu" for main menu',
        'View Categories',
        'In-Stock Categories',
        rows
    );
}

async function sendMultiSelectCategoriesMenu(ctx, pageNum, selectedCatNames) {
    const catalog = await getProductsCatalog(ctx.db, false);
    if (catalog.cats.length === 0) return sendCategoriesPage(ctx, 0);

    const cleanSel = Array.from(new Set(
        (Array.isArray(selectedCatNames) ? selectedCatNames : [])
            .filter(nm => catalog.cats.some(c => c.name === nm))
    ));
    const nextSess = Object.assign({}, ctx.session || {}, { multiCats: cleanSel });
    ctx.session = nextSess;
    await ctx.db.collection('WhatsAppChats').doc(ctx.chatId).set({ botSession: nextSess }, { merge: true }).catch(() => null);

    const perPage = cleanSel.length > 0 ? 8 : 9;
    const page = Math.max(0, Number(pageNum) || 0);
    const start = page * perPage;
    const slice = catalog.cats.slice(start, start + perPage);
    if (slice.length === 0) return sendMultiSelectCategoriesMenu(ctx, 0, cleanSel);

    const rows = [];
    if (cleanSel.length > 0) {
        rows.push({
            id: 'cat_multi_send',
            title: `🚀 View Selected (${cleanSel.length})`.slice(0, 24),
            description: cleanSel.join(', ').slice(0, 72)
        });
    }
    slice.forEach((c, idx) => {
        const isSel = cleanSel.includes(c.name);
        rows.push({
            id: `cat_multi_toggle:${start + idx}:${page}`,
            title: `${isSel ? '✅ ' : '⬜ '}${c.name}`.slice(0, 24),
            description: isSel
                ? `Selected (${c.items.length} catalogs) — tap to untick`.slice(0, 72)
                : `${c.items.length} ready catalog${c.items.length > 1 ? 's' : ''} — tap to tick`.slice(0, 72)
        });
    });
    if (start + perPage < catalog.cats.length) {
        rows.push({
            id: `cat_multi_open:${page + 1}`,
            title: 'Next Page ➡️',
            description: `More categories (${catalog.cats.length - start - slice.length} remaining)`.slice(0, 72)
        });
    }

    const selSummary = cleanSel.length > 0 ? cleanSel.join(', ') : 'None ticked yet';
    return sendListBotReply(
        ctx,
        'Multi-Select Categories',
        `☑️ *Tick Categories (Page ${page + 1}/${Math.ceil(catalog.cats.length / perPage)})*\nSelected (${cleanSel.length}): *${selSummary}*\n\nTap any category to tick/untick, then tap *🚀 View Selected*:`,
        'Multiple categories open together sorted latest-first',
        cleanSel.length > 0 ? `Tick / View (${cleanSel.length})` : 'Tick Categories',
        'Categories Checkboxes',
        rows
    );
}

async function sendCategoryProductsPage(ctx, catIdx, pageNum) {
    const catalog = await getProductsCatalog(ctx.db, false);
    const cat = catalog.cats[Number(catIdx)];
    if (!cat || !cat.items.length) {
        return sendCategoriesPage(ctx, 0);
    }
    const perPage = 9;
    const page = Math.max(0, Number(pageNum) || 0);
    const start = page * perPage;
    const slice = cat.items.slice(start, start + perPage);
    if (slice.length === 0) return sendCategoryProductsPage(ctx, catIdx, 0);

    const rows = slice.map(p => {
        const rate = getTierPriceForProduct(p, ctx.tier);
        return {
            id: `prod:${p.docId}`,
            title: String(p.name || p.docId).slice(0, 24),
            description: (`₹${rate > 0 ? rate.toLocaleString('en-IN') : 'Request'} • Pack: ${p.packing || 'Std'}`).slice(0, 72)
        };
    });
    if (start + perPage < cat.items.length) {
        rows.push({
            id: `cat_list_page:${catIdx}:${page + 1}`,
            title: 'Next Page ➡️',
            description: `${cat.items.length - start - slice.length} more products in ${cat.name.slice(0, 30)}`.slice(0, 72)
        });
    }

    return sendListBotReply(
        ctx,
        cat.name.slice(0, 60),
        `*${cat.name}* (${cat.items.length} catalogs) — Page ${page + 1}/${Math.ceil(cat.items.length / perPage)}:`,
        'Tap a catalog to view photo, specs & ready designs',
        'Select Product',
        cat.name.slice(0, 24),
        rows
    );
}

function buildCarouselCardBody(p, tier, botCfg) {
    const readyCount = getReadyDesignNames(p).length;
    const rate = getTierPriceForProduct(p, tier);
    const priceLabel = (tier === 'b2b' || tier === 'super_b2b') ? 'Rate' : 'Price';
    const rateStr = rate > 0 ? `₹${rate.toLocaleString('en-IN')}/-` : 'On Request';
    const packRaw = (p.packing && p.packing !== 'None' && p.packing !== '-')
        ? String(p.packing).replace(/[\r\n]+/g, ' ').trim()
        : '';

    const cleanName = String(p.name || p.docId).replace(/[\r\n]+/g, ' ').trim();
    const specParts = [p.fabric, p.work, p.jari]
        .filter(v => v && v !== 'None' && v !== '-')
        .map(v => String(v).replace(/[\r\n]+/g, ' ').trim());
    let rawLine2 = specParts.join(' • ');
    if (!rawLine2) {
        if (p.sku && p.sku !== 'None' && p.sku !== '-') rawLine2 = `SKU: ${String(p.sku).replace(/[\r\n]+/g, ' ').trim()}`;
        else if (readyCount > 0) rawLine2 = `Ready Designs: ${readyCount}`;
        else rawLine2 = 'Wholesale Saree Collection';
    }

    const line3Full = packRaw
        ? `${priceLabel}: *${rateStr}* | Packing: *${packRaw.slice(0, 18)}*`
        : `${priceLabel}: *${rateStr}*`;
    const line3Short = `${priceLabel}: *${rateStr}*`;

    let line3 = line3Full;
    let maxNameLen = Math.min(cleanName.length, 40);
    let shownName = cleanName.length > maxNameLen ? `${cleanName.slice(0, Math.max(4, maxNameLen - 1))}…` : cleanName;
    let line1 = `*${shownName}*`;

    const availForLine2 = () => 160 - line1.length - line3.length - 2;
    if (availForLine2() < 12) {
        line3 = line3Short;
    }
    if (availForLine2() < 12) {
        maxNameLen = Math.max(8, 160 - line3.length - 18);
        shownName = cleanName.length > maxNameLen ? `${cleanName.slice(0, Math.max(4, maxNameLen - 1))}…` : cleanName;
        line1 = `*${shownName}*`;
    }

    const l2Room = Math.max(8, availForLine2());
    const line2 = rawLine2.length > l2Room ? `${rawLine2.slice(0, Math.max(6, l2Room - 1))}…` : rawLine2;
    let out = `${line1}\n${line2}\n${line3}`;
    if (out.length > 160) {
        out = `${line1}\n${line3}`;
    }
    return out.slice(0, 160);
}

async function sendProductsCarouselOrFallback(ctx, products, opts) {
    const label = String((opts && opts.label) || 'Products').replace(/[\r\n]+/g, ' ').trim() || 'Products';
    const offset = Math.max(0, Number(opts && opts.offset) || 0);
    const catIdx = (opts && opts.catIdx !== undefined && opts.catIdx !== null) ? Number(opts.catIdx) : null;
    const multiCatMode = Boolean(opts && opts.multiCatMode);
    const searchQuery = String((opts && opts.searchQuery) || '').trim();
    const fallbackFn = (opts && typeof opts.sendFallbackListFn === 'function')
        ? opts.sendFallbackListFn
        : (() => sendCategoriesPage(ctx, 0));

    let folderMap;
    try {
        folderMap = await getJpgFolderMap(ctx.admin, false);
    } catch (scanErr) {
        logWhatsAppSystemError(ctx.db, 'WhatsApp Carousel Scan Error', scanErr.message, ctx.phone10, 'whatsapp-bot');
        return fallbackFn();
    }

    const validItems = [];
    for (const p of (Array.isArray(products) ? products : [])) {
        const coverObj = resolveCoverFileObjFromMap(p, folderMap);
        if (coverObj && coverObj.url && !/\.webp(\?|$)/i.test(coverObj.url)) {
            validItems.push({ prod: p, coverObj, coverUrl: coverObj.url });
        }
    }

    if (validItems.length === 0) {
        logWhatsAppSystemError(ctx.db, 'WhatsApp Carousel No-JPG', `No JPG/PNG cover images resolved for ${label}`, ctx.phone10, 'whatsapp-bot');
        return fallbackFn();
    }
    if (validItems.length === 1) {
        return sendSingleProductView(ctx, validItems[0].prod);
    }

    const safeOffset = offset < validItems.length ? offset : 0;
    const windowItems = validItems.slice(safeOffset, safeOffset + 80);
    if (windowItems.length === 1) {
        return sendSingleProductView(ctx, windowItems[0].prod);
    }

    // Split any count >= 2 into chunks of 2-10 cards; rebalance trailing single-card remainder as 9 + 2
    const chunks = [];
    for (let i = 0; i < windowItems.length; i += 10) {
        chunks.push(windowItems.slice(i, i + 10));
    }
    if (chunks.length >= 2 && chunks[chunks.length - 1].length === 1) {
        const prevChunk = chunks[chunks.length - 2];
        const moved = prevChunk.pop();
        if (moved) chunks[chunks.length - 1].unshift(moved);
    }

    const baseAppUrl = String((ctx.botCfg && ctx.botCfg.catalogUrl) || DEFAULT_BOT_CONFIG.catalogUrl).replace(/\/+$/, '');
    const wakToken = createWaClickToken(ctx);
    const makeImageHeader = (it, forceLinkOnly) => ({
        type: 'image',
        image: (!forceLinkOnly && it.mediaId) ? { id: it.mediaId } : { link: it.coverUrl }
    });

    const buildCtaUrlPayload = (chunk, bodyText, forceLinkOnly) => ({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: ctx.recipientId,
        type: 'interactive',
        interactive: {
            type: 'carousel',
            body: { text: bodyText },
            action: {
                cards: chunk.map((it, idx) => {
                    const p = it.prod;
                    const cardUrl = wakToken
                        ? `${baseAppUrl}/?pid=${encodeURIComponent(p.docId)}&wak=${encodeURIComponent(wakToken)}`
                        : `${baseAppUrl}/?pid=${encodeURIComponent(p.docId)}`;
                    return {
                        card_index: idx,
                        type: 'cta_url',
                        header: makeImageHeader(it, forceLinkOnly),
                        body: { text: buildCarouselCardBody(p, ctx.tier, ctx.botCfg) },
                        action: {
                            name: 'cta_url',
                            parameters: {
                                display_text: '🛒 Order Now',
                                url: cardUrl
                            }
                        }
                    };
                })
            }
        }
    });

    let cursorStart = safeOffset;
    // Pre-resolve / upload Meta mediaIds ONCE for the entire batch so all carousels hit RAM immediately
    const allMediaIds = await ensureImagesMediaBatch(ctx.admin, windowItems.map(it => it.coverObj), 10);
    windowItems.forEach((it, idx) => { it.mediaId = allMediaIds[idx] || ''; });

    const accessToken = String(process.env.WA_ACCESS_TOKEN || '').trim();
    const phoneNumberId = String(process.env.WA_PHONE_NUMBER_ID || '').trim();
    const graphUrl = (accessToken && phoneNumberId)
        ? `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(phoneNumberId)}/messages`
        : '';
    const pendingCarouselLogs = [];
    let lastCarouselMs = Date.now();
    let lastCarouselIso = new Date(lastCarouselMs).toISOString();
    let lastCarouselSummary = '';

    for (const chunk of chunks) {
        const bodyText = `*${label.slice(0, 60)}*`.slice(0, 1024);
        const logMsg = `[Carousel: ${label} (${chunk.length} products)]`;
        let sentChunk = false;

        const postCarousel = async (forceLinkOnly) => {
            if (!graphUrl) throw new Error('WhatsApp config missing');
            return ctx.http.post(graphUrl, buildCtaUrlPayload(chunk, bodyText, forceLinkOnly), {
                headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
                timeout: 15000
            });
        };

        try {
            let metaRes = await postCarousel(false);
            sentChunk = true;
            const metaData = metaRes.data || {};
            const wamid = String((metaData.messages && metaData.messages[0] && metaData.messages[0].id) || `bot_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
            const nowMs = Date.now() + pendingCarouselLogs.length;
            const nowIso = new Date(nowMs).toISOString();
            pendingCarouselLogs.push({
                wamid,
                msgDoc: {
                    wamid, direction: 'outbound', type: 'interactive', text: logMsg, body: logMsg,
                    carouselCount: chunk.length, to: String(ctx.recipientId || ''), phone10: ctx.phone10 || '',
                    staffName: 'Durga Bot', isBot: true, status: 'sent',
                    sentAtMs: nowMs, sentAt: nowIso, timestampMs: nowMs, timestamp: nowIso,
                    createdAt: ctx.admin.firestore.FieldValue.serverTimestamp()
                }
            });
            lastCarouselMs = nowMs;
            lastCarouselIso = nowIso;
            lastCarouselSummary = logMsg;
        } catch (ctaErr) {
            const hadMediaIds = chunk.some(it => Boolean(it.mediaId));
            if (hadMediaIds) {
                chunk.forEach(it => {
                    if (it.coverObj && it.coverObj.fullPath && phoneNumberId) {
                        _waImageMediaCache.delete(`${phoneNumberId}|${it.coverObj.fullPath}|${it.coverObj.updatedMs || 0}`);
                    }
                    it.mediaId = '';
                });
                try {
                    const metaRes = await postCarousel(true);
                    sentChunk = true;
                    const metaData = metaRes.data || {};
                    const wamid = String((metaData.messages && metaData.messages[0] && metaData.messages[0].id) || `bot_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
                    const nowMs = Date.now() + pendingCarouselLogs.length;
                    const nowIso = new Date(nowMs).toISOString();
                    pendingCarouselLogs.push({
                        wamid,
                        msgDoc: {
                            wamid, direction: 'outbound', type: 'interactive', text: logMsg, body: logMsg,
                            carouselCount: chunk.length, to: String(ctx.recipientId || ''), phone10: ctx.phone10 || '',
                            staffName: 'Durga Bot', isBot: true, status: 'sent',
                            sentAtMs: nowMs, sentAt: nowIso, timestampMs: nowMs, timestamp: nowIso,
                            createdAt: ctx.admin.firestore.FieldValue.serverTimestamp()
                        }
                    });
                    lastCarouselMs = nowMs;
                    lastCarouselIso = nowIso;
                    lastCarouselSummary = logMsg;
                } catch (ctaLinkErr) {
                    ctaErr = ctaLinkErr;
                }
            }
            if (!sentChunk) {
                const ctaDetail = (ctaErr && ctaErr.response && ctaErr.response.data)
                    ? JSON.stringify(ctaErr.response.data)
                    : String(ctaErr && ctaErr.message || ctaErr || 'CTA URL carousel error');
                console.warn('Carousel cta_url fallback to list:', ctaDetail);
                logWhatsAppSystemError(ctx.db, 'WhatsApp Carousel Fallback', `${label} | ${ctaDetail}`, ctx.phone10, 'whatsapp-bot');
                await ctx.db.collection('WhatsAppChats').doc(ctx.chatId).set({
                    lastBotError: ctaDetail.slice(0, 800),
                    lastBotErrorAtMs: Date.now()
                }, { merge: true }).catch(() => null);
                return fallbackFn();
            }
        }
    }

    if (pendingCarouselLogs.length > 0) {
        try {
            const chatRef = ctx.db.collection('WhatsAppChats').doc(ctx.chatId);
            const batch = ctx.db.batch();
            pendingCarouselLogs.forEach(l => {
                batch.set(chatRef.collection('messages').doc(sanitizeDocId(l.wamid)), l.msgDoc, { merge: true });
            });
            const chatPatch = {
                phone10: ctx.phone10 || '',
                waId: ctx.waId || '',
                lastMessage: lastCarouselSummary.slice(0, 500),
                lastMessageAt: lastCarouselIso,
                lastMessageMs: lastCarouselMs,
                lastOutboundAt: lastCarouselIso,
                lastDirection: 'outbound',
                lastStaffName: 'Durga Bot',
                lastBotReplyAtMs: lastCarouselMs,
                lastBotError: '',
                updatedAt: ctx.admin.firestore.FieldValue.serverTimestamp()
            };
            if (ctx.bsuid) chatPatch.bsuid = ctx.bsuid;
            batch.set(chatRef, chatPatch, { merge: true });
            await batch.commit();
        } catch (batchErr) {
            console.warn('Carousel batch log warn:', batchErr.message);
        }
    }

    const nextOffset = safeOffset + windowItems.length;
    if (nextOffset < validItems.length) {
        const remaining = validItems.length - nextOffset;
        const moreId = multiCatMode
            ? `mcat_page:${nextOffset}`
            : ((catIdx !== null && !Number.isNaN(catIdx)) ? `prod_page:${catIdx}:${nextOffset}` : `search_page:${nextOffset}`);
        if (searchQuery) {
            const nextSess = Object.assign({}, ctx.session || {}, { lastSearchQuery: searchQuery });
            ctx.session = nextSess;
            await ctx.db.collection('WhatsAppChats').doc(ctx.chatId).set({ botSession: nextSess }, { merge: true }).catch(() => null);
        }
        return sendButtonBotReply(
            ctx,
            `${remaining} more product${remaining > 1 ? 's' : ''} available in *${label.slice(0, 60)}*:`,
            [
                { id: moreId, title: 'More Products ➡️' },
                { id: 'menu_categories', title: '⬅️ Categories' }
            ]
        );
    }
    return true;
}

async function sendCategoryWiseCarousels(ctx, catalog, selNames) {
    const pickedCats = selNames
        .map(cName => {
            const idx = catalog.cats.findIndex(c => c.name === cName);
            return idx >= 0 ? { cObj: catalog.cats[idx], catIdx: idx } : null;
        })
        .filter(x => x && x.cObj && Array.isArray(x.cObj.items) && x.cObj.items.length > 0);

    if (pickedCats.length === 0) {
        await sendCategoriesPage(ctx, 0);
        return;
    }

    // Pre-warm ALL cover mediaIds across ALL selected categories in a single Firestore batch
    try {
        const folderMap = await getJpgFolderMap(ctx.admin, false);
        const prewarmCovers = [];
        pickedCats.forEach(({ cObj }) => {
            cObj.items.slice(0, 80).forEach(p => {
                const cov = resolveCoverFileObjFromMap(p, folderMap);
                if (cov && cov.url && !/\.webp(\?|$)/i.test(cov.url)) prewarmCovers.push(cov);
            });
        });
        if (prewarmCovers.length > 0) {
            await ensureImagesMediaBatch(ctx.admin, prewarmCovers, 10);
        }
    } catch (e) { }

    for (const { cObj, catIdx } of pickedCats) {
        await sendProductsCarouselOrFallback(ctx, cObj.items, {
            label: cObj.name,
            offset: 0,
            catIdx,
            sendFallbackListFn: () => sendCategoryProductsPage(ctx, catIdx, 0)
        });
    }
}

async function resolveSingleProductJpgPool(admin, p) {
    if (_jpgFolderMapCache.map) {
        const cachedPool = getProductJpgPoolFromMap(p, _jpgFolderMapCache.map).filter(it => !/\.webp$/i.test(it.name));
        if (cachedPool.length > 0) return cachedPool;
    }
    const folders = getProductFolders(p);
    const orderedFolders = [...folders.jpgFolders, folders.zoom, folders.grid]
        .filter((v, i, a) => v && a.indexOf(v) === i);
    for (const fld of orderedFolders) {
        const list = await listFolderFiles(admin, fld);
        const nonWebp = list.filter(it => !it.isWebp);
        if (nonWebp.length > 0) return nonWebp;
    }
    try {
        const folderMap = await getJpgFolderMap(admin, false);
        return getProductJpgPoolFromMap(p, folderMap).filter(it => !/\.webp$/i.test(it.name));
    } catch (e) {
        return [];
    }
}

async function sendSingleProductView(ctx, p) {
    const readyList = getReadyDesignNames(p);
    let coverObj = null;
    try {
        const jpgPool = await resolveSingleProductJpgPool(ctx.admin, p);
        coverObj = resolveCoverFileObjFromPool(p, jpgPool);
    } catch (e) { }
    let coverUrl = coverObj ? coverObj.url : '';
    let coverMediaId = coverObj ? await ensureImageMediaId(ctx.admin, coverObj) : '';
    if (!coverUrl) {
        const media = await resolveProductMedia(ctx.admin, p, true);
        const fallbackAnyMedia = media.coverUrl ? media : await resolveProductMedia(ctx.admin, p, false);
        coverUrl = fallbackAnyMedia.coverUrl;
    }
    const singleCaption = formatProductCaption(ctx.botCfg, p, ctx.tier, readyList.length, { hideLink: true });

    if (coverUrl && !/\.webp(\?|$)/i.test(coverUrl)) {
        try {
            const shortImgCaption = `*${String(p.name || p.docId)}*${readyList.length > 0 ? ` — ${readyList.length} Ready Designs` : ''}`;
            await sendBotMessageAndLog(
                ctx,
                {
                    messaging_product: 'whatsapp',
                    recipient_type: 'individual',
                    to: ctx.recipientId,
                    type: 'image',
                    image: coverMediaId ? { id: coverMediaId, caption: shortImgCaption } : { link: coverUrl, caption: shortImgCaption }
                },
                shortImgCaption,
                'image',
                null,
                { mediaUrl: coverUrl, mediaId: coverMediaId || undefined }
            );
        } catch (imgErr) {
            console.warn('Product cover image send fallback to text:', imgErr.message);
        }
    }

    await sendProductOrderCta(
        ctx,
        p,
        singleCaption,
        'Tap Order Now to select designs & quantity on App'
    );

    if (readyList.length > 0) {
        return sendButtonBotReply(
            ctx,
            `Want to receive all *${readyList.length}* ready JPG photos of *${p.name}* directly here?`,
            [
                { id: `prod_designs:${p.docId}:0`, title: '📸 Ready Designs' },
                { id: 'menu_categories', title: '⬅️ Categories' }
            ]
        );
    }
    return true;
}

async function sendProductReadyDesigns(ctx, docId) {
    const catalog = await getProductsCatalog(ctx.db, false);
    const p = findProductInCatalog(catalog, docId);
    if (!p) return sendTextBotReply(ctx, 'Product not found or currently packed.', false);

    let allDesignObjs = [];
    try {
        const jpgPool = await resolveSingleProductJpgPool(ctx.admin, p);
        const readyNames = getReadyDesignNames(p);
        const seenPath = new Set();

        for (const dName of readyNames) {
            const hit = jpgPool.find(it => isSameDesign(it.name, dName) && !seenPath.has(it.fullPath));
            if (hit) {
                seenPath.add(hit.fullPath);
                allDesignObjs.push({ name: dName, url: encodeStorageObjectUrl(hit.fullPath), fileObj: hit });
            }
        }
        if (allDesignObjs.length === 0 && jpgPool.length > 0) {
            const sortedPool = jpgPool
                .filter(it => !/^cover\d*\./i.test(it.name))
                .sort((a, b) => ((b.updatedMs || 0) - (a.updatedMs || 0)) || ((b.priorityRank || 0) - (a.priorityRank || 0)));
            const fallbackPool = sortedPool.length > 0 ? sortedPool : jpgPool;
            fallbackPool.forEach(it => {
                if (!seenPath.has(it.fullPath)) {
                    seenPath.add(it.fullPath);
                    allDesignObjs.push({ name: it.name.replace(/\.[^/.]+$/, ''), url: encodeStorageObjectUrl(it.fullPath), fileObj: it });
                }
            });
        }
    } catch (scanErr) {
        logWhatsAppSystemError(ctx.db, 'WhatsApp Ready Designs Scan Error', scanErr.message, ctx.phone10, 'whatsapp-bot');
    }

    if (allDesignObjs.length === 0) {
        let media = await resolveProductMedia(ctx.admin, p, true);
        if (media.designs.length === 0) media = await resolveProductMedia(ctx.admin, p, false);
        allDesignObjs = media.designs
            .filter(d => !/\.webp(\?|$)/i.test(d.url))
            .map(d => ({ name: d.name, url: d.url, fileObj: { fullPath: d.fullPath, name: d.name + '.jpg', updatedMs: 0 } }));
    }

    const accessToken = String(process.env.WA_ACCESS_TOKEN || '').trim();
    const phoneNumberId = String(process.env.WA_PHONE_NUMBER_ID || '').trim();
    const graphUrl = (accessToken && phoneNumberId)
        ? `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(phoneNumberId)}/messages`
        : '';

    const pendingLogs = [];
    let lastNowMs = Date.now();
    let lastNowIso = new Date(lastNowMs).toISOString();
    let lastSummaryText = `*${p.name}*`;

    if (allDesignObjs.length > 0 && graphUrl) {
        const mediaIds = await ensureImagesMediaBatch(ctx.admin, allDesignObjs.map(d => d.fileObj), 10);

        // Send sequentially in exact order so WhatsApp groups all photos into one single album bunch
        for (let idx = 0; idx < allDesignObjs.length; idx++) {
            const item = allDesignObjs[idx];
            const mid = mediaIds[idx] || '';
            const sendPhoto = async (useMid) => ctx.http.post(graphUrl, {
                messaging_product: 'whatsapp',
                recipient_type: 'individual',
                to: ctx.recipientId,
                type: 'image',
                image: useMid ? { id: useMid } : { link: item.url }
            }, {
                headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
                timeout: 15000
            });

            try {
                let metaRes;
                let finalMid = mid;
                try {
                    metaRes = await sendPhoto(mid);
                } catch (firstErr) {
                    if (mid) {
                        finalMid = '';
                        if (item.fileObj && item.fileObj.fullPath) {
                            _waImageMediaCache.delete(`${phoneNumberId}|${item.fileObj.fullPath}|${item.fileObj.updatedMs || 0}`);
                        }
                        metaRes = await sendPhoto('');
                    } else {
                        throw firstErr;
                    }
                }
                const metaData = metaRes.data || {};
                const wamid = String((metaData.messages && metaData.messages[0] && metaData.messages[0].id) || `bot_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`);
                const nowMs = Date.now() + idx;
                const nowIso = new Date(nowMs).toISOString();
                const summary = `[Ready Design: ${p.name} - ${item.name}]`;
                const msgDoc = {
                    wamid,
                    direction: 'outbound',
                    type: 'image',
                    text: summary,
                    body: summary,
                    mediaUrl: item.url,
                    mediaId: finalMid || undefined,
                    to: String(ctx.recipientId || ''),
                    phone10: ctx.phone10 || '',
                    staffName: 'Durga Bot',
                    isBot: true,
                    status: 'sent',
                    sentAtMs: nowMs,
                    sentAt: nowIso,
                    timestampMs: nowMs,
                    timestamp: nowIso,
                    createdAt: ctx.admin.firestore.FieldValue.serverTimestamp()
                };
                if (!msgDoc.mediaId) delete msgDoc.mediaId;
                pendingLogs.push({ wamid, msgDoc });
                lastNowMs = nowMs;
                lastNowIso = nowIso;
                lastSummaryText = summary;
            } catch (err) {
                console.warn('Ready design image skipped:', item.name, err.message);
                logWhatsAppSystemError(ctx.db, 'WhatsApp Ready Design Error', `${p.name} (${item.name}): ${err.message}`, ctx.phone10, 'whatsapp-bot');
            }
        }

        // Allow Meta's media delivery queue to flush all photos before sending the interactive CTA card
        if (pendingLogs.length > 0) {
            await new Promise(r => setTimeout(r, 2000));
        }
    }

    const singleCaption = formatProductCaption(ctx.botCfg, p, ctx.tier, allDesignObjs.length, { hideLink: true });
    const ctaRes = await sendProductOrderCta(
        ctx,
        p,
        singleCaption,
        'Tap Order Now to place order or reply "categories"',
        { skipFirestoreLog: true }
    );
    if (ctaRes && ctaRes.wamid && ctaRes.msgDoc) {
        pendingLogs.push({ wamid: ctaRes.wamid, msgDoc: ctaRes.msgDoc });
        lastNowMs = ctaRes.nowMs || Date.now();
        lastNowIso = ctaRes.nowIso || new Date(lastNowMs).toISOString();
        lastSummaryText = ctaRes.summaryText || singleCaption;
    }

    if (pendingLogs.length > 0) {
        try {
            const chatRef = ctx.db.collection('WhatsAppChats').doc(ctx.chatId);
            const batch = ctx.db.batch();
            pendingLogs.forEach(l => {
                batch.set(chatRef.collection('messages').doc(sanitizeDocId(l.wamid)), l.msgDoc, { merge: true });
            });
            const chatPatch = {
                phone10: ctx.phone10 || '',
                waId: ctx.waId || '',
                lastMessage: lastSummaryText.slice(0, 500),
                lastMessageAt: lastNowIso,
                lastMessageMs: lastNowMs,
                lastOutboundAt: lastNowIso,
                lastDirection: 'outbound',
                lastStaffName: 'Durga Bot',
                lastBotReplyAtMs: lastNowMs,
                lastBotError: '',
                updatedAt: ctx.admin.firestore.FieldValue.serverTimestamp()
            };
            if (ctx.bsuid) chatPatch.bsuid = ctx.bsuid;
            batch.set(chatRef, chatPatch, { merge: true });
            await batch.commit();
        } catch (batchErr) {
            console.warn('Ready designs batch log warn:', batchErr.message);
        }
    }
    return ctaRes ? ctaRes.wamid : true;
}

async function promptDraftSummary(ctx, draftItems) {
    let totalEst = 0;
    const lines = draftItems.map((it, i) => {
        const lineAmt = (Number(it.rate) || 0) * (Number(it.qty) || 0);
        totalEst += lineAmt;
        return `${i + 1}) *${it.name}* (${it.design}) × ${it.qty} = ₹${Math.round(lineAmt).toLocaleString('en-IN')}`;
    });
    const txt = `🧾 *Draft Order Summary*\n\n${lines.join('\n')}\n\n*Estimated Total:* ₹${Math.round(totalEst).toLocaleString('en-IN')}`;
    return sendButtonBotReply(
        ctx,
        txt,
        [
            { id: 'ord_confirm', title: '✅ Confirm Order' },
            { id: 'menu_categories', title: '➕ Add More' },
            { id: 'ord_cancel', title: '❌ Cancel' }
        ],
        'Tap Confirm Order to submit'
    );
}

async function finalizeBotOrder(ctx, botSession, firmOverride) {
    const items = Array.isArray(botSession && botSession.draftOrderItems) ? botSession.draftOrderItems : [];
    if (items.length === 0) {
        return sendTextBotReply(ctx, 'No items in draft order. Type *menu* to browse.', false, { botSession: null });
    }

    const estimatedTotal = items.reduce((s, it) => s + ((Number(it.rate) || 0) * (Number(it.qty) || 0)), 0);
    const orderId = makeOrderId();
    const nowMs = Date.now();
    const partyName = ctx.resolvedPartyName || String(firmOverride || botSession.firmInfo || ctx.profileName || ctx.phone10).trim();

    const orderDoc = {
        orderId,
        phone10: ctx.phone10 || '',
        waId: ctx.waId || '',
        partyCode: ctx.resolvedPartyCode || '',
        partyName,
        firmInput: String(firmOverride || botSession.firmInfo || ''),
        pricingTier: ctx.tier,
        items,
        estimatedTotal: Math.round(estimatedTotal),
        source: 'bot_chat',
        status: 'new',
        createdAtMs: nowMs,
        createdAt: ctx.admin.firestore.FieldValue.serverTimestamp()
    };

    await ctx.db.collection('WhatsAppOrders').doc(orderId).set(orderDoc);
    await sendSuperAdminOrderAlert(
        ctx.admin,
        `🛒 New WhatsApp Order ${orderId}`,
        `${partyName} • ${items.length} item(s) • Est ₹${Math.round(estimatedTotal).toLocaleString('en-IN')}`,
        { orderId, phone: ctx.phone10 || ctx.chatId, partyName }
    );

    const summaryLines = items.map((it, i) => `${i + 1}. ${it.name} (${it.design}) × ${it.qty}`);
    const confirmMsg = `✅ *Order Received — Ref: ${orderId}*\nParty: *${partyName}*\n\n${summaryLines.join('\n')}\n*Estimated Total:* ₹${Math.round(estimatedTotal).toLocaleString('en-IN')}\n\nOur Surat dispatch team will verify stock & share confirmation shortly.`;
    return sendTextBotReply(ctx, confirmMsg, false, { botSession: null });
}

async function handleNativeCartOrder(ctx, msg) {
    const order = (msg && msg.order) || {};
    const rawItems = Array.isArray(order.product_items) ? order.product_items : [];
    const wamid = String(msg.id || `cart_${Date.now()}`);
    const orderDocId = sanitizeDocId(wamid);
    const orderRef = ctx.db.collection('WhatsAppOrders').doc(orderDocId);

    const catalog = await getProductsCatalog(ctx.db, false);
    const compiledItems = [];
    let estimatedTotal = 0;

    for (const pi of rawItems) {
        const retId = String(pi.product_retailer_id || '').trim();
        const qty = Number(pi.quantity) || 1;
        const prod = findProductInCatalog(catalog, retId);
        const rate = prod ? getTierPriceForProduct(prod, ctx.tier) : (Number(pi.item_price) || 0);
        const name = prod ? String(prod.name || retId) : (retId || 'Catalog Item');
        const lineAmt = rate * qty;
        estimatedTotal += lineAmt;
        compiledItems.push({
            docId: prod ? prod.docId : '',
            sku: prod ? String(prod.sku || '') : retId,
            productRetailerId: retId,
            name,
            qty,
            rate,
            currency: String(pi.currency || 'INR')
        });
    }

    const orderId = makeOrderId();
    const partyName = ctx.resolvedPartyName || ctx.profileName || ctx.phone10;
    let isNewOrder = false;
    try {
        await orderRef.create({
            orderId,
            wamid,
            catalogId: String(order.catalog_id || ''),
            customerNote: String(order.text || ''),
            phone10: ctx.phone10 || '',
            waId: ctx.waId || '',
            partyCode: ctx.resolvedPartyCode || '',
            partyName,
            pricingTier: ctx.tier,
            items: compiledItems,
            estimatedTotal: Math.round(estimatedTotal),
            source: 'whatsapp_catalog',
            status: 'new',
            createdAtMs: Date.now(),
            createdAt: ctx.admin.firestore.FieldValue.serverTimestamp()
        });
        isNewOrder = true;
    } catch (err) {
        if (err && (err.code === 6 || /ALREADY_EXISTS/i.test(String(err.message)))) {
            return;
        }
        throw err;
    }

    if (!isNewOrder) return;

    // Attach parsed orderData onto the inbound message doc & update chat summary cleanly
    const orderMsgSummary = `🛒 Cart Order (${compiledItems.length} item${compiledItems.length > 1 ? 's' : ''}) — ₹${Math.round(estimatedTotal).toLocaleString('en-IN')}`;
    await Promise.all([
        ctx.db.collection('WhatsAppChats').doc(ctx.chatId).collection('messages').doc(sanitizeDocId(wamid)).set({
            text: orderMsgSummary,
            body: orderMsgSummary,
            orderData: {
                orderId,
                catalogId: String(order.catalog_id || ''),
                note: String(order.text || ''),
                items: compiledItems,
                estimatedTotal: Math.round(estimatedTotal)
            }
        }, { merge: true }),
        sendSuperAdminOrderAlert(
            ctx.admin,
            `🛍️ WhatsApp Cart Order ${orderId}`,
            `${partyName} • ${compiledItems.length} item(s) • ₹${Math.round(estimatedTotal).toLocaleString('en-IN')}`,
            { orderId, phone: ctx.phone10 || ctx.chatId, partyName }
        )
    ]);

    const itemLines = compiledItems.map((it, idx) => `${idx + 1}. *${it.name}* × ${it.qty} = ₹${Math.round(it.rate * it.qty).toLocaleString('en-IN')}`);
    const reply = `✅ *WhatsApp Catalog Order Received*\nOrder Ref: *${orderId}*\nParty: *${partyName}*\n\n${itemLines.join('\n')}\n\n*Total (${ctx.tier === 'retail' ? 'Retail' : 'Party Tier'}):* ₹${Math.round(estimatedTotal).toLocaleString('en-IN')}\n${order.text ? `Note: ${order.text}\n` : ''}\nOur team will confirm dispatch shortly!`;
    await sendTextBotReply(ctx, reply, false);
}

function getVerifiedAccountsList(ctx) {
    const list = Array.isArray(ctx.verifiedAccounts) ? ctx.verifiedAccounts.slice() : [];
    if (ctx.resolvedPartyCode && !list.some(a => String(a.code || '').toUpperCase() === String(ctx.resolvedPartyCode).toUpperCase())) {
        list.unshift({
            code: String(ctx.resolvedPartyCode).trim(),
            name: String(ctx.resolvedPartyName || ctx.resolvedPartyCode).trim(),
            role: 'customer',
            station: ''
        });
    }
    return list;
}

function getActiveVerifiedParty(ctx) {
    const list = getVerifiedAccountsList(ctx);
    if (list.length === 0) return null;
    const sessCode = String(ctx.session && ctx.session.activePartyCode || '').trim().toUpperCase();
    if (sessCode) {
        const hit = list.find(a => String(a.code || '').toUpperCase() === sessCode);
        if (hit) return hit;
    }
    return list.find(a => a.role === 'customer') || list[0];
}

function formatShortDate(dt) {
    const s = String(dt || '').trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(2, 4)}`;
    return s;
}

function groupNonCreditSalesBills(fsList) {
    const billMap = new Map();
    for (const r of (Array.isArray(fsList) ? fsList : [])) {
        if (isCreditOrReturnSalesRow(r)) continue;
        const billNo = String(r[1] || '').trim();
        if (!billMap.has(billNo)) {
            billMap.set(billNo, {
                dt: String(r[0] || ''),
                billNo,
                pcs: 0,
                mts: 0,
                netAmt: Number(r[10] || 0) || 0,
                transport: String(r[12] || '—').trim() || '—',
                lrNo: String(r[13] || '—').trim() || '—',
                place: String(r[14] || '').trim(),
                parcels: String(r[15] || '1').trim() || '1',
                items: []
            });
        }
        const b = billMap.get(billNo);
        const rowPcs = Number(r[6] || 0) || 0;
        const rowMts = Number(r[7] || 0) || 0;
        b.pcs += rowPcs;
        b.mts += rowMts;
        const net = Number(r[10] || 0) || 0;
        if (net > b.netAmt) b.netAmt = net;
        b.items.push({
            quality: String(r[2] || 'Saree').trim(),
            unit: String(r[5] || 'PCS').trim(),
            pcs: rowPcs,
            mts: rowMts,
            rate: Number(r[8] || 0) || 0,
            amt: Number(r[9] || 0) || 0
        });
    }
    return Array.from(billMap.values())
        .sort((a, b) => String(b.dt).localeCompare(String(a.dt)) || String(b.billNo).localeCompare(String(a.billNo)));
}

function unwrapFirestoreArrays(val) {
    if (Array.isArray(val)) return val.map(unwrapFirestoreArrays);
    if (val && typeof val === 'object') {
        const keys = Object.keys(val);
        if (Array.isArray(val._a) && keys.length === 1) {
            return val._a.map(unwrapFirestoreArrays);
        }
        const out = {};
        for (const k of keys) out[k] = unwrapFirestoreArrays(val[k]);
        return out;
    }
    return val;
}

async function fetchPartyErpDocs(ctx, includeCustomer) {
    const verifiedList = getVerifiedAccountsList(ctx);
    const active = getActiveVerifiedParty(ctx);
    const normId = (active && active.code) ? normalizePartyDocId(active.code) : '';
    const allowDirFallback = verifiedList.length <= 1;
    const needDirLookup = Boolean(ctx.phone10 && ctx.phone10.length === 10);

    const [repSnap, custSnap, dirSnap] = await Promise.all([
        normId ? ctx.db.collection('AccountingReports').doc(normId).get().catch(() => null) : Promise.resolve(null),
        (normId && includeCustomer) ? ctx.db.collection('AccountingCustomers').doc(normId).get().catch(() => null) : Promise.resolve(null),
        needDirLookup ? ctx.db.collection('PhoneDirectory').doc(ctx.phone10).get().catch(() => null) : Promise.resolve(null)
    ]);

    if (normId && ((repSnap && repSnap.exists) || (custSnap && custSnap.exists))) {
        return {
            active,
            pDocId: normId,
            repSnap,
            custSnap,
            repData: repSnap && repSnap.exists ? unwrapFirestoreArrays(repSnap.data() || {}) : {},
            custData: custSnap && custSnap.exists ? (custSnap.data() || {}) : {}
        };
    }

    const candidateIds = normId ? [normId] : [];
    const dirData = dirSnap && dirSnap.exists ? (dirSnap.data() || {}) : {};
    if (Array.isArray(dirData.allowedDocIds)) {
        for (const rawAid of dirData.allowedDocIds) {
            const aid = String(rawAid || '').trim();
            if (!aid) continue;
            if ((allowDirFallback || aid === normId) && candidateIds.indexOf(aid) === -1) {
                candidateIds.push(aid);
            }
        }
    }
    for (const pDocId of candidateIds) {
        if (pDocId === normId) continue;
        const [rSnap, cSnap] = await Promise.all([
            ctx.db.collection('AccountingReports').doc(pDocId).get().catch(() => null),
            includeCustomer ? ctx.db.collection('AccountingCustomers').doc(pDocId).get().catch(() => null) : Promise.resolve(null)
        ]);
        if ((rSnap && rSnap.exists) || (cSnap && cSnap.exists)) {
            const repData = rSnap && rSnap.exists ? unwrapFirestoreArrays(rSnap.data() || {}) : {};
            const custData = cSnap && cSnap.exists ? (cSnap.data() || {}) : {};
            return { active, pDocId, repSnap: rSnap, custSnap: cSnap, repData, custData };
        }
    }
    return { active, pDocId: candidateIds[0] || '', repSnap: null, custSnap: null, repData: {}, custData: {} };
}

async function sendSwitchFirmMenu(ctx) {
    const list = getVerifiedAccountsList(ctx);
    if (list.length === 0) {
        return sendTextBotReply(ctx, '🔒 Your number is not linked to any ERP account yet. Please reply with your *Firm Name & City* so our team can verify and link your number.', false);
    }
    const rows = list.slice(0, 9).map((a, idx) => ({
        id: `rep_pick:${idx}`,
        title: String(a.name || a.code).slice(0, 24),
        description: `${a.station || 'ERP Account'}${a.role === 'agent' ? ' (Agent)' : ''}`.slice(0, 72)
    }));
    rows.push({ id: 'menu_main', title: '⬅️ Main Menu', description: 'Back to Durga Sarees main menu' });
    return sendListBotReply(
        ctx,
        'Select Firm / Account',
        `Multiple accounts are linked to *+91 ${ctx.phone10}*. Choose which firm's reports to view:`,
        'Your WhatsApp number is verified for these firms',
        'Select Firm',
        'Linked Firms',
        rows
    );
}

async function sendReportsMenu(ctx) {
    if (ctx.botCfg.enableErpReports === false) {
        return sendTextBotReply(ctx, '📊 ERP self-service reports are currently paused. Please reply with your query and our team will assist you shortly.', false);
    }
    const list = getVerifiedAccountsList(ctx);
    if (list.length === 0) {
        return sendTextBotReply(ctx, '📊 *My Reports & Bills*\nYour WhatsApp number is not linked to an ERP account yet.\n\nPlease reply with your *Firm Name & City* so our team can verify and link your number.', false);
    }
    if (list.length > 1 && !(ctx.session && ctx.session.activePartyCode)) {
        return sendSwitchFirmMenu(ctx);
    }
    if (String(ctx.botCfg && ctx.botCfg.reportsFlowId || '').trim()) {
        return sendReportsFlow(ctx);
    }
    const active = getActiveVerifiedParty(ctx);
    const rows = [
        { id: 'rep_bundle_all', title: '📥 All Reports PDFs', description: 'Send O/S, Ledger, Sales & LR PDFs together' },
        { id: 'rep_multi_open', title: '☑️ Select Multiple PDFs', description: 'Tick 2+ reports & send all PDFs at once' },
        { id: 'rep_os', title: '🧾 Pending O/S PDF', description: 'O/S bills PDF with Bank Details & UPI QR' },
        { id: 'rep_ledger', title: '📒 Ledger Statement PDF', description: 'Full Ledger PDF with opening & closing bal' },
        { id: 'rep_sales', title: '📦 Finish Sales PDF', description: 'Finish Sales bills PDF with LR & transport' },
        { id: 'rep_lr', title: '🚚 Transport & LR PDF', description: 'Latest dispatches, transport, LR & parcels PDF' },
        { id: 'rep_bill_ask', title: '🔎 Single Bill PDF', description: 'Item-wise Bill PDF for any Bill No' }
    ];
    if (list.length > 1) {
        rows.push({ id: 'rep_switch_ask', title: '🔄 Switch Firm', description: 'Change linked party account' });
    }
    rows.push({ id: 'menu_main', title: '⬅️ Main Menu', description: 'Back to Durga Sarees main menu' });

    return sendListBotReply(
        ctx,
        'My ERP Report PDFs',
        `📊 *Self-Service ERP Reports (PDF)*\nFirm: *${active.name || active.code}*\n\nSelect a report PDF below, or choose *Select Multiple PDFs* / *All Reports PDFs*:`,
        'Portrait PDFs with Bank & UPI QR',
        'Select PDF(s)',
        'ERP Report PDFs',
        rows
    );
}

async function sendReportsFlow(ctx) {
    const active = getActiveVerifiedParty(ctx);
    if (!active) {
        return sendTextBotReply(ctx, '🔒 Please reply with your *Firm Name & City* so our team can link your ERP account first.', false);
    }
    const list = getVerifiedAccountsList(ctx);
    const flowId = String(ctx.botCfg && ctx.botCfg.reportsFlowId || '').trim();
    const partyLabel = String(active.name || active.code).trim();
    const bodyText = `📊 *My Reports & Bills — ${partyLabel}*\nTap *Select PDFs* below to tick multiple reports (O/S, Ledger, Sales, LR) or enter any Bill No.${list.length > 1 ? '\n_(Reply "switch" to change firm)_' : ''}`;
    const payload = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: ctx.recipientId,
        type: 'interactive',
        interactive: {
            type: 'flow',
            header: { type: 'text', text: 'Select ERP Report PDFs' },
            body: {
                text: bodyText.slice(0, 1024)
            },
            footer: { text: 'Durga Sarees Portrait PDFs' },
            action: {
                name: 'flow',
                parameters: {
                    flow_message_version: '3',
                    flow_token: `erp_pdf_${ctx.chatId}_${Date.now()}`,
                    flow_id: flowId,
                    flow_cta: 'Select PDFs',
                    flow_action: 'navigate',
                    flow_action_payload: {
                        screen: 'SELECT_REPORTS'
                    }
                }
            }
        }
    };
    return sendBotMessageAndLog(
        ctx,
        payload,
        `[Flow: Select Report PDFs — ${partyLabel}]`,
        'interactive',
        null,
        null
    );
}

async function sendMultiSelectReportsMenu(ctx, selectedArr) {
    const active = getActiveVerifiedParty(ctx);
    if (!active) {
        return sendTextBotReply(ctx, '🔒 Please reply with your *Firm Name & City* so our team can link your ERP account first.', false);
    }
    const cleanSel = Array.from(new Set((Array.isArray(selectedArr) ? selectedArr : []).filter(t => ['os', 'ledger', 'sales', 'lr'].includes(t))));
    const nextSess = Object.assign({}, ctx.session || {}, { multiReports: cleanSel });
    ctx.session = nextSess;
    await ctx.db.collection('WhatsAppChats').doc(ctx.chatId).set({ botSession: nextSess }, { merge: true });

    const labelMap = { os: 'Pending O/S PDF', ledger: 'Ledger PDF', sales: 'Finish Sales PDF', lr: 'Transport & LR PDF' };
    const selectedText = cleanSel.length > 0 ? cleanSel.map(t => labelMap[t]).join(', ') : 'None yet';
    const rows = [];
    if (cleanSel.length > 0) {
        rows.push({
            id: 'rep_multi_send',
            title: `📤 Send Selected (${cleanSel.length})`,
            description: `Send ${selectedText} right now`.slice(0, 72)
        });
    }
    rows.push(
        { id: 'rep_multi_toggle:os', title: `${cleanSel.includes('os') ? '✅' : '⬜'} Pending O/S PDF`, description: cleanSel.includes('os') ? 'Selected — tap to remove' : 'Tap to include O/S PDF' },
        { id: 'rep_multi_toggle:ledger', title: `${cleanSel.includes('ledger') ? '✅' : '⬜'} Ledger PDF`, description: cleanSel.includes('ledger') ? 'Selected — tap to remove' : 'Tap to include Ledger PDF' },
        { id: 'rep_multi_toggle:sales', title: `${cleanSel.includes('sales') ? '✅' : '⬜'} Finish Sales PDF`, description: cleanSel.includes('sales') ? 'Selected — tap to remove' : 'Tap to include Finish Sales PDF' },
        { id: 'rep_multi_toggle:lr', title: `${cleanSel.includes('lr') ? '✅' : '⬜'} Transport & LR PDF`, description: cleanSel.includes('lr') ? 'Selected — tap to remove' : 'Tap to include Transport/LR PDF' },
        { id: 'rep_bundle_all', title: '📥 Send All 4 PDFs', description: 'Send O/S, Ledger, Sales & LR PDFs at once' },
        { id: 'menu_reports', title: '⬅️ All Reports', description: 'Back to Reports menu' }
    );

    return sendListBotReply(
        ctx,
        'Multi-Select Report PDFs',
        `☑️ *Select Multiple Reports*\nFirm: *${active.name || active.code}*\nCurrently selected: *${selectedText}*\n\nTap reports to toggle checkmarks, then tap *Send Selected*:`,
        'All selected PDFs arrive together',
        `Selected (${cleanSel.length})`,
        'Toggle Reports',
        rows
    );
}

async function sendVerifiedPartyReportPdfs(ctx, reportTypes, billNo, extraChatFields) {
    if (ctx.botCfg.enableErpReports === false) {
        return sendTextBotReply(ctx, '📊 ERP self-service reports are currently paused. Our team will assist you shortly.', false);
    }
    const active = getActiveVerifiedParty(ctx);
    if (!active) {
        return sendTextBotReply(ctx, '📄 To receive your ERP report PDFs, please reply with your *Firm Name & City* so our team can verify and link your number.', false, extraChatFields);
    }
    const { repData, custData } = await fetchPartyErpDocs(ctx, true);
    const partyTitle = String((custData && (custData.name || custData.n)) || active.name || active.code).trim();
    const res = await sendErpPdfReports({
        db: ctx.db,
        admin: ctx.admin,
        http: ctx.http,
        recipientId: ctx.recipientId,
        chatId: ctx.chatId,
        phone10: ctx.phone10,
        waId: ctx.waId,
        bsuid: ctx.bsuid,
        partyCode: active.code,
        partyName: partyTitle,
        repData,
        custData,
        reportTypes,
        billNo,
        isBot: true,
        staffName: 'Durga Bot',
        extraChatFields
    });
    if (res && res.notFound && billNo) {
        await sendTextBotReply(
            ctx,
            `🔎 Bill *${billNo}* was not found in recent bills for *${partyTitle}*.\nPlease double-check the Bill No or type *sales* to receive your Finish Sales PDF.`,
            false,
            extraChatFields
        );
        return res;
    }
    if (res && Array.isArray(res.missingBills) && res.missingBills.length > 0) {
        await sendTextBotReply(
            ctx,
            `⚠️ Bill No(s) not found for *${partyTitle}*: *${res.missingBills.join(', ')}*.`,
            false,
            extraChatFields
        );
    }
    return res;
}

async function handleOsReply(ctx) {
    return sendVerifiedPartyReportPdfs(ctx, ['os']);
}

async function handleLedgerReply(ctx) {
    return sendVerifiedPartyReportPdfs(ctx, ['ledger']);
}

async function handleSalesReply(ctx) {
    return sendVerifiedPartyReportPdfs(ctx, ['sales']);
}

async function promptBillNoAsk(ctx) {
    if (ctx.botCfg.enableErpReports === false) {
        return sendTextBotReply(ctx, '📊 ERP self-service reports are currently paused. Our team will assist you shortly.', false);
    }
    const active = getActiveVerifiedParty(ctx);
    if (!active) {
        return sendTextBotReply(ctx, '🔎 To check Bill Details, please reply with your *Firm Name & City* so our team can link your number.', false);
    }
    const { repData } = await fetchPartyErpDocs(ctx, false);
    const bills = groupNonCreditSalesBills(repData.finishSales).slice(0, 8);
    const nextSess = Object.assign({}, ctx.session || {}, { step: 'awaiting_bill_no' });

    if (bills.length === 0) {
        return sendTextBotReply(ctx, `🔎 Please type the *Bill Number* you want to check for *${active.name || active.code}*:`, false, { botSession: nextSess });
    }
    const rows = bills.map(b => ({
        id: `rep_bill:${b.billNo}`.slice(0, 200),
        title: `Bill ${b.billNo}`.slice(0, 24),
        description: `${formatShortDate(b.dt)} • ${b.pcs} pc • ₹${Math.round(b.netAmt).toLocaleString('en-IN')}`.slice(0, 72)
    }));
    rows.push({ id: 'menu_reports', title: '📊 All Reports', description: 'Back to ERP Reports menu' });

    return sendListBotReply(
        ctx,
        'Check Any Bill Details',
        `🔎 Select a recent bill for *${active.name || active.code}*, or type any *Bill Number* (e.g. \`1045\`):`,
        'Verified account lookup only',
        'Choose Bill',
        'Recent Bills',
        rows,
        { botSession: nextSess }
    );
}

async function handleBillDetailReply(ctx, rawBillNo) {
    const cleanBillNo = String(rawBillNo || '').trim();
    if (!cleanBillNo) return promptBillNoAsk(ctx);
    const clearSess = Object.assign({}, ctx.session || {}, { step: '' });
    ctx.session = clearSess;
    return sendVerifiedPartyReportPdfs(ctx, ['bill'], cleanBillNo, { botSession: clearSess });
}

async function handleLrReply(ctx) {
    return sendVerifiedPartyReportPdfs(ctx, ['lr']);
}

async function processInboundBotFlow(params) {
    const {
        db, admin, http, msg, chatId, phone10, waId, bsuid, profileName,
        parsed, existingChat, isFirstEverInbound, resolvedPartyCode, resolvedPartyName, verifiedAccounts
    } = params;

    const recipientId = waId || bsuid || chatId;
    if (!recipientId) return;

    const accessToken = String(process.env.WA_ACCESS_TOKEN || '').trim();
    const phoneNumberId = String(process.env.WA_PHONE_NUMBER_ID || '').trim();
    if (!accessToken || !phoneNumberId) return;

    const [botCfg, tier] = await Promise.all([
        getBotConfig(db),
        resolveCustomerTier(db, phone10, { verifiedAccounts, resolvedPartyCode })
    ]);

    const session = (existingChat && existingChat.botSession && typeof existingChat.botSession === 'object')
        ? Object.assign({}, existingChat.botSession)
        : {};

    const ctx = {
        db, admin, http, botCfg, tier, chatId, phone10, waId, bsuid,
        profileName, recipientId, resolvedPartyCode, resolvedPartyName,
        verifiedAccounts: Array.isArray(verifiedAccounts) ? verifiedAccounts : [],
        session
    };

    // Native WhatsApp Cart order webhook
    if (msg && msg.type === 'order') {
        await handleNativeCartOrder(ctx, msg);
        return;
    }

    if (botCfg.enabled === false) return;

    const triggerId = String(parsed.triggerId || '').trim();
    const triggerLower = triggerId.toLowerCase();
    const rawText = String(parsed.text || '').trim();
    const txtLower = rawText.toLowerCase();

    const isExplicitGreetingOrMenu = /^(menu|start|0|#|hi+|hello|hey|namaste|namaskar|hlo)\b/i.test(txtLower) || /\bmain menu\b/i.test(txtLower);
    const isExplicitBypassPause = Boolean(triggerLower) || isExplicitGreetingOrMenu;

    if (existingChat && existingChat.botPaused === true && !isExplicitBypassPause) {
        return;
    }

    const nowMs = Date.now();
    const humanPauseMs = Math.max(0, Number(botCfg.humanPauseMinutes ?? 30)) * 60000;
    const lastHumanMs = Number(existingChat && existingChat.lastManualOutboundMs || 0);
    if (!isExplicitBypassPause && humanPauseMs > 0 && lastHumanMs > 0 && (nowMs - lastHumanMs) < humanPauseMs) {
        return;
    }

    // Fire-and-forget read receipt + typing indicator for immediate customer feedback
    if (msg && msg.id && http) {
        const typingUrl = `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(phoneNumberId)}/messages`;
        http.post(typingUrl, {
            messaging_product: 'whatsapp',
            status: 'read',
            message_id: String(msg.id),
            typing_indicator: { type: 'text' }
        }, {
            headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
            timeout: 5000
        }).catch(() => null);
    }

    // 1. Check referred_product context from Catalog share
    const refProdId = msg && msg.context && msg.context.referred_product && msg.context.referred_product.product_retailer_id;
    if (refProdId) {
        const catalog = await getProductsCatalog(db, false);
        const prod = findProductInCatalog(catalog, refProdId);
        if (prod) {
            await sendSingleProductView(ctx, prod);
            return;
        }
    }

    // 2. Interactive button/list/flow routing
    if (triggerLower === 'nfm_reply' || (msg && msg.type === 'interactive' && msg.interactive && msg.interactive.type === 'nfm_reply')) {
        let nfm = (parsed && parsed.nfmResponse && typeof parsed.nfmResponse === 'object') ? parsed.nfmResponse : null;
        if (!nfm && msg && msg.interactive && msg.interactive.nfm_reply && msg.interactive.nfm_reply.response_json) {
            try { nfm = JSON.parse(String(msg.interactive.nfm_reply.response_json)); } catch (e) { nfm = {}; }
        }
        nfm = nfm || {};
        if (nfm.flow_type === 'categories' || Array.isArray(nfm.categories) || Array.isArray(nfm.categories_more)) {
            const rawPicked = []
                .concat(Array.isArray(nfm.categories) ? nfm.categories : [])
                .concat(Array.isArray(nfm.categories_more) ? nfm.categories_more : []);
            const selNames = Array.from(new Set(
                rawPicked.map(x => String(x || '').trim()).filter(x => x && x !== '__none__')
            ));
            if (selNames.length === 0) {
                await sendTextBotReply(ctx, 'Please tick at least 1 saree category to browse.', false);
                await sendCategoriesFlow(ctx);
                return;
            }
            const catalog = await getProductsCatalog(db, false);
            const nextSess = Object.assign({}, session, { multiCats: [], lastMultiCats: selNames });
            ctx.session = nextSess;
            await db.collection('WhatsAppChats').doc(chatId).set({ botSession: nextSess }, { merge: true }).catch(() => null);
            await sendCategoryWiseCarousels(ctx, catalog, selNames);
            return;
        }
        const rawReports = Array.isArray(nfm.reports) ? nfm.reports : [];
        const rawBillStr = String(nfm.bill_no || '').trim();
        const billTokens = rawBillStr ? rawBillStr.split(/[\s,;]+/).map(s => s.trim()).filter(Boolean) : [];
        const combined = normalizeReportTypes(rawReports);
        if (billTokens.length > 0 && !combined.includes('bill')) combined.push('bill');
        if (combined.length === 0) {
            await sendTextBotReply(ctx, 'Please tick at least 1 report or enter a Bill No.', false);
            await sendReportsFlow(ctx);
            return;
        }
        await sendVerifiedPartyReportPdfs(ctx, combined, billTokens.join(', '));
        return;
    }
    if (triggerLower === 'menu_main') {
        await sendMainMenu(ctx);
        return;
    }
    if (triggerLower === 'menu_reports') {
        await sendReportsMenu(ctx);
        return;
    }
    if (triggerLower === 'rep_switch_ask') {
        await sendSwitchFirmMenu(ctx);
        return;
    }
    if (triggerLower.startsWith('rep_pick:')) {
        const pickIdx = parseInt(triggerLower.split(':')[1], 10) || 0;
        const list = getVerifiedAccountsList(ctx);
        const chosen = list[pickIdx];
        if (chosen) {
            ctx.session = Object.assign({}, session, { activePartyCode: chosen.code, activePartyName: chosen.name, step: '' });
            await ctx.db.collection('WhatsAppChats').doc(ctx.chatId).set({
                partyCode: chosen.code,
                partyName: chosen.name,
                botSession: ctx.session
            }, { merge: true });
        }
        await sendReportsMenu(ctx);
        return;
    }
    if (triggerLower === 'rep_bundle_all') {
        const clearSel = Object.assign({}, session, { multiReports: [], step: '' });
        ctx.session = clearSel;
        await sendVerifiedPartyReportPdfs(ctx, ['os', 'ledger', 'sales', 'lr'], '', { botSession: clearSel });
        return;
    }
    if (triggerLower === 'rep_multi_open') {
        if (String(botCfg.reportsFlowId || '').trim()) {
            await sendReportsFlow(ctx);
            return;
        }
        const curSel = Array.isArray(session.multiReports) && session.multiReports.length > 0 ? session.multiReports : ['os', 'ledger'];
        await sendMultiSelectReportsMenu(ctx, curSel);
        return;
    }
    if (triggerLower.startsWith('rep_multi_toggle:')) {
        const togType = triggerLower.split(':')[1];
        const curSel = Array.isArray(session.multiReports) ? session.multiReports.slice() : [];
        const idx = curSel.indexOf(togType);
        if (idx >= 0) curSel.splice(idx, 1);
        else if (['os', 'ledger', 'sales', 'lr'].includes(togType)) curSel.push(togType);
        await sendMultiSelectReportsMenu(ctx, curSel);
        return;
    }
    if (triggerLower === 'rep_multi_send') {
        const curSel = Array.isArray(session.multiReports) && session.multiReports.length > 0 ? session.multiReports.slice() : ['os', 'ledger'];
        const clearSel = Object.assign({}, session, { multiReports: [], step: '' });
        ctx.session = clearSel;
        await sendVerifiedPartyReportPdfs(ctx, curSel, '', { botSession: clearSel });
        return;
    }
    if (triggerLower === 'rep_os' || triggerLower === 'menu_os') {
        await handleOsReply(ctx);
        return;
    }
    if (triggerLower === 'rep_ledger' || triggerLower.startsWith('rep_ledger_page:')) {
        await handleLedgerReply(ctx);
        return;
    }
    if (triggerLower === 'rep_sales') {
        await handleSalesReply(ctx);
        return;
    }
    if (triggerLower === 'rep_lr' || triggerLower === 'menu_lr') {
        await handleLrReply(ctx);
        return;
    }
    if (triggerLower === 'rep_bill_ask') {
        await promptBillNoAsk(ctx);
        return;
    }
    if (triggerLower.startsWith('rep_bill:')) {
        await handleBillDetailReply(ctx, triggerId.slice(9));
        return;
    }
    if (triggerLower === 'menu_categories') {
        if (botCfg.enableProductBrowser === false) {
            await sendTextBotReply(ctx, `🛍️ Browse our live collection on App:\n${botCfg.catalogUrl}`, true);
            return;
        }
        await sendCategoriesPage(ctx, 0);
        return;
    }
    if (triggerLower.startsWith('cat_page:')) {
        await sendCategoriesPage(ctx, parseInt(triggerLower.split(':')[1], 10) || 0);
        return;
    }
    if (triggerLower.startsWith('cat_multi_open:')) {
        const page = parseInt(triggerLower.split(':')[1], 10) || 0;
        const curSel = Array.isArray(session.multiCats) ? session.multiCats : [];
        await sendMultiSelectCategoriesMenu(ctx, page, curSel);
        return;
    }
    if (triggerLower.startsWith('cat_multi_toggle:')) {
        const parts = triggerLower.split(':');
        const catIdx = parseInt(parts[1], 10) || 0;
        const page = parseInt(parts[2], 10) || 0;
        const catalog = await getProductsCatalog(db, false);
        const cat = catalog.cats[catIdx];
        const curSel = Array.isArray(session.multiCats) ? session.multiCats.slice() : [];
        if (cat) {
            const idx = curSel.indexOf(cat.name);
            if (idx >= 0) curSel.splice(idx, 1);
            else curSel.push(cat.name);
        }
        await sendMultiSelectCategoriesMenu(ctx, page, curSel);
        return;
    }
    if (triggerLower === 'cat_multi_send' || triggerLower.startsWith('mcat_page:')) {
        const isPage = triggerLower.startsWith('mcat_page:');
        const offset = isPage ? (parseInt(triggerLower.split(':')[1], 10) || 0) : 0;
        const selNames = isPage
            ? (Array.isArray(session.lastMultiCats) ? session.lastMultiCats : [])
            : (Array.isArray(session.multiCats) ? session.multiCats : []);
        if (selNames.length === 0) {
            await sendCategoriesPage(ctx, 0);
            return;
        }
        const catalog = await getProductsCatalog(db, false);
        if (!isPage) {
            const nextSess = Object.assign({}, session, { multiCats: [], lastMultiCats: selNames });
            ctx.session = nextSess;
            await db.collection('WhatsAppChats').doc(chatId).set({ botSession: nextSess }, { merge: true }).catch(() => null);
        }
        await sendCategoryWiseCarousels(ctx, catalog, selNames);
        return;
    }
    if (triggerLower.startsWith('cat:')) {
        const catIdx = parseInt(triggerLower.split(':')[1], 10) || 0;
        const catalog = await getProductsCatalog(db, false);
        const cat = catalog.cats[catIdx];
        if (!cat || !cat.items.length) {
            await sendCategoriesPage(ctx, 0);
            return;
        }
        await sendProductsCarouselOrFallback(ctx, cat.items, {
            label: cat.name,
            offset: 0,
            catIdx,
            sendFallbackListFn: () => sendCategoryProductsPage(ctx, catIdx, 0)
        });
        return;
    }
    if (triggerLower.startsWith('cat_list_page:')) {
        const parts = triggerLower.split(':');
        await sendCategoryProductsPage(ctx, parseInt(parts[1], 10) || 0, parseInt(parts[2], 10) || 0);
        return;
    }
    if (triggerLower.startsWith('prod_page:')) {
        const parts = triggerLower.split(':');
        const catIdx = parseInt(parts[1], 10) || 0;
        const offset = parseInt(parts[2], 10) || 0;
        const catalog = await getProductsCatalog(db, false);
        const cat = catalog.cats[catIdx];
        if (!cat || !cat.items.length) {
            await sendCategoriesPage(ctx, 0);
            return;
        }
        await sendProductsCarouselOrFallback(ctx, cat.items, {
            label: cat.name,
            offset,
            catIdx,
            sendFallbackListFn: () => sendCategoryProductsPage(ctx, catIdx, Math.floor(offset / 9))
        });
        return;
    }
    if (triggerLower.startsWith('search_page:')) {
        const offset = parseInt(triggerLower.split(':')[1], 10) || 0;
        const qSaved = String((session && session.lastSearchQuery) || '').trim().toLowerCase();
        if (!qSaved) {
            await sendCategoriesPage(ctx, 0);
            return;
        }
        const catalog = await getProductsCatalog(db, false);
        const matches = catalog.active.filter(p => `${p.name || ''} ${p.sku || ''} ${p.cat || ''}`.toLowerCase().includes(qSaved));
        if (matches.length === 0) {
            await sendCategoriesPage(ctx, 0);
            return;
        }
        if (matches.length === 1) {
            await sendSingleProductView(ctx, matches[0]);
            return;
        }
        await sendProductsCarouselOrFallback(ctx, matches, {
            label: `Matches for "${session.lastSearchQuery.slice(0, 18)}"`,
            offset,
            searchQuery: session.lastSearchQuery,
            sendFallbackListFn: () => {
                const startList = Math.min(Math.max(0, offset), Math.max(0, matches.length - 1));
                const rows = matches.slice(startList, startList + 9).map(p => ({
                    id: `prod:${p.docId}`,
                    title: String(p.name || p.docId).slice(0, 24),
                    description: `${p.cat || 'Saree'} • ₹${getTierPriceForProduct(p, tier).toLocaleString('en-IN')}`.slice(0, 72)
                }));
                rows.push({ id: 'menu_categories', title: '⬅️ All Categories', description: 'Browse all categories' });
                return sendListBotReply(
                    ctx,
                    `Matches for "${session.lastSearchQuery.slice(0, 20)}"`,
                    `Found *${matches.length}* active products matching "${session.lastSearchQuery}":`,
                    'Tap any product to see HD photo & ready designs',
                    'View Results',
                    'Matching Products',
                    rows
                );
            }
        });
        return;
    }
    if (triggerLower.startsWith('prod:')) {
        const docId = triggerId.slice(5);
        const catalog = await getProductsCatalog(db, false);
        const p = findProductInCatalog(catalog, docId);
        if (p) await sendSingleProductView(ctx, p);
        else await sendTextBotReply(ctx, 'Sorry, this catalog is currently packed/unavailable. Type *menu* to browse.', false);
        return;
    }
    if (triggerLower.startsWith('prod_designs:')) {
        const parts = triggerId.split(':');
        await sendProductReadyDesigns(ctx, parts[1]);
        return;
    }
    if (triggerLower.startsWith('prod_order_link:')) {
        const docId = triggerId.slice(16);
        const catalog = await getProductsCatalog(db, false);
        const p = findProductInCatalog(catalog, docId);
        if (!p) {
            await sendTextBotReply(ctx, 'Sorry, this catalog is currently packed/unavailable. Type *menu* to browse.', false);
            return;
        }
        const baseAppUrl = String((botCfg && botCfg.catalogUrl) || DEFAULT_BOT_CONFIG.catalogUrl).replace(/\/+$/, '');
        const appLink = `${baseAppUrl}/?pid=${encodeURIComponent(p.docId)}`;
        await sendProductOrderCta(
            ctx,
            p,
            buildAppShareStyleProductMessage(p, tier, getReadyDesignNames(p).length, appLink),
            'Tap Order Now to select designs & quantity on App'
        );
        return;
    }
    if (triggerLower.startsWith('prod_order:')) {
        if (botCfg.enableGuidedOrders === false) {
            await sendTextBotReply(ctx, '🛒 Direct WhatsApp bot orders are currently disabled. Please reply with your requirement and our team will take your order!', false);
            return;
        }
        const docId = triggerId.slice(11);
        const catalog = await getProductsCatalog(db, false);
        const p = findProductInCatalog(catalog, docId);
        if (!p) {
            await sendTextBotReply(ctx, 'Product not available right now. Type *menu* to browse.', false);
            return;
        }
        const rate = getTierPriceForProduct(p, tier);
        const nextSess = Object.assign({}, session, {
            step: 'awaiting_order_qty',
            productId: p.docId,
            productName: String(p.name || p.docId),
            productRate: rate,
            draftOrderItems: Array.isArray(session.draftOrderItems) ? session.draftOrderItems : []
        });
        await sendTextBotReply(
            ctx,
            `🛒 Ordering *${p.name}* (₹${rate.toLocaleString('en-IN')})\nPlease reply with *Design No. & Quantity* (e.g., \`D2 10\` or \`All 12\`).`,
            false,
            { botSession: nextSess }
        );
        return;
    }
    if (triggerLower === 'ord_cancel') {
        await sendTextBotReply(ctx, '❌ Draft order cancelled. Type *menu* anytime to browse catalogs.', false, { botSession: null });
        return;
    }
    if (triggerLower === 'ord_confirm') {
        if (!resolvedPartyCode && !session.firmInfo) {
            const nextSess = Object.assign({}, session, { step: 'awaiting_order_firm' });
            await sendTextBotReply(ctx, '📝 Almost done! Please reply once with your *Firm Name & City* to confirm your order.', false, { botSession: nextSess });
            return;
        }
        await finalizeBotOrder(ctx, session, '');
        return;
    }
    if (triggerLower === 'menu_wa_catalog') {
        if (botCfg.catalogConnected === true) {
            try {
                await sendBotMessageAndLog(
                    ctx,
                    {
                        messaging_product: 'whatsapp',
                        recipient_type: 'individual',
                        to: recipientId,
                        type: 'interactive',
                        interactive: {
                            type: 'catalog_message',
                            body: { text: 'Browse *Durga Sarees* Wholesale Catalog directly on WhatsApp and add items to your cart!' },
                            footer: { text: 'Retail/Party rates auto-verified on checkout' },
                            action: { name: 'catalog_message' }
                        }
                    },
                    '[WhatsApp Catalog Message Sent]',
                    'interactive',
                    null,
                    null
                );
                return;
            } catch (catErr) {
                const detail = (catErr && catErr.response && catErr.response.data)
                    ? JSON.stringify(catErr.response.data)
                    : String(catErr && catErr.message || catErr || 'Catalog error');
                console.warn('WhatsApp catalog_message fallback:', detail);
                logWhatsAppSystemError(db, 'WhatsApp Catalog Error', detail, phone10, 'whatsapp-bot');
                await db.collection('WhatsAppChats').doc(chatId).set({
                    lastBotError: detail.slice(0, 800),
                    lastBotErrorAtMs: Date.now()
                }, { merge: true }).catch(() => null);
            }
        }
        await sendTextBotReply(ctx, `🏬 WhatsApp Native Catalog is opening soon! Meanwhile browse live designs on App:\n${botCfg.catalogUrl}`, true);
        if (botCfg.enableProductBrowser !== false) await sendCategoriesPage(ctx, 0);
        return;
    }
    if (triggerLower === 'menu_catalog') {
        await sendTextBotReply(ctx, `🛍️ *Durga Sarees Wholesale Catalog*\n\n• Web Catalog: ${botCfg.catalogUrl}\n• Android App (Play Store): ${botCfg.playStoreUrl}\n\nReply with any *design name or number* for wholesale rates.`, true);
        return;
    }
    if (triggerLower === 'menu_office' || triggerLower === 'menu_agent') {
        await sendOfficeSupportReply(ctx);
        return;
    }

    // 3. Multi-step text replies (unless overridden by explicit menu/keyword command)
    if (!isExplicitGreetingOrMenu && session.step === 'awaiting_bill_no' && rawText.length >= 1) {
        const cleanedBill = rawText.replace(/^bill\s*(?:no\.?|#|:)?\s*/i, '').trim();
        await handleBillDetailReply(ctx, cleanedBill);
        return;
    }
    if (!isExplicitGreetingOrMenu && session.step === 'awaiting_order_firm' && rawText.length >= 3) {
        await finalizeBotOrder(ctx, session, rawText);
        return;
    }

    if (!isExplicitGreetingOrMenu && botCfg.enableGuidedOrders !== false && session.step === 'awaiting_order_qty' && session.productId) {
        const mQty = rawText.match(/^(?:([a-zA-Z0-9_-]+)\s*[-:,]?\s*)?(\d+)\s*(?:pcs|pc|saree|sarees|nos)?$/i)
            || rawText.match(/^(\d+)\s+([a-zA-Z0-9_-]+)$/i);
        let design = 'All';
        let qty = 0;
        if (mQty) {
            if (/^\d+$/.test(mQty[1]) && mQty[2] && !/^\d+$/.test(mQty[2])) {
                qty = parseInt(mQty[1], 10);
                design = mQty[2];
            } else {
                design = mQty[1] || 'All';
                qty = parseInt(mQty[2], 10);
            }
        }
        if (qty > 0) {
            const draft = Array.isArray(session.draftOrderItems) ? session.draftOrderItems.slice() : [];
            draft.push({
                docId: session.productId,
                name: session.productName || session.productId,
                design,
                qty,
                rate: Number(session.productRate) || 0
            });
            const nextSess = Object.assign({}, session, { step: 'draft_review', draftOrderItems: draft, firmInfo: session.firmInfo || '' });
            await ctx.db.collection('WhatsAppChats').doc(ctx.chatId).set({ botSession: nextSess }, { merge: true });
            await promptDraftSummary(ctx, draft);
            return;
        }
    }

    // 4. Keyword intents
    if (/^(menu|start|0|#)$/i.test(txtLower) || /\bmain menu\b/i.test(txtLower)) {
        await sendMainMenu(ctx);
        return;
    }
    if (/^(switch|switch firm|change firm)$/i.test(txtLower)) {
        await sendSwitchFirmMenu(ctx);
        return;
    }
    if (/^(reports?|my reports?|accounts?)$/i.test(txtLower)) {
        await sendReportsMenu(ctx);
        return;
    }
    const billKwMatch = rawText.match(/^(?:bill|inv|invoice)\s*(?:no\.?|#|:)?\s*([a-zA-Z0-9\/-]+)$/i);
    if (billKwMatch && billKwMatch[1]) {
        await handleBillDetailReply(ctx, billKwMatch[1]);
        return;
    }
    if (/\b(categories|category|browse)\b/i.test(txtLower)) {
        if (botCfg.enableProductBrowser !== false) await sendCategoriesPage(ctx, 0);
        else await sendTextBotReply(ctx, `🛍️ Browse our collection on App:\n${botCfg.catalogUrl}`, true);
        return;
    }
    if (/\b(catalog|catalogue|design|photo|saree|rate|price|new)\b/i.test(txtLower)) {
        if (botCfg.enableProductBrowser !== false) {
            await sendCategoriesPage(ctx, 0);
        } else {
            await sendTextBotReply(ctx, `🛍️ *Durga Sarees Wholesale Catalog*\n\n• Web Catalog: ${botCfg.catalogUrl}\n• Android App (Play Store): ${botCfg.playStoreUrl}\n\nReply with any *design name or number* for wholesale rates.`, true);
        }
        return;
    }
    if (/^(all\s*reports?|all\s*pdfs?|send\s*all(\s*reports?|\s*pdfs?)?)$/i.test(txtLower)) {
        await sendVerifiedPartyReportPdfs(ctx, ['os', 'ledger', 'sales', 'lr']);
        return;
    }
    const multiTextTypes = [];
    if (/\b(os|o\/s|outstanding|balance|payment|due|hisab)\b/i.test(txtLower)) multiTextTypes.push('os');
    if (/\b(ledger|statement|khata)\b/i.test(txtLower)) multiTextTypes.push('ledger');
    if (/\b(sales|finish sales|invoices)\b/i.test(txtLower)) multiTextTypes.push('sales');
    if (/\b(lr|bilty|dispatch|transport|parcel|tracking)\b/i.test(txtLower)) multiTextTypes.push('lr');
    if (multiTextTypes.length > 0) {
        await sendVerifiedPartyReportPdfs(ctx, multiTextTypes);
        return;
    }
    if (/\b(bill|bills|invoice)\b/i.test(txtLower)) {
        await promptBillNoAsk(ctx);
        return;
    }
    if (/\b(address|location|timing|time|office|gst|bank|contact|call|agent|instagram|insta|map|maps)\b/i.test(txtLower)) {
        await sendOfficeSupportReply(ctx);
        return;
    }

    // 5. Greeting or first-ever message (respect 6h cooldown unless explicit greeting word hi/hello/namaste)
    const isExplicitHi = /^(hi+|hello|hey|namaste|namaskar|hlo)\b/i.test(txtLower);
    if (isExplicitHi || isFirstEverInbound) {
        const cooldownMs = Math.max(0, Number(botCfg.cooldownHours ?? 6)) * 3600000;
        const lastMenuMs = Number(existingChat && existingChat.lastBotMenuAtMs || 0);
        if (isExplicitHi || cooldownMs === 0 || lastMenuMs === 0 || (nowMs - lastMenuMs) >= cooldownMs) {
            await sendMainMenu(ctx);
            return;
        }
    }

    // 6. Free-text Product / SKU search (>= 2 chars)
    if (botCfg.enableProductBrowser !== false && rawText.length >= 2 && rawText.length <= 40 && !/^\[/.test(rawText)) {
        const catalog = await getProductsCatalog(db, false);
        const q = txtLower.trim();
        const exactSku = catalog.bySku.get(q.toUpperCase());
        if (exactSku && !isProductOutOfStock(exactSku)) {
            await sendSingleProductView(ctx, exactSku);
            return;
        }
        const exactName = catalog.active.find(p => String(p.name || '').trim().toLowerCase() === q);
        if (exactName) {
            await sendSingleProductView(ctx, exactName);
            return;
        }
        const matches = catalog.active.filter(p => {
            const hay = `${p.name || ''} ${p.sku || ''} ${p.cat || ''}`.toLowerCase();
            return hay.includes(q);
        });
        if (matches.length === 1) {
            await sendSingleProductView(ctx, matches[0]);
            return;
        }
        if (matches.length > 1) {
            await sendProductsCarouselOrFallback(ctx, matches, {
                label: `Matches for "${rawText.slice(0, 18)}"`,
                offset: 0,
                searchQuery: rawText,
                sendFallbackListFn: () => {
                    const rows = matches.slice(0, 9).map(p => ({
                        id: `prod:${p.docId}`,
                        title: String(p.name || p.docId).slice(0, 24),
                        description: `${p.cat || 'Saree'} • ₹${getTierPriceForProduct(p, tier).toLocaleString('en-IN')}`.slice(0, 72)
                    }));
                    rows.push({ id: 'menu_categories', title: '⬅️ All Categories', description: 'Browse all categories' });
                    return sendListBotReply(
                        ctx,
                        `Matches for "${rawText.slice(0, 20)}"`,
                        `Found *${matches.length}* active products matching "${rawText}":`,
                        'Tap any product to see HD photo & ready designs',
                        'View Results',
                        'Matching Products',
                        rows
                    );
                }
            });
            return;
        }
    }
}

function csvCell(val) {
    const s = String(val == null ? '' : val).replace(/\r?\n/g, ' ').trim();
    if (/[",]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
}

const META_FEED_CACHE_TTL_MS = 10 * 60 * 1000;
let _metaFeedCache = { ts: 0, csv: '', debug: null };

async function generateMetaCatalogCsv(db, admin, options = {}) {
    const nowMs = Date.now();
    const forceRefresh = Boolean(options && options.forceRefresh);
    const includeDebug = Boolean(options && options.includeDebug);
    if (!forceRefresh && !includeDebug && _metaFeedCache.csv && (nowMs - _metaFeedCache.ts) < META_FEED_CACHE_TTL_MS) {
        return _metaFeedCache.csv;
    }

    const catalog = await getProductsCatalog(db, forceRefresh);
    const folderMap = await getJpgFolderMap(admin, forceRefresh);

    // Filter out Wix Import / Temp / Unnamed and deduplicate by (section, name) matching www/app.js
    const dedupMap = new Map();
    let skippedWixOrDup = 0;
    const duplicateNames = [];
    for (const rawProd of catalog.all) {
        const rawName = String(rawProd && rawProd.name || '').trim();
        const nameLower = rawName.toLowerCase();
        const isWix = !rawName || nameLower === 'temp' || nameLower === 'unnamed'
            || JSON.stringify(rawProd).toLowerCase().includes('wix import');
        if (isWix) {
            skippedWixOrDup++;
            continue;
        }
        const sec = String(rawProd.section || 'sarees').trim().toLowerCase();
        const normKey = `${sec}::${nameLower}`;
        const existing = dedupMap.get(normKey);
        if (existing) {
            skippedWixOrDup++;
            if (duplicateNames.length < 25) duplicateNames.push(`${rawName} (${sec})`);
            // Merge positive stock & prefer doc with richer metadata/gridUrl
            const mergedStock = Object.assign({}, existing.stock || {});
            Object.entries(rawProd.stock || {}).forEach(([sk, sv]) => {
                if (Number(sv) > 0 || mergedStock[sk] === undefined) mergedStock[sk] = sv;
            });
            const winner = (!existing.gridUrl && rawProd.gridUrl) || ((Number(rawProd.price) || 0) > (Number(existing.price) || 0) && !existing.price)
                ? Object.assign({}, existing, rawProd, { stock: mergedStock })
                : Object.assign({}, existing, { stock: mergedStock });
            dedupMap.set(normKey, winner);
            continue;
        }
        dedupMap.set(normKey, rawProd);
    }

    const header = [
        'id', 'title', 'description', 'availability', 'condition', 'price',
        'link', 'image_link', 'additional_image_link', 'brand', 'product_type', 'custom_label_0'
    ].join(',');
    const lines = [header];

    let skippedNoJpg = 0;
    let skippedZeroPrice = 0;
    const missingJpgNames = [];
    const zeroPriceNames = [];

    for (const p of dedupMap.values()) {
        const title = String(p.name || '').trim();
        const retailPrice = Number(p.price) || 0;
        if (retailPrice <= 0) {
            skippedZeroPrice++;
            if (zeroPriceNames.length < 25) zeroPriceNames.push(title);
            continue; // Strictly public Retail price only
        }

        const folders = getProductFolders(p);
        const searchFolders = [...folders.jpgFolders, folders.zoom, folders.grid]
            .filter((v, i, a) => v && a.indexOf(v) === i);
        const jpgPool = [];
        const seenFull = new Set();
        searchFolders.forEach(fld => {
            const list = folderMap.get(String(fld).toLowerCase());
            if (!list) return;
            list.forEach(it => {
                if (!seenFull.has(it.fullPath)) {
                    seenFull.add(it.fullPath);
                    jpgPool.push(it);
                }
            });
        });

        let coverPath = '';
        if (p.coverDesignId && String(p.coverDesignId).toLowerCase() !== 'none') {
            const m = jpgPool.find(it => isSameDesign(it.name, p.coverDesignId));
            if (m) coverPath = m.fullPath;
        }
        if (!coverPath) {
            const c = jpgPool.find(it => isSameDesign(it.name, 'cover') || isSameDesign(it.name, 'cover1'));
            if (c) coverPath = c.fullPath;
        }
        if (!coverPath && jpgPool.length > 0) coverPath = jpgPool[0].fullPath;

        if (!coverPath) {
            skippedNoJpg++;
            if (missingJpgNames.length < 25) missingJpgNames.push(title);
            continue; // Never emit .webp or empty image_link rows to Meta
        }

        // Collect up to 10 unique ready-design JPG URLs (excluding cover) for swipeable catalog carousel
        const additionalUrls = [];
        const seenAdd = new Set([coverPath]);
        const readyNames = getReadyDesignNames(p);
        for (const dName of readyNames) {
            if (additionalUrls.length >= 10) break;
            const dHit = jpgPool.find(it => isSameDesign(it.name, dName) && !seenAdd.has(it.fullPath));
            if (dHit) {
                seenAdd.add(dHit.fullPath);
                additionalUrls.push(encodeStorageObjectUrl(dHit.fullPath));
            }
        }
        if (additionalUrls.length < 10) {
            for (const it of jpgPool) {
                if (additionalUrls.length >= 10) break;
                if (seenAdd.has(it.fullPath) || /^cover\d*\./i.test(it.name)) continue;
                seenAdd.add(it.fullPath);
                additionalUrls.push(encodeStorageObjectUrl(it.fullPath));
            }
        }

        const availability = isProductOutOfStock(p) ? 'out of stock' : 'in stock';
        const specs = buildProductSpecsLine(p);
        const descParts = [
            p.sku ? `SKU: ${p.sku}` : '',
            p.packing ? `Packing: ${p.packing}` : '',
            specs
        ].filter(Boolean);
        const description = descParts.join(' | ') || `${title} - Durga Sarees Wholesale`;
        const link = `https://durga-sarees.web.app/?pid=${encodeURIComponent(p.docId)}`;
        const catName = String(p.cat || 'Sarees').trim() || 'Sarees';

        lines.push([
            csvCell(p.docId),
            csvCell(title.slice(0, 150)),
            csvCell(description.slice(0, 5000)),
            csvCell(availability),
            csvCell('new'),
            csvCell(`${retailPrice} INR`),
            csvCell(link),
            csvCell(encodeStorageObjectUrl(coverPath)),
            csvCell(additionalUrls.join(',')),
            csvCell('Durga Sarees'),
            csvCell(`Sarees > ${catName}`),
            csvCell(catName)
        ].join(','));
    }

    const csv = lines.join('\n');
    const debug = {
        totalDocs: catalog.all.length,
        exportedCount: lines.length - 1,
        skippedNoJpg,
        skippedZeroPrice,
        skippedWixOrDup,
        missingJpgNames,
        zeroPriceNames,
        duplicateNames
    };
    _metaFeedCache = { ts: Date.now(), csv, debug };
    if (includeDebug) {
        return { csv, debug };
    }
    return csv;
}

module.exports = {
    DEFAULT_BOT_CONFIG,
    processInboundBotFlow,
    generateMetaCatalogCsv,
    logWhatsAppSystemError,
    verifyWaClickToken,
    sendProductReadyDesigns,
    getBotConfig,
    resolveCustomerTier,
    prewarmBotCaches
};
