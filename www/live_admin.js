window.openLiveAdmin = function () {
    if (!window.isSuperAdmin && !window.isAdmin && !window.isAdminMode) {
        alert("🔒 Access Denied: Live Customers is restricted to Administrators.");
        return;
    }
    openModal('adminLiveModal');
    window._liveAdminShowAll = false;
    var contentEl = document.getElementById('adminLiveContent');
    contentEl.innerHTML = window._liveAdminLastHtml || '<div style="text-align:center; color:#666; padding:20px;">Fetching live activity...</div>';

    if (window.liveAdminInterval) clearInterval(window.liveAdminInterval);

    if ((!window._compiledCustomersList || !window._compiledCustomersList.length) && typeof window.loadAccountingDirectoryData === 'function') {
        window.loadAccountingDirectoryData(false).then(function () {
            if (typeof window.refreshLiveApprovalBoxes === 'function') {
                window.refreshLiveApprovalBoxes();
            }
        }).catch(function () { });
    }

    function parseFirestoreRest(fields) {
        if (!fields) return {};
        let result = {};
        for (let key in fields) {
            let type = Object.keys(fields[key])[0];
            let val = fields[key][type];
            if (type === 'timestampValue') {
                result[key] = { toDate: () => new Date(val) };
            } else if (type === 'integerValue') {
                result[key] = parseInt(val, 10);
            } else if (type === 'doubleValue') {
                result[key] = parseFloat(val);
            } else if (type === 'mapValue') {
                result[key] = parseFirestoreRest(val.fields || {});
            } else if (type === 'arrayValue') {
                result[key] = (val.values || []).map(v => {
                    let vType = Object.keys(v)[0];
                    if (vType === 'mapValue') return parseFirestoreRest(v[vType].fields || {});
                    if (vType === 'stringValue') return v[vType];
                    if (vType === 'integerValue') return parseInt(v[vType], 10);
                    return v[vType];
                });
            } else {
                result[key] = val;
            }
        }
        return result;
    }

    async function fetchLiveData() {
        if (document.getElementById('adminLiveModal').style.display === 'none') {
            clearInterval(window.liveAdminInterval);
            return;
        }

        var token = null;
        if (typeof getCachedAuthToken === 'function') {
            try { token = await getCachedAuthToken(false); } catch (e) { }
        }
        var authHeaders = { 'Content-Type': 'application/json' };
        if (token) authHeaders['Authorization'] = 'Bearer ' + token;

        let limitDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
        let runQueryUrl = "https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents:runQuery";

        let liveQueryPayload = {
            structuredQuery: {
                from: [{ collectionId: "LiveSessions" }],
                where: {
                    fieldFilter: {
                        field: { fieldPath: "lastActive" },
                        op: "GREATER_THAN_OR_EQUAL",
                        value: { timestampValue: limitDate.toISOString() }
                    }
                },
                orderBy: [{ field: { fieldPath: "lastActive" }, direction: "DESCENDING" }],
                limit: 200
            }
        };

        let pLive = window.fetchWithRetry(runQueryUrl, {
            method: 'POST',
            headers: authHeaders,
            body: JSON.stringify(liveQueryPayload)
        }).then(res => res.json()).catch(err => {
            console.error("LiveSessions query error:", err);
            return [];
        });

        let mc = window._liveAdminMetaCache || {};
        let metaFresh = Boolean(!window._forceLiveMetaRefresh && mc.ts && (Date.now() - mc.ts < 45000));
        window._forceLiveMetaRefresh = false;

        let pUsers = metaFresh ? Promise.resolve(mc.users || []) : window.fetchWithRetry(runQueryUrl, {
            method: 'POST',
            headers: authHeaders,
            body: JSON.stringify({ structuredQuery: { from: [{ collectionId: "Users" }], limit: 400 } })
        }).then(res => res.json()).catch(err => {
            console.error("Users query error:", err);
            return mc.users || [];
        });

        let pPartyLinks = metaFresh ? Promise.resolve(mc.partyLinks || { documents: [] }) : window.fetchWithRetry("https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/PartyLinks?pageSize=1000", {
            headers: (token ? { 'Authorization': 'Bearer ' + token } : {})
        }).then(res => res.json()).catch(() => (mc.partyLinks || { documents: [] }));

        Promise.all([pLive, pUsers, pPartyLinks])
            .then(([liveSnapshot, usersSnapshot, partyLinksSnapshot]) => {
                if (!metaFresh && Array.isArray(usersSnapshot)) {
                    window._liveAdminMetaCache = { ts: Date.now(), users: usersSnapshot, partyLinks: partyLinksSnapshot };
                }
                if (liveSnapshot && liveSnapshot.error && !Array.isArray(liveSnapshot)) {
                    console.warn("LiveSessions error:", liveSnapshot.error);
                    liveSnapshot = [];
                }
                if (usersSnapshot && usersSnapshot.error && !Array.isArray(usersSnapshot)) {
                    console.warn("Users error:", usersSnapshot.error);
                    usersSnapshot = [];
                }

                let hasLive = false;

                let partyLinksByPhone = new Map();
                let partyDocs = (partyLinksSnapshot && partyLinksSnapshot.documents) ? partyLinksSnapshot.documents : [];
                partyDocs.forEach(pDoc => {
                    if (!pDoc.fields) return;
                    let pf = pDoc.fields;
                    let pPhone = pf.phone ? pf.phone.stringValue : '';
                    let p10 = String(pPhone).replace(/\D/g, '').slice(-10);
                    if (p10.length === 10) {
                        partyLinksByPhone.set(p10, {
                            code: pf.partyCode ? pf.partyCode.stringValue : '',
                            name: pf.partyName ? pf.partyName.stringValue : '',
                            role: pf.role ? pf.role.stringValue : 'customer',
                            isApproved: pf.isApproved ? pf.isApproved.booleanValue : true,
                            approvalStatus: (pf.approvalStatus && pf.approvalStatus.stringValue) ? pf.approvalStatus.stringValue : 'approved',
                            approvedByAdmin: pf.approvedByAdmin ? pf.approvedByAdmin.stringValue : 'Admin',
                            approvedAt: pf.approvedAt ? (pf.approvedAt.timestampValue || pf.approvedAt.stringValue) : '',
                            pricingTier: pf.pricingTier ? pf.pricingTier.stringValue : ''
                        });
                    }
                });

                try {
                    let localBackup = JSON.parse(localStorage.getItem('ds_party_links_backup') || '{}');
                    for (let k in localBackup) {
                        let item = localBackup[k];
                        if (item && item.phone) {
                            let p10 = String(item.phone).replace(/\D/g, '').slice(-10);
                            if (p10.length === 10 && !partyLinksByPhone.has(p10)) {
                                partyLinksByPhone.set(p10, item);
                            }
                        }
                    }
                } catch (e) { }

                function getPhoneKey(p) {
                    if (!p) return '';
                    let s = String(p).replace(/\D/g, '');
                    if (s.startsWith('91') && s.length > 10) s = s.substring(2);
                    return s;
                }

                // 1. Parse Registered Users from Users collection
                if (!window.adminCustomerCache) window.adminCustomerCache = {};
                let parsedUsers = [];
                let uDocs = Array.isArray(usersSnapshot) ? usersSnapshot : [];
                uDocs.forEach(resItem => {
                    try {
                        let doc = resItem.document;
                        if (!doc || !doc.fields) return;
                        let d = parseFirestoreRest(doc.fields);
                        let uDocId = doc.name ? doc.name.split('/').pop() : '';
                        let uPhone = d.phone || uDocId;
                        let matchesArr = [];
                        if (d.matchedAccountsJson) {
                            try {
                                matchesArr = typeof d.matchedAccountsJson === 'string' ? JSON.parse(d.matchedAccountsJson) : d.matchedAccountsJson;
                            } catch (e) { }
                        } else if (d.matchedAccounts) {
                            matchesArr = Array.isArray(d.matchedAccounts) ? d.matchedAccounts : [];
                        }

                        let isUserSuperAdmin = !!(d.isSuperAdmin || d.role === 'superadmin' || (d.isSuperAdmin && d.isSuperAdmin.booleanValue === true));
                        let isUserAdmin = isUserSuperAdmin || !!(d.isAdmin || d.role === 'admin' || (d.isAdmin && d.isAdmin.booleanValue === true));
                        let isUserStaff = !!(d.isStaff || d.role === 'staff' || (d.isStaff && d.isStaff.booleanValue === true));
                        let uObj = {
                            actualDocId: uDocId,
                            docId: uDocId,
                            phone: uPhone,
                            name: d.name || d.firm || '',
                            firm: d.firm || '',
                            station: d.station || (d.state ? d.state : ''),
                            state: d.state || '',
                            isSuperAdmin: isUserSuperAdmin,
                            isAdmin: isUserAdmin,
                            isStaff: isUserStaff,
                            role: isUserSuperAdmin ? 'superadmin' : (isUserAdmin ? 'admin' : (isUserStaff ? 'staff' : (d.role || (d.isAgent ? 'agent' : 'customer')))),
                            approvalStatus: d.approvalStatus || (d.linkedAccount ? 'approved' : 'pending'),
                            isApproved: d.isApproved !== undefined ? d.isApproved : !!d.linkedAccount,
                            linkedAccount: d.linkedAccount || '',
                            linkedAccountName: d.linkedAccountName || '',
                            approvedByAdmin: d.approvedByAdmin || '',
                            approvedAt: d.approvedAt ? (d.approvedAt.toDate ? d.approvedAt.toDate().toISOString() : d.approvedAt) : '',
                            pricingTier: d.pricingTier || '',
                            matchedAccounts: matchesArr,
                            createdAt: d.createdAt || null
                        };
                        parsedUsers.push(uObj);

                        if (uDocId) window.adminCustomerCache[uDocId] = uObj;
                        if (uPhone) {
                            window.adminCustomerCache[uPhone] = uObj;
                            let pKey = getPhoneKey(uPhone);
                            if (pKey) window.adminCustomerCache[pKey] = uObj;
                        }
                    } catch (e) {
                        console.error("Error parsing Users doc:", e);
                    }
                });

                // 2. Parse Live Sessions
                let sortedDocs = [];
                let seenPhoneMap = new Set();
                let liveDocs = Array.isArray(liveSnapshot) ? liveSnapshot : [];

                liveDocs.forEach(resItem => {
                    try {
                        let doc = resItem.document;
                        if (!doc || !doc.fields) return;
                        let d = parseFirestoreRest(doc.fields);
                        if (!d.lastActive || typeof d.lastActive.toDate !== 'function' || d.lastActive.toDate() < limitDate) return;
                        let docId = doc.name.split('/').pop();
                        sortedDocs.push({ id: docId, data: d, time: d.lastActive.toDate() });

                        let pKey = getPhoneKey(docId) || getPhoneKey(d.user) || getPhoneKey(d.phone);
                        if (pKey) seenPhoneMap.add(pKey);
                    } catch (e) {
                        console.error("Error parsing live doc:", e);
                    }
                });

                // 3. Group duplicate guest sessions by IP
                let groupedDocsMap = {};
                let finalDocs = [];

                sortedDocs.forEach(item => {
                    let d = item.data;
                    let isGuest = item.id.startsWith('guest_');

                    if (isGuest && d.customerStation) {
                        let ipMatch = d.customerStation.match(/\(IP:\s*([^)]+)\)/);
                        if (ipMatch) {
                            let ipStr = ipMatch[1];
                            let cityRegion = d.customerStation.replace(/\s*\(IP:\s*[^)]+\)/, '');

                            if (!groupedDocsMap[ipStr]) {
                                d.customerStation = cityRegion;
                                groupedDocsMap[ipStr] = item;
                                finalDocs.push(item);
                            } else {
                                let masterItem = groupedDocsMap[ipStr];
                                if (d.historyMap) {
                                    if (!masterItem.data.historyMap) masterItem.data.historyMap = {};
                                    for (let date in d.historyMap) {
                                        if (!masterItem.data.historyMap[date]) masterItem.data.historyMap[date] = {};
                                        for (let prod in d.historyMap[date]) {
                                            masterItem.data.historyMap[date][prod] = (parseFloat(masterItem.data.historyMap[date][prod]) || 0) + parseFloat(d.historyMap[date][prod]);
                                        }
                                    }
                                }
                                if (d.cartSummary && d.cartSummary.length > 0) {
                                    if (!masterItem.data.cartSummary) masterItem.data.cartSummary = [];
                                    masterItem.data.cartSummary = [...new Set([...masterItem.data.cartSummary, ...d.cartSummary])];
                                }
                                return;
                            }
                        } else {
                            finalDocs.push(item);
                        }
                    } else {
                        finalDocs.push(item);
                    }
                });
                sortedDocs = finalDocs;

                // 4. Merge Registered Users from Users collection into sortedDocs
                parsedUsers.forEach(u => {
                    let pKey = getPhoneKey(u.phone) || getPhoneKey(u.docId);
                    if (pKey && seenPhoneMap.has(pKey)) {
                        // User already exists in LiveSessions: enrich data
                        let existingItem = sortedDocs.find(item => {
                            let itemKey = getPhoneKey(item.id) || getPhoneKey(item.data && item.data.user);
                            return itemKey === pKey;
                        });
                        if (existingItem) {
                            if (u.name) {
                                existingItem.data.customerName = u.name;
                            }
                            if (!existingItem.data.customerStation || existingItem.data.customerStation === 'Unknown') {
                                existingItem.data.customerStation = u.station;
                            }
                            if (u.approvalStatus) existingItem.data.approvalStatus = u.approvalStatus;
                            if (u.isApproved !== undefined) existingItem.data.isApproved = u.isApproved;
                            if (u.linkedAccount) existingItem.data.linkedAccount = u.linkedAccount;
                            if (u.linkedAccountName) existingItem.data.linkedAccountName = u.linkedAccountName;
                            if (u.approvedByAdmin) existingItem.data.approvedByAdmin = u.approvedByAdmin;
                            if (u.approvedAt) existingItem.data.approvedAt = u.approvedAt;
                            if (u.isSuperAdmin) existingItem.data.isSuperAdmin = true;
                            if (u.isAdmin) existingItem.data.isAdmin = true;
                            if (u.isStaff) existingItem.data.isStaff = true;
                            if (u.role) existingItem.data.role = u.role;
                            if (u.pricingTier) existingItem.data.pricingTier = u.pricingTier;
                            if (u.matchedAccounts && u.matchedAccounts.length) existingItem.data.matchedAccounts = u.matchedAccounts;
                        }
                        return;
                    }
                    // Live Customer only shows users who actually logged into the app (LiveSessions)
                    // Do not inject offline users or admin-linked party docs into the live list
                });

                // Keep Customers, Staff, AND Admins visible in Live Monitor (badged by role)
                sortedDocs = sortedDocs.filter(function (item) {
                    return Boolean(item && item.data);
                });

                // Enrich all sortedDocs with partyLinksByPhone before sorting & counting
                sortedDocs.forEach(item => {
                    let pKey = getPhoneKey(item.id) || getPhoneKey(item.data && (item.data.user || item.data.phone));
                    let pl = pKey ? partyLinksByPhone.get(pKey) : null;
                    if (pl && item.data) {
                        item.data.isApproved = true;
                        item.data.approvalStatus = 'approved';
                        item.data.linkedAccount = pl.code || pl.partyCode;
                        item.data.linkedAccountName = pl.name || pl.partyName;
                        if (pl.approvedByAdmin) item.data.approvedByAdmin = pl.approvedByAdmin;
                        if (pl.approvedAt) item.data.approvedAt = pl.approvedAt;
                        if (pl.role) item.data.role = pl.role;
                        if (pl.pricingTier) item.data.pricingTier = pl.pricingTier;
                    }
                });

                function getEffectiveTimeMs(item) {
                    if (!item) return 0;
                    let d = item.data || {};
                    // Strictly evaluate latest view and user activity timestamps only (exclude admin approval / update times)
                    let candidates = [
                        d.lastActive,
                        item.time,
                        d.lastView,
                        d.lastSeen,
                        d.time
                    ];
                    let maxMs = 0;
                    for (let c of candidates) {
                        if (!c) continue;
                        let ms = 0;
                        if (typeof c.toDate === 'function') {
                            try { ms = c.toDate().getTime(); } catch (e) { }
                        } else if (c instanceof Date) {
                            ms = c.getTime();
                        } else if (typeof c === 'number') {
                            ms = c;
                        } else if (typeof c === 'string') {
                            let parsed = Date.parse(c);
                            if (!isNaN(parsed)) ms = parsed;
                        }
                        if (ms > maxMs) maxMs = ms;
                    }
                    return maxMs;
                }

                // 5. Strictly sort date and time wise with latest on top
                sortedDocs.sort((a, b) => {
                    let aTime = getEffectiveTimeMs(a);
                    let bTime = getEffectiveTimeMs(b);
                    return bTime - aTime;
                });

                function checkCustomerHasPendingMatch(item) {
                    if (!item || !item.data) return false;
                    let d = item.data;
                    let docId = item.id;
                    if (docId.startsWith('guest_')) return false;
                    if (d.isAdmin || d.role === 'admin') return false;
                    if (d.isApproved || d.approvalStatus === 'approved') return false;

                    let pKey = getPhoneKey(docId) || getPhoneKey(d.user) || getPhoneKey(d.phone);
                    if (pKey && partyLinksByPhone.has(pKey)) return false;

                    if (Array.isArray(d.matchedAccounts) && d.matchedAccounts.length > 0) return true;
                    let uData = window.adminCustomerCache[docId] || (pKey ? window.adminCustomerCache[pKey] : null);
                    if (uData) {
                        if (uData.isApproved || uData.approvalStatus === 'approved') return false;
                        if (Array.isArray(uData.matchedAccounts) && uData.matchedAccounts.length > 0) return true;
                    }

                    if (pKey && pKey.length >= 10 && window._compiledCustomersList && window._compiledCustomersList.length > 0) {
                        let p10 = pKey.slice(-10);
                        return window._compiledCustomersList.some(c => {
                            let cp = String(c.p || (Array.isArray(c.cleanPhones) && c.cleanPhones[0]) || (Array.isArray(c.phones) && c.phones[0]) || '').replace(/\D/g, '').slice(-10);
                            return cp === p10;
                        });
                    }
                    return false;
                }

                function isLiveItemTeamMember(item) {
                    if (!item || !item.data) return false;
                    let d = item.data;
                    let docId = item.id;
                    if (docId.startsWith('guest_')) return false;
                    let pKey = getPhoneKey(docId) || getPhoneKey(d.user) || getPhoneKey(d.phone);
                    let uData = window.adminCustomerCache[docId] || (pKey ? window.adminCustomerCache[pKey] : null);
                    let p10 = String(pKey || getPhoneKey(uData && uData.phone) || '').slice(-10);
                    let isOwner = (p10 === '9998232380' || p10 === '9712277640' || p10 === '9328193525');
                    let roleD = String((d && d.role) || '').toLowerCase();
                    let roleU = String((uData && uData.role) || '').toLowerCase();
                    let isAdm = isOwner || Boolean((d && (d.isAdmin || d.isSuperAdmin || roleD === 'admin' || roleD === 'superadmin')) || (uData && (uData.isAdmin || uData.isSuperAdmin || roleU === 'admin' || roleU === 'superadmin')));
                    let isStf = Boolean(!isAdm && ((d && (d.isStaff || roleD === 'staff')) || (uData && (uData.isStaff || roleU === 'staff'))));
                    return isAdm || isStf;
                }

                if (typeof window._liveAdminShowTeam !== 'boolean') {
                    try { window._liveAdminShowTeam = sessionStorage.getItem('ds_live_show_team') === '1'; } catch (e) { window._liveAdminShowTeam = false; }
                }
                let showTeam = Boolean(window.isSuperAdmin && window._liveAdminShowTeam);
                let visiblePool = showTeam ? sortedDocs : sortedDocs.filter(it => !isLiveItemTeamMember(it));

                // Update summary counts (excluding Team when toggle is OFF)
                let liveCount = 0;
                let pendingCount = 0;
                visiblePool.forEach(item => {
                    let d = item.data;
                    let isLive = d.lastActive && typeof d.lastActive.toDate === 'function' && (Date.now() - d.lastActive.toDate().getTime() < 60000);
                    if (isLive) liveCount++;
                    if (checkCustomerHasPendingMatch(item)) pendingCount++;
                });

                let countsEl = document.getElementById('adminLiveCounts');
                if (countsEl) {
                    let curF = window._activeLiveFilter || 'all';
                    let pill = (filterName, bgActive, textActive, bgIdle, textIdle, label) => {
                        let isAct = curF === filterName;
                        return `<span onclick="window.setLiveStatusFilter('${filterName}')" style="border-radius:12px; padding:3px 9px; cursor:pointer; font-weight:bold; font-size:11px; background:${isAct ? bgActive : bgIdle}; color:${isAct ? textActive : textIdle}; border:1px solid ${isAct ? bgActive : '#cbd5e1'}; box-shadow:${isAct ? '0 1px 3px rgba(0,0,0,0.15)' : 'none'}; transition:all 0.2s;">${label}</span>`;
                    };
                    let teamBtnHtml = window.isSuperAdmin
                        ? `<span onclick="window.toggleLiveAdminTeam()" style="border-radius:12px; padding:3px 9px; cursor:pointer; font-weight:bold; font-size:11px; background:${showTeam ? '#5b21b6' : '#f1f5f9'}; color:${showTeam ? '#fff' : '#475569'}; border:1px solid ${showTeam ? '#5b21b6' : '#cbd5e1'}; transition:all 0.2s;" title="Show/hide Staff, Admins & Super Admins">👥 Team: ${showTeam ? 'ON' : 'OFF'}</span>`
                        : '';
                    countsEl.innerHTML = `
                        <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
                            ${pill('live', '#10b981', '#fff', '#ecfdf5', '#047857', '🟢 ' + liveCount + ' Live')}
                            ${pill('pending', '#d97706', '#fff', '#fffbeb', '#b45309', '⏳ ' + pendingCount + ' Pending')}
                            ${pill('all', '#475569', '#fff', '#f1f5f9', '#475569', '📱 ' + visiblePool.length + ' Total')}
                            ${teamBtnHtml}
                        </div>
                    `;
                }

                let searchInpVal = document.getElementById('adminLiveSearchInput') ? document.getElementById('adminLiveSearchInput').value.trim() : '';
                let showCap = (window._liveAdminShowAll || (window._activeLiveFilter && window._activeLiveFilter !== 'all') || searchInpVal) ? visiblePool.length : 80;
                let cardsHtml = [];
                let hiddenMoreCount = Math.max(0, visiblePool.length - showCap);

                visiblePool.slice(0, showCap).forEach(item => {
                    hasLive = true;
                    let d = item.data;
                    let docId = item.id;
                    let isGuest = docId.startsWith('guest_');

                    let isLiveNow = d.lastActive && typeof d.lastActive.toDate === 'function' && (Date.now() - d.lastActive.toDate().getTime() < 60000);
                    let lastSeenStr = (d.lastActive && typeof d.lastActive.toDate === 'function')
                        ? d.lastActive.toDate().toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true })
                        : null;
                    let effectiveMs = getEffectiveTimeMs(item);
                    let effectiveDateStr = effectiveMs > 0 ? new Date(effectiveMs).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true }) : null;

                    let statusBadge = isLiveNow
                        ? `<span style="background:#10b981; color:white; padding:2px 6px; border-radius:10px; font-size:9.5px; font-weight:bold; white-space:nowrap; flex-shrink:0;">🟢 Live</span>`
                        : (lastSeenStr
                            ? `<span style="background:#94a3b8; color:white; padding:2px 6px; border-radius:10px; font-size:9.5px; font-weight:bold; white-space:nowrap; flex-shrink:0;"><i class="fas fa-history"></i> ${lastSeenStr}</span>`
                            : (effectiveDateStr
                                ? `<span style="background:#64748b; color:white; padding:2px 6px; border-radius:10px; font-size:9.5px; font-weight:bold; white-space:nowrap; flex-shrink:0;"><i class="fas fa-calendar-alt"></i> ${effectiveDateStr}</span>`
                                : `<span style="background:#64748b; color:white; padding:2px 6px; border-radius:10px; font-size:9.5px; font-weight:bold; white-space:nowrap; flex-shrink:0;">Offline</span>`));

                    let borderColor = isLiveNow ? '#10b981' : (lastSeenStr ? '#94a3b8' : '#64748b');

                    let actionsHtml = isGuest
                        ? `<span style="background:#e2e8f0; color:#475569; padding:3px 7px; border-radius:4px; font-size:10px; font-weight:bold; flex-shrink:0;">Guest</span>`
                        : `<div style="display:flex; gap:4px; flex-wrap:nowrap; align-items:center; flex-shrink:0;">
                             <button type="button" onclick="window.selectPartyFromLive('${docId}')" style="background:#0284c7; color:white; padding:4px 7px; border-radius:5px; border:none; font-size:11px; font-weight:bold; display:inline-flex; align-items:center; justify-content:center; cursor:pointer;" title="Select party for order"><i class="fas fa-shopping-cart"></i></button>
                             <button type="button" onclick="window.initiateTrackedCall('${docId}', '${docId}', '${docId}', '', '')" style="background:#2563eb; color:white; padding:4px 7px; border-radius:5px; border:none; font-size:11px; font-weight:bold; display:inline-flex; align-items:center; justify-content:center; cursor:pointer;" title="Call"><i class="fas fa-phone"></i></button>
                             <a href="https://wa.me/${docId.replace(/\D/g, '')}" target="_blank" style="background:#16a34a; color:white; padding:4px 7px; border-radius:5px; text-decoration:none; font-size:11px; font-weight:bold; display:inline-flex; align-items:center; justify-content:center;" title="WhatsApp"><i class="fab fa-whatsapp"></i></a>
                           </div>`;

                    // Map product -> time spent (prefer same-day duration, fallback to summed history)
                    let spentByDateProd = {};
                    let spentTotalProd = {};
                    if (d.historyMap && typeof d.historyMap === 'object') {
                        Object.keys(d.historyMap).forEach(dk => {
                            let dayEntries = d.historyMap[dk];
                            if (!dayEntries || typeof dayEntries !== 'object') return;
                            for (let pn in dayEntries) {
                                let m = parseFloat(dayEntries[pn]) || 0;
                                if (m > 0) {
                                    spentByDateProd[dk + '||' + pn] = (spentByDateProd[dk + '||' + pn] || 0) + m;
                                    spentTotalProd[pn] = (spentTotalProd[pn] || 0) + m;
                                }
                            }
                        });
                    }
                    function fmtSpent(mins) {
                        if (!mins || mins <= 0) return '';
                        let totalSec = Math.round(mins * 60);
                        if (totalSec < 1) return '';
                        if (totalSec < 60) return totalSec + 's';
                        let mm = Math.floor(totalSec / 60);
                        let ss = totalSec % 60;
                        return ss > 0 ? (mm + 'm ' + ss + 's') : (mm + 'm');
                    }

                    let historyHtml = '';
                    let shownBoxDateProds = new Set();
                    let shownBoxProdsAll = new Set();
                    let shownBoxProdsNoDate = new Set();
                    if (d.recentSurfing && d.recentSurfing.length > 0) {
                        let dedupSurfMap = new Map();
                        d.recentSurfing.forEach((s) => {
                            let rawLabel = String((s && (s.name || s)) || '').trim();
                            if (!rawLabel) return;
                            let mParen = rawLabel.match(/^(.*?)\s*\(([^()]+)\)$/);
                            let baseName = String((s && s.baseName) || (mParen ? mParen[1] : rawLabel)).trim();
                            if (!baseName) return;
                            let srcType = (s && s.src) ? s.src : (mParen ? 'main' : 'detail');
                            let desRaw = (s && s.designs !== undefined) ? String(s.designs) : (mParen ? mParen[2] : '');
                            let gKey = baseName.toLowerCase() + '||' + srcType;
                            let sTimeMs = Number(s && s.time) || 0;
                            let prev = dedupSurfMap.get(gKey);
                            if (!prev) {
                                let dArr = [];
                                desRaw.split(',').forEach(dk => {
                                    let dt = dk.trim();
                                    if (dt && dArr.indexOf(dt) === -1) dArr.push(dt);
                                });
                                dedupSurfMap.set(gKey, { baseName: baseName, src: srcType, designsArr: dArr, time: sTimeMs, mins: s && s.mins, secs: s && s.secs });
                            } else {
                                if (sTimeMs > prev.time) prev.time = sTimeMs;
                                if (!prev.mins && s && s.mins) prev.mins = s.mins;
                                if (!prev.secs && s && s.secs) prev.secs = s.secs;
                                desRaw.split(',').forEach(dk => {
                                    let dt = dk.trim();
                                    if (dt && prev.designsArr.indexOf(dt) === -1) prev.designsArr.push(dt);
                                });
                            }
                        });
                        let surfPills = Array.from(dedupSurfMap.values()).sort((a, b) => (b.time || 0) - (a.time || 0)).slice(0, 25).map((s) => {
                            let baseName = s.baseName || '';
                            let desStr = s.designsArr.length > 0 ? s.designsArr.join(', ') : '';
                            let pLabel = desStr ? (baseName + ' (' + desStr + ')') : baseName;
                            let baseLower = baseName.toLowerCase();
                            shownBoxProdsAll.add(baseLower);
                            let sTimeMs = Number(s.time);
                            let timeAgo = '';
                            let dateKey = '';
                            if (!isNaN(sTimeMs) && sTimeMs > 0) {
                                let secAgo = Math.max(0, Math.round((Date.now() - sTimeMs) / 1000));
                                if (secAgo < 60) timeAgo = `${secAgo}s ago`;
                                else if (secAgo < 3600) timeAgo = `${Math.floor(secAgo / 60)}m ago`;
                                else if (secAgo < 86400) timeAgo = `${Math.floor(secAgo / 3600)}h ago`;
                                else timeAgo = `${Math.floor(secAgo / 86400)}d ago`;
                                try {
                                    dateKey = new Date(sTimeMs).toISOString().split('T')[0];
                                    shownBoxDateProds.add(dateKey + '||' + baseLower);
                                } catch (e) { }
                            } else {
                                shownBoxProdsNoDate.add(baseLower);
                            }
                            let spentM = (s && s.mins) ? parseFloat(s.mins)
                                : ((s && s.secs) ? (parseFloat(s.secs) / 60)
                                    : ((dateKey && (spentByDateProd[dateKey + '||' + baseName] || spentByDateProd[dateKey + '||' + pLabel])) || spentTotalProd[baseName] || spentTotalProd[pLabel] || 0));
                            let spentStr = fmtSpent(spentM);
                            let metaStr = [timeAgo, spentStr].filter(Boolean).join(' • ');
                            let isMainSlide = (s.src === 'main');
                            let pillBg = isMainSlide ? '#e0f2fe' : '#f1f5f9';
                            let pillBdr = isMainSlide ? '#7dd3fc' : '#cbd5e1';
                            let pillClr = isMainSlide ? '#0369a1' : '#1e293b';
                            let pillMetaClr = isMainSlide ? '#0284c7' : '#64748b';
                            let pillIcon = isMainSlide ? '<i class="fas fa-arrows-alt-h" style="font-size:9px; opacity:0.85;" title="Main Page Slide"></i>' : '<i class="fas fa-eye" style="font-size:9px; opacity:0.85;" title="Product Page"></i>';
                            return `<span style="background:${pillBg}; border:1px solid ${pillBdr}; border-radius:6px; padding:3px 7px; font-size:11px; color:${pillClr}; display:inline-flex; align-items:center; gap:4px;">
                                ${pillIcon}<b>${esc(baseName)}</b>${desStr ? `<span style="font-weight:700;">(${esc(desStr)})</span>` : ''}${metaStr ? `<span style="color:${pillMetaClr}; font-size:9.5px; opacity:0.85;">(${metaStr})</span>` : ''}
                            </span>`;
                        }).join(' ');
                        historyHtml += `<div style="font-size:11px; color:#475569; margin-top:4px; display:flex; flex-wrap:wrap; gap:4px;">${surfPills}</div>
                        <div style="font-size:9.5px; color:#64748b; margin-top:3px; display:flex; gap:8px; align-items:center;">
                            <span style="color:#0369a1; font-weight:600;"><i class="fas fa-arrows-alt-h"></i> Blue: Main Slide</span>
                            <span style="color:#475569; font-weight:600;"><i class="fas fa-eye"></i> Grey: Product Page</span>
                        </div>`;
                    }
                    let olderHtml = '';
                    let olderCount = 0;
                    if (d.historyMap && Object.keys(d.historyMap).length > 0) {
                        let sortedDates = Object.keys(d.historyMap).sort().reverse();
                        sortedDates.forEach(date => {
                            let dateParts = date.split('-');
                            let shortDate = dateParts.length === 3 ? `${dateParts[2]}/${dateParts[1]}` : date;
                            for (let prodName in d.historyMap[date]) {
                                let pnLower = String(prodName || '').trim().toLowerCase();
                                if (!pnLower) continue;
                                if (shownBoxDateProds.has(date + '||' + pnLower) || shownBoxProdsNoDate.has(pnLower)) continue;
                                let mins = parseFloat(d.historyMap[date][prodName]);
                                let timeStr = mins < 1 ? Math.round(mins * 60) + "s" : Math.floor(mins) + "m " + Math.round((mins % 1) * 60) + "s";
                                olderHtml += `<div style="font-size:11.5px; color:#333; margin-left:4px; margin-top:2px;">&bull; <span style="color:#777; font-size:10.5px;">[${shortDate}]</span> ${esc(prodName)} (${timeStr})</div>`;
                                olderCount++;
                            }
                        });
                    } else if (d.recentHistory && d.recentHistory.length) {
                        let filteredHist = d.recentHistory.filter(rh => !shownBoxProdsAll.has(String(rh || '').trim().toLowerCase()));
                        if (filteredHist.length > 0) {
                            olderHtml += `<div style="font-size:11.5px; color:#555; margin-top:3px;">${esc(filteredHist.join(', '))}</div>`;
                            olderCount = filteredHist.length;
                        }
                    }
                    if (olderCount > 0) {
                        historyHtml += `<details style="margin-top:5px;"><summary style="font-size:11.5px; color:var(--primary); cursor:pointer; font-weight:bold; outline:none;">Show Older History (${olderCount} items)</summary>${olderHtml}</details>`;
                    }

                    let safeDocId = docId.replace(/\+/g, '').replace(/[^a-zA-Z0-9_]/g, '_');
                    let pKey = getPhoneKey(docId);
                    let pl = pKey ? partyLinksByPhone.get(pKey) : null;
                    let uData = window.adminCustomerCache[docId] || (pKey ? window.adminCustomerCache[pKey] : null);
                    if (pl) {
                        if (!uData) {
                            uData = {
                                actualDocId: d.actualDocId || docId,
                                name: d.customerName || '',
                                station: d.customerStation || '',
                                approvalStatus: 'approved',
                                isApproved: true,
                                linkedAccount: pl.code || pl.partyCode,
                                linkedAccountName: pl.name || pl.partyName,
                                approvedByAdmin: pl.approvedByAdmin || 'Admin',
                                approvedAt: pl.approvedAt || '',
                                role: pl.role || d.role || 'customer',
                                pricingTier: pl.pricingTier || d.pricingTier || 'b2b'
                            };
                            window.adminCustomerCache[docId] = uData;
                            if (pKey) window.adminCustomerCache[pKey] = uData;
                        } else {
                            uData.isApproved = true;
                            uData.approvalStatus = 'approved';
                            uData.linkedAccount = pl.code || pl.partyCode;
                            uData.linkedAccountName = pl.name || pl.partyName;
                            if (pl.approvedByAdmin) uData.approvedByAdmin = pl.approvedByAdmin;
                            if (pl.approvedAt) uData.approvedAt = pl.approvedAt;
                            if (pl.pricingTier) uData.pricingTier = pl.pricingTier;
                            else if (!uData.pricingTier && d.pricingTier) uData.pricingTier = d.pricingTier;
                        }
                    } else if (uData && !uData.pricingTier && d.pricingTier) {
                        uData.pricingTier = d.pricingTier;
                    }

                    let roleBadge = '';
                    let phone10Team = pKey || getPhoneKey(d && (d.user || d.phone)) || getPhoneKey(uData && uData.phone) || '';
                    let isSuperOwnerCard = ['9998232380', '9712277640', '9328193525'].includes(phone10Team);
                    var isSuperAdminUser = isSuperOwnerCard || Boolean((d && (d.isSuperAdmin || d.role === 'superadmin')) || (uData && (uData.isSuperAdmin || uData.role === 'superadmin')));
                    var isAdminUser = isSuperAdminUser || Boolean((d && (d.isAdmin || d.role === 'admin')) || (uData && (uData.isAdmin || uData.role === 'admin')));
                    var isStaffUser = Boolean(!isAdminUser && ((d && (d.isStaff || d.role === 'staff')) || (uData && (uData.isStaff || uData.role === 'staff'))));
                    if (!isGuest) {
                        if (isSuperAdminUser) {
                            roleBadge = `<span style="background:#7f1d1d; color:#fff; font-size:10px; font-weight:bold; padding:2px 7px; border-radius:4px; flex-shrink:0; white-space:nowrap;">SUPER ADMIN</span>`;
                        } else if (isAdminUser) {
                            roleBadge = `<span style="background:#fee2e2; color:#b91c1c; font-size:10px; font-weight:bold; padding:2px 7px; border-radius:4px; border:1px solid #fca5a5; flex-shrink:0; white-space:nowrap;">ADMIN</span>`;
                        } else if (isStaffUser) {
                            roleBadge = `<span style="background:#fef3c7; color:#b45309; font-size:10px; font-weight:bold; padding:2px 7px; border-radius:4px; border:1px solid #fcd34d; flex-shrink:0; white-space:nowrap;">STAFF</span>`;
                        } else if (d.role === 'agent') {
                            roleBadge = `<span style="background:#ede9fe; color:#6b21a8; font-size:10px; font-weight:bold; padding:2px 7px; border-radius:4px; border:1px solid #ddd6fe; flex-shrink:0; white-space:nowrap;">AGENT</span>`;
                        } else {
                            roleBadge = `<span style="background:#e0f2fe; color:#0369a1; font-size:10px; font-weight:bold; padding:2px 7px; border-radius:4px; border:1px solid #bae6fd; flex-shrink:0; white-space:nowrap;">CUSTOMER</span>`;
                        }
                    }

                    let namePortion = (d.customerName && d.customerName !== "Guest") ? d.customerName : (isGuest ? "Guest #" + docId.replace('guest_', '').substring(0, 6).toUpperCase() : docId);
                    let stationPortion = (d.customerStation && d.customerStation !== "Unknown") ? ' - ' + d.customerStation : '';
                    let dispName = namePortion + stationPortion;
                    if (!uData && (d.approvalStatus || d.linkedAccount || d.pricingTier || (d.matchedAccounts && d.matchedAccounts.length))) {
                        uData = {
                            actualDocId: d.actualDocId || docId,
                            name: d.customerName || '',
                            station: d.customerStation || '',
                            approvalStatus: d.approvalStatus || (d.linkedAccount ? 'approved' : 'pending'),
                            isApproved: d.isApproved !== undefined ? d.isApproved : !!d.linkedAccount,
                            linkedAccount: d.linkedAccount || '',
                            linkedAccountName: d.linkedAccountName || '',
                            approvedByAdmin: d.approvedByAdmin || '',
                            approvedAt: d.approvedAt || '',
                            isAdmin: isAdminUser,
                            role: isAdminUser ? 'admin' : (d.role || 'customer'),
                            pricingTier: d.pricingTier || '',
                            matchedAccounts: d.matchedAccounts || []
                        };
                    }
                    if (isAdminUser && uData) {
                        uData.isAdmin = true;
                        uData.role = 'admin';
                    }

                    // Dynamically search accounts if needed (skip for guests, admins, and already approved accounts)
                    var isAlreadyApproved = Boolean((uData && (uData.isApproved || uData.approvalStatus === 'approved')) || (pl && (pl.isApproved || pl.approvalStatus === 'approved')));
                    if (!isGuest && !isAdminUser && !isStaffUser && !isAlreadyApproved && (!uData || (!uData.matchedAccounts || !uData.matchedAccounts.length))) {
                        window.findAccountsByPhone(docId).then(matches => {
                            if (matches && matches.length > 0) {
                                if (pl || (window.adminCustomerCache[docId] && window.adminCustomerCache[docId].isApproved)) return;
                                let fallbackData = {
                                    approvalStatus: 'pending',
                                    isApproved: false,
                                    role: matches[0].role || 'customer',
                                    pricingTier: (uData && uData.pricingTier) || d.pricingTier || '',
                                    matchedAccounts: matches
                                };
                                window.adminCustomerCache[docId] = fallbackData;
                                if (pKey) window.adminCustomerCache[pKey] = fallbackData;
                                let boxEl = document.getElementById('approval_box_' + safeDocId);
                                if (boxEl && typeof window.renderApprovalBoxHtml === 'function') {
                                    boxEl.innerHTML = window.renderApprovalBoxHtml(docId, safeDocId, fallbackData);
                                }
                                let cardEl = boxEl ? boxEl.closest('.admin-live-card') : null;
                                if (cardEl) {
                                    cardEl.setAttribute('data-pending', '1');
                                    if (window._activeLiveFilter === 'pending') {
                                        cardEl.style.display = 'block';
                                    }
                                }
                            }
                        });
                    }

                    let approvalHtml = '';
                    if (!isAdminUser && !isStaffUser && typeof window.renderApprovalBoxHtml === 'function') {
                        approvalHtml = window.renderApprovalBoxHtml(docId, safeDocId, uData || {
                            approvalStatus: 'pending',
                            isApproved: false,
                            pricingTier: d.pricingTier || 'retail',
                            matchedAccounts: []
                        });
                    }

                    let cartHtml = '';
                    if (d.cartSummary && d.cartSummary.length > 0) {
                        let cartGroupsMap = new Map();
                        let summedQty = 0;
                        d.cartSummary.forEach(rawLine => {
                            let lineStr = String(rawLine || '').trim();
                            if (!lineStr) return;
                            let m = lineStr.match(/^(.*?)\s*\(([^()]+)\)\s*:\s*(\d+(?:\.\d+)?)\s*(?:pcs?|pieces?)?$/i);
                            let pName = lineStr, dCode = '', qNum = 0;
                            if (m) {
                                pName = m[1].trim();
                                dCode = m[2].trim();
                                qNum = Number(m[3]) || 0;
                            } else {
                                let m2 = lineStr.match(/^(.*?)\s*:\s*(\d+(?:\.\d+)?)\s*(?:pcs?|pieces?)?$/i);
                                if (m2) {
                                    pName = m2[1].trim();
                                    qNum = Number(m2[2]) || 0;
                                }
                            }
                            summedQty += qNum;
                            let gKey = pName.toLowerCase();
                            let grp = cartGroupsMap.get(gKey);
                            if (!grp) {
                                grp = { name: pName, totalQty: 0, designs: [], designMap: new Map(), rawLines: [] };
                                cartGroupsMap.set(gKey, grp);
                            }
                            grp.totalQty += qNum;
                            if (qNum > 0) {
                                if (dCode) {
                                    let dk = dCode.toLowerCase();
                                    let existingD = grp.designMap.get(dk);
                                    if (existingD) existingD.q += qNum;
                                    else {
                                        let entry = { d: dCode, q: qNum };
                                        grp.designMap.set(dk, entry);
                                        grp.designs.push(entry);
                                    }
                                } else {
                                    grp.designs.push({ d: '', q: qNum });
                                }
                            } else {
                                grp.rawLines.push(lineStr);
                            }
                        });
                        let cartGroups = Array.from(cartGroupsMap.values());
                        let totalCartQty = (Number(d.cartCount) > 0 && Math.abs(Number(d.cartCount) - summedQty) < 0.01) ? Number(d.cartCount) : (summedQty || Number(d.cartCount) || 0);
                        let cartLinesHtml = cartGroups.map(g => {
                            if (g.designs.length > 0) {
                                let desStr = g.designs.map(x => x.d ? `${esc(x.d)}*${x.q}` : `${x.q} pcs`).join('+');
                                return `<div style="font-size:11.5px; color:#1e293b; line-height:1.4;"><b>${esc(g.name)}</b>: <span style="color:#0369a1; font-weight:600;">${desStr}</span> <span style="color:#64748b; font-size:10.5px;">(${g.totalQty} pcs)</span></div>`;
                            }
                            return g.rawLines.map(rl => `<div style="font-size:11.5px; color:#1e293b;">${esc(rl)}</div>`).join('');
                        }).join('');
                        cartHtml = `<details style="margin-top:5px; border-top:1px dashed #cbd5e1; padding-top:4px;"><summary style="font-size:11.5px; color:#be185d; cursor:pointer; font-weight:bold; outline:none;">🛒 Cart: ${totalCartQty} pcs (${cartGroups.length} ${cartGroups.length === 1 ? 'product' : 'products'})</summary><div style="margin-top:4px; display:flex; flex-direction:column; gap:2px; padding-left:4px;">${cartLinesHtml}</div></details>`;
                    } else if (Number(d.cartCount) > 0) {
                        cartHtml = `<div style="font-size:11.5px; color:#be185d; font-weight:bold; margin-top:4px; border-top:1px dashed #cbd5e1; padding-top:4px;">🛒 Cart: ${Number(d.cartCount)} pcs</div>`;
                    }

                    let searchHaystack = esc((dispName + ' ' + docId + ' ' + (d.customerStation || '') + ' ' + (d.role || '') + ' ' + (d.linkedAccountName || '') + ' ' + (d.linkedAccount || '')).toLowerCase());
                    let isPendingCard = checkCustomerHasPendingMatch(item);

                    let isTeamCard = Boolean(isAdminUser || isStaffUser || isSuperOwnerCard);
                    let html = `<div class="admin-live-card" data-search="${searchHaystack}" data-pending="${isPendingCard ? '1' : '0'}" data-live="${isLiveNow ? '1' : '0'}" data-team="${isTeamCard ? '1' : '0'}" style="background:white; border-radius:8px; padding:11px 12px; box-shadow:0 2px 5px rgba(0,0,0,0.08); border-left:4px solid ${borderColor};">
                        <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
                            <div style="display:flex; align-items:center; gap:5px; min-width:0; flex:1; overflow:hidden;">
                                <span id="admin_name_${safeDocId}" onclick="window.openCustomerReportsModal('${esc(d.linkedAccount || d.customerName || docId)}')" style="font-weight:700; font-size:13.5px; color:#1e293b; cursor:pointer; text-decoration:underline; text-decoration-color:#cbd5e1; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;" title="Tap to open in Customer ERP">${esc(dispName)}</span>
                                ${roleBadge}
                            </div>
                            ${actionsHtml}
                        </div>
                        <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-top:4px; margin-bottom:4px; overflow:hidden;">
                            <div style="display:flex; align-items:center; gap:6px; min-width:0; flex:1; overflow:hidden;">
                                <span id="admin_sub_${safeDocId}" style="font-size:11px; color:#64748b; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${esc(docId)}</span>
                                ${statusBadge}
                            </div>
                            ${!isGuest ? `<span onclick="window.openCustomerReportsModal('${esc(d.linkedAccount || d.customerName || docId)}')" style="background:#fdf2f8; border:1px solid #fbcfe8; color:#be185d; border-radius:4px; font-size:10px; font-weight:bold; padding:2px 6px; cursor:pointer; display:inline-flex; align-items:center; gap:3px; flex-shrink:0;" title="View in Customer ERP">
                                <i class="fas fa-chart-line"></i> ERP
                            </span>` : ''}
                        </div>
                        ${historyHtml}
                        ${cartHtml}
                        <div id="approval_box_${safeDocId}" data-doc-id="${esc(docId)}" data-safe-id="${safeDocId}">${approvalHtml}</div>
                    </div>`;
                    cardsHtml.push(html);
                });

                if (!hasLive) {
                    contentEl.innerHTML = '<div style="text-align:center; color:#666; padding:20px;">No live or registered users found.</div>';
                } else {
                    if (hiddenMoreCount > 0) {
                        cardsHtml.push(`<button type="button" onclick="window._liveAdminShowAll=true; if(window._refreshLiveAdminNow) window._refreshLiveAdminNow();" style="width:100%; background:#f1f5f9; color:#334155; border:1px solid #cbd5e1; padding:10px; border-radius:8px; font-weight:bold; font-size:12px; cursor:pointer; margin-top:4px;">Show All (${visiblePool.length} Users • +${hiddenMoreCount} older)</button>`);
                    }
                    contentEl.innerHTML = cardsHtml.join('');
                    window._liveAdminLastHtml = contentEl.innerHTML;
                }

                // Preserve search filter on poll refresh
                if (window.filterLiveUsers) {
                    let searchInput = document.getElementById('adminLiveSearchInput');
                    if (searchInput && searchInput.value) {
                        window.filterLiveUsers(searchInput.value);
                    }
                }
            })
            .catch(err => {
                console.error("fetchLiveData Error:", err);
                contentEl.innerHTML = '<div style="color:red; padding:20px;">Error fetching user data: ' + err.message + '</div>';
            });
    }
    window._refreshLiveAdminNow = fetchLiveData;

    window.toggleLiveAdminTeam = function () {
        if (!window.isSuperAdmin) return;
        window._liveAdminShowTeam = !Boolean(window._liveAdminShowTeam);
        try { sessionStorage.setItem('ds_live_show_team', window._liveAdminShowTeam ? '1' : '0'); } catch (e) { }
        if (typeof window._refreshLiveAdminNow === 'function') window._refreshLiveAdminNow();
    };

    window.filterLiveUsers = function (q) {
        let query = (q || '').toLowerCase().trim();
        let showTeam = Boolean(window.isSuperAdmin && window._liveAdminShowTeam);
        let cards = document.querySelectorAll('.admin-live-card');
        let visible = 0;
        cards.forEach(function (card) {
            if (!showTeam && card.getAttribute('data-team') === '1') {
                card.style.display = 'none';
                return;
            }
            let str = card.getAttribute('data-search') || card.innerText.toLowerCase();
            let matchesQuery = !query || str.includes(query);
            let matchesStatus = true;
            if (window._activeLiveFilter === 'pending') {
                matchesStatus = card.getAttribute('data-pending') === '1';
            } else if (window._activeLiveFilter === 'live') {
                matchesStatus = card.getAttribute('data-live') === '1';
            }
            if (matchesQuery && matchesStatus) {
                card.style.display = 'block';
                visible++;
            } else {
                card.style.display = 'none';
            }
        });
    };

    window.setLiveStatusFilter = function (f) {
        if (window._activeLiveFilter === f && f !== 'all') {
            window._activeLiveFilter = 'all';
        } else {
            window._activeLiveFilter = f;
        }
        let searchInp = document.getElementById('adminLiveSearchInput');
        window.filterLiveUsers(searchInp ? searchInp.value : '');
        let curF = window._activeLiveFilter || 'all';
        let countsEl = document.getElementById('adminLiveCounts');
        if (countsEl) {
            let spans = countsEl.querySelectorAll('span[onclick^="window.setLiveStatusFilter"]');
            spans.forEach(sp => {
                let onclickStr = sp.getAttribute('onclick') || '';
                let isAct = onclickStr.includes(`'${curF}'`);
                sp.style.opacity = isAct ? '1' : '0.65';
                sp.style.boxShadow = isAct ? '0 1px 3px rgba(0,0,0,0.2)' : 'none';
            });
        }
    };

    fetchLiveData();
    window.liveAdminInterval = setInterval(fetchLiveData, 8000);
};

