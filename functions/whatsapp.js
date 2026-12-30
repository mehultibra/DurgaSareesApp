const crypto = require('crypto');
const zlib = require('zlib');
const functions = require('firebase-functions/v1');
const {
    processInboundBotFlow,
    generateMetaCatalogCsv,
    logWhatsAppSystemError,
    verifyWaClickToken,
    sendProductReadyDesigns,
    getBotConfig,
    resolveCustomerTier,
    prewarmBotCaches
} = require('./whatsapp_bot');
const { sendErpPdfReports, normalizePartyDocId, unwrapFirestoreArrays } = require('./whatsapp_pdf');

const REGION = 'asia-south1';
const GRAPH_VERSION = 'v25.0';
const SUPER_ADMIN_PHONES = new Set(['9998232380', '9712277640', '9328193525']);
const STATUS_RANK = { sending: 0, sent: 1, delivered: 2, read: 3 };

let _httpClient = null;
function getHttpClient() {
    if (!_httpClient) {
        const axios = require('axios');
        const https = require('https');
        _httpClient = axios.create({
            httpsAgent: new https.Agent({ keepAlive: true, maxSockets: 25 })
        });
    }
    return _httpClient;
}

const _waClickDedupeMap = new Map();
const WA_CLICK_DEDUPE_MS = 10 * 60 * 1000;

