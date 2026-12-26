const crypto = require('crypto');

const STORAGE_BUCKET = 'durga-sarees.firebasestorage.app';
const GRAPH_VERSION = 'v25.0';
const CATALOG_CACHE_TTL_MS = 3 * 60 * 1000;

const DEFAULT_BOT_CONFIG = {
    enabled: true,
    cooldownHours: 6,
    humanPauseMinutes: 30,
    catalogConnected: false,
    enableProductBrowser: true,
    enableErpReports: true,
    enableGuidedOrders: true,
    welcomeMessage: 'Namaste {{party}} 🙏\nWelcome to *Durga Sarees, Surat*.\nBrowse wholesale designs, check live O/S, Ledger, Sales, LR & Bills, or place orders directly below:',
    productCaptionTemplate: '*{{name}}*\nSKU: {{sku}}\nRate: ₹{{rate}} | Packing: {{packing}}\n{{specs}}\nReady Designs: {{readyCount}}\n\nView all HD designs & order on App:\n{{appLink}}',
    officeAddress: '1st Floor, Durga House, FP 48, Behind Sai Khati Market, Near Water Tank, Umarwada, Ring Road, Surat',
    officeHours: 'Mon–Sat, 10:00 AM – 7:30 PM IST',
    catalogUrl: 'https://durga-sarees.web.app',
    playStoreUrl: 'https://play.google.com/store/apps/details?id=com.durgasarees.catalog'
};

let _productsCache = { ts: 0, all: [], active: [], cats: [], byId: new Map(), byIdLower: new Map(), bySku: new Map() };
let _folderFilesCache = new Map(); // folder -> { ts, files: [{ name, lower, ext }] }