window.closeLiveAdmin = function () {
    closeModals();
    if (window.liveAdminInterval) {
        clearInterval(window.liveAdminInterval);
        window.liveAdminInterval = null;
    }
    if (typeof window.liveAdminUnsubscribe === 'function') {
        window.liveAdminUnsubscribe();
    }
};

window.showSuperAdminSurfingAlert = function (customerTitle, activityText) {
    var toast = document.getElementById('dsAdminSurfingAlert');
    if (!toast) {
        toast = document.createElement('div');
        toast.id = 'dsAdminSurfingAlert';
        toast.style.cssText = 'position:fixed; top:12px; left:50%; transform:translateX(-50%); z-index:999999; background:#0f172a; color:#fff; padding:8px 14px; border-radius:24px; font-size:12px; font-weight:600; display:flex; align-items:center; gap:8px; box-shadow:0 8px 20px rgba(0,0,0,0.3); border:1px solid #334155; transition:opacity 0.28s ease, transform 0.28s ease; pointer-events:auto; cursor:pointer; touch-action:pan-y; user-select:none; max-width:92vw;';
        document.body.appendChild(toast);

        var _swipeState = { startX: 0, dx: 0, dragging: false, dragged: false };
        var dismissToast = function (dir) {
            if (window._surfingAlertTimer) { clearTimeout(window._surfingAlertTimer); window._surfingAlertTimer = null; }
            toast.style.transition = 'opacity 0.22s ease, transform 0.22s ease';
            toast.style.opacity = '0';
            toast.style.transform = dir ? ('translateX(calc(-50% + ' + (dir * 220) + 'px))') : 'translateX(-50%) translateY(-20px)';
        };
        toast._dismissToast = dismissToast;

        toast.addEventListener('touchstart', function (ev) {
            if (!ev.touches || !ev.touches[0]) return;
            _swipeState.startX = ev.touches[0].clientX;
            _swipeState.dx = 0;
            _swipeState.dragging = true;
            _swipeState.dragged = false;
            toast.style.transition = 'none';
        }, { passive: true });
        toast.addEventListener('touchmove', function (ev) {
            if (!_swipeState.dragging || !ev.touches || !ev.touches[0]) return;
            _swipeState.dx = ev.touches[0].clientX - _swipeState.startX;
            if (Math.abs(_swipeState.dx) > 8) _swipeState.dragged = true;
            toast.style.transform = 'translateX(calc(-50% + ' + _swipeState.dx + 'px))';
            toast.style.opacity = String(Math.max(0.2, 1 - Math.abs(_swipeState.dx) / 160));
        }, { passive: true });
        toast.addEventListener('touchend', function () {
            if (!_swipeState.dragging) return;
            _swipeState.dragging = false;
            if (Math.abs(_swipeState.dx) > 45) {
                dismissToast(_swipeState.dx > 0 ? 1 : -1);
            } else {
                toast.style.transition = 'opacity 0.2s ease, transform 0.2s ease';
                toast.style.transform = 'translateX(-50%) translateY(0)';
                toast.style.opacity = '1';
            }
        }, { passive: true });
        toast._getWasDragged = function () { return _swipeState.dragged; };
    }
    var actIcon = '🏠';
    var lower = (activityText || '').toLowerCase();
    if (lower.includes('report')) actIcon = '📊';
    else if (lower.includes('cart')) actIcon = '🛍️';
    else if (lower.includes('viewing') || lower.includes('product')) actIcon = '👗';
    else if (lower.includes('logged in') || lower.includes('b2b')) actIcon = '🆕';

    toast.innerHTML = `<span style="background:#10b981; width:8px; height:8px; border-radius:50%; display:inline-block; flex-shrink:0;"></span>
                       <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;"><span style="color:#38bdf8;">${esc(customerTitle)}</span>: <span style="color:#fde047;">${actIcon} ${esc(activityText)}</span></span>
                       <button type="button" onclick="event.stopPropagation(); var t=document.getElementById('dsAdminSurfingAlert'); if(t&&t._dismissToast) t._dismissToast(0);" style="background:rgba(255,255,255,0.14); border:none; color:#cbd5e1; width:18px; height:18px; border-radius:50%; font-size:11px; line-height:1; cursor:pointer; flex-shrink:0; display:inline-flex; align-items:center; justify-content:center;" title="Clear">&times;</button>`;
    toast.style.transition = 'opacity 0.28s ease, transform 0.28s ease';
    toast.style.opacity = '1';
    toast.style.transform = 'translateX(-50%) translateY(0)';
    toast.onclick = function () {
        if (toast._getWasDragged && toast._getWasDragged()) return;
        if (toast._dismissToast) toast._dismissToast(0);
        if (typeof window.openLiveAdmin === 'function') window.openLiveAdmin();
    };

    if (window._surfingAlertTimer) clearTimeout(window._surfingAlertTimer);
    window._surfingAlertTimer = setTimeout(function () {
        if (toast && toast._dismissToast) toast._dismissToast(0);
    }, 6000);
};

