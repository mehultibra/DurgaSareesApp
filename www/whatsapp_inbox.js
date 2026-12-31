// ===================================================================
// 💬 META WHATSAPP CLOUD API INBOX (SUPER ADMIN ONLY)
// Real-time Firestore onSnapshot sync, optimistic 0ms send, per-stage
// delivery/read timestamps, message forwarding, media viewer, & presets.
// Does NOT touch existing 11za functionality or store any Meta tokens.
// ===================================================================
(function () {
    const FS_BASE = 'https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents';
    const STORAGE_BUCKET = 'durga-sarees.firebasestorage.app';
    const WA_SEND_URL = 'https://asia-south1-durga-sarees.cloudfunctions.net/whatsappSend';
    const WA_MEDIA_URL = 'https://asia-south1-durga-sarees.cloudfunctions.net/whatsappMedia';

    const TEMPLATE_PRESETS = [
        { id: 'hello_world', label: 'hello_world (Meta Test)', lang: 'en_US', params: [] },
        { id: 'ds_os_reminder', label: 'ds_os_reminder (O/S Reminder)', lang: 'en', params: ['Party Name', 'Pending O/S (₹)', 'Bills / Overdue Info'] },
        { id: 'ds_dispatch_lr', label: 'ds_dispatch_lr (Dispatch & LR)', lang: 'en', params: ['Party Name', 'Bill / Challan No', 'Transport & LR No'] },
        { id: 'ds_order_confirm', label: 'ds_order_confirm (Order Confirmation)', lang: 'en', params: ['Party Name', 'Order Ref / Date', 'Qty / Amount'] },
        { id: 'ds_mill_jobwork_followup', label: 'ds_mill_jobwork_followup (Mill / Jobwork)', lang: 'en', params: ['Mill / Jobworker Name', 'Challan / Lot No', 'Pending Qty / Note'] },
        { id: 'ds_catalog_share', label: 'ds_catalog_share (Catalog Share)', lang: 'en', params: ['Party Name', 'Collection / Design', 'Catalog / Rate Note'] },
        { id: '__custom__', label: 'Custom Template...', lang: 'en', params: ['Param {{1}}', 'Param {{2}}', 'Param {{3}}'] }
    ];

    const DEFAULT_CAPTION_TPL = '*{{name}}*\nSKU: {{sku}}\nRate: ₹{{rate}} | Packing: {{packing}}\n{{specs}}\nReady Designs: {{readyCount}}\n\nView all HD designs & order on App:\n{{appLink}}';
    const DEFAULT_WELCOME_MSG = 'Namaste {{party}} 🙏\nWelcome to *Durga Sarees, Surat*.\nBrowse wholesale designs, check live O/S, Ledger, Sales, LR & Bills, or place orders directly below:';
    const DEFAULT_OFFICE_ADDR = '1st Floor, Durga House, FP 48, Behind Sai Khati Market, Near Water Tank, Umarwada, Ring Road, Surat';
    const DEFAULT_OFFICE_HOURS = 'Mon–Sat, 10:00 AM – 7:30 PM IST';
    const DEFAULT_OFFICE_MAP_URL = 'https://www.google.com/maps/search/?api=1&query=Durga+House+FP+48+Umarwada+Ring+Road+Surat';
    const DEFAULT_INSTA_URL = 'https://www.instagram.com/durgasarees__/';

    const state = {
        chats: [],
        activeChatId: null,
        firestoreMessages: [],
        optimisticByChat: new Map(), // chatId -> array of temporary/failed local messages
        chatsUnsub: null,
        msgsUnsub: null,
        pollTimer: null,
        usingLiveSnapshot: false,
        loadingChats: false,
        searchQuery: '',
        showTemplateBar: false,
        showNewChatBar: false,
        selectedPresetId: 'hello_world',
        mediaBlobCache: new Map(), // mediaId -> { url, mimeType }
        mediaLoadingSet: new Set(),
        fwdMessage: null,
        fwdTargets: new Map(),
        fwdSearchQuery: '',
        fwdSending: false,
        globalBotEnabled: true,
        botCatalogConnected: false,
        botCaptionTemplate: DEFAULT_CAPTION_TPL,
        botConfig: {
            enabled: true,
            welcomeMessage: DEFAULT_WELCOME_MSG,
            productCaptionTemplate: DEFAULT_CAPTION_TPL,
            officeAddress: DEFAULT_OFFICE_ADDR,
            officeHours: DEFAULT_OFFICE_HOURS,
            cooldownHours: 6,
            humanPauseMinutes: 30,
            catalogConnected: false,
            reportsFlowId: '',
            categoriesFlowId: '',
            enableProductBrowser: true,
            enableErpReports: true,
            enableGuidedOrders: true
        },
        _pushedInboxHistory: false,
        _pushedThreadHistory: false,
        _ignorePopCount: 0
    };

    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function decodeFsVal(v) {
        if (!v || typeof v !== 'object') return null;
        if ('stringValue' in v) return v.stringValue;
        if ('integerValue' in v) return Number(v.integerValue);
        if ('doubleValue' in v) return Number(v.doubleValue);
        if ('booleanValue' in v) return Boolean(v.booleanValue);
        if ('timestampValue' in v) return v.timestampValue;
        if ('nullValue' in v) return null;
        if ('arrayValue' in v) return (v.arrayValue.values || []).map(decodeFsVal);
        if ('mapValue' in v) {
            const fields = v.mapValue.fields || {};
            const keys = Object.keys(fields);
            if (keys.length === 1 && keys[0] === '_a' && fields._a && 'arrayValue' in fields._a) {
                return decodeFsVal(fields._a);
            }
            const out = {};
            keys.forEach(k => { out[k] = decodeFsVal(fields[k]); });
            return out;
        }
        return null;
    }

    function decodeFsDoc(doc) {
        const out = { _id: doc && doc.name ? doc.name.split('/').pop() : '' };
        Object.entries((doc && doc.fields) || {}).forEach(([k, v]) => { out[k] = decodeFsVal(v); });
        return out;
    }

    function normalizeSdkDoc(docSnap) {
        const d = docSnap.data ? (docSnap.data() || {}) : {};
        const out = Object.assign({ _id: docSnap.id }, d);
        ['createdAt', 'updatedAt'].forEach(k => {
            if (out[k] && typeof out[k].toMillis === 'function') out[k] = out[k].toMillis();
        });
        return out;
    }

    function canUseWebFirestore() {
        return Boolean(
            window.firebase &&
            typeof firebase.firestore === 'function' &&
            typeof firebase.auth === 'function' &&
            firebase.auth().currentUser
        );
    }

    async function getAuthToken() {
        if (typeof window.getCachedAuthToken === 'function') {
            const tok = await window.getCachedAuthToken(false).catch(() => '');
            if (tok) return tok;
        }
        if (window.firebase && firebase.auth && firebase.auth().currentUser) {
            return firebase.auth().currentUser.getIdToken().catch(() => '');
        }
        return '';
    }

    function toMs(val) {
        if (!val) return 0;
        if (typeof val === 'number') return val;
        if (typeof val.toMillis === 'function') return val.toMillis();
        const t = new Date(val).getTime();
        return isNaN(t) ? 0 : t;
    }

    function formatIstShort(msOrIso) {
        const ms = toMs(msOrIso);
        if (!ms) return '';
        const d = new Date(ms);
        const now = new Date();
        const sameDay = d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' }) === now.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' });
        if (sameDay) {
            return d.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true });
        }
        return d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short' });
    }

    function formatIstExact(msOrIso) {
        const ms = toMs(msOrIso);
        if (!ms) return '—';
        return new Date(ms).toLocaleString('en-IN', {
            timeZone: 'Asia/Kolkata',
            day: '2-digit',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: true
        });
    }

    function calcLiveOverdueDays(o) {
        const dtVal = (o && (o.dt || (Array.isArray(o) ? o[0] : ''))) || '';
        const duVal = o && o.du !== undefined ? o.du : (o && o.days !== undefined ? o.days : (Array.isArray(o) ? o[7] : 0));
        if (typeof window.computeLiveOverdueDays === 'function') {
            return window.computeLiveOverdueDays(dtVal, duVal);
        }
        if (dtVal) {
            const t = new Date(dtVal).getTime();
            if (!isNaN(t)) return Math.max(0, Math.floor((Date.now() - t) / 86400000));
        }
        return parseInt(duVal || 0) || 0;
    }

    function is24hWindowOpen(chat) {
        return Boolean(chat && chat.lastInboundMs && (Date.now() - Number(chat.lastInboundMs)) < 86400000);
    }

    function statusFooterHtml(m) {
        const st = String(m.status || '').toLowerCase();
        if (st === 'sending') return '<span style="color:#64748b;margin-left:4px;" title="Sending">🕒</span>';
        if (st === 'read') {
            const rStr = m.readAtMs ? ` Read ${formatIstShort(m.readAtMs)}` : '';
            return `<span style="color:#0284c7;font-weight:700;margin-left:4px;" title="Read">✓✓${esc(rStr)}</span>`;
        }
        if (st === 'delivered') return '<span style="color:#64748b;font-weight:bold;margin-left:4px;" title="Delivered">✓✓</span>';
        if (st === 'failed') return '<span style="color:#ef4444;font-weight:bold;margin-left:4px;" title="Failed">⚠</span>';
        if (st === 'sent') return '<span style="color:#64748b;margin-left:4px;" title="Sent">✓</span>';
        return '';
    }

    function syncSuperAdminWhatsAppVisibility() {
        const allowed = Boolean(window.isSuperAdmin);
        const topBtn = document.getElementById('btnTopWhatsAppInbox');
        const menuBtn = document.getElementById('menuWhatsAppInbox');
        if (topBtn) topBtn.style.display = allowed ? 'inline-block' : 'none';
        if (menuBtn) menuBtn.style.display = allowed ? 'flex' : 'none';
    }

    function notifyAndroidBackBridge() {
        if (typeof window.updateAndroidBackState === 'function') {
            window.updateAndroidBackState();
        }
    }

    function previewImageLightbox(srcUrl, caption) {
        let lb = document.getElementById('waMediaLightbox');
        if (!lb) {
            lb = document.createElement('div');
            lb.id = 'waMediaLightbox';
            lb.style.cssText = 'display:none; position:fixed; inset:0; background:rgba(0,0,0,0.92); z-index:10070; flex-direction:column; align-items:center; justify-content:center; padding:16px;';
            lb.innerHTML = `
                <button type="button" id="waLightboxClose" style="position:absolute; top:calc(14px + env(safe-area-inset-top)); right:16px; background:rgba(255,255,255,0.18); color:#fff; border:none; border-radius:50%; width:36px; height:36px; font-size:22px; cursor:pointer;">&times;</button>
                <img id="waLightboxImg" src="" style="max-width:96vw; max-height:80vh; object-fit:contain; border-radius:8px;">
                <div id="waLightboxCap" style="color:#e2e8f0; font-size:13px; margin-top:10px; text-align:center; max-width:90vw;"></div>
            `;
            document.body.appendChild(lb);
            lb.onclick = (e) => { if (e.target === lb || e.target.id === 'waLightboxClose') lb.style.display = 'none'; };
        }
        document.getElementById('waLightboxImg').src = srcUrl;
        document.getElementById('waLightboxCap').textContent = caption || '';
        lb.style.display = 'flex';
    }

    function showMessageInfoModal(m) {
        let modal = document.getElementById('waMsgInfoModal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'waMsgInfoModal';
            modal.style.cssText = 'display:none; position:fixed; inset:0; background:rgba(15,23,42,0.55); z-index:10065; align-items:center; justify-content:center; padding:16px;';
            modal.innerHTML = `
                <div style="background:#fff; width:100%; max-width:380px; border-radius:12px; overflow:hidden; box-shadow:0 12px 30px rgba(0,0,0,0.28);">
                    <div style="background:#075e54; color:#fff; padding:12px 14px; display:flex; align-items:center; justify-content:space-between;">
                        <div style="font-weight:700; font-size:14.5px;">Message Delivery Info</div>
                        <button type="button" id="waMsgInfoClose" style="background:transparent; color:#fff; border:none; font-size:20px; cursor:pointer;">&times;</button>
                    </div>
                    <div id="waMsgInfoBody" style="padding:14px; font-size:13px; color:#1e293b;"></div>
                </div>
            `;
            document.body.appendChild(modal);
            modal.onclick = (e) => { if (e.target === modal || e.target.id === 'waMsgInfoClose') modal.style.display = 'none'; };
        }

        const st = String(m.status || 'sent').toLowerCase();
        const errBlock = (m.errorMessage || st === 'failed')
            ? `<div style="margin-top:8px; padding:8px 10px; background:#fef2f2; border:1px solid #fecaca; border-radius:6px; color:#b91c1c; font-size:12px;"><b>Failed (${esc(formatIstExact(m.failedAtMs || m.statusTimestampMs))}):</b> ${esc(m.errorMessage || 'Delivery failed')}</div>`
            : '';

        document.getElementById('waMsgInfoBody').innerHTML = `
            <div style="background:#dcf8c6; padding:8px 10px; border-radius:8px; margin-bottom:12px; font-size:12.5px; color:#0f172a; max-height:110px; overflow-y:auto; white-space:pre-wrap;">${esc(m.text || m.body || '')}</div>
            <div style="display:grid; grid-template-columns:96px 1fr; row-gap:7px; font-size:12.5px;">
                <div style="color:#64748b; font-weight:600;">Status</div>
                <div style="font-weight:700; text-transform:capitalize;">${esc(st)}${m.forwarded ? ' • Forwarded' : ''}</div>
                <div style="color:#64748b; font-weight:600;">Sent by</div>
                <div>${esc(m.staffName || 'Staff')}</div>
                <div style="color:#64748b; font-weight:600;">✓ Sent</div>
                <div>${esc(formatIstExact(m.sentAtMs || m.timestampMs))}</div>
                <div style="color:#64748b; font-weight:600;">✓✓ Delivered</div>
                <div>${m.deliveredAtMs ? esc(formatIstExact(m.deliveredAtMs)) : '—'}</div>
                <div style="color:#0284c7; font-weight:700;">✓✓ Read</div>
                <div style="font-weight:${m.readAtMs ? '700' : '400'}; color:${m.readAtMs ? '#0369a1' : '#64748b'};">${m.readAtMs ? esc(formatIstExact(m.readAtMs)) : 'Not read yet'}</div>
            </div>
            ${errBlock}
            <div style="margin-top:10px; padding-top:8px; border-top:1px solid #e2e8f0; font-size:10.5px; color:#94a3b8; word-break:break-all;">ID: ${esc(m.wamid || m._id || 'pending')}</div>
        `;
        modal.style.display = 'flex';
    }

    function ensureForwardModal() {
        let modal = document.getElementById('waForwardModal');
        if (modal) return modal;
        modal = document.createElement('div');
        modal.id = 'waForwardModal';
        modal.style.cssText = 'display:none; position:fixed; inset:0; background:rgba(15,23,42,0.6); z-index:10065; align-items:center; justify-content:center; padding:12px;';
        modal.innerHTML = `
            <div style="background:#fff; width:100%; max-width:440px; max-height:88vh; border-radius:12px; display:flex; flex-direction:column; overflow:hidden; box-shadow:0 12px 32px rgba(0,0,0,0.3);">
                <div style="background:#075e54; color:#fff; padding:11px 14px; display:flex; align-items:center; justify-content:space-between; flex-shrink:0;">
                    <div style="font-weight:700; font-size:14.5px;">↪ Forward WhatsApp Message</div>
                    <button type="button" id="waFwdClose" style="background:transparent; color:#fff; border:none; font-size:21px; cursor:pointer;">&times;</button>
                </div>
                <div id="waFwdPreview" style="padding:8px 12px; background:#f8fafc; border-bottom:1px solid #e2e8f0; font-size:12px; color:#334155; max-height:66px; overflow:hidden; flex-shrink:0;"></div>
                <div style="padding:8px 10px; border-bottom:1px solid #e2e8f0; display:flex; gap:6px; flex-shrink:0;">
                    <input type="search" id="waFwdSearchInput" placeholder="Search WhatsApp chats, ERP party, or enter 10-digit no..." style="flex:1; padding:7px 10px; border:1px solid #cbd5e1; border-radius:8px; font-size:13px; outline:none;">
                    <button type="button" id="waFwdAddManualBtn" style="background:#e2e8f0; color:#0f172a; border:none; border-radius:8px; padding:7px 10px; font-size:12px; font-weight:700; cursor:pointer; display:none;">+ Add</button>
                </div>
                <div id="waFwdSelectedChips" style="display:none; padding:6px 10px; gap:5px; flex-wrap:wrap; background:#f0fdf4; border-bottom:1px solid #bbf7d0; flex-shrink:0;"></div>
                <div id="waFwdList" style="flex:1; overflow-y:auto;"></div>
                <div style="padding:10px 12px; border-top:1px solid #e2e8f0; background:#f8fafc; display:flex; align-items:center; justify-content:space-between; gap:8px; flex-shrink:0;">
                    <div id="waFwdWarnNote" style="font-size:11px; color:#64748b;">Select one or more recipients</div>
                    <button type="button" id="waFwdSendBtn" style="background:#075e54; color:#fff; border:none; border-radius:8px; padding:8px 16px; font-size:13px; font-weight:700; cursor:pointer;" disabled>Forward</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
        modal.onclick = (e) => { if (e.target === modal || e.target.id === 'waFwdClose') modal.style.display = 'none'; };
        document.getElementById('waFwdSearchInput').oninput = (e) => {
            state.fwdSearchQuery = String(e.target.value || '').trim();
            renderForwardModalList();
        };
        document.getElementById('waFwdAddManualBtn').onclick = () => {
            const digits = state.fwdSearchQuery.replace(/\D/g, '');
            const p10 = digits.length >= 10 ? digits.slice(-10) : '';
            if (!p10) return;
            const existingChat = state.chats.find(c => (c.phone10 || c._id) === p10);
            state.fwdTargets.set(p10, {
                id: p10,
                to: digits.length > 10 ? digits : ('91' + p10),
                phone10: p10,
                name: (existingChat && (existingChat.partyName || existingChat.profileName)) || p10,
                partyCode: (existingChat && existingChat.partyCode) || '',
                partyName: (existingChat && existingChat.partyName) || '',
                winOpen: is24hWindowOpen(existingChat)
            });
            state.fwdSearchQuery = '';
            document.getElementById('waFwdSearchInput').value = '';
            renderForwardModalList();
        };
        document.getElementById('waFwdSendBtn').onclick = executeForwardSend;
        return modal;
    }

    async function openForwardModalForMessage(msg) {
        state.fwdMessage = msg;
        state.fwdTargets = new Map();
        state.fwdSearchQuery = '';
        const modal = ensureForwardModal();
        document.getElementById('waFwdSearchInput').value = '';
        const label = msg.type === 'image' ? `🖼️ Image${msg.text && msg.text !== '[Image]' ? ': ' + msg.text : ''}`
            : (msg.type === 'document' ? `📄 ${msg.filename || 'Document.pdf'}${msg.text ? ' — ' + msg.text : ''}` : (msg.text || msg.body || ''));
        document.getElementById('waFwdPreview').textContent = label.slice(0, 180);
        modal.style.display = 'flex';
        renderForwardModalList();

        if ((!window._compiledCustomersList || window._compiledCustomersList.length === 0) && typeof window.loadAccountingDirectoryData === 'function') {
            window.loadAccountingDirectoryData(false).then(() => {
                if (modal.style.display === 'flex') renderForwardModalList();
            }).catch(() => {});
        }
    }

    function buildForwardCandidates() {
        const q = state.fwdSearchQuery.trim().toLowerCase();
        const byPhone = new Map();

        state.chats.forEach(c => {
            const p10 = String(c.phone10 || c._id || '').replace(/\D/g, '').slice(-10);
            if (!p10 || p10.length < 10) return;
            byPhone.set(p10, {
                id: p10,
                to: c.waId || ('91' + p10),
                phone10: p10,
                name: c.partyName || c.profileName || p10,
                sub: c.partyName && c.profileName ? c.profileName : (c.lastMessage || ''),
                partyCode: c.partyCode || '',
                partyName: c.partyName || '',
                winOpen: is24hWindowOpen(c),
                sourceRank: 1
            });
        });

        const erpList = Array.isArray(window._compiledCustomersList) ? window._compiledCustomersList : [];
        let erpAdded = 0;
        for (let i = 0; i < erpList.length && erpAdded < 60; i++) {
            const c = erpList[i];
            if (!c) continue;
            const rawPhones = Array.isArray(c.ps) ? c.ps : (c.p ? [c.p] : []);
            const name = String(c.n || c.name || c.c || '').trim();
            const station = String(c.ct || c.station || '').trim();
            for (const rp of rawPhones) {
                const p10 = String(rp || '').replace(/\D/g, '').slice(-10);
                if (p10.length !== 10 || byPhone.has(p10)) continue;
                const hay = `${name} ${station} ${p10} ${c.c || ''}`.toLowerCase();
                if (q && !hay.includes(q)) continue;
                byPhone.set(p10, {
                    id: p10,
                    to: '91' + p10,
                    phone10: p10,
                    name: name || p10,
                    sub: station ? `${station} • ERP` : 'ERP Directory',
                    partyCode: c.c || c.code || '',
                    partyName: name,
                    winOpen: false,
                    sourceRank: 2
                });
                erpAdded++;
            }
        }

        const arr = Array.from(byPhone.values()).filter(item => {
            if (!q) return true;
            return `${item.name} ${item.sub || ''} ${item.phone10} ${item.partyCode || ''}`.toLowerCase().includes(q);
        });
        arr.sort((a, b) => (a.sourceRank - b.sourceRank) || a.name.localeCompare(b.name));
        return arr.slice(0, 60);
    }

    function renderForwardModalList() {
        const listBox = document.getElementById('waFwdList');
        const chipsBox = document.getElementById('waFwdSelectedChips');
        const manualBtn = document.getElementById('waFwdAddManualBtn');
        const sendBtn = document.getElementById('waFwdSendBtn');
        const warnEl = document.getElementById('waFwdWarnNote');
        if (!listBox) return;

        const manualDigits = state.fwdSearchQuery.replace(/\D/g, '');
        if (manualBtn) manualBtn.style.display = manualDigits.length >= 10 ? 'inline-block' : 'none';

        const selectedArr = Array.from(state.fwdTargets.values());
        if (chipsBox) {
            if (selectedArr.length > 0) {
                chipsBox.style.display = 'flex';
                chipsBox.innerHTML = selectedArr.map(t => `
                    <span style="display:inline-flex; align-items:center; gap:4px; background:#dcfce7; color:#166534; padding:3px 8px; border-radius:999px; font-size:11.5px; font-weight:600;">
                        ${esc(t.name)} <button type="button" data-fwd-rm="${esc(t.id)}" style="background:none;border:none;color:#166534;font-weight:bold;cursor:pointer;padding:0 2px;">&times;</button>
                    </span>
                `).join('');
                chipsBox.querySelectorAll('[data-fwd-rm]').forEach(b => {
                    b.onclick = () => { state.fwdTargets.delete(b.getAttribute('data-fwd-rm')); renderForwardModalList(); };
                });
            } else {
                chipsBox.style.display = 'none';
            }
        }

        const outsideCount = selectedArr.filter(t => !t.winOpen).length;
        if (sendBtn) {
            sendBtn.disabled = selectedArr.length === 0 || state.fwdSending;
            sendBtn.textContent = selectedArr.length > 0 ? `Forward (${selectedArr.length})` : 'Forward';
        }
        if (warnEl) {
            if (outsideCount > 0) {
                warnEl.innerHTML = `<span style="color:#b45309; font-weight:600;">⚠ ${outsideCount} target(s) have no open 24h window — Meta blocks free-form forwards outside 24h.</span>`;
            } else {
                warnEl.textContent = selectedArr.length > 0 ? `Ready to forward to ${selectedArr.length} recipient(s)` : 'Select one or more recipients';
            }
        }

        const candidates = buildForwardCandidates();
        if (candidates.length === 0) {
            listBox.innerHTML = '<div style="padding:20px; text-align:center; font-size:12.5px; color:#64748b;">No matching contacts. Type a full 10-digit number and tap "+ Add".</div>';
            return;
        }

        listBox.innerHTML = candidates.map(c => {
            const checked = state.fwdTargets.has(c.id);
            const winBadge = c.winOpen
                ? '<span style="background:#dcfce7; color:#166534; padding:1px 6px; border-radius:999px; font-size:10px; font-weight:700;">24h Open</span>'
                : '<span style="background:#fef3c7; color:#b45309; padding:1px 6px; border-radius:999px; font-size:10px; font-weight:700;">⚠ >24h</span>';
            return `
                <label style="display:flex; align-items:center; gap:10px; padding:9px 12px; border-bottom:1px solid #f1f5f9; cursor:pointer; background:${checked ? '#f0fdf4' : '#fff'};">
                    <input type="checkbox" data-fwd-id="${esc(c.id)}" ${checked ? 'checked' : ''} style="width:16px; height:16px; accent-color:#075e54;">
                    <div style="flex:1; min-width:0;">
                        <div style="display:flex; align-items:center; justify-content:space-between; gap:6px;">
                            <div style="font-weight:700; font-size:13px; color:#0f172a; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${esc(c.name)}</div>
                            ${winBadge}
                        </div>
                        <div style="font-size:11.5px; color:#64748b; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">+${esc(c.phone10)} ${c.sub ? '• ' + esc(c.sub) : ''}</div>
                    </div>
                </label>
            `;
        }).join('');

        listBox.querySelectorAll('[data-fwd-id]').forEach(chk => {
            chk.onchange = () => {
                const id = chk.getAttribute('data-fwd-id');
                const cand = candidates.find(x => x.id === id);
                if (chk.checked && cand) state.fwdTargets.set(id, cand);
                else state.fwdTargets.delete(id);
                renderForwardModalList();
            };
        });
    }

    async function executeForwardSend() {
        if (state.fwdSending || !state.fwdMessage || state.fwdTargets.size === 0) return;
        const tok = await getAuthToken();
        if (!tok) { alert('Authentication required.'); return; }

        const msg = state.fwdMessage;
        const targets = Array.from(state.fwdTargets.values());
        state.fwdSending = true;
        renderForwardModalList();

        let okCount = 0;
        const errors = [];
        for (const tgt of targets) {
            const payload = {
                to: tgt.to || ('91' + tgt.phone10),
                partyCode: tgt.partyCode || '',
                partyName: tgt.partyName || '',
                forwarded: true
            };
            const mType = String(msg.type || 'text').toLowerCase();
            if (mType === 'image' && (msg.mediaUrl || msg.mediaId)) {
                payload.type = 'image';
                if (msg.mediaUrl) payload.imageUrl = msg.mediaUrl;
                else payload.mediaId = msg.mediaId;
                if (msg.text && msg.text !== '[Image]') payload.caption = msg.text;
            } else if (mType === 'document' && (msg.documentUrl || msg.mediaId)) {
                payload.type = 'document';
                if (msg.documentUrl) payload.documentUrl = msg.documentUrl;
                else payload.mediaId = msg.mediaId;
                payload.filename = msg.filename || 'Document.pdf';
                if (msg.text && !msg.text.startsWith('[PDF:') && msg.text !== '[Document]') payload.caption = msg.text;
            } else {
                payload.type = 'text';
                payload.text = String(msg.text || msg.body || '').trim();
            }

            try {
                const res = await fetch(WA_SEND_URL, {
                    method: 'POST',
                    headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                });
                const j = await res.json().catch(() => ({}));
                if (res.ok && j.success) okCount++;
                else errors.push(`${tgt.name}: ${j.error || 'HTTP ' + res.status}`);
            } catch (err) {
                errors.push(`${tgt.name}: ${err.message}`);
            }
        }

        state.fwdSending = false;
        const modal = document.getElementById('waForwardModal');
        if (errors.length === 0) {
            if (modal) modal.style.display = 'none';
            if (targets.length === 1 && state.activeChatId !== targets[0].id) {
                await selectChat(targets[0].id);
            } else if (!state.usingLiveSnapshot) {
                fetchChatsRest();
            }
        } else {
            alert(`Forwarded: ${okCount} sent, ${errors.length} failed.\n\n${errors.join('\n')}`);
            renderForwardModalList();
        }
    }

    function ensureWhatsAppInboxModal() {
        if (document.getElementById('whatsappInboxModal')) return;
        const modal = document.createElement('div');
        modal.id = 'whatsappInboxModal';
        modal.className = 'action-modal';
        modal.style.cssText = 'display:none; position:fixed; inset:0; background:#f0f2f5; z-index:9995; flex-direction:column; font-family:inherit;';

        const presetOptions = TEMPLATE_PRESETS.map(p => `<option value="${esc(p.id)}">${esc(p.label)}</option>`).join('');

        modal.innerHTML = `
            <div style="display:flex; align-items:center; justify-content:space-between; background:#075e54; color:#fff; padding:10px 14px; padding-top:calc(10px + env(safe-area-inset-top)); box-shadow:0 2px 6px rgba(0,0,0,0.18); flex-shrink:0;">
                <div style="display:flex; align-items:center; gap:8px; min-width:0;">
                    <i class="fab fa-whatsapp" style="font-size:22px; color:#25d366;"></i>
                    <div style="min-width:0;">
                        <div style="font-size:15px; font-weight:700; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">WhatsApp Cloud Inbox</div>
                        <div id="waConnSubtitle" style="font-size:10.5px; opacity:0.88;">Super Admin • Meta API v25.0</div>
                    </div>
                </div>
                <div style="display:flex; align-items:center; gap:5px;">
                    <button type="button" id="waBtnToggleGlobalBot" style="background:rgba(37,211,102,0.22); color:#fff; border:1px solid rgba(255,255,255,0.28); border-radius:6px; padding:4px 7px; font-size:11px; font-weight:700; cursor:pointer;" title="Toggle Auto-Reply Bot Globally">🤖 Bot: ON</button>
                    <button type="button" id="waBtnBotSettings" style="background:rgba(255,255,255,0.16); color:#fff; border:none; border-radius:6px; padding:4px 7px; font-size:11px; font-weight:600; cursor:pointer;" title="Bot Template & Catalog Settings">⚙ Bot Msg</button>
                    <button type="button" id="waBtnNewChat" style="background:rgba(255,255,255,0.16); color:#fff; border:none; border-radius:6px; padding:5px 8px; font-size:12px; font-weight:600; cursor:pointer;">+ New</button>
                    <button type="button" id="waBtnRefresh" style="background:rgba(255,255,255,0.16); color:#fff; border:none; border-radius:6px; padding:5px 8px; font-size:12px; cursor:pointer;" title="Refresh"><i class="fas fa-sync-alt"></i></button>
                    <button type="button" id="waBtnClose" style="background:transparent; color:#fff; border:none; font-size:22px; line-height:1; padding:2px 6px; cursor:pointer;">&times;</button>
                </div>
            </div>

            <div id="waNewChatBar" style="display:none; background:#fff; border-bottom:1px solid #cbd5e1; padding:10px 12px; flex-shrink:0;">
                <div style="display:flex; flex-wrap:wrap; gap:6px; align-items:center;">
                    <input type="tel" id="waNewPhoneInput" placeholder="10-digit WhatsApp number (e.g. 9998232380)" style="flex:1; min-width:190px; padding:7px 10px; border:1px solid #cbd5e1; border-radius:6px; font-size:13px;">
                    <button type="button" id="waBtnOpenNewPhone" style="background:#075e54; color:#fff; border:none; border-radius:6px; padding:7px 12px; font-size:12.5px; font-weight:600; cursor:pointer;">Open Chat</button>
                    <button type="button" id="waBtnSendHelloWorld" style="background:#25d366; color:#064e3b; border:none; border-radius:6px; padding:7px 12px; font-size:12.5px; font-weight:700; cursor:pointer;">Send hello_world</button>
                </div>
            </div>

            <div id="waBodyContainer" style="flex:1; display:flex; min-height:0; overflow:hidden; position:relative;">
                <div id="waChatListPane" style="width:100%; max-width:360px; background:#fff; border-right:1px solid #d1d5db; display:flex; flex-direction:column; min-height:0;">
                    <div style="padding:8px 10px; border-bottom:1px solid #e5e7eb; background:#f8fafc;">
                        <input type="search" id="waChatSearchInput" placeholder="Search party name, profile or phone..." style="width:100%; box-sizing:border-box; padding:7px 10px; border:1px solid #cbd5e1; border-radius:8px; font-size:13px; background:#fff; outline:none;">
                    </div>
                    <div id="waChatListScroll" style="flex:1; overflow-y:auto;"></div>
                </div>

                <div id="waThreadPane" style="flex:1; display:none; flex-direction:column; min-height:0; min-width:0; background:#efeae2;">
                    <div id="waThreadHeader" style="background:#f0f2f5; border-bottom:1px solid #d1d5db; padding:8px 12px; display:flex; align-items:center; justify-content:space-between; gap:8px; flex-shrink:0;"></div>
                    <div id="waMessagesScroll" style="flex:1; overflow-y:auto; padding:12px 14px; display:flex; flex-direction:column; gap:8px;"></div>
                    <div id="waTemplateBar" style="display:none; background:#fffbeb; border-top:1px solid #fde68a; padding:8px 10px; flex-shrink:0;">
                        <div style="display:flex; flex-wrap:wrap; gap:6px; align-items:center; margin-bottom:6px;">
                            <select id="waTemplatePresetSelect" style="flex:1.4; min-width:170px; padding:6px 8px; border:1px solid #cbd5e1; border-radius:6px; font-size:12.5px; background:#fff; font-weight:600;">${presetOptions}</select>
                            <input type="text" id="waTemplateNameInput" value="hello_world" placeholder="Template name" style="flex:1; min-width:120px; padding:6px 8px; border:1px solid #cbd5e1; border-radius:6px; font-size:12.5px; display:none;">
                            <input type="text" id="waTemplateLangInput" value="en_US" placeholder="Lang" style="width:70px; padding:6px 8px; border:1px solid #cbd5e1; border-radius:6px; font-size:12.5px;">
                            <button type="button" id="waBtnSendTemplate" style="background:#075e54; color:#fff; border:none; border-radius:6px; padding:6px 12px; font-size:12.5px; font-weight:600; cursor:pointer;">Send Template</button>
                        </div>
                        <div id="waTemplateParamsContainer" style="display:flex; flex-wrap:wrap; gap:6px;"></div>
                    </div>
                    <div style="background:#f8fafc; border-top:1px solid #e2e8f0; padding:5px 10px; display:flex; align-items:center; gap:6px; flex-wrap:wrap; flex-shrink:0;">
                        <button type="button" id="waBtnAttachMedia" style="background:#fff; color:#0f172a; border:1px solid #cbd5e1; border-radius:14px; padding:4px 10px; font-size:11.5px; font-weight:600; cursor:pointer;">📎 Attach PDF / Image</button>
                        <button type="button" id="waBtnOsSummary" style="background:#fff; color:#0369a1; border:1px solid #bae6fd; border-radius:14px; padding:4px 10px; font-size:11.5px; font-weight:600; cursor:pointer;">🧾 Send O/S Summary</button>
                        <button type="button" id="waBtnSendReportPdfs" style="background:#075e54; color:#fff; border:none; border-radius:14px; padding:4px 10px; font-size:11.5px; font-weight:600; cursor:pointer;">📄 Send PDF(s)</button>
                        <input type="file" id="waFileInput" accept="image/*,application/pdf,.pdf" style="display:none;">
                    </div>
                    <div style="background:#f0f2f5; border-top:1px solid #d1d5db; padding:8px 10px; padding-bottom:calc(8px + env(safe-area-inset-bottom)); display:flex; align-items:center; gap:6px; flex-shrink:0;">
                        <button type="button" id="waBtnToggleTpl" style="background:#fff; color:#334155; border:1px solid #cbd5e1; border-radius:20px; padding:7px 10px; font-size:12px; font-weight:600; cursor:pointer;" title="Templates">📋</button>
                        <input type="text" id="waReplyInput" placeholder="Type WhatsApp message (within 24h window)..." style="flex:1; padding:9px 12px; border:1px solid #cbd5e1; border-radius:20px; font-size:13.5px; background:#fff; outline:none;">
                        <button type="button" id="waBtnSendReply" style="background:#075e54; color:#fff; border:none; border-radius:20px; padding:9px 16px; font-size:13px; font-weight:700; cursor:pointer;">Send</button>
                    </div>
                </div>
            </div>
        `;
        document.body.appendChild(modal);

        document.getElementById('waBtnClose').onclick = window.closeWhatsAppInbox;
        document.getElementById('waBtnToggleGlobalBot').onclick = toggleGlobalBotEnabled;
        document.getElementById('waBtnBotSettings').onclick = openBotSettingsModal;
        document.getElementById('waBtnRefresh').onclick = () => { loadGlobalBotConfig(); startLiveSync(); };
        document.getElementById('waBtnNewChat').onclick = () => {
            state.showNewChatBar = !state.showNewChatBar;
            document.getElementById('waNewChatBar').style.display = state.showNewChatBar ? 'block' : 'none';
        };
        document.getElementById('waChatSearchInput').oninput = (e) => {
            state.searchQuery = String(e.target.value || '').trim().toLowerCase();
            renderChatList();
        };
        document.getElementById('waBtnOpenNewPhone').onclick = () => openChatByPhoneInput(false);
        document.getElementById('waBtnSendHelloWorld').onclick = () => openChatByPhoneInput(true);
        document.getElementById('waBtnToggleTpl').onclick = () => {
            state.showTemplateBar = !state.showTemplateBar;
            document.getElementById('waTemplateBar').style.display = state.showTemplateBar ? 'block' : 'none';
            if (state.showTemplateBar) renderTemplatePresetParams();
        };
        document.getElementById('waTemplatePresetSelect').onchange = (e) => {
            state.selectedPresetId = e.target.value;
            renderTemplatePresetParams();
        };
        document.getElementById('waBtnAttachMedia').onclick = () => {
            const fi = document.getElementById('waFileInput');
            if (fi) { fi.value = ''; fi.click(); }
        };
        document.getElementById('waFileInput').onchange = handleMediaFilePicked;
        document.getElementById('waBtnOsSummary').onclick = prefillOsSummaryMessage;
        document.getElementById('waBtnSendReportPdfs').onclick = () => {
            const chat = state.chats.find(c => c._id === state.activeChatId);
            if (!chat) { alert('Please select a chat first.'); return; }
            if (!chat.partyCode) {
                if (confirm('This chat is not linked to an ERP party yet. Link party now?')) {
                    openLinkPartyModal(chat);
                }
                return;
            }
            window.openWaSendPdfsForParty(chat.partyCode, null, {
                to: chat.waId || chat.phone10 || chat._id,
                bsuid: chat.bsuid || '',
                partyName: chat.partyName || chat.partyCode
            });
        };
        document.getElementById('waBtnSendReply').onclick = () => sendReply('text');
        document.getElementById('waBtnSendTemplate').onclick = () => sendReply('template');
        document.getElementById('waReplyInput').addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                sendReply('text');
            }
        });
        window.addEventListener('resize', updateResponsiveLayout);
    }

    async function loadPartyOsMetrics(partyCode) {
        if (!partyCode) return null;
        const codeKey = String(partyCode).trim().toUpperCase();
        const docId = typeof window.sanitizeDocId === 'function'
            ? window.sanitizeDocId(codeKey)
            : codeKey.replace(/[/.#$[\]\s]+/g, '_');

        let party = Array.isArray(window._compiledCustomersList)
            ? window._compiledCustomersList.find(c => String(c.c || c.code || '').trim().toUpperCase() === codeKey)
            : null;
        let repDoc = window._accountingReportsCache && window._accountingReportsCache[docId];
        const tok = await getAuthToken();
        const hdrs = tok ? { Authorization: `Bearer ${tok}` } : {};

        if (!repDoc && tok) {
            const r = await fetch(`${FS_BASE}/AccountingReports/${encodeURIComponent(docId)}`, { headers: hdrs }).catch(() => null);
            if (r && r.ok) {
                const j = await r.json();
                repDoc = {};
                Object.entries(j.fields || {}).forEach(([k, v]) => { repDoc[k] = decodeFsVal(v); });
            }
        }
        if (!party && tok) {
            const cr = await fetch(`${FS_BASE}/AccountingCustomers/${encodeURIComponent(docId)}`, { headers: hdrs }).catch(() => null);
            if (cr && cr.ok) {
                const cj = await cr.json();
                party = {};
                Object.entries(cj.fields || {}).forEach(([k, v]) => { party[k] = decodeFsVal(v); });
            }
        }

        const osList = Array.isArray(repDoc && repDoc.outstanding) ? repDoc.outstanding : [];
        const osTotal = osList.reduce((sum, o) => sum + (Number(o.pamt || (Array.isArray(o) ? o[6] : 0) || 0) || 0), 0);
        const rawBal = party ? ((party.netBalance !== undefined && party.netBalance !== null) ? party.netBalance : party.b) : 0;
        const ledBal = Number(rawBal || 0) || 0;
        const amt = osList.length > 0 ? osTotal : ledBal;
        let maxDays = 0;
        osList.forEach(o => {
            const d = calcLiveOverdueDays(o);
            if (d > maxDays) maxDays = d;
        });
        return {
            partyTitle: (party && (party.n || party.name)) || codeKey,
            drCr: (party && (party.drCr || party.d)) || 'Dr',
            osList,
            amt,
            maxDays
        };
    }

    async function renderTemplatePresetParams() {
        const preset = TEMPLATE_PRESETS.find(p => p.id === state.selectedPresetId) || TEMPLATE_PRESETS[0];
        const nameInp = document.getElementById('waTemplateNameInput');
        const langInp = document.getElementById('waTemplateLangInput');
        const container = document.getElementById('waTemplateParamsContainer');
        if (!nameInp || !langInp || !container) return;

        if (preset.id === '__custom__') {
            nameInp.style.display = 'inline-block';
            nameInp.value = '';
        } else {
            nameInp.style.display = 'none';
            nameInp.value = preset.id;
        }
        langInp.value = preset.lang || 'en';

        const chat = state.chats.find(c => c._id === state.activeChatId) || {};
        const partyFallback = chat.partyName || chat.profileName || '';
        const prefillVals = preset.params.map((lbl, idx) => idx === 0 ? partyFallback : '');

        container.innerHTML = preset.params.map((lbl, idx) => `
            <input type="text" data-wa-tpl-param="${idx}" value="${esc(prefillVals[idx] || '')}" placeholder="{{${idx + 1}}} ${esc(lbl)}"
                style="flex:1; min-width:130px; padding:5px 8px; border:1px solid #cbd5e1; border-radius:6px; font-size:12px; background:#fff;">
        `).join('');

        if (chat.partyCode && (preset.id === 'ds_os_reminder' || preset.id === 'ds_dispatch_lr' || preset.id === 'ds_order_confirm' || preset.id === 'ds_catalog_share')) {
            const m = await loadPartyOsMetrics(chat.partyCode).catch(() => null);
            if (!m || !container.isConnected) return;
            const inputs = container.querySelectorAll('[data-wa-tpl-param]');
            if (inputs[0] && !inputs[0].value) inputs[0].value = m.partyTitle;
            if (preset.id === 'ds_os_reminder') {
                if (inputs[1]) inputs[1].value = `₹${Math.round(m.amt).toLocaleString('en-IN')}`;
                if (inputs[2]) inputs[2].value = m.osList.length > 0 ? `${m.osList.length} bill(s), max ${m.maxDays}d` : 'As per ledger';
            }
        }
    }

    function updateResponsiveLayout() {
        const listPane = document.getElementById('waChatListPane');
        const threadPane = document.getElementById('waThreadPane');
        if (!listPane || !threadPane) return;
        const isWide = window.innerWidth >= 720;
        if (isWide) {
            listPane.style.display = 'flex';
            listPane.style.maxWidth = '340px';
            threadPane.style.display = 'flex';
        } else {
            listPane.style.maxWidth = '100%';
            if (state.activeChatId) {
                listPane.style.display = 'none';
                threadPane.style.display = 'flex';
            } else {
                listPane.style.display = 'flex';
                threadPane.style.display = 'none';
            }
        }
    }

    function unsubscribeChats() {
        if (typeof state.chatsUnsub === 'function') {
            try { state.chatsUnsub(); } catch (e) { }
            state.chatsUnsub = null;
        }
    }

    function unsubscribeMessages() {
        if (typeof state.msgsUnsub === 'function') {
            try { state.msgsUnsub(); } catch (e) { }
            state.msgsUnsub = null;
        }
    }

    function stopPollTimer() {
        if (state.pollTimer) {
            clearInterval(state.pollTimer);
            state.pollTimer = null;
        }
    }

    function updateConnSubtitle() {
        const sub = document.getElementById('waConnSubtitle');
        if (!sub) return;
        sub.textContent = state.usingLiveSnapshot
            ? 'Super Admin • Live Instant Sync (v25.0)'
            : 'Super Admin • REST Sync (v25.0)';
    }

    async function fetchChatsRest() {
        const tok = await getAuthToken();
        if (!tok) return;
        state.loadingChats = true;
        try {
            const res = await fetch(`${FS_BASE}:runQuery`, {
                method: 'POST',
                headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    structuredQuery: {
                        from: [{ collectionId: 'WhatsAppChats' }],
                        orderBy: [{ field: { fieldPath: 'lastMessageMs' }, direction: 'DESCENDING' }],
                        limit: 100
                    }
                })
            });
            const data = await res.json();
            if (Array.isArray(data)) {
                state.chats = data.filter(r => r && r.document).map(r => decodeFsDoc(r.document));
            }
        } catch (err) {
            console.warn('WhatsAppChats fetch failed:', err.message);
            if (typeof window.logAppError === 'function') window.logAppError('WhatsApp Inbox Error', 'Fetch chats: ' + err.message);
        } finally {
            state.loadingChats = false;
            renderChatList();
        }
    }

    async function fetchMessagesRest(chatId, clearUnread) {
        if (!chatId) return;
        const tok = await getAuthToken();
        if (!tok) return;
        try {
            const parentPath = `projects/durga-sarees/databases/(default)/documents/WhatsAppChats/${encodeURIComponent(chatId)}`;
            const res = await fetch(`https://firestore.googleapis.com/v1/${parentPath}:runQuery`, {
                method: 'POST',
                headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    structuredQuery: {
                        from: [{ collectionId: 'messages', allDescendants: false }],
                        orderBy: [{ field: { fieldPath: 'timestampMs' }, direction: 'ASCENDING' }],
                        limit: 200
                    }
                })
            });
            const data = await res.json();
            if (Array.isArray(data) && state.activeChatId === chatId) {
                state.firestoreMessages = data.filter(r => r && r.document).map(r => decodeFsDoc(r.document));
                reconcileOptimisticMessages(chatId);
                renderThread();
            }
            if (clearUnread) clearChatUnread(chatId, tok);
        } catch (err) {
            console.warn('WhatsApp messages fetch failed:', err.message);
            if (typeof window.logAppError === 'function') window.logAppError('WhatsApp Inbox Error', 'Fetch msgs: ' + err.message);
        }
    }

    async function clearChatUnread(chatId, optTok) {
        const active = state.chats.find(c => c._id === chatId);
        if (!active || Number(active.unreadCount || 0) <= 0) return;
        active.unreadCount = 0;
        renderChatList();
        const tok = optTok || await getAuthToken();
        if (!tok) return;
        fetch(`${FS_BASE}/WhatsAppChats/${encodeURIComponent(chatId)}?updateMask.fieldPaths=unreadCount`, {
            method: 'PATCH',
            headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ fields: { unreadCount: { integerValue: '0' } } })
        }).catch(() => {});
    }

    function startRestFallbackLoop() {
        state.usingLiveSnapshot = false;
        updateConnSubtitle();
        fetchChatsRest();
        if (state.activeChatId) fetchMessagesRest(state.activeChatId, true);
        stopPollTimer();
        state.pollTimer = setInterval(() => {
            const modal = document.getElementById('whatsappInboxModal');
            if (!modal || modal.style.display !== 'flex' || !window.isSuperAdmin) return;
            fetchChatsRest();
            if (state.activeChatId) fetchMessagesRest(state.activeChatId, true);
        }, 2000);
    }

    function subscribeChatsLive() {
        unsubscribeChats();
        stopPollTimer();
        if (!canUseWebFirestore()) {
            startRestFallbackLoop();
            return;
        }
        state.usingLiveSnapshot = true;
        state.loadingChats = true;
        updateConnSubtitle();
        try {
            state.chatsUnsub = firebase.firestore()
                .collection('WhatsAppChats')
                .orderBy('lastMessageMs', 'desc')
                .limit(100)
                .onSnapshot(snap => {
                    state.loadingChats = false;
                    state.chats = snap.docs.map(normalizeSdkDoc);
                    renderChatList();
                    if (window.innerWidth >= 720 && !state.activeChatId && state.chats.length > 0) {
                        selectChat(state.chats[0]._id, true);
                    }
                    if (state.activeChatId) clearChatUnread(state.activeChatId);
                }, err => {
                    console.warn('WhatsAppChats onSnapshot fallback:', err.message);
                    unsubscribeChats();
                    startRestFallbackLoop();
                });
        } catch (err) {
            console.warn('WhatsAppChats onSnapshot init fallback:', err.message);
            startRestFallbackLoop();
        }
    }

    function subscribeMessagesLive(chatId) {
        unsubscribeMessages();
        if (!chatId) return;
        if (!state.usingLiveSnapshot || !canUseWebFirestore()) {
            fetchMessagesRest(chatId, true);
            return;
        }
        try {
            state.msgsUnsub = firebase.firestore()
                .collection('WhatsAppChats')
                .doc(chatId)
                .collection('messages')
                .orderBy('timestampMs', 'asc')
                .limit(200)
                .onSnapshot(snap => {
                    if (state.activeChatId !== chatId) return;
                    state.firestoreMessages = snap.docs.map(normalizeSdkDoc);
                    reconcileOptimisticMessages(chatId);
                    renderThread();
                    clearChatUnread(chatId);
                }, err => {
                    console.warn('WhatsApp messages onSnapshot fallback:', err.message);
                    fetchMessagesRest(chatId, true);
                });
        } catch (err) {
            fetchMessagesRest(chatId, true);
        }
    }

    function reconcileOptimisticMessages(chatId) {
        const optList = state.optimisticByChat.get(chatId);
        if (!optList || optList.length === 0) return;
        const confirmedWamids = new Set(state.firestoreMessages.map(m => String(m.wamid || m._id || '')).filter(Boolean));
        const remaining = optList.filter(o => !(o.wamid && confirmedWamids.has(String(o.wamid))));
        if (remaining.length === 0) state.optimisticByChat.delete(chatId);
        else state.optimisticByChat.set(chatId, remaining);
    }

    function getMergedThreadMessages(chatId) {
        const optList = state.optimisticByChat.get(chatId) || [];
        return state.firestoreMessages.concat(optList);
    }

    function startLiveSync() {
        subscribeChatsLive();
        if (state.activeChatId) subscribeMessagesLive(state.activeChatId);
    }

    async function fetchAuthenticatedMediaBlob(mediaId, fallbackMime) {
        if (state.mediaBlobCache.has(mediaId)) return state.mediaBlobCache.get(mediaId);
        if (state.mediaLoadingSet.has(mediaId)) return null;
        state.mediaLoadingSet.add(mediaId);
        try {
            const tok = await getAuthToken();
            if (!tok) throw new Error('Auth token missing');
            const res = await fetch(`${WA_MEDIA_URL}?mediaId=${encodeURIComponent(mediaId)}`, {
                headers: { Authorization: `Bearer ${tok}` }
            });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const blob = await res.blob();
            const entry = {
                url: URL.createObjectURL(blob),
                mimeType: blob.type || fallbackMime || 'application/octet-stream'
            };
            state.mediaBlobCache.set(mediaId, entry);
            return entry;
        } finally {
            state.mediaLoadingSet.delete(mediaId);
        }
    }

    function hydrateInboundMediaInThread() {
        const msgBox = document.getElementById('waMessagesScroll');
        if (!msgBox) return;

        const imgNodes = msgBox.querySelectorAll('[data-wa-img-media-id]');
        for (const holder of imgNodes) {
            const mediaId = holder.getAttribute('data-wa-img-media-id');
            const caption = holder.getAttribute('data-wa-caption') || '';
            if (!mediaId) continue;
            const cached = state.mediaBlobCache.get(mediaId);
            if (cached) {
                holder.innerHTML = `<img src="${cached.url}" style="max-width:220px; max-height:240px; border-radius:6px; display:block; cursor:pointer; object-fit:cover;">`;
                holder.querySelector('img').onclick = () => previewImageLightbox(cached.url, caption);
                continue;
            }
            fetchAuthenticatedMediaBlob(mediaId, 'image/jpeg').then(entry => {
                if (!entry || !holder.isConnected) return;
                holder.innerHTML = `<img src="${entry.url}" style="max-width:220px; max-height:240px; border-radius:6px; display:block; cursor:pointer; object-fit:cover;">`;
                holder.querySelector('img').onclick = () => previewImageLightbox(entry.url, caption);
            }).catch(() => {
                if (holder.isConnected) holder.innerHTML = '<div style="font-size:11.5px; color:#b91c1c;">⚠ Image expired or unavailable</div>';
            });
        }

        msgBox.querySelectorAll('[data-wa-doc-media-id]').forEach(btn => {
            btn.onclick = async () => {
                const mediaId = btn.getAttribute('data-wa-doc-media-id');
                const fname = btn.getAttribute('data-wa-filename') || 'document';
                const mime = btn.getAttribute('data-wa-mime') || '';
                const origTxt = btn.textContent;
                btn.disabled = true;
                btn.textContent = 'Downloading...';
                try {
                    const entry = await fetchAuthenticatedMediaBlob(mediaId, mime);
                    if (!entry) return;
                    if (entry.mimeType.startsWith('image/')) previewImageLightbox(entry.url, fname);
                    else {
                        const opened = window.open(entry.url, '_blank');
                        if (!opened) {
                            const a = document.createElement('a');
                            a.href = entry.url;
                            a.download = fname;
                            a.click();
                        }
                    }
                } catch (err) {
                    alert('Could not load media: ' + err.message);
                } finally {
                    btn.disabled = false;
                    btn.textContent = origTxt;
                }
            };
        });
    }

    function renderChatList() {
        const box = document.getElementById('waChatListScroll');
        if (!box) return;
        const q = state.searchQuery;
        const list = state.chats.filter(c => {
            if (!q) return true;
            const hay = `${c.partyName || ''} ${c.profileName || ''} ${c.phone10 || c._id || ''} ${c.lastMessage || ''}`.toLowerCase();
            return hay.includes(q);
        });

        if (list.length === 0) {
            box.innerHTML = `<div style="padding:24px 14px; text-align:center; color:#64748b; font-size:13px;">${state.loadingChats ? 'Loading chats...' : 'No WhatsApp Cloud chats found yet. Use "+ New" above to test.'}</div>`;
            return;
        }

        box.innerHTML = list.map(c => {
            const id = c._id || c.phone10;
            const isActive = id === state.activeChatId;
            const title = c.partyName || c.profileName || c.phone10 || id;
            const subName = c.partyName && c.profileName ? `${c.profileName} • ` : '';
            const unread = Number(c.unreadCount || 0);
            const timeStr = formatIstShort(c.lastMessageMs || c.lastMessageAt);
            const initChar = esc(String(title || 'W').trim().charAt(0).toUpperCase() || 'W');
            return `
                <div data-chat-id="${esc(id)}" class="wa-chat-row" style="display:flex; align-items:center; gap:10px; padding:10px 12px; border-bottom:1px solid #f1f5f9; cursor:pointer; background:${isActive ? '#e6f4ea' : '#fff'};">
                    <div style="width:40px; height:40px; border-radius:50%; background:${c.partyCode ? '#075e54' : '#475569'}; color:#fff; display:flex; align-items:center; justify-content:center; font-weight:700; font-size:15px; flex-shrink:0;">${initChar}</div>
                    <div style="flex:1; min-width:0;">
                        <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
                            <div style="font-weight:700; font-size:13.5px; color:#0f172a; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${esc(title)}</div>
                            <div style="font-size:11px; color:${unread > 0 ? '#16a34a' : '#64748b'}; font-weight:${unread > 0 ? '700' : '400'}; flex-shrink:0;">${esc(timeStr)}</div>
                        </div>
                        <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-top:2px;">
                            <div style="font-size:12px; color:#475569; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${esc(subName)}${esc(c.lastMessage || '')}</div>
                            ${unread > 0 ? `<span style="background:#25d366; color:#fff; font-size:11px; font-weight:700; border-radius:999px; min-width:18px; height:18px; padding:0 5px; display:inline-flex; align-items:center; justify-content:center;">${unread}</span>` : ''}
                        </div>
                        <div style="font-size:10.5px; color:#64748b; margin-top:1px;">+${esc(c.waId || c.phone10 || id)} ${c.partyCode ? '• <span style="color:#075e54;font-weight:600;">ERP Matched</span>' : ''}</div>
                    </div>
                </div>
            `;
        }).join('');

        box.querySelectorAll('.wa-chat-row').forEach(row => {
            row.onclick = () => selectChat(row.getAttribute('data-chat-id'));
        });
    }

    function renderBubbleMedia(m) {
        const type = String(m.type || '');
        if (m.mediaUrl && type === 'image') {
            return `<div style="margin-bottom:4px;"><img src="${esc(m.mediaUrl)}" class="wa-out-img" style="max-width:220px; max-height:240px; border-radius:6px; display:block; cursor:pointer; object-fit:cover;"></div>`;
        }
        if (m.mediaId && (type === 'image' || type === 'sticker')) {
            return `<div data-wa-img-media-id="${esc(m.mediaId)}" data-wa-caption="${esc(m.text || '')}" style="margin-bottom:4px; min-width:140px; min-height:48px; background:#f1f5f9; border-radius:6px; padding:8px; font-size:12px; color:#475569; display:flex; align-items:center; justify-content:center;">🖼️ Loading photo...</div>`;
        }
        if (m.documentUrl) {
            const label = m.filename || 'Document.pdf';
            return `<div style="margin-bottom:4px;"><a href="${esc(m.documentUrl)}" target="_blank" rel="noopener" style="display:inline-block; background:#fff; color:#0f766e; border:1px solid #99f6e4; border-radius:6px; padding:5px 9px; font-size:12px; font-weight:600; text-decoration:none;">📄 ${esc(label)}</a></div>`;
        }
        if (m.mediaId) {
            const label = m.filename || (type.charAt(0).toUpperCase() + type.slice(1));
            return `<div style="margin-bottom:4px;"><button type="button" data-wa-doc-media-id="${esc(m.mediaId)}" data-wa-filename="${esc(m.filename || 'media')}" data-wa-mime="${esc(m.mimeType || '')}" style="background:#eff6ff; color:#1d4ed8; border:1px solid #bfdbfe; border-radius:6px; padding:6px 10px; font-size:12px; font-weight:600; cursor:pointer;">📄 View ${esc(label)}</button></div>`;
        }
        return '';
    }

    function renderThread() {
        const header = document.getElementById('waThreadHeader');
        const msgBox = document.getElementById('waMessagesScroll');
        if (!header || !msgBox) return;

        const chat = state.chats.find(c => c._id === state.activeChatId) || { _id: state.activeChatId, phone10: state.activeChatId };
        if (!state.activeChatId) {
            header.innerHTML = '<div style="font-size:13px; color:#64748b;">Select a WhatsApp chat to view messages</div>';
            msgBox.innerHTML = '';
            return;
        }

        const title = chat.partyName || chat.profileName || chat.phone10 || chat._id;
        const winBadge = is24hWindowOpen(chat)
            ? '<span style="background:#dcfce7; color:#166534; padding:2px 7px; border-radius:999px; font-size:10.5px; font-weight:700;">24h Open</span>'
            : '<span style="background:#fef3c7; color:#92400e; padding:2px 7px; border-radius:999px; font-size:10.5px; font-weight:700;">Template Needed</span>';

        const botPill = chat.botPaused
            ? `<button type="button" id="waBtnToggleChatBot" style="background:#fef3c7; color:#92400e; border:1px solid #f59e0b; border-radius:6px; padding:4px 8px; font-size:11px; font-weight:700; cursor:pointer;">⏸️ Bot Paused</button>`
            : `<button type="button" id="waBtnToggleChatBot" style="background:#fff; color:#475569; border:1px solid #cbd5e1; border-radius:6px; padding:4px 8px; font-size:11px; font-weight:600; cursor:pointer;">🤖 Pause Bot</button>`;

        header.innerHTML = `
            <div style="display:flex; align-items:center; gap:8px; min-width:0;">
                <button type="button" id="waBtnBackList" style="background:#fff; border:1px solid #cbd5e1; border-radius:6px; padding:4px 8px; font-size:13px; cursor:pointer;">←</button>
                <div style="min-width:0;">
                    <div style="font-weight:700; font-size:14px; color:#0f172a; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${esc(title)}</div>
                    <div style="font-size:11px; color:#475569; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${chat.profileName ? esc(chat.profileName) + ' • ' : ''}+${esc(chat.waId || chat.phone10 || chat._id)} ${winBadge}</div>
                </div>
            </div>
            <div style="display:flex; align-items:center; gap:5px; flex-shrink:0;">
                ${botPill}
                <button type="button" id="waBtnLinkParty" style="background:#fff; color:#0f172a; border:1px solid #cbd5e1; border-radius:6px; padding:4px 8px; font-size:11px; font-weight:600; cursor:pointer;" title="Link Chat to ERP Party">🔗 ${chat.partyCode ? 'Change' : 'Link Party'}</button>
                ${chat.partyCode ? `<button type="button" id="waBtnViewPartyReport" style="background:#0284c7; color:#fff; border:none; border-radius:6px; padding:5px 9px; font-size:11.5px; font-weight:600; cursor:pointer;">📊 Report</button>` : ''}
            </div>
        `;

        const botChatBtn = document.getElementById('waBtnToggleChatBot');
        if (botChatBtn) {
            botChatBtn.onclick = () => toggleChatBotPaused(chat._id, Boolean(chat.botPaused));
        }
        const linkBtn = document.getElementById('waBtnLinkParty');
        if (linkBtn) {
            linkBtn.onclick = () => openLinkPartyModal(chat);
        }

        const backBtn = document.getElementById('waBtnBackList');
        if (backBtn) {
            backBtn.onclick = () => {
                if (state._pushedThreadHistory) {
                    window.history.back();
                    return;
                }
                collapseThreadToList();
            };
        }
        const repBtn = document.getElementById('waBtnViewPartyReport');
        if (repBtn && chat.partyCode) {
            repBtn.onclick = () => {
                if (typeof window.openCustomerReportsModal === 'function') {
                    window.openCustomerReportsModal(chat.partyCode);
                }
            };
        }

        let errStrip = document.getElementById('waBotErrorBanner');
        if (chat.lastBotError) {
            if (!errStrip && header.parentNode) {
                errStrip = document.createElement('div');
                errStrip.id = 'waBotErrorBanner';
                errStrip.style.cssText = 'background:#fef2f2; color:#b91c1c; border-bottom:1px solid #fecaca; padding:6px 12px; font-size:11.5px; font-weight:600; flex-shrink:0; word-break:break-word;';
                header.parentNode.insertBefore(errStrip, msgBox);
            }
            if (errStrip) {
                errStrip.style.display = 'block';
                errStrip.textContent = '⚠️ Bot Error: ' + String(chat.lastBotError);
            }
        } else if (errStrip) {
            errStrip.style.display = 'none';
            errStrip.textContent = '';
        }

        const merged = getMergedThreadMessages(state.activeChatId);
        if (merged.length === 0) {
            msgBox.innerHTML = '<div style="margin:auto; background:#fff; padding:10px 14px; border-radius:8px; font-size:12.5px; color:#64748b; box-shadow:0 1px 2px rgba(0,0,0,0.06);">No messages yet.</div>';
            return;
        }

        msgBox.innerHTML = merged.map((m, idx) => {
            const isOut = m.direction === 'outbound';
            const st = String(m.status || '').toLowerCase();
            const align = isOut ? 'flex-end' : 'flex-start';
            const bg = isOut ? (st === 'failed' ? '#fef2f2' : '#dcf8c6') : '#ffffff';
            const staffLabel = m.staffName ? ((m.isBot || m.staffName === 'Durga Bot' ? '🤖 ' : '') + esc(m.staffName) + ' • ') : '';
            const metaLine = `${isOut ? staffLabel : ''}${esc(formatIstShort(m.timestampMs || m.timestamp))}`;
            const mediaHtml = renderBubbleMedia(m);
            const txtVal = String(m.text || m.body || '');
            const hideFallbackPlaceholder = (m.mediaId || m.mediaUrl || m.documentUrl) && /^\[(Image|Sticker|Document.*|Video|Audio)\]$/i.test(txtVal.trim());
            const canForward = st !== 'sending' && ['text', 'image', 'document'].includes(String(m.type || 'text').toLowerCase());
            const fwdTag = m.forwarded ? '<div style="font-size:10px; color:#64748b; font-style:italic; margin-bottom:2px;">↪ Forwarded</div>' : '';

            let orderCardHtml = '';
            if (m.type === 'order' || m.orderData) {
                const od = m.orderData || {};
                const odItems = Array.isArray(od.items) ? od.items : [];
                const rowsHtml = odItems.length > 0
                    ? odItems.map((it, oi) => `<div style="font-size:12px;padding:3px 0;border-bottom:1px dashed #e2e8f0;display:flex;justify-content:space-between;gap:8px;"><span>${oi + 1}. <b>${esc(it.name || it.productRetailerId)}</b> × ${Number(it.qty || 1)}</span><span>₹${Math.round((Number(it.rate || 0)) * (Number(it.qty || 1))).toLocaleString('en-IN')}</span></div>`).join('')
                    : `<div style="font-size:12px;color:#475569;">${esc(txtVal)}</div>`;
                orderCardHtml = `
                    <div style="background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;padding:8px 10px;margin-bottom:4px;min-width:210px;">
                        <div style="font-size:12px;font-weight:800;color:#075e54;margin-bottom:4px;display:flex;justify-content:space-between;gap:8px;">
                            <span>🛒 WhatsApp Cart Order</span>
                            ${od.orderId ? `<span style="color:#0284c7;">${esc(od.orderId)}</span>` : ''}
                        </div>
                        ${rowsHtml}
                        ${od.note ? `<div style="font-size:11.5px;color:#475569;margin-top:4px;">Note: ${esc(od.note)}</div>` : ''}
                        ${od.estimatedTotal !== undefined ? `<div style="font-size:12.5px;font-weight:800;color:#0f172a;margin-top:6px;text-align:right;">Total: ₹${Math.round(Number(od.estimatedTotal || 0)).toLocaleString('en-IN')}</div>` : ''}
                    </div>
                `;
            }

            const retryHtml = (st === 'failed' && m._localId && m._retryPayload)
                ? `<div style="margin-top:4px; display:flex; align-items:center; gap:6px;">
                     <span style="font-size:11px;color:#b91c1c;flex:1;">${esc(m.errorMessage || 'Send failed')}</span>
                     <button type="button" data-wa-retry-id="${esc(m._localId)}" style="background:#dc2626;color:#fff;border:none;border-radius:5px;padding:2px 8px;font-size:11px;font-weight:700;cursor:pointer;">Retry ↻</button>
                   </div>`
                : (st === 'failed' && m.errorMessage ? `<div style="font-size:11px;color:#b91c1c;margin-top:3px;">${esc(m.errorMessage)}</div>` : '');

            const infoBtn = isOut ? `<button type="button" data-wa-info-idx="${idx}" title="Delivery / Read Info" style="background:none;border:none;color:#64748b;cursor:pointer;padding:0 3px;font-size:11px;">ⓘ</button>` : '';
            const fwdBtn = canForward ? `<button type="button" data-wa-fwd-idx="${idx}" title="Forward message" style="background:none;border:none;color:#64748b;cursor:pointer;padding:0 3px;font-size:12px;">↪</button>` : '';

            return `
                <div style="display:flex; justify-content:${align};">
                    <div style="max-width:84%; background:${bg}; padding:7px 10px; border-radius:8px; box-shadow:0 1px 1.5px rgba(0,0,0,0.1); font-size:13.5px; color:#111827; word-break:break-word;">
                        ${fwdTag}
                        ${mediaHtml}
                        ${orderCardHtml || (hideFallbackPlaceholder ? '' : `<div style="white-space:pre-wrap;">${esc(txtVal)}</div>`)}
                        ${retryHtml}
                        <div style="font-size:10px; color:#64748b; display:flex; align-items:center; justify-content:flex-end; gap:2px; margin-top:3px;">
                            ${fwdBtn}${infoBtn}<span>${metaLine}</span>${isOut ? statusFooterHtml(m) : ''}
                        </div>
                    </div>
                </div>
            `;
        }).join('');

        msgBox.querySelectorAll('.wa-out-img').forEach(img => {
            img.onclick = () => previewImageLightbox(img.src, '');
        });
        msgBox.querySelectorAll('[data-wa-info-idx]').forEach(btn => {
            btn.onclick = () => {
                const m = merged[Number(btn.getAttribute('data-wa-info-idx'))];
                if (m) showMessageInfoModal(m);
            };
        });
        msgBox.querySelectorAll('[data-wa-fwd-idx]').forEach(btn => {
            btn.onclick = () => {
                const m = merged[Number(btn.getAttribute('data-wa-fwd-idx'))];
                if (m) openForwardModalForMessage(m);
            };
        });
        msgBox.querySelectorAll('[data-wa-retry-id]').forEach(btn => {
            btn.onclick = () => retryOptimisticMessage(state.activeChatId, btn.getAttribute('data-wa-retry-id'));
        });

        hydrateInboundMediaInThread();
        msgBox.scrollTop = msgBox.scrollHeight;
    }

    function renderGlobalBotButton() {
        const btn = document.getElementById('waBtnToggleGlobalBot');
        if (!btn) return;
        const on = state.globalBotEnabled !== false;
        btn.textContent = on ? '🤖 Bot: ON' : '🤖 Bot: OFF';
        btn.style.background = on ? 'rgba(37,211,102,0.28)' : 'rgba(239,68,68,0.28)';
        btn.style.borderColor = on ? 'rgba(255,255,255,0.35)' : 'rgba(254,202,202,0.7)';
    }

    async function loadGlobalBotConfig() {
        try {
            let d = null;
            if (canUseWebFirestore()) {
                const snap = await firebase.firestore().collection('Settings').doc('WhatsAppBot').get();
                if (snap.exists) d = snap.data() || {};
            } else {
                const tok = await getAuthToken();
                if (tok) {
                    const r = await fetch(`${FS_BASE}/Settings/WhatsAppBot`, { headers: { Authorization: `Bearer ${tok}` } });
                    if (r.ok) {
                        const j = await r.json();
                        d = {};
                        Object.entries(j.fields || {}).forEach(([k, v]) => { d[k] = decodeFsVal(v); });
                    }
                }
            }
            if (d) {
                state.globalBotEnabled = d.enabled !== false;
                state.botCatalogConnected = d.catalogConnected === true;
                if (d.productCaptionTemplate) state.botCaptionTemplate = String(d.productCaptionTemplate);
                state.botConfig = {
                    enabled: d.enabled !== false,
                    welcomeMessage: String(d.welcomeMessage || DEFAULT_WELCOME_MSG),
                    productCaptionTemplate: String(d.productCaptionTemplate || DEFAULT_CAPTION_TPL),
                    officeAddress: String(d.officeAddress || DEFAULT_OFFICE_ADDR),
                    officeHours: String(d.officeHours || DEFAULT_OFFICE_HOURS),
                    officeLocationUrl: String(d.officeLocationUrl || DEFAULT_OFFICE_MAP_URL),
                    instagramUrl: String(d.instagramUrl || DEFAULT_INSTA_URL),
                    cooldownHours: d.cooldownHours !== undefined ? Number(d.cooldownHours) : 6,
                    humanPauseMinutes: d.humanPauseMinutes !== undefined ? Number(d.humanPauseMinutes) : 30,
                    catalogConnected: d.catalogConnected === true,
                    reportsFlowId: String(d.reportsFlowId || ''),
                    categoriesFlowId: String(d.categoriesFlowId || ''),
                    enableProductBrowser: d.enableProductBrowser !== false,
                    enableErpReports: d.enableErpReports !== false,
                    enableGuidedOrders: d.enableGuidedOrders !== false
                };
            }
        } catch (e) { /* keep defaults */ }
        renderGlobalBotButton();
    }

    async function openBotSettingsModal() {
        await loadGlobalBotConfig();
        let modal = document.getElementById('waBotSettingsModal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'waBotSettingsModal';
            modal.style.cssText = 'display:none; position:fixed; inset:0; background:rgba(15,23,42,0.6); z-index:10065; align-items:center; justify-content:center; padding:12px;';
            modal.innerHTML = `
                <div style="background:#fff; width:100%; max-width:500px; max-height:92vh; border-radius:12px; display:flex; flex-direction:column; overflow:hidden; box-shadow:0 12px 32px rgba(0,0,0,0.3);">
                    <div style="background:#075e54; color:#fff; padding:11px 14px; display:flex; align-items:center; justify-content:space-between; flex-shrink:0;">
                        <div style="font-weight:700; font-size:14.5px;">⚙ WhatsApp Bot & Self-Service Settings</div>
                        <button type="button" id="waBotCfgClose" style="background:transparent; color:#fff; border:none; font-size:21px; cursor:pointer;">&times;</button>
                    </div>
                    <div style="padding:14px; font-size:13px; color:#1e293b; display:flex; flex-direction:column; gap:10px; overflow-y:auto;">
                        <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
                            <label style="display:flex; align-items:center; justify-content:space-between; gap:6px; padding:7px 9px; background:#f8fafc; border:1px solid #cbd5e1; border-radius:8px; cursor:pointer; font-size:12px; font-weight:700;">
                                <span>🛍️ Product Browser</span>
                                <input type="checkbox" id="waBotCfgProdChk" style="width:17px; height:17px; accent-color:#075e54;">
                            </label>
                            <label style="display:flex; align-items:center; justify-content:space-between; gap:6px; padding:7px 9px; background:#f8fafc; border:1px solid #cbd5e1; border-radius:8px; cursor:pointer; font-size:12px; font-weight:700;">
                                <span>📊 ERP Reports</span>
                                <input type="checkbox" id="waBotCfgErpChk" style="width:17px; height:17px; accent-color:#075e54;">
                            </label>
                            <label style="display:flex; align-items:center; justify-content:space-between; gap:6px; padding:7px 9px; background:#f8fafc; border:1px solid #cbd5e1; border-radius:8px; cursor:pointer; font-size:12px; font-weight:700;">
                                <span>🛒 Guided Orders</span>
                                <input type="checkbox" id="waBotCfgOrdersChk" style="width:17px; height:17px; accent-color:#075e54;">
                            </label>
                            <label style="display:flex; align-items:center; justify-content:space-between; gap:6px; padding:7px 9px; background:#f8fafc; border:1px solid #cbd5e1; border-radius:8px; cursor:pointer; font-size:12px; font-weight:700;">
                                <span>🏬 Meta Catalog</span>
                                <input type="checkbox" id="waBotCfgCatalogChk" style="width:17px; height:17px; accent-color:#075e54;">
                            </label>
                        </div>
                        <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
                            <div>
                                <label style="font-weight:700; font-size:12px; display:block; margin-bottom:3px;">Menu Cooldown (Hours)</label>
                                <input type="number" min="0" max="72" id="waBotCfgCooldownInp" style="width:100%; box-sizing:border-box; padding:6px 8px; border:1px solid #cbd5e1; border-radius:6px; font-size:13px;">
                            </div>
                            <div>
                                <label style="font-weight:700; font-size:12px; display:block; margin-bottom:3px;">Human Pause (Mins)</label>
                                <input type="number" min="0" max="1440" id="waBotCfgPauseInp" style="width:100%; box-sizing:border-box; padding:6px 8px; border:1px solid #cbd5e1; border-radius:6px; font-size:13px;">
                            </div>
                        </div>
                        <div>
                            <label style="font-weight:700; font-size:12px; display:block; margin-bottom:3px;">WhatsApp Flow ID (Native Multi-Select)</label>
                            <input type="text" id="waBotCfgFlowIdInp" placeholder="Leave blank for interactive list toggle" style="width:100%; box-sizing:border-box; padding:6px 8px; border:1px solid #cbd5e1; border-radius:6px; font-size:12.5px; font-family:monospace;">
                        </div>
                        <div>
                            <label style="font-weight:700; font-size:12px; display:block; margin-bottom:3px;">WhatsApp Flow ID (Catalog Checkboxes)</label>
                            <input type="text" id="waBotCfgCatFlowIdInp" placeholder="Leave blank for interactive list toggle" style="width:100%; box-sizing:border-box; padding:6px 8px; border:1px solid #cbd5e1; border-radius:6px; font-size:12.5px; font-family:monospace;">
                        </div>
                        <div>
                            <label style="font-weight:700; font-size:12px; display:block; margin-bottom:3px;">Welcome Greeting Text (Menu)</label>
                            <textarea id="waBotCfgWelcomeInp" rows="3" style="width:100%; box-sizing:border-box; padding:7px 9px; border:1px solid #cbd5e1; border-radius:8px; font-size:12.5px;"></textarea>
                            <div style="font-size:10.5px; color:#64748b; margin-top:2px;">Use {{party}} to auto-insert matched party name.</div>
                        </div>
                        <div>
                            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:3px;">
                                <label style="font-weight:700; font-size:12px;">Product Share Caption Template</label>
                                <button type="button" id="waBotCfgResetTpl" style="background:none; border:none; color:#0284c7; font-size:11.5px; font-weight:600; cursor:pointer;">Reset Default</button>
                            </div>
                            <textarea id="waBotCfgTplInput" rows="6" style="width:100%; box-sizing:border-box; padding:7px 9px; border:1px solid #cbd5e1; border-radius:8px; font-size:12px; font-family:monospace;"></textarea>
                            <div style="font-size:10.5px; color:#64748b; margin-top:2px;">Placeholders: {{name}}, {{sku}}, {{rate}}, {{packing}}, {{specs}}, {{readyCount}}, {{appLink}}</div>
                        </div>
                        <div>
                            <label style="font-weight:700; font-size:12px; display:block; margin-bottom:3px;">Office Address</label>
                            <textarea id="waBotCfgAddrInp" rows="2" style="width:100%; box-sizing:border-box; padding:7px 9px; border:1px solid #cbd5e1; border-radius:8px; font-size:12.5px;"></textarea>
                        </div>
                        <div>
                            <label style="font-weight:700; font-size:12px; display:block; margin-bottom:3px;">Office Hours</label>
                            <input type="text" id="waBotCfgHoursInp" style="width:100%; box-sizing:border-box; padding:7px 9px; border:1px solid #cbd5e1; border-radius:8px; font-size:12.5px;">
                        </div>
                        <div>
                            <label style="font-weight:700; font-size:12px; display:block; margin-bottom:3px;">Google Maps Location URL</label>
                            <input type="url" id="waBotCfgMapUrlInp" style="width:100%; box-sizing:border-box; padding:7px 9px; border:1px solid #cbd5e1; border-radius:8px; font-size:12px;">
                        </div>
                        <div>
                            <label style="font-weight:700; font-size:12px; display:block; margin-bottom:3px;">Instagram URL</label>
                            <input type="url" id="waBotCfgInstaUrlInp" style="width:100%; box-sizing:border-box; padding:7px 9px; border:1px solid #cbd5e1; border-radius:8px; font-size:12px;">
                        </div>
                    </div>
                    <div style="padding:10px 14px; border-top:1px solid #e2e8f0; display:flex; justify-content:flex-end; gap:8px; background:#f8fafc; flex-shrink:0;">
                        <button type="button" id="waBotCfgSaveBtn" style="background:#075e54; color:#fff; border:none; border-radius:8px; padding:8px 18px; font-size:13px; font-weight:700; cursor:pointer;">Save All Settings</button>
                    </div>
                </div>
            `;
            document.body.appendChild(modal);
            modal.onclick = (e) => { if (e.target === modal || e.target.id === 'waBotCfgClose') modal.style.display = 'none'; };
            document.getElementById('waBotCfgResetTpl').onclick = () => {
                document.getElementById('waBotCfgTplInput').value = DEFAULT_CAPTION_TPL;
            };
            document.getElementById('waBotCfgSaveBtn').onclick = saveBotSettingsModal;
        }
        const cfg = state.botConfig || {};
        document.getElementById('waBotCfgProdChk').checked = cfg.enableProductBrowser !== false;
        document.getElementById('waBotCfgErpChk').checked = cfg.enableErpReports !== false;
        document.getElementById('waBotCfgOrdersChk').checked = cfg.enableGuidedOrders !== false;
        document.getElementById('waBotCfgCatalogChk').checked = Boolean(cfg.catalogConnected);
        document.getElementById('waBotCfgFlowIdInp').value = cfg.reportsFlowId || '';
        document.getElementById('waBotCfgCatFlowIdInp').value = cfg.categoriesFlowId || '';
        document.getElementById('waBotCfgCooldownInp').value = cfg.cooldownHours ?? 6;
        document.getElementById('waBotCfgPauseInp').value = cfg.humanPauseMinutes ?? 30;
        document.getElementById('waBotCfgWelcomeInp').value = cfg.welcomeMessage || DEFAULT_WELCOME_MSG;
        document.getElementById('waBotCfgTplInput').value = cfg.productCaptionTemplate || DEFAULT_CAPTION_TPL;
        document.getElementById('waBotCfgAddrInp').value = cfg.officeAddress || DEFAULT_OFFICE_ADDR;
        document.getElementById('waBotCfgHoursInp').value = cfg.officeHours || DEFAULT_OFFICE_HOURS;
        document.getElementById('waBotCfgMapUrlInp').value = cfg.officeLocationUrl || DEFAULT_OFFICE_MAP_URL;
        document.getElementById('waBotCfgInstaUrlInp').value = cfg.instagramUrl || DEFAULT_INSTA_URL;
        modal.style.display = 'flex';
    }

    async function saveBotSettingsModal() {
        const nextCfg = {
            enableProductBrowser: Boolean(document.getElementById('waBotCfgProdChk').checked),
            enableErpReports: Boolean(document.getElementById('waBotCfgErpChk').checked),
            enableGuidedOrders: Boolean(document.getElementById('waBotCfgOrdersChk').checked),
            catalogConnected: Boolean(document.getElementById('waBotCfgCatalogChk').checked),
            reportsFlowId: String(document.getElementById('waBotCfgFlowIdInp').value || '').trim(),
            categoriesFlowId: String(document.getElementById('waBotCfgCatFlowIdInp').value || '').trim(),
            cooldownHours: Math.max(0, Number(document.getElementById('waBotCfgCooldownInp').value) || 0),
            humanPauseMinutes: Math.max(0, Number(document.getElementById('waBotCfgPauseInp').value) || 0),
            welcomeMessage: String(document.getElementById('waBotCfgWelcomeInp').value || DEFAULT_WELCOME_MSG).trim(),
            productCaptionTemplate: String(document.getElementById('waBotCfgTplInput').value || DEFAULT_CAPTION_TPL).trim(),
            officeAddress: String(document.getElementById('waBotCfgAddrInp').value || DEFAULT_OFFICE_ADDR).trim(),
            officeHours: String(document.getElementById('waBotCfgHoursInp').value || DEFAULT_OFFICE_HOURS).trim(),
            officeLocationUrl: String(document.getElementById('waBotCfgMapUrlInp').value || DEFAULT_OFFICE_MAP_URL).trim(),
            instagramUrl: String(document.getElementById('waBotCfgInstaUrlInp').value || DEFAULT_INSTA_URL).trim()
        };
        const btn = document.getElementById('waBotCfgSaveBtn');
        const old = btn.textContent;
        btn.disabled = true;
        btn.textContent = 'Saving...';
        try {
            if (canUseWebFirestore()) {
                await firebase.firestore().collection('Settings').doc('WhatsAppBot').set(nextCfg, { merge: true });
            } else {
                const tok = await getAuthToken();
                if (!tok) throw new Error('Auth required');
                const mask = Object.keys(nextCfg).map(k => `updateMask.fieldPaths=${encodeURIComponent(k)}`).join('&');
                const fields = {
                    enableProductBrowser: { booleanValue: nextCfg.enableProductBrowser },
                    enableErpReports: { booleanValue: nextCfg.enableErpReports },
                    enableGuidedOrders: { booleanValue: nextCfg.enableGuidedOrders },
                    catalogConnected: { booleanValue: nextCfg.catalogConnected },
                    reportsFlowId: { stringValue: nextCfg.reportsFlowId },
                    categoriesFlowId: { stringValue: nextCfg.categoriesFlowId },
                    cooldownHours: { integerValue: String(Math.round(nextCfg.cooldownHours)) },
                    humanPauseMinutes: { integerValue: String(Math.round(nextCfg.humanPauseMinutes)) },
                    welcomeMessage: { stringValue: nextCfg.welcomeMessage },
                    productCaptionTemplate: { stringValue: nextCfg.productCaptionTemplate },
                    officeAddress: { stringValue: nextCfg.officeAddress },
                    officeHours: { stringValue: nextCfg.officeHours },
                    officeLocationUrl: { stringValue: nextCfg.officeLocationUrl },
                    instagramUrl: { stringValue: nextCfg.instagramUrl }
                };
                const r = await fetch(`${FS_BASE}/Settings/WhatsAppBot?${mask}`, {
                    method: 'PATCH',
                    headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' },
                    body: JSON.stringify({ fields })
                });
                if (!r.ok) throw new Error(`HTTP ${r.status}`);
            }
            state.botCatalogConnected = nextCfg.catalogConnected;
            state.botCaptionTemplate = nextCfg.productCaptionTemplate;
            state.botConfig = Object.assign({}, state.botConfig, nextCfg);
            document.getElementById('waBotSettingsModal').style.display = 'none';
        } catch (err) {
            if (typeof window.logAppError === 'function') window.logAppError('WhatsApp Inbox Error', 'Save Bot Settings: ' + err.message);
            alert('Could not save settings: ' + err.message);
        } finally {
            btn.disabled = false;
            btn.textContent = old;
        }
    }

    async function openLinkPartyModal(chat) {
        if (!chat || !chat._id) return;
        state._linkingChat = chat;
        let modal = document.getElementById('waLinkPartyModal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'waLinkPartyModal';
            modal.style.cssText = 'display:none; position:fixed; inset:0; background:rgba(15,23,42,0.6); z-index:10066; align-items:center; justify-content:center; padding:12px;';
            modal.innerHTML = `
                <div style="background:#fff; width:100%; max-width:440px; max-height:85vh; border-radius:12px; display:flex; flex-direction:column; overflow:hidden; box-shadow:0 12px 32px rgba(0,0,0,0.3);">
                    <div style="background:#075e54; color:#fff; padding:11px 14px; display:flex; align-items:center; justify-content:space-between;">
                        <div style="font-weight:700; font-size:14.5px;">🔗 Link WhatsApp Number to ERP Party</div>
                        <button type="button" id="waLinkCloseBtn" style="background:transparent; color:#fff; border:none; font-size:21px; cursor:pointer;">&times;</button>
                    </div>
                    <div style="padding:10px 12px; border-bottom:1px solid #e2e8f0; background:#f8fafc;">
                        <div id="waLinkTargetMeta" style="font-size:12px; color:#334155; font-weight:600; margin-bottom:6px;"></div>
                        <input type="search" id="waLinkSearchInput" placeholder="Search firm name, code, city, phone, agent..." style="width:100%; box-sizing:border-box; padding:8px 10px; border:1px solid #cbd5e1; border-radius:8px; font-size:13px; outline:none;">
                    </div>
                    <div id="waLinkResultsBox" style="flex:1; overflow-y:auto; padding:6px 8px;"></div>
                </div>
            `;
            document.body.appendChild(modal);
            modal.onclick = (e) => { if (e.target === modal || e.target.id === 'waLinkCloseBtn') modal.style.display = 'none'; };
            document.getElementById('waLinkSearchInput').oninput = () => renderLinkPartyResults();
        }
        document.getElementById('waLinkTargetMeta').textContent = `Number: +${chat.waId || chat.phone10 || chat._id}${chat.partyCode ? ` (Currently: ${chat.partyName || chat.partyCode})` : ''}`;
        document.getElementById('waLinkSearchInput').value = '';
        modal.style.display = 'flex';
        renderLinkPartyResults();

        if ((!Array.isArray(window._compiledCustomersList) || window._compiledCustomersList.length === 0) && typeof window.loadAccountingDirectoryData === 'function') {
            await window.loadAccountingDirectoryData(false).catch(() => null);
            if (modal.style.display === 'flex') renderLinkPartyResults();
        }
    }

    function renderLinkPartyResults() {
        const box = document.getElementById('waLinkResultsBox');
        const inp = document.getElementById('waLinkSearchInput');
        if (!box) return;
        const list = Array.isArray(window._compiledCustomersList) ? window._compiledCustomersList : [];
        if (list.length === 0) {
            box.innerHTML = '<div style="padding:20px; text-align:center; color:#64748b; font-size:12.5px;">Loading ERP party directory...</div>';
            return;
        }
        const q = String(inp && inp.value || '').trim().toLowerCase();
        const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
        const hits = [];
        for (const c of list) {
            const hay = `${c.n || ''} ${c.c || ''} ${c.ct || ''} ${c.ag || ''} ${c.p || ''} ${(c.cleanPhones || []).join(' ')}`.toLowerCase();
            if (tokens.length === 0 || tokens.every(t => hay.includes(t))) {
                hits.push(c);
                if (hits.length >= 60) break;
            }
        }
        if (hits.length === 0) {
            box.innerHTML = '<div style="padding:20px; text-align:center; color:#64748b; font-size:12.5px;">No matching ERP parties found.</div>';
            return;
        }
        box.innerHTML = hits.map((c, idx) => `
            <div data-link-idx="${idx}" class="wa-link-party-row" style="padding:8px 10px; border-bottom:1px solid #f1f5f9; cursor:pointer; display:flex; justify-content:space-between; align-items:center; gap:8px;">
                <div style="min-width:0;">
                    <div style="font-weight:700; font-size:13px; color:#0f172a; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${esc(c.n || c.c)}</div>
                    <div style="font-size:11px; color:#64748b;">${esc(c.c)}${c.ct ? ' • ' + esc(c.ct) : ''}${c.ag ? ' • Ag: ' + esc(c.ag) : ''}</div>
                </div>
                <span style="background:#f0fdf4; color:#15803d; border:1px solid #bbf7d0; border-radius:6px; padding:3px 8px; font-size:11px; font-weight:700; flex-shrink:0;">Link</span>
            </div>
        `).join('');
        box.querySelectorAll('.wa-link-party-row').forEach(el => {
            el.onclick = () => confirmLinkPartyToChat(hits[Number(el.getAttribute('data-link-idx'))]);
        });
    }

    async function confirmLinkPartyToChat(party) {
        const chat = state._linkingChat;
        if (!chat || !party) return;
        const partyCode = String(party.c || party.code || '').trim();
        const partyName = String(party.n || party.name || partyCode).trim();
        const phone10 = String(chat.phone10 || chat._id || '').replace(/\D/g, '').slice(-10);
        const modal = document.getElementById('waLinkPartyModal');
        try {
            if (canUseWebFirestore()) {
                await firebase.firestore().collection('WhatsAppChats').doc(chat._id).set({
                    partyCode,
                    partyName,
                    botSession: {
                        activePartyCode: partyCode,
                        activePartyName: partyName
                    }
                }, { merge: true });
                if (phone10.length === 10) {
                    await firebase.firestore().collection('PartyLinks').doc(phone10).set({
                        phone: '+91' + phone10,
                        phone10,
                        partyCode,
                        partyName,
                        role: party.role || 'customer',
                        station: party.ct || '',
                        isApproved: true,
                        approvalStatus: 'approved',
                        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
                    }, { merge: true });
                }
            } else {
                const tok = await getAuthToken();
                if (!tok) throw new Error('Auth required');
                const hdrs = { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' };
                const r1 = await fetch(`${FS_BASE}/WhatsAppChats/${encodeURIComponent(chat._id)}?updateMask.fieldPaths=partyCode&updateMask.fieldPaths=partyName&updateMask.fieldPaths=botSession.activePartyCode&updateMask.fieldPaths=botSession.activePartyName`, {
                    method: 'PATCH',
                    headers: hdrs,
                    body: JSON.stringify({
                        fields: {
                            partyCode: { stringValue: partyCode },
                            partyName: { stringValue: partyName },
                            botSession: {
                                mapValue: {
                                    fields: {
                                        activePartyCode: { stringValue: partyCode },
                                        activePartyName: { stringValue: partyName }
                                    }
                                }
                            }
                        }
                    })
                });
                if (!r1.ok) throw new Error(`HTTP ${r1.status}`);
                if (phone10.length === 10) {
                    await fetch(`${FS_BASE}/PartyLinks/${encodeURIComponent(phone10)}`, {
                        method: 'PATCH',
                        headers: hdrs,
                        body: JSON.stringify({
                            fields: {
                                phone: { stringValue: '+91' + phone10 },
                                phone10: { stringValue: phone10 },
                                partyCode: { stringValue: partyCode },
                                partyName: { stringValue: partyName },
                                role: { stringValue: party.role || 'customer' },
                                station: { stringValue: party.ct || '' },
                                isApproved: { booleanValue: true },
                                approvalStatus: { stringValue: 'approved' }
                            }
                        })
                    }).catch(() => null);
                }
            }
            const cObj = state.chats.find(c => c._id === chat._id);
            if (cObj) {
                cObj.partyCode = partyCode;
                cObj.partyName = partyName;
            }
            if (modal) modal.style.display = 'none';
            renderChatList();
            renderThread();
        } catch (err) {
            if (typeof window.logAppError === 'function') window.logAppError('WhatsApp Inbox Error', 'Link Party: ' + err.message);
            alert('Could not link party: ' + err.message);
        }
    }

    async function toggleGlobalBotEnabled() {
        const nextVal = !(state.globalBotEnabled !== false);
        state.globalBotEnabled = nextVal;
        renderGlobalBotButton();
        try {
            if (canUseWebFirestore()) {
                await firebase.firestore().collection('Settings').doc('WhatsAppBot').set({ enabled: nextVal }, { merge: true });
            } else {
                const tok = await getAuthToken();
                if (tok) {
                    await fetch(`${FS_BASE}/Settings/WhatsAppBot?updateMask.fieldPaths=enabled`, {
                        method: 'PATCH',
                        headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' },
                        body: JSON.stringify({ fields: { enabled: { booleanValue: nextVal } } })
                    });
                }
            }
        } catch (err) {
            state.globalBotEnabled = !nextVal;
            renderGlobalBotButton();
            alert('Failed to update Bot toggle: ' + err.message);
        }
    }

    async function toggleChatBotPaused(chatId, curPaused) {
        const nextPaused = !curPaused;
        const chat = state.chats.find(c => c._id === chatId);
        if (chat) chat.botPaused = nextPaused;
        renderThread();
        try {
            if (canUseWebFirestore()) {
                await firebase.firestore().collection('WhatsAppChats').doc(chatId).set({ botPaused: nextPaused }, { merge: true });
            } else {
                const tok = await getAuthToken();
                if (tok) {
                    await fetch(`${FS_BASE}/WhatsAppChats/${encodeURIComponent(chatId)}?updateMask.fieldPaths=botPaused`, {
                        method: 'PATCH',
                        headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' },
                        body: JSON.stringify({ fields: { botPaused: { booleanValue: nextPaused } } })
                    });
                }
            }
        } catch (err) {
            if (chat) chat.botPaused = curPaused;
            renderThread();
            alert('Failed to update chat bot status: ' + err.message);
        }
    }

    function collapseThreadToList() {
        state.activeChatId = null;
        state.firestoreMessages = [];
        state._pushedThreadHistory = false;
        unsubscribeMessages();
        updateResponsiveLayout();
        renderChatList();
        notifyAndroidBackBridge();
    }

    async function selectChat(chatId, isAutoSelect) {
        if (!chatId) return;
        state.activeChatId = chatId;
        state.firestoreMessages = [];
        if (!isAutoSelect && !state._pushedThreadHistory) {
            try {
                history.pushState({ modal: 'whatsappInboxModal', waView: 'thread', chatId }, '', '#waChat');
                state._pushedThreadHistory = true;
            } catch (e) { }
        }
        updateResponsiveLayout();
        renderChatList();
        renderThread();
        notifyAndroidBackBridge();
        if (state.showTemplateBar) renderTemplatePresetParams();
        subscribeMessagesLive(chatId);
    }

    async function handleMediaFilePicked(e) {
        const file = e && e.target && e.target.files && e.target.files[0];
        if (!file) return;
        if (!state.activeChatId) { alert('Please select a chat first.'); return; }
        if (file.size > 15 * 1024 * 1024) { alert('File too large (max 15 MB for WhatsApp upload).'); return; }

        const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');
        const isImg = String(file.type || '').startsWith('image/');
        if (!isPdf && !isImg) { alert('Please select an image or PDF file.'); return; }

        const btn = document.getElementById('waBtnAttachMedia');
        const oldTxt = btn ? btn.textContent : '';
        if (btn) { btn.disabled = true; btn.textContent = 'Uploading...'; }

        try {
            const safeName = String(file.name || (isPdf ? 'document.pdf' : 'photo.jpg')).replace(/[^a-zA-Z0-9._-]+/g, '_');
            const storagePath = `WhatsAppMedia/${Date.now()}_${safeName}`;
            const uploadUrl = `https://firebasestorage.googleapis.com/v0/b/${STORAGE_BUCKET}/o?name=${encodeURIComponent(storagePath)}`;
            const upHeaders = { 'Content-Type': file.type || (isPdf ? 'application/pdf' : 'image/jpeg') };
            let upRes = await fetch(uploadUrl, { method: 'POST', headers: upHeaders, body: file });
            if (upRes.status === 401 || upRes.status === 403) {
                const tok = await getAuthToken();
                if (tok) {
                    upRes = await fetch(uploadUrl, {
                        method: 'POST',
                        headers: Object.assign({}, upHeaders, { Authorization: `Firebase ${tok}` }),
                        body: file
                    });
                }
            }
            const upJson = await upRes.json().catch(() => ({}));
            if (!upRes.ok) throw new Error((upJson && upJson.error && upJson.error.message) || `Storage HTTP ${upRes.status}`);

            const encPath = storagePath.split('/').map(encodeURIComponent).join('%2F');
            const dlTok = upJson.downloadTokens ? String(upJson.downloadTokens).split(',')[0].trim() : '';
            const publicUrl = `https://firebasestorage.googleapis.com/v0/b/${STORAGE_BUCKET}/o/${encPath}?alt=media${dlTok ? '&token=' + encodeURIComponent(dlTok) : ''}`;

            const captionInp = document.getElementById('waReplyInput');
            const caption = String(captionInp && captionInp.value || '').trim();
            if (captionInp) captionInp.value = '';
            if (isPdf) await sendReply('document', { documentUrl: publicUrl, filename: safeName, caption });
            else await sendReply('image', { imageUrl: publicUrl, caption });
        } catch (err) {
            if (typeof window.logAppError === 'function') window.logAppError('WhatsApp Inbox Error', 'Attach file: ' + err.message);
            alert('Attach failed: ' + err.message);
        } finally {
            if (btn) { btn.disabled = false; btn.textContent = oldTxt; }
        }
    }

    async function prefillOsSummaryMessage() {
        const chat = state.chats.find(c => c._id === state.activeChatId);
        if (!chat || !chat.partyCode) {
            alert('This number is not matched to an ERP party yet.');
            return;
        }
        const btn = document.getElementById('waBtnOsSummary');
        const oldTxt = btn ? btn.textContent : '';
        if (btn) { btn.disabled = true; btn.textContent = 'Loading O/S...'; }

        try {
            const m = await loadPartyOsMetrics(chat.partyCode);
            if (!m) return;
            let msg;
            if (m.osList.length > 0 && m.amt > 0) {
                const topBills = m.osList.slice(0, 3).map(o => {
                    const bno = String(o.bno || o.bill || (Array.isArray(o) ? o[1] : '') || '').trim();
                    const bamt = Math.round(Number(o.pamt || (Array.isArray(o) ? o[6] : 0) || 0) || 0).toLocaleString('en-IN');
                    const days = calcLiveOverdueDays(o);
                    return `• Bill ${bno || '—'}: ₹${bamt} (${days}d)`;
                }).join(' | ');
                msg = `Namaste ${m.partyTitle}, pending O/S balance is ₹${Math.round(m.amt).toLocaleString('en-IN')} across ${m.osList.length} bill(s) (max ${m.maxDays} days overdue). ${topBills}${m.osList.length > 3 ? ` (+${m.osList.length - 3} more)` : ''}. Kindly arrange payment at the earliest. - Durga Sarees`;
            } else if (m.amt > 0) {
                msg = `Namaste ${m.partyTitle}, your current closing balance with Durga Sarees is ₹${Math.round(m.amt).toLocaleString('en-IN')} ${m.drCr}. Kindly confirm once remitted. - Durga Sarees`;
            } else {
                msg = `Namaste ${m.partyTitle}, your outstanding balance with Durga Sarees is currently ₹0 (Clear). Thank you for your continued business! - Durga Sarees`;
            }

            const inp = document.getElementById('waReplyInput');
            if (inp) {
                inp.value = msg;
                inp.focus();
            }
        } catch (err) {
            alert('Could not load party O/S: ' + err.message);
        } finally {
            if (btn) { btn.disabled = false; btn.textContent = oldTxt; }
        }
    }

    async function dispatchOptimisticSend(chatId, optMsg, payload) {
        const tok = await getAuthToken();
        if (!tok) {
            optMsg.status = 'failed';
            optMsg.errorMessage = 'Auth token expired';
            if (state.activeChatId === chatId) renderThread();
            return false;
        }
        try {
            const res = await fetch(WA_SEND_URL, {
                method: 'POST',
                headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            const json = await res.json().catch(() => ({}));
            if (!res.ok || !json.success) {
                optMsg.status = 'failed';
                optMsg.errorMessage = json.error || `HTTP ${res.status}`;
                if (state.activeChatId === chatId) renderThread();
                return false;
            }
            optMsg.wamid = json.wamid;
            optMsg.status = 'sent';
            optMsg.sentAtMs = Date.now();
            optMsg.staffName = json.staffName || optMsg.staffName;
            reconcileOptimisticMessages(chatId);
            if (state.activeChatId === chatId) renderThread();
            if (!state.usingLiveSnapshot) {
                fetchChatsRest();
                fetchMessagesRest(chatId, false);
            }
            return true;
        } catch (err) {
            optMsg.status = 'failed';
            optMsg.errorMessage = err.message;
            if (state.activeChatId === chatId) renderThread();
            return false;
        }
    }

    function retryOptimisticMessage(chatId, localId) {
        const list = state.optimisticByChat.get(chatId) || [];
        const optMsg = list.find(m => m._localId === localId);
        if (!optMsg || !optMsg._retryPayload) return;
        optMsg.status = 'sending';
        optMsg.errorMessage = '';
        renderThread();
        dispatchOptimisticSend(chatId, optMsg, optMsg._retryPayload);
    }

    async function sendReply(mode, extraPayload) {
        const chatId = state.activeChatId;
        const chat = state.chats.find(c => c._id === chatId) || { _id: chatId, phone10: chatId };
        if (!chatId) { alert('Please open or select a chat first.'); return; }

        const payload = Object.assign({
            to: chat.waId || chat.phone10 || chatId,
            partyCode: chat.partyCode || '',
            partyName: chat.partyName || ''
        }, extraPayload || {});

        let summaryText = '';
        let msgType = mode;

        if (mode === 'template') {
            const tplName = String(document.getElementById('waTemplateNameInput').value || '').trim();
            const tplLang = String(document.getElementById('waTemplateLangInput').value || 'en_US').trim();
            if (!tplName) { alert('Enter a template name.'); return; }
            const paramInputs = Array.from(document.querySelectorAll('#waTemplateParamsContainer [data-wa-tpl-param]'));
            const params = paramInputs.map(el => String(el.value || '').trim());
            const hasAnyParam = params.some(Boolean);
            payload.type = 'template';
            payload.templateName = tplName;
            payload.languageCode = tplLang || 'en_US';
            if (hasAnyParam) payload.bodyParams = params;
            summaryText = `[Template: ${tplName}]${hasAnyParam ? ' ' + params.filter(Boolean).join(' | ') : ''}`;
        } else if (mode === 'image' || mode === 'document') {
            payload.type = mode;
            summaryText = payload.caption || (mode === 'document' ? `[PDF: ${payload.filename || 'Document.pdf'}]` : '[Image]');
        } else {
            const inp = document.getElementById('waReplyInput');
            const text = String(inp && inp.value || '').trim();
            if (!text) return;
            inp.value = ''; // 0ms instant clear
            payload.type = 'text';
            payload.text = text;
            summaryText = text;
            msgType = 'text';
        }

        const localId = `opt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const optMsg = {
            _localId: localId,
            direction: 'outbound',
            type: msgType,
            text: summaryText,
            body: summaryText,
            mediaUrl: payload.imageUrl || '',
            documentUrl: payload.documentUrl || '',
            filename: payload.filename || '',
            staffName: (window.currentUser && (window.currentUser.name || window.currentUser.firm)) || 'Super Admin',
            status: 'sending',
            timestampMs: Date.now(),
            _retryPayload: payload
        };

        if (!state.optimisticByChat.has(chatId)) state.optimisticByChat.set(chatId, []);
        state.optimisticByChat.get(chatId).push(optMsg);
        renderThread(); // 0ms optimistic render

        await dispatchOptimisticSend(chatId, optMsg, payload);
    }

    async function openChatByPhoneInput(sendHelloWorld) {
        const inp = document.getElementById('waNewPhoneInput');
        const digits = String(inp && inp.value || '').replace(/\D/g, '');
        const phone10 = digits.length >= 10 ? digits.slice(-10) : digits;
        if (!phone10 || phone10.length < 10) { alert('Enter a valid 10-digit mobile number.'); return; }
        if (!state.chats.some(c => c._id === phone10)) {
            state.chats.unshift({
                _id: phone10,
                phone10,
                waId: digits.length > 10 ? digits : ('91' + phone10),
                lastMessage: '',
                lastMessageMs: Date.now()
            });
        }
        state.showNewChatBar = false;
        const bar = document.getElementById('waNewChatBar');
        if (bar) bar.style.display = 'none';
        await selectChat(phone10);

        if (sendHelloWorld) {
            state.selectedPresetId = 'hello_world';
            const sel = document.getElementById('waTemplatePresetSelect');
            if (sel) sel.value = 'hello_world';
            await renderTemplatePresetParams();
            await sendReply('template');
        }
    }

    function hideWhatsAppInboxVisualOnly() {
        const modal = document.getElementById('whatsappInboxModal');
        if (modal) modal.style.display = 'none';
        state.activeChatId = null;
        state.firestoreMessages = [];
        state._pushedInboxHistory = false;
        state._pushedThreadHistory = false;
        unsubscribeChats();
        unsubscribeMessages();
        stopPollTimer();
        notifyAndroidBackBridge();
    }

    function restoreWhatsAppHistoryState() {
        try {
            const view = state.activeChatId && state._pushedThreadHistory ? 'thread' : 'list';
            history.pushState({ modal: 'whatsappInboxModal', waView: view }, '', view === 'thread' ? '#waChat' : '#whatsappInbox');
        } catch (e) { }
    }

    window.addEventListener('popstate', function (e) {
        if (state._ignorePopCount > 0) {
            state._ignorePopCount--;
            return;
        }
        const modal = document.getElementById('whatsappInboxModal');
        if (!modal || modal.style.display !== 'flex') return;

        // 1. Sub-modals & Report modals layered on top of WhatsApp Inbox
        const billM = document.getElementById('billDetailModal');
        if (billM && billM.style.display === 'flex') {
            if (typeof window.closeBillModal === 'function') window.closeBillModal();
            else billM.style.display = 'none';
            restoreWhatsAppHistoryState();
            e.stopImmediatePropagation();
            notifyAndroidBackBridge();
            return;
        }
        const repM = document.getElementById('customerWorkspaceModal') || document.getElementById('customerDetailReportsModal');
        if (repM && repM.style.display === 'flex') {
            if (typeof window.closeCustomerReportsModal === 'function') window.closeCustomerReportsModal(true);
            else if (typeof window.closeCustomerWorkspaceModal === 'function') window.closeCustomerWorkspaceModal(true);
            else repM.style.display = 'none';
            restoreWhatsAppHistoryState();
            e.stopImmediatePropagation();
            notifyAndroidBackBridge();
            return;
        }
        const mp = document.getElementById('waMultiPdfModal');
        if (mp && mp.style.display === 'flex') {
            mp.style.display = 'none';
            restoreWhatsAppHistoryState();
            e.stopImmediatePropagation();
            return;
        }
        const lb = document.getElementById('waMediaLightbox');
        if (lb && lb.style.display === 'flex') {
            lb.style.display = 'none';
            restoreWhatsAppHistoryState();
            e.stopImmediatePropagation();
            return;
        }
        const fwd = document.getElementById('waForwardModal');
        if (fwd && fwd.style.display === 'flex') {
            fwd.style.display = 'none';
            restoreWhatsAppHistoryState();
            e.stopImmediatePropagation();
            return;
        }
        const info = document.getElementById('waMsgInfoModal');
        if (info && info.style.display === 'flex') {
            info.style.display = 'none';
            restoreWhatsAppHistoryState();
            e.stopImmediatePropagation();
            return;
        }
        const lnk = document.getElementById('waLinkPartyModal');
        if (lnk && lnk.style.display === 'flex') {
            lnk.style.display = 'none';
            restoreWhatsAppHistoryState();
            e.stopImmediatePropagation();
            return;
        }
        const cfg = document.getElementById('waBotSettingsModal');
        if (cfg && cfg.style.display === 'flex') {
            cfg.style.display = 'none';
            restoreWhatsAppHistoryState();
            e.stopImmediatePropagation();
            return;
        }

        // 2. Popping from Chat Thread -> Chat List
        if (state.activeChatId && state._pushedThreadHistory) {
            collapseThreadToList();
            e.stopImmediatePropagation();
            return;
        }

        // 3. Popping Chat List -> Close Inbox cleanly
        if (!e.state || e.state.modal !== 'whatsappInboxModal') {
            hideWhatsAppInboxVisualOnly();
            e.stopImmediatePropagation();
            return;
        }

        // Fallback close
        hideWhatsAppInboxVisualOnly();
        e.stopImmediatePropagation();
    }, true);

    window.handleWhatsAppInboxBack = function () {
        const repM = document.getElementById('customerWorkspaceModal') || document.getElementById('customerDetailReportsModal');
        if (repM && repM.style.display === 'flex') {
            if (typeof window.closeCustomerReportsModal === 'function') window.closeCustomerReportsModal(true);
            else if (typeof window.closeCustomerWorkspaceModal === 'function') window.closeCustomerWorkspaceModal(true);
            else repM.style.display = 'none';
            return true;
        }
        const lb = document.getElementById('waMediaLightbox');
        if (lb && lb.style.display === 'flex') { lb.style.display = 'none'; return true; }
        const mp = document.getElementById('waMultiPdfModal');
        if (mp && mp.style.display === 'flex') { mp.style.display = 'none'; return true; }
        const fwd = document.getElementById('waForwardModal');
        if (fwd && fwd.style.display === 'flex') { fwd.style.display = 'none'; return true; }
        const info = document.getElementById('waMsgInfoModal');
        if (info && info.style.display === 'flex') { info.style.display = 'none'; return true; }
        const lnk = document.getElementById('waLinkPartyModal');
        if (lnk && lnk.style.display === 'flex') { lnk.style.display = 'none'; return true; }
        const cfg = document.getElementById('waBotSettingsModal');
        if (cfg && cfg.style.display === 'flex') { cfg.style.display = 'none'; return true; }

        const modal = document.getElementById('whatsappInboxModal');
        if (!modal || modal.style.display !== 'flex') return false;
        if (state.activeChatId) {
            if (state._pushedThreadHistory) window.history.back();
            else collapseThreadToList();
            return true;
        }
        window.closeWhatsAppInbox();
        return true;
    };

    window.openWhatsAppInbox = async function () {
        if (!window.isSuperAdmin) {
            alert('WhatsApp Cloud Inbox is restricted to Super Admin during testing.');
            return;
        }
        const hm = document.getElementById('hdrMenu');
        if (hm) hm.style.display = 'none';
        ensureWhatsAppInboxModal();
        const modal = document.getElementById('whatsappInboxModal');
        modal.style.display = 'flex';
        state._pushedThreadHistory = false;
        if (!state._pushedInboxHistory) {
            try {
                history.pushState({ modal: 'whatsappInboxModal', waView: 'list' }, '', '#whatsappInbox');
                state._pushedInboxHistory = true;
            } catch (e) { }
        }
        updateResponsiveLayout();
        notifyAndroidBackBridge();
        loadGlobalBotConfig();
        startLiveSync();
    };

    window.closeWhatsAppInbox = function () {
        const stepsBack = (state._pushedThreadHistory ? 1 : 0) + (state._pushedInboxHistory ? 1 : 0);
        hideWhatsAppInboxVisualOnly();
        if (stepsBack > 0) {
            state._ignorePopCount += stepsBack;
            try { history.go(-stepsBack); } catch (e) { state._ignorePopCount = 0; }
        }
    };

    window.openWaSendPdfsForParty = function (partyCode, preselectType, overrideTarget) {
        if (!window.isSuperAdmin && !(typeof window.hasCRMAccess === 'function' && window.hasCRMAccess())) {
            alert('Only Staff / Super Admin can send WhatsApp PDFs.');
            return;
        }
        const custList = Array.isArray(window._compiledCustomersList) ? window._compiledCustomersList : [];
        const normCode = String(partyCode || '').trim().toUpperCase();
        const curCust = window._currentReportingCustomer && String(window._currentReportingCustomer.c || '').toUpperCase() === normCode
            ? window._currentReportingCustomer
            : custList.find(c => String(c.c || '').trim().toUpperCase() === normCode);

        const partyName = (overrideTarget && overrideTarget.partyName) || (curCust && (curCust.n || curCust.c)) || partyCode || 'Party';
        let phoneCandidates = [];
        if (typeof window.getPartyAllMasterPhones === 'function') {
            phoneCandidates = (window.getPartyAllMasterPhones(partyCode || partyName).phones || []).slice();
        }
        if (curCust) {
            const extra = Array.isArray(curCust.cleanPhones) && curCust.cleanPhones.length ? curCust.cleanPhones : (Array.isArray(curCust.phones) ? curCust.phones : (curCust.p ? [curCust.p] : []));
            extra.forEach(num => {
                const c = String(num || '').replace(/\D/g, '').slice(-10);
                if (c.length === 10 && !phoneCandidates.includes(c)) phoneCandidates.push(c);
            });
        }
        if (overrideTarget && overrideTarget.to) {
            const p10 = String(overrideTarget.to).replace(/\D/g, '').slice(-10);
            if (p10.length === 10 && !phoneCandidates.includes(p10)) phoneCandidates.unshift(p10);
        }

        let modal = document.getElementById('waMultiPdfModal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'waMultiPdfModal';
            modal.style.cssText = 'display:none; position:fixed; inset:0; background:rgba(15,23,42,0.58); z-index:10060; align-items:center; justify-content:center; padding:14px;';
            modal.innerHTML = `
                <div style="background:#fff; width:100%; max-width:410px; border-radius:14px; overflow:hidden; box-shadow:0 16px 36px rgba(0,0,0,0.32); display:flex; flex-direction:column;">
                    <div style="background:#075e54; color:#fff; padding:12px 14px; display:flex; align-items:center; justify-content:space-between;">
                        <div style="font-weight:700; font-size:14.5px;">📄 Send ERP Report PDF(s)</div>
                        <button type="button" id="waMultiPdfClose" style="background:transparent; color:#fff; border:none; font-size:21px; cursor:pointer; line-height:1;">&times;</button>
                    </div>
                    <div style="padding:14px; display:flex; flex-direction:column; gap:10px; font-size:13px; color:#1e293b;">
                        <div id="waMultiPdfPartyBox" style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; padding:8px 10px; font-weight:700; color:#0f172a;"></div>
                        <div>
                            <label style="font-size:11.5px; font-weight:700; color:#475569; display:block; margin-bottom:4px;">WhatsApp Number</label>
                            <div style="display:flex; gap:6px; align-items:center;">
                                <select id="waMultiPdfPhoneSelect" style="flex:1; padding:7px 8px; border:1px solid #cbd5e1; border-radius:6px; font-size:12.5px; background:#fff; display:none;"></select>
                                <input type="tel" id="waMultiPdfPhoneInput" placeholder="10-digit WhatsApp number" style="flex:1; padding:7px 10px; border:1px solid #cbd5e1; border-radius:6px; font-size:13px;">
                            </div>
                        </div>
                        <div>
                            <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:6px;">
                                <span style="font-size:11.5px; font-weight:700; color:#475569;">Select PDFs to Send Together</span>
                                <button type="button" id="waMultiPdfSelectAll" style="background:#eff6ff; color:#1d4ed8; border:1px solid #bfdbfe; border-radius:6px; padding:2px 8px; font-size:11px; font-weight:700; cursor:pointer;">Select All (4)</button>
                            </div>
                            <div style="display:flex; flex-direction:column; gap:6px;">
                                <label style="display:flex; align-items:center; gap:8px; padding:7px 10px; border:1px solid #e2e8f0; border-radius:8px; cursor:pointer; background:#fff;">
                                    <input type="checkbox" class="wa-pdf-chk" value="os" checked> <span>🧾 <b>Pending O/S Report PDF</b> <span style="font-size:11px; color:#64748b;">(+ Bank &amp; UPI QR)</span></span>
                                </label>
                                <label style="display:flex; align-items:center; gap:8px; padding:7px 10px; border:1px solid #e2e8f0; border-radius:8px; cursor:pointer; background:#fff;">
                                    <input type="checkbox" class="wa-pdf-chk" value="ledger" checked> <span>📒 <b>Ledger Statement PDF</b></span>
                                </label>
                                <label style="display:flex; align-items:center; gap:8px; padding:7px 10px; border:1px solid #e2e8f0; border-radius:8px; cursor:pointer; background:#fff;">
                                    <input type="checkbox" class="wa-pdf-chk" value="sales"> <span>📦 <b>Finish Sales Report PDF</b></span>
                                </label>
                                <label style="display:flex; align-items:center; gap:8px; padding:7px 10px; border:1px solid #e2e8f0; border-radius:8px; cursor:pointer; background:#fff;">
                                    <input type="checkbox" class="wa-pdf-chk" value="lr"> <span>🚚 <b>Transport &amp; LR Report PDF</b></span>
                                </label>
                            </div>
                        </div>
                        <div>
                            <label style="font-size:11.5px; font-weight:700; color:#475569; display:block; margin-bottom:4px;">Optional: Specific Bill No. PDF</label>
                            <input type="text" id="waMultiPdfBillInput" placeholder="e.g. 1045 or 1045, 1048 (leave blank if not needed)" style="width:100%; box-sizing:border-box; padding:7px 10px; border:1px solid #cbd5e1; border-radius:6px; font-size:12.5px;">
                        </div>
                        <div id="waMultiPdfStatus" style="font-size:11.5px; color:#64748b; display:none;"></div>
                        <button type="button" id="waMultiPdfSendBtn" style="background:#075e54; color:#fff; border:none; border-radius:8px; padding:10px 14px; font-size:13.5px; font-weight:700; cursor:pointer;">📤 Send Selected PDF(s) via WhatsApp</button>
                        <div style="display:flex; gap:6px; flex-wrap:wrap;">
                            <button type="button" onclick="var m=document.getElementById('waMultiPdfModal'); if(m) m.style.display='none'; if(typeof window.shareReportPDF==='function') window.shareReportPDF();" style="flex:1; background:#fdf2f8; color:#be185d; border:1px solid #fbcfe8; border-radius:8px; padding:8px 10px; font-size:11.5px; font-weight:700; cursor:pointer;">📱 Share / Download Active View PDF</button>
                            <button type="button" id="waMultiPdfOpenChatBtn" style="flex:1; background:#f0fdf4; color:#15803d; border:1px solid #bbf7d0; border-radius:8px; padding:8px 10px; font-size:11.5px; font-weight:700; cursor:pointer;">💬 Open WhatsApp Chat</button>
                        </div>
                    </div>
                </div>
            `;
            document.body.appendChild(modal);
            modal.onclick = (e) => { if (e.target === modal || e.target.id === 'waMultiPdfClose') modal.style.display = 'none'; };
            document.getElementById('waMultiPdfSelectAll').onclick = () => {
                const chks = Array.from(document.querySelectorAll('#waMultiPdfModal .wa-pdf-chk'));
                const allChecked = chks.every(c => c.checked);
                chks.forEach(c => { c.checked = !allChecked; });
            };
            const openChatBtn = document.getElementById('waMultiPdfOpenChatBtn');
            if (openChatBtn) {
                openChatBtn.onclick = () => {
                    const sel = document.getElementById('waMultiPdfPhoneSelect');
                    const inp = document.getElementById('waMultiPdfPhoneInput');
                    const raw = (sel && sel.style.display !== 'none' && sel.value !== '__custom__') ? sel.value : (inp ? inp.value : '');
                    const p10 = String(raw || '').replace(/\D/g, '').slice(-10);
                    if (p10.length !== 10) {
                        alert('Please select or enter a valid 10-digit WhatsApp number.');
                        return;
                    }
                    window.open('https://wa.me/91' + encodeURIComponent(p10), '_blank');
                };
            }
        }

        modal.dataset.partyCode = partyCode || '';
        modal.dataset.partyName = partyName;
        modal.dataset.bsuid = (overrideTarget && overrideTarget.bsuid) || '';
        document.getElementById('waMultiPdfPartyBox').textContent = `${partyName}${partyCode && partyCode !== partyName ? ' (' + partyCode + ')' : ''}`;

        const phSel = document.getElementById('waMultiPdfPhoneSelect');
        const phInp = document.getElementById('waMultiPdfPhoneInput');
        if (phoneCandidates.length > 1) {
            phSel.innerHTML = phoneCandidates.map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join('') + '<option value="__custom__">Other number...</option>';
            phSel.style.display = 'block';
            phInp.value = phoneCandidates[0];
            phInp.style.display = 'none';
            phSel.onchange = () => {
                if (phSel.value === '__custom__') {
                    phInp.style.display = 'block';
                    phInp.value = '';
                    phInp.focus();
                } else {
                    phInp.style.display = 'none';
                    phInp.value = phSel.value;
                }
            };
        } else {
            phSel.style.display = 'none';
            phInp.style.display = 'block';
            phInp.value = phoneCandidates[0] || '';
        }

        const chks = Array.from(document.querySelectorAll('#waMultiPdfModal .wa-pdf-chk'));
        chks.forEach(c => {
            if (preselectType) c.checked = (c.value === preselectType);
            else c.checked = (c.value === 'os' || c.value === 'ledger');
        });
        document.getElementById('waMultiPdfBillInput').value = '';
        const statusEl = document.getElementById('waMultiPdfStatus');
        statusEl.style.display = 'none';
        statusEl.textContent = '';

        const sendBtn = document.getElementById('waMultiPdfSendBtn');
        sendBtn.disabled = false;
        sendBtn.textContent = '📤 Send Selected PDF(s) via WhatsApp';
        sendBtn.onclick = async () => {
            const pTarget = (phSel.style.display !== 'none' && phSel.value !== '__custom__') ? phSel.value : phInp.value;
            const digits = String(pTarget || '').replace(/\D/g, '');
            const bsuidVal = modal.dataset.bsuid || '';
            if (digits.length < 10 && !bsuidVal) {
                alert('Please enter a valid 10-digit WhatsApp number.');
                return;
            }
            const reportTypes = Array.from(document.querySelectorAll('#waMultiPdfModal .wa-pdf-chk:checked')).map(c => c.value);
            const billNo = String(document.getElementById('waMultiPdfBillInput').value || '').trim();
            if (billNo) reportTypes.push('bill');
            if (reportTypes.length === 0) {
                alert('Please select at least 1 report PDF or enter a Bill No.');
                return;
            }

            sendBtn.disabled = true;
            sendBtn.textContent = `⏳ Sending ${reportTypes.length} PDF(s)...`;
            statusEl.style.display = 'block';
            statusEl.style.color = '#0369a1';
            statusEl.textContent = 'Generating Portrait PDFs with HDFC Bank & UPI QR and sending via WhatsApp...';

            try {
                const token = await getAuthToken();
                if (!token) throw new Error('Not authenticated. Please sign in again.');
                const actorName = (typeof window.getStaffActorInfo === 'function') ? String((window.getStaffActorInfo() || {}).name || '').trim() : '';
                const staffName = actorName || String((window.firebase && firebase.auth && firebase.auth().currentUser && (firebase.auth().currentUser.displayName || firebase.auth().currentUser.phoneNumber)) || 'Staff').trim();
                const res = await fetch(WA_SEND_URL, {
                    method: 'POST',
                    headers: {
                        Authorization: `Bearer ${token}`,
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({
                        action: 'send_erp_pdfs',
                        to: digits.length === 10 ? ('91' + digits) : digits,
                        bsuid: bsuidVal,
                        partyCode: modal.dataset.partyCode,
                        partyName: modal.dataset.partyName,
                        reportTypes,
                        billNo,
                        staffName
                    })
                });
                const json = await res.json().catch(() => ({}));
                if (!res.ok || !json.success) {
                    throw new Error(json.error || `Send failed (${res.status})`);
                }
                const missArr = Array.isArray(json.missingBills) ? json.missingBills : [];
                if (missArr.length > 0) {
                    statusEl.style.color = '#b45309';
                    statusEl.textContent = `⚠️ Sent ${json.sentCount || 0} PDF(s). Not found Bill No(s): ${missArr.join(', ')}`;
                    sendBtn.disabled = false;
                    sendBtn.textContent = '📤 Send Selected PDF(s) via WhatsApp';
                } else {
                    statusEl.style.color = '#15803d';
                    statusEl.textContent = `✅ Sent ${json.sentCount || reportTypes.length} PDF(s) cleanly to WhatsApp!`;
                    setTimeout(() => { modal.style.display = 'none'; }, 1100);
                }
            } catch (err) {
                if (typeof window.logAppError === 'function') window.logAppError('WhatsApp Inbox Error', 'Send ERP PDF: ' + err.message);
                statusEl.style.color = '#dc2626';
                statusEl.textContent = '❌ ' + err.message;
                sendBtn.disabled = false;
                sendBtn.textContent = '📤 Retry Send Selected PDF(s)';
            }
        };

        modal.style.display = 'flex';
    };

    // Keep Super Admin button visibility synced without modifying app.js
    const origSyncAdminUI = window.syncAdminUI;
    if (typeof origSyncAdminUI === 'function') {
        window.syncAdminUI = function () {
            try { origSyncAdminUI.apply(this, arguments); } finally { syncSuperAdminWhatsAppVisibility(); }
        };
    }
    syncSuperAdminWhatsAppVisibility();
    setInterval(syncSuperAdminWhatsAppVisibility, 2000);
})();