function sanitizeDocId(raw) {
    return String(raw || '').trim().replace(/[/.#$[\]]+/g, '_');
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
    if ((c1 === 'cover' || c1 === 'cover1') && (c2 === 'cover' || c2 === 'cover1')) return true;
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
                return {
                    fullPath: f.name,
                    name,
                    lower: name.toLowerCase(),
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
        const prod = Object.assign({ docId: doc.id }, d);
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

    active.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
    const cats = Array.from(catMap.entries())
        .map(([name, items]) => ({
            name,
            items: items.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')))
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

async function resolveCustomerTier(db, phone10) {
    if (!phone10 || phone10.length !== 10) return 'retail';
    try {
        const e164 = `+91${phone10}`;
        const [u1, u2] = await Promise.all([
            db.collection('Users').doc(e164).get().catch(() => null),
            db.collection('Users').doc(phone10).get().catch(() => null)
        ]);
        const d = (u1 && u1.exists ? u1.data() : null) || (u2 && u2.exists ? u2.data() : null);
        if (!d) return 'retail';
        const isApproved = d.isApproved === true || d.approvalStatus === 'approved' || d.isAdmin === true || d.isStaff === true;
        if (!isApproved) return 'retail';
        const tier = String(d.pricingTier || 'retail').trim().toLowerCase();
        if (tier === 'super_b2b' || tier === 'b2b') return tier;
        return 'retail';
    } catch (e) {
        return 'retail';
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

function formatProductCaption(botCfg, p, tier, readyCount) {
    const tpl = String(botCfg.productCaptionTemplate || DEFAULT_BOT_CONFIG.productCaptionTemplate);
    const rate = getTierPriceForProduct(p, tier);
    const specs = buildProductSpecsLine(p);
    const baseApp = String(botCfg.catalogUrl || 'https://durga-sarees.web.app').replace(/\/+$/, '');
    const appLink = `${baseApp}/?pid=${encodeURIComponent(p.docId)}`;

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
        rows.push({ id: 'menu_categories', title: '🛍️ Browse Categories', description: 'Explore ready wholesale saree collections' });
    }
    if (botCfg.catalogConnected === true) {
        rows.push({ id: 'menu_wa_catalog', title: '🏬 WhatsApp Catalog', description: 'View interactive WhatsApp catalog & cart' });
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

async function sendCategoriesPage(ctx, pageNum) {
    const catalog = await getProductsCatalog(ctx.db, false);
    if (catalog.cats.length === 0) {
        return sendTextBotReply(ctx, 'No active in-stock categories found right now. Visit: ' + ctx.botCfg.catalogUrl, true);
    }
    const perPage = 9;
    const page = Math.max(0, Number(pageNum) || 0);
    const start = page * perPage;
    const slice = catalog.cats.slice(start, start + perPage);
    if (slice.length === 0) return sendCategoriesPage(ctx, 0);

    const rows = slice.map((c, idx) => ({
        id: `cat:${start + idx}`,
        title: c.name.slice(0, 24),
        description: `${c.items.length} ready catalog${c.items.length > 1 ? 's' : ''}`
    }));
    if (start + perPage < catalog.cats.length) {
        rows.push({
            id: `cat_page:${page + 1}`,
            title: 'Next Page ➡️',
            description: `More categories (${catalog.cats.length - start - slice.length} remaining)`
        });
    }
    return sendListBotReply(
        ctx,
        'Durga Sarees Categories',
        `Select a category (Page ${page + 1}/${Math.ceil(catalog.cats.length / perPage)}) or reply with any *Product Name / SKU*:`,
        'Reply "menu" for main menu',
        'View Categories',
        'In-Stock Categories',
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
            description: `₹${rate > 0 ? rate.toLocaleString('en-IN') : 'Request'} • Pack: ${p.packing || 'Std'}`
        };
    });
    if (start + perPage < cat.items.length) {
        rows.push({
            id: `prod_page:${catIdx}:${page + 1}`,
            title: 'Next Page ➡️',
            description: `${cat.items.length - start - slice.length} more products in ${cat.name.slice(0, 30)}`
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

async function sendSingleProductView(ctx, p) {
    const readyList = getReadyDesignNames(p);
    const media = await resolveProductMedia(ctx.admin, p, true);
    const fallbackAnyMedia = media.coverUrl ? media : await resolveProductMedia(ctx.admin, p, false);
    const caption = formatProductCaption(ctx.botCfg, p, ctx.tier, readyList.length);

    // Send Cover Image via Meta Cloud API (requires JPG/PNG; falls back to text+link if only WebP exists)
    if (fallbackAnyMedia.coverUrl && !/\.webp(\?|$)/i.test(fallbackAnyMedia.coverUrl)) {
        try {
            await sendBotMessageAndLog(
                ctx,
                {
                    messaging_product: 'whatsapp',
                    recipient_type: 'individual',
                    to: ctx.recipientId,
                    type: 'image',
                    image: { link: fallbackAnyMedia.coverUrl, caption }
                },
                caption,
                'image',
                null,
                { mediaUrl: fallbackAnyMedia.coverUrl }
            );
        } catch (imgErr) {
            console.warn('Product cover image send fallback to text:', imgErr.message);
            await sendTextBotReply(ctx, caption, true);
        }
    } else {
        await sendTextBotReply(ctx, caption, true);
    }

    const buttons = [{ id: `prod_designs:${p.docId}:0`, title: '📸 Ready Designs' }];
    if (ctx.botCfg.enableGuidedOrders !== false) {
        buttons.push({ id: `prod_order:${p.docId}`, title: '🛒 Order This' });
    }
    buttons.push({ id: 'menu_categories', title: '⬅️ Categories' });

    return sendButtonBotReply(
        ctx,
        `Quick actions for *${p.name}*:`,
        buttons,
        'Tap Ready Designs to inspect individual photos'
    );
}

async function sendProductReadyDesigns(ctx, docId, offsetNum) {
    const catalog = await getProductsCatalog(ctx.db, false);
    const p = findProductInCatalog(catalog, docId);
    if (!p) return sendTextBotReply(ctx, 'Product not found or currently packed.', false);

    let media = await resolveProductMedia(ctx.admin, p, true);
    if (media.designs.length === 0) {
        media = await resolveProductMedia(ctx.admin, p, false);
    }

    const validDesigns = media.designs.filter(d => !/\.webp(\?|$)/i.test(d.url));
    const offset = Math.max(0, Number(offsetNum) || 0);
    const rate = getTierPriceForProduct(p, ctx.tier);
    const baseApp = String(ctx.botCfg.catalogUrl || 'https://durga-sarees.web.app').replace(/\/+$/, '');

    if (validDesigns.length === 0) {
        const names = getReadyDesignNames(p);
        const link = `${baseApp}/?pid=${encodeURIComponent(p.docId)}`;
        const fallbackTxt = `📸 *${p.name}* — Ready Designs (${names.length}): ${names.join(', ') || 'Check App'}\nRate: ₹${rate.toLocaleString('en-IN')}\nView HD Photos: ${link}`;
        await sendTextBotReply(ctx, fallbackTxt, true);
    } else {
        const batch = validDesigns.slice(offset, offset + 4);
        for (const item of batch) {
            const link = `${baseApp}/?pid=${encodeURIComponent(p.docId)}&d=${encodeURIComponent(item.name)}`;
            const cap = `*${p.name}* — Design ${item.name} | ₹${rate.toLocaleString('en-IN')}\n${link}`;
            try {
                await sendBotMessageAndLog(
                    ctx,
                    {
                        messaging_product: 'whatsapp',
                        recipient_type: 'individual',
                        to: ctx.recipientId,
                        type: 'image',
                        image: { link: item.url, caption: cap.slice(0, 1020) }
                    },
                    cap,
                    'image',
                    null,
                    { mediaUrl: item.url }
                );
            } catch (err) {
                console.warn('Ready design image skipped:', item.name, err.message);
            }
        }
    }

    const buttons = [];
    if (ctx.botCfg.enableGuidedOrders !== false) {
        buttons.push({ id: `prod_order:${p.docId}`, title: '🛒 Order This' });
    }
    if (offset + 4 < validDesigns.length) {
        buttons.push({ id: `prod_designs:${p.docId}:${offset + 4}`, title: 'More Designs ➡️' });
    }
    buttons.push({ id: 'menu_categories', title: '⬅️ Categories' });

    return sendButtonBotReply(ctx, `Select an action for *${p.name}*:`, buttons);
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
        if (!Array.isArray(r)) continue;
        const st = String(r[11] || '').toUpperCase();
        if (st === 'CN' || st.includes('CREDIT')) continue;
        const billNo = String(r[1] || '').trim();
        if (!billNo || /^CN/i.test(billNo)) continue;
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
    const candidateIds = normId ? [normId] : [];
    const allowDirFallback = verifiedList.length <= 1;

    if (ctx.phone10 && ctx.phone10.length === 10) {
        const dirSnap = await ctx.db.collection('PhoneDirectory').doc(ctx.phone10).get().catch(() => null);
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
    }
    for (const pDocId of candidateIds) {
        const [repSnap, custSnap] = await Promise.all([
            ctx.db.collection('AccountingReports').doc(pDocId).get().catch(() => null),
            includeCustomer ? ctx.db.collection('AccountingCustomers').doc(pDocId).get().catch(() => null) : Promise.resolve(null)
        ]);
        if ((repSnap && repSnap.exists) || (custSnap && custSnap.exists)) {
            const repData = repSnap && repSnap.exists ? unwrapFirestoreArrays(repSnap.data() || {}) : {};
            const custData = custSnap && custSnap.exists ? (custSnap.data() || {}) : {};
            return { active, pDocId, repSnap, custSnap, repData, custData };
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
    const active = getActiveVerifiedParty(ctx);
    const rows = [
        { id: 'rep_os', title: '🧾 Pending O/S & Overdue', description: 'Total pending ₹, bill count & overdue days' },
        { id: 'rep_ledger', title: '📒 Ledger Statement', description: 'Closing balance, Dr/Cr totals & entries' },
        { id: 'rep_sales', title: '📦 Finish Sales Report', description: 'Latest bills with pcs, net ₹ & transport' },
        { id: 'rep_lr', title: '🚚 Transport & LR Status', description: 'Latest dispatches, transport, LR & parcels' },
        { id: 'rep_bill_ask', title: '🔎 Check Bill Details', description: 'Full item-wise details for any Bill No' }
    ];
    if (list.length > 1) {
        rows.push({ id: 'rep_switch_ask', title: '🔄 Switch Firm', description: 'Change linked party account' });
    }
    rows.push({ id: 'menu_main', title: '⬅️ Main Menu', description: 'Back to Durga Sarees main menu' });

    return sendListBotReply(
        ctx,
        'My ERP Reports & Bills',
        `📊 *Self-Service ERP Reports*\nFirm: *${active.name || active.code}*\n\nSelect a live report synced directly from Durga Sarees ERP:`,
        'All figures are live from Amaze ERP',
        'Select Report',
        'ERP Reports',
        rows
    );
}

async function handleOsReply(ctx) {
    if (ctx.botCfg.enableErpReports === false) {
        return sendTextBotReply(ctx, '📊 ERP self-service reports are currently paused. Our team will assist you shortly.', false);
    }
    const active = getActiveVerifiedParty(ctx);
    if (!active) {
        return sendTextBotReply(ctx, '🧾 To check your Pending O/S & Bills, please reply with your *Firm Name & City* so our team can verify and link your number.', false);
    }
    const { repData, custData } = await fetchPartyErpDocs(ctx, true);
    const osList = Array.isArray(repData.outstanding) ? repData.outstanding : [];
    const pTitle = String(custData.name || custData.n || active.name || active.code).trim();

    if (osList.length > 0) {
        let totalOs = 0;
        let maxDays = 0;
        const lines = [];
        osList.forEach((o, idx) => {
            const pamt = Number(o.pamt || (Array.isArray(o) ? o[6] : 0) || 0) || 0;
            const days = calcLiveOverdueDaysFromBill(o);
            totalOs += pamt;
            if (days > maxDays) maxDays = days;
            if (idx < 10) {
                const dt = formatShortDate(o.dt || (Array.isArray(o) ? o[0] : '') || '');
                const bno = o.bno || o.bill || (Array.isArray(o) ? o[1] : '') || '';
                lines.push(`• ${dt} | Bill *${bno}* | ₹${Math.round(pamt).toLocaleString('en-IN')} (${days}d)`);
            }
        });
        return sendTextBotReply(ctx, `🧾 *Pending O/S — ${pTitle}*\nTotal Pending: *₹${Math.round(totalOs).toLocaleString('en-IN')}* (${osList.length} bill${osList.length > 1 ? 's' : ''}, max ${maxDays}d)\n\n${lines.join('\n')}${osList.length > 10 ? `\n_+${osList.length - 10} more bill(s)_` : ''}\n\nType *reports* for all reports or *menu* for main options.`, false);
    }
    const ledBal = Number(custData.netBalance ?? custData.b ?? 0) || 0;
    const ledSide = String(custData.drCr || custData.d || 'Dr');
    const msg = Math.abs(ledBal) > 0
        ? `🧾 *Ledger Balance — ${pTitle}*\nClosing Balance: *₹${Math.round(Math.abs(ledBal)).toLocaleString('en-IN')} ${ledSide}*\n\nType *reports* for all reports or *menu* for main options.`
        : `🧾 *Pending O/S — ${pTitle}*\nYour account balance is currently *₹0 (Clear)* ✅\n\nType *reports* for all reports or *menu* for main options.`;
    return sendTextBotReply(ctx, msg, false);
}

async function handleLedgerReply(ctx, offsetNum) {
    if (ctx.botCfg.enableErpReports === false) {
        return sendTextBotReply(ctx, '📊 ERP self-service reports are currently paused. Our team will assist you shortly.', false);
    }
    const active = getActiveVerifiedParty(ctx);
    if (!active) {
        return sendTextBotReply(ctx, '📒 To view your Ledger Statement, please reply with your *Firm Name & City* so our team can verify and link your number.', false);
    }
    const { repData, custData } = await fetchPartyErpDocs(ctx, true);
    const rawLed = Array.isArray(repData.ledger) ? repData.ledger : [];
    const pTitle = String(custData.name || custData.n || active.name || active.code).trim();

    if (rawLed.length === 0) {
        const bal = Number(custData.netBalance ?? custData.b ?? 0) || 0;
        const side = String(custData.drCr || custData.d || (bal >= 0 ? 'Dr' : 'Cr'));
        return sendTextBotReply(ctx, `📒 *Ledger Statement — ${pTitle}*\nClosing Balance: *₹${Math.round(Math.abs(bal)).toLocaleString('en-IN')} ${side}*\nNo recent ledger vouchers found.\n\nType *reports* for all reports.`, false);
    }

    let totDr = 0;
    let totCr = 0;
    const entries = rawLed.map(l => {
        const isArr = Array.isArray(l);
        const dr = Number(isArr ? l[4] : (l && l.dr)) || 0;
        const cr = Number(isArr ? l[5] : (l && l.cr)) || 0;
        totDr += dr;
        totCr += cr;
        return {
            dt: String((isArr ? l[0] : (l && l.d)) || ''),
            v: String((isArr ? (l[1] || l[7]) : (l && l.v)) || '').trim(),
            t: String((isArr ? l[2] : (l && l.t)) || '').trim(),
            r: String((isArr ? (l[3] || l[8]) : (l && l.r)) || '').trim(),
            dr,
            cr
        };
    }).sort((a, b) => String(b.dt).localeCompare(String(a.dt)));

    const rawNetBal = (custData.netBalance !== undefined && custData.netBalance !== null) ? custData.netBalance : custData.b;
    const closingAmt = (rawNetBal !== undefined && rawNetBal !== null) ? Number(rawNetBal) : Math.abs(totDr - totCr);
    const closingSide = String(custData.drCr || custData.d || ((totDr - totCr) >= 0 ? 'Dr' : 'Cr'));
    const offset = Math.max(0, Number(offsetNum) || 0);
    const pageSize = 8;
    const slice = entries.slice(offset, offset + pageSize);

    const lines = slice.map(e => {
        const sideAmt = e.dr > 0 ? `Dr ₹${Math.round(e.dr).toLocaleString('en-IN')}` : `Cr ₹${Math.round(e.cr).toLocaleString('en-IN')}`;
        const desc = [e.t, e.v, e.r].filter(Boolean).join(' ').slice(0, 32) || 'Entry';
        return `• ${formatShortDate(e.dt)} | ${desc} | *${sideAmt}*`;
    });

    const headerTxt = `📒 *Ledger Statement — ${pTitle}*\n`
        + `Total Dr: ₹${Math.round(totDr).toLocaleString('en-IN')} | Total Cr: ₹${Math.round(totCr).toLocaleString('en-IN')}\n`
        + `Closing Bal: *₹${Math.round(Math.abs(closingAmt)).toLocaleString('en-IN')} ${closingSide}*\n`
        + `Showing ${offset + 1}–${offset + slice.length} of ${entries.length} entries:\n\n`
        + lines.join('\n');

    if (offset + pageSize < entries.length) {
        return sendButtonBotReply(
            ctx,
            headerTxt,
            [
                { id: `rep_ledger_page:${offset + pageSize}`, title: 'More Entries ➡️' },
                { id: 'menu_reports', title: '📊 All Reports' },
                { id: 'menu_main', title: '⬅️ Main Menu' }
            ]
        );
    }
    return sendTextBotReply(ctx, `${headerTxt}\n\nType *reports* for all reports or *menu* for main options.`, false);
}

async function handleSalesReply(ctx) {
    if (ctx.botCfg.enableErpReports === false) {
        return sendTextBotReply(ctx, '📊 ERP self-service reports are currently paused. Our team will assist you shortly.', false);
    }
    const active = getActiveVerifiedParty(ctx);
    if (!active) {
        return sendTextBotReply(ctx, '📦 To view your Finish Sales Report, please reply with your *Firm Name & City* so our team can verify and link your number.', false);
    }
    const { repData } = await fetchPartyErpDocs(ctx, false);
    const bills = groupNonCreditSalesBills(repData.finishSales).slice(0, 8);
    const pTitle = active.name || active.code;

    if (bills.length === 0) {
        return sendTextBotReply(ctx, `📦 *Finish Sales Report — ${pTitle}*\nNo recent sales bills found.\n\nType *reports* for all reports.`, false);
    }

    const bLines = bills.map(b => `• ${formatShortDate(b.dt)} | Bill *${b.billNo}* | ${b.pcs} pc | ₹${Math.round(b.netAmt).toLocaleString('en-IN')} | ${b.transport}`);
    await sendTextBotReply(ctx, `📦 *Finish Sales Report — ${pTitle}*\nLatest ${bills.length} bill(s):\n\n${bLines.join('\n')}`, false);

    const rows = bills.map(b => ({
        id: `rep_bill:${b.billNo}`.slice(0, 200),
        title: `Bill ${b.billNo}`.slice(0, 24),
        description: `${formatShortDate(b.dt)} • ${b.pcs} pc • ₹${Math.round(b.netAmt).toLocaleString('en-IN')}`.slice(0, 72)
    }));
    rows.push({ id: 'menu_reports', title: '📊 All Reports', description: 'Back to ERP Reports menu' });

    return sendListBotReply(
        ctx,
        'Tap Bill for Full Details',
        'Select any bill below to see item-wise quality, pcs, rate, LR & transport:',
        'Or reply with: bill <number>',
        'Select Bill',
        'Recent Bills',
        rows
    );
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
    if (ctx.botCfg.enableErpReports === false) {
        return sendTextBotReply(ctx, '📊 ERP self-service reports are currently paused. Our team will assist you shortly.', false);
    }
    const active = getActiveVerifiedParty(ctx);
    const clearSess = Object.assign({}, ctx.session || {}, { step: '' });
    if (!active) {
        return sendTextBotReply(ctx, '🔎 To check Bill Details, please reply with your *Firm Name & City* so our team can verify and link your number.', false, { botSession: clearSess });
    }
    const queryBill = String(rawBillNo || '').trim().toUpperCase();
    if (!queryBill) return promptBillNoAsk(ctx);

    const { repData } = await fetchPartyErpDocs(ctx, false);
    const bills = groupNonCreditSalesBills(repData.finishSales);
    const exact = bills.find(b => String(b.billNo).toUpperCase() === queryBill);
    const suffixMatches = !exact ? bills.filter(b => {
        const up = String(b.billNo).toUpperCase();
        return up.endsWith('/' + queryBill) || up.endsWith(queryBill);
    }) : [];
    const target = exact || (suffixMatches.length === 1 ? suffixMatches[0] : suffixMatches[0]);

    if (!target) {
        return sendTextBotReply(
            ctx,
            `🔎 Bill *${rawBillNo}* was not found in recent bills for *${active.name || active.code}*.\nPlease double-check the Bill No or type *sales* to pick from recent bills.`,
            false,
            { botSession: clearSess }
        );
    }

    const billArr = repData.bills && repData.bills[target.billNo];
    const transport = (Array.isArray(billArr) && billArr[6]) ? billArr[6] : target.transport;
    const lrNo = (Array.isArray(billArr) && billArr[7]) ? billArr[7] : target.lrNo;
    const parcels = (Array.isArray(billArr) && billArr[9]) ? billArr[9] : target.parcels;
    const partyTitle = (Array.isArray(billArr) && billArr[2]) ? billArr[2] : (active.name || active.code);

    const itemLines = target.items.slice(0, 20).map((it, idx) => {
        const rateTxt = it.rate > 0 ? ` × ₹${Math.round(it.rate).toLocaleString('en-IN')}` : '';
        const amtTxt = it.amt > 0 ? ` = ₹${Math.round(it.amt).toLocaleString('en-IN')}` : '';
        return `${idx + 1}. *${it.quality}* — ${it.pcs} ${it.unit}${rateTxt}${amtTxt}`;
    });

    const msg = `🧾 *Bill Details — ${target.billNo}*\n`
        + `Date: *${formatShortDate(target.dt)}* | Party: *${partyTitle}*\n`
        + `Transport: ${transport || '—'} | LR: *${lrNo || '—'}* | Parcels: ${parcels || '1'}\n\n`
        + `${itemLines.join('\n')}${target.items.length > 20 ? `\n_+${target.items.length - 20} more item(s)_` : ''}\n\n`
        + `*Bill Net Total:* ₹${Math.round(target.netAmt).toLocaleString('en-IN')}\n\nType *reports* for all reports or *menu* for main options.`;

    return sendTextBotReply(ctx, msg, false, { botSession: clearSess });
}

async function handleLrReply(ctx) {
    if (ctx.botCfg.enableErpReports === false) {
        return sendTextBotReply(ctx, '📊 ERP self-service reports are currently paused. Our team will assist you shortly.', false);
    }
    const active = getActiveVerifiedParty(ctx);
    if (!active) {
        return sendTextBotReply(ctx, '🚚 To check Latest Dispatch / LR details, please reply with your *Firm Name & Bill No* so our team can assist you.', false);
    }
    const { repData } = await fetchPartyErpDocs(ctx, false);
    const sorted = groupNonCreditSalesBills(repData.finishSales).slice(0, 5);

    if (sorted.length > 0) {
        const bLines = sorted.map(b => `• *${formatShortDate(b.dt)}* | Bill *${b.billNo}*\n  Transport: ${b.transport} | LR: *${b.lrNo}* | Parcels: ${b.parcels}`);
        return sendTextBotReply(ctx, `🚚 *Latest Dispatch / LR — ${active.name || active.code}*\n\n${bLines.join('\n')}\n\nType *reports* for all reports or *menu* for main options.`, false);
    }
    return sendTextBotReply(ctx, `🚚 No recent dispatch bills found for *${active.name || active.code}*. Reply with your *Firm Name & Bill No* for manual check.`, false);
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
        resolveCustomerTier(db, phone10)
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

    // 2. Interactive button/list routing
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
    if (triggerLower === 'rep_os' || triggerLower === 'menu_os') {
        await handleOsReply(ctx);
        return;
    }
    if (triggerLower === 'rep_ledger') {
        await handleLedgerReply(ctx, 0);
        return;
    }
    if (triggerLower.startsWith('rep_ledger_page:')) {
        await handleLedgerReply(ctx, parseInt(triggerLower.split(':')[1], 10) || 0);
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
    if (triggerLower.startsWith('cat:')) {
        await sendCategoryProductsPage(ctx, parseInt(triggerLower.split(':')[1], 10) || 0, 0);
        return;
    }
    if (triggerLower.startsWith('prod_page:')) {
        const parts = triggerLower.split(':');
        await sendCategoryProductsPage(ctx, parseInt(parts[1], 10) || 0, parseInt(parts[2], 10) || 0);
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
        await sendProductReadyDesigns(ctx, parts[1], parseInt(parts[2], 10) || 0);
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
        await sendTextBotReply(ctx, `📍 *Durga Sarees — Office Details*\n\n*Address:* ${botCfg.officeAddress}\n*Hours:* ${botCfg.officeHours}\n\nOur team will assist you shortly. Type *menu* anytime.`, false);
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
        await sendTextBotReply(ctx, `🛍️ *Durga Sarees Wholesale Catalog*\n\n• Web Catalog: ${botCfg.catalogUrl}\n• Android App (Play Store): ${botCfg.playStoreUrl}\n\nReply with any *design name or number* for wholesale rates.`, true);
        return;
    }
    if (/\b(ledger|statement|khata)\b/i.test(txtLower)) {
        await handleLedgerReply(ctx, 0);
        return;
    }
    if (/\b(sales|finish sales|invoices)\b/i.test(txtLower)) {
        await handleSalesReply(ctx);
        return;
    }
    if (/\b(os|outstanding|balance|payment|due|hisab)\b/i.test(txtLower)) {
        await handleOsReply(ctx);
        return;
    }
    if (/\b(bill|bills|invoice)\b/i.test(txtLower)) {
        await promptBillNoAsk(ctx);
        return;
    }
    if (/\b(lr|bilty|dispatch|transport|parcel|tracking)\b/i.test(txtLower)) {
        await handleLrReply(ctx);
        return;
    }
    if (/\b(address|location|timing|time|office|gst|bank|contact|call|agent)\b/i.test(txtLower)) {
        await sendTextBotReply(ctx, `📍 *Durga Sarees — Office Details*\n\n*Address:* ${botCfg.officeAddress}\n*Hours:* ${botCfg.officeHours}\n\nOur team will assist you shortly. Type *menu* anytime.`, false);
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
            const rows = matches.slice(0, 9).map(p => ({
                id: `prod:${p.docId}`,
                title: String(p.name || p.docId).slice(0, 24),
                description: `${p.cat || 'Saree'} • ₹${getTierPriceForProduct(p, tier).toLocaleString('en-IN')}`
            }));
            rows.push({ id: 'menu_categories', title: '⬅️ All Categories', description: 'Browse all categories' });
            await sendListBotReply(
                ctx,
                `Matches for "${rawText.slice(0, 20)}"`,
                `Found *${matches.length}* active products matching "${rawText}":`,
                'Tap any product to see HD photo & ready designs',
                'View Results',
                'Matching Products',
                rows
            );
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
    const bucket = admin.storage().bucket(STORAGE_BUCKET);

    // Pre-scan Jpg/, Input/, and Zoom/ (strictly non-.webp JPG/PNG) once to avoid N per-product bucket API calls
    const [jpgFilesRes, inputFilesRes, zoomFilesRes] = await Promise.all([
        bucket.getFiles({ prefix: 'Jpg/' }).catch(() => [[]]),
        bucket.getFiles({ prefix: 'Input/' }).catch(() => [[]]),
        bucket.getFiles({ prefix: 'Zoom/' }).catch(() => [[]])
    ]);
    const folderMap = new Map();
    const ingestJpgFiles = (files) => {
        for (const f of (files || [])) {
            const fullPath = String(f.name || '');
            if (!/\.(jpe?g|png)$/i.test(fullPath)) continue;
            const lastSlash = fullPath.lastIndexOf('/');
            if (lastSlash <= 0) continue;
            const folderKey = fullPath.slice(0, lastSlash).toLowerCase();
            const name = fullPath.slice(lastSlash + 1);
            if (!folderMap.has(folderKey)) folderMap.set(folderKey, []);
            folderMap.get(folderKey).push({
                fullPath,
                name,
                isWebp: false
            });
        }
    };
    ingestJpgFiles(jpgFilesRes[0]);
    ingestJpgFiles(inputFilesRes[0]);
    ingestJpgFiles(zoomFilesRes[0]);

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
    generateMetaCatalogCsv
};