window.triggerNewUserAdminAlert = function (phone, name, station, isFromNativePush) {
    if (!window.isSuperAdmin && !window.isAdmin && localStorage.getItem('dsIsAdmin') !== 'true') return;
    var p10 = String(phone || '').replace(/\D/g, '').slice(-10);
    var key = p10 || String(name || 'new_user');
    window._notifiedNewUsers = window._notifiedNewUsers || {};
    var now = Date.now();
    if (window._notifiedNewUsers[key] && (now - window._notifiedNewUsers[key] < 300000)) return;
    window._notifiedNewUsers[key] = now;

    var label = (name || 'New User') + (station ? ' (' + station + ')' : '');
    if (typeof window.showSuperAdminSurfingAlert === 'function') {
        window.showSuperAdminSurfingAlert(label, 'New User Logged In • Tap to Link & Set B2B');
    }

    if (!isFromNativePush && window.Capacitor && window.Capacitor.isNativePlatform() && window.Capacitor.Plugins && window.Capacitor.Plugins.CallMonitor && typeof window.Capacitor.Plugins.CallMonitor.showNewUserNotification === 'function') {
        window.Capacitor.Plugins.CallMonitor.showNewUserNotification({
            title: '🆕 New User Logged In',
            body: label + (phone ? ' • ' + phone : '') + ' — Tap to link party & assign B2B pricing',
            phone: String(phone || '')
        }).catch(function () { });
    }
};

