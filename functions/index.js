const functions = require('firebase-functions/v1');

function getDefaultAdmin() {
    const admin = require('firebase-admin');
    if (!admin.apps || !admin.apps.some(a => a && a.name === '[DEFAULT]')) {
        try {
            admin.initializeApp();
        } catch (err) {
            if (!/already exists/i.test(String(err && err.message))) throw err;
        }
    }
    return admin;
}

exports.processCameraImage = functions.storage.object().onFinalize(async (object) => {
    const admin = getDefaultAdmin();
    const cloudinary = require('cloudinary').v2;
    const axios = require('axios');
    const piexif = require('piexifjs');

    // Initialize Cloudinary config lazily to ensure environment variables are fully loaded
    cloudinary.config({
        cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
        api_key: process.env.CLOUDINARY_API_KEY,
        api_secret: process.env.CLOUDINARY_API_SECRET
    });
    const filePath = object.name;
    const bucketName = object.bucket;

    // Trigger strictly for files in Uploads/Temp_Staging/ or Uploads/Raw/
    if (!filePath || (!filePath.startsWith('Uploads/Temp_Staging/') && !filePath.startsWith('Uploads/Raw/'))) {
        return null;
    }

    const filename = filePath.split('/').pop();

    // Parse filename: [docId]___[designId]_[timestamp].jpg
    const parts = filename.replace('.jpg', '').split('___');
    if (parts.length < 2) {
        console.error("Invalid filename architecture:", filename);
        return null;
    }

    let docId = parts[0];
    let designId;
    let customName = null;

    if (parts.length >= 4) {
        designId = parts[1];
        if (parts[2] && parts[2] !== 'NA') {
            customName = decodeURIComponent(parts[2]);
        }
    } else {
        const designIdAndTimestamp = parts[1].split('_');
        designId = designIdAndTimestamp[0];
    }

    const bucket = admin.storage().bucket(bucketName);
    const db = admin.firestore();

    try {
        // Query Firestore Products collection using docId to retrieve actual gridUrl
        const productRef = db.collection('Products').doc(docId);
        const productDoc = await productRef.get();

        if (!productDoc.exists) {
            console.error(`Product docId [${docId}] not found in Firestore.`);
            return null;
        }

        const product = productDoc.data();
        let finalGridUrl = product.gridUrl;
        let finalZoomUrl = product.zoomUrl;

        if (!finalGridUrl) {
            console.error(`Product [${docId}] lacks a valid gridUrl mapping.`);
            return null;
        }

        const productName = customName || product.name || 'Durga Sarees';
        if (customName && product.name !== customName) {
            await productRef.update({ name: customName }).catch(e => console.error("Failed to update product name:", e));
        }
        const dsNum = parseInt(designId.replace(/\D/g, ''));
        const formattedDesignId = (isNaN(dsNum) ? designId : String(dsNum).padStart(2, '0'));

        // Upload raw buffer to Cloudinary to apply Chained Eager Transformations
        const file = bucket.file(filePath);
        const [buffer] = await file.download();

        const isBypass = filename.includes('___BYPASS');

        const eagerTransformations = isBypass ? [
            // Grid (360px WebP)
            { transformation: [{ width: 360, crop: 'scale' }, { fetch_format: 'webp' }] },
            // Zoom (1080px WebP)
            { transformation: [{ width: 1080, crop: 'scale' }, { fetch_format: 'webp' }] },
            // Master (Original JPG)
            { transformation: [{ fetch_format: 'jpg' }] },
            // Share (1024px JPG)
            { transformation: [{ width: 1024, crop: 'scale' }, { fetch_format: 'jpg' }] }
        ] : [
            {
                transformation: [
                    { effect: 'improve' }, { effect: 'brightness:15' }, { effect: 'saturation:20' }, { effect: 'contrast:10' }, { effect: 'sharpen:50' },
                    { width: 1080, crop: 'scale' },
                    { overlay: 'durga_watermark.png', effect: 'make_transparent:10', width: 0.21, flags: 'relative', gravity: 'north_west', x: 20, y: 20 },
                    { overlay: { font_family: 'Playfair Display', font_size: 50, font_weight: 'bold', text: productName }, gravity: 'north', y: 60, color: 'rgb:13888F' },
                    { overlay: { font_family: 'Arial', font_size: 34, font_weight: 'bold', text: 'Vol ' + formattedDesignId }, gravity: 'north', y: 140, color: 'rgb:13888F' },
                    { width: 360, crop: 'scale' },
                    { fetch_format: 'webp' }
                ]
            },
            {
                transformation: [
                    { effect: 'improve' }, { effect: 'brightness:15' }, { effect: 'saturation:20' }, { effect: 'contrast:10' }, { effect: 'sharpen:50' },
                    { width: 1080, crop: 'scale' },
                    { overlay: 'durga_watermark.png', effect: 'make_transparent:10', width: 0.21, flags: 'relative', gravity: 'north_west', x: 20, y: 20 },
                    { overlay: { font_family: 'Playfair Display', font_size: 50, font_weight: 'bold', text: productName }, gravity: 'north', y: 60, color: 'rgb:13888F' },
                    { overlay: { font_family: 'Arial', font_size: 34, font_weight: 'bold', text: 'Vol ' + formattedDesignId }, gravity: 'north', y: 140, color: 'rgb:13888F' },
                    { fetch_format: 'webp' }
                ]
            },
            { transformation: [{ effect: 'improve' }, { effect: 'brightness:15' }, { effect: 'saturation:20' }, { effect: 'contrast:10' }, { effect: 'sharpen:50' }, { fetch_format: 'jpg' }] },
            {
                transformation: [
                    { effect: 'improve' }, { effect: 'brightness:15' }, { effect: 'saturation:20' }, { effect: 'contrast:10' }, { effect: 'sharpen:50' },
                    { width: 1080, crop: 'scale' },
                    { overlay: 'durga_watermark.png', effect: 'make_transparent:10', width: 0.21, flags: 'relative', gravity: 'north_west', x: 20, y: 20 },
                    { overlay: { font_family: 'Playfair Display', font_size: 50, font_weight: 'bold', text: productName }, gravity: 'north', y: 60, color: 'rgb:13888F' },
                    { overlay: { font_family: 'Arial', font_size: 34, font_weight: 'bold', text: 'Vol ' + formattedDesignId }, gravity: 'north', y: 140, color: 'rgb:13888F' },
                    { width: 1024, crop: 'scale' },
                    { fetch_format: 'jpg' }
                ]
            }
        ];

        const uploadResult = await new Promise((resolve, reject) => {
            const uploadStream = cloudinary.uploader.upload_stream({
                folder: 'DurgaSareesTemp',
                eager: eagerTransformations,
                eager_async: false // Wait for transformations to complete
            }, (error, result) => {
                if (error) reject(error);
                else resolve(result);
            });
            uploadStream.end(buffer);
        });

        if (!uploadResult.eager || uploadResult.eager.length < 4) {
            console.error(`Cloudinary eager transformations failed or returned incomplete for ${filename}. Result:`, JSON.stringify(uploadResult.eager));
            return null; // Exit gracefully to prevent Firebase crash and broken URLs
        }

        // Check if secure_url exists (in case eager failed internally)
        if (!uploadResult.eager[0].secure_url || !uploadResult.eager[1].secure_url || !uploadResult.eager[2].secure_url || !uploadResult.eager[3].secure_url) {
            console.error(`Cloudinary eager transformations returned errors for ${filename}. Result:`, JSON.stringify(uploadResult.eager));
            return null;
        }

        // Download ALL VERSIONS from Cloudinary
        const gridUrlCloudinary = uploadResult.eager[0].secure_url;
        const zoomUrlCloudinary = uploadResult.eager[1].secure_url;
        const masterUrlCloudinary = uploadResult.eager[2].secure_url;
        const shareUrlCloudinary = uploadResult.eager[3].secure_url;

        const [gridResponse, zoomResponse, masterResponse, shareResponse] = await Promise.all([
            axios.get(gridUrlCloudinary, { responseType: 'arraybuffer' }),
            axios.get(zoomUrlCloudinary, { responseType: 'arraybuffer' }),
            axios.get(masterUrlCloudinary, { responseType: 'arraybuffer' }),
            axios.get(shareUrlCloudinary, { responseType: 'arraybuffer' })
        ]);

        const gridBuffer = Buffer.from(gridResponse.data, 'binary');
        const zoomBuffer = Buffer.from(zoomResponse.data, 'binary');
        let masterBuffer = Buffer.from(masterResponse.data, 'binary');
        const shareBuffer = Buffer.from(shareResponse.data, 'binary');

        // Apply EXIF Tagging for NAS Backup
        try {
            const masterBase64 = masterBuffer.toString('binary');
            const exifObj = {
                "0th": {
                    [piexif.ImageIFD.Software]: "App"
                }
            };
            const exifBytes = piexif.dump(exifObj);
            const taggedMasterBase64 = piexif.insert(exifBytes, masterBase64);
            masterBuffer = Buffer.from(taggedMasterBase64, 'binary');
        } catch (exifErr) {
            console.error("EXIF Tagging failed for master backup:", exifErr);
            // Non-fatal, continue with untagged masterBuffer
        }

        // THE STORAGE OVERWRITE COLLISION LOGIC
        if (!finalZoomUrl || finalZoomUrl.toLowerCase() === 'none' || finalZoomUrl === finalGridUrl) {
            finalZoomUrl = finalGridUrl.endsWith('/') ? finalGridUrl.slice(0, -1) + '_HD/' : finalGridUrl + '_HD/';
            // Update the Firestore document so the mobile app knows where to look for the Zoom images
            await productRef.update({ zoomUrl: finalZoomUrl });
        }

        // Format paths ensuring trailing slashes
        finalGridUrl = finalGridUrl.endsWith('/') ? finalGridUrl : finalGridUrl + '/';
        finalZoomUrl = finalZoomUrl.endsWith('/') ? finalZoomUrl : finalZoomUrl + '/';

        const destFileName = `${designId}.webp`;

        // Save Grid Buffer to Firebase
        await bucket.file(`${finalGridUrl}${destFileName}`).save(gridBuffer, { metadata: { contentType: 'image/webp', metadata: { source: '888' } } });

        // Save Zoom Buffer to Firebase
        await bucket.file(`${finalZoomUrl}${destFileName}`).save(zoomBuffer, { metadata: { contentType: 'image/webp', metadata: { source: '888' } } });

        let shareInputPath;
        let masterInputPath;
        const shareDestName = `${designId}.jpg`;
        const masterDestName = `${designId}.jpg`;
        if (finalGridUrl.startsWith('Images/')) {
            shareInputPath = finalGridUrl.replace(/^Images\//i, 'Jpg/Ready Designs/').replace(/\/(Grid|Zoom)\/$/i, '/') + shareDestName;
            masterInputPath = finalGridUrl.replace(/^Images\//i, 'Input/Ready Designs/').replace(/\/(Grid|Zoom)\/$/i, '/') + masterDestName;
        } else {
            shareInputPath = finalGridUrl.replace(/^(Grid|Zoom)\//i, 'Jpg/Ready Designs/') + shareDestName;
            masterInputPath = finalGridUrl.replace(/^(Grid|Zoom)\//i, 'Input/Ready Designs/') + masterDestName;
        }

        // Save Share JPG Buffer to Firebase in Jpg folder
        await bucket.file(shareInputPath).save(shareBuffer, { metadata: { contentType: 'image/jpeg', metadata: { source: '888' } } });

        // Save Master Buffer to NAS input path mirroring Grid path
        await bucket.file(masterInputPath).save(masterBuffer, { metadata: { contentType: 'image/jpeg', metadata: { source: '888' } } });

        console.log(`Success: Generated ${destFileName} at ${finalGridUrl} and ${finalZoomUrl}. Master saved to ${masterInputPath}`);

        // Touch the product document to bump its updateTime so it sorts to the top of the main grid
        await productRef.update({ latestImageAddedAt: admin.firestore.FieldValue.serverTimestamp() }).catch(e => console.error("Failed to bump updateTime:", e));

        // Delete the staging file since processing succeeded
        await file.delete();
        console.log(`Cleaned up temp staging file: ${filePath}`);

        return null;

    } catch (error) {
        console.error(`Fatal Pipeline Error processing ${filename}:`, error);

        // Move to Errors folder so it can be retried later, instead of deleting it!
        try {
            await file.move(`Uploads/Errors/${filename}`);
            console.log(`Moved failed file to Uploads/Errors/${filename}`);
        } catch (errMove) {
            console.error('Could not move to errors folder:', errMove);
        }
        return null;
    }
});

exports.syncFromExcel = functions.https.onRequest(async (req, res) => {
    // Enable CORS
    res.set('Access-Control-Allow-Origin', '*');
    if (req.method === 'OPTIONS') {
        res.set('Access-Control-Allow-Methods', 'POST');
        res.set('Access-Control-Allow-Headers', 'Content-Type, x-api-key');
        res.status(204).send('');
        return;
    }

    if (req.method !== 'POST') {
        return res.status(405).send('Method Not Allowed');
    }

    // Secret API Key for Excel Sync
    const API_KEY = "DS_EXCEL_SYNC_8899_SECURE";
    if (req.headers['x-api-key'] !== API_KEY) {
        console.error('Unauthorized sync attempt.');
        return res.status(401).json({ error: 'Unauthorized' });
    }

    try {
        const admin = getDefaultAdmin();

        const data = req.body;
        if (!data || !data.productName) {
            return res.status(400).json({ error: 'Missing productName' });
        }

        const db = admin.firestore();
        const snapshot = await db.collection('Products').where('name', '==', data.productName).get();

        if (snapshot.empty) {
            return res.status(404).json({ error: 'Product not found' });
        }

        const doc = snapshot.docs[0];
        const updates = {};
        if (data.price !== undefined) updates.price = parseInt(data.price) || 0;
        if (data.packing !== undefined) updates.packing = String(data.packing);

        if (Object.keys(updates).length > 0) {
            await doc.ref.update(updates);
        }

        res.json({ success: true, docId: doc.id, updates });
    } catch (err) {
        console.error('syncFromExcel Error:', err);
        res.status(500).json({ error: err.message });
    }
});

exports.cleanupDuplicateJpgs = functions.https.onRequest(async (req, res) => {
    const API_KEY = "DS_EXCEL_SYNC_8899_SECURE";
    if (req.headers['x-api-key'] !== API_KEY) {
        return res.status(401).json({ error: 'Unauthorized' });
    }

    const admin = getDefaultAdmin();

    try {
        const bucket = admin.storage().bucket('durga-sarees.firebasestorage.app');
        const [files] = await bucket.getFiles();

        const jpgFiles = files.filter(file => {
            const name = file.name;
            const isGridOrZoom = name.includes('/Grid/') || name.includes('/Zoom/') || name.startsWith('Grid/') || name.startsWith('Zoom/');
            return isGridOrZoom && name.toLowerCase().endsWith('.jpg');
        });

        const webpFiles = new Set(files.filter(file => {
            const name = file.name;
            const isGridOrZoom = name.includes('/Grid/') || name.includes('/Zoom/') || name.startsWith('Grid/') || name.startsWith('Zoom/');
            return isGridOrZoom && name.toLowerCase().endsWith('.webp');
        }).map(file => file.name));

        const deletedFiles = [];
        const ignoredFiles = [];

        // Run deletions in batches of 10 to avoid hitting API rate limits
        for (let i = 0; i < jpgFiles.length; i += 10) {
            const batch = jpgFiles.slice(i, i + 10);
            await Promise.all(batch.map(async (file) => {
                const webpName = file.name.replace(/\.jpg$/i, '.webp');
                if (webpFiles.has(webpName)) {
                    await file.delete();
                    deletedFiles.push(file.name);
                } else {
                    ignoredFiles.push(file.name);
                }
            }));
        }

        res.json({
            success: true,
            message: `Cleanup Complete. Deleted ${deletedFiles.length} duplicate JPGs. Ignored ${ignoredFiles.length} solo JPGs.`,
            deletedFiles: deletedFiles,
            ignoredFiles: ignoredFiles
        });
    } catch (error) {
        console.error("Cleanup Error:", error);
        res.status(500).json({ error: error.message });
    }
});

exports.getMasterCache = functions.https.onRequest(async (req, res) => {
    // Enable CORS
    res.set('Access-Control-Allow-Origin', '*');
    if (req.method === 'OPTIONS') {
        res.set('Access-Control-Allow-Methods', 'GET');
        return res.status(204).send('');
    }

    const admin = getDefaultAdmin();
    const bucket = admin.storage().bucket();

    try {
        const [files] = await bucket.getFiles();
        const cache = {};

        files.forEach(file => {
            const path = file.name;
            // Only process Grid and App_Grid images
            if (!path.startsWith('Grid/') && !path.startsWith('App_Grid/')) return;
            if (!path.endsWith('.webp') && !path.endsWith('.jpg') && !path.endsWith('.png')) return;

            const parts = path.split('/');
            const filename = parts.pop();
            const folderPath = parts.join('/');

            // Remove extension to save space in the cache string (e.g., '01.webp' -> '01')
            const basename = filename.substring(0, filename.lastIndexOf('.'));

            if (!cache[folderPath]) {
                cache[folderPath] = [];
            }
            cache[folderPath].push(basename);
        });

        const compressedCache = {};
        for (const folder in cache) {
            compressedCache[folder] = cache[folder].join(',');
        }

        // Cache heavily on the CDN for 15 minutes (900 seconds)
        res.set('Cache-Control', 'public, max-age=900, s-maxage=900');
        res.json({ success: true, cache: compressedCache });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
});

// Send push notification to Super Admin whenever a new user logs in / registers
exports.notifyAdminOnNewUser = functions.firestore.document('Users/{userId}').onCreate(async (snap, context) => {
    const admin = getDefaultAdmin();

    const data = snap.data() || {};
    if (data.isAdmin === true || data.isStaff === true) return null;
    if (data.autoLinkedFromERP !== true && (data.isApproved === true || data.approvalStatus === 'approved' || Boolean(data.approvedByAdmin) || (!data.phone && !data.createdAt))) {
        return null;
    }

    const rawPhone = String(data.phone || context.params.userId || '').trim();
    const p10 = rawPhone.replace(/\D/g, '').slice(-10);
    if (['9998232380', '9712277640', '9328193525'].includes(p10)) return null;

    const dispName = String(data.firm || data.linkedAccountName || data.name || 'New Customer').trim();
    const station = String(data.station || '').trim();
    const locStr = station ? ` (${station})` : '';
    const autoLinked = data.autoLinkedFromERP === true && data.linkedAccount;
    const statusHint = autoLinked ? 'Matched ERP • Tap to approve & set B2B price' : 'Tap to link party & assign B2B pricing';

    const title = '🆕 New User Logged In';
    const body = `${dispName}${locStr}${rawPhone ? ' • ' + rawPhone : ''} — ${statusHint}`;

    try {
        await admin.messaging().send({
            topic: 'super_admin_alerts',
            notification: {
                title: title,
                body: body
            },
            data: {
                type: 'new_user_login',
                phone: rawPhone,
                name: dispName,
                firm: String(data.firm || ''),
                station: station,
                open_live_admin: 'true'
            },
            android: {
                priority: 'high',
                notification: {
                    channelId: 'ds_new_user_channel',
                    sound: 'default',
                    clickAction: 'OPEN_LIVE_ADMIN'
                }
            }
        });
    } catch (err) {
        console.error('notifyAdminOnNewUser FCM error:', err);
    }
    return null;
});

// Dynamic OpenGraph Preview for Product (/p/<docId>) & Shared List (/l/<listId>) Social Link Shares
exports.productPreview = functions.https.onRequest(async (req, res) => {
    const admin = getDefaultAdmin();
    const fallbackUrl = 'https://durga-sarees.web.app/og-card.jpg';
    const pathParts = String(req.path || '').split('/').filter(Boolean);
    let pid = (req.query && req.query.pid) ? String(req.query.pid).trim() : '';
    let listId = (req.query && req.query.list) ? String(req.query.list).trim() : '';
    if (!listId && pathParts.length >= 2 && pathParts[0] === 'l') {
        listId = decodeURIComponent(pathParts[1]).trim();
    } else if (!pid && pathParts.length >= 2 && pathParts[0] === 'p') {
        pid = decodeURIComponent(pathParts[1]).trim();
    } else if (!pid && !listId && pathParts.length >= 1 && pathParts[0] !== 'productPreview') {
        pid = decodeURIComponent(pathParts[pathParts.length - 1]).trim();
    }

    function escMeta(v) {
        return String(v || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    function isLegacyCoverFile(name) {
        const stem = String(name || '').replace(/\.[^/.]+$/, '').trim().toLowerCase();
        return /^cover(\d*|[-_].*)?$/.test(stem);
    }

    function isSameDesignNorm(d1, d2) {
        const c1 = String(d1 || '').replace(/\.[^/.]+$/, '').trim().toLowerCase();
        const c2 = String(d2 || '').replace(/\.[^/.]+$/, '').trim().toLowerCase();
        if (!c1 || !c2) return false;
        if (c1 === c2) return true;
        const n1 = parseInt(c1.replace(/\D/g, ''), 10);
        const n2 = parseInt(c2.replace(/\D/g, ''), 10);
        return !isNaN(n1) && !isNaN(n2) && n1 === n2;
    }

    async function resolveProductCoverImage(bucket, p) {
        if (!p) return fallbackUrl;
        const rawGrid = String(p.gridUrl || '').trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
        const rawZoom = String(p.zoomUrl || '').trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
        const baseSource = rawGrid || rawZoom;
        if (!baseSource) return fallbackUrl;

        const jpgCandidates = [];
        if (/^Images\//i.test(baseSource)) {
            const base = baseSource.replace(/^Images\//i, '').replace(/\/(Grid|Zoom)$/i, '');
            jpgCandidates.push('Jpg/Ready Designs/' + base, 'Jpg/' + base);
        } else {
            const base = baseSource.replace(/^(Grid|Zoom)\//i, '');
            jpgCandidates.push('Jpg/Ready Designs/' + base, 'Jpg/' + base);
        }
        const zoomGridCandidates = [];
        if (rawZoom) zoomGridCandidates.push(rawZoom);
        else if (rawGrid) zoomGridCandidates.push(rawGrid.replace(/^Grid\//i, 'Zoom/'));
        if (rawGrid) zoomGridCandidates.push(rawGrid);

        const coverDesignsList = Array.isArray(p.coverDesigns)
            ? p.coverDesigns.map(s => String(s || '').replace(/\.[^/.]+$/, '').trim()).filter(s => s && !isLegacyCoverFile(s))
            : [];
        const coverDesignStem = coverDesignsList[0] || String(p.coverDesign || '').replace(/\.[^/.]+$/, '').trim();
        const rawReadyStr = String(p.ready || '');
        const readyArr = /GMT|India Standard Time/i.test(rawReadyStr)
            ? []
            : rawReadyStr.split(',').map(s => s.trim()).filter(s => s && !isLegacyCoverFile(s));
        const stockKeys = p.stock && typeof p.stock === 'object' ? Object.keys(p.stock).filter(k => k !== 'DIRECT' && k !== 'FULLY_PACKED' && !isLegacyCoverFile(k) && Number(p.stock[k]) > 0) : [];
        const preferredBase = ((coverDesignStem && !isLegacyCoverFile(coverDesignStem) ? coverDesignStem : '') || readyArr[0] || stockKeys[0] || '').replace(/\.[^/.]+$/, '');
        const updVal = p.updateTime && typeof p.updateTime.toMillis === 'function'
            ? p.updateTime.toMillis()
            : (p.updateTime && p.updateTime._seconds ? p.updateTime._seconds * 1000 : Date.parse(p.updateTime || '') || 0);
        const cacheBust = (preferredBase || updVal) ? ('&v=' + encodeURIComponent((preferredBase || 'd') + '_' + String(updVal || 0))) : '';

        const MAX_PREVIEW_BYTES = 600 * 1024;
        const pickFrom = (files, extRe, preferCompactJpg) => {
            const imgs = (files || []).filter(f => {
                if (!f || !f.name || f.name.endsWith('/')) return false;
                const fn = f.name.split('/').pop();
                return extRe.test(fn) && !isLegacyCoverFile(fn);
            });
            if (!imgs.length) return '';
            const filterUnderSize = (list) => {
                if (!preferCompactJpg) return list;
                const small = list.filter(f => !(f.metadata && Number(f.metadata.size) > MAX_PREVIEW_BYTES));
                return small.length ? small : list;
            };
            const pool = filterUnderSize(imgs);
            const matchedPreferred = preferredBase ? imgs.filter(f => isSameDesignNorm(f.name.split('/').pop(), preferredBase)) : [];
            const chosen = (matchedPreferred.length ? filterUnderSize(matchedPreferred)[0] : null) || pool[0];
            return chosen ? ('https://firebasestorage.googleapis.com/v0/b/durga-sarees.firebasestorage.app/o/' + encodeURIComponent(chosen.name) + '?alt=media' + cacheBust) : '';
        };

        for (const fld of jpgCandidates) {
            const [files] = await bucket.getFiles({ prefix: fld + '/', maxResults: 50 }).catch(() => [[]]);
            const hit = pickFrom(files, /\.(jpe?g|png)$/i, true);
            if (hit) return hit;
        }
        for (const fld of zoomGridCandidates) {
            const [files] = await bucket.getFiles({ prefix: fld + '/', maxResults: 50 }).catch(() => [[]]);
            const hit = pickFrom(files, /\.(jpe?g|png|webp)$/i, false);
            if (hit) return hit;
        }
        return fallbackUrl;
    }

    let title = 'Durga Sarees — Wholesale Saree Catalog';
    let desc = 'Explore latest wholesale saree collections, live designs & ready stock from Durga Sarees, Surat.';
    let imgUrl = fallbackUrl;
    let targetAppUrl = 'https://durga-sarees.web.app/';

    try {
        const db = admin.firestore();
        const bucket = admin.storage().bucket('durga-sarees.firebasestorage.app');

        if (listId) {
            targetAppUrl = 'https://durga-sarees.web.app/?list=' + encodeURIComponent(listId);
            const listSnap = await db.collection('SharedLists').doc(listId).get();
            if (listSnap.exists) {
                const lData = listSnap.data() || {};
                const lTitle = String(lData.title || 'Selected Collection').trim();
                const ids = Array.isArray(lData.productIds) ? lData.productIds.filter(Boolean) : [];
                title = `${lTitle} (${ids.length} Design${ids.length === 1 ? '' : 's'}) | Durga Sarees`;
                desc = `Browse curated saree collection "${lTitle}" from Durga Sarees, Surat.`;
                if (ids.length > 0) {
                    const pSnap = await db.collection('Products').doc(String(ids[0])).get();
                    if (pSnap.exists) imgUrl = await resolveProductCoverImage(bucket, pSnap.data() || {});
                }
            }
        } else if (pid) {
            targetAppUrl = 'https://durga-sarees.web.app/?pid=' + encodeURIComponent(pid);
            const docSnap = await db.collection('Products').doc(pid).get();
            if (docSnap.exists) {
                const p = docSnap.data() || {};
                const pName = String(p.name || 'Durga Sarees').trim();
                title = `${pName} | Durga Sarees, Surat`;
                const specParts = [p.fabric, p.work, p.cut ? ('Cut: ' + p.cut) : '', p.packing ? ('Packing: ' + p.packing) : ''].filter(Boolean);
                if (specParts.length) desc = specParts.join(' • ') + ' — Durga Sarees, Surat';
                imgUrl = await resolveProductCoverImage(bucket, p);
            }
        }
    } catch (e) {
        console.warn('productPreview error:', e.message);
    }

    res.set('Cache-Control', 'public, max-age=180, s-maxage=300');
    res.status(200).send(`<!DOCTYPE html>
<html><head>
<meta charset="utf-8">
<title>${escMeta(title)}</title>
<meta property="og:type" content="${listId ? 'website' : 'product'}">
<meta property="og:site_name" content="Durga Sarees, Surat">
<meta property="og:title" content="${escMeta(title)}">
<meta property="og:description" content="${escMeta(desc)}">
<meta property="og:image" content="${escMeta(imgUrl)}">
<meta property="og:url" content="${escMeta(targetAppUrl)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${escMeta(title)}">
<meta name="twitter:description" content="${escMeta(desc)}">
<meta name="twitter:image" content="${escMeta(imgUrl)}">
<meta http-equiv="refresh" content="0;url=${escMeta(targetAppUrl)}">
</head><body>
<p>Opening <a href="${escMeta(targetAppUrl)}">${escMeta(title)}</a>...</p>
<script>window.location.replace(${JSON.stringify(targetAppUrl)});</script>
</body></html>`);
});

// Send Team Notifications (PC & Phone) when a CRM Work Ticket is created or updated — NEVER notifies the actor
exports.onStaffTaskWrite = functions.firestore.document('StaffTasks/{taskId}').onWrite(async (change, context) => {
    if (!change.after.exists) return null;
    const admin = getDefaultAdmin();
    const db = admin.firestore();
    const beforeData = change.before.exists ? (change.before.data() || {}) : null;
    const afterData = change.after.data() || {};
    const taskId = String(afterData.id || context.params.taskId || '').trim();

    function norm10(v) {
        const d = String(v || '').replace(/\D/g, '');
        return d.length >= 10 ? d.slice(-10) : '';
    }
    function extractPhones(data) {
        const set = new Set();
        if (!data) return set;
        const pMain = norm10(data.assignedToPhone);
        if (pMain) set.add(pMain);
        String(data.assignedToPhones || '').split(',').forEach(x => {
            const p = norm10(x);
            if (p) set.add(p);
        });
        return set;
    }

    if (beforeData) {
        const watched = ['status', 'dueDate', 'assignedToPhone', 'assignedToPhones', 'assignedGroup', 'assignedGroups', 'repliesJson', 'title', 'description', 'teamNote', 'delayReason'];
        const changed = watched.some(k => String(beforeData[k] ?? '') !== String(afterData[k] ?? ''));
        if (!changed) return null;
    }

    let actorPhone = '';
    if (!beforeData) {
        actorPhone = norm10(afterData.lastUpdatedByPhone || afterData.assignedByPhone);
    } else {
        actorPhone = norm10(afterData.lastUpdatedByPhone);
        if (!actorPhone && beforeData.status !== afterData.status && afterData.status === 'done') {
            actorPhone = norm10(afterData.completedByPhone);
        }
    }
    const actorName = String(afterData.lastUpdatedByName || (afterData.status === 'done' ? afterData.completedByName : '') || afterData.assignedByName || 'Team').trim();

    const targets = new Set();
    let staffDirData = null;
    async function addGroupMembersFromDir(data) {
        if (!data) return;
        const grpSet = new Set();
        if (data.assignedGroup) grpSet.add(String(data.assignedGroup).trim().toLowerCase());
        if (data.assignedGroups) String(data.assignedGroups).split(',').forEach(g => { const c = g.trim().toLowerCase(); if (c) grpSet.add(c); });
        if (String(data.assignedToPhone || '').toUpperCase().startsWith('GROUP:')) {
            grpSet.add(String(data.assignedToPhone).slice(6).trim().toLowerCase());
        }
        if (grpSet.size === 0) return;
        if (!staffDirData) {
            try {
                const sdSnap = await db.collection('Settings').doc('StaffDirectory').get();
                staffDirData = sdSnap.exists ? (sdSnap.data() || {}) : {};
            } catch (e) { staffDirData = {}; }
        }
        const matchedInDir = new Set();
        Object.keys(staffDirData).forEach(p => {
            const rec = staffDirData[p];
            const recGrp = rec && rec.teamGroup ? String(rec.teamGroup).trim().toLowerCase() : '';
            if (recGrp && grpSet.has(recGrp)) {
                const p10 = norm10(p);
                if (p10) {
                    targets.add(p10);
                    matchedInDir.add(recGrp);
                }
            }
        });
        for (const grp of grpSet) {
            if (matchedInDir.has(grp)) continue;
            try {
                const uSnap = await db.collection('Users').where('teamGroup', '==', grp).get();
                uSnap.forEach(doc => {
                    const ud = doc.data() || {};
                    const p10 = norm10(ud.phone || doc.id);
                    if (p10) targets.add(p10);
                });
            } catch (e) { }
        }
    }

    if (!beforeData) {
        extractPhones(afterData).forEach(p => targets.add(p));
        await addGroupMembersFromDir(afterData);
        if (String(afterData.assignedToPhone || '').toUpperCase() === 'POOL') {
            try {
                const rolesSnap = await db.collection('Settings').doc('Roles').get();
                const rd = rolesSnap.exists ? (rolesSnap.data() || {}) : {};
                Object.keys(rd).forEach(k => {
                    const rv = rd[k];
                    if (rv === 'staff' || rv === 'admin' || rv === 'superadmin') {
                        const p = norm10(k);
                        if (p) targets.add(p);
                    }
                });
                ['9998232380', '9712277640', '9328193525'].forEach(p => targets.add(p));
            } catch (e) { }
        }
    } else {
        for (const d of [beforeData, afterData]) {
            extractPhones(d).forEach(p => targets.add(p));
            await addGroupMembersFromDir(d);
            [d.assignedByPhone, d.completedByPhone, d.lastUpdatedByPhone].forEach(v => {
                const p = norm10(v);
                if (p) targets.add(p);
            });
        }
    }

    if (actorPhone) targets.delete(actorPhone);
    const recipientList = Array.from(targets).filter(p => p.length === 10);
    if (recipientList.length === 0) return null;

    const pTitle = String(afterData.title || 'CRM Ticket').trim().slice(0, 90);
    const pParty = String(afterData.partyName || '').trim();
    const isCreate = !beforeData;
    let notifTitle = isCreate ? `📋 New Work: ${pTitle}` : `🔔 Ticket Updated: ${pTitle}`;
    let notifBody = '';
    if (isCreate) {
        notifBody = `${actorName} assigned${pParty ? ' (' + pParty + ')' : ''}${afterData.dueDate ? ' • Due ' + afterData.dueDate : ''}`;
    } else {
        const diffs = [];
        if (beforeData.status !== afterData.status) diffs.push(`Status: ${String(afterData.status || '').toUpperCase()}`);
        if (String(beforeData.repliesJson || '') !== String(afterData.repliesJson || '')) {
            try {
                const reps = JSON.parse(afterData.repliesJson || '[]');
                const lastR = Array.isArray(reps) && reps.length ? reps[reps.length - 1] : null;
                if (lastR && lastR.text) diffs.push(`Reply: "${String(lastR.text).slice(0, 70)}"`);
            } catch (e) { diffs.push('New reply added'); }
        }
        if (beforeData.assignedToPhone !== afterData.assignedToPhone || beforeData.assignedToPhones !== afterData.assignedToPhones) {
            diffs.push(`Assigned: ${afterData.assignedToName || afterData.assignedToPhone || 'Team'}`);
        }
        if (beforeData.dueDate !== afterData.dueDate) diffs.push(`Due: ${afterData.dueDate}`);
        if (beforeData.delayReason !== afterData.delayReason && afterData.delayReason) diffs.push(`Delay: ${afterData.delayReason}`);
        notifBody = `${actorName}${pParty ? ' (' + pParty + ')' : ''}: ${diffs.join(' • ') || 'Ticket details updated'}`;
    }

    try {
        await db.collection('TeamNotifications').doc(`${taskId}_${Date.now()}`).set({
            taskId,
            targetPhones: recipientList,
            actorPhone,
            actorName,
            kind: isCreate ? 'task_created' : 'task_updated',
            title: notifTitle.slice(0, 140),
            body: notifBody.slice(0, 240),
            partyName: pParty,
            partyCode: String(afterData.partyCode || ''),
            createdAtMs: Date.now()
        });
    } catch (err) {
        console.error('onStaffTaskWrite error:', err);
    }
    return null;
});

// Meta WhatsApp Cloud API backend (asia-south1, Graph API v25.0)
const whatsapp = require('./whatsapp');
exports.whatsappWebhook = whatsapp.whatsappWebhook;
exports.whatsappSend = whatsapp.whatsappSend;
exports.whatsappMedia = whatsapp.whatsappMedia;
exports.metaCatalogFeed = whatsapp.metaCatalogFeed;

