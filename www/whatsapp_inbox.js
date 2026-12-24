// ===================================================================
// 💬 META WHATSAPP CLOUD API INBOX (SUPER ADMIN ONLY)
// Reads WhatsAppChats/{chatId} & /messages, sends via whatsappSend.
// Does NOT touch existing 11za functionality or store any Meta tokens.
// ===================================================================
(function () {
    const FS_BASE = 'https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents';
    const WA_SEND_URL = 'https://asia-south1-durga-sarees.cloudfunctions.net/whatsappSend';

    const state = {
        chats: [],
        activeChatId: null,
        messages: [],
        pollTimer: null,
        loadingChats: false,
        sending: false,
        showTemplateBar: false,
        showNewChatBar: false,
        searchQuery: ''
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

    function ensureWhatsAppInboxModal() {
        if (document.getElementById('whatsappInboxModal')) return;
        const modal = document.createElement('div');
        modal.id = 'whatsappInboxModal';
        modal.style.cssText = 'display:none; position:fixed; inset:0; background:#f0f2f5; z-index:10050; flex-direction:column; font-family:inherit;';
        modal.innerHTML = `
            <div style="display:flex; align-items:center; justify-content:space-between; background:#075e54; color:#fff; padding:10px 14px; padding-top:calc(10px + env(safe-area-inset-top)); box-shadow:0 2px 6px rgba(0,0,0,0.18); flex-shrink:0;">
                <div style="display:flex; align-items:center; gap:8px; min-width:0;">
                    <i class="fab fa-whatsapp" style="font-size:22px; color:#25d366;"></i>
                    <div style="min-width:0;">
                        <div style="font-size:15px; font-weight:700; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">WhatsApp Cloud Inbox</div>
                        <div style="font-size:10.5px; opacity:0.88;">Super Admin • Meta API v25.0 (Test / Live)</div>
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
                <button type="button" id="waBtnBackList" style="background:#fff; border:1px solid #cbd5e1; border-radius:6px; padding:4px 8px; font-size:13px; cursor:pointer; display:${window.innerWidth < 720 ? 'inline-block' : 'none'};">←</button>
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
                updateResponsiveLayout();
                renderChatList();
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
            return `
                <div style="display:flex; justify-content:${align};">
                    <div style="max-width:82%; background:${bg}; padding:7px 10px; border-radius:8px; box-shadow:0 1px 1.5px rgba(0,0,0,0.1); font-size:13.5px; color:#111827; word-break:break-word;">
                        <div style="white-space:pre-wrap;">${esc(m.text || m.body || '')}</div>
                        ${errNote}
                        <div style="font-size:10px; color:#64748b; text-align:right; margin-top:3px;">${metaLine}${isOut ? statusTickHtml(m.status) : ''}</div>
                    </div>
                </div>
            `;
        }).join('');
        msgBox.scrollTop = msgBox.scrollHeight;
    }

    async function selectChat(chatId) {
        if (!chatId) return;
        state.activeChatId = chatId;
        state.messages = [];
        updateResponsiveLayout();
        renderChatList();
        renderThread();
        await fetchThreadMessages(chatId, true);
    }

    async function sendReply(mode) {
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

        const payload = {
            to: chat.waId || chat.phone10 || chat._id,
            partyCode: chat.partyCode || '',
            partyName: chat.partyName || ''
        };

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
        } else {
            const inp = document.getElementById('waReplyInput');
            const text = String(inp && inp.value || '').trim();
            if (!text) return;
            payload.type = 'text';
            payload.text = text;
        }

        state.sending = true;
        const btn = document.getElementById(mode === 'template' ? 'waBtnSendTemplate' : 'waBtnSendReply');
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