window.initSuperAdminLiveSurfingMonitor = function () {
    if (!window.isSuperAdmin && !window.isAdmin && localStorage.getItem('dsIsAdmin') !== 'true') return;
    if (window._liveSurfingListenerAttached) return;
    window._liveSurfingListenerAttached = true;

    try {
        if (typeof firebase === 'undefined' || !firebase.firestore) return;
        var myUid = typeof getActiveUserId === 'function' ? getActiveUserId() : '';
        var knownActivities = {};
        var liveBaselineReady = false;
        var lastNativeLiveAlertAt = {};
        var usersMonitorStartMs = Date.now();
        var usersSnapshotInitialized = false;

        function isSelectedOnBehalf(docId, nameHint) {
            try {
                var ob = JSON.parse(localStorage.getItem('ds_active_on_behalf') || 'null');
                if (!ob) return false;
                var obP10 = String(ob.phone || '').replace(/\D/g, '').slice(-10);
                var docP10 = String(docId || '').replace(/\D/g, '').slice(-10);
                if (obP10.length === 10 && docP10.length === 10 && obP10 === docP10) return true;
                if (nameHint && ob.name && String(nameHint).trim().toUpperCase() === String(ob.name).trim().toUpperCase()) return true;
            } catch (e) { }
            return false;
        }

        function notifyLiveWatcher(docId, cName, cStation, act) {
            var p10 = String(docId || '').replace(/\D/g, '').slice(-10);
            if (p10 === '9998232380' || p10 === '9712277640' || p10 === '9328193525') return;
            if (isSelectedOnBehalf(docId, cName)) return;
            var prevAct = knownActivities[docId];
            if (prevAct === act) return;
            knownActivities[docId] = act;
            if (!liveBaselineReady && prevAct === undefined) return;

            var label = (cName || 'Customer') + (cStation && cStation !== 'Unknown' ? ' (' + cStation + ')' : '');
            window.showSuperAdminSurfingAlert(label, act);

            var nowMs = Date.now();
            if (!lastNativeLiveAlertAt[docId] || (nowMs - lastNativeLiveAlertAt[docId]) > 180000) {
                lastNativeLiveAlertAt[docId] = nowMs;
                if (window.Capacitor && window.Capacitor.isNativePlatform() && window.Capacitor.Plugins && window.Capacitor.Plugins.CallMonitor && typeof window.Capacitor.Plugins.CallMonitor.showNewUserNotification === 'function') {
                    window.Capacitor.Plugins.CallMonitor.showNewUserNotification({
                        title: '👀 Live: ' + label,
                        body: act + ' — Tap to open Live Customer',
                        phone: String(docId || '')
                    }).catch(function () { });
                }
            }
        }

        var runRestLivePoll = async function () {
            if (!window.isSuperAdmin || typeof window.fetchWithRetry !== 'function') return;
            try {
                var tok = (typeof getCachedAuthToken === 'function') ? await getCachedAuthToken(false) : '';
                var hdrs = Object.assign({ 'Content-Type': 'application/json' }, tok ? { 'Authorization': 'Bearer ' + tok } : {});
                var cutoff = new Date(Date.now() - 90000).toISOString();
                var qRes = await window.fetchWithRetry("https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents:runQuery", {
                    method: 'POST',
                    headers: hdrs,
                    body: JSON.stringify({
                        structuredQuery: {
                            from: [{ collectionId: "LiveSessions" }],
                            where: { fieldFilter: { field: { fieldPath: "lastActive" }, op: "GREATER_THAN_OR_EQUAL", value: { timestampValue: cutoff } } },
                            limit: 30
                        }
                    })
                }, 1);
                var rows = qRes && qRes.ok ? await qRes.json() : [];
                (Array.isArray(rows) ? rows : []).forEach(function (r) {
                    if (!r.document || !r.document.fields) return;
                    var f = r.document.fields;
                    var docId = r.document.name.split('/').pop();
                    var uVal = f.user ? f.user.stringValue : docId;
                    if (!uVal || uVal === myUid || (f.isAdmin && f.isAdmin.booleanValue) || (f.isStaff && f.isStaff.booleanValue)) return;
                    var act = (f.currentActivity && f.currentActivity.stringValue) || (f.currentProduct && f.currentProduct.stringValue ? 'Viewing Product' : 'Browsing Catalog');
                    var cName = (f.customerName && f.customerName.stringValue) || uVal || 'Customer';
                    var cSt = (f.customerStation && f.customerStation.stringValue) || '';
                    notifyLiveWatcher(docId, cName, cSt, act);
                });
                liveBaselineReady = true;
            } catch (e) { }
        };
        window._pollLiveSurfingNow = runRestLivePoll;

        function startRestLivePoller() {
            if (window._liveSurfingRestPoller) return;
            runRestLivePoll();
            window._liveSurfingRestPoller = setInterval(runRestLivePoll, 10000);
        }

        if (window.Capacitor && window.Capacitor.isNativePlatform()) {
            startRestLivePoller();
        }

        firebase.firestore().collection('LiveSessions')
            .onSnapshot(function (snapshot) {
                if (window._liveSurfingRestPoller) {
                    clearInterval(window._liveSurfingRestPoller);
                    window._liveSurfingRestPoller = null;
                }
                var now = Date.now();
                snapshot.docChanges().forEach(function (change) {
                    if (change.type === 'added' || change.type === 'modified') {
                        var d = change.doc.data();
                        if (!d || d.user === myUid || d.isAdmin === true || d.isStaff === true) return;

                        var lastActiveMillis = 0;
                        if (d.lastActive) {
                            if (typeof d.lastActive.toMillis === 'function') lastActiveMillis = d.lastActive.toMillis();
                            else if (d.lastActive.seconds) lastActiveMillis = d.lastActive.seconds * 1000;
                            else if (typeof d.lastActive === 'number') lastActiveMillis = d.lastActive;
                        }
                        if (now - lastActiveMillis > 90000) return;

                        var act = d.currentActivity || (d.currentProduct ? 'Viewing Product' : 'Browsing Catalog');
                        notifyLiveWatcher(change.doc.id, d.customerName || d.user || 'Customer', d.customerStation || '', act);
                    }
                });
                liveBaselineReady = true;
            }, function (err) {
                console.warn("LiveSessions monitor skipped:", err);
                startRestLivePoller();
            });

        firebase.firestore().collection('Users')
            .onSnapshot(function (snapshot) {
                if (!usersSnapshotInitialized) {
                    usersSnapshotInitialized = true;
                    return;
                }
                snapshot.docChanges().forEach(function (change) {
                    if (change.type === 'added') {
                        var d = change.doc.data() || {};
                        if (d.isAdmin === true || d.isStaff === true) return;
                        if (d.autoLinkedFromERP !== true && (d.isApproved === true || d.approvalStatus === 'approved' || d.approvedByAdmin || d.updatedByAdmin || (!d.phone && !d.createdAt))) return;
                        var uPhone = d.phone || change.doc.id;
                        var uName = d.firm || d.linkedAccountName || d.name || 'New Customer';
                        if (isSelectedOnBehalf(uPhone, uName)) return;
                        var createdMs = 0;
                        if (d.createdAt && typeof d.createdAt.toMillis === 'function') createdMs = d.createdAt.toMillis();
                        else if (d.createdAt && d.createdAt.seconds) createdMs = d.createdAt.seconds * 1000;
                        if (createdMs && createdMs < usersMonitorStartMs - 120000) return;
                        window.triggerNewUserAdminAlert(uPhone, uName, d.station || '', false);
                    }
                });
            }, function (err) {
                console.warn("Users monitor skipped:", err);
            });
    } catch (e) { }
};