function getAdmin() {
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

function getPhone10(raw) {
    const digits = String(raw || '').replace(/\D/g, '');
    return digits.length >= 10 ? digits.slice(-10) : digits;
}

function sanitizeDocId(raw) {
    return String(raw || '').trim().replace(/[/.#$[\]]+/g, '_');
}

function safeEqualStrings(a, b) {
    const bufA = Buffer.from(String(a || ''), 'utf8');
    const bufB = Buffer.from(String(b || ''), 'utf8');
    if (bufA.length === 0 || bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
}

function verifyMetaSignature(rawBody, signatureHeader, appSecret) {
    if (!appSecret || !rawBody || !signatureHeader) return false;
    const sigStr = String(signatureHeader).trim();
    if (!sigStr.startsWith('sha256=')) return false;
    const incomingHex = sigStr.slice(7).trim();
    if (!/^[a-fA-F0-9]{64}$/.test(incomingHex)) return false;

    const bodyBuf = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody), 'utf8');
    const expectedHex = crypto.createHmac('sha256', appSecret).update(bodyBuf).digest('hex');
    return crypto.timingSafeEqual(Buffer.from(expectedHex, 'hex'), Buffer.from(incomingHex, 'hex'));
}

function extractMessageContent(msg) {
    const type = String(msg && msg.type || 'unknown');
    if (type === 'text') {
        return { text: String(msg.text && msg.text.body || ''), triggerId: '' };
    }
    if (type === 'button') {
        return {
            text: String(msg.button && (msg.button.text || msg.button.payload) || '[Button]'),
            triggerId: String(msg.button && msg.button.payload || '').trim()
        };
    }
    if (type === 'interactive') {
        const inter = msg.interactive || {};
        if (inter.type === 'nfm_reply' || inter.nfm_reply) {
            const nfm = inter.nfm_reply || {};
            let parsedJson = {};
            try {
                parsedJson = JSON.parse(String(nfm.response_json || '{}'));
            } catch (e) {
                parsedJson = {};
            }
            const labelMap = { os: 'Pending O/S', ledger: 'Ledger Statement', sales: 'Finish Sales', lr: 'Transport & LR' };
            const repArr = Array.isArray(parsedJson.reports) ? parsedJson.reports : [];
            const repLabels = repArr.map(r => labelMap[String(r || '').toLowerCase()] || r).filter(Boolean);
            const catArr = []
                .concat(Array.isArray(parsedJson.categories) ? parsedJson.categories : [])
                .concat(Array.isArray(parsedJson.categories_more) ? parsedJson.categories_more : []);
            const catLabels = Array.from(new Set(
                catArr.map(c => String(c || '').trim()).filter(c => c && c !== '__none__')
            ));
            const billStr = String(parsedJson.bill_no || '').trim();
            const parts = [];
            if (catLabels.length > 0) parts.push(`Categories: ${catLabels.join(', ')}`);
            if (repLabels.length > 0) parts.push(`Reports: ${repLabels.join(', ')}`);
            if (billStr) parts.push(`Bill #${billStr}`);
            return {
                text: parts.length > 0 ? `☑️ Flow Selection — ${parts.join(' | ')}` : '☑️ Flow Selection Submitted',
                triggerId: 'nfm_reply',
                nfmResponse: parsedJson
            };
        }
        const reply = inter.button_reply || inter.list_reply || {};
        return {
            text: String(reply.title || reply.id || '[Interactive]'),
            triggerId: String(reply.id || '').trim()
        };
    }
    if (type === 'image' || type === 'document' || type === 'video' || type === 'audio' || type === 'sticker') {
        const media = msg[type] || {};
        const caption = String(media.caption || '').trim();
        const filename = String(media.filename || '').trim();
        const label = type === 'document' ? (filename || 'Document') : type.charAt(0).toUpperCase() + type.slice(1);
        return {
            text: caption || `[${label}]`,
            mediaId: String(media.id || ''),
            mimeType: String(media.mime_type || ''),
            filename,
            triggerId: ''
        };
    }
    if (type === 'location') {
        const loc = msg.location || {};
        return { text: String(loc.name || loc.address || `[Location ${loc.latitude || ''},${loc.longitude || ''}]`).trim(), triggerId: '' };
    }
    if (type === 'reaction') {
        return { text: `Reacted ${String(msg.reaction && msg.reaction.emoji || '')}`.trim(), triggerId: '' };
    }
    if (type === 'order') {
        const items = (msg.order && Array.isArray(msg.order.product_items)) ? msg.order.product_items : [];
        return { text: `🛒 Cart Order (${items.length} item${items.length === 1 ? '' : 's'})`, triggerId: '' };
    }
    return { text: `[${type}]`, triggerId: '' };
}

async function resolvePartyFromDirectory(db, phone10) {
    if (!phone10 || phone10.length !== 10) return { partyCode: '', partyName: '', accounts: [] };
    try {
        const dirSnap = await db.collection('PhoneDirectory').doc(phone10).get();
        if (!dirSnap.exists) return { partyCode: '', partyName: '', accounts: [] };
        const dirData = dirSnap.data() || {};
        let rawAccounts = Array.isArray(dirData.matchedAccounts) ? dirData.matchedAccounts : [];
        if (rawAccounts.length === 0 && typeof dirData.matchedAccountsJson === 'string' && dirData.matchedAccountsJson) {
            try {
                const parsed = JSON.parse(dirData.matchedAccountsJson);
                if (Array.isArray(parsed)) rawAccounts = parsed;
            } catch (e) { /* ignore malformed matchedAccountsJson */ }
        }
        const accounts = [];
        const seen = new Set();
        for (const a of rawAccounts) {
            const c = String(a && (a.code || a.c) || '').trim();
            if (!c) continue;
            const key = c.toUpperCase();
            if (seen.has(key)) continue;
            seen.add(key);
            accounts.push({
                code: c,
                name: String(a && (a.name || a.n) || c).trim(),
                role: String(a && a.role || 'customer').trim(),
                station: String(a && (a.station || a.ct) || '').trim()
            });
        }
        const fallbackCode = String(dirData.partyCode || '').trim();
        const fallbackName = String(dirData.partyName || fallbackCode).trim();
        if (fallbackCode && !seen.has(fallbackCode.toUpperCase())) {
            accounts.push({ code: fallbackCode, name: fallbackName, role: 'customer', station: '' });
        }
        const preferred = accounts.find(a => a && a.role === 'customer') || accounts[0] || {};
        return {
            partyCode: String(preferred.code || fallbackCode || '').trim(),
            partyName: String(preferred.name || fallbackName || '').trim(),
            accounts
        };
    } catch (err) {
        console.warn('PhoneDirectory lookup warning:', err.message);
        return { partyCode: '', partyName: '', accounts: [] };
    }
}

async function handleInboundMessage(db, admin, value, msg) {
    const wamid = String(msg && msg.id || '').trim();
    if (!wamid) return;

    const contacts = Array.isArray(value.contacts) ? value.contacts : [];
    const matchedContact = contacts.find(c => c && (c.wa_id === msg.from || (msg.user_id && c.user_id === msg.user_id))) || contacts[0] || {};

    const waId = String(msg.from || matchedContact.wa_id || '').replace(/\D/g, '');
    const bsuid = String(msg.user_id || matchedContact.user_id || msg.bsuid || matchedContact.bsuid || '').trim();
    const phone10 = getPhone10(waId);
    const chatId = phone10 || sanitizeDocId(bsuid);
    if (!chatId) return;

    const profileName = String(matchedContact.profile && matchedContact.profile.name || '').trim();
    const parsed = extractMessageContent(msg);
    const tsSec = Number(msg.timestamp || 0);
    const timestampMs = tsSec > 0 ? tsSec * 1000 : Date.now();
    const nowIso = new Date(timestampMs).toISOString();

    const chatRef = db.collection('WhatsAppChats').doc(chatId);
    const msgRef = chatRef.collection('messages').doc(sanitizeDocId(wamid));

    // Fetch PhoneDirectory & existing chat doc in parallel for party auto-matching
    const [chatSnap, dirMatch] = await Promise.all([
        chatRef.get().catch(() => null),
        resolvePartyFromDirectory(db, phone10)
    ]);

    const msgDoc = {
        wamid,
        direction: 'inbound',
        type: String(msg.type || 'text'),
        text: parsed.text,
        body: parsed.text,
        from: waId || chatId,
        phone10: phone10 || '',
        profileName,
        status: 'received',
        timestampMs,
        timestamp: nowIso,
        createdAt: admin.firestore.FieldValue.serverTimestamp()
    };
    if (bsuid) msgDoc.bsuid = bsuid;
    if (parsed.mediaId) msgDoc.mediaId = parsed.mediaId;
    if (parsed.mimeType) msgDoc.mimeType = parsed.mimeType;
    if (parsed.filename) msgDoc.filename = parsed.filename;
    if (msg.context && msg.context.id) msgDoc.replyToWamid = String(msg.context.id);

    // Idempotent insert by wamid so Meta retries never duplicate messages or double-count unread
    let isNewMessage = false;
    try {
        await msgRef.create(msgDoc);
        isNewMessage = true;
    } catch (err) {
        if (err && (err.code === 6 || /ALREADY_EXISTS/i.test(String(err.message)))) {
            return;
        }
        throw err;
    }

    if (!isNewMessage) return;

    const existingChat = chatSnap && chatSnap.exists ? (chatSnap.data() || {}) : {};
    const isFirstEverInbound = !chatSnap || !chatSnap.exists || !existingChat.lastInboundMs;
    const verifiedAccounts = Array.isArray(dirMatch.accounts) ? dirMatch.accounts.slice() : [];
    const adminLinkedCode = String(existingChat.partyCode || '').trim();
    const adminLinkedName = String(existingChat.partyName || adminLinkedCode).trim();
    if (adminLinkedCode && !verifiedAccounts.some(a => a.code.toUpperCase() === adminLinkedCode.toUpperCase())) {
        verifiedAccounts.push({ code: adminLinkedCode, name: adminLinkedName, role: 'customer', station: '' });
    }
    const resolvedPartyCode = dirMatch.partyCode || adminLinkedCode;
    const resolvedPartyName = dirMatch.partyName || adminLinkedName;

    const chatUpdate = {
        phone10: phone10 || String(existingChat.phone10 || ''),
        waId: waId || String(existingChat.waId || ''),
        lastMessage: parsed.text.slice(0, 500),
        lastMessageAt: nowIso,
        lastMessageMs: timestampMs,
        lastInboundAt: nowIso,
        lastInboundMs: timestampMs,
        lastDirection: 'inbound',
        unreadCount: admin.firestore.FieldValue.increment(1),
        updatedAt: admin.firestore.FieldValue.serverTimestamp()
    };
    if (bsuid) chatUpdate.bsuid = bsuid;
    if (profileName) chatUpdate.profileName = profileName;
    if (resolvedPartyCode) chatUpdate.partyCode = resolvedPartyCode;
    if (resolvedPartyName) chatUpdate.partyName = resolvedPartyName;

    await chatRef.set(chatUpdate, { merge: true });

    try {
        await processInboundBotFlow({
            db,
            admin,
            http: getHttpClient(),
            msg,
            chatId,
            phone10,
            waId,
            bsuid,
            profileName,
            parsed,
            existingChat,
            isFirstEverInbound,
            resolvedPartyCode, // strict PhoneDirectory or Admin-linked WhatsAppChats.partyCode only
            resolvedPartyName,
            verifiedAccounts
        });
    } catch (botErr) {
        const errDetail = (botErr && botErr.response && botErr.response.data)
            ? JSON.stringify(botErr.response.data)
            : String(botErr && botErr.message || botErr || 'Unknown bot error');
        console.warn('WhatsApp auto-reply warning:', errDetail);
        logWhatsAppSystemError(db, 'WhatsApp Bot Error', errDetail, phone10 || chatId, 'whatsapp-webhook');
        await chatRef.set({
            lastBotError: errDetail.slice(0, 800),
            lastBotErrorAtMs: Date.now()
        }, { merge: true }).catch(() => null);
    }
}

async function handleStatusUpdate(db, admin, st) {
    const wamid = String(st && st.id || '').trim();
    if (!wamid) return;

    const waId = String(st.recipient_id || '').replace(/\D/g, '');
    const bsuid = String(st.recipient_user_id || st.user_id || st.bsuid || '').trim();
    const phone10 = getPhone10(waId);
    const chatId = phone10 || sanitizeDocId(bsuid);
    if (!chatId) return;

    const newStatus = String(st.status || '').trim().toLowerCase(); // sent | delivered | read | failed
    if (!newStatus) return;

    const tsSec = Number(st.timestamp || 0);
    const statusMs = tsSec > 0 ? tsSec * 1000 : Date.now();
    const statusIso = new Date(statusMs).toISOString();

    const chatRef = db.collection('WhatsAppChats').doc(chatId);
    const msgRef = chatRef.collection('messages').doc(sanitizeDocId(wamid));
    const msgSnap = await msgRef.get().catch(() => null);
    const existing = msgSnap && msgSnap.exists ? (msgSnap.data() || {}) : {};
    const existingStatus = String(existing.status || '').toLowerCase();
    const existingRank = Object.prototype.hasOwnProperty.call(STATUS_RANK, existingStatus) ? STATUS_RANK[existingStatus] : -1;
    const newRank = Object.prototype.hasOwnProperty.call(STATUS_RANK, newStatus) ? STATUS_RANK[newStatus] : -1;

    const statusPatch = {
        wamid,
        updatedAt: admin.firestore.FieldValue.serverTimestamp()
    };
    if (bsuid) statusPatch.bsuid = bsuid;

    // Preserve dedicated per-stage timestamps without overwriting earlier stages
    if (newStatus === 'sent' && !existing.sentAtMs) {
        statusPatch.sentAtMs = statusMs;
        statusPatch.sentAt = statusIso;
    } else if (newStatus === 'delivered' && !existing.deliveredAtMs) {
        statusPatch.deliveredAtMs = statusMs;
        statusPatch.deliveredAt = statusIso;
    } else if (newStatus === 'read' && !existing.readAtMs) {
        statusPatch.readAtMs = statusMs;
        statusPatch.readAt = statusIso;
    } else if (newStatus === 'failed' && !existing.failedAtMs) {
        statusPatch.failedAtMs = statusMs;
        statusPatch.failedAt = statusIso;
    }

    if (newStatus === 'failed' && Array.isArray(st.errors) && st.errors.length > 0) {
        const e0 = st.errors[0] || {};
        statusPatch.errorCode = e0.code || null;
        statusPatch.errorMessage = String(e0.message || e0.title || 'Delivery failed');
        logWhatsAppSystemError(
            db,
            'WhatsApp Delivery Failed',
            `Code ${e0.code || '?'}: ${statusPatch.errorMessage}${e0.error_data && e0.error_data.details ? ' | ' + e0.error_data.details : ''}`,
            phone10 || chatId,
            'whatsapp-status'
        );
    }

    // Monotonic status order (sent < delivered < read) prevents out-of-order downgrades
    const canAdvanceStatus = (
        (newRank >= 0 && (existingRank < 0 || newRank >= existingRank)) ||
        (newStatus === 'failed' && existingRank < 2) ||
        existingRank < 0
    );
    if (canAdvanceStatus) {
        statusPatch.status = newStatus;
        statusPatch.statusTimestampMs = statusMs;
        statusPatch.statusUpdatedAt = statusIso;
    }

    await msgRef.set(statusPatch, { merge: true });
}

async function authorizeStaffCaller(req, admin, db) {
    const authHeader = String(req.get('authorization') || req.get('Authorization') || '');
    if (!authHeader.startsWith('Bearer ')) {
        return { ok: false, status: 401, error: 'Missing Authorization Bearer token' };
    }
    const idToken = authHeader.slice(7).trim();
    if (!idToken) {
        return { ok: false, status: 401, error: 'Empty Authorization Bearer token' };
    }

    let decoded;
    try {
        decoded = await admin.auth().verifyIdToken(idToken);
    } catch (err) {
        return { ok: false, status: 401, error: 'Invalid or expired Firebase ID token' };
    }

    const rawPhone = String(decoded.phone_number || '').trim();
    const phone10 = getPhone10(rawPhone);
    const e164 = phone10.length === 10 ? `+91${phone10}` : rawPhone;

    if (SUPER_ADMIN_PHONES.has(phone10)) {
        let staffName = String(decoded.name || '').trim();
        try {
            const uSnap = await db.collection('Users').doc(e164).get();
            if (uSnap.exists) {
                const ud = uSnap.data() || {};
                staffName = String(ud.name || ud.firm || staffName || '').trim();
            }
        } catch (e) { /* ignore optional display lookup */ }
        return { ok: true, uid: decoded.uid, phone10, phone: e164, role: 'superadmin', staffName: staffName || e164 };
    }

    const [rolesSnap, userSnapE164, userSnap10] = await Promise.all([
        db.collection('Settings').doc('Roles').get().catch(() => null),
        e164 ? db.collection('Users').doc(e164).get().catch(() => null) : Promise.resolve(null),
        phone10 ? db.collection('Users').doc(phone10).get().catch(() => null) : Promise.resolve(null)
    ]);

    const rolesData = rolesSnap && rolesSnap.exists ? (rolesSnap.data() || {}) : {};
    const roleVal = String(rolesData[e164] || rolesData[phone10] || rolesData[rawPhone] || '').toLowerCase();
    const userDoc = (userSnapE164 && userSnapE164.exists ? userSnapE164.data() : null)
        || (userSnap10 && userSnap10.exists ? userSnap10.data() : null)
        || {};

    const isAuthorized = (
        roleVal === 'superadmin' ||
        roleVal === 'admin' ||
        roleVal === 'staff' ||
        userDoc.isSuperAdmin === true ||
        userDoc.isAdmin === true ||
        userDoc.isStaff === true ||
        String(userDoc.role || '').toLowerCase() === 'superadmin' ||
        String(userDoc.role || '').toLowerCase() === 'admin' ||
        String(userDoc.role || '').toLowerCase() === 'staff'
    );

    if (!isAuthorized) {
        return { ok: false, status: 403, error: 'Forbidden: Admin or Staff access required' };
    }

    const staffName = String(userDoc.name || userDoc.firm || decoded.name || e164 || decoded.uid).trim();
    return {
        ok: true,
        uid: decoded.uid,
        phone10,
        phone: e164,
        role: roleVal || String(userDoc.role || (userDoc.isAdmin ? 'admin' : 'staff')),
        staffName
    };
}

function buildMetaMessagePayload(body, recipientId) {
    const type = String(body.type || '').trim().toLowerCase();
    const templateName = String(body.templateName || (body.template && body.template.name) || '').trim();
    const imageUrl = String(body.imageUrl || (type === 'image' ? body.mediaUrl : '') || (body.image && body.image.link) || '').trim();
    const imageMediaId = String((type === 'image' ? body.mediaId : '') || (body.image && body.image.id) || '').trim();
    const documentUrl = String(body.documentUrl || (type !== 'image' ? body.mediaUrl : '') || (body.document && body.document.link) || '').trim();
    const docMediaId = String((type === 'document' ? body.mediaId : '') || (body.document && body.document.id) || '').trim();
    const textBody = String(body.text || body.message || (body.textObj && body.textObj.body) || '').trim();

    if (type === 'template' || templateName) {
        const tplName = templateName;
        if (!tplName) throw new Error('Missing templateName');
        const langCode = String(body.languageCode || (body.template && body.template.language && body.template.language.code) || 'en_US').trim();

        let components = Array.isArray(body.components)
            ? body.components
            : (body.template && Array.isArray(body.template.components) ? body.template.components : []);

        if ((!components || components.length === 0) && (Array.isArray(body.bodyParams) || body.headerDocumentUrl)) {
            components = [];
            if (body.headerDocumentUrl) {
                components.push({
                    type: 'header',
                    parameters: [{
                        type: 'document',
                        document: {
                            link: String(body.headerDocumentUrl),
                            filename: String(body.filename || 'Document.pdf')
                        }
                    }]
                });
            }
            if (Array.isArray(body.bodyParams) && body.bodyParams.length > 0) {
                components.push({
                    type: 'body',
                    parameters: body.bodyParams.map(val => ({ type: 'text', text: String(val ?? '') }))
                });
            }
        }

        const tplObj = { name: tplName, language: { code: langCode } };
        if (components && components.length > 0) tplObj.components = components;

        return {
            apiPayload: {
                messaging_product: 'whatsapp',
                recipient_type: 'individual',
                to: recipientId,
                type: 'template',
                template: tplObj
            },
            summaryText: `[Template: ${tplName}]${textBody ? ' ' + textBody : ''}`,
            msgType: 'template',
            templateName: tplName
        };
    }

    if (type === 'image' || imageUrl) {
        if (!imageUrl && !imageMediaId) throw new Error('Missing imageUrl or mediaId');
        const caption = String(body.caption || textBody || '').trim();
        const imgObj = imageMediaId ? { id: imageMediaId } : { link: imageUrl };
        if (caption) imgObj.caption = caption;

        return {
            apiPayload: {
                messaging_product: 'whatsapp',
                recipient_type: 'individual',
                to: recipientId,
                type: 'image',
                image: imgObj
            },
            summaryText: caption || '[Image]',
            msgType: 'image',
            mediaUrl: imageUrl,
            mediaId: imageMediaId
        };
    }

    if (type === 'document' || documentUrl || docMediaId) {
        if (!documentUrl && !docMediaId) throw new Error('Missing documentUrl or mediaId');
        const filename = String(body.filename || (body.document && body.document.filename) || 'Document.pdf').trim();
        const caption = String(body.caption || textBody || '').trim();
        const docObj = docMediaId ? { id: docMediaId, filename } : { link: documentUrl, filename };
        if (caption) docObj.caption = caption;

        return {
            apiPayload: {
                messaging_product: 'whatsapp',
                recipient_type: 'individual',
                to: recipientId,
                type: 'document',
                document: docObj
            },
            summaryText: caption || `[PDF: ${filename}]`,
            msgType: 'document',
            documentUrl,
            mediaId: docMediaId,
            filename
        };
    }

    if (!textBody) {
        throw new Error('Provide text/message, templateName, or documentUrl');
    }

    return {
        apiPayload: {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: recipientId,
            type: 'text',
            text: {
                preview_url: Boolean(body.previewUrl),
                body: textBody
            }
        },
        summaryText: textBody,
        msgType: 'text'
    };
}

exports.whatsappWebhook = functions.region(REGION).runWith({ memory: '512MB', minInstances: 1 }).https.onRequest(async (req, res) => {
    if (req.method === 'OPTIONS') {
        res.set('Access-Control-Allow-Origin', '*');
        res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.set('Access-Control-Allow-Headers', 'Content-Type');
        return res.status(204).send('');
    }

    if (req.method === 'GET') {
        if (String(req.query.ping || '') === '1') {
            try {
                const admin = getAdmin();
                await Promise.race([
                    prewarmBotCaches(admin.firestore(), admin),
                    new Promise(r => setTimeout(r, 8000))
                ]);
            } catch (e) { }
            return res.status(200).json({ ok: true, fn: 'whatsappWebhook', ts: Date.now() });
        }
        const mode = String(req.query['hub.mode'] || '');
        const token = String(req.query['hub.verify_token'] || '');
        const challenge = String(req.query['hub.challenge'] || '');
        const expectedToken = String(process.env.WA_VERIFY_TOKEN || '');

        if (mode === 'subscribe' && expectedToken && safeEqualStrings(token, expectedToken)) {
            return res.status(200).type('text/plain').send(challenge);
        }
        return res.sendStatus(403);
    }

    if (req.method !== 'POST') {
        return res.sendStatus(405);
    }

    if (req.body && req.body.action === 'wa_link_click') {
        res.set('Access-Control-Allow-Origin', '*');
        try {
            const decoded = verifyWaClickToken(req.body.wak);
            if (!decoded) {
                return res.status(403).json({ ok: false, error: 'Invalid or expired token' });
            }
            const pid = String(req.body.pid || '').trim();
            if (!pid) {
                return res.status(400).json({ ok: false, error: 'Missing pid' });
            }
            const now = Date.now();
            const dedupeKey = `${decoded.chatId}|${pid}`;
            const ramPrev = _waClickDedupeMap.get(dedupeKey) || 0;
            if (ramPrev && (now - ramPrev) < WA_CLICK_DEDUPE_MS) {
                return res.status(200).json({ ok: true, deduped: true });
            }

            const admin = getAdmin();
            const db = admin.firestore();
            const chatRef = db.collection('WhatsAppChats').doc(decoded.chatId);
            const [chatSnap, botCfg, liveTier] = await Promise.all([
                chatRef.get().catch(() => null),
                getBotConfig(db),
                resolveCustomerTier(db, decoded.phone10)
            ]);
            const chatData = (chatSnap && chatSnap.exists) ? (chatSnap.data() || {}) : {};
            const lastSentMap = (chatData.lastClickSent && typeof chatData.lastClickSent === 'object') ? chatData.lastClickSent : {};
            const dbPrev = Number(lastSentMap[pid] || 0);
            if (dbPrev && (now - dbPrev) < WA_CLICK_DEDUPE_MS) {
                if (_waClickDedupeMap.size > 2000) _waClickDedupeMap.clear();
                _waClickDedupeMap.set(dedupeKey, dbPrev);
                return res.status(200).json({ ok: true, deduped: true });
            }

            if (_waClickDedupeMap.size > 2000) _waClickDedupeMap.clear();
            _waClickDedupeMap.set(dedupeKey, now);
            await chatRef.set({
                lastClickSent: Object.assign({}, lastSentMap, { [pid]: now })
            }, { merge: true }).catch(() => null);

            const resolvedTier = (liveTier === 'retail' && chatData.partyCode) ? 'b2b' : (liveTier || decoded.tier || 'retail');
            const ctx = {
                db,
                admin,
                http: getHttpClient(),
                botCfg,
                tier: resolvedTier,
                chatId: decoded.chatId,
                phone10: decoded.phone10 || String(chatData.phone10 || ''),
                waId: decoded.recipientId || String(chatData.waId || ''),
                bsuid: String(chatData.bsuid || ''),
                profileName: String(chatData.profileName || ''),
                recipientId: decoded.recipientId,
                resolvedPartyCode: String(chatData.partyCode || ''),
                resolvedPartyName: String(chatData.partyName || ''),
                verifiedAccounts: [],
                session: {}
            };
            await sendProductReadyDesigns(ctx, pid);
            return res.status(200).json({ ok: true });
        } catch (clickErr) {
            console.error('wa_link_click error:', clickErr.message);
            try {
                logWhatsAppSystemError(getAdmin().firestore(), 'WhatsApp Link Click Error', clickErr.message, '', 'whatsapp-webhook');
            } catch (e) { }
            return res.status(500).json({ ok: false, error: clickErr.message });
        }
    }

    const appSecret = String(process.env.WA_APP_SECRET || '');
    if (!appSecret) {
        console.error('whatsappWebhook POST rejected: WA_APP_SECRET is not configured');
        return res.status(403).send('Webhook secret not configured');
    }

    const sigHeader = req.get('x-hub-signature-256');
    if (!verifyMetaSignature(req.rawBody, sigHeader, appSecret)) {
        console.warn('whatsappWebhook POST rejected: invalid X-Hub-Signature-256');
        return res.sendStatus(403);
    }

    try {
        const admin = getAdmin();
        const db = admin.firestore();
        const payload = req.body || {};
        const entries = Array.isArray(payload.entry) ? payload.entry : [];
        const tasks = [];

        for (const entry of entries) {
            const changes = Array.isArray(entry && entry.changes) ? entry.changes : [];
            for (const change of changes) {
                const value = change && change.value ? change.value : {};
                const messages = Array.isArray(value.messages) ? value.messages : [];
                const statuses = Array.isArray(value.statuses) ? value.statuses : [];

                for (const msg of messages) {
                    tasks.push(handleInboundMessage(db, admin, value, msg).catch(err => {
                        console.error('whatsappWebhook message error:', err.message);
                    }));
                }
                for (const st of statuses) {
                    tasks.push(handleStatusUpdate(db, admin, st).catch(err => {
                        console.error('whatsappWebhook status error:', err.message);
                    }));
                }
            }
        }

        if (tasks.length > 0) {
            await Promise.race([
                Promise.all(tasks),
                new Promise(resolve => setTimeout(resolve, 25000))
            ]);
        }
    } catch (err) {
        console.error('whatsappWebhook processing error:', err.message);
    }

    return res.status(200).send('EVENT_RECEIVED');
});

exports.whatsappSend = functions.region(REGION).runWith({ memory: '512MB' }).https.onRequest(async (req, res) => {
    res.set('Access-Control-Allow-Origin', '*');
    res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');

    if (req.method === 'OPTIONS') {
        return res.status(204).send('');
    }
    if (req.method === 'GET' && String(req.query.ping || '') === '1') {
        return res.status(200).json({ ok: true, fn: 'whatsappSend', ts: Date.now() });
    }
    if (req.method !== 'POST') {
        return res.status(405).json({ success: false, error: 'Method not allowed' });
    }

    const admin = getAdmin();
    const db = admin.firestore();

    const auth = await authorizeStaffCaller(req, admin, db);
    if (!auth.ok) {
        return res.status(auth.status).json({ success: false, error: auth.error });
    }

    const accessToken = String(process.env.WA_ACCESS_TOKEN || '').trim();
    const phoneNumberId = String(process.env.WA_PHONE_NUMBER_ID || '').trim();
    if (!accessToken || !phoneNumberId) {
        return res.status(503).json({
            success: false,
            error: 'Meta WhatsApp credentials (WA_ACCESS_TOKEN / WA_PHONE_NUMBER_ID) are not configured on the server yet.'
        });
    }

    const body = req.body || {};
    const rawTo = String(body.to || body.phone || body.phone10 || '').trim();
    const rawDigits = rawTo.replace(/\D/g, '');
    const bsuid = String(body.bsuid || '').trim();
    const phone10 = getPhone10(rawDigits);
    const chatId = phone10 || sanitizeDocId(bsuid);

    if (!chatId) {
        return res.status(400).json({ success: false, error: 'Missing recipient phone/to or bsuid' });
    }

    const chatRef = db.collection('WhatsAppChats').doc(chatId);
    const [chatSnap, dirMatch] = await Promise.all([
        chatRef.get().catch(() => null),
        resolvePartyFromDirectory(db, phone10)
    ]);
    const existingChat = chatSnap && chatSnap.exists ? (chatSnap.data() || {}) : {};

    // Prefer full explicit country code if provided, else stored waId from chat, else +91 for 10-digit Indian numbers
    let targetWaId = rawDigits.length > 10
        ? rawDigits
        : String(existingChat.waId || (phone10.length === 10 ? '91' + phone10 : '')).replace(/\D/g, '');
    const recipientId = targetWaId || bsuid || String(existingChat.bsuid || '');

    // Multi-report ERP PDF generation & instant WhatsApp Cloud API delivery
    if (String(body.action || '').trim() === 'send_erp_pdfs') {
        try {
            const pCode = String(body.partyCode || dirMatch.partyCode || existingChat.partyCode || '').trim();
            const pName = String(body.partyName || dirMatch.partyName || existingChat.partyName || pCode).trim();
            if (!pCode) {
                return res.status(400).json({ success: false, error: 'Missing partyCode (link this chat to an ERP party first).' });
            }
            const pDocId = normalizePartyDocId(pCode);
            const [repSnap, custSnap] = await Promise.all([
                db.collection('AccountingReports').doc(pDocId).get().catch(() => null),
                db.collection('AccountingCustomers').doc(pDocId).get().catch(() => null)
            ]);
            const repData = repSnap && repSnap.exists ? unwrapFirestoreArrays(repSnap.data() || {}) : {};
            const custData = custSnap && custSnap.exists ? (custSnap.data() || {}) : {};

            const pdfRes = await sendErpPdfReports({
                db,
                admin,
                http: getHttpClient(),
                recipientId,
                chatId,
                phone10,
                waId: targetWaId,
                bsuid,
                partyCode: pCode,
                partyName: pName,
                repData,
                custData,
                reportTypes: Array.isArray(body.reportTypes) ? body.reportTypes : ['os'],
                billNo: String(body.billNo || '').trim(),
                isBot: false,
                staffName: String(body.staffName || auth.staffName || 'Staff').trim(),
                staffPhone: auth.phone10 || auth.phone || '',
                staffUid: auth.uid
            });
            if (pdfRes && pdfRes.notFound) {
                const missList = Array.isArray(pdfRes.missingBills) ? pdfRes.missingBills : [];
                return res.status(404).json({
                    success: false,
                    missingBills: missList,
                    error: missList.length > 0
                        ? `Requested bill(s) not found: ${missList.join(', ')}`
                        : 'Requested bill or report data was not found for this party.'
                });
            }
            return res.status(200).json({
                success: true,
                sentCount: pdfRes.sentCount,
                results: pdfRes.results,
                missingBills: Array.isArray(pdfRes.missingBills) ? pdfRes.missingBills : [],
                phone10: phone10 || chatId,
                waId: recipientId
            });
        } catch (pdfErr) {
            const metaErr = pdfErr && pdfErr.response && pdfErr.response.data && pdfErr.response.data.error;
            const errMsg = (metaErr && (metaErr.error_user_msg || metaErr.message)) || pdfErr.message || 'Failed to send ERP PDFs';
            logWhatsAppSystemError(
                db,
                'WhatsApp PDF Send Error',
                errMsg + (pdfErr && pdfErr.response ? ' | ' + JSON.stringify(pdfErr.response.data) : ''),
                phone10 || chatId,
                'whatsapp-send'
            );
            return res.status(metaErr ? 400 : 500).json({
                success: false,
                error: errMsg,
                metaError: pdfErr && pdfErr.response ? pdfErr.response.data : undefined
            });
        }
    }

    let built;
    try {
        built = buildMetaMessagePayload(body, recipientId);
    } catch (err) {
        return res.status(400).json({ success: false, error: err.message });
    }

    try {
        const http = getHttpClient();
        const graphUrl = `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(phoneNumberId)}/messages`;
        const metaRes = await http.post(graphUrl, built.apiPayload, {
            headers: {
                Authorization: `Bearer ${accessToken}`,
                'Content-Type': 'application/json'
            },
            timeout: 15000
        });

        const metaData = metaRes.data || {};
        const wamid = String(
            (metaData.messages && metaData.messages[0] && metaData.messages[0].id) ||
            `out_${Date.now()}`
        );
        const nowMs = Date.now();
        const nowIso = new Date(nowMs).toISOString();
        const staffName = String(body.staffName || auth.staffName || '').trim();

        const msgDoc = {
            wamid,
            direction: 'outbound',
            type: built.msgType,
            text: built.summaryText,
            body: built.summaryText,
            to: recipientId,
            phone10: phone10 || '',
            staffName,
            staffPhone: auth.phone10 || auth.phone || '',
            staffUid: auth.uid,
            status: 'sent',
            sentAtMs: nowMs,
            sentAt: nowIso,
            timestampMs: nowMs,
            timestamp: nowIso,
            createdAt: admin.firestore.FieldValue.serverTimestamp()
        };
        if (built.templateName) msgDoc.templateName = built.templateName;
        if (built.documentUrl) msgDoc.documentUrl = built.documentUrl;
        if (built.mediaUrl) msgDoc.mediaUrl = built.mediaUrl;
        if (built.mediaId) msgDoc.mediaId = built.mediaId;
        if (built.filename) msgDoc.filename = built.filename;
        if (body.forwarded) msgDoc.forwarded = true;

        const resolvedPartyCode = String(body.partyCode || dirMatch.partyCode || existingChat.partyCode || '');
        const resolvedPartyName = String(body.partyName || dirMatch.partyName || existingChat.partyName || '');

        const chatPatch = {
            phone10: phone10 || String(existingChat.phone10 || ''),
            waId: targetWaId || String(existingChat.waId || ''),
            lastMessage: built.summaryText.slice(0, 500),
            lastMessageAt: nowIso,
            lastMessageMs: nowMs,
            lastOutboundAt: nowIso,
            lastManualOutboundMs: nowMs,
            lastDirection: 'outbound',
            lastStaffName: staffName,
            updatedAt: admin.firestore.FieldValue.serverTimestamp()
        };
        if (bsuid) chatPatch.bsuid = bsuid;
        if (resolvedPartyCode) chatPatch.partyCode = resolvedPartyCode;
        if (resolvedPartyName) chatPatch.partyName = resolvedPartyName;

        await Promise.all([
            chatRef.collection('messages').doc(sanitizeDocId(wamid)).set(msgDoc, { merge: true }),
            chatRef.set(chatPatch, { merge: true })
        ]);

        return res.status(200).json({
            success: true,
            wamid,
            phone10: phone10 || chatId,
            waId: recipientId,
            staffName,
            metaResponse: metaData
        });
    } catch (err) {
        const metaErr = err.response && err.response.data ? err.response.data : null;
        const msg = (metaErr && metaErr.error && metaErr.error.message) || err.message;
        console.error('whatsappSend Meta Graph API error:', msg, metaErr ? JSON.stringify(metaErr) : '');
        logWhatsAppSystemError(
            db,
            'WhatsApp Send Error',
            msg + (metaErr ? ' | ' + JSON.stringify(metaErr) : ''),
            phone10 || chatId,
            'whatsapp-send'
        );
        return res.status(err.response ? err.response.status : 500).json({
            success: false,
            error: msg,
            metaError: metaErr
        });
    }
});

exports.whatsappMedia = functions.region(REGION).https.onRequest(async (req, res) => {
    res.set('Access-Control-Allow-Origin', '*');
    res.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');

    if (req.method === 'OPTIONS') {
        return res.status(204).send('');
    }
    if (req.method !== 'GET') {
        return res.status(405).json({ success: false, error: 'Method not allowed' });
    }

    const admin = getAdmin();
    const db = admin.firestore();

    const auth = await authorizeStaffCaller(req, admin, db);
    if (!auth.ok) {
        return res.status(auth.status).json({ success: false, error: auth.error });
    }

    const mediaId = String(req.query.mediaId || '').trim();
    if (!/^[a-zA-Z0-9_-]{4,120}$/.test(mediaId)) {
        return res.status(400).json({ success: false, error: 'Invalid or missing mediaId' });
    }

    const accessToken = String(process.env.WA_ACCESS_TOKEN || '').trim();
    if (!accessToken) {
        return res.status(503).json({ success: false, error: 'WA_ACCESS_TOKEN is not configured' });
    }

    try {
        const http = getHttpClient();
        const metaInfoRes = await http.get(
            `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(mediaId)}`,
            {
                headers: { Authorization: `Bearer ${accessToken}` },
                timeout: 10000
            }
        );
        const mediaUrl = metaInfoRes.data && metaInfoRes.data.url;
        if (!mediaUrl) {
            return res.status(404).json({ success: false, error: 'Media URL not returned by Meta Graph API' });
        }

        const binRes = await http.get(mediaUrl, {
            headers: { Authorization: `Bearer ${accessToken}` },
            responseType: 'arraybuffer',
            maxContentLength: 25 * 1024 * 1024,
            timeout: 25000
        });

        const contentType = String(
            binRes.headers['content-type'] ||
            (metaInfoRes.data && metaInfoRes.data.mime_type) ||
            'application/octet-stream'
        );
        res.set('Content-Type', contentType);
        res.set('Cache-Control', 'private, max-age=1800');
        return res.status(200).send(Buffer.from(binRes.data));
    } catch (err) {
        const status = err.response ? err.response.status : 500;
        const msg = (err.response && err.response.data && err.response.data.error && err.response.data.error.message) || err.message;
        console.error('whatsappMedia fetch error:', status, msg);
        logWhatsAppSystemError(getAdmin().firestore(), 'WhatsApp Media Error', `HTTP ${status}: ${msg}`, '', 'whatsapp-media');
        return res.status(status >= 400 && status < 600 ? status : 502).json({
            success: false,
            error: msg
        });
    }
});

exports.metaCatalogFeed = functions.region(REGION).https.onRequest(async (req, res) => {
    if (req.method === 'OPTIONS') {
        res.set('Access-Control-Allow-Origin', '*');
        res.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
        return res.status(204).send('');
    }
    if (req.method !== 'GET') {
        return res.status(405).send('Method Not Allowed');
    }

    try {
        const admin = getAdmin();
        const db = admin.firestore();
        const isDebug = String(req.query.debug || '') === '1' || String(req.query.debug || '').toLowerCase() === 'true';
        const isRefresh = String(req.query.refresh || '') === '1' || String(req.query.refresh || '').toLowerCase() === 'true';
        const result = await generateMetaCatalogCsv(db, admin, { includeDebug: isDebug, forceRefresh: isRefresh });
        res.set('Access-Control-Allow-Origin', '*');
        if (isDebug) {
            res.set('Cache-Control', 'no-store');
            return res.status(200).json(result.debug);
        }
        const csvStr = typeof result === 'string' ? result : result.csv;
        res.set('Content-Type', 'text/csv; charset=utf-8');
        res.set('Cache-Control', 'public, max-age=300');
        res.set('Vary', 'Accept-Encoding');
        const acceptEnc = String(req.get('accept-encoding') || '').toLowerCase();
        if (acceptEnc.includes('gzip')) {
            const gz = zlib.gzipSync(Buffer.from(csvStr, 'utf8'));
            res.set('Content-Encoding', 'gzip');
            return res.status(200).send(gz);
        }
        return res.status(200).send(csvStr);
    } catch (err) {
        console.error('metaCatalogFeed error:', err.message);
        logWhatsAppSystemError(getAdmin().firestore(), 'WhatsApp Catalog Feed Error', err.message, '', 'meta-feed');
        return res.status(500).send('Feed error');
    }
});
