// ===================================================================
// 💬 META WHATSAPP CLOUD API INBOX (SUPER ADMIN ONLY)
// Reads WhatsAppChats/{chatId} & /messages, sends via whatsappSend,
// fetches inbound Meta media securely via whatsappMedia.
// Does NOT touch existing 11za functionality or store any Meta tokens.
// ===================================================================
(function () {
    const FS_BASE = 'https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents';
    const STORAGE_BUCKET = 'durga-sarees.firebasestorage.app';
    const WA_SEND_URL = 'https://asia-south1-durga-sarees.cloudfunctions.net/whatsappSend';
    const WA_MEDIA_URL = 'https://asia-south1-durga-sarees.cloudfunctions.net/whatsappMedia';

    const state = {
        chats: [],
        activeChatId: null,
        messages: [],
        pollTimer: null,
        loadingChats: false,
        sending: false,
        showTemplateBar: false,
        showNewChatBar: false,
        searchQuery: '',
        mediaBlobCache: new Map(), // mediaId -> { url, mimeType }
        mediaLoadingSet: new Set()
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
            const out = {};
            Object.entries(v.mapValue.fields || {}).forEach(([k, val]) => { out[k] = decodeFsVal(val); });
            return out;
        }
        return null;
    }

    function decodeFsDoc(doc) {
        const out = { _id: doc && doc.name ? doc.name.split('/').pop() : '' };
        Object.entries((doc && doc.fields) || {}).forEach(([k, v]) => { out[k] = decodeFsVal(v); });
        return out;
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

    function formatIstShort(msOrIso) {
        if (!msOrIso) return '';
        const d = new Date(msOrIso);
        if (isNaN(d.getTime())) return '';
        const now = new Date();
        const sameDay = d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' }) === now.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' });
        if (sameDay) {
            return d.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true });
        }
        return d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short' });
    }

    function statusTickHtml(status) {
        const st = String(status || '').toLowerCase();
        if (st === 'read') return '<span style="color:#38bdf8;font-weight:bold;margin-left:4px;" title="Read">✓✓</span>';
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
            lb.style.cssText = 'display:none; position:fixed; inset:0; background:rgba(0,0,0,0.92); z-index:10060; flex-direction:column; align-items:center; justify-content:center; padding:16px;';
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

    function ensureWhatsAppInboxModal() {
        if (document.getElementById('whatsappInboxModal')) return;
        const modal = document.createElement('div');
        modal.id = 'whatsappInboxModal';
        modal.className = 'action-modal';
        modal.style.cssText = 'display:none; position:fixed; inset:0; background:#f0f2f5; z-index:9995; flex-direction:column; font-family:inherit;';
        modal.innerHTML = `
            <div style="display:flex; align-items:center; justify-content:space-between; background:#075e54; color:#fff; padding:10px 14px; padding-top:calc(10px + env(safe-area-inset-top)); box-shadow:0 2px 6px rgba(0,0,0,0.18); flex-shrink:0;">
                <div style="display:flex; align-items:center; gap:8px; min-width:0;">
                    <i class="fab fa-whatsapp" style="font-size:22px; color:#25d366;"></i>
                    <div style="min-width:0;">
                        <div style="font-size:15px; font-weight:700; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">WhatsApp Cloud Inbox</div>
                        <div style="font-size:10.5px; opacity:0.88;">Super Admin • Meta API v25.0</div>
                    </div>
                </div>
                <div style="display:flex; align-items:center; gap:8px;">
                    <button type="button" id="waBtnNewChat" style="background:rgba(255,255,255,0.16); color:#fff; border:none; border-radius:6px; padding:5px 9px; font-size:12px; font-weight:600; cursor:pointer;">+ New</button>
                    <button type="button" id="waBtnRefresh" style="background:rgba(255,255,255,0.16); color:#fff; border:none; border-radius:6px; padding:5px 9px; font-size:12px; cursor:pointer;" title="Refresh"><i class="fas fa-sync-alt"></i></button>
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
                        <div style="display:flex; flex-wrap:wrap; gap:6px; align-items:center;">
                            <input type="text" id="waTemplateNameInput" value="hello_world" placeholder="Template name (e.g. hello_world)" style="flex:1; min-width:130px; padding:6px 8px; border:1px solid #cbd5e1; border-radius:6px; font-size:12.5px;">
                            <input type="text" id="waTemplateLangInput" value="en_US" placeholder="Lang (en_US / en)" style="width:82px; padding:6px 8px; border:1px solid #cbd5e1; border-radius:6px; font-size:12.5px;">
                            <input type="text" id="waTemplateParamsInput" placeholder="Params separated by | (optional)" style="flex:1.2; min-width:150px; padding:6px 8px; border:1px solid #cbd5e1; border-radius:6px; font-size:12.5px;">
                            <button type="button" id="waBtnSendTemplate" style="background:#075e54; color:#fff; border:none; border-radius:6px; padding:6px 12px; font-size:12.5px; font-weight:600; cursor:pointer;">Send Template</button>
                        </div>
                    </div>
                    <div style="background:#f8fafc; border-top:1px solid #e2e8f0; padding:5px 10px; display:flex; align-items:center; gap:6px; flex-wrap:wrap; flex-shrink:0;">
                        <button type="button" id="waBtnAttachMedia" style="background:#fff; color:#0f172a; border:1px solid #cbd5e1; border-radius:14px; padding:4px 10px; font-size:11.5px; font-weight:600; cursor:pointer;">📎 Attach PDF / Image</button>
                        <button type="button" id="waBtnOsSummary" style="background:#fff; color:#0369a1; border:1px solid #bae6fd; border-radius:14px; padding:4px 10px; font-size:11.5px; font-weight:600; cursor:pointer;">🧾 Send O/S Summary</button>
                        <input type="file" id="waFileInput" accept="image/*,application/pdf,.pdf" style="display:none;">
                    </div>
                    <div style="background:#f0f2f5; border-top:1px solid #d1d5db; padding:8px 10px; padding-bottom:calc(8px + env(safe-area-inset-bottom)); display:flex; align-items:center; gap:6px; flex-shrink:0;">
                        <button type="button" id="waBtnToggleTpl" style="background:#fff; color:#334155; border:1px solid #cbd5e1; border-radius:20px; padding:7px 10px; font-size:12px; font-weight:600; cursor:pointer;" title="Send Template">📋</button>
                        <input type="text" id="waReplyInput" placeholder="Type WhatsApp message (within 24h window)..." style="flex:1; padding:9px 12px; border:1px solid #cbd5e1; border-radius:20px; font-size:13.5px; background:#fff; outline:none;">
                        <button type="button" id="waBtnSendReply" style="background:#075e54; color:#fff; border:none; border-radius:20px; padding:9px 16px; font-size:13px; font-weight:700; cursor:pointer;">Send</button>
                    </div>
                </div>
            </div>
        `;
        document.body.appendChild(modal);

        document.getElementById('waBtnClose').onclick = window.closeWhatsAppInbox;
        document.getElementById('waBtnRefresh').onclick = () => refreshAll(true);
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
        };
        document.getElementById('waBtnAttachMedia').onclick = () => {
            const fi = document.getElementById('waFileInput');
            if (fi) { fi.value = ''; fi.click(); }
        };
        document.getElementById('waFileInput').onchange = handleMediaFilePicked;
        document.getElementById('waBtnOsSummary').onclick = prefillOsSummaryMessage;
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

    async function fetchChats() {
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
        } finally {
            state.loadingChats = false;
            renderChatList();
        }
    }

    async function fetchThreadMessages(chatId, clearUnread) {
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
            if (Array.isArray(data)) {
                state.messages = data.filter(r => r && r.document).map(r => decodeFsDoc(r.document));
                renderThread();
            }
            if (clearUnread) {
                const active = state.chats.find(c => c._id === chatId);
                if (active && Number(active.unreadCount || 0) > 0) {
                    active.unreadCount = 0;
                    renderChatList();
                    fetch(`${FS_BASE}/WhatsAppChats/${encodeURIComponent(chatId)}?updateMask.fieldPaths=unreadCount`, {
                        method: 'PATCH',
                        headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' },
                        body: JSON.stringify({ fields: { unreadCount: { integerValue: '0' } } })
                    }).catch(() => {});
                }
            }
        } catch (err) {
            console.warn('WhatsApp messages fetch failed:', err.message);
        }
    }

    async function fetchAuthenticatedMediaBlob(mediaId, fallbackMime) {
        if (state.mediaBlobCache.has(mediaId)) {
            return state.mediaBlobCache.get(mediaId);
        }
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

    async function hydrateInboundMediaInThread() {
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
                if (holder.isConnected) {
                    holder.innerHTML = '<div style="font-size:11.5px; color:#b91c1c;">⚠ Image expired or unavailable</div>';
                }
            });
        }

        const docButtons = msgBox.querySelectorAll('[data-wa-doc-media-id]');
        docButtons.forEach(btn => {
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
                    if (entry.mimeType.startsWith('image/')) {
                        previewImageLightbox(entry.url, fname);
                    } else {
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
        if (m.direction === 'inbound' && m.mediaId) {
            if (type === 'image' || type === 'sticker') {
                return `<div data-wa-img-media-id="${esc(m.mediaId)}" data-wa-caption="${esc(m.text || '')}" style="margin-bottom:4px; min-width:140px; min-height:48px; background:#f1f5f9; border-radius:6px; padding:8px; font-size:12px; color:#475569; display:flex; align-items:center; justify-content:center;">🖼️ Loading photo...</div>`;
            }
            const label = m.filename || (type.charAt(0).toUpperCase() + type.slice(1));
            return `<div style="margin-bottom:4px;"><button type="button" data-wa-doc-media-id="${esc(m.mediaId)}" data-wa-filename="${esc(m.filename || 'media')}" data-wa-mime="${esc(m.mimeType || '')}" style="background:#eff6ff; color:#1d4ed8; border:1px solid #bfdbfe; border-radius:6px; padding:6px 10px; font-size:12px; font-weight:600; cursor:pointer;">📄 View ${esc(label)}</button></div>`;
        }
        if (m.mediaUrl && type === 'image') {
            return `<div style="margin-bottom:4px;"><img src="${esc(m.mediaUrl)}" onclick="event.stopPropagation()" class="wa-out-img" style="max-width:220px; max-height:240px; border-radius:6px; display:block; cursor:pointer; object-fit:cover;"></div>`;
        }
        if (m.documentUrl) {
            const label = m.filename || 'Document.pdf';
            return `<div style="margin-bottom:4px;"><a href="${esc(m.documentUrl)}" target="_blank" rel="noopener" style="display:inline-block; background:#fff; color:#0f766e; border:1px solid #99f6e4; border-radius:6px; padding:5px 9px; font-size:12px; font-weight:600; text-decoration:none;">📄 ${esc(label)}</a></div>`;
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
        const winOpen = chat.lastInboundMs && (Date.now() - Number(chat.lastInboundMs)) < 86400000;
        const winBadge = winOpen
            ? '<span style="background:#dcfce7; color:#166534; padding:2px 7px; border-radius:999px; font-size:10.5px; font-weight:700;">24h Open</span>'
            : '<span style="background:#fef3c7; color:#92400e; padding:2px 7px; border-radius:999px; font-size:10.5px; font-weight:700;">Template Needed</span>';

        header.innerHTML = `
            <div style="display:flex; align-items:center; gap:8px; min-width:0;">
                <button type="button" id="waBtnBackList" style="background:#fff; border:1px solid #cbd5e1; border-radius:6px; padding:4px 8px; font-size:13px; cursor:pointer;">←</button>
                <div style="min-width:0;">
                    <div style="font-weight:700; font-size:14px; color:#0f172a; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${esc(title)}</div>
                    <div style="font-size:11px; color:#475569; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${chat.profileName ? esc(chat.profileName) + ' • ' : ''}+${esc(chat.waId || chat.phone10 || chat._id)} ${winBadge}</div>
                </div>
            </div>
            <div style="display:flex; align-items:center; gap:6px; flex-shrink:0;">
                ${chat.partyCode ? `<button type="button" id="waBtnViewPartyReport" style="background:#0284c7; color:#fff; border:none; border-radius:6px; padding:5px 9px; font-size:11.5px; font-weight:600; cursor:pointer;">📊 Report</button>` : ''}
            </div>
        `;

        const backBtn = document.getElementById('waBtnBackList');
        if (backBtn) {
            backBtn.onclick = () => {
                state.activeChatId = null;
                state.messages = [];
                updateResponsiveLayout();
                renderChatList();
                notifyAndroidBackBridge();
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

        if (state.messages.length === 0) {
            msgBox.innerHTML = '<div style="margin:auto; background:#fff; padding:10px 14px; border-radius:8px; font-size:12.5px; color:#64748b; box-shadow:0 1px 2px rgba(0,0,0,0.06);">No messages loaded yet.</div>';
            return;
        }

        msgBox.innerHTML = state.messages.map(m => {
            const isOut = m.direction === 'outbound';
            const align = isOut ? 'flex-end' : 'flex-start';
            const bg = isOut ? '#dcf8c6' : '#ffffff';
            const metaLine = `${isOut && m.staffName ? esc(m.staffName) + ' • ' : ''}${esc(formatIstShort(m.timestampMs || m.timestamp))}`;
            const errNote = m.status === 'failed' && m.errorMessage ? `<div style="font-size:11px;color:#b91c1c;margin-top:3px;">${esc(m.errorMessage)}</div>` : '';
            const mediaHtml = renderBubbleMedia(m);
            const txtVal = String(m.text || m.body || '');
            const hideFallbackPlaceholder = (m.mediaId || m.mediaUrl || m.documentUrl) && /^\[(Image|Sticker|Document.*|Video|Audio)\]$/i.test(txtVal.trim());
            return `
                <div style="display:flex; justify-content:${align};">
                    <div style="max-width:82%; background:${bg}; padding:7px 10px; border-radius:8px; box-shadow:0 1px 1.5px rgba(0,0,0,0.1); font-size:13.5px; color:#111827; word-break:break-word;">
                        ${mediaHtml}
                        ${hideFallbackPlaceholder ? '' : `<div style="white-space:pre-wrap;">${esc(txtVal)}</div>`}
                        ${errNote}
                        <div style="font-size:10px; color:#64748b; text-align:right; margin-top:3px;">${metaLine}${isOut ? statusTickHtml(m.status) : ''}</div>
                    </div>
                </div>
            `;
        }).join('');

        msgBox.querySelectorAll('.wa-out-img').forEach(img => {
            img.onclick = () => previewImageLightbox(img.src, '');
        });
        hydrateInboundMediaInThread();
        msgBox.scrollTop = msgBox.scrollHeight;
    }

    async function selectChat(chatId) {
        if (!chatId) return;
        state.activeChatId = chatId;
        state.messages = [];
        updateResponsiveLayout();
        renderChatList();
        renderThread();
        notifyAndroidBackBridge();
        await fetchThreadMessages(chatId, true);
    }

    async function handleMediaFilePicked(e) {
        const file = e && e.target && e.target.files && e.target.files[0];
        if (!file) return;
        if (!state.activeChatId) {
            alert('Please select a chat first.');
            return;
        }
        if (file.size > 15 * 1024 * 1024) {
            alert('File too large (max 15 MB for WhatsApp upload).');
            return;
        }

        const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');
        const isImg = String(file.type || '').startsWith('image/');
        if (!isPdf && !isImg) {
            alert('Please select an image or PDF file.');
            return;
        }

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
            if (!upRes.ok) {
                throw new Error((upJson && upJson.error && upJson.error.message) || `Storage HTTP ${upRes.status}`);
            }
            const encPath = storagePath.split('/').map(encodeURIComponent).join('%2F');
            const dlTok = upJson.downloadTokens ? String(upJson.downloadTokens).split(',')[0].trim() : '';
            const publicUrl = `https://firebasestorage.googleapis.com/v0/b/${STORAGE_BUCKET}/o/${encPath}?alt=media${dlTok ? '&token=' + encodeURIComponent(dlTok) : ''}`;

            const captionInp = document.getElementById('waReplyInput');
            const caption = String(captionInp && captionInp.value || '').trim();
            if (isPdf) {
                await sendReply('document', { documentUrl: publicUrl, filename: safeName, caption });
            } else {
                await sendReply('image', { imageUrl: publicUrl, caption });
            }
        } catch (err) {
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
            const codeKey = String(chat.partyCode).trim().toUpperCase();
            const docId = typeof window.sanitizeDocId === 'function'
                ? window.sanitizeDocId(codeKey)
                : codeKey.replace(/[/.#$[\]\s]+/g, '_');

            let party = Array.isArray(window._compiledCustomersList)
                ? window._compiledCustomersList.find(c => String(c.c || c.code || '').trim().toUpperCase() === codeKey)
                : null;

            const tok = await getAuthToken();
            const hdrs = tok ? { Authorization: `Bearer ${tok}` } : {};

            let repDoc = window._accountingReportsCache && window._accountingReportsCache[docId];
            if (!repDoc && tok) {
                const r = await fetch(`${FS_BASE}/AccountingReports/${encodeURIComponent(docId)}`, { headers: hdrs });
                if (r.ok) {
                    const j = await r.json();
                    repDoc = {};
                    Object.entries(j.fields || {}).forEach(([k, v]) => { repDoc[k] = decodeFsVal(v); });
                }
            }
            if (!party && tok) {
                const cr = await fetch(`${FS_BASE}/AccountingCustomers/${encodeURIComponent(docId)}`, { headers: hdrs });
                if (cr.ok) {
                    const cj = await cr.json();
                    party = {};
                    Object.entries(cj.fields || {}).forEach(([k, v]) => { party[k] = decodeFsVal(v); });
                }
            }

            const osList = Array.isArray(repDoc && repDoc.outstanding) ? repDoc.outstanding : [];
            const osTotalFromBills = osList.reduce((sum, o) => sum + (Number(o.pamt || o[6] || 0) || 0), 0);
            const ledBal = party ? (Number(party.b || 0) || 0) : 0;
            const amt = osList.length > 0 ? osTotalFromBills : ledBal;
            const partyTitle = (party && (party.n || party.name)) || chat.partyName || codeKey;

            let maxDays = 0;
            osList.forEach(o => {
                const d = typeof window.computeLiveOverdueDays === 'function'
                    ? window.computeLiveOverdueDays(o)
                    : (o.dt ? Math.max(0, Math.floor((Date.now() - new Date(o.dt).getTime()) / 86400000)) : (Number(o.du) || 0));
                if (d > maxDays) maxDays = d;
            });

            let msg;
            if (osList.length > 0 && amt > 0) {
                const topBills = osList.slice(0, 3).map(o => {
                    const bno = o.bl || o[0] || '';
                    const bamt = Math.round(Number(o.pamt || o[6] || 0) || 0).toLocaleString('en-IN');
                    const days = typeof window.computeLiveOverdueDays === 'function'
                        ? window.computeLiveOverdueDays(o)
                        : (o.dt ? Math.max(0, Math.floor((Date.now() - new Date(o.dt).getTime()) / 86400000)) : (Number(o.du) || 0));
                    return `• Bill ${bno}: ₹${bamt} (${days}d)`;
                }).join(' | ');
                msg = `Namaste ${partyTitle}, pending O/S balance is ₹${Math.round(amt).toLocaleString('en-IN')} across ${osList.length} bill(s) (max ${maxDays} days overdue). ${topBills}${osList.length > 3 ? ` (+${osList.length - 3} more)` : ''}. Kindly arrange payment at the earliest. - Durga Sarees`;
            } else if (amt > 0) {
                msg = `Namaste ${partyTitle}, your current closing balance with Durga Sarees is ₹${Math.round(amt).toLocaleString('en-IN')} ${party && party.d ? party.d : 'Dr'}. Kindly confirm once remitted. - Durga Sarees`;
            } else {
                msg = `Namaste ${partyTitle}, your outstanding balance with Durga Sarees is currently ₹0 (Clear). Thank you for your continued business! - Durga Sarees`;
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

    async function sendReply(mode, extraPayload) {
        if (state.sending) return;
        const chat = state.chats.find(c => c._id === state.activeChatId) || { _id: state.activeChatId, phone10: state.activeChatId };
        if (!chat || !chat._id) {
            alert('Please open or select a chat first.');
            return;
        }
        const tok = await getAuthToken();
        if (!tok) {
            alert('Authentication required. Please reload and sign in again.');
            return;
        }

        const payload = Object.assign({
            to: chat.waId || chat.phone10 || chat._id,
            partyCode: chat.partyCode || '',
            partyName: chat.partyName || ''
        }, extraPayload || {});

        if (mode === 'template') {
            const tplName = String(document.getElementById('waTemplateNameInput').value || '').trim();
            const tplLang = String(document.getElementById('waTemplateLangInput').value || 'en_US').trim();
            const rawParams = String(document.getElementById('waTemplateParamsInput').value || '').trim();
            if (!tplName) {
                alert('Enter a template name.');
                return;
            }
            payload.type = 'template';
            payload.templateName = tplName;
            payload.languageCode = tplLang || 'en_US';
            if (rawParams) {
                payload.bodyParams = rawParams.split('|').map(s => s.trim());
            }
        } else if (mode === 'image' || mode === 'document') {
            payload.type = mode;
        } else {
            const inp = document.getElementById('waReplyInput');
            const text = String(inp && inp.value || '').trim();
            if (!text) return;
            payload.type = 'text';
            payload.text = text;
        }

        state.sending = true;
        const btnId = mode === 'template' ? 'waBtnSendTemplate' : 'waBtnSendReply';
        const btn = document.getElementById(btnId);
        const oldLabel = btn ? btn.textContent : '';
        if (btn) { btn.disabled = true; btn.textContent = 'Sending...'; }

        try {
            const res = await fetch(WA_SEND_URL, {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${tok}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify(payload)
            });
            const json = await res.json().catch(() => ({}));
            if (!res.ok || !json.success) {
                alert('WhatsApp Send Failed: ' + (json.error || `HTTP ${res.status}`));
                return;
            }
            if (mode !== 'template') {
                const inp = document.getElementById('waReplyInput');
                if (inp) inp.value = '';
            }
            await Promise.all([fetchChats(), fetchThreadMessages(state.activeChatId, false)]);
        } catch (err) {
            alert('WhatsApp Send Error: ' + err.message);
        } finally {
            state.sending = false;
            if (btn) { btn.disabled = false; btn.textContent = oldLabel; }
        }
    }

    async function openChatByPhoneInput(sendHelloWorld) {
        const inp = document.getElementById('waNewPhoneInput');
        const digits = String(inp && inp.value || '').replace(/\D/g, '');
        const phone10 = digits.length >= 10 ? digits.slice(-10) : digits;
        if (!phone10 || phone10.length < 10) {
            alert('Enter a valid 10-digit mobile number.');
            return;
        }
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
            document.getElementById('waTemplateNameInput').value = 'hello_world';
            document.getElementById('waTemplateLangInput').value = 'en_US';
            document.getElementById('waTemplateParamsInput').value = '';
            await sendReply('template');
        }
    }

    async function refreshAll(manual) {
        await fetchChats();
        if (state.activeChatId) {
            await fetchThreadMessages(state.activeChatId, manual);
        } else if (window.innerWidth >= 720 && state.chats.length > 0) {
            await selectChat(state.chats[0]._id);
        }
    }

    window.handleWhatsAppInboxBack = function () {
        const lb = document.getElementById('waMediaLightbox');
        if (lb && lb.style.display === 'flex') {
            lb.style.display = 'none';
            return true;
        }
        const modal = document.getElementById('whatsappInboxModal');
        if (!modal || modal.style.display !== 'flex') return false;
        if (state.activeChatId) {
            state.activeChatId = null;
            state.messages = [];
            updateResponsiveLayout();
            renderChatList();
            notifyAndroidBackBridge();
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
        updateResponsiveLayout();
        notifyAndroidBackBridge();
        await refreshAll(true);
        if (state.pollTimer) clearInterval(state.pollTimer);
        state.pollTimer = setInterval(() => {
            if (modal.style.display === 'flex' && window.isSuperAdmin) {
                fetchChats();
                if (state.activeChatId) fetchThreadMessages(state.activeChatId, true);
            }
        }, 5000);
    };

    window.closeWhatsAppInbox = function () {
        const modal = document.getElementById('whatsappInboxModal');
        if (modal) modal.style.display = 'none';
        if (state.pollTimer) {
            clearInterval(state.pollTimer);
            state.pollTimer = null;
        }
        notifyAndroidBackBridge();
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