window.refreshLiveApprovalBoxes = function () {
    var boxes = document.querySelectorAll('[id^="approval_box_"]');
    boxes.forEach(function (box) {
        var docId = box.getAttribute('data-doc-id');
        var safeDocId = box.getAttribute('data-safe-id');
        if (docId && safeDocId && window.adminCustomerCache && window.adminCustomerCache[docId]) {
            var uData = window.adminCustomerCache[docId];
            if (!uData.isApproved && uData.approvalStatus !== 'approved' && uData.matchedAccounts && uData.matchedAccounts.length) {
                box.innerHTML = window.renderApprovalBoxHtml(docId, safeDocId, uData);
            }
        }
    });
};

window.getPhoneKey = function (p) {
    if (!p) return '';
    var s = String(p).replace(/\D/g, '');
    if (s.startsWith('91') && s.length > 10) s = s.substring(2);
    return s;
};
var getPhoneKey = window.getPhoneKey;

window.selectPartyFromLive = function (docId) {
    var pKey = getPhoneKey(docId) || docId;
    var uData = (window.adminCustomerCache && (window.adminCustomerCache[docId] || window.adminCustomerCache[pKey])) || null;
    var accCode = uData ? (uData.linkedAccount || uData.linkedAccountName) : null;
    var cust = null;
    if (accCode && window._compiledCustomersList) {
        var codeUpper = String(accCode).trim().toUpperCase();
        cust = window._compiledCustomersList.find(x => String(x.c || '').trim().toUpperCase() === codeUpper || String(x.n || '').trim().toUpperCase() === codeUpper);
    }
    if (!cust && window._compiledCustomersList) {
        var p10 = String(docId).replace(/\D/g, '').slice(-10);
        cust = window._compiledCustomersList.find(x => {
            var rawList = Array.isArray(x.cleanPhones) && x.cleanPhones.length ? x.cleanPhones : (Array.isArray(x.phones) && x.phones.length ? x.phones : (x.p || x.phone ? String(x.p || x.phone).split(/[,;/ ]+/) : []));
            return rawList.some(num => String(num || '').replace(/\D/g, '').slice(-10) === p10);
        });
    }
    if (cust) {
        if (uData && uData.pricingTier) cust.pricingTier = uData.pricingTier;
        window.closeLiveAdmin();
        window.selectPartyForOrder(cust);
    } else {
        alert("Account is not yet linked to an ERP customer. Please approve & link first.");
    }
};

window.updateCustomerPricingTier = async function (docId, partyCode, newTier) {
    if (!window.isSuperAdmin) {
        alert('Access Denied: Only Super Admin can change Customer Pricing Tier.');
        return;
    }
    try {
        var validTier = (newTier === 'super_b2b' || newTier === 'b2b') ? newTier : 'retail';
        var pKey = getPhoneKey(docId) || docId;
        if (!window.adminCustomerCache) window.adminCustomerCache = {};
        if (!window.adminCustomerCache[docId]) window.adminCustomerCache[docId] = {};
        window.adminCustomerCache[docId].pricingTier = validTier;
        if (pKey) {
            if (!window.adminCustomerCache[pKey]) window.adminCustomerCache[pKey] = {};
            window.adminCustomerCache[pKey].pricingTier = validTier;
        }

        var token = await getCachedAuthToken(true);
        var headers = Object.assign({ 'Content-Type': 'application/json' }, token ? { 'Authorization': 'Bearer ' + token } : {});
        var patchBody = JSON.stringify({ fields: { pricingTier: { stringValue: validTier } } });
        var clean10 = String(docId || '').replace(/\D/g, '').slice(-10);

        var writeTasks = [];

        // 1. Update PartyLinks
        if (partyCode) {
            var safeCode = encodeURIComponent(String(partyCode).trim().toUpperCase().replace(/[\/\.]/g, '_'));
            var partyPatchUrl = "https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/PartyLinks/" + safeCode + "?updateMask.fieldPaths=pricingTier";
            writeTasks.push(
                fetch(partyPatchUrl, { method: "PATCH", headers: headers, body: patchBody })
                    .then(function (r) { if (!r.ok) throw new Error('PartyLinks HTTP ' + r.status); })
            );

            try {
                var localBackup = JSON.parse(localStorage.getItem('ds_party_links_backup') || '{}');
                var cUpper = String(partyCode).trim().toUpperCase();
                if (!localBackup[cUpper]) localBackup[cUpper] = {};
                localBackup[cUpper].pricingTier = validTier;
                if (clean10.length === 10) {
                    if (!localBackup[clean10]) localBackup[clean10] = {};
                    localBackup[clean10].pricingTier = validTier;
                    if (!localBackup['+91' + clean10]) localBackup['+91' + clean10] = {};
                    localBackup['+91' + clean10].pricingTier = validTier;
                }
                localStorage.setItem('ds_party_links_backup', JSON.stringify(localBackup));
            } catch (e) { }
        }

        // 2. Update LiveSessions & Users across all phone key variants
        var possibleIds = [docId];
        if (clean10.length === 10) {
            possibleIds.push(clean10);
            possibleIds.push('+91' + clean10);
        }
        possibleIds = [...new Set(possibleIds.filter(Boolean))];

        var isGuestId = String(docId || '').startsWith('guest_');
        possibleIds.forEach(function (pId) {
            var lpUrl = "https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/LiveSessions/" + encodeURIComponent(pId) + "?updateMask.fieldPaths=pricingTier";
            writeTasks.push(fetch(lpUrl, { method: "PATCH", headers: headers, body: patchBody }).catch(function () { }));

            if (!isGuestId && !String(pId).startsWith('guest_')) {
                var uUrl = "https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/Users/" + encodeURIComponent(pId) + "?updateMask.fieldPaths=pricingTier";
                writeTasks.push(fetch(uUrl, { method: "PATCH", headers: headers, body: patchBody }).catch(function () { }));
            }
        });

        await Promise.all(writeTasks);
        window._forceLiveMetaRefresh = true;

        // 3. Immediately switch active tier ONLY if updated customer matches active Order-On-Behalf
        var activeOnBehalf = null;
        try { activeOnBehalf = JSON.parse(localStorage.getItem('ds_active_on_behalf') || 'null'); } catch (e) { }
        var isMatchedActiveOnBehalf = Boolean(activeOnBehalf && (activeOnBehalf.firm === partyCode || activeOnBehalf.phone === docId || (clean10 && String(activeOnBehalf.phone || '').includes(clean10))));
        if (isMatchedActiveOnBehalf) {
            activeOnBehalf.pricingTier = validTier;
            localStorage.setItem('ds_active_on_behalf', JSON.stringify(activeOnBehalf));
            if (typeof window.setPricingTier === 'function') {
                window.setPricingTier(validTier, true);
            }
            if (typeof applyFilter === 'function') {
                applyFilter();
            } else if (typeof renderProductGrid === 'function' && typeof displayList !== 'undefined' && Array.isArray(displayList)) {
                renderProductGrid(displayList);
            }
        }

        var tierName = validTier === 'super_b2b' ? 'Super B2B (Col AC)' : (validTier === 'b2b' ? 'B2B (Col AB)' : 'Retail (Col J)');
        alert(`✅ Pricing Tier for ${partyCode || docId} updated to: ${tierName}`);
    } catch (err) {
        console.error("updateCustomerPricingTier error:", err);
        if (typeof window.logAppError === 'function') window.logAppError('updateCustomerPricingTier', err.message || String(err));
        alert('❌ Failed to update pricing tier: ' + (err.message || err));
    }
};

// 📋 Render Account Approval & Linking Card
window.renderApprovalBoxHtml = function (docId, safeDocId, uData) {
    if (!uData || uData.isAdmin || uData.role === 'admin') return '';
    var isApproved = !!(uData.isApproved || uData.approvalStatus === 'approved');
    var isAgent = uData.role === 'agent';

    if (isApproved) {
        var approvedDate = uData.approvedAt ? new Date(uData.approvedAt).toLocaleDateString('en-IN') : 'Approved';
        var accLabel = uData.linkedAccountName ? `${uData.linkedAccountName} (${uData.linkedAccount})` : (uData.linkedAccount || 'Account Verified');
        var custTier = uData.pricingTier || 'b2b';
        return `
            <div style="font-size:11px; color:#065f46; background:#ecfdf5; border:1px solid #a7f3d0; padding:6px 10px; border-radius:6px; margin-top:8px;">
                <div style="display:flex; justify-content:space-between; align-items:center;">
                    <div>
                        <i class="fas fa-check-circle" style="color:#059669;"></i> <b>Linked Permanently:</b> ${esc(accLabel)}
                        <div style="font-size:10px; color:#047857; margin-top:2px;">
                            Approved by: <b>${esc(uData.approvedByAdmin || 'Admin')}</b> on ${approvedDate}
                        </div>
                    </div>
                    <span style="background:${isAgent ? '#7c3aed' : '#059669'}; color:#fff; font-size:10px; font-weight:bold; padding:2px 7px; border-radius:4px;">
                        ${isAgent ? 'AGENT APPROVED' : 'APPROVED'}
                    </span>
                </div>
                ${window.isSuperAdmin ? `<div style="display:flex; align-items:center; gap:6px; margin-top:6px; padding-top:6px; border-top:1px dashed #a7f3d0;">
                    <span style="font-size:10.5px; font-weight:bold; color:#065f46;">Pricing Tier:</span>
                    <select onchange="window.updateCustomerPricingTier('${docId}', '${esc(uData.linkedAccount)}', this.value)" style="font-size:10.5px; font-weight:bold; padding:2px 6px; border-radius:4px; border:1px solid #a7f3d0; background:#fff; color:#065f46; cursor:pointer;">
                        <option value="b2b" ${custTier === 'b2b' ? 'selected' : ''}>B2B (Col AB)</option>
                        <option value="super_b2b" ${custTier === 'super_b2b' ? 'selected' : ''}>Super B2B (Col AC)</option>
                        <option value="retail" ${custTier === 'retail' ? 'selected' : ''}>Retail (Col J)</option>
                    </select>
                </div>` : ''}
            </div>
        `;
    }

    var matches = uData.matchedAccounts || [];
    var unregTier = uData.pricingTier || 'retail';
    var tierPickerHtml = window.isSuperAdmin ? `
        <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin-top:8px; padding:6px 10px; background:#f8fafc; border:1px solid #cbd5e1; border-radius:6px;">
            <span style="font-size:10.5px; font-weight:bold; color:#334155;">Pricing Tier:</span>
            <select onchange="window.updateCustomerPricingTier('${docId}', '', this.value)" style="font-size:10.5px; font-weight:bold; padding:3px 7px; border-radius:4px; border:1px solid #94a3b8; background:#fff; color:#0f172a; cursor:pointer;">
                <option value="retail" ${unregTier === 'retail' ? 'selected' : ''}>Retail (Col J)</option>
                <option value="b2b" ${unregTier === 'b2b' ? 'selected' : ''}>B2B (Col AB)</option>
                <option value="super_b2b" ${unregTier === 'super_b2b' ? 'selected' : ''}>Super B2B (Col AC)</option>
            </select>
        </div>
    ` : '';
    if (matches.length === 0) return tierPickerHtml;

    if (matches.length === 1) {
        var m = matches[0];
        var mRole = (m.role === 'agent' || m.isAgent) ? 'agent' : 'customer';
        var cleanCode = (m.code || '').replace(/'/g, "\\'");
        var cleanName = (m.name || '').replace(/'/g, "\\'");
        var mCodeUpper = String(m.code || '').trim().toUpperCase();
        var mNameUpper = String(m.name || '').trim().toUpperCase();
        var sCust = (window._compiledCustomersList || []).find(x => {
            var xc = String(x.c || '').trim().toUpperCase();
            var xn = String(x.n || '').trim().toUpperCase();
            return (mCodeUpper && xc === mCodeUpper) || (mNameUpper && xn === mNameUpper);
        });
        var sGst = (m.gst || (sCust ? (sCust.g || sCust.gst) : '') || '').trim();
        var sSalesNum = Number(
            (sCust && (sCust.totDr || sCust.totalDebit || sCust.totalSales)) ||
            m.totalSales || m.totalDebit || m.sales || m.totDr || 0
        );
        var sSales = sSalesNum > 0 ? ('₹ ' + sSalesNum.toLocaleString('en-IN')) : (sCust ? '₹ 0' : '');
        return `
            <div style="background:#fffbeb; border:1px solid #fde68a; padding:8px 10px; border-radius:6px; margin-top:8px;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
                    <span style="font-size:11px; font-weight:bold; color:#92400e;">
                        <i class="fas fa-clock"></i> PENDING APPROVAL
                    </span>
                    <span style="background:${mRole === 'agent' ? '#ede9fe; color:#6b21a8' : '#e0e7ff; color:#3730a3'}; font-size:10px; font-weight:bold; padding:1px 6px; border-radius:3px;">
                        ${mRole === 'agent' ? 'AGENT' : 'CUSTOMER'}
                    </span>
                </div>
                <div style="font-size:12px; color:#1e293b; margin-bottom:4px; display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                    <b>Auto-Matched:</b> ${esc(m.name)} ${m.station ? '(' + esc(m.station) + ')' : ''} [${esc(m.code)}]
                    <span onclick="event.stopPropagation(); window.openCustomerReportsModal('${esc(m.code)}')" style="background:#fdf2f8; border:1px solid #fbcfe8; color:#be185d; border-radius:3px; font-size:9px; font-weight:bold; padding:1px 5px; cursor:pointer; display:inline-flex; align-items:center; gap:2px;" title="View ERP details for ${esc(m.name)}">
                        <i class="fas fa-chart-line"></i> ERP
                    </span>
                </div>
                <div style="display:flex; gap:6px; align-items:center; margin-bottom:6px; font-size:10px; flex-wrap:wrap;">
                    ${sGst ? `<span style="background:#e0f2fe; color:#0369a1; padding:1px 5px; border-radius:3px; font-weight:600;"><i class="fas fa-file-invoice" style="font-size:9px;"></i> GST: ${esc(sGst)}</span>` : `<span style="background:#f1f5f9; color:#64748b; padding:1px 5px; border-radius:3px; font-size:9px;">GST: Unregistered</span>`}
                    ${sSales ? `<span style="background:#fef3c7; color:#92400e; padding:1px 5px; border-radius:3px; font-weight:bold;"><i class="fas fa-rupee-sign" style="font-size:9px;"></i> Sales: ${sSales}</span>` : `<span style="background:#fef3c7; color:#92400e; padding:1px 5px; border-radius:3px; font-weight:bold;"><i class="fas fa-rupee-sign" style="font-size:9px;"></i> Sales: ₹ 0</span>`}
                </div>
                <button type="button" onclick="window.approveUserAccount('${docId}', '${cleanCode}', '${cleanName}', '${mRole}')"
                        style="background:#059669; color:#fff; border:none; padding:5px 12px; border-radius:5px; font-size:11px; font-weight:bold; cursor:pointer; display:inline-flex; align-items:center; gap:5px; box-shadow:0 1px 2px rgba(0,0,0,0.1);">
                    <i class="fas fa-check-circle"></i> Approve &amp; Link Permanently
                </button>
                ${tierPickerHtml}
            </div>
        `;
    }

    // Multiple matched accounts (2, 3+)
    return `
        <div style="background:#fffbeb; border:1px solid #fde68a; padding:8px 10px; border-radius:6px; margin-top:8px;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
                <span style="font-size:11px; font-weight:bold; color:#92400e;">
                    <i class="fas fa-clock"></i> PENDING APPROVAL
                </span>
                <span style="background:#be185d; color:#fff; font-size:10px; font-weight:bold; padding:2px 7px; border-radius:4px;">
                    ${matches.length} ACCOUNTS MATCHED
                </span>
            </div>
            <div style="font-size:11px; font-weight:bold; color:#1e293b; margin-bottom:4px;">
                Select account to link permanently to ${docId}:
            </div>
            <div style="display:flex; flex-direction:column; gap:4px; margin-bottom:8px;">
                ${matches.map((acc, idx) => {
        var aRole = (acc.role === 'agent' || acc.isAgent) ? 'agent' : 'customer';
        var accCodeUpper = String(acc.code || '').trim().toUpperCase();
        var accNameUpper = String(acc.name || '').trim().toUpperCase();
        var custInfo = (window._compiledCustomersList || []).find(x => {
            var xc = String(x.c || '').trim().toUpperCase();
            var xn = String(x.n || '').trim().toUpperCase();
            return (accCodeUpper && xc === accCodeUpper) || (accNameUpper && xn === accNameUpper);
        });
        var gstNum = (acc.gst || (custInfo ? (custInfo.g || custInfo.gst) : '') || '').trim();
        var salesAmt = Number(
            (custInfo && (custInfo.totDr || custInfo.totalDebit || custInfo.totalSales)) ||
            acc.totalSales || acc.totalDebit || acc.sales || acc.totDr || 0
        );
        var totalSalesVal = salesAmt > 0 ? ('₹ ' + salesAmt.toLocaleString('en-IN')) : (custInfo ? '₹ 0' : '');
        return `
                        <label style="display:flex; align-items:flex-start; gap:8px; background:#fff; border:1px solid #cbd5e1; padding:6px 8px; border-radius:5px; cursor:pointer;">
                            <input type="radio" name="link_acc_${safeDocId}" value="${esc(acc.code)}" ${idx === 0 ? 'checked' : ''} data-name="${esc(acc.name)}" data-role="${aRole}" style="margin-top:2px;">
                            <div style="font-size:11px; flex:1; min-width:0;">
                                <div style="display:flex; align-items:center; gap:5px; flex-wrap:wrap;">
                                    <span style="background:${aRole === 'agent' ? '#ede9fe; color:#6b21a8' : '#e0e7ff; color:#3730a3'}; font-size:9px; font-weight:bold; padding:1px 5px; border-radius:2px;">
                                        ${aRole === 'agent' ? 'AGENT' : 'PARTY'}
                                    </span>
                                    <b>${esc(acc.name)}</b> ${acc.station ? '(' + esc(acc.station) + ')' : ''} [${esc(acc.code)}]
                                    <span onclick="event.stopPropagation(); window.openCustomerReportsModal('${esc(acc.code)}')" style="background:#fdf2f8; border:1px solid #fbcfe8; color:#be185d; border-radius:3px; font-size:9px; font-weight:bold; padding:1px 5px; cursor:pointer; display:inline-flex; align-items:center; gap:2px;" title="View ERP details for ${esc(acc.name)}">
                                        <i class="fas fa-chart-line"></i> ERP
                                    </span>
                                </div>
                                <div style="display:flex; gap:6px; align-items:center; margin-top:3px; font-size:10px; flex-wrap:wrap;">
                                    ${gstNum ? `<span style="background:#e0f2fe; color:#0369a1; padding:1px 5px; border-radius:3px; font-weight:600;"><i class="fas fa-file-invoice" style="font-size:9px;"></i> GST: ${esc(gstNum)}</span>` : `<span style="background:#f1f5f9; color:#64748b; padding:1px 5px; border-radius:3px; font-size:9px;">GST: Unregistered</span>`}
                                    ${totalSalesVal ? `<span style="background:#fef3c7; color:#92400e; padding:1px 5px; border-radius:3px; font-weight:bold;"><i class="fas fa-rupee-sign" style="font-size:9px;"></i> Sales: ${totalSalesVal}</span>` : `<span style="background:#fef3c7; color:#92400e; padding:1px 5px; border-radius:3px; font-weight:bold;"><i class="fas fa-rupee-sign" style="font-size:9px;"></i> Sales: ₹ 0</span>`}
                                </div>
                            </div>
                        </label>
                    `;
    }).join('')}
            </div>
            <button type="button" onclick="window.approveUserAccount('${docId}')"
                    style="background:#059669; color:#fff; border:none; padding:6px 14px; border-radius:5px; font-size:11px; font-weight:bold; cursor:pointer; display:inline-flex; align-items:center; gap:5px; box-shadow:0 1px 2px rgba(0,0,0,0.1);">
                <i class="fas fa-check-circle"></i> Approve Selected &amp; Link Permanently
            </button>
            ${tierPickerHtml}
        </div>
    `;
};

// ✍️ Approve and Permanently Link User Account
window.approveUserAccount = async function (docId, directCode, directName, directRole) {
    if (!window.hasCRMAccess || !window.hasCRMAccess()) {
        alert("🔒 CRM/Admin access required.");
        return;
    }

    var safeId = docId.replace(/\+/g, '').replace(/[^a-zA-Z0-9_]/g, '_');
    var selectedCode = directCode || '';
    var selectedName = directName || '';
    var selectedRole = directRole || 'customer';

    if (!selectedCode) {
        var radios = document.getElementsByName('link_acc_' + safeId);
        if (radios && radios.length > 0) {
            for (var i = 0; i < radios.length; i++) {
                if (radios[i].checked) {
                    selectedCode = radios[i].value;
                    selectedName = radios[i].getAttribute('data-name') || radios[i].value;
                    selectedRole = radios[i].getAttribute('data-role') || 'customer';
                    break;
                }
            }
        }
    }

    if (!selectedCode && window.adminCustomerCache && window.adminCustomerCache[docId]) {
        var c = window.adminCustomerCache[docId];
        if (c && typeof c === 'object') {
            selectedCode = c.linkedAccount || c.accountCode || docId;
            selectedName = c.linkedAccountName || c.name || docId;
            selectedRole = c.role || 'customer';
        }
    }

    var adminName = "Admin";
    try {
        var ownCd = JSON.parse(localStorage.getItem('dsAdminOwnProfile') || 'null');
        var myCd = JSON.parse(localStorage.getItem('dsCustomerDetails') || 'null');
        if (ownCd && ownCd.name && !ownCd.onBehalf) {
            adminName = `${ownCd.name} (${activeUser || ''})`.trim();
        } else if (myCd && myCd.name && !myCd.onBehalf) {
            adminName = `${myCd.name} (${activeUser || ''})`.trim();
        } else {
            adminName = activeUser ? `Admin (${activeUser})` : "Admin";
        }
    } catch (e) { }

    if (!confirm(`Approve and permanently link account for:\n\nPhone: ${docId}\nAccount: ${selectedName || selectedCode} [${selectedRole.toUpperCase()}]\n\nApproving Admin: ${adminName}`)) {
        return;
    }

    try {
        var token = await getCachedAuthToken(true);
        var headers = { 'Content-Type': 'application/json' };
        if (token) headers['Authorization'] = 'Bearer ' + token;

        var nowIso = new Date().toISOString();
        var targetDocId = (window.adminCustomerCache && window.adminCustomerCache[docId] && window.adminCustomerCache[docId].actualDocId) ? window.adminCustomerCache[docId].actualDocId : docId;
        var clean10 = String(docId).replace(/\D/g, '').slice(-10);
        var possibleIds = [targetDocId, docId];
        if (clean10.length === 10) {
            possibleIds.push(clean10);
            possibleIds.push('+91' + clean10);
        }
        possibleIds = [...new Set(possibleIds.filter(Boolean))];

        var selectedDocId = window.sanitizeDocId ? window.sanitizeDocId(selectedCode) : String(selectedCode || '').trim().toUpperCase().replace(/[\/\.\s]/g, '_');
        var patchBody = {
            fields: {
                approvalStatus: { stringValue: "approved" },
                isApproved: { booleanValue: true },
                approvedByAdmin: { stringValue: adminName },
                approvedAt: { timestampValue: nowIso },
                linkedAccount: { stringValue: selectedCode },
                linkedAccountDocId: { stringValue: selectedDocId },
                linkedAccountName: { stringValue: selectedName },
                role: { stringValue: selectedRole }
            }
        };
        if (window.isSuperAdmin) patchBody.fields.pricingTier = { stringValue: "b2b" };
        var tierMaskSuffix = window.isSuperAdmin ? "&updateMask.fieldPaths=pricingTier" : "";

        for (var pId of possibleIds) {
            try {
                var pUrl = "https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/Users/" + encodeURIComponent(pId) +
                    "?updateMask.fieldPaths=approvalStatus&updateMask.fieldPaths=isApproved&updateMask.fieldPaths=approvedByAdmin&updateMask.fieldPaths=approvedAt&updateMask.fieldPaths=linkedAccount&updateMask.fieldPaths=linkedAccountDocId&updateMask.fieldPaths=linkedAccountName&updateMask.fieldPaths=role" + tierMaskSuffix;
                await fetch(pUrl, { method: "PATCH", headers: headers, body: JSON.stringify(patchBody) });
            } catch (e) { }
            try {
                var lpUrl = "https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/LiveSessions/" + encodeURIComponent(pId) +
                    "?updateMask.fieldPaths=approvalStatus&updateMask.fieldPaths=isApproved&updateMask.fieldPaths=approvedByAdmin&updateMask.fieldPaths=approvedAt&updateMask.fieldPaths=linkedAccount&updateMask.fieldPaths=linkedAccountName&updateMask.fieldPaths=role" + tierMaskSuffix;
                await fetch(lpUrl, { method: "PATCH", headers: headers, body: JSON.stringify(patchBody) });
            } catch (e) { }
        }

        // ☁️ Persist to PartyLinks collection so it survives 2-hour accounting syncs
        if (selectedCode) {
            try {
                var partyDocId = encodeURIComponent(String(selectedCode).trim().toUpperCase().replace(/[\/\.]/g, '_'));
                var partyPatchUrl = "https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/PartyLinks/" + partyDocId +
                    "?updateMask.fieldPaths=partyCode&updateMask.fieldPaths=partyName&updateMask.fieldPaths=phone&updateMask.fieldPaths=role&updateMask.fieldPaths=isApproved&updateMask.fieldPaths=approvalStatus&updateMask.fieldPaths=approvedByAdmin&updateMask.fieldPaths=approvedAt&updateMask.fieldPaths=updatedAt" + tierMaskSuffix;
                var partyPatchBody = {
                    fields: {
                        partyCode: { stringValue: String(selectedCode) },
                        partyName: { stringValue: String(selectedName || selectedCode) },
                        phone: { stringValue: String(docId) },
                        role: { stringValue: String(selectedRole) },
                        isApproved: { booleanValue: true },
                        approvalStatus: { stringValue: "approved" },
                        approvedByAdmin: { stringValue: adminName },
                        approvedAt: { timestampValue: nowIso },
                        updatedAt: { timestampValue: nowIso }
                    }
                };
                if (window.isSuperAdmin) partyPatchBody.fields.pricingTier = { stringValue: "b2b" };
                await fetch(partyPatchUrl, {
                    method: "PATCH",
                    headers: headers,
                    body: JSON.stringify(partyPatchBody)
                });
            } catch (partyErr) {
                console.warn("PartyLinks save error:", partyErr);
            }

            try {
                var existingCachedTierForBackup = (window.adminCustomerCache && window.adminCustomerCache[docId] && window.adminCustomerCache[docId].pricingTier) || 'retail';
                var localPartyLinks = JSON.parse(localStorage.getItem('ds_party_links_backup') || '{}');
                var approvedLinkObj = {
                    code: selectedCode,
                    name: selectedName,
                    phone: docId,
                    role: selectedRole,
                    isApproved: true,
                    approvalStatus: 'approved',
                    approvedByAdmin: adminName,
                    approvedAt: nowIso,
                    pricingTier: window.isSuperAdmin ? 'b2b' : existingCachedTierForBackup
                };
                localPartyLinks[String(selectedCode).trim().toUpperCase()] = approvedLinkObj;
                if (clean10 && clean10.length === 10) {
                    localPartyLinks[clean10] = approvedLinkObj;
                    localPartyLinks['+91' + clean10] = approvedLinkObj;
                }
                localStorage.setItem('ds_party_links_backup', JSON.stringify(localPartyLinks));
            } catch (e) { }
        }

        // Update cache across all docId variants
        if (!window.adminCustomerCache) window.adminCustomerCache = {};
        var existingCachedTier = (window.adminCustomerCache[docId] && window.adminCustomerCache[docId].pricingTier) || 'retail';
        var updatedCacheItem = {
            isApproved: true,
            approvalStatus: 'approved',
            linkedAccount: selectedCode,
            linkedAccountName: selectedName,
            approvedByAdmin: adminName,
            approvedAt: nowIso,
            role: selectedRole,
            pricingTier: window.isSuperAdmin ? 'b2b' : existingCachedTier
        };
        for (var pId of possibleIds) {
            window.adminCustomerCache[pId] = updatedCacheItem;
        }
        window._forceLiveMetaRefresh = true;

        // Re-render UI card
        var box = document.getElementById('approval_box_' + safeId);
        if (box) {
            box.innerHTML = window.renderApprovalBoxHtml(docId, safeId, updatedCacheItem);
        }

        alert(`✅ Account Approved & Linked Permanently!\n\nUser: ${docId}\nLinked to: ${selectedName} [${selectedRole.toUpperCase()}]\nApproved by: ${adminName}`);
    } catch (err) {
        console.error("Approve error:", err);
        alert("Approval failed: " + err.message);
    }
};
