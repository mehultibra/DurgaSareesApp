// ====================================
// 📦 CART CUSTOMER DETAILS & EDIT MODALS
// ====================================

var _currentEditProductId = null;

async function fetchCustomerDetailsFromDB() {
    if (!activeUser) return null;
    try {
        var token = await getCachedAuthToken();
        var headers = {};
        if (token) headers['Authorization'] = 'Bearer ' + token;

        function parseUserDoc(userDoc) {
            if (!userDoc || !userDoc.fields) return null;
            var f = userDoc.fields;
            var existingCd = {};
            try { existingCd = JSON.parse(localStorage.getItem("dsCustomerDetails") || "{}"); } catch (e) { }
            var d = {
                name: f.name ? f.name.stringValue : "",
                firm: f.firm ? f.firm.stringValue : "",
                station: f.station ? f.station.stringValue : "",
                state: f.state ? f.state.stringValue : "",
                phone: f.phone ? f.phone.stringValue : "",
                docId: userDoc.name.split('/').pop(),
                isApproved: f.isApproved ? (f.isApproved.booleanValue === true) : Boolean(existingCd.isApproved === true),
                approvalStatus: f.approvalStatus ? f.approvalStatus.stringValue : (existingCd.approvalStatus || "pending"),
                linkedAccount: f.linkedAccount ? f.linkedAccount.stringValue : (existingCd.linkedAccount || ""),
                linkedAccountName: f.linkedAccountName ? f.linkedAccountName.stringValue : (existingCd.linkedAccountName || ""),
                role: f.role ? f.role.stringValue : (existingCd.role || "customer"),
                pricingTier: f.pricingTier ? f.pricingTier.stringValue : (existingCd.pricingTier || "retail"),
                matchedAccounts: existingCd.matchedAccounts || [],
                agentCustomers: existingCd.agentCustomers || null
            };
            if (f.matchedAccountsJson && f.matchedAccountsJson.stringValue) {
                try { d.matchedAccounts = JSON.parse(f.matchedAccountsJson.stringValue); } catch (e) { }
            }
            localStorage.setItem("dsCustomerDetails", JSON.stringify(d));
            return d;
        }

        var cleanU = String(activeUser || '').trim().replace(/[\s\-\(\)]/g, '');
        var p10 = cleanU.replace(/\D/g, '').slice(-10);
        var variants = [];
        [cleanU, p10.length === 10 ? ('+91' + p10) : '', p10.length === 10 ? p10 : ''].forEach(function (v) {
            if (v && variants.indexOf(v) === -1) variants.push(v);
        });
        var baseUsersUrl = "https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/Users/";
        for (var vi = 0; vi < variants.length; vi++) {
            try {
                var directRes = await fetch(baseUsersUrl + encodeURIComponent(variants[vi]), { headers: headers });
                if (directRes && directRes.ok) {
                    var directDoc = await directRes.json();
                    var parsedDirect = parseUserDoc(directDoc);
                    if (parsedDirect) return parsedDirect;
                }
            } catch (e) { }
        }

        var query = {
            structuredQuery: {
                from: [{ collectionId: "Users" }],
                where: {
                    fieldFilter: {
                        field: { fieldPath: "phone" },
                        op: "EQUAL",
                        value: { stringValue: activeUser }
                    }
                },
                limit: 1
            }
        };
        var res = await fetch("https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents:runQuery", {
            method: "POST",
            headers: headers,
            body: JSON.stringify(query)
        });
        var data = res && res.ok ? await res.json() : null;
        if (data && data.length > 0 && data[0].document) {
            return parseUserDoc(data[0].document);
        }
    } catch (e) { console.error(e); }
    return null;
}

function loadCartCustomerDetails() {
    var detailsBody = document.getElementById('cartCustomerDetailsBody');
    if (!detailsBody) return;

    var stored = localStorage.getItem("dsCustomerDetails");
    if (stored) {
        try {
            var d = JSON.parse(stored);
            renderCustomerDetails(d, detailsBody);
        } catch (e) { }
    } else {
        detailsBody.innerText = "Fetching details...";
        fetchCustomerDetailsFromDB().then(d => {
            if (d) {
                renderCustomerDetails(d, detailsBody);
            } else {
                detailsBody.innerHTML = "<i>No details found. Please edit.</i>";
            }
        });
    }
}

function renderCustomerDetails(d, container) {
    if (!container) return;
    var cd = (typeof window.getEffectiveOrderCustomerDetails === 'function')
        ? window.getEffectiveOrderCustomerDetails()
        : (d || {});

    var primaryName = cd.name || cd.firm || "Select Customer / Party";
    var station = cd.station || "";
    var state = cd.state || "";
    var stationText = [station, (state && state !== station ? state : '')].filter(Boolean).join(', ') || 'N/A';
    var agentText = cd.agent || 'Direct';
    var gstText = cd.gst || 'None';
    var transportText = cd.transport || localStorage.getItem('ds_preferred_transport') || 'Direct';

    var html = `
        <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
            <div style="flex:1; overflow:hidden;">
                <div style="font-size:14px; color:var(--text-main); font-weight:bold; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
                    <i class="fas fa-store" style="color:var(--myntra-pink); margin-right:4px;"></i> ${esc(primaryName)}
                </div>
                <div style="display:flex; flex-wrap:wrap; gap:4px 10px; margin-top:5px; font-size:11px; color:#334155; line-height:1.4;">
                    <div><span style="color:#64748b;">📍 Station:</span> <b>${esc(stationText)}</b></div>
                    <div><span style="color:#64748b;">🤝 Agent:</span> <b>${esc(agentText)}</b></div>
                    <div><span style="color:#64748b;">📋 GST:</span> <b>${esc(gstText)}</b></div>
                </div>
                <div style="margin-top:6px; position:relative; display:flex; align-items:center; gap:6px;">
                    <span style="font-size:11px; color:#64748b; white-space:nowrap;">🚚 Transport:</span>
                    <input type="text" id="orderTransportInput" value="${esc(transportText === 'Direct' ? '' : transportText)}" placeholder="Search transport (${esc(station || 'City')} first)..."
                      autocomplete="off"
                      oninput="if(window.handleTransportSearchInput) window.handleTransportSearchInput(this.value, 'cartTransportResults', null, 'orderTransportInput'); if(window.setOrderTransport) window.setOrderTransport(this.value);"
                      onfocus="if(window.handleTransportSearchInput) window.handleTransportSearchInput(this.value, 'cartTransportResults', null, 'orderTransportInput');"
                      style="flex:1; min-width:0; padding:4px 8px; border:1px solid #cbd5e1; border-radius:6px; font-size:11.5px; font-weight:600; background:#f8fafc; color:#0f172a; outline:none;">
                    <div id="cartTransportResults"
                      style="display:none; position:absolute; left:68px; right:0; top:100%; margin-top:2px; background:#fff; border:1px solid #cbd5e1; border-radius:6px; max-height:175px; overflow-y:auto; z-index:10070; box-shadow:0 8px 20px rgba(0,0,0,0.18);"></div>
                </div>
            </div>
            <i class="fas fa-edit" onclick="openCustomerDetailsModal()" style="cursor:pointer; color:var(--myntra-pink); font-size:18px; padding:4px;" title="Edit Customer Details"></i>
        </div>
    `;
    container.innerHTML = html;
}

async function openCustomerDetailsModal() {
    if (typeof window.updateCustomerPricingUI === 'function') window.updateCustomerPricingUI();
    var d = null;
    var stored = localStorage.getItem("dsCustomerDetails");
    if (stored) {
        try { d = JSON.parse(stored); } catch (e) { }
    }
    var hasAccess = Boolean(window.hasCRMAccess ? window.hasCRMAccess() : (window.isSuperAdmin || window.isAdminMode));
    var isAdmin = hasAccess;

    if (!d && !hasAccess) {
        d = await fetchCustomerDetailsFromDB();
    }

    var selfInfo = (!hasAccess && typeof window.getSelfServiceSelectableParties === 'function')
        ? window.getSelfServiceSelectableParties()
        : null;
    if (selfInfo && selfInfo.isAgentUser && selfInfo.parties.length === 0 && typeof window.ensureSelfServiceAgentParties === 'function') {
        selfInfo = await window.ensureSelfServiceAgentParties();
    }
    var isSelfMultiOrAgent = Boolean(!hasAccess && selfInfo && (selfInfo.isAgentUser || selfInfo.parties.length > 1));

    var cdTitleEl = document.getElementById('cdModalTitleLabel');
    if (cdTitleEl) {
        cdTitleEl.innerHTML = isSelfMultiOrAgent
            ? '<i class="fas fa-store"></i> Select Party'
            : '<i class="fas fa-file-invoice"></i> Order &amp; Party Details';
    }
    var cdSubEl = document.getElementById('cdModalSubText');
    if (cdSubEl) {
        cdSubEl.innerText = isSelfMultiOrAgent
            ? 'Select a party from your list:'
            : 'Select a party to auto-fill details, or edit any field below.';
    }

    // Admin & Staff party search section (never shown to non-CRM users)
    var adminSearchSection = document.getElementById('cdAdminPartySearchSection');
    if (adminSearchSection) {
        adminSearchSection.style.display = hasAccess ? 'block' : 'none';
    }
    var sInp = document.getElementById('cdPartySearch');
    if (sInp) sInp.value = '';
    var sRes = document.getElementById('cdPartySearchResults');
    if (sRes) { sRes.innerHTML = ''; sRes.style.display = 'none'; }
    var sClr = document.getElementById('btnClearCdPartySearch');
    if (sClr) sClr.style.display = 'none';

    // Agent / Multi-Account read-only Party List selector (no search box, no editable details)
    var selfListEl = document.getElementById('cdSelfPartyListSection');
    var formFieldsEl = document.getElementById('cdFormFieldsContainer');
    var saveBtnEl = document.getElementById('btnSaveCustomerDetails');
    if (selfListEl) {
        if (isSelfMultiOrAgent) {
            var activeUpper = String((selfInfo.selectedParty && selfInfo.selectedParty.code) || '').trim().toUpperCase();
            var rowsHtml = '';
            if (selfInfo.isAgentUser) {
                var isAllAct = !activeUpper;
                rowsHtml += `<div onclick="window.selectSelfServiceParty('__ALL__')"
                    style="width:100%; box-sizing:border-box; display:flex; align-items:center; justify-content:space-between; gap:8px; padding:9px 10px; border-radius:8px; cursor:pointer; background:${isAllAct ? '#fdf2f8' : '#fff'}; border:1.5px solid ${isAllAct ? '#be185d' : '#cbd5e1'}; color:#0f172a;">
                    <div style="min-width:0; flex:1;">
                        <div style="font-weight:bold; font-size:12.5px; color:${isAllAct ? '#be185d' : '#0f172a'}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">★ All Brokered Parties</div>
                    </div>
                    ${selfInfo.isApproved ? `<div style="display:flex; align-items:center; gap:4px; flex-shrink:0;">
                        <button type="button" onclick="event.stopPropagation(); window.selectSelfServiceParty('__ALL__', true); window.openSelfPartyReportTab('sales');" style="background:#fdf2f8; color:#be185d; border:1px solid #fbcfe8; padding:3px 7px; border-radius:4px; font-size:10px; font-weight:bold; cursor:pointer;">Sales</button>
                        <button type="button" onclick="event.stopPropagation(); window.selectSelfServiceParty('__ALL__', true); window.openSelfPartyReportTab('outstanding');" style="background:#fff1f2; color:#9f1239; border:1px solid #fecdd3; padding:3px 7px; border-radius:4px; font-size:10px; font-weight:bold; cursor:pointer;">OS</button>
                    </div>` : ''}
                </div>`;
            }
            if (selfInfo.parties.length > 0) {
                rowsHtml += selfInfo.parties.map(function (p) {
                    var isAct = activeUpper && String(p.code || '').trim().toUpperCase() === activeUpper;
                    var safeCode = encodeURIComponent(p.code || p.name || '').replace(/'/g, "%27");
                    return `<div onclick="window.selectSelfServiceParty(decodeURIComponent('${safeCode}'))"
                        style="width:100%; box-sizing:border-box; display:flex; align-items:center; justify-content:space-between; gap:8px; padding:9px 10px; border-radius:8px; cursor:pointer; background:${isAct ? '#fdf2f8' : '#fff'}; border:1.5px solid ${isAct ? '#be185d' : '#cbd5e1'}; color:#0f172a;">
                        <div style="min-width:0; flex:1;">
                            <div style="display:flex; align-items:center; gap:5px;">
                                ${isAct ? '<i class="fas fa-check-circle" style="color:#be185d; font-size:12px; flex-shrink:0;"></i>' : ''}
                                <span style="font-weight:bold; font-size:12.5px; color:${isAct ? '#be185d' : '#0f172a'}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escHtml(p.name || p.code)}</span>
                            </div>
                            ${p.station ? `<div style="font-size:10.5px; color:#64748b; margin-top:2px;"><i class="fas fa-map-marker-alt" style="color:#ef4444; font-size:9px;"></i> ${escHtml(p.station)}</div>` : ''}
                        </div>
                        ${selfInfo.isApproved ? `<div style="display:flex; align-items:center; gap:4px; flex-shrink:0;">
                            <button type="button" onclick="event.stopPropagation(); window.selectSelfServiceParty(decodeURIComponent('${safeCode}'), true); window.openSelfPartyReportTab('sales');" style="background:#fdf2f8; color:#be185d; border:1px solid #fbcfe8; padding:3px 7px; border-radius:4px; font-size:10px; font-weight:bold; cursor:pointer;">Sales</button>
                            <button type="button" onclick="event.stopPropagation(); window.selectSelfServiceParty(decodeURIComponent('${safeCode}'), true); window.openSelfPartyReportTab('outstanding');" style="background:#fff1f2; color:#9f1239; border:1px solid #fecdd3; padding:3px 7px; border-radius:4px; font-size:10px; font-weight:bold; cursor:pointer;">OS</button>
                        </div>` : ''}
                    </div>`;
                }).join('');
            } else if (!selfInfo.isAgentUser) {
                rowsHtml = '<div style="text-align:center; padding:24px; color:#64748b; font-size:12.5px;">No parties linked yet.</div>';
            }
            selfListEl.innerHTML = `<div style="display:flex; flex-direction:column; gap:6px; max-height:58vh; overflow-y:auto; padding-right:2px;">${rowsHtml}</div>`;
            selfListEl.style.display = 'block';
        } else {
            selfListEl.innerHTML = '';
            selfListEl.style.display = 'none';
        }
    }
    if (formFieldsEl) formFieldsEl.style.display = isSelfMultiOrAgent ? 'none' : 'flex';
    if (saveBtnEl) saveBtnEl.style.display = isSelfMultiOrAgent ? 'none' : 'block';

    // Show report or merged report button inside customer details modal
    var repRow = document.getElementById('cdSelectedPartyReportRow');
    var repLbl = document.getElementById('cdSelectedPartyReportLabel');
    var repBtn = document.getElementById('btnCdOpenPartyReport');
    var canShowReportRow = Boolean(hasAccess || (selfInfo && selfInfo.isApproved && ((d && d.linkedAccount) || selfInfo.parties.length > 0)));
    if (repRow && repLbl && repBtn) {
        if (!isSelfMultiOrAgent && canShowReportRow && d && (d.firm || d.name)) {
            var p10 = String(d.phone || '').replace(/\D/g, '').slice(-10);
            var sisters = [];
            var list = window._compiledCustomersList || [];
            if (p10.length === 10) {
                var isDetailsAgent = window.isAgentAccount(d);
                sisters = list.filter(function (x) {
                    if (isDetailsAgent !== window.isAgentAccount(x)) return false;
                    var rawList = Array.isArray(x.cleanPhones) && x.cleanPhones.length ? x.cleanPhones : (Array.isArray(x.phones) && x.phones.length ? x.phones : (x.p || x.phone ? String(x.p || x.phone).split(/[,;/ ]+/) : []));
                    return rawList.some(function (num) { return String(num || '').replace(/\D/g, '').slice(-10) === p10; });
                });
            }
            if (sisters.length > 1) {
                window._currentActivePartySisterAccounts = sisters;
                repLbl.innerHTML = `<i class="fas fa-layer-group"></i> ${escHtml(d.name || d.firm)} (${sisters.length} accounts merged)`;
                repBtn.innerHTML = `<i class="fas fa-chart-line"></i> Merged Report (${sisters.length})`;
                repRow.style.display = 'flex';
            } else {
                window._currentActivePartySisterAccounts = null;
                repLbl.innerHTML = `<i class="fas fa-file-invoice"></i> Reports for ${escHtml(d.name || d.firm)}`;
                repBtn.innerHTML = `<i class="fas fa-chart-line"></i> View Report`;
                repRow.style.display = 'flex';
            }
        } else {
            repRow.style.display = 'none';
        }
    }

    // Pre-load customer directory if admin and list empty
    if (isAdmin && (!window._compiledCustomersList || window._compiledCustomersList.length === 0)) {
        if (typeof window.loadAccountingDirectoryData === 'function') {
            window.loadAccountingDirectoryData(false);
        }
    }

    var nameInp = document.getElementById('cdName');
    if (nameInp) nameInp.value = d ? (d.name || "") : "";
    var firmInp = document.getElementById('cdFirm');
    if (firmInp) firmInp.value = d ? (d.firm || "") : "";

    var phoneInp = document.getElementById('cdPhone');
    if (phoneInp) {
        phoneInp.value = (d && d.phone) ? d.phone : (isAdmin ? "" : (activeUser || ""));
        if (isAdmin) {
            phoneInp.removeAttribute('readonly');
            phoneInp.style.cursor = 'text';
            phoneInp.style.background = '#fff';
        } else {
            phoneInp.setAttribute('readonly', 'readonly');
            phoneInp.style.cursor = 'not-allowed';
            phoneInp.style.background = '#f1f5f9';
        }
    }

    var stInp = document.getElementById('cdStation');
    if (stInp) stInp.value = d ? (d.station || "") : "";
    var agInp = document.getElementById('cdAgent');
    if (agInp) agInp.value = d ? (d.agent || "") : "";
    var trInp = document.getElementById('cdTransport');
    if (trInp) trInp.value = (d && d.transport) ? d.transport : (localStorage.getItem('ds_preferred_transport') || "");
    var gstInp = document.getElementById('cdGst');
    if (gstInp) gstInp.value = d ? (d.gst || "") : "";
    var stateInp = document.getElementById('cdState');
    if (stateInp) stateInp.value = d ? (d.state || "") : "";
    var addrInp = document.getElementById('cdAddress');
    if (addrInp) addrInp.value = d ? (d.address || "") : "";

    var errEl = document.getElementById('cdErr');
    if (errEl) errEl.innerText = "";

    openModal('customerDetailsModal');
}

async function saveCustomerDetails() {
    var btn = document.getElementById('btnSaveCustomerDetails');
    var err = document.getElementById('cdErr');
    var name = document.getElementById('cdName').value.trim();
    var firm = document.getElementById('cdFirm').value.trim();
    var phone = document.getElementById('cdPhone').value.trim();
    var station = document.getElementById('cdStation').value.trim();
    var state = document.getElementById('cdState').value.trim();
    var agent = document.getElementById('cdAgent') ? document.getElementById('cdAgent').value.trim() : "";
    var gst = document.getElementById('cdGst') ? document.getElementById('cdGst').value.trim() : "";
    var address = document.getElementById('cdAddress') ? document.getElementById('cdAddress').value.trim() : "";
    var transport = document.getElementById('cdTransport') ? document.getElementById('cdTransport').value.trim() : "";

    if (!name || !station) {
        if (err) err.innerText = "Please enter Party Name and Station.";
        return;
    }

    if (btn) btn.innerText = "Saving...";
    var hasAccess = Boolean(window.hasCRMAccess ? window.hasCRMAccess() : (window.isSuperAdmin || window.isAdminMode));
    var isAdmin = hasAccess;

    var d = {
        name: name,
        firm: firm || name,
        phone: phone || (hasAccess ? '' : (activeUser || '')),
        station: station,
        state: state,
        agent: agent,
        gst: gst,
        address: address,
        transport: transport,
        onBehalf: hasAccess ? true : false
    };

    if (transport) {
        localStorage.setItem('ds_preferred_transport', transport);
        var tInp = document.getElementById('orderTransportInput');
        if (tInp) tInp.value = transport;
    }

    var stored = localStorage.getItem("dsCustomerDetails");
    var docId = null;
    if (stored) {
        try {
            var existingCd = JSON.parse(stored) || {};
            docId = existingCd.docId;
            if (!hasAccess) {
                d.phone = activeUser || existingCd.phone || '';
                d = Object.assign({}, existingCd, d);
            }
        } catch (e) { }
    } else if (!hasAccess) {
        d.phone = activeUser || d.phone || '';
    }
    if (docId) d.docId = docId;

    // Save locally immediately for fast UI
    localStorage.setItem("dsCustomerDetails", JSON.stringify(d));
    if (hasAccess) {
        localStorage.setItem("ds_active_on_behalf", JSON.stringify(d));
        window.activeOrderOnBehalf = d;
        window.updateOrderOnBehalfBanner();

        // ☁️ Persist party linking and party data to Firebase Firestore (unaffected by 2-hour sync)
        try {
            var partyCodeKey = (d.firm || d.name || '').trim();
            if (partyCodeKey) {
                var cleanCodeKey = partyCodeKey.replace(/[\/\.]/g, '_');
                var nowIso = new Date().toISOString();
                var adminInfo = "Admin";
                try {
                    var myOwn = JSON.parse(localStorage.getItem('dsAdminOwnProfile') || '{}');
                    adminInfo = myOwn.name ? `${myOwn.name} (${activeUser || ''})` : (activeUser || "Admin");
                } catch (e) { }

                var pLinkDoc = {
                    fields: {
                        partyCode: { stringValue: partyCodeKey },
                        partyName: { stringValue: d.name || partyCodeKey },
                        firm: { stringValue: d.firm || d.name || '' },
                        station: { stringValue: d.station || '' },
                        state: { stringValue: d.state || '' },
                        agent: { stringValue: d.agent || '' },
                        transport: { stringValue: d.transport || '' },
                        gst: { stringValue: d.gst || '' },
                        phone: { stringValue: d.phone || '' },
                        address: { stringValue: d.address || '' },
                        updatedAt: { timestampValue: nowIso },
                        updatedByAdmin: { stringValue: adminInfo }
                    }
                };
                var plMask = Object.keys(pLinkDoc.fields).map(function (k) { return 'updateMask.fieldPaths=' + encodeURIComponent(k); }).join('&');
                window.fetchWithRetry("https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/PartyLinks/" + encodeURIComponent(cleanCodeKey) + "?" + plMask, {
                    method: "PATCH",
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(pLinkDoc)
                }).catch(function (e) { console.warn("PartyLinks save error:", e); });

                // If phone is provided, also update/link in Users collection in Firestore
                if (d.phone) {
                    var rawPhone = d.phone.trim().replace(/\D/g, '').slice(-10);
                    var cleanPhoneKey = rawPhone.length === 10 ? ('+91' + rawPhone) : d.phone.trim();
                    var partyDocId = window.sanitizeDocId ? window.sanitizeDocId(partyCodeKey) : String(partyCodeKey || '').trim().toUpperCase().replace(/[\/\.\s]/g, '_');
                    var userPatchDoc = {
                        fields: {
                            linkedAccount: { stringValue: partyCodeKey },
                            linkedAccountDocId: { stringValue: partyDocId },
                            linkedAccountName: { stringValue: d.name || partyCodeKey },
                            station: { stringValue: d.station || '' },
                            state: { stringValue: d.state || '' },
                            agent: { stringValue: d.agent || '' },
                            transport: { stringValue: d.transport || '' },
                            gst: { stringValue: d.gst || '' },
                            name: { stringValue: d.name || partyCodeKey },
                            approvalStatus: { stringValue: 'approved' },
                            isApproved: { booleanValue: true },
                            approvedByAdmin: { stringValue: adminInfo },
                            approvedAt: { timestampValue: nowIso }
                        }
                    };
                    window.fetchWithRetry("https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/Users/" + encodeURIComponent(cleanPhoneKey) +
                        "?updateMask.fieldPaths=linkedAccount&updateMask.fieldPaths=linkedAccountDocId&updateMask.fieldPaths=linkedAccountName&updateMask.fieldPaths=station&updateMask.fieldPaths=state&updateMask.fieldPaths=agent&updateMask.fieldPaths=transport&updateMask.fieldPaths=gst&updateMask.fieldPaths=name&updateMask.fieldPaths=approvalStatus&updateMask.fieldPaths=isApproved&updateMask.fieldPaths=approvedByAdmin&updateMask.fieldPaths=approvedAt", {
                        method: "PATCH",
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(userPatchDoc)
                    }).catch(function (e) { console.warn("Users linking save error:", e); });
                }

                // Update local backup
                try {
                    var backup = JSON.parse(localStorage.getItem('ds_party_links_backup') || '{}');
                    backup[partyCodeKey.toUpperCase()] = {
                        phone: d.phone,
                        state: d.state,
                        station: d.station,
                        agent: d.agent,
                        transport: d.transport,
                        gst: d.gst
                    };
                    localStorage.setItem('ds_party_links_backup', JSON.stringify(backup));
                } catch (e) { }
            }
        } catch (linkErr) {
            console.warn("Failed to persist party link to Firebase:", linkErr);
        }
    }
    loadCartCustomerDetails();

    // If regular user (non-admin), sync profile to Firestore
    if (!isAdmin) {
        try {
            var doc = {
                fields: {
                    name: { stringValue: name },
                    firm: { stringValue: firm },
                    station: { stringValue: station },
                    state: { stringValue: state },
                    phone: { stringValue: d.phone || activeUser || '' }
                }
            };
            if (agent) doc.fields.agent = { stringValue: agent };
            if (gst) doc.fields.gst = { stringValue: gst };
            if (transport) doc.fields.transport = { stringValue: transport };
            if (address) doc.fields.address = { stringValue: address };

            if (docId) {
                await window.fetchWithRetry("https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/Users/" + encodeURIComponent(docId) + "?updateMask.fieldPaths=name&updateMask.fieldPaths=firm&updateMask.fieldPaths=station&updateMask.fieldPaths=state&updateMask.fieldPaths=phone&updateMask.fieldPaths=agent&updateMask.fieldPaths=gst&updateMask.fieldPaths=transport&updateMask.fieldPaths=address", {
                    method: "PATCH",
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(doc)
                });
            } else if (d.phone) {
                doc.fields.createdAt = { timestampValue: new Date().toISOString() };
                var targetUserId = d.phone;
                await window.fetchWithRetry("https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/Users/" + encodeURIComponent(targetUserId) + "?updateMask.fieldPaths=name&updateMask.fieldPaths=firm&updateMask.fieldPaths=station&updateMask.fieldPaths=state&updateMask.fieldPaths=phone&updateMask.fieldPaths=agent&updateMask.fieldPaths=gst&updateMask.fieldPaths=transport&updateMask.fieldPaths=address&updateMask.fieldPaths=createdAt", {
                    method: "PATCH",
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(doc)
                });
                d.docId = targetUserId;
                localStorage.setItem("dsCustomerDetails", JSON.stringify(d));
            }
        } catch (e) { console.error("Firestore save err", e); }
    }

    if (btn) btn.innerText = "SAVE DETAILS";
    closeModals();
}

function toggleCartInlineEdit(productId) {
    window.cartEditingMap = window.cartEditingMap || {};
    window.cartEditingMap[productId] = true;
    openCart(); // Re-render to show input fields
}

function saveCartInlineEdit(productId, closeEdit = true) {
    var rateInput = document.getElementById('ie_rate_' + productId);
    var packInput = document.getElementById('ie_pack_' + productId);

    var items = [];
    for (var k in cart) {
        if (cart[k].p && cart[k].p.id === productId) {
            items.push(cart[k]);
        }
    }

    var origPrice = items.length > 0 ? items[0].p.price : 0;
    var origPacking = items.length > 0 ? items[0].p.packing : "1";

    var matchP = allProducts.find(x => x.id === productId);
    var oldRate = matchP ? (Number(matchP.price) || 0) : (Number(origPrice) || 0);
    var prevB2b = matchP ? (Number(matchP.b2bPrice) || 0) : 0;
    var prevSuperB2b = matchP ? (Number(matchP.superB2bPrice) || 0) : 0;

    var newRate = (window.isSuperAdmin && rateInput) ? (parseFloat(rateInput.value) || 0) : origPrice;
    var newPacking = (window.isSuperAdmin && packInput) ? (packInput.value.trim() || "1") : origPacking;

    items.forEach(item => {
        var safeDesignLabel = item.design || 'DIRECT';
        var qtyInput = document.getElementById('ie_qty_' + productId + '_' + safeDesignLabel);
        if (qtyInput) {
            var newQty = parseInt(qtyInput.value) || 0;
            if (newQty <= 0) {
                delete cart[productId + "_" + item.design];
            } else {
                item.qty = newQty;
                if (!window.isSuperAdmin) {
                    // Regular customer / staff: never modify rate or packing
                } else if (window.isSuperAdmin && !window.isAdminMode) {
                    // Admin in Non-Admin Mode: clone product and update for this cart order only
                    item.p = Object.assign({}, item.p, { price: newRate, packing: newPacking });
                } else if (window.isSuperAdmin && window.isAdminMode) {
                    item.p.price = newRate;
                    item.p.packing = newPacking;
                }
                cart[productId + "_" + item.design] = item;
            }
        }
    });

    if (window.isSuperAdmin && window.isAdminMode) {
        // Save to edited memory so changes persist across cart wipes
        if (items.length > 0) {
            var edited = {};
            try { edited = JSON.parse(localStorage.getItem("dsEditedProducts")) || {}; } catch (e) { }
            edited[items[0].p.name] = { price: newRate, packing: newPacking };
            localStorage.setItem("dsEditedProducts", JSON.stringify(edited));
        }
    }

    var rateChanged = Number(newRate) !== oldRate;
    var staleCartB2b = (Number(newRate) > 0 && prevB2b > 0 && (prevB2b < Number(newRate) * 0.45 || prevB2b > Number(newRate)));
    var staleCartSb2b = (Number(newRate) > 0 && prevSuperB2b > 0 && (prevSuperB2b < Number(newRate) * 0.40 || prevSuperB2b > Number(newRate)));
    if (window.isSuperAdmin && window.isAdminMode) {
        if (matchP) {
            matchP.price = newRate;
            matchP.packing = newPacking;
            if ((rateChanged || !matchP.b2bPrice || !matchP.superB2bPrice || staleCartB2b || staleCartSb2b) && Number(newRate) > 0 && typeof window.calcCategoryTierPrices === 'function') {
                var est = window.calcCategoryTierPrices(matchP.cat, newRate, matchP.id);
                if (est.b2bPrice > 0 && (rateChanged || !matchP.b2bPrice || staleCartB2b)) matchP.b2bPrice = est.b2bPrice;
                if (est.superB2bPrice > 0 && (rateChanged || !matchP.superB2bPrice || staleCartSb2b)) matchP.superB2bPrice = est.superB2bPrice;
            }
        }
    }

    if (typeof window.saveCartToStorage === 'function') window.saveCartToStorage(false);
    else { try { localStorage.setItem("dsCart", JSON.stringify(cart)); } catch (e) { } }

    if (closeEdit) window.cartEditingMap[productId] = false;
    updateCartHeader();
    openCart(); // Re-render to show updated static text

    // 🚀 NEW: 2-WAY SYNC - FIREBASE & EXCEL WEBHOOK
    if (window.isSuperAdmin && window.isAdminMode) {
        if (matchP && matchP.docId) {
            showDevLog("Syncing: " + matchP.name + " -> Rate: " + newRate + " Pack: " + newPacking, false);
            var sentB2b = Number(matchP.b2bPrice) || 0;
            var sentSuperB2b = Number(matchP.superB2bPrice) || 0;
            try { localStorage.setItem("dsOfflineProducts", JSON.stringify(window.allProducts || [])); } catch (e) { }
            // Firebase Live DB Update - Decoupled to support Granular RBAC
            var fbUpdateUrlPrice = "https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/Products/" + encodeURIComponent(matchP.docId) + "?updateMask.fieldPaths=price&updateMask.fieldPaths=b2bPrice&updateMask.fieldPaths=superB2bPrice";
            window.fetchWithRetry(fbUpdateUrlPrice, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ fields: { price: { doubleValue: Number(newRate) || 0 }, b2bPrice: { doubleValue: sentB2b }, superB2bPrice: { doubleValue: sentSuperB2b } } })
            }, 1).then(async res => {
                if (res.ok) showDevLog("✅ Firebase Price Updated", false);
                else {
                    var errCT = await res.text().catch(() => '');
                    showDevLog("❌ FB Err " + res.status, true);
                    if (typeof window.logAppError === 'function') window.logAppError('Cart Product Save Error', 'Price HTTP ' + res.status + ' | ' + matchP.name + ' | ' + errCT.slice(0, 140));
                }
            }).catch(err => {
                showDevLog("FB Net Err: " + err.message, true);
                if (typeof window.logAppError === 'function') window.logAppError('Cart Product Save Error', 'Price Net: ' + err.message + ' | ' + matchP.name);
            });

            var fbUpdateUrlPacking = "https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/Products/" + encodeURIComponent(matchP.docId) + "?updateMask.fieldPaths=packing";
            window.fetchWithRetry(fbUpdateUrlPacking, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ fields: { packing: { stringValue: newPacking } } })
            }, 1).then(async res => {
                if (res.ok) showDevLog("✅ Firebase Packing Updated", false);
                else {
                    var errCP = await res.text().catch(() => '');
                    showDevLog("❌ FB Err " + res.status, true);
                    if (typeof window.logAppError === 'function') window.logAppError('Cart Product Save Error', 'Packing HTTP ' + res.status + ' | ' + matchP.name + ' | ' + errCP.slice(0, 140));
                }
            }).catch(err => {
                showDevLog("FB Net Err: " + err.message, true);
                if (typeof window.logAppError === 'function') window.logAppError('Cart Product Save Error', 'Packing Net: ' + err.message + ' | ' + matchP.name);
            });

            // Excel Webhook Sync via Apps Script
            if (window.DS_APP_SCRIPT_URL) {
                fetch(window.DS_APP_SCRIPT_URL, {
                    method: 'POST',
                    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                    body: JSON.stringify({
                        action: 'updateProductDetails',
                        productName: matchP.name,
                        price: newRate,
                        b2bPrice: sentB2b,
                        superB2bPrice: sentSuperB2b,
                        packing: newPacking,
                        section: matchP.section || 'sarees'
                    })
                }).then(r => r.json())
                    .then(data => {
                        if (!data.success) {
                            var cartSheetErr = data.msg || data.error || 'Unknown';
                            showDevLog("❌ Excel Err: " + cartSheetErr, true);
                            if (typeof window.logAppError === 'function') window.logAppError('Cart Product Sheet Error', cartSheetErr + ' | ' + matchP.name);
                            if (/not found/i.test(cartSheetErr)) {
                                if (typeof window.logAppError === 'function') window.logAppError('Cart Product Sheet Fallback', 'createProduct triggered for ' + matchP.name);
                                fetch(window.DS_APP_SCRIPT_URL, {
                                    method: 'POST',
                                    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                                    body: JSON.stringify({
                                        action: 'createProduct',
                                        docId: matchP.docId || '',
                                        section: matchP.section || 'sarees',
                                        category: matchP.cat || '',
                                        name: matchP.name,
                                        price: newRate,
                                        b2bPrice: sentB2b,
                                        superB2bPrice: sentSuperB2b,
                                        packing: newPacking,
                                        mult: matchP.mult || 1,
                                        sku: matchP.sku || '',
                                        gridUrl: matchP.gridUrl || '',
                                        zoomUrl: matchP.zoomUrl || ''
                                    })
                                }).catch(ce => {
                                    if (typeof window.logAppError === 'function') window.logAppError('Cart Product Sheet Fallback Error', (ce && ce.message ? ce.message : String(ce)) + ' | ' + matchP.name);
                                });
                            }
                        } else {
                            showDevLog("✅ Excel Updated: " + matchP.name, false);
                            var didTierRecalc = Boolean(rateChanged || staleCartB2b || staleCartSb2b || !prevB2b || !prevSuperB2b);
                            var retB2b = Number(data.b2bPrice) || 0;
                            var retSb2b = Number(data.superB2bPrice) || 0;
                            var retB2bStale = (Number(newRate) > 0 && retB2b > 0 && (retB2b < Number(newRate) * 0.45 || retB2b > Number(newRate)));
                            var retSb2bStale = (Number(newRate) > 0 && retSb2b > 0 && (retSb2b < Number(newRate) * 0.40 || retSb2b > Number(newRate)));
                            if (retB2b > 0 && !retB2bStale && (!didTierRecalc || retB2b !== prevB2b)) matchP.b2bPrice = retB2b;
                            if (retSb2b > 0 && !retSb2bStale && (!didTierRecalc || retSb2b !== prevSuperB2b)) matchP.superB2bPrice = retSb2b;
                        }
                        if (matchP.docId && (matchP.b2bPrice || matchP.superB2bPrice)) {
                            var fbTierPatch = "https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/Products/" + matchP.docId + "?updateMask.fieldPaths=b2bPrice&updateMask.fieldPaths=superB2bPrice";
                            window.fetchWithRetry(fbTierPatch, {
                                method: 'PATCH',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({
                                    fields: {
                                        b2bPrice: { doubleValue: Number(matchP.b2bPrice) || 0 },
                                        superB2bPrice: { doubleValue: Number(matchP.superB2bPrice) || 0 }
                                    }
                                })
                            }, 1).then(async function (tr) {
                                if (tr && !tr.ok && typeof window.logAppError === 'function') {
                                    var tb = await tr.text().catch(function () { return ''; });
                                    window.logAppError('Cart Product Tier Sync Error', 'HTTP ' + tr.status + ' | ' + matchP.name + ' | ' + tb.slice(0, 140));
                                }
                            }).catch(function (te) {
                                if (typeof window.logAppError === 'function') window.logAppError('Cart Product Tier Sync Error', (te && te.message ? te.message : String(te)) + ' | ' + matchP.name);
                            });
                        }
                        try { localStorage.setItem("dsOfflineProducts", JSON.stringify(window.allProducts || [])); } catch (e) { }
                        refreshCardUI(matchP.id);
                    })
                    .catch(e => {
                        showDevLog("Excel Net Err: " + e.message, true);
                        if (typeof window.logAppError === 'function') window.logAppError('Cart Product Sheet Net Error', (e && e.message ? e.message : String(e)) + ' | ' + matchP.name);
                    });
            } else {
                showDevLog("❌ DS_APP_SCRIPT_URL is missing!", true);
            }
        } else {
            showDevLog("❌ matchP or docId missing for " + productId, true);
        }
    }
}

window.deleteCartProduct = function (productId) {
    var deletedAny = false;
    for (var k in cart) {
        if (cart[k].p && cart[k].p.id === productId) {
            delete cart[k];
            deletedAny = true;
        }
    }
    if (deletedAny) {
        var p = allProducts.find(x => x.id === productId);
        if (p) manageProductHDCache(p, 'DELETE');

        if (window.cartEditingMap) delete window.cartEditingMap[productId];
        updateCartHeader();
        if (typeof window.saveCartToStorage === 'function') window.saveCartToStorage(false);
        else { try { localStorage.setItem("dsCart", JSON.stringify(cart)); } catch (e) { } }
        openCart();
    }
};

function printCartPdf() {
    var keys = Object.keys(cart);
    if (keys.length === 0) return alert("Your cart is empty!");
    if (typeof generateCartOrderPDF === 'function') {
        generateCartOrderPDF('print');
    } else {
        alert("PDF Engine not loaded!");
    }
}

// ====================================
// 📊 SYNC REPORT LOGIC
// ====================================

function openSyncReportModal() {
    if (!window.isSuperAdmin && !window.isAdminMode && !window.hasCRMAccess()) {
        alert("🔒 Access Denied: Sync Report is restricted to Administrators.");
        return;
    }
    closeModals(true);
    openModal('syncReportModal');
    var btnLegacyCov = document.getElementById('btnCleanLegacyCovers');
    if (btnLegacyCov) btnLegacyCov.style.display = window.isSuperAdmin ? 'inline-block' : 'none';
    if (typeof window.switchSyncReportTab === 'function') {
        window.switchSyncReportTab('audit');
    } else {
        window.showGlobalErrorLogs();
    }
}

window.switchSyncReportTab = function (tab) {
    var auditView = document.getElementById('syncAuditView');
    var logsView = document.getElementById('syncLogsView');
    var tabAudit = document.getElementById('tabSyncAudit');
    var tabLogs = document.getElementById('tabSyncLogs');
    if (tab === 'logs') {
        if (auditView) auditView.style.display = 'none';
        if (logsView) logsView.style.display = 'flex';
        if (tabAudit) { tabAudit.style.color = '#64748b'; tabAudit.style.borderBottom = 'none'; }
        if (tabLogs) { tabLogs.style.color = 'var(--myntra-pink)'; tabLogs.style.borderBottom = '2px solid var(--myntra-pink)'; }
        if (typeof window.showGlobalErrorLogs === 'function') window.showGlobalErrorLogs();
    } else {
        if (auditView) auditView.style.display = 'flex';
        if (logsView) logsView.style.display = 'none';
        if (tabAudit) { tabAudit.style.color = 'var(--myntra-pink)'; tabAudit.style.borderBottom = '2px solid var(--myntra-pink)'; }
        if (tabLogs) { tabLogs.style.color = '#64748b'; tabLogs.style.borderBottom = 'none'; }
        if (typeof renderSyncReportPartial === 'function') renderSyncReportPartial();
    }
};

window.syncReportResults = [];

var DS_STORAGE_BUCKET = "durga-sarees.firebasestorage.app";

async function listStorageFolderMap(folderPath) {
    var result = { ok: false, status: 0, items: [], fileMap: {} };
    if (!folderPath) return result;
    var cleanParts = String(folderPath).trim().replace(/\\/g, '/').split('/').filter(Boolean).map(function (s) { return s.trim(); });
    if (cleanParts.length === 0) return result;
    var prefix = cleanParts.map(encodeURIComponent).join('/') + '/';
    var listUrl = "https://firebasestorage.googleapis.com/v0/b/" + DS_STORAGE_BUCKET + "/o?prefix=" + prefix + "&delimiter=/";
    var fbBase = "https://firebasestorage.googleapis.com/v0/b/" + DS_STORAGE_BUCKET + "/o/";
    var encFolder = cleanParts.map(encodeURIComponent).join('%2F');

    const controller = new AbortController();
    const timeoutId = setTimeout(function () { controller.abort(); }, 20000);
    try {
        var res = await window.fetchWithRetry(listUrl, { signal: controller.signal, cache: 'no-store' }, 2);
        result.status = res ? res.status : 0;
        if (!res || !res.ok) return result;
        var data = await res.json();
        result.ok = true;
        result.items = data.items || [];
        result.items.forEach(function (it) {
            if (!it || !it.name) return;
            var fileName = it.name.substring(it.name.lastIndexOf('/') + 1);
            if (!/\.(webp|jpg|jpeg|png)$/i.test(fileName)) return;
            var stem = fileName.replace(/\.[^/.]+$/, '').trim();
            if (!stem || /^(cover|cover1)$/i.test(stem)) return;
            var key = stem.toLowerCase();
            var ext = fileName.substring(fileName.lastIndexOf('.')).toLowerCase();
            var fileUrl = fbBase + encFolder + "%2F" + encodeURIComponent(fileName) + "?alt=media";
            // Prefer .webp over legacy .jpg if duplicate stems exist in same folder
            if (!result.fileMap[key] || (result.fileMap[key].ext !== '.webp' && ext === '.webp')) {
                result.fileMap[key] = { key: key, name: stem, fileName: fileName, ext: ext, url: fileUrl, folder: cleanParts.join('/') };
            }
        });
        return result;
    } finally {
        clearTimeout(timeoutId);
    }
}

function isStrictDesignKey(d1, d2) {
    if (!d1 || !d2) return false;
    var c1 = String(d1).replace(/\.[^/.]+$/, '').trim().toLowerCase();
    var c2 = String(d2).replace(/\.[^/.]+$/, '').trim().toLowerCase();
    if (c1 === c2) return true;
    if ((c1 === 'cover' || c1 === 'cover1') && (c2 === 'cover' || c2 === 'cover1')) return true;
    if (/^\d+$/.test(c1) && /^\d+$/.test(c2)) return parseInt(c1, 10) === parseInt(c2, 10);
    return false;
}

async function collectProductFormatMaps(p) {
    var folders = window.getProductFormatFolders ? window.getProductFormatFolders(p) : { grid: p.gridUrl || '', zoom: p.zoomUrl || '', jpg: '', jpgAll: [], inputAll: [] };
    var jobs = [
        listStorageFolderMap(folders.grid),
        (folders.zoom && folders.zoom !== folders.grid) ? listStorageFolderMap(folders.zoom) : Promise.resolve(null)
    ].concat((folders.jpgAll || []).map(function (jp) { return listStorageFolderMap(jp); }));

    var responses = await Promise.all(jobs);
    var gridRes = responses[0];
    var zoomRes = (folders.zoom && folders.zoom !== folders.grid) ? responses[1] : gridRes;
    var jpgResponses = responses.slice(2);

    var jpgOk = jpgResponses.some(function (jr) { return jr && jr.ok; });
    var jpgMap = {};
    var jpgItemCount = 0;
    jpgResponses.forEach(function (jr) {
        if (!jr || !jr.ok) return;
        jpgItemCount += Object.keys(jr.fileMap).length;
        Object.keys(jr.fileMap).forEach(function (k) {
            if (!jpgMap[k]) jpgMap[k] = jr.fileMap[k];
        });
    });

    return {
        folders: folders,
        gridRes: gridRes,
        zoomRes: zoomRes,
        jpgOk: jpgOk,
        jpgItemCount: jpgItemCount,
        gridMap: (gridRes && gridRes.fileMap) || {},
        zoomMap: (zoomRes && zoomRes.fileMap) || {},
        jpgMap: jpgMap
    };
}

function buildAuditResultSummary(r) {
    var parts = [];
    if (r.missingInGrid && r.missingInGrid.length) parts.push("Missing Grid (" + r.missingInGrid.length + "): " + r.missingInGrid.map(function (x) { return x.name; }).join(', '));
    if (r.missingInZoom && r.missingInZoom.length) parts.push("Missing Zoom (" + r.missingInZoom.length + "): " + r.missingInZoom.map(function (x) { return x.name; }).join(', '));
    if (r.missingInJpg && r.missingInJpg.length) parts.push("Missing Jpg (" + r.missingInJpg.length + "): " + r.missingInJpg.map(function (x) { return x.name; }).join(', '));
    if (r.gridOnlyActive && r.gridOnlyActive.length) parts.push("Grid-Only Ready (" + r.gridOnlyActive.length + "): " + r.gridOnlyActive.map(function (x) { return x.name; }).join(', '));
    if (r.trueOrphans && r.trueOrphans.length) parts.push("Orphan Keys (" + r.trueOrphans.length + "): " + r.trueOrphans.join(', '));
    return parts;
}

async function runSyncReport() {
    if (!window.hasCRMAccess || !window.hasCRMAccess()) return;
    var btn = document.getElementById('btnRunSyncReport');
    var status = document.getElementById('syncReportStatus');
    var bar = document.getElementById('syncReportBar');
    var progress = document.getElementById('syncReportProgress');

    btn.disabled = true;
    progress.style.display = 'block';
    bar.style.width = '0%';
    window.syncReportResults = [];

    // Ensure Products & dsFolderCache reflect latest Firestore state before scanning across devices
    if (typeof window.fetchAllProductsFromFirestore === 'function') {
        try {
            if (status) status.innerText = "Refreshing latest product list from cloud...";
            var freshDocs = await window.fetchAllProductsFromFirestore();
            if (Array.isArray(freshDocs) && freshDocs.length > 0 && Array.isArray(window.allProducts)) {
                var byDocId = {};
                freshDocs.forEach(function (d) {
                    var did = d.name ? d.name.split('/').pop() : '';
                    if (did && d.fields) byDocId[did] = d.fields;
                });
                window.allProducts.forEach(function (ap) {
                    var ff = ap.docId && byDocId[ap.docId];
                    if (!ff) return;
                    if (ff.ready) ap.ready = ff.ready.stringValue || '';
                    if (ff.stock && ff.stock.mapValue && ff.stock.mapValue.fields) {
                        var stNew = {};
                        Object.keys(ff.stock.mapValue.fields).forEach(function (sk) {
                            var fv = ff.stock.mapValue.fields[sk];
                            stNew[sk] = Number(fv.integerValue !== undefined ? fv.integerValue : (fv.doubleValue !== undefined ? fv.doubleValue : 0)) || 0;
                        });
                        ap.stock = stNew;
                    }
                });
            }
        } catch (e) { }
    }

    var productsToScan = window.allProducts.filter(p => {
        var isWix = JSON.stringify(p).toLowerCase().includes("wix import");
        return p.name && p.name.toLowerCase() !== "temp" && p.name.toLowerCase() !== "unnamed" && !isWix;
    });
    var total = productsToScan.length;

    if (total === 0) {
        status.innerText = "No products found to scan.";
        btn.disabled = false;
        return;
    }

    var completed = 0;
    var batchSize = 4;
    var cachedKeysSet = new Set();
    try {
        if (typeof listAllDBKeys === 'function') {
            cachedKeysSet = new Set(await listAllDBKeys());
        }
    } catch (e) { }
    var fbBaseAudit = "https://firebasestorage.googleapis.com/v0/b/" + DS_STORAGE_BUCKET + "/o/";
    var clearedZoomCount = 0;

    for (var bStart = 0; bStart < total; bStart += batchSize) {
        var batch = productsToScan.slice(bStart, bStart + batchSize);
        await Promise.all(batch.map(async function (p) {
            var result = {
                id: p.id,
                docId: p.docId || null,
                _gridUrl: p.gridUrl || '',
                name: p.name,
                sku: p.sku || '-',
                error: null,
                missingDesigns: [],
                trueOrphans: [],
                missingInGrid: [],
                missingInZoom: [],
                missingInJpg: [],
                gridOnly: [],
                gridOnlyActive: [],
                gridCount: 0,
                zoomCount: 0,
                jpgCount: 0,
                imageCount: 0,
                status: 'completed'
            };

            if (!p.gridUrl || String(p.gridUrl).trim() === "" || String(p.gridUrl).toLowerCase() === "none") {
                result.error = "No Grid Folder assigned";
                result.status = 'error';
            } else {
                try {
                    var fmtData = await collectProductFormatMaps(p);
                    var gridMap = fmtData.gridMap;
                    var zoomMap = fmtData.zoomMap;
                    var jpgMap = fmtData.jpgMap;

                    result.gridCount = Object.keys(gridMap).length;
                    result.zoomCount = Object.keys(zoomMap).length;
                    result.jpgCount = Object.keys(jpgMap).length;
                    result.imageCount = result.gridCount;

                    if (!fmtData.gridRes || !fmtData.gridRes.ok) {
                        result.error = "Grid HTTP Error " + (fmtData.gridRes ? fmtData.gridRes.status : 0);
                        result.status = 'error';
                    } else {
                        var allStems = {};
                        [gridMap, zoomMap, jpgMap].forEach(function (mp) {
                            Object.keys(mp).forEach(function (k) {
                                if (!allStems[k]) allStems[k] = mp[k].name;
                            });
                        });
                        var stemKeys = Object.keys(allStems);
                        var isPacked = (p.totalStock === 0) || (p.stock && p.stock['FULLY_PACKED'] === 1);

                        if (fmtData.gridRes.items.length === 0 && stemKeys.length === 0) {
                            result.error = "Empty folder / No images found";
                            result.status = 'error';
                        } else {
                            stemKeys.forEach(function (k) {
                                var dName = (gridMap[k] && gridMap[k].name) || (zoomMap[k] && zoomMap[k].name) || (jpgMap[k] && jpgMap[k].name) || allStems[k];
                                var hasGrid = Boolean(gridMap[k]);
                                var hasZoom = Boolean(zoomMap[k]);
                                var hasJpg = Boolean(jpgMap[k]);
                                var distinctZoomFolder = Boolean(fmtData.zoomRes && fmtData.zoomRes.ok && fmtData.folders.zoom && fmtData.folders.zoom !== fmtData.folders.grid);

                                if (hasGrid && !hasZoom && !hasJpg && distinctZoomFolder) {
                                    // Grid-only image (absent in BOTH Zoom and Jpg) — mark dormant, never copy low-res Grid to Jpg/Zoom
                                    result.gridOnly.push({ key: k, name: dName });
                                    var isGridOnlyReady = false;
                                    var skMatch = (!isPacked && p.stock) ? Object.keys(p.stock).find(function (sk) {
                                        return sk !== 'DIRECT' && sk !== 'FULLY_PACKED' && !/^cover\d*$/i.test(sk) && isStrictDesignKey(sk, dName);
                                    }) : undefined;
                                    if (skMatch !== undefined) {
                                        isGridOnlyReady = Number(p.stock[skMatch]) > 0;
                                    } else if (!isPacked && p.ready && typeof window.getProductReadyDesigns === 'function') {
                                        isGridOnlyReady = window.getProductReadyDesigns(p.ready).some(function (rd) {
                                            return isStrictDesignKey(rd, dName);
                                        });
                                    }
                                    if (isGridOnlyReady) {
                                        result.gridOnlyActive.push({ key: k, name: dName });
                                    }
                                    return;
                                }

                                if (!hasGrid && (hasZoom || hasJpg)) {
                                    result.missingInGrid.push({
                                        key: k,
                                        name: dName,
                                        zoomUrl: zoomMap[k] ? zoomMap[k].url : '',
                                        jpgUrl: jpgMap[k] ? jpgMap[k].url : '',
                                        sourceUrl: (zoomMap[k] && zoomMap[k].url) || (jpgMap[k] && jpgMap[k].url) || ''
                                    });
                                }
                                if (distinctZoomFolder && !hasZoom && hasJpg) {
                                    result.missingInZoom.push({
                                        key: k,
                                        name: dName,
                                        gridUrl: gridMap[k] ? gridMap[k].url : '',
                                        jpgUrl: jpgMap[k] ? jpgMap[k].url : '',
                                        sourceUrl: jpgMap[k] ? jpgMap[k].url : ''
                                    });
                                }
                                if (fmtData.jpgOk && fmtData.folders.jpg && !hasJpg && hasZoom) {
                                    result.missingInJpg.push({
                                        key: k,
                                        name: dName,
                                        zoomUrl: zoomMap[k] ? zoomMap[k].url : '',
                                        gridUrl: gridMap[k] ? gridMap[k].url : '',
                                        sourceUrl: zoomMap[k] ? zoomMap[k].url : ''
                                    });
                                }
                            });

                            var allStorageFileNames = stemKeys.map(function (k) { return allStems[k] + '.webp'; });
                            var expectedMap = {};
                            if (p.stock) {
                                Object.keys(p.stock).forEach(function (k) {
                                    if (k !== 'DIRECT' && k !== 'FULLY_PACKED' && !/^cover\d*$/i.test(k)) expectedMap[k] = true;
                                });
                            }
                            if (p.ready && typeof window.getProductReadyDesigns === 'function') {
                                window.getProductReadyDesigns(p.ready).forEach(function (k) {
                                    if (k && k !== 'DIRECT' && k !== 'FULLY_PACKED' && !/^cover\d*$/i.test(k)) expectedMap[k] = true;
                                });
                            }
                            result.trueOrphans = Object.keys(expectedMap).filter(function (d) {
                                return !allStorageFileNames.some(function (f) { return window.isSameDesign ? window.isSameDesign(f, d) : (f === d); });
                            });
                            result.missingDesigns = result.trueOrphans.slice();

                            var gapParts = buildAuditResultSummary(result);
                            if (gapParts.length > 0) {
                                result.error = gapParts.join(' | ');
                                result.status = 'error';
                                if ((result.missingInGrid.length > 0 || result.trueOrphans.length > 0 || result.gridOnlyActive.length > 0) && typeof window.logAppError === 'function') {
                                    window.logAppError('Sync Audit: Missing Format', gapParts.join(' | ') + ' | ' + p.name);
                                }
                            }

                            // Clear stale, packed, or 0-stock Zoom images from local IDB cache while scanning
                            if (cachedKeysSet.size > 0 && fmtData.folders && fmtData.folders.zoom && typeof deleteImageFromDB === 'function') {
                                var encZFolder = fmtData.folders.zoom.split('/').filter(Boolean).map(encodeURIComponent).join('%2F');
                                var zPrefix = encZFolder ? (fbBaseAudit + encZFolder + '%2F') : '';
                                if (zPrefix) {
                                    var zoomUrlsToCheck = [];
                                    cachedKeysSet.forEach(function (ck) {
                                        if (typeof ck === 'string' && ck.indexOf(zPrefix) === 0) zoomUrlsToCheck.push(ck);
                                    });
                                    for (var zci = 0; zci < zoomUrlsToCheck.length; zci++) {
                                        var zCacheUrl = zoomUrlsToCheck[zci];
                                        var rawZName = decodeURIComponent(zCacheUrl.substring(zPrefix.length).split('?')[0]);
                                        var zStem = rawZName.replace(/\.[^/.]+$/, '').trim().toLowerCase();
                                        var zStock = (typeof window.getRobustStock === 'function') ? window.getRobustStock(p, rawZName, false) : 999;
                                        var shouldEvictZoom = isPacked || !zoomMap[zStem] || zStock <= 0;
                                        if (shouldEvictZoom) {
                                            try {
                                                await deleteImageFromDB(zCacheUrl);
                                                cachedKeysSet.delete(zCacheUrl);
                                                clearedZoomCount++;
                                            } catch (de) { }
                                        }
                                    }
                                }
                            }
                        }
                    }
                } catch (e) {
                    result.error = "Failed: " + (e.name === 'AbortError' ? 'Connection Timeout' : e.message);
                    result.status = 'error';
                }
            }

            result.isCached = cachedKeysSet.size > 0
                ? cachedKeysSet.has(p.gridUrl)
                : Boolean(await getImageFromDB(p.gridUrl).catch(function () { return null; }));

            completed++;
            bar.style.width = ((completed / total) * 100) + '%';
            status.innerText = "Scanning " + completed + " of " + total + ": " + p.name;
            window.syncReportResults.push(result);
        }));
        renderSyncReportPartial();
    }

    bar.style.width = '100%';
    var errCount = window.syncReportResults.filter(r => r.status === 'error').length;
    var gMissTot = 0, zMissTot = 0, jMissTot = 0, oMissTot = 0;
    window.syncReportResults.forEach(function (r) {
        gMissTot += (r.missingInGrid ? r.missingInGrid.length : 0);
        zMissTot += (r.missingInZoom ? r.missingInZoom.length : 0);
        jMissTot += (r.missingInJpg ? r.missingInJpg.length : 0);
        oMissTot += (r.trueOrphans ? r.trueOrphans.length : 0);
    });
    // Automatically clear stale Sync Audit warnings for products that now pass cleanly
    if (Array.isArray(window.globalErrorLog)) {
        var passedSet = {};
        window.syncReportResults.forEach(function (r) {
            if (r && r.status === 'completed' && r.name) passedSet[String(r.name).trim().toLowerCase()] = true;
        });
        var beforeAuditPrune = window.globalErrorLog.length;
        window.globalErrorLog = window.globalErrorLog.filter(function (le) {
            if (!le || String(le.src || '').indexOf('Sync Audit:') !== 0) return true;
            var msgStr = String(le.msg || '');
            var pIdx = msgStr.lastIndexOf(' | ');
            if (pIdx === -1) return errCount > 0;
            var pNm = msgStr.slice(pIdx + 3).trim().toLowerCase();
            return !passedSet[pNm];
        });
        if (window.globalErrorLog.length !== beforeAuditPrune) {
            try { localStorage.setItem('dsGlobalErrors', JSON.stringify(window.globalErrorLog)); } catch (e) { }
        }
    }
    if (typeof window.logAppError === 'function') {
        window.logAppError('Sync Audit: Summary', 'Scanned ' + total + ' | Issues: ' + errCount + ' | Missing Grid: ' + gMissTot + ', Zoom: ' + zMissTot + ', Jpg: ' + jMissTot + ', Orphans: ' + oMissTot);
    }
    status.innerText = "Scan complete! Found " + errCount + " errors across 3 formats." + (clearedZoomCount > 0 ? " Cleared " + clearedZoomCount + " stale/packed Zoom image(s) from memory." : "");
    btn.disabled = false;
    renderSyncReportPartial();
}

function renderSyncReportPartial() {
    var chkElement = document.getElementById('chkShowCompletedSync');
    var showCompleted = chkElement ? chkElement.checked : false;
    var container = document.getElementById('syncReportResultsList') || document.getElementById('syncReportBody');
    if (!container) return;

    if (!window.syncReportResults || window.syncReportResults.length === 0) {
        container.innerHTML = '<div style="text-align:center; padding:30px 10px; color:#64748b; font-size:13px;"><i class="fas fa-search" style="font-size:24px; color:#94a3b8; margin-bottom:8px; display:block;"></i>Click <b>Scan All Products</b> above to audit catalog images across Firebase Storage.</div>';
        return;
    }

    var html = '';
    var errorCount = 0;

    // Category Wise Tally
    var catTotals = {};
    for (var i = 0; i < window.syncReportResults.length; i++) {
        var r = window.syncReportResults[i];
        if (r.status === 'error') errorCount++;

        var pMatch = window.allProducts.find(p => p.id === r.id);
        var cat = (pMatch && pMatch.cat) ? pMatch.cat : 'Uncategorized';
        if (!catTotals[cat]) catTotals[cat] = { total: 0, error: 0, ok: 0, images: 0 };
        catTotals[cat].total++;
        if (r.status === 'error') catTotals[cat].error++;
        else {
            catTotals[cat].ok++;
            catTotals[cat].images += (r.imageCount || 0);
        }
    }

    var summaryHtml = '<div style="margin-bottom:15px; padding:10px; background:#e3f2fd; border:1px solid #bbdefb; border-radius:6px;">';
    summaryHtml += '<div style="font-weight:bold; color:#1565c0; margin-bottom:8px; font-size:14px;">Category Wise Tally</div>';
    for (var c in catTotals) {
        summaryHtml += `<div style="font-size:12px; color:#0d47a1; display:flex; justify-content:space-between; margin-bottom:4px; padding-bottom:4px; border-bottom:1px dashed #bbdefb;">
            <span><b>${c}</b></span>
            <span>Total: ${catTotals[c].total} | OK: ${catTotals[c].ok} | Err: ${catTotals[c].error} | Imgs: ${catTotals[c].images}</span>
        </div>`;
    }
    summaryHtml += '</div>';
    html += summaryHtml;

    for (var i = 0; i < window.syncReportResults.length; i++) {
        var r = window.syncReportResults[i];

        if (r.status === 'completed' && !showCompleted) continue;

        var bg = r.status === 'error' ? '#fff3f3' : '#f5fbf5';
        var border = r.status === 'error' ? '#ffcdd2' : '#c8e6c9';
        var iconColor = r.status === 'error' ? '#e53935' : '#4caf50';
        var iconCls = r.status === 'error' ? 'fa-exclamation-triangle' : 'fa-check-circle';
        var countsLine = (r.gridCount || r.zoomCount || r.jpgCount)
            ? `<div style="font-size:11px; color:#475569; margin-bottom:4px;">Grid: <b>${r.gridCount || 0}</b> • Zoom: <b>${r.zoomCount || 0}</b> • Jpg: <b>${r.jpgCount || 0}</b></div>`
            : '';
        var detailLines = '';
        if (r.status === 'error') {
            var fmtRows = [];
            if (r.missingInGrid && r.missingInGrid.length) {
                fmtRows.push(`<div style="font-size:11.5px; color:#b91c1c; font-weight:700; margin-top:2px;">Missing Grid (invisible in app): ${escHtml(r.missingInGrid.map(function (x) { return x.name; }).join(', '))}</div>`);
            }
            if (r.missingInZoom && r.missingInZoom.length) {
                fmtRows.push(`<div style="font-size:11.5px; color:#b45309; font-weight:600; margin-top:2px;">Missing Zoom (low-res fallback): ${escHtml(r.missingInZoom.map(function (x) { return x.name; }).join(', '))}</div>`);
            }
            if (r.missingInJpg && r.missingInJpg.length) {
                fmtRows.push(`<div style="font-size:11.5px; color:#475569; font-weight:600; margin-top:2px;">Missing Jpg: ${escHtml(r.missingInJpg.map(function (x) { return x.name; }).join(', '))}</div>`);
            }
            if (r.gridOnlyActive && r.gridOnlyActive.length) {
                fmtRows.push(`<div style="font-size:11.5px; color:#7c3aed; font-weight:700; margin-top:2px;">Grid-Only (make dormant — no Zoom/Jpg): ${escHtml(r.gridOnlyActive.map(function (x) { return x.name; }).join(', '))}</div>`);
            }
            if (r.trueOrphans && r.trueOrphans.length) {
                fmtRows.push(`<div style="font-size:11.5px; color:#9a3412; font-weight:600; margin-top:2px;">Orphan stock/ready keys (absent in Grid/Zoom/Jpg): ${escHtml(r.trueOrphans.join(', '))}</div>`);
            }
            detailLines = fmtRows.length > 0 ? fmtRows.join('') : `<div style="font-size:12px; color:#c62828; font-weight:bold;">Error: ${escHtml(r.error || '')}</div>`;
        } else {
            detailLines = `<div style="font-size:12px; color:#2e7d32;">All formats OK (${r.imageCount} designs) ${r.isCached ? '• <span style="color:#0284c7; font-weight:600;">Cached offline</span>' : ''}</div>`;
        }

        var isEmptyCard = ((r.status === 'error' && (/Empty folder|No Grid Folder/i.test(String(r.error || '')) || ((r.gridCount || 0) === 0 && (r.zoomCount || 0) === 0 && (r.jpgCount || 0) === 0))) || (r.status === 'completed' && (r.gridCount || 0) === 0 && (r.zoomCount || 0) === 0 && (r.jpgCount || 0) === 0));
        var deleteEmptyBtnHtml = (window.isSuperAdmin && isEmptyCard)
            ? `<div style="margin-top:6px;"><button type="button" onclick="window.deleteEmptyProductCompletely('${escHtml(String(r.id || ''))}', '${escHtml(String(r.docId || ''))}')" style="background:#dc2626; color:#fff; border:none; border-radius:5px; padding:5px 10px; font-size:11px; font-weight:700; cursor:pointer;"><i class="fas fa-trash-alt" style="margin-right:4px;"></i> Delete Empty Product</button></div>`
            : '';

        html += `
        <div style="background:${bg}; border:1px solid ${border}; border-radius:6px; padding:10px; display:flex; align-items:flex-start; gap:10px;">
            <i class="fas ${iconCls}" style="color:${iconColor}; margin-top:2px;"></i>
            <div style="flex:1;">
                <div style="font-weight:bold; font-size:13px; color:var(--text-main);">${escHtml(r.name)}</div>
                <div style="font-size:11px; color:var(--text-light); margin-bottom:3px;">SKU: ${escHtml(r.sku)}</div>
                ${countsLine}
                ${detailLines}
                ${deleteEmptyBtnHtml}
            </div>
        </div>
        `;
    }

    if (html === '' && window.syncReportResults.length > 0) {
        html = '<div style="text-align:center; padding:20px; color:var(--text-light); font-size:13px;">No errors to show!</div>';
    }

    container.innerHTML = html;

    var btnResync = document.getElementById('btnResyncErrors');
    if (btnResync) btnResync.style.display = errorCount > 0 ? 'inline-block' : 'none';
    var btnClean = document.getElementById('btnCleanOrphanDesigns');
    if (btnClean) {
        var hasOrphans = window.isSuperAdmin && window.syncReportResults.some(function (item) {
            return item && item.status === 'error' && ((Array.isArray(item.trueOrphans) && item.trueOrphans.length > 0) || (Array.isArray(item.gridOnlyActive) && item.gridOnlyActive.length > 0) || /Missing photo\(s\)|Orphan Keys|Grid-Only/i.test(String(item.error || '')));
        });
        btnClean.style.display = hasOrphans ? 'inline-block' : 'none';
    }
    var btnRepair = document.getElementById('btnRepairMissingFormats');
    if (btnRepair) {
        var hasRecoverable = window.isSuperAdmin && window.syncReportResults.some(function (item) {
            return item && ((item.missingInGrid && item.missingInGrid.length > 0) || (item.missingInZoom && item.missingInZoom.some(function (x) { return Boolean(x && x.jpgUrl); })) || (item.missingInJpg && item.missingInJpg.some(function (x) { return Boolean(x && x.zoomUrl); })));
        });
        btnRepair.style.display = hasRecoverable ? 'inline-block' : 'none';
    }
    var btnLegacyCov = document.getElementById('btnCleanLegacyCovers');
    if (btnLegacyCov) btnLegacyCov.style.display = window.isSuperAdmin ? 'inline-block' : 'none';
}

window.cleanOrphanDesignsFromAudit = async function () {
    if (!window.isSuperAdmin) return alert('Restricted to Super Admin only.');
    var candidates = (window.syncReportResults || []).filter(function (r) {
        return r && r.status === 'error' && ((Array.isArray(r.trueOrphans) && r.trueOrphans.length > 0) || (Array.isArray(r.gridOnlyActive) && r.gridOnlyActive.length > 0) || /Missing photo\(s\)|Orphan Keys|Grid-Only/i.test(String(r.error || '')));
    });
    if (candidates.length === 0) {
        alert('No orphan or Grid-only design keys found to clean.');
        return;
    }

    var msg = 'Verify against ALL 3 Storage folders (Grid, Zoom, and Jpg) for ' + candidates.length + ' product(s):\n\n• Delete true orphan design keys missing in Grid, Zoom & Jpg\n• Mark Grid-only designs (no Zoom/Jpg) as DORMANT (stock = 0 & remove from ready)\n\nProceed?';
    if (!confirm(msg)) return;

    var btnClean = document.getElementById('btnCleanOrphanDesigns');
    var status = document.getElementById('syncReportStatus');
    var bar = document.getElementById('syncReportBar');
    var progress = document.getElementById('syncReportProgress');
    if (btnClean) btnClean.disabled = true;
    if (progress) progress.style.display = 'block';

    var cleanedCount = 0;
    var skippedCount = 0;

    try {
        var tok = (typeof window.getCachedAuthToken === 'function') ? await window.getCachedAuthToken(false) : null;
        if (!tok) throw new Error('Authentication required. Please re-login as Super Admin.');

        for (var i = 0; i < candidates.length; i++) {
            var r = candidates[i];
            if (bar) bar.style.width = (((i + 1) / candidates.length) * 100) + '%';
            if (status) status.innerText = 'Verifying 3 folders & cleaning ' + (i + 1) + ' of ' + candidates.length + ': ' + r.name;

            var p = (window.allProducts || []).find(function (x) {
                return (r.docId && x.docId === r.docId) || (r.id && x.id === r.id) || (r._gridUrl && x.gridUrl === r._gridUrl);
            });
            if (!p || !p.docId || !p.gridUrl || String(p.gridUrl).toLowerCase() === 'none') {
                skippedCount++;
                continue;
            }

            var fmtData = await collectProductFormatMaps(p);
            if (!fmtData.gridRes || !fmtData.gridRes.ok) {
                skippedCount++;
                continue;
            }
            var allMediaNames = [];
            var hdMediaNames = [];
            [fmtData.gridMap, fmtData.zoomMap, fmtData.jpgMap].forEach(function (mp) {
                Object.keys(mp).forEach(function (k) {
                    if (allMediaNames.indexOf(mp[k].fileName) === -1) allMediaNames.push(mp[k].fileName);
                });
            });
            [fmtData.zoomMap, fmtData.jpgMap].forEach(function (mp) {
                Object.keys(mp).forEach(function (k) {
                    if (hdMediaNames.indexOf(mp[k].fileName) === -1) hdMediaNames.push(mp[k].fileName);
                });
            });

            var stockKeysToDelete = [];
            var stockKeysToDormant = {};
            var distinctZoom = Boolean(fmtData.zoomRes && fmtData.zoomRes.ok && fmtData.folders.zoom && fmtData.folders.zoom !== fmtData.folders.grid);

            if (p.stock) {
                Object.keys(p.stock).forEach(function (k) {
                    if (k === 'DIRECT' || k === 'FULLY_PACKED' || /^cover\d*$/i.test(k)) return;
                    var existsAnywhere = allMediaNames.some(function (f) { return isStrictDesignKey(f, k); });
                    if (!existsAnywhere) {
                        stockKeysToDelete.push(k);
                        return;
                    }
                    if (distinctZoom) {
                        var existsInHd = hdMediaNames.some(function (f) { return isStrictDesignKey(f, k); });
                        if (!existsInHd && Number(p.stock[k]) > 0) {
                            stockKeysToDormant[k] = true;
                        }
                    }
                });
            }

            if (distinctZoom && fmtData.gridMap) {
                Object.keys(fmtData.gridMap).forEach(function (gk) {
                    var gFile = fmtData.gridMap[gk].fileName;
                    var gName = fmtData.gridMap[gk].name;
                    var existsInHd = hdMediaNames.some(function (f) { return isStrictDesignKey(f, gFile); });
                    if (!existsInHd) {
                        var matchedStockKey = p.stock ? Object.keys(p.stock).find(function (sk) {
                            return sk !== 'DIRECT' && sk !== 'FULLY_PACKED' && !/^cover\d*$/i.test(sk) && isStrictDesignKey(sk, gName);
                        }) : null;
                        if (matchedStockKey && Number(p.stock[matchedStockKey]) > 0) {
                            stockKeysToDormant[matchedStockKey] = true;
                        } else if (!matchedStockKey && !(p.stock && p.stock['FULLY_PACKED'] === 1)) {
                            stockKeysToDormant[gName] = true;
                        }
                    }
                });
            }

            var dormantKeys = Object.keys(stockKeysToDormant);
            var readyArr = p.ready ? (typeof window.getProductReadyDesigns === 'function' ? window.getProductReadyDesigns(p.ready) : String(p.ready).split(',').map(function (s) { return s.trim(); }).filter(Boolean)) : [];
            var nextReadyArr = readyArr.filter(function (rd) {
                var existsAnywhere = allMediaNames.some(function (f) { return isStrictDesignKey(f, rd); });
                if (!existsAnywhere) return false;
                if (distinctZoom) {
                    var existsInHd = hdMediaNames.some(function (f) { return isStrictDesignKey(f, rd); });
                    if (!existsInHd) return false;
                }
                return true;
            });
            var nextReady = Array.from(new Set(nextReadyArr)).join(',');
            var readyChanged = (nextReady !== String(p.ready || ''));

            if (stockKeysToDelete.length === 0 && dormantKeys.length === 0 && !readyChanged) {
                r.trueOrphans = [];
                r.missingDesigns = [];
                r.gridOnlyActive = [];
                var remParts0 = buildAuditResultSummary(r);
                r.error = remParts0.length ? remParts0.join(' | ') : null;
                r.status = remParts0.length ? 'error' : 'completed';
                continue;
            }

            var maskParams = [];
            var stockPatchMap = {};
            stockKeysToDelete.forEach(function (sk) {
                maskParams.push('updateMask.fieldPaths=stock.%60' + encodeURIComponent(sk) + '%60');
            });
            dormantKeys.forEach(function (dk) {
                maskParams.push('updateMask.fieldPaths=stock.%60' + encodeURIComponent(dk) + '%60');
                stockPatchMap[dk] = { integerValue: "0" };
            });

            // Re-evaluate FULLY_PACKED if we removed/dormant-marked active designs
            var simStock = Object.assign({}, p.stock || {});
            stockKeysToDelete.forEach(function (sk) { delete simStock[sk]; });
            dormantKeys.forEach(function (dk) { simStock[dk] = 0; });
            var remSpecific = Object.keys(simStock).filter(function (k) { return k !== 'DIRECT' && k !== 'FULLY_PACKED' && !/^cover\d*$/i.test(k); });
            var remPositive = remSpecific.some(function (k) { return Number(simStock[k]) > 0; });
            var nextPackedVal = (!remPositive && (remSpecific.length > 0 || (p.stock && p.stock['FULLY_PACKED'] === 1))) ? 1 : null;
            if (nextPackedVal === 1 && (!p.stock || p.stock['FULLY_PACKED'] !== 1)) {
                maskParams.push('updateMask.fieldPaths=stock.FULLY_PACKED');
                stockPatchMap['FULLY_PACKED'] = { integerValue: "1" };
            }

            if (readyChanged) maskParams.push('updateMask.fieldPaths=ready');
            var nowIso = new Date().toISOString();
            maskParams.push('updateMask.fieldPaths=updateTime');

            var patchFields = { updateTime: { timestampValue: nowIso } };
            if (Object.keys(stockPatchMap).length > 0) patchFields.stock = { mapValue: { fields: stockPatchMap } };
            if (readyChanged) patchFields.ready = { stringValue: nextReady };

            var fsUrl = "https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/Products/" + encodeURIComponent(p.docId) + "?" + maskParams.join('&');
            var pRes = await window.fetchWithRetry(fsUrl, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + tok },
                body: JSON.stringify({ fields: patchFields })
            }, 2);
            if (!pRes || !pRes.ok) {
                skippedCount++;
                continue;
            }

            stockKeysToDelete.forEach(function (sk) { if (p.stock) delete p.stock[sk]; });
            dormantKeys.forEach(function (dk) { if (!p.stock) p.stock = {}; p.stock[dk] = 0; });
            if (nextPackedVal === 1 && p.stock) { p.stock['FULLY_PACKED'] = 1; p.totalStock = 0; }
            if (readyChanged) p.ready = nextReady;
            p.updateTime = nowIso;
            cleanedCount++;

            r.trueOrphans = [];
            r.missingDesigns = [];
            r.gridOnlyActive = [];
            var remParts2 = buildAuditResultSummary(r);
            r.error = remParts2.length ? remParts2.join(' | ') : null;
            r.status = remParts2.length ? 'error' : 'completed';
        }

        if (cleanedCount > 0) {
            try { localStorage.setItem("dsOfflineProducts", JSON.stringify(window.allProducts)); } catch (e) { }
            if (typeof window.applyFilter === 'function') window.applyFilter();
        }
        renderSyncReportPartial();
        if (status) status.innerText = 'Cleaned orphans & marked Grid-only dormant on ' + cleanedCount + ' product(s)' + (skippedCount > 0 ? ' (' + skippedCount + ' skipped)' : '') + '.';
        alert('✅ Cleaned orphans & marked Grid-only dormant on ' + cleanedCount + ' product(s).' + (skippedCount > 0 ? '\nSkipped: ' + skippedCount : ''));
    } catch (e) {
        alert('Orphan cleanup error: ' + (e && e.message ? e.message : e));
    } finally {
        if (btnClean) btnClean.disabled = false;
    }
};

window.cleanLegacyCoversFromAudit = async function () {
    if (!window.isSuperAdmin) return alert('Restricted to Super Admin only.');
    var prods = Array.isArray(window.allProducts) ? window.allProducts : [];
    if (prods.length === 0) return alert('Products not loaded yet.');

    function isLegacyCoverStemOrFile(name) {
        var stem = String(name || '').replace(/\.[^/.]+$/, '').trim().toLowerCase();
        return /^cover(\d*|[-_].*)?$/.test(stem);
    }

    var btn = document.getElementById('btnCleanLegacyCovers');
    var status = document.getElementById('syncReportStatus');
    var bar = document.getElementById('syncReportBar');
    var progress = document.getElementById('syncReportProgress');
    if (btn) btn.disabled = true;
    if (progress) progress.style.display = 'block';
    if (status) status.innerText = 'Scanning Storage folders & Firestore for legacy cover.* files...';

    var fbOrigin = 'https://firebasestorage.googleapis.com/v0/b/durga-sarees.firebasestorage.app/o';
    var storageTargets = []; // { path, prodId, folderListUrl }
    var fsTargets = [];      // { prod, legacyStockKeys, nextReady, readyChanged, nextCoverDesign }

    try {
        var seenStoragePaths = new Set();
        var affectedProdIds = new Set();
        var seenFolders = new Set();

        // Build list of folder scan tasks across all products
        for (var i = 0; i < prods.length; i++) {
            var p = prods[i];
            if (bar) bar.style.width = (((i + 1) / prods.length) * 50) + '%';
            if (status && i % 10 === 0) status.innerText = 'Scanning product ' + (i + 1) + ' of ' + prods.length + '...';

            var folderCandidates = [];
            var fmt = (typeof window.getProductFormatFolders === 'function') ? window.getProductFormatFolders(p) : null;
            if (fmt) {
                if (fmt.grid) folderCandidates.push(fmt.grid);
                if (fmt.zoom) folderCandidates.push(fmt.zoom);
                if (Array.isArray(fmt.jpgAll)) folderCandidates = folderCandidates.concat(fmt.jpgAll);
                if (Array.isArray(fmt.inputAll)) folderCandidates = folderCandidates.concat(fmt.inputAll);
            } else {
                if (p.gridUrl) folderCandidates.push(p.gridUrl);
                if (p.zoomUrl) folderCandidates.push(p.zoomUrl);
                folderCandidates.slice().forEach(function (fld) {
                    var cleanF = String(fld || '').trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
                    if (/^Jpg\//i.test(cleanF)) folderCandidates.push(cleanF.replace(/^Jpg\//i, 'Input/'));
                    else if (/^Grid\//i.test(cleanF)) {
                        var tail = cleanF.replace(/^Grid\//i, '');
                        folderCandidates.push('Input/Ready Designs/' + tail, 'Input/' + tail);
                    }
                });
            }

            var uniqueProdFolders = Array.from(new Set(folderCandidates.map(function (fld) {
                return String(fld || '').trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
            }).filter(Boolean)));

            for (var fi = 0; fi < uniqueProdFolders.length; fi++) {
                var fldPath = uniqueProdFolders[fi];
                if (seenFolders.has(fldPath)) continue;
                seenFolders.add(fldPath);
                var encFld = fldPath.split('/').map(encodeURIComponent).join('%2F');
                var listUrl = fbOrigin + '?prefix=' + encFld + '%2F&delimiter=/&maxResults=500';
                try {
                    var lRes = await fetch(listUrl + '&_t=' + Date.now(), { cache: 'no-store' });
                    if (lRes && lRes.ok) {
                        var lData = await lRes.json();
                        var items = Array.isArray(lData && lData.items) ? lData.items : [];
                        items.forEach(function (it) {
                            if (!it || !it.name) return;
                            var fn = it.name.substring(it.name.lastIndexOf('/') + 1);
                            if (fn && isLegacyCoverStemOrFile(fn) && !seenStoragePaths.has(it.name)) {
                                seenStoragePaths.add(it.name);
                                storageTargets.push({ path: it.name, prodName: p.name || p.docId, listUrl: listUrl });
                                affectedProdIds.add(p.docId || p.id);
                            }
                        });
                    }
                } catch (fe) { }
            }

            // Inspect Firestore stock / ready keys on product doc
            var legacyStockKeys = p.stock ? Object.keys(p.stock).filter(function (k) {
                return isLegacyCoverStemOrFile(k);
            }) : [];
            var readyArr = p.ready ? (typeof window.getProductReadyDesigns === 'function'
                ? window.getProductReadyDesigns(p.ready)
                : String(p.ready).split(',').map(function (s) { return s.trim(); }).filter(Boolean)) : [];
            var cleanReadyArr = readyArr.filter(function (r) { return r && !isLegacyCoverStemOrFile(r); });
            var nextReady = Array.from(new Set(cleanReadyArr)).join(',');
            var readyChanged = (nextReady !== String(p.ready || ''));
            var legacyCoverField = Boolean(p.coverDesign && isLegacyCoverStemOrFile(p.coverDesign));

            if (p.docId && (legacyStockKeys.length > 0 || readyChanged || legacyCoverField)) {
                fsTargets.push({
                    prod: p,
                    legacyStockKeys: legacyStockKeys,
                    nextReady: nextReady,
                    readyChanged: readyChanged,
                    nextCoverDesign: legacyCoverField ? (cleanReadyArr[0] || '') : null
                });
                affectedProdIds.add(p.docId);
            }
        }

        if (bar) bar.style.width = '55%';
        if (storageTargets.length === 0 && fsTargets.length === 0) {
            if (status) status.innerText = 'No legacy cover.* files or Firestore cover keys found!';
            alert('✅ Zero legacy cover.* files or Firestore cover keys found. Everything is already clean!');
            return;
        }

        var fsKeyCount = fsTargets.reduce(function (acc, t) {
            return acc + t.legacyStockKeys.length + (t.readyChanged ? 1 : 0) + (t.nextCoverDesign !== null ? 1 : 0);
        }, 0);
        var confirmMsg = 'Legacy cover.* Scan Result:\n\n'
            + '• Storage objects matching cover.* / cover1.* / cover_*.*: ' + storageTargets.length + '\n'
            + '• Firestore docs with legacy Cover stock/ready keys: ' + fsTargets.length + ' (' + fsKeyCount + ' field updates)\n'
            + '• Products affected: ' + affectedProdIds.size + '\n\n'
            + 'NO normal numbered or named designs will be deleted.\n'
            + 'Proceed with permanent cleanup?';
        if (!confirm(confirmMsg)) {
            if (status) status.innerText = 'Cancelled legacy cover cleanup.';
            return;
        }

        var tok = (typeof window.getAdminAccessToken === 'function')
            ? await window.getAdminAccessToken()
            : ((typeof window.getCachedAuthToken === 'function') ? await window.getCachedAuthToken(false) : null);
        if (!tok) throw new Error('Admin session expired. Please re-login as Super Admin.');

        var deletedStorage = 0, failedStorage = 0, updatedDocs = 0;
        var totalOps = storageTargets.length + fsTargets.length;
        var doneOps = 0;

        for (var si = 0; si < storageTargets.length; si++) {
            var st = storageTargets[si];
            doneOps++;
            if (bar) bar.style.width = (55 + Math.round((doneOps / Math.max(1, totalOps)) * 45)) + '%';
            if (status && si % 5 === 0) status.innerText = 'Deleting Storage cover ' + (si + 1) + '/' + storageTargets.length + ': ' + st.path;
            try {
                var delUrl = fbOrigin + '/' + encodeURIComponent(st.path);
                var dRes = await window.fetchWithRetry(delUrl, {
                    method: 'DELETE',
                    headers: { 'Authorization': 'Bearer ' + tok }
                }, 1);
                if (dRes && (dRes.ok || dRes.status === 404)) deletedStorage++;
                else failedStorage++;
            } catch (de) {
                failedStorage++;
            }
        }

        for (var fi2 = 0; fi2 < fsTargets.length; fi2++) {
            var ft = fsTargets[fi2];
            doneOps++;
            if (bar) bar.style.width = (55 + Math.round((doneOps / Math.max(1, totalOps)) * 45)) + '%';
            if (status) status.innerText = 'Updating Firestore ' + (fi2 + 1) + '/' + fsTargets.length + ': ' + (ft.prod.name || ft.prod.docId);
            try {
                var mParams = ['updateMask.fieldPaths=updateTime'];
                var nowIso2 = new Date().toISOString();
                var pFields = { updateTime: { timestampValue: nowIso2 } };
                ft.legacyStockKeys.forEach(function (sk) {
                    mParams.push('updateMask.fieldPaths=stock.%60' + encodeURIComponent(sk) + '%60');
                });
                if (ft.readyChanged) {
                    mParams.push('updateMask.fieldPaths=ready');
                    pFields.ready = { stringValue: ft.nextReady };
                }
                if (ft.nextCoverDesign !== null) {
                    mParams.push('updateMask.fieldPaths=coverDesign');
                    pFields.coverDesign = { stringValue: ft.nextCoverDesign };
                }
                var fsPatchUrl = 'https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/Products/' + encodeURIComponent(ft.prod.docId) + '?' + mParams.join('&');
                var pRes = await window.fetchWithRetry(fsPatchUrl, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + tok },
                    body: JSON.stringify({ fields: pFields })
                }, 2);
                if (pRes && pRes.ok) {
                    updatedDocs++;
                    ft.legacyStockKeys.forEach(function (sk) { if (ft.prod.stock) delete ft.prod.stock[sk]; });
                    if (ft.readyChanged) ft.prod.ready = ft.nextReady;
                    if (ft.nextCoverDesign !== null) ft.prod.coverDesign = ft.nextCoverDesign;
                    ft.prod._chosenMainFile = null;
                    ft.prod.updateTime = nowIso2;
                }
            } catch (pe) { }
        }

        if (window.dsFolderCache) {
            window.dsFolderCache = {};
            try { localStorage.removeItem('dsFolderCache'); } catch (e) { }
        }
        try { localStorage.setItem('dsOfflineProducts', JSON.stringify(window.allProducts)); } catch (e) { }
        if (typeof window.applyFilter === 'function') window.applyFilter();
        var summaryTxt = 'Deleted ' + deletedStorage + ' Storage cover file(s) & cleaned ' + updatedDocs + ' Firestore product(s)' + (failedStorage > 0 ? ' (' + failedStorage + ' storage delete skipped)' : '') + '.';
        if (status) status.innerText = summaryTxt;
        alert('✅ Legacy Cover Cleanup Complete!\n\n' + summaryTxt);
    } catch (e) {
        alert('Legacy cover cleanup error: ' + (e && e.message ? e.message : e));
    } finally {
        if (btn) btn.disabled = false;
    }
};

async function resizeAndUploadFormatImage(srcUrl, destFolder, destFileName, maxDim, mimeType, quality, authTok) {
    var srcRes = await window.fetchWithRetry(srcUrl, { cache: 'no-store' }, 2);
    if (!srcRes || !srcRes.ok) throw new Error('Source fetch failed HTTP ' + (srcRes ? srcRes.status : 0));
    var srcBlob = await srcRes.blob();
    if (!srcBlob || srcBlob.size === 0) throw new Error('Empty source image');

    var objUrl = URL.createObjectURL(srcBlob);
    try {
        var img = await new Promise(function (resolve, reject) {
            var el = new Image();
            el.onload = function () { resolve(el); };
            el.onerror = function () { reject(new Error('Image decode failed')); };
            el.src = objUrl;
        });
        var w = img.naturalWidth || img.width || 400;
        var h = img.naturalHeight || img.height || 400;
        var scale = Math.min(1, maxDim / Math.max(w, h));
        var tw = Math.max(1, Math.round(w * scale));
        var th = Math.max(1, Math.round(h * scale));

        var canvas = document.createElement('canvas');
        canvas.width = tw;
        canvas.height = th;
        var ctx = canvas.getContext('2d');
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, tw, th);

        var outBlob = await new Promise(function (resolve, reject) {
            canvas.toBlob(function (b) {
                if (b && b.size > 0) resolve(b);
                else reject(new Error('Canvas encode failed'));
            }, mimeType, quality);
        });

        var cleanDest = String(destFolder).trim().replace(/\\/g, '/').split('/').filter(Boolean).map(function (s) { return s.trim(); }).join('/');
        var uploadUrl = "https://firebasestorage.googleapis.com/v0/b/" + DS_STORAGE_BUCKET + "/o?name=" + encodeURIComponent(cleanDest + "/" + destFileName);
        var hdrs = { 'Content-Type': mimeType };
        var liveTok = (typeof window.getCachedAuthToken === 'function') ? await window.getCachedAuthToken(false) : authTok;
        if (liveTok) hdrs['Authorization'] = 'Bearer ' + liveTok;
        var upRes = await window.fetchWithRetry(uploadUrl, { method: 'POST', headers: hdrs, body: outBlob }, 2);
        if (!upRes || !upRes.ok) throw new Error('Upload HTTP ' + (upRes ? upRes.status : 0));
        return true;
    } finally {
        try { URL.revokeObjectURL(objUrl); } catch (e) { }
    }
}

window.repairMissingFormatsFromAudit = async function () {
    if (!window.isSuperAdmin) return alert('Restricted to Super Admin only.');
    var targets = (window.syncReportResults || []).filter(function (r) {
        return r && ((r.missingInGrid && r.missingInGrid.length > 0) || (r.missingInZoom && r.missingInZoom.length > 0) || (r.missingInJpg && r.missingInJpg.length > 0));
    });
    if (targets.length === 0) {
        alert('No missing image formats found to repair.');
        return;
    }

    var gTot = 0, zTot = 0, jTot = 0;
    targets.forEach(function (r) {
        gTot += (r.missingInGrid ? r.missingInGrid.length : 0);
        zTot += (r.missingInZoom ? r.missingInZoom.filter(function (x) { return Boolean(x.jpgUrl); }).length : 0);
        jTot += (r.missingInJpg ? r.missingInJpg.filter(function (x) { return Boolean(x.zoomUrl); }).length : 0);
    });
    if ((gTot + zTot + jTot) === 0) {
        alert('No recoverable formats found (missing Zoom items also lack a Jpg master source).');
        return;
    }
    if (!confirm('Repair missing formats across ' + targets.length + ' product(s)?\n\n• Rebuild Grid (.webp 400px): ' + gTot + '\n• Rebuild Zoom from Jpg (.webp 1200px): ' + zTot + '\n• Rebuild Jpg (.jpg 1024px): ' + jTot)) return;

    var btnRepair = document.getElementById('btnRepairMissingFormats');
    var status = document.getElementById('syncReportStatus');
    var bar = document.getElementById('syncReportBar');
    var progress = document.getElementById('syncReportProgress');
    if (btnRepair) btnRepair.disabled = true;
    if (progress) progress.style.display = 'block';

    var uploadedCount = 0;
    var failedCount = 0;

    try {
        var tok = (typeof window.getCachedAuthToken === 'function') ? await window.getCachedAuthToken(false) : null;
        for (var i = 0; i < targets.length; i++) {
            var r = targets[i];
            if (bar) bar.style.width = (((i + 1) / targets.length) * 100) + '%';
            if (status) status.innerText = 'Repairing ' + (i + 1) + ' of ' + targets.length + ': ' + r.name;

            var p = (window.allProducts || []).find(function (x) {
                return (r.docId && x.docId === r.docId) || (r.id && x.id === r.id) || (r._gridUrl && x.gridUrl === r._gridUrl);
            });
            if (!p) continue;

            var folders = window.getProductFormatFolders ? window.getProductFormatFolders(p) : { grid: p.gridUrl || '', zoom: p.zoomUrl || '', jpg: '' };
            var touched = false;

            if (folders.grid && Array.isArray(r.missingInGrid) && r.missingInGrid.length) {
                var remGrid = [];
                for (var gi = 0; gi < r.missingInGrid.length; gi++) {
                    var gItem = r.missingInGrid[gi];
                    var srcG = gItem.zoomUrl || gItem.jpgUrl || gItem.sourceUrl;
                    if (!srcG) { remGrid.push(gItem); continue; }
                    try {
                        await resizeAndUploadFormatImage(srcG, folders.grid, gItem.name + '.webp', 400, 'image/webp', 0.80, tok);
                        uploadedCount++;
                        r.gridCount = (r.gridCount || 0) + 1;
                        r.imageCount = r.gridCount;
                        touched = true;
                    } catch (e) {
                        failedCount++;
                        remGrid.push(gItem);
                    }
                }
                r.missingInGrid = remGrid;
            }

            if (folders.zoom && folders.zoom !== folders.grid && Array.isArray(r.missingInZoom) && r.missingInZoom.length) {
                var remZoom = [];
                for (var zi = 0; zi < r.missingInZoom.length; zi++) {
                    var zItem = r.missingInZoom[zi];
                    if (!zItem.jpgUrl) { remZoom.push(zItem); continue; }
                    try {
                        await resizeAndUploadFormatImage(zItem.jpgUrl, folders.zoom, zItem.name + '.webp', 1200, 'image/webp', 0.86, tok);
                        uploadedCount++;
                        r.zoomCount = (r.zoomCount || 0) + 1;
                        touched = true;
                    } catch (e) {
                        failedCount++;
                        remZoom.push(zItem);
                    }
                }
                r.missingInZoom = remZoom;
            }

            if (folders.jpg && Array.isArray(r.missingInJpg) && r.missingInJpg.length) {
                var remJpg = [];
                for (var ji = 0; ji < r.missingInJpg.length; ji++) {
                    var jItem = r.missingInJpg[ji];
                    var srcJ = jItem.zoomUrl;
                    if (!srcJ) { remJpg.push(jItem); continue; }
                    try {
                        await resizeAndUploadFormatImage(srcJ, folders.jpg, jItem.name + '.jpg', 1024, 'image/jpeg', 0.88, tok);
                        uploadedCount++;
                        r.jpgCount = (r.jpgCount || 0) + 1;
                        touched = true;
                    } catch (e) {
                        failedCount++;
                        remJpg.push(jItem);
                    }
                }
                r.missingInJpg = remJpg;
            }

            if (touched && typeof window.clearProductFolderCache === 'function') {
                window.clearProductFolderCache(p.gridUrl);
            }

            var gapParts = buildAuditResultSummary(r);
            r.error = gapParts.length ? gapParts.join(' | ') : null;
            r.status = gapParts.length ? 'error' : 'completed';
            renderSyncReportPartial();
        }

        if (status) status.innerText = 'Repair complete! Uploaded ' + uploadedCount + ' file(s)' + (failedCount ? ' (' + failedCount + ' failed)' : '') + '.';
        alert('✅ Repair finished!\nUploaded: ' + uploadedCount + ' file(s)' + (failedCount ? '\nFailed: ' + failedCount : ''));
    } catch (e) {
        alert('Repair error: ' + (e && e.message ? e.message : e));
    } finally {
        if (btnRepair) btnRepair.disabled = false;
    }
};

window.deleteEmptyProductCompletely = async function (pid, docId) {
    if (!window.isSuperAdmin) return alert('Restricted to Super Admin only.');

    var r = (window.syncReportResults || []).find(function (x) {
        return (docId && x.docId === docId) || (pid && String(x.id) === String(pid));
    });
    var p = (window.allProducts || []).find(function (x) {
        return (docId && x.docId === docId) || (pid && String(x.id) === String(pid)) || (r && r._gridUrl && x.gridUrl === r._gridUrl);
    }) || (r ? { id: r.id, docId: r.docId || docId, name: r.name, sku: r.sku, gridUrl: r._gridUrl || '' } : null);

    if (!p) return alert('Product record not found.');

    var targetDocId = String(p.docId || docId || '').trim();
    var statusEl = document.getElementById('syncReportStatus');
    if (statusEl) statusEl.innerText = 'Scanning Firebase Storage folders for "' + p.name + '"...';

    var fmt = window.getProductFormatFolders ? window.getProductFormatFolders(p) : { grid: p.gridUrl || '', zoom: p.zoomUrl || '', jpgAll: [], inputAll: [] };
    var candidateFolders = [];
    [fmt.grid, fmt.zoom].concat(fmt.jpgAll || [], fmt.inputAll || []).forEach(function (f) {
        var clean = String(f || '').trim().replace(/\\/g, '/').split('/').filter(Boolean).map(function (s) { return s.trim(); }).join('/');
        if (clean && clean.toLowerCase() !== 'none' && candidateFolders.indexOf(clean) === -1) {
            candidateFolders.push(clean);
        }
    });

    var folderReports = [];
    var objectsToDelete = [];
    var mediaCountTotal = 0;

    for (var fi = 0; fi < candidateFolders.length; fi++) {
        var fPath = candidateFolders[fi];
        var prefix = fPath.split('/').map(encodeURIComponent).join('/') + '/';
        var listUrl = 'https://firebasestorage.googleapis.com/v0/b/' + DS_STORAGE_BUCKET + '/o?prefix=' + prefix;
        var items = [];
        try {
            var res = await window.fetchWithRetry(listUrl, { cache: 'no-store' }, 2);
            if (res && res.ok) {
                var data = await res.json();
                items = Array.isArray(data.items) ? data.items : [];
            }
        } catch (le) { }

        var mediaFiles = [];
        items.forEach(function (it) {
            if (!it || !it.name) return;
            var baseName = it.name.substring(it.name.lastIndexOf('/') + 1);
            if (baseName) {
                mediaFiles.push(baseName);
                if (objectsToDelete.indexOf(it.name) === -1) objectsToDelete.push(it.name);
            }
        });
        mediaCountTotal += mediaFiles.length;
        folderReports.push({
            folder: fPath,
            objectCount: items.length,
            mediaFiles: mediaFiles
        });
    }

    if (statusEl) statusEl.innerText = 'Ready to confirm deletion of "' + p.name + '".';

    var existingModal = document.getElementById('dsDeleteEmptyProdModal');
    if (existingModal) existingModal.remove();

    var listHtml = folderReports.length
        ? folderReports.map(function (fr) {
            var badge = fr.mediaFiles.length > 0
                ? '<span style="color:#b91c1c; font-weight:700;">' + fr.mediaFiles.length + ' file(s): ' + escHtml(fr.mediaFiles.slice(0, 6).join(', ')) + (fr.mediaFiles.length > 6 ? ' ...' : '') + '</span>'
                : (fr.objectCount > 0
                    ? '<span style="color:#64748b;">empty folder marker</span>'
                    : '<span style="color:#94a3b8;">no objects in bucket</span>');
            return '<div style="padding:6px 8px; border-bottom:1px dashed #e2e8f0; font-size:11.5px;">'
                + '<div style="font-weight:700; color:#1e293b; word-break:break-all;">/' + escHtml(fr.folder) + '/</div>'
                + '<div style="margin-top:2px;">' + badge + '</div>'
                + '</div>';
        }).join('')
        : '<div style="padding:8px; font-size:12px; color:#64748b;">No Storage folders linked to this product.</div>';

    var warnHtml = mediaCountTotal > 0
        ? '<div style="background:#fef2f2; border:1px solid #fecaca; color:#991b1b; border-radius:6px; padding:8px; font-size:11.5px; margin-bottom:10px; font-weight:600;">Warning: ' + mediaCountTotal + ' file(s) still exist inside these folders and will be permanently deleted.</div>'
        : '';

    var overlay = document.createElement('div');
    overlay.id = 'dsDeleteEmptyProdModal';
    overlay.style.cssText = 'position:fixed; inset:0; background:rgba(15,23,42,0.65); z-index:10050; display:flex; align-items:center; justify-content:center; padding:14px;';
    overlay.innerHTML = ''
        + '<div style="background:#fff; border-radius:12px; max-width:440px; width:100%; max-height:86vh; display:flex; flex-direction:column; overflow:hidden; box-shadow:0 20px 50px rgba(0,0,0,0.35);">'
        + '  <div style="flex-shrink:0; background:#b91c1c; color:#fff; padding:12px 14px; font-weight:700; font-size:14px; display:flex; align-items:center; justify-content:space-between;">'
        + '    <span><i class="fas fa-trash-alt" style="margin-right:6px;"></i> Delete Empty Product</span>'
        + '    <button type="button" id="dsDelEmptyCloseBtn" style="background:none; border:none; color:#fff; font-size:18px; cursor:pointer; line-height:1;">&times;</button>'
        + '  </div>'
        + '  <div style="padding:12px 14px; overflow-y:auto; flex:1; min-height:0;">'
        + '    <div style="font-size:13px; font-weight:700; color:#0f172a; margin-bottom:4px;">' + escHtml(p.name) + '</div>'
        + '    <div style="font-size:11.5px; color:#475569; margin-bottom:10px;">SKU: <b>' + escHtml(p.sku || '-') + '</b> &bull; Section: <b>' + escHtml(p.section || 'sarees') + '</b></div>'
        + warnHtml
        + '    <div style="font-size:11.5px; font-weight:700; color:#334155; margin-bottom:4px;">Firebase Storage Folders Checked (' + folderReports.length + '):</div>'
        + '    <div style="border:1px solid #cbd5e1; border-radius:6px; max-height:190px; overflow-y:auto; background:#f8fafc; margin-bottom:10px;">' + listHtml + '</div>'
        + '    <div style="font-size:11.5px; color:#334155; line-height:1.5; background:#f8fafc; border:1px solid #e2e8f0; border-radius:6px; padding:8px;">'
        + '      <div><b>Firestore Doc:</b> <code>Products/' + escHtml(targetDocId || '(lookup by name)') + '</code></div>'
        + '      <div><b>Google Sheet Row:</b> <code>' + escHtml(p.name) + '</code> (via Apps Script)</div>'
        + '    </div>'
        + '    <div id="dsDelEmptyProgress" style="display:none; margin-top:10px; font-size:12px; font-weight:600; color:#b91c1c;"></div>'
        + '  </div>'
        + '  <div style="flex-shrink:0; padding:10px 14px; background:#f1f5f9; border-top:1px solid #e2e8f0; display:flex; justify-content:flex-end; gap:8px;">'
        + '    <button type="button" id="dsDelEmptyCancelBtn" style="padding:8px 14px; border-radius:6px; border:1px solid #cbd5e1; background:#fff; color:#334155; font-weight:600; font-size:12.5px; cursor:pointer;">Cancel</button>'
        + '    <button type="button" id="dsDelEmptyConfirmBtn" style="padding:8px 14px; border-radius:6px; border:none; background:#dc2626; color:#fff; font-weight:700; font-size:12.5px; cursor:pointer;">Confirm Delete All</button>'
        + '  </div>'
        + '</div>';
    document.body.appendChild(overlay);

    var closeModal = function () {
        var m = document.getElementById('dsDeleteEmptyProdModal');
        if (m) m.remove();
    };
    document.getElementById('dsDelEmptyCloseBtn').onclick = closeModal;
    document.getElementById('dsDelEmptyCancelBtn').onclick = closeModal;

    document.getElementById('dsDelEmptyConfirmBtn').onclick = async function () {
        var btnC = document.getElementById('dsDelEmptyConfirmBtn');
        var btnX = document.getElementById('dsDelEmptyCancelBtn');
        var progEl = document.getElementById('dsDelEmptyProgress');
        if (btnC) btnC.disabled = true;
        if (btnX) btnX.disabled = true;
        if (progEl) { progEl.style.display = 'block'; progEl.innerText = 'Authenticating Super Admin...'; }

        try {
            var tok = (typeof window.getCachedAuthToken === 'function') ? await window.getCachedAuthToken(true) : null;
            if (!tok) throw new Error('Authentication required. Please re-login as Super Admin.');

            // 1. Delete all actual Storage files (Firebase REST API forbids deleting trailing-'/' virtual folder markers with HTTP 400)
            var deleteTargets = objectsToDelete.filter(function (objPath) { return objPath && !/\/$/.test(objPath); });
            var deletedStorageCount = 0;
            for (var di = 0; di < deleteTargets.length; di++) {
                if (progEl) progEl.innerText = 'Deleting Storage objects (' + (di + 1) + '/' + deleteTargets.length + ')...';
                var delUrl = 'https://firebasestorage.googleapis.com/v0/b/' + DS_STORAGE_BUCKET + '/o/' + encodeURIComponent(deleteTargets[di]);
                var dRes = await window.fetchWithRetry(delUrl, {
                    method: 'DELETE',
                    headers: { 'Authorization': 'Bearer ' + tok }
                }, 1);
                if (dRes && dRes.ok) {
                    deletedStorageCount++;
                } else if (dRes && dRes.status !== 404) {
                    var errTxt = await dRes.text().catch(function () { return ''; });
                    throw new Error('Storage delete HTTP ' + dRes.status + ' on ' + deleteTargets[di] + ': ' + errTxt.slice(0, 120));
                }
            }

            // 2. Delete Firestore Products document
            if (!targetDocId && p.name) {
                var qUrl = 'https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents:runQuery';
                var qRes = await window.fetchWithRetry(qUrl, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + tok },
                    body: JSON.stringify({
                        structuredQuery: {
                            from: [{ collectionId: 'Products' }],
                            where: { fieldFilter: { field: { fieldPath: 'name' }, op: 'EQUAL', value: { stringValue: String(p.name) } } },
                            limit: 1
                        }
                    })
                }, 1);
                if (qRes && qRes.ok) {
                    var qRows = await qRes.json().catch(function () { return []; });
                    if (Array.isArray(qRows) && qRows[0] && qRows[0].document && qRows[0].document.name) {
                        targetDocId = decodeURIComponent(qRows[0].document.name.split('/').pop());
                    }
                }
            }
            if (!targetDocId) throw new Error('Could not find Firestore document ID for "' + p.name + '".');

            if (progEl) progEl.innerText = 'Deleting Firestore document Products/' + targetDocId + '...';
            var fsDelUrl = 'https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/Products/' + encodeURIComponent(targetDocId);
            var fsRes = await window.fetchWithRetry(fsDelUrl, {
                method: 'DELETE',
                headers: { 'Authorization': 'Bearer ' + tok }
            }, 1);
            if (!fsRes || (!fsRes.ok && fsRes.status !== 404)) {
                var fsErr = fsRes ? await fsRes.text().catch(function () { return ''; }) : 'Network error';
                throw new Error('Firestore delete HTTP ' + (fsRes ? fsRes.status : 0) + ': ' + fsErr.slice(0, 140));
            }

            // 3. Remove from local arrays & caches
            if (Array.isArray(window.allProducts)) {
                window.allProducts = window.allProducts.filter(function (x) {
                    return !((targetDocId && x.docId === targetDocId) || (p.id && String(x.id) === String(p.id)));
                });
                try { localStorage.setItem('dsOfflineProducts', JSON.stringify(window.allProducts)); } catch (e) { }
            }
            if (Array.isArray(window.syncReportResults)) {
                window.syncReportResults = window.syncReportResults.filter(function (x) {
                    return !((targetDocId && x.docId === targetDocId) || (p.id && String(x.id) === String(p.id)));
                });
            }
            if (typeof window.clearProductFolderCache === 'function' && p.gridUrl) {
                window.clearProductFolderCache(p.gridUrl);
            }
            if (typeof window.applyFilter === 'function') window.applyFilter();
            renderSyncReportPartial();

            // 4. Delete row from Google Sheet via Apps Script
            var sheetNote = 'Google Sheet URL not configured.';
            if (window.DS_APP_SCRIPT_URL) {
                if (progEl) progEl.innerText = 'Deleting row from Google Sheet...';
                try {
                    var shRes = await fetch(window.DS_APP_SCRIPT_URL, {
                        method: 'POST',
                        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                        body: JSON.stringify({
                            action: 'deleteProduct',
                            productName: p.name,
                            docId: targetDocId,
                            section: p.section || '',
                            gridUrl: p.gridUrl || ''
                        })
                    });
                    var shText = await shRes.text();
                    var shData = null;
                    try { shData = JSON.parse(shText); } catch (je) { }
                    if (shData && shData.success) {
                        sheetNote = shData.msg || 'Google Sheet row deleted.';
                    } else {
                        var errReason = (shData && (shData.msg || shData.error)) ? (shData.msg || shData.error) : ('Unexpected Sheet response (' + shRes.status + ') — redeploy 7_WebApp_Router.js if deleteProduct is not active.');
                        sheetNote = 'Warning: ' + errReason;
                        if (typeof window.logAppError === 'function') {
                            window.logAppError('Empty Product Sheet Delete', errReason + ' | ' + p.name);
                        }
                    }
                } catch (shErr) {
                    sheetNote = 'Warning (Sheet network error): ' + (shErr && shErr.message ? shErr.message : String(shErr));
                    if (typeof window.logAppError === 'function') {
                        window.logAppError('Empty Product Sheet Delete', sheetNote + ' | ' + p.name);
                    }
                }
            }

            closeModal();
            if (statusEl) statusEl.innerText = 'Deleted "' + p.name + '" (' + deletedStorageCount + ' Storage object(s), Firestore doc, Sheet: ' + sheetNote + ').';
            alert('✅ Deleted "' + p.name + '"\n\n• Storage objects removed: ' + deletedStorageCount + ' (across ' + candidateFolders.length + ' folders)\n• Firestore doc deleted: Products/' + targetDocId + '\n• Google Sheet: ' + sheetNote);
        } catch (err) {
            if (progEl) progEl.innerText = '❌ Error: ' + (err && err.message ? err.message : String(err));
            if (typeof window.logAppError === 'function') {
                window.logAppError('Empty Product Delete Error', (err && err.message ? err.message : String(err)) + ' | ' + p.name);
            }
            if (btnC) btnC.disabled = false;
            if (btnX) btnX.disabled = false;
        }
    };
};

window.filterSyncReport = renderSyncReportPartial;

// ====================================
// RESYNC FAILED PRODUCTS LOGIC
// ====================================
async function resyncFailedProducts() {
    if (!window.hasCRMAccess || !window.hasCRMAccess()) return;
    var errProducts = (window.syncReportResults || []).filter(r => r.status === 'error');
    if (errProducts.length === 0) {
        if (typeof runSyncReport === 'function') {
            if (typeof window.switchSyncReportTab === 'function') window.switchSyncReportTab('audit');
            await runSyncReport();
            errProducts = (window.syncReportResults || []).filter(r => r.status === 'error');
        }
        if (errProducts.length === 0) {
            alert('✅ No failed products detected in Sync Audit.');
            return;
        }
    }

    var btn = document.getElementById('btnRunSyncReport');
    var btnResync = document.getElementById('btnResyncErrors');
    var status = document.getElementById('syncReportStatus');
    var bar = document.getElementById('syncReportBar');
    var progress = document.getElementById('syncReportProgress');

    btn.disabled = true;
    btnResync.disabled = true;
    progress.style.display = 'block';
    bar.style.width = '0%';

    var bucket = "durga-sarees.firebasestorage.app";
    var fbBase = "https://firebasestorage.googleapis.com/v0/b/" + bucket + "/o/";

    for (var i = 0; i < errProducts.length; i++) {
        var result = errProducts[i];
        bar.style.width = ((i / errProducts.length) * 100) + '%';
        status.innerText = "Resyncing " + (i + 1) + " of " + errProducts.length + ": " + result.name;

        var p = window.allProducts.find(x => x.id === result.id);
        if (!p || !p.gridUrl || p.gridUrl === "None") {
            result.error = "Detailed: Product deleted or has no Grid Folder.";
            continue;
        }

        var cleanGridPath = String(p.gridUrl).trim().replace(/\\/g, '/').split('/').filter(Boolean).map(s => encodeURIComponent(s.trim())).join('%2F');

        try {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 30000);

            // 1. Fetch directory listing first
            var prefix = cleanGridPath + "/";
            var listUrl = "https://firebasestorage.googleapis.com/v0/b/" + bucket + "/o?prefix=" + prefix + "&delimiter=/";
            // 🛡️ Bulletproof Retry applied to Resync
            var listRes = await window.fetchWithRetry(listUrl, { signal: controller.signal }, 3);

            if (!listRes.ok) {
                clearTimeout(timeoutId);
                result.error = "Detailed: List HTTP " + listRes.status + " (" + listRes.statusText + ")";
                continue;
            }

            var listData = await listRes.json();
            var folderFiles = (listData.items || [])
                .map(item => item.name.substring(item.name.lastIndexOf('/') + 1))
                .filter(f => /\.(webp|jpg|jpeg|png)$/i.test(f));

            if (folderFiles.length === 0) {
                clearTimeout(timeoutId);
                result.error = "Detailed: No images found in Grid folder.";
                continue;
            }

            folderFiles.sort((a, b) => (parseInt(a.replace(/\D/g, '')) || 999) - (parseInt(b.replace(/\D/g, '')) || 999));
            var mainFile = (window.getMainPageViewedFile ? window.getMainPageViewedFile(p, folderFiles) : null) || (window.pickMainProductDesignFile ? window.pickMainProductDesignFile(p, folderFiles) : null) || folderFiles[0];
            var gridImgUrl = fbBase + cleanGridPath + "%2F" + encodeURIComponent(mainFile) + "?alt=media";

            // 2. Fetch the actual main grid image
            var res = await window.fetchWithRetry(gridImgUrl, { signal: controller.signal }, 3);
            clearTimeout(timeoutId);

            if (res.ok) {
                var blob = await res.blob();
                await saveImageToDB(gridImgUrl, blob);
                await saveImageToDB(p.gridUrl, blob); // ðŸ›¡ï¸ CRITICAL: Save using folder path key!

                result.status = 'completed';
                result.error = "Resynced successfully (" + mainFile + ").";
                result.imageCount = 1;
            } else {
                result.error = "Detailed: HTTP " + res.status + " (" + res.statusText + ") for " + mainFile;
            }
        } catch (e) {
            result.error = "Detailed: " + (e.name === 'AbortError' ? 'Connection Timeout' : e.message);
        }

        renderSyncReportPartial();

        // Small delay to prevent connection overload
        await new Promise(resolve => setTimeout(resolve, 300));
    }

    bar.style.width = '100%';
    var remainingErrCount = window.syncReportResults.filter(r => r.status === 'error').length;
    status.innerText = "Resync complete! " + remainingErrCount + " still failed.";
    btn.disabled = false;
    btnResync.disabled = false;
    if (remainingErrCount === 0) btnResync.style.display = 'none';
}


window.updateAdminStock = async function (element, docId, pid, dId, overrideVal = null) {
    if (!window.isSuperAdmin && !window.isAdmin) return;
    if (element) element.style.backgroundColor = '#fff9c4'; // Yellow (Saving)
    try {
        var newVal = overrideVal !== null ? overrideVal : (parseInt(element.value) || 0);

        var url = "https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/Products/" + docId + "?updateMask.fieldPaths=stock.%60" + dId + "%60";
        var payload = {
            fields: {
                stock: {
                    mapValue: {
                        fields: {
                            [dId]: { integerValue: newVal }
                        }
                    }
                }
            }
        };

        // --- AUTO-HEALING: ORPHAN OVERRIDES ---
        var autoHealPackedValue = null;
        if (dId !== 'FULLY_PACKED') {
            if (newVal > 0) {
                autoHealPackedValue = 0;
            } else if (newVal === 0) {
                var p = allProducts.find(x => x.id === pid);
                if (p && p.stock) {
                    var rList = window.getProductReadyDesigns ? window.getProductReadyDesigns(p.ready) : [];
                    if (rList.length > 0) {
                        var rSum = 0;
                        rList.forEach(rd => {
                            if (rd === dId) return;
                            var v = p.stock[rd] !== undefined ? p.stock[rd] : (p.stock[rd.replace(/^0+/, '')] || 0);
                            rSum += parseInt(v) || 0;
                        });
                        if (rSum === 0 && (dId.toLowerCase().startsWith('cover') || rList.includes(dId))) {
                            autoHealPackedValue = 1;
                        }
                    } else {
                        var otherKeys = Object.keys(p.stock).filter(k => k !== 'FULLY_PACKED' && k !== 'DIRECT' && !k.toLowerCase().startsWith('cover') && k !== dId);
                        var sum = otherKeys.reduce((a, k) => a + (parseInt(p.stock[k]) || 0), 0);
                        if (sum === 0) {
                            autoHealPackedValue = 1;
                        }
                    }
                }
            }
        }

        if (autoHealPackedValue !== null) {
            url += "&updateMask.fieldPaths=stock.FULLY_PACKED";
            payload.fields.stock.mapValue.fields['FULLY_PACKED'] = { integerValue: autoHealPackedValue };
        }

        var res = await window.fetchWithRetry(url, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        }, 1);

        if (res.ok) {
            if (element) element.style.backgroundColor = '#c8e6c9'; // Green (Success)
            var p = allProducts.find(x => x.id === pid);
            if (p) {
                if (!p.stock) p.stock = {};
                p.stock[dId] = newVal;
                if (autoHealPackedValue !== null) {
                    p.stock['FULLY_PACKED'] = autoHealPackedValue;
                }

                if (p.stock['FULLY_PACKED'] === 1) {
                    p.totalStock = 0;
                } else {
                    var readyList = window.getProductReadyDesigns ? window.getProductReadyDesigns(p.ready) : [];
                    var readySum = 0;
                    var hasExplicitStockForReady = false;
                    if (readyList.length > 0) {
                        readyList.forEach(rd => {
                            var val = undefined;
                            if (p.stock[rd] !== undefined) val = p.stock[rd];
                            else {
                                var clean = rd.replace(/^0+/, '');
                                var pad2 = rd.padStart(2, '0');
                                if (p.stock[clean] !== undefined) val = p.stock[clean];
                                else if (p.stock[pad2] !== undefined) val = p.stock[pad2];
                            }
                            if (val !== undefined) {
                                hasExplicitStockForReady = true;
                                readySum += Math.max(0, parseInt(val) || 0);
                            }
                        });
                    }

                    var specificKeys = Object.keys(p.stock).filter(k => k !== 'DIRECT' && k !== 'FULLY_PACKED' && !k.toLowerCase().startsWith('cover'));
                    var designSum = specificKeys.reduce((a, k) => a + Math.max(0, parseInt(p.stock[k]) || 0), 0);

                    if (hasExplicitStockForReady && readySum > 0) {
                        p.totalStock = readySum;
                        p.stock['FULLY_PACKED'] = 0;
                    } else if (designSum > 0) {
                        p.totalStock = designSum;
                        p.stock['FULLY_PACKED'] = 0;
                    } else if (hasExplicitStockForReady && readySum === 0) {
                        p.totalStock = 0;
                        p.stock['FULLY_PACKED'] = 1;
                    } else if (specificKeys.length > 0) {
                        p.totalStock = 0;
                        p.stock['FULLY_PACKED'] = 1;
                    } else if (p.stock['DIRECT'] !== undefined || p.stock['Cover'] !== undefined) {
                        var dVal = parseInt(p.stock['Cover'] !== undefined ? p.stock['Cover'] : p.stock['DIRECT']) || 0;
                        p.totalStock = dVal;
                        p.stock['FULLY_PACKED'] = dVal === 0 ? 1 : 0;
                    } else {
                        p.totalStock = 999;
                    }
                }

                // Immediately refresh the main page card UI
                if (typeof refreshCardUI === 'function') {
                    refreshCardUI(pid);
                }
            }
            if (element) {
                setTimeout(() => { element.style.backgroundColor = ''; }, 1000);
            }
        } else {
            if (element) element.style.backgroundColor = '#ffcdd2'; // Red (Fail)
            if (typeof window.logAppError === 'function') window.logAppError('updateAdminStock', 'HTTP ' + res.status);
        }
    } catch (e) {
        if (element) element.style.backgroundColor = '#ffcdd2'; // Red (Fail)
        if (typeof window.logAppError === 'function') window.logAppError('updateAdminStock', e.message);
    }
};


window.toggleAllBulkCheckboxes = function (checked) {
    var boxes = document.querySelectorAll('.admin-bulk-check');
    boxes.forEach(box => box.checked = checked);
};

window.applyBulkAdminStock = async function () {
    if (!window.isSuperAdmin && !window.isAdmin) return;
    var qtyInput = document.getElementById('adminBulkQtyInput');
    var boxes = document.querySelectorAll('.admin-bulk-check:checked');
    if (boxes.length === 0) { alert('No designs selected.'); return; }
    if (!qtyInput || qtyInput.value === '') { alert('Please enter a quantity.'); return; }

    var btn = event.currentTarget;
    btn.disabled = true;
    btn.innerText = 'UPDATING...';

    var allBoxes = document.querySelectorAll('.admin-bulk-check');
    var isPackingAll = (boxes.length === allBoxes.length && qtyInput.value === '0');

    // Process sequentially to avoid 409 Contention error
    for (var i = 0; i < boxes.length; i++) {
        var box = boxes[i];
        var did = box.getAttribute('data-did');
        var pid = box.getAttribute('data-pid');
        var docid = box.getAttribute('data-docid');

        // Find the input element associated with this design to pass to updateAdminStock
        // The input is right next to it in the DOM
        var stockInput = box.closest('.swipe-card').querySelector('.admin-stock-input');
        if (stockInput) {
            stockInput.value = qtyInput.value;
            // Await the update to prevent overloading firestore
            await window.updateAdminStock(stockInput, docid, pid, did);
        }
    }

    if (isPackingAll && boxes.length > 0) {
        var docid = boxes[0].getAttribute('data-docid');
        var pid = boxes[0].getAttribute('data-pid');
        await window.updateAdminStock(null, docid, pid, 'FULLY_PACKED', 1);
    } else if (boxes.length > 0) {
        var docid = boxes[0].getAttribute('data-docid');
        var pid = boxes[0].getAttribute('data-pid');
        await window.updateAdminStock(null, docid, pid, 'FULLY_PACKED', 0);
    }

    btn.disabled = false;
    btn.innerText = 'APPLY';
    // Uncheck all after applying
    document.getElementById('adminBulkCheckAll').checked = false;
    window.toggleAllBulkCheckboxes(false);
    qtyInput.value = '';
};

window.formatGlobalErrorLogsText = function (maskPhones) {
    var logs = window._lastRenderedLogs || window.globalErrorLog || [];
    var txt = logs.slice().sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); }).map(function (l) {
        var phoneStr = l.phone ? String(l.phone) : '';
        var msgStr = String(l.msg || l.message || JSON.stringify(l));
        if (maskPhones) {
            var maskFn = function (m) {
                var digits = m.replace(/\D/g, '');
                return digits.length >= 10 ? ('******' + digits.slice(-4)) : m;
            };
            if (phoneStr) phoneStr = maskFn(phoneStr);
            msgStr = msgStr.replace(/(?:\+?91[\s-]?)?[6-9]\d{9}\b/g, maskFn);
        }
        var roleTag = l.role ? String(l.role).toUpperCase() : '';
        var nameTag = l.name ? String(l.name).trim() : '';
        var platTag = l.plat ? String(l.plat) : '';
        var whoBits = [roleTag, nameTag, platTag].filter(Boolean).join(' · ');
        return '[' + new Date(l.ts || Date.now()).toLocaleString('en-IN') + ']' +
            (phoneStr ? ' (' + phoneStr + ')' : '') +
            (whoBits ? ' [' + whoBits + ']' : '') +
            (l.ver ? ' [v' + l.ver + ']' : '') +
            ' ' + (l.src || 'LOG') + ': ' + msgStr;
    }).join('\n');
    return { count: logs.length, text: txt || 'No logs recorded.' };
};

window.copyGlobalErrorLogs = function () {
    var formatted = window.formatGlobalErrorLogsText(false);
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(formatted.text).then(function () { alert('Copied ' + formatted.count + ' log entries.'); }).catch(function () { prompt('Copy logs:', formatted.text); });
    } else {
        prompt('Copy logs:', formatted.text);
    }
};

window.exportGlobalErrorLogs = async function () {
    var txt = window.formatGlobalErrorLogsText(false).text;

    var isNative = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
    var fsPlugin = isNative ? (window.CapacitorFilesystem || (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Filesystem)) : null;
    var sharePlugin = isNative ? (window.CapacitorShare || (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Share)) : null;

    if (isNative && fsPlugin && sharePlugin) {
        try {
            var fileName = 'ds_system_logs_' + new Date().toISOString().slice(0, 10) + '.txt';
            var b64 = btoa(unescape(encodeURIComponent(txt)));
            var wRes = await fsPlugin.writeFile({ path: fileName, data: b64, directory: 'CACHE' });
            await sharePlugin.share({ title: 'Durga Sarees System Logs', files: [wRes.uri] });
            return;
        } catch (e) {
            if (e && e.message && e.message.toLowerCase().includes('cancel')) return;
        }
    }
    try {
        var blob = new Blob([txt], { type: 'text/plain;charset=utf-8' });
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = 'ds_system_logs.txt';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    } catch (e2) {
        window.copyGlobalErrorLogs();
    }
};

window.refreshCloudSystemLogsForExport = async function () {
    if (!window.isSuperAdmin || typeof window.getCachedAuthToken !== 'function') return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    try {
        var tok = await window.getCachedAuthToken(false);
        if (!tok) return;
        var r = await fetch('https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents:runQuery', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + tok },
            body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'SystemLogs' }], orderBy: [{ field: { fieldPath: 'ts' }, direction: 'DESCENDING' }], limit: 200 } })
        });
        if (!r.ok) return;
        var rows = await r.json().catch(function () { return []; });
        if (!Array.isArray(rows)) return;
        var parsed = [];
        rows.forEach(function (row) {
            if (!row.document || !row.document.fields) return;
            var f = row.document.fields;
            parsed.push({
                ts: Number(f.ts && (f.ts.integerValue || f.ts.doubleValue)) || Date.now(),
                src: (f.src && f.src.stringValue) || 'CLOUD',
                msg: (f.msg && f.msg.stringValue) || '',
                phone: (f.phone && f.phone.stringValue) || '',
                ver: (f.ver && f.ver.stringValue) || '',
                role: (f.role && f.role.stringValue) || '',
                name: (f.name && f.name.stringValue) || '',
                plat: (f.plat && f.plat.stringValue) || ''
            });
        });
        window._cloudErrorLogs = parsed;
        var localLogs = window.globalErrorLog || [];
        var seen = {};
        window._lastRenderedLogs = localLogs.concat(parsed).filter(function (l) {
            var key = String(l.ts || '') + '|' + String(l.src || '') + '|' + String(l.msg || '');
            if (seen[key]) return false;
            seen[key] = true;
            return true;
        }).sort(function (a, b) { return (a.ts || 0) - (b.ts || 0); });
    } catch (e) { }
};

window.autoPushLogsToGit = async function (force) {
    if (!window.isSuperAdmin) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    if (window._isAutoPushingLogsToGit) return;
    var lastPush = 0;
    try { lastPush = parseInt(localStorage.getItem('ds_last_git_log_push_ts') || '0', 10) || 0; } catch (e) { }
    if (!force && (Date.now() - lastPush < 240000)) return;
    window._isAutoPushingLogsToGit = true;
    try {
        await window.refreshCloudSystemLogsForExport();
        await window.pushLogsToGitBranch(null, true);
    } catch (e) {
    } finally {
        window._isAutoPushingLogsToGit = false;
    }
};

window.pushLogsToGitBranch = async function (btnEl, isSilent) {
    if (!window.isSuperAdmin) {
        if (!isSilent) alert('Restricted to Super Admin only.');
        return;
    }
    if (isSilent && typeof navigator !== 'undefined' && navigator.onLine === false) return;
    var secretDocUrl = 'https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/SuperAdminSecrets/githubLogs';
    var pat = '';
    try { pat = localStorage.getItem('ds_gh_logs_pat') || ''; } catch (e) { }
    if (!pat && !window._skipGhPatVaultOnce && typeof window.getCachedAuthToken === 'function') {
        try {
            var fbTok = await window.getCachedAuthToken(false);
            if (fbTok) {
                var secRes = await fetch(secretDocUrl, { headers: { 'Authorization': 'Bearer ' + fbTok }, cache: 'no-store' });
                if (secRes.ok) {
                    var secJson = await secRes.json();
                    var vaultPat = secJson && secJson.fields && secJson.fields.pat && secJson.fields.pat.stringValue;
                    if (vaultPat && vaultPat.trim()) {
                        pat = vaultPat.trim();
                        try { localStorage.setItem('ds_gh_logs_pat', pat); } catch (e) { }
                    }
                }
            }
        } catch (e) { }
    }
    if (!pat) {
        if (isSilent) return;
        var entered = prompt('One-time setup (saved ONLY for Super Admin):\nPaste a GitHub Fine-Grained Token with "Contents: Read & Write" permission on mehultibra/DurgaSareesApp:');
        if (!entered || !entered.trim()) return;
        pat = entered.trim();
        window._skipGhPatVaultOnce = false;
        try { localStorage.setItem('ds_gh_logs_pat', pat); } catch (e) { }
        if (typeof window.getCachedAuthToken === 'function') {
            window.getCachedAuthToken(false).then(function (fbTok) {
                if (!fbTok) return;
                fetch(secretDocUrl + '?updateMask.fieldPaths=pat&updateMask.fieldPaths=updatedAt', {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + fbTok },
                    body: JSON.stringify({ fields: { pat: { stringValue: pat }, updatedAt: { integerValue: String(Date.now()) } } })
                }).catch(function () { });
            }).catch(function () { });
        }
    }

    if (!isSilent && (!window._lastRenderedLogs || window._lastRenderedLogs.length === 0)) {
        await window.refreshCloudSystemLogsForExport();
    }
    var formatted = window.formatGlobalErrorLogsText(true);
    var sig = String(formatted.count) + '|' + String(formatted.text.length) + '|' + formatted.text.slice(0, 120);
    if (isSilent) {
        try {
            if (localStorage.getItem('ds_last_git_log_sig') === sig) return;
        } catch (e) { }
    }

    var header = '# Durga Sarees Super Admin Logs (' + (isSilent ? 'Auto-Synced from Phone' : 'Uploaded from Phone') + ')\n' +
        '# Uploaded: ' + new Date().toLocaleString('en-IN') + ' | Entries: ' + formatted.count + '\n\n';
    var contentStr = header + formatted.text + '\n';
    var b64Content = btoa(unescape(encodeURIComponent(contentStr)));

    var prevHtml = btnEl ? btnEl.innerHTML : '';
    if (btnEl) { btnEl.disabled = true; btnEl.innerHTML = 'Sending...'; }

    try {
        var apiUrl = 'https://api.github.com/repos/mehultibra/DurgaSareesApp/contents/latest_logs.txt';
        var ghHeaders = {
            'Accept': 'application/vnd.github+json',
            'Authorization': 'Bearer ' + pat,
            'Content-Type': 'application/json'
        };

        var sha = null;
        var getRes = await fetch(apiUrl + '?ref=logs', { headers: ghHeaders, cache: 'no-store' });
        if (getRes.status === 401 || getRes.status === 403) {
            window._skipGhPatVaultOnce = true;
            try { localStorage.removeItem('ds_gh_logs_pat'); } catch (e) { }
            throw new Error('GitHub token invalid/expired (' + getRes.status + '). Tap Send to PC again to enter a new token.');
        }
        if (getRes.ok) {
            var existing = await getRes.json();
            if (existing && existing.sha) sha = existing.sha;
        }

        var payload = {
            message: 'Update Super Admin mobile logs (' + formatted.count + ' entries)',
            content: b64Content,
            branch: 'logs'
        };
        if (sha) payload.sha = sha;

        var putRes = await fetch(apiUrl, {
            method: 'PUT',
            headers: ghHeaders,
            body: JSON.stringify(payload)
        });
        if (putRes.status === 401 || putRes.status === 403) {
            window._skipGhPatVaultOnce = true;
            try { localStorage.removeItem('ds_gh_logs_pat'); } catch (e) { }
            throw new Error('GitHub permission denied (' + putRes.status + '). Token cleared; tap Send to PC again with Contents Read & Write.');
        }
        if (!putRes.ok) {
            var errBody = await putRes.text().catch(function () { return ''; });
            throw new Error('GitHub HTTP ' + putRes.status + (errBody ? ': ' + errBody.slice(0, 120) : ''));
        }
        window._skipGhPatVaultOnce = false;
        try {
            localStorage.setItem('ds_last_git_log_sig', sig);
            localStorage.setItem('ds_last_git_log_push_ts', String(Date.now()));
        } catch (e) { }
        if (!isSilent) {
            alert('✅ Uploaded ' + formatted.count + ' logs to Git ("logs" branch).\nTell your PC assistant: "check logs from git"!');
        }
    } catch (err) {
        if (!isSilent) alert('❌ Failed to send logs to Git:\n' + (err && err.message ? err.message : err));
    } finally {
        if (btnEl) { btnEl.disabled = false; btnEl.innerHTML = prevHtml || 'Send to PC'; }
    }
};

window.get11zaTargetRecipient = function () {
    var party = window.activeOrderOnBehalf || null;
    if (!party) {
        try { party = JSON.parse(localStorage.getItem('ds_active_on_behalf') || 'null'); } catch (e) { party = null; }
    }
    if (party) {
        var rawPhone = String(party.phone || party.mobile || '').replace(/\D/g, '');
        var p10 = rawPhone.length >= 10 ? rawPhone.slice(-10) : '';
        if (p10.length === 10) {
            var pName = String(party.firm || party.name || party.accountCode || p10).trim();
            return {
                phone12: '91' + p10,
                phone10: p10,
                name: pName,
                label: pName + ' (' + p10 + ')',
                isFallback: false
            };
        }
    }
    return {
        phone12: '919998232380',
        phone10: '9998232380',
        name: 'Super Admin',
        label: 'Super Admin (9998232380)',
        isFallback: true
    };
};

window.clear11zaToken = async function (clearVault) {
    window._skip11zaVaultOnce = true;
    try { localStorage.removeItem('ds_11za_auth_token'); } catch (e) { }
    if (clearVault && typeof window.getCachedAuthToken === 'function') {
        try {
            var fbTok = await window.getCachedAuthToken(false);
            if (fbTok) {
                var secretDocUrl = 'https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/SuperAdminSecrets/11za';
                await fetch(secretDocUrl + '?updateMask.fieldPaths=authToken&updateMask.fieldPaths=updatedAt', {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + fbTok },
                    body: JSON.stringify({
                        fields: {
                            authToken: { stringValue: '' },
                            updatedAt: { integerValue: String(Date.now()) }
                        }
                    })
                });
            }
        } catch (e) { }
    }
};

window.promptReset11zaToken = async function () {
    if (!window.isSuperAdmin) {
        alert('Restricted to Super Admin only.');
        return;
    }
    await window.clear11zaToken(false);
    var cfg = await window.get11zaConfig(true);
    if (cfg && cfg.authToken) {
        var curImgTpl = '';
        try { curImgTpl = localStorage.getItem('ds_11za_image_template') || ''; } catch (e) { }
        if (curImgTpl && confirm('✅ 11za authToken updated!\n\nAlso change your 11za Image Template? (Current: ' + curImgTpl + ')')) {
            await window.clear11zaImageTemplate(false);
            await window.get11zaImageTemplate(true);
        } else {
            alert('✅ 11za authToken updated and synced to Super Admin Vault!');
        }
    }
};

window.clear11zaImageTemplate = async function (clearVault) {
    window._skip11zaImgVaultOnce = true;
    try { localStorage.removeItem('ds_11za_image_template'); } catch (e) { }
    if (clearVault && typeof window.getCachedAuthToken === 'function') {
        try {
            var fbTok = await window.getCachedAuthToken(false);
            if (fbTok) {
                var secretDocUrl = 'https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/SuperAdminSecrets/11za';
                await fetch(secretDocUrl + '?updateMask.fieldPaths=imageTemplateName&updateMask.fieldPaths=updatedAt', {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + fbTok },
                    body: JSON.stringify({
                        fields: {
                            imageTemplateName: { stringValue: '' },
                            updatedAt: { integerValue: String(Date.now()) }
                        }
                    })
                });
            }
        } catch (e) { }
    }
};

window.get11zaImageTemplate = async function (forcePrompt) {
    var secretDocUrl = 'https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/SuperAdminSecrets/11za';
    var imgTemplateName = '';
    if (!forcePrompt) {
        try { imgTemplateName = localStorage.getItem('ds_11za_image_template') || ''; } catch (e) { }
    }
    if (imgTemplateName && /^(false|null|undefined|durga_pdf_simple)$/i.test(imgTemplateName.trim())) {
        imgTemplateName = '';
        try { localStorage.removeItem('ds_11za_image_template'); } catch (e) { }
    }
    if (!forcePrompt && !imgTemplateName && !window._skip11zaImgVaultOnce && typeof window.getCachedAuthToken === 'function') {
        try {
            var fbTok = await window.getCachedAuthToken(false);
            if (fbTok) {
                var secRes = await fetch(secretDocUrl, { headers: { 'Authorization': 'Bearer ' + fbTok }, cache: 'no-store' });
                if (secRes && secRes.ok) {
                    var secJson = await secRes.json();
                    var sf = (secJson && secJson.fields) ? secJson.fields : {};
                    if (sf.imageTemplateName && sf.imageTemplateName.stringValue && sf.imageTemplateName.stringValue.trim()) {
                        var cand = sf.imageTemplateName.stringValue.trim();
                        if (!/^(false|null|undefined|durga_pdf_simple)$/i.test(cand)) {
                            imgTemplateName = cand;
                            try { localStorage.setItem('ds_11za_image_template', imgTemplateName); } catch (e) { }
                        }
                    }
                }
            }
        } catch (e) { }
    }
    if (!imgTemplateName) {
        var bootEl = document.getElementById('boot');
        if (bootEl) bootEl.style.display = 'none';
        var entered = prompt('11za Multiple Images Setup (saved in Super Admin Vault):\nEnter your approved 11za IMAGE template name (must have an Image Header, e.g. durga_image_simple — NOT durga_pdf_simple):');
        if (!entered || !entered.trim()) {
            alert('❌ 11za image template name not entered. Cancelled.');
            return '';
        }
        var cleanTpl = entered.trim();
        if (/^durga_pdf_simple$/i.test(cleanTpl)) {
            alert('❌ "durga_pdf_simple" is a PDF Document template and rejects images.\nCreate/approve an IMAGE-header template in 11za first, then paste its name here.');
            return '';
        }
        if (/^(false|null|undefined)$/i.test(cleanTpl)) {
            alert('❌ Invalid template name.');
            return '';
        }
        imgTemplateName = cleanTpl;
        window._skip11zaImgVaultOnce = false;
        try { localStorage.setItem('ds_11za_image_template', imgTemplateName); } catch (e) { }
        if (typeof window.getCachedAuthToken === 'function') {
            window.getCachedAuthToken(false).then(function (fbTok) {
                if (!fbTok) return;
                fetch(secretDocUrl + '?updateMask.fieldPaths=imageTemplateName&updateMask.fieldPaths=updatedAt', {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + fbTok },
                    body: JSON.stringify({
                        fields: {
                            imageTemplateName: { stringValue: imgTemplateName },
                            updatedAt: { integerValue: String(Date.now()) }
                        }
                    })
                }).catch(function () { });
            }).catch(function () { });
        }
    }
    return imgTemplateName;
};

window.get11zaConfig = async function (forcePrompt) {
    var secretDocUrl = 'https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/SuperAdminSecrets/11za';
    var authToken = '';
    var originWebsite = 'https://www.durgasarees.com/';
    var templateName = 'durga_pdf_simple';

    if (!forcePrompt) {
        try { authToken = localStorage.getItem('ds_11za_auth_token') || ''; } catch (e) { }
    }
    if (authToken && (/^(false|null|undefined)$/i.test(authToken.trim()) || /^(github_pat_|ghp_)/i.test(authToken.trim()))) {
        authToken = '';
        try { localStorage.removeItem('ds_11za_auth_token'); } catch (e) { }
    }
    try { originWebsite = localStorage.getItem('ds_11za_origin') || originWebsite; } catch (e) { }
    try { templateName = localStorage.getItem('ds_11za_template') || templateName; } catch (e) { }

    if (!forcePrompt && !authToken && !window._skip11zaVaultOnce && typeof window.getCachedAuthToken === 'function') {
        try {
            var fbTok = await window.getCachedAuthToken(false);
            if (fbTok) {
                var secRes = await fetch(secretDocUrl, { headers: { 'Authorization': 'Bearer ' + fbTok }, cache: 'no-store' });
                if (secRes && secRes.ok) {
                    var secJson = await secRes.json();
                    var sf = (secJson && secJson.fields) ? secJson.fields : {};
                    if (sf.authToken && sf.authToken.stringValue && sf.authToken.stringValue.trim()) {
                        var candidateTok = sf.authToken.stringValue.trim();
                        if (!/^(false|null|undefined)$/i.test(candidateTok) && !/^(github_pat_|ghp_)/i.test(candidateTok)) {
                            authToken = candidateTok;
                            if (sf.originWebsite && sf.originWebsite.stringValue) originWebsite = sf.originWebsite.stringValue.trim();
                            if (sf.templateName && sf.templateName.stringValue) templateName = sf.templateName.stringValue.trim();
                            if (sf.imageTemplateName && sf.imageTemplateName.stringValue && sf.imageTemplateName.stringValue.trim()) {
                                try { localStorage.setItem('ds_11za_image_template', sf.imageTemplateName.stringValue.trim()); } catch (e) { }
                            }
                            try {
                                localStorage.setItem('ds_11za_auth_token', authToken);
                                localStorage.setItem('ds_11za_origin', originWebsite);
                                localStorage.setItem('ds_11za_template', templateName);
                            } catch (e) { }
                        }
                    }
                }
            }
        } catch (e) { }
    }

    if (!authToken) {
        var bootEl = document.getElementById('boot');
        if (bootEl) bootEl.style.display = 'none';
        var entered = prompt('One-time 11za Setup (saved ONLY in Super Admin Vault):\nPaste your 11za authToken (starts with U2Fsd...):');
        if (!entered || !entered.trim()) {
            alert('❌ 11za authToken not entered. Cancelled.');
            return null;
        }
        var cleanEntered = entered.trim();
        if (/^(github_pat_|ghp_)/i.test(cleanEntered)) {
            alert('❌ That looks like a GitHub token, not your 11za authToken!\nCopy AUTH_TOKEN from 1_Globals_and_Menu.js (line 15) and try again.');
            return null;
        }
        if (/^(false|null|undefined)$/i.test(cleanEntered)) {
            alert('❌ Invalid 11za authToken ("' + cleanEntered + '"). Copy AUTH_TOKEN from 1_Globals_and_Menu.js and try again.');
            return null;
        }
        authToken = cleanEntered;
        window._skip11zaVaultOnce = false;
        try {
            localStorage.setItem('ds_11za_auth_token', authToken);
            localStorage.setItem('ds_11za_origin', originWebsite);
            localStorage.setItem('ds_11za_template', templateName);
        } catch (e) { }
        if (typeof window.getCachedAuthToken === 'function') {
            window.getCachedAuthToken(false).then(function (fbTok) {
                if (!fbTok) return;
                fetch(secretDocUrl + '?updateMask.fieldPaths=authToken&updateMask.fieldPaths=originWebsite&updateMask.fieldPaths=templateName&updateMask.fieldPaths=updatedAt', {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + fbTok },
                    body: JSON.stringify({
                        fields: {
                            authToken: { stringValue: authToken },
                            originWebsite: { stringValue: originWebsite },
                            templateName: { stringValue: templateName },
                            updatedAt: { integerValue: String(Date.now()) }
                        }
                    })
                }).catch(function () { });
            }).catch(function () { });
        }
    }

    return { authToken: authToken, originWebsite: originWebsite, templateName: templateName };
};

window.sendCatalogPdfVia11za = async function (opts) {
    if (!window.isSuperAdmin) {
        alert('Restricted to Super Admin only.');
        return { ok: false, error: 'Not Super Admin' };
    }
    var params = opts || {};
    var pdfBlob = params.blob;
    var rawFileName = String(params.fileName || 'Durga_Sarees_Catalog.pdf').trim();
    var cleanFileName = rawFileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    if (!/\.pdf$/i.test(cleanFileName)) cleanFileName += '.pdf';
    var cleanTitle = String(params.title || 'Durga Sarees').replace(/[^\w\s\-&]/g, ' ').trim() || 'Durga Sarees';
    var itemCount = Math.max(1, parseInt(params.itemCount, 10) || 1);
    var target = window.get11zaTargetRecipient();
    var logFn = (typeof window.logAppError === 'function') ? window.logAppError : function () { };

    if (!pdfBlob || !pdfBlob.size) {
        logFn('11za WhatsApp Error', 'Stage: PDF Build | Empty PDF blob for ' + cleanFileName + ' -> ' + target.label);
        alert('❌ Failed to generate PDF for 11za.');
        return { ok: false, error: 'Empty PDF' };
    }

    var cfg = await window.get11zaConfig();
    if (!cfg || !cfg.authToken) {
        logFn('11za WhatsApp Error', 'Stage: AuthVault | Cancelled or missing 11za authToken');
        return { ok: false, error: 'Missing authToken' };
    }

    var bootScreen = document.getElementById('boot');
    var bootMsg = document.getElementById('bootMsg');
    if (bootScreen) {
        bootScreen.style.display = 'flex';
        if (bootMsg) bootMsg.innerText = 'Sending via 11za to ' + target.phone10 + '...';
    }

    var kbSize = (pdfBlob.size / 1024).toFixed(1);
    logFn('11za Audit: Init', 'To: ' + target.label + ' | File: ' + cleanFileName + ' (' + kbSize + ' KB) | Items: ' + itemCount);

    async function fetch11zaWithRetry(url, initOpts, attempts) {
        var lastErr = null;
        for (var a = 0; a < attempts; a++) {
            var ctrl = new AbortController();
            var tid = setTimeout(function () { ctrl.abort(); }, 25000);
            try {
                var r = await fetch(url, Object.assign({}, initOpts, { signal: ctrl.signal, cache: 'no-store' }));
                clearTimeout(tid);
                return r;
            } catch (fe) {
                clearTimeout(tid);
                lastErr = fe;
                if (a + 1 < attempts) await new Promise(function (res) { setTimeout(res, 600); });
            }
        }
        throw lastErr || new Error('Network timeout');
    }

    try {
        // Step 1: Upload PDF to 11za Media endpoint
        var tUpload0 = Date.now();
        var fd = new FormData();
        fd.append('authToken', cfg.authToken);
        fd.append('file', pdfBlob, cleanFileName);

        var uploadRes = await fetch11zaWithRetry('https://api.11za.in/apis/upload', {
            method: 'POST',
            body: fd
        }, 2);
        var uploadText = await uploadRes.text().catch(function () { return ''; });
        var uploadMs = Date.now() - tUpload0;

        var uploadJson = {};
        try { uploadJson = JSON.parse(uploadText || '{}'); } catch (e) { }
        var uploadLower = uploadText.toLowerCase();
        var isBadUploadToken = (uploadRes.status === 400 || uploadRes.status === 401 || uploadRes.status === 403 || uploadJson.IsSuccess === false) &&
            (uploadRes.status === 401 || uploadRes.status === 403 || uploadLower.includes('authtoken') || uploadLower.includes('invalid token') || uploadLower.includes('unauthorized'));
        if (isBadUploadToken) {
            await window.clear11zaToken(true);
            throw new Error('Upload HTTP ' + uploadRes.status + ' (Bad token cleared — tap Get WhatsApp or 11za Key to re-enter): ' + uploadText.slice(0, 140));
        }

        var uploadedUrl = uploadJson.Data || uploadJson.url || uploadJson.fileUrl || uploadJson.link || '';

        if (!uploadRes.ok || !uploadedUrl) {
            throw new Error('Upload failed HTTP ' + uploadRes.status + ' (' + uploadMs + 'ms): ' + (uploadText || 'No file URL returned').slice(0, 160));
        }
        logFn('11za Audit: Upload', 'HTTP ' + uploadRes.status + ' in ' + uploadMs + 'ms | URL: ' + uploadedUrl);

        // Step 2: Send WhatsApp Template via 11za
        var tSend0 = Date.now();
        var templatePayload = {
            authToken: cfg.authToken,
            sendto: target.phone12,
            originWebsite: cfg.originWebsite,
            templateName: cfg.templateName,
            language: 'en',
            data: [cleanTitle.substring(0, 30), String(itemCount)],
            myfile: String(uploadedUrl),
            myfileName: cleanFileName,
            buttonValue: 'https://www.durgasarees.com'
        };

        var sendRes = await fetch11zaWithRetry('https://api.11za.in/apis/template/sendTemplate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(templatePayload)
        }, 2);
        var sendText = await sendRes.text().catch(function () { return ''; });
        var sendMs = Date.now() - tSend0;
        var sendLower = sendText.toLowerCase();
        var sendJson = {};
        try { sendJson = JSON.parse(sendText || '{}'); } catch (e) { }

        var isBadSendToken = (sendRes.status === 401 || sendRes.status === 403) ||
            ((sendRes.status === 400 || sendJson.IsSuccess === false) && (sendLower.includes('authtoken') || sendLower.includes('invalid token') || sendLower.includes('unauthorized')));
        if (isBadSendToken) {
            await window.clear11zaToken(true);
        }

        var explicitFail = (sendJson.IsSuccess === false) || (sendJson.IsSuccess !== true && (sendLower.includes('false') || sendLower.includes('error')));
        if (!sendRes.ok || explicitFail) {
            throw new Error('SendTemplate HTTP ' + sendRes.status + ' (' + sendMs + 'ms) [' + cfg.templateName + ']' + (isBadSendToken ? ' (Bad token cleared — tap Get WhatsApp or 11za Key to re-enter)' : '') + ': ' + sendText.slice(0, 200));
        }

        window._skip11zaVaultOnce = false;
        logFn('11za Audit: Sent', 'HTTP ' + sendRes.status + ' in ' + sendMs + 'ms | To: ' + target.phone12 + ' | Template: ' + cfg.templateName + ' | Data: [' + cleanTitle.substring(0, 30) + ', ' + itemCount + '] | Res: ' + sendText.slice(0, 140));
        alert('✅ WhatsApp sent via 11za!\n\nTo: ' + target.label + '\nFile: ' + cleanFileName + ' (' + itemCount + ' items)');
        return { ok: true, target: target, url: uploadedUrl, response: sendText };
    } catch (err) {
        var errMsg = (err && err.message) ? err.message : String(err);
        logFn('11za WhatsApp Error', 'To: ' + target.phone12 + ' | ' + errMsg);
        alert('❌ 11za WhatsApp Failed:\n' + errMsg + '\n\nCheck Sync Report → Error Logs for full audit.');
        return { ok: false, error: errMsg };
    } finally {
        if (bootScreen) bootScreen.style.display = 'none';
    }
};

window.urlToWhatsAppJpgBlob = async function (imgUrl, label) {
    var logFn = (typeof window.logAppError === 'function') ? window.logAppError : function () { };
    var blob = null;
    try {
        if (typeof getImageFromDB === 'function') {
            blob = await getImageFromDB(imgUrl);
        }
    } catch (e) { }
    if (!blob || !blob.size) {
        try {
            var res = (typeof window.fetchWithRetry === 'function') ? await window.fetchWithRetry(imgUrl, {}, 2) : await fetch(imgUrl);
            if (res && res.ok) blob = await res.blob();
            else logFn('11za Image Fallback', 'Primary fetch HTTP ' + (res ? res.status : 'NET') + ' for ' + String(label || imgUrl));
        } catch (fe) {
            logFn('11za Image Fallback', 'Fetch error: ' + (fe && fe.message ? fe.message : String(fe)) + ' | ' + String(label || ''));
        }
    }
    if (!blob || !blob.size) return null;

    // WhatsApp Cloud / 11za rejects .webp; convert to clean JPEG on canvas
    try {
        var objUrl = URL.createObjectURL(blob);
        try {
            var imgEl = await new Promise(function (resolve, reject) {
                var im = new Image();
                im.onload = function () { resolve(im); };
                im.onerror = function (err) { reject(err || new Error('Image decode failed')); };
                im.src = objUrl;
            });
            var maxDim = 1280;
            var w = imgEl.naturalWidth || imgEl.width || 800;
            var h = imgEl.naturalHeight || imgEl.height || 1066;
            if (w > maxDim || h > maxDim) {
                if (w >= h) { h = Math.round((h * maxDim) / w); w = maxDim; }
                else { w = Math.round((w * maxDim) / h); h = maxDim; }
            }
            var canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            var ctx = canvas.getContext('2d');
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(0, 0, w, h);
            ctx.drawImage(imgEl, 0, 0, w, h);
            var jpgBlob = await new Promise(function (resolve) {
                canvas.toBlob(function (b) { resolve(b); }, 'image/jpeg', 0.88);
            });
            if (jpgBlob && jpgBlob.size) return jpgBlob;
        } finally {
            try { URL.revokeObjectURL(objUrl); } catch (re) { }
        }
    } catch (convErr) {
        logFn('11za Image Fallback', 'Canvas JPEG fallback for ' + String(label || '') + ': ' + (convErr && convErr.message ? convErr.message : String(convErr)));
    }
    if (/\.jpe?g(\?|$)/i.test(String(imgUrl || '')) || /jpeg/i.test(String(blob.type || ''))) {
        return blob;
    }
    return null;
};

window.sendCatalogImagesVia11za = async function (opts) {
    if (!window.isSuperAdmin) {
        alert('Restricted to Super Admin only.');
        return { ok: false, error: 'Not Super Admin' };
    }
    var params = opts || {};
    var rawItems = Array.isArray(params.items) ? params.items : [];
    var cleanTitle = String(params.title || 'Durga Sarees').replace(/[^\w\s\-&()]/g, ' ').trim() || 'Durga Sarees';
    var target = window.get11zaTargetRecipient();
    var logFn = (typeof window.logAppError === 'function') ? window.logAppError : function () { };

    if (rawItems.length === 0) {
        alert('❌ No images found to send via 11za.');
        return { ok: false, error: 'No images' };
    }
    if (rawItems.length > 15) {
        if (!confirm('Send ' + rawItems.length + ' separate image messages via 11za to ' + target.label + '?\n\nNote: Each image sends as 1 template message.\n(Cancel to keep list smaller or share as 1 PDF instead.)')) {
            return { ok: false, error: 'Cancelled by user' };
        }
    }

    var cfg = await window.get11zaConfig();
    if (!cfg || !cfg.authToken) {
        logFn('11za WhatsApp Error', 'Stage: AuthVault | Cancelled or missing 11za authToken');
        return { ok: false, error: 'Missing authToken' };
    }
    var imgTpl = await window.get11zaImageTemplate();
    if (!imgTpl) {
        logFn('11za WhatsApp Error', 'Stage: ImageTemplate | Cancelled or missing 11za image template');
        return { ok: false, error: 'Missing image template' };
    }

    var bootScreen = document.getElementById('boot');
    var bootMsg = document.getElementById('bootMsg');
    if (bootScreen) {
        bootScreen.style.display = 'flex';
        if (bootMsg) bootMsg.innerText = 'Preparing ' + rawItems.length + ' image(s) for 11za...';
    }

    logFn('11za Audit: Images Init', 'To: ' + target.label + ' | Count: ' + rawItems.length + ' | Template: ' + imgTpl + ' | Title: ' + cleanTitle);

    async function fetch11zaImgWithRetry(url, initOpts, attempts) {
        var lastErr = null;
        for (var a = 1; a <= (attempts || 2); a++) {
            var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
            var tid = ctrl ? setTimeout(function () { ctrl.abort(); }, 30000) : null;
            try {
                var merged = Object.assign({}, initOpts);
                if (ctrl) merged.signal = ctrl.signal;
                var resp = await fetch(url, merged);
                if (tid) clearTimeout(tid);
                return resp;
            } catch (fe) {
                if (tid) clearTimeout(tid);
                lastErr = fe;
                if (a < (attempts || 2)) {
                    logFn('11za Image Fallback', 'Retry ' + a + ' after network error: ' + (fe && fe.message ? fe.message : String(fe)));
                    await new Promise(function (r) { setTimeout(r, 800); });
                }
            }
        }
        throw lastErr || new Error('11za image request failed');
    }

    var sentOk = 0;
    var failNotes = [];
    try {
        for (var i = 0; i < rawItems.length; i++) {
            var item = rawItems[i] || {};
            var imgUrl = item.url || '';
            var dLabel = String(item.designLabel || ('Design ' + (i + 1))).trim();
            var itemTitle = String(item.title || cleanTitle).replace(/[^\w\s\-&()]/g, ' ').trim() || cleanTitle;
            if (bootMsg) bootMsg.innerText = 'Sending 11za Image ' + (i + 1) + '/' + rawItems.length + ' (' + dLabel + ')...';

            var jpgBlob = await window.urlToWhatsAppJpgBlob(imgUrl, dLabel);
            if (!jpgBlob || !jpgBlob.size) {
                failNotes.push(dLabel + ': Failed to convert/fetch JPEG');
                logFn('11za Image Error', 'Index ' + (i + 1) + '/' + rawItems.length + ' (' + dLabel + ') | Could not prepare JPEG');
                continue;
            }

            var safeFile = (itemTitle + '_' + dLabel).replace(/[^a-zA-Z0-9._-]/g, '_') + '.jpg';
            var fd = new FormData();
            fd.append('authToken', cfg.authToken);
            fd.append('file', jpgBlob, safeFile);

            var upRes = await fetch11zaImgWithRetry('https://api.11za.in/apis/upload', { method: 'POST', body: fd }, 2);
            var upText = await upRes.text().catch(function () { return ''; });
            var upJson = {};
            try { upJson = JSON.parse(upText || '{}'); } catch (e) { }
            var upLower = upText.toLowerCase();
            var isBadUpTok = (upRes.status === 400 || upRes.status === 401 || upRes.status === 403 || upJson.IsSuccess === false) &&
                (upRes.status === 401 || upRes.status === 403 || upLower.includes('authtoken') || upLower.includes('invalid token') || upLower.includes('unauthorized'));
            if (isBadUpTok) {
                await window.clear11zaToken(true);
                throw new Error('Upload HTTP ' + upRes.status + ' (Bad token cleared — tap 11za Key to re-enter): ' + upText.slice(0, 140));
            }
            var uploadedUrl = upJson.Data || upJson.url || upJson.fileUrl || upJson.link || '';
            if (!upRes.ok || !uploadedUrl) {
                failNotes.push(dLabel + ': Upload HTTP ' + upRes.status);
                logFn('11za Image Error', 'Upload ' + (i + 1) + '/' + rawItems.length + ' (' + dLabel + ') | HTTP ' + upRes.status + ' | ' + upText.slice(0, 140));
                continue;
            }

            var sendPayload = {
                authToken: cfg.authToken,
                sendto: target.phone12,
                originWebsite: cfg.originWebsite,
                templateName: imgTpl,
                language: 'en',
                data: [itemTitle.substring(0, 30), dLabel.substring(0, 30)],
                myfile: String(uploadedUrl),
                myfileName: safeFile,
                buttonValue: 'https://www.durgasarees.com'
            };
            var sendRes = await fetch11zaImgWithRetry('https://api.11za.in/apis/template/sendTemplate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(sendPayload)
            }, 2);
            var sendText = await sendRes.text().catch(function () { return ''; });
            var sendLower = sendText.toLowerCase();
            var sendJson = {};
            try { sendJson = JSON.parse(sendText || '{}'); } catch (e) { }

            var isBadTok2 = (sendRes.status === 401 || sendRes.status === 403) ||
                ((sendRes.status === 400 || sendJson.IsSuccess === false) && (sendLower.includes('authtoken') || sendLower.includes('invalid token') || sendLower.includes('unauthorized')));
            if (isBadTok2) {
                await window.clear11zaToken(true);
                throw new Error('SendTemplate HTTP ' + sendRes.status + ' (Bad token cleared): ' + sendText.slice(0, 160));
            }

            var explicitFail = (sendJson.IsSuccess === false) || (sendJson.IsSuccess !== true && (sendLower.includes('false') || sendLower.includes('error')));
            if (!sendRes.ok || explicitFail) {
                if (sendLower.includes('template') || sendLower.includes('not found') || sendLower.includes('header') || sendLower.includes('media') || sendLower.includes('param')) {
                    await window.clear11zaImageTemplate(true);
                    throw new Error('Template [' + imgTpl + '] rejected (cleared for re-entry): HTTP ' + sendRes.status + ' ' + sendText.slice(0, 180));
                }
                failNotes.push(dLabel + ': HTTP ' + sendRes.status);
                logFn('11za Image Error', 'Send ' + (i + 1) + '/' + rawItems.length + ' (' + dLabel + ') | HTTP ' + sendRes.status + ' | ' + sendText.slice(0, 160));
                continue;
            }

            sentOk++;
            if (i < rawItems.length - 1) {
                await new Promise(function (r) { setTimeout(r, 350); });
            }
        }

        window._skip11zaVaultOnce = false;
        window._skip11zaImgVaultOnce = false;
        logFn('11za Audit: Images Sent', 'To: ' + target.phone12 + ' | Template: ' + imgTpl + ' | Sent ' + sentOk + '/' + rawItems.length + (failNotes.length ? (' | Fails: ' + failNotes.slice(0, 4).join('; ')) : ''));
        if (sentOk === rawItems.length) {
            alert('✅ Sent all ' + sentOk + ' image(s) via 11za!\n\nTo: ' + target.label + '\nTemplate: ' + imgTpl);
        } else {
            alert('⚠️ Sent ' + sentOk + '/' + rawItems.length + ' image(s) via 11za.\n\nFailed:\n' + (failNotes.slice(0, 5).join('\n') || 'Check Error Logs'));
        }
        return { ok: sentOk > 0, sent: sentOk, total: rawItems.length };
    } catch (err) {
        var errMsg = (err && err.message) ? err.message : String(err);
        logFn('11za Image Error', 'To: ' + target.phone12 + ' | ' + errMsg);
        alert('❌ 11za Image Send Failed:\n' + errMsg + '\n\nCheck Sync Report → Error Logs for details.');
        return { ok: false, error: errMsg, sent: sentOk };
    } finally {
        if (bootScreen) bootScreen.style.display = 'none';
    }
};

window.clearGlobalErrorLogs = function () {
    if (!window.isSuperAdmin) return;
    window.globalErrorLog = [];
    window._cloudErrorLogs = [];
    localStorage.setItem('dsGlobalErrors', '[]');
    if (window.isSuperAdmin && typeof window.getCachedAuthToken === 'function') {
        window.getCachedAuthToken(false).then(function (tok) {
            if (!tok) return;
            fetch('https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents:runQuery', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + tok },
                body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'SystemLogs' }], limit: 200 } })
            }).then(function (r) { return r.json(); }).then(function (rows) {
                if (!Array.isArray(rows)) return;
                rows.forEach(function (row) {
                    if (row.document && row.document.name) {
                        fetch('https://firestore.googleapis.com/v1/' + row.document.name, { method: 'DELETE', headers: { 'Authorization': 'Bearer ' + tok } }).catch(function () { });
                    }
                });
            }).catch(function () { });
        }).catch(function () { });
    }
    window.showGlobalErrorLogs(true);
};

window.showGlobalErrorLogs = function (skipCloudFetch) {
    if (!window.isSuperAdmin && !(window.hasCRMAccess && window.hasCRMAccess())) return;
    var container = document.getElementById('syncReportBody');
    if (!container) return;

    var localLogs = window.globalErrorLog || [];
    var cloudLogs = window._cloudErrorLogs || [];
    var seen = {};
    var logs = localLogs.concat(cloudLogs).filter(function (l) {
        var key = String(l.ts || '') + '|' + String(l.src || '') + '|' + String(l.msg || '');
        if (seen[key]) return false;
        seen[key] = true;
        return true;
    }).sort(function (a, b) { return (a.ts || 0) - (b.ts || 0); });
    window._lastRenderedLogs = logs;

    if (!skipCloudFetch && window.isSuperAdmin && typeof window.getCachedAuthToken === 'function') {
        window.getCachedAuthToken(false).then(function (tok) {
            if (!tok) return;
            fetch('https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents:runQuery', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + tok },
                body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'SystemLogs' }], orderBy: [{ field: { fieldPath: 'ts' }, direction: 'DESCENDING' }], limit: 200 } })
            }).then(function (r) { return r.ok ? r.json() : []; }).then(function (rows) {
                if (!Array.isArray(rows)) return;
                var parsed = [];
                rows.forEach(function (row) {
                    if (!row.document || !row.document.fields) return;
                    var f = row.document.fields;
                    parsed.push({
                        ts: Number(f.ts && (f.ts.integerValue || f.ts.doubleValue)) || Date.now(),
                        src: (f.src && f.src.stringValue) || 'CLOUD',
                        msg: (f.msg && f.msg.stringValue) || '',
                        phone: (f.phone && f.phone.stringValue) || '',
                        ver: (f.ver && f.ver.stringValue) || '',
                        role: (f.role && f.role.stringValue) || '',
                        name: (f.name && f.name.stringValue) || '',
                        plat: (f.plat && f.plat.stringValue) || ''
                    });
                });
                window._cloudErrorLogs = parsed;
                window.showGlobalErrorLogs(true);
            }).catch(function () { });
        }).catch(function () { });
    }

    if (logs.length === 0) {
        container.innerHTML = '<div style="padding:15px; color:#2e7d32; font-weight:bold; text-align:center; background:#e8f5e9; border-radius:6px;">✅ No anomalies detected. System is clean.</div>';
        return;
    }

    var html = '<div style="margin-bottom:10px; font-weight:bold; color:#0f172a;">System & Sync Logs (Local + Cloud, Latest First)</div>';
    html += '<div style="margin-bottom:15px; display:flex; gap:6px; flex-wrap:wrap;">';
    html += '<button onclick="window.clearGlobalErrorLogs()" style="flex:1; background:#e53935; color:white; border:none; padding:8px 8px; border-radius:4px; cursor:pointer; font-size:11.5px;">Clear</button>';
    html += '<button onclick="window.copyGlobalErrorLogs()" style="flex:1; background:#0f766e; color:white; border:none; padding:8px 8px; border-radius:4px; cursor:pointer; font-size:11.5px;">Copy</button>';
    html += '<button onclick="window.exportGlobalErrorLogs()" style="flex:1; background:#4338ca; color:white; border:none; padding:8px 8px; border-radius:4px; cursor:pointer; font-size:11.5px;">Export .txt</button>';
    if (window.isSuperAdmin) {
        html += '<button onclick="window.promptReset11zaToken()" style="flex:1.1; background:#7c3aed; color:white; border:none; padding:8px 8px; border-radius:4px; cursor:pointer; font-size:11.5px; font-weight:bold;">11za Key</button>';
        html += '<button onclick="window.pushLogsToGitBranch(this)" style="flex:1.2; background:#111827; color:white; border:none; padding:8px 8px; border-radius:4px; cursor:pointer; font-size:11.5px; font-weight:bold;">Send to PC (Git)</button>';
    }
    html += '<button onclick="if(typeof resyncFailedProducts === \'function\') { resyncFailedProducts(); } else { alert(\'Sync report not available.\'); }" style="flex:1.1; background:#1976d2; color:white; border:none; padding:8px 8px; border-radius:4px; cursor:pointer; font-size:11.5px;">Resync</button>';
    html += '</div>';

    // Reverse loop to show the newest logs at the top
    for (var i = logs.length - 1; i >= 0; i--) {
        var log = logs[i];
        var src = String(log.src || 'AUDITOR');
        var msg = String(log.msg || log.message || JSON.stringify(log));
        var isInfo = ((src === 'ContactSync' || src.indexOf('11za Audit:') === 0) && !msg.includes('Error:'));
        var bg = isInfo ? '#f0fdf4' : '#ffebee';
        var bdr = isInfo ? '#bbf7d0' : '#ffcdd2';
        var hdClr = isInfo ? '#15803d' : '#b71c1c';
        var whoStr = [log.role ? String(log.role).toUpperCase() : '', log.name || '', log.plat || ''].filter(Boolean).join(' · ');
        var dateStr = new Date(log.ts || new Date()).toLocaleTimeString() + (log.phone ? ' • ' + log.phone : '') + (whoStr ? ' • ' + whoStr : '');
        html += '<div style="margin-bottom:8px; padding:10px; border-radius:6px; background:' + bg + '; border:1px solid ' + bdr + '; font-size:12px; text-align:left;">';
        html += '<div style="color:' + hdClr + '; font-weight:bold; margin-bottom:4px; border-bottom:1px dashed ' + bdr + '; padding-bottom:4px;">' + escHtml(src) + ' <span style="float:right; color:#757575; font-weight:normal;">' + escHtml(dateStr) + '</span></div>';
        html += '<div style="color:#333; word-wrap:break-word;">' + escHtml(msg) + '</div>';
        html += '</div>';
    }

    container.innerHTML = html;
};

// --- OUTBOX SYSTEM ---
window.saveToOutbox = function (docId, designId, fileUri, productName, bypass = false) {
    return getDB().then(db => {
        return new Promise((resolve) => {
            var tx = db.transaction("outbox", "readwrite");
            var req = tx.objectStore("outbox").put({ docId, designId, fileUri, productName, bypass, ts: Date.now(), processAfter: Date.now() + 5000 });
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => resolve(null);
        });
    });
};

window.getOutboxItems = function () {
    return getDB().then(db => {
        return new Promise((resolve) => {
            var tx = db.transaction("outbox", "readonly");
            var req = tx.objectStore("outbox").getAll();
            req.onsuccess = () => resolve(req.result || []);
        });
    });
};

window.deleteFromOutbox = function (keyId) {
    return getDB().then(db => {
        return new Promise((resolve) => {
            var tx = db.transaction("outbox", "readwrite");
            tx.objectStore("outbox").delete(keyId);
            tx.oncomplete = () => resolve(true);
        });
    });
};

window.tempCamDocId = null;
window.tempCamPhotoPath = null;
window.tempCamPid = null;

window.formatProductBreadcrumb = function (sec, cat, prodName) {
    var pSec = (sec || '').trim();
    var pCat = (cat || '').trim();
    var pName = (prodName || '').trim();
    var parts = [];
    if (pSec) parts.push(pSec.charAt(0).toUpperCase() + pSec.slice(1));
    if (pCat) parts.push(pCat);
    if (pName) parts.push(pName);
    return parts.join(' > ');
};

window.triggerAdminCamera = async function (docId, pid, productName = "Product Preview") {
    if (!window.isSuperAdmin && !window.isAdmin) return;
    var defaultDesignId = "02";
    if (window.lastRenderedDesignNames) {
        var names = window.lastRenderedDesignNames.split(',');
        var maxNum = 1;
        names.forEach(n => {
            var match = n.trim().match(/^(\d{1,4})/);
            if (match) {
                var num = parseInt(match[1], 10);
                if (num > maxNum) maxNum = num;
            }
        });
        defaultDesignId = (maxNum + 1).toString().padStart(2, '0');
    }

    try {
        var photo = await Capacitor.Plugins.Camera.getPhoto({
            quality: 100,
            allowEditing: false,
            resultType: 'uri',
            source: 'CAMERA',
            width: 2500, // Explicitly request high resolution
            preserveAspectRatio: true
        });

        window.tempCamDocId = docId;
        window.tempCamPid = pid;
        window.tempCamPhotoPath = photo.path || photo.webPath;

        var modal = document.getElementById('adminCameraPreviewModal');
        var previewImg = document.getElementById('adminPreviewImg');
        var designInput = document.getElementById('adminDesignNumberInput');
        var nameLabel = document.getElementById('adminPreviewProductName');
        var counterEl = document.getElementById('adminPreviewCounter');

        if (previewImg) previewImg.src = photo.webPath;

        window.tempCamIsBulk = false;
        var detailTitle = document.getElementById('detailTitle');
        var p = (window.allProducts || []).find(x => x.id === pid || x.docId === docId) || window.curProduct;
        var pName = (detailTitle && detailTitle.innerText) ? detailTitle.innerText : ((p && p.name) || productName);

        if (nameLabel) {
            nameLabel.value = pName;
            nameLabel.title = pName;
        }

        if (counterEl) counterEl.style.display = 'none';

        if (designInput) {
            designInput.readOnly = false;
            designInput.disabled = false;
            designInput.value = defaultDesignId;
            setTimeout(function () {
                designInput.focus();
                designInput.select();
            }, 120);
        }

        if (modal) modal.style.display = 'flex';

    } catch (e) {
        window.logAppError('Camera Trigger', e.message);
    }
};

window.triggerAdminGallery = async function (docId, pid, productName = "Product Preview") {
    if (!window.isSuperAdmin && !window.isAdmin) return;
    try {
        var res = await Capacitor.Plugins.Camera.pickImages({
            quality: 100,
            limit: 0 // unlimited selection
        });
        if (res && res.photos && res.photos.length > 0) {
            window.tempCamIsBulk = false;
            var p = (window.allProducts || []).find(x => x.id === pid || x.docId === docId) || window.curProduct;
            window.pendingSharedImages = res.photos.map(pPhoto => ({
                uri: pPhoto.path || pPhoto.webPath,
                webPath: pPhoto.webPath,
                docId: docId,
                pid: pid,
                productName: (p && p.name) || productName,
                category: (p && p.cat) || '',
                section: (p && p.section) || window.activeSection || 'Sarees',
                isBulk: false
            }));
            window.tempCamDocId = docId;
            window.tempCamPid = pid;
            window.tempCamProductName = (p && p.name) || productName;
            window.tempCamCat = (p && p.cat) || '';
            window.tempCamSection = (p && p.section) || window.activeSection || 'Sarees';
            window.sharedImagePasteIndex = 0;
            window.showNextSharedImagePreview();
        }
    } catch (e) {
        window.logAppError('Gallery Trigger', e.message);
    }
};

window.retakeAdminPhoto = function () {
    if (!window.isSuperAdmin && !window.isAdmin) return;
    var modal = document.getElementById('adminCameraPreviewModal');
    if (modal) modal.style.display = 'none';

    if (window.pendingSharedImages && window.pendingSharedImages.length > 0 && window.sharedImagePasteIndex !== undefined) {
        // Skip this shared image and move to the next one
        window.sharedImagePasteIndex++;
        if (window.sharedImagePasteIndex < window.pendingSharedImages.length) {
            setTimeout(window.showNextSharedImagePreview, 150);
        } else {
            window.pendingSharedImages = null;
            window.sharedImagePasteIndex = 0;
            window.tempCamIsBulk = false;
            var fabPaste = document.getElementById('fabPasteImages');
            if (fabPaste) fabPaste.style.display = 'none';
            if (window.processCameraOutbox) window.processCameraOutbox();
        }
    } else {
        window.triggerAdminCamera(window.tempCamDocId, window.tempCamPid);
    }
};

window.confirmAdminUpload = async function () {
    if (!window.isSuperAdmin && !window.isAdmin) return;
    var modal = document.getElementById('adminCameraPreviewModal');
    var designInput = document.getElementById('adminDesignNumberInput');
    var finalDesignId = (designInput && designInput.value) ? designInput.value.trim().toUpperCase() : "";

    if (!finalDesignId) {
        alert("Please enter a Design Number");
        if (designInput) designInput.focus();
        return;
    }

    var bypassCb = document.getElementById('adminBypassCloudinary');
    var bypass = bypassCb ? bypassCb.checked : false;

    if (modal) modal.style.display = 'none';

    var p = window.allProducts ? window.allProducts.find(x => x.id === window.tempCamPid || x.docId === window.tempCamDocId) : null;
    if (p && (!p.gridUrl || p.gridUrl.trim() === "" || p.gridUrl.toLowerCase() === "none")) {
        p.gridUrl = "Grid/" + (p.cat || window.tempCamCat || 'General') + "/" + (p.name || window.tempCamProductName) + "/";
        p.zoomUrl = p.gridUrl;
        var patchUrl = "https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/Products/" + window.tempCamDocId + "?updateMask.fieldPaths=gridUrl&updateMask.fieldPaths=zoomUrl";
        window.fetchWithRetry(patchUrl, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ fields: { gridUrl: { stringValue: p.gridUrl }, zoomUrl: { stringValue: p.zoomUrl } } })
        }, 3).then(async function (r) {
            if (r && !r.ok && typeof window.logAppError === 'function') {
                var t = await r.text().catch(function () { return ''; });
                window.logAppError('Confirm Upload', 'gridUrl HTTP ' + r.status + ' | ' + p.name + ' | ' + t.slice(0, 120));
            }
        }).catch(e => {
            console.error("Auto-heal gridUrl failed", e);
            if (typeof window.logAppError === 'function') window.logAppError('Confirm Upload', 'gridUrl err: ' + e.message + ' | ' + p.name);
        });
    }

    // Register typed design ID directly into stock (fixes 15-minute sink trap)
    if (p) {
        if (!p.stock) p.stock = {};
        p.stock[finalDesignId] = 999;
        if (p.stock.DIRECT === undefined) p.stock.DIRECT = 999;
        if (p.stock.FULLY_PACKED === undefined) p.stock.FULLY_PACKED = 0;
        var rList = p.ready ? String(p.ready).split(',').map(s => s.trim()).filter(Boolean) : [];
        if (!rList.includes(finalDesignId)) rList.push(finalDesignId);
        p.ready = rList.join(',');
        p.updateTime = new Date().toISOString();

        var patchStockUrl = "https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/Products/" + window.tempCamDocId + "?updateMask.fieldPaths=stock.%60" + encodeURIComponent(finalDesignId) + "%60&updateMask.fieldPaths=ready&updateMask.fieldPaths=updateTime";
        window.fetchWithRetry(patchStockUrl, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                fields: {
                    stock: { mapValue: { fields: { [finalDesignId]: { integerValue: "999" } } } },
                    ready: { stringValue: p.ready },
                    updateTime: { timestampValue: p.updateTime }
                }
            })
        }, 3).then(async function (r) {
            if (r && !r.ok && typeof window.logAppError === 'function') {
                var t = await r.text().catch(function () { return ''; });
                window.logAppError('Confirm Upload', 'Stock patch HTTP ' + r.status + ' | ' + p.name + ' (' + finalDesignId + ') | ' + t.slice(0, 120));
            }
        }).catch(e => {
            console.warn("Stock update failed", e);
            if (typeof window.logAppError === 'function') window.logAppError('Confirm Upload', 'Stock patch err: ' + e.message + ' | ' + p.name);
        });

        if (window.clearProductFolderCache) {
            window.clearProductFolderCache(p.gridUrl);
        }
    }

    try {
        var outboxId = await window.saveToOutbox(window.tempCamDocId, finalDesignId, window.tempCamPhotoPath, window.tempCamProductName || "", bypass);
        if (outboxId) {
            var toastId = 'undoToast_' + Date.now();
            var toastHtml = `<div id="${toastId}" style="position:fixed; top:70px; left:50%; transform:translateX(-50%); background:#323232; color:#fff; padding:12px 20px; border-radius:4px; font-size:14px; box-shadow:0 3px 10px rgba(0,0,0,0.3); z-index:9999; display:flex; align-items:center; gap:15px;">
                <span>Design "${finalDesignId}" Saved to Outbox.</span>
            </div>`;
            document.body.insertAdjacentHTML('beforeend', toastHtml);

            // Bump product to the top
            var pToBump = window.allProducts ? window.allProducts.find(x => x.id === window.tempCamPid || x.docId === window.tempCamDocId) : null;
            if (pToBump) {
                pToBump.updateTime = new Date().toISOString();
                if (typeof window.applyFilter === 'function') window.applyFilter();

                var fsUrl = "https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/Products/" + window.tempCamDocId + "?updateMask.fieldPaths=updateTime";
                window.fetchWithRetry(fsUrl, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ fields: { updateTime: { timestampValue: pToBump.updateTime } } })
                }, 3).then(async function (r) {
                    if (r && !r.ok && typeof window.logAppError === 'function') {
                        var t = await r.text().catch(function () { return ''; });
                        window.logAppError('Confirm Upload', 'Bump HTTP ' + r.status + ' | ' + pToBump.name + ' | ' + t.slice(0, 120));
                    }
                }).catch(e => {
                    console.error("Auto-bump failed", e);
                    if (typeof window.logAppError === 'function') window.logAppError('Confirm Upload', 'Bump err: ' + e.message + ' | ' + pToBump.name);
                });
            }

            var detailPanel = document.getElementById('detailPanel');
            var grid = document.getElementById('detailImageGrid');
            if (detailPanel && detailPanel.classList.contains('open') && window.curProduct && (window.curProduct.id === window.tempCamPid || window.curProduct.docId === window.tempCamDocId)) {
                if (grid) {
                    var capUri = window.tempCamPhotoPath;
                    if (capUri && window.Capacitor && window.Capacitor.convertFileSrc && !capUri.startsWith('blob:') && !capUri.startsWith('data:')) {
                        capUri = window.Capacitor.convertFileSrc(capUri);
                    }
                    var newImgHtml = `<div style="position:relative; border-radius:8px; overflow:hidden; background:#eee; box-shadow:0 2px 5px rgba(0,0,0,0.1);">
                        <img src="${capUri}" style="width:100%; display:block; aspect-ratio:3/4; object-fit:cover; opacity:0.7;">
                        <div style="position:absolute; bottom:5px; right:5px; background:rgba(0,0,0,0.6); color:#fff; font-size:10px; padding:2px 6px; border-radius:4px;">Uploading ${finalDesignId}...</div>
                    </div>`;
                    grid.insertAdjacentHTML('beforeend', newImgHtml);
                }
            }

            setTimeout(() => {
                var toastEl = document.getElementById(toastId);
                if (toastEl) toastEl.remove();
            }, 3000);
        }
    } catch (e) {
        window.logAppError('Confirm Upload', e.message);
    }

    if (window.pendingSharedImages && window.pendingSharedImages.length > 0 && window.sharedImagePasteIndex !== undefined) {
        window.sharedImagePasteIndex++;
        if (window.sharedImagePasteIndex < window.pendingSharedImages.length) {
            setTimeout(window.showNextSharedImagePreview, 150);
        } else {
            window.pendingSharedImages = null;
            window.sharedImagePasteIndex = 0;
            window.tempCamIsBulk = false;
            var fabPaste = document.getElementById('fabPasteImages');
            if (fabPaste) fabPaste.style.display = 'none';
            if (window.processCameraOutbox) window.processCameraOutbox();
            alert("All images confirmed and queued for upload!");
        }
    } else {
        if (window.processCameraOutbox) window.processCameraOutbox();
    }
};

window.undoOutbox = async function (outboxId, toastId) {
    await window.deleteFromOutbox(outboxId);
    var toastEl = document.getElementById(toastId);
    if (toastEl) toastEl.remove();
    var feedbackHtml = `<div id="deletedToast" style="position:fixed; top:70px; left:50%; transform:translateX(-50%); background:#323232; color:#ff4081; padding:10px 20px; border-radius:4px; font-size:14px; z-index:9999;">Photo Upload Cancelled</div>`;
    document.body.insertAdjacentHTML('beforeend', feedbackHtml);
    setTimeout(() => {
        var el = document.getElementById('deletedToast');
        if (el) el.remove();
    }, 2000);
};

window.processCameraOutbox = async function () {
    var isTeamUploader = Boolean(window.isSuperAdmin || window.isAdmin);
    if (window.isOutboxSyncing) return;
    window.isOutboxSyncing = true;
    var hasSkippedItems = false;
    try {
        var items = await window.getOutboxItems();
        for (var i = 0; i < items.length; i++) {
            var item = items[i];
            if (!isTeamUploader && !String((item && item.docId) || '').startsWith('CUSTOMER_SUBMIT_')) {
                continue;
            }

            // Time-lock check: skip if still within the 5-second UNDO window
            if (item.processAfter && Date.now() < item.processAfter) {
                hasSkippedItems = true;
                continue;
            }

            var safeName = item.productName ? encodeURIComponent(item.productName) : "NA";
            if (item.bypass) {
                safeName += "___BYPASS";
            }
            var filename = `${item.docId}___${item.designId}___${safeName}___${item.ts}.jpg`;
            try {
                var uploadStartTime = Date.now();
                var blob;
                try {
                    // Modern way to read local file URL (Capacitor handles it)
                    var capUri = item.fileUri;
                    if (window.Capacitor && window.Capacitor.convertFileSrc) {
                        capUri = window.Capacitor.convertFileSrc(capUri);
                    }
                    var fRes = await fetch(capUri);
                    if (!fRes.ok) throw new Error("Fetch failed");
                    blob = await fRes.blob();
                } catch (e) {
                    // Fallback to Filesystem base64 string
                    var fsPath = (item.fileUri || '').replace(/^https?:\/\/[^\/]+\/_capacitor_file_\/?/, '/');
                    var fileData = await Capacitor.Plugins.Filesystem.readFile({ path: fsPath });
                    var fRes = await fetch(`data:image/jpeg;base64,${fileData.data}`);
                    blob = await fRes.blob();
                }

                // Direct immediate Grid & Zoom WebP generation & upload (Admin/SuperAdmin only)
                if (isTeamUploader) {
                    try {
                        var pMatch = (window.allProducts || []).find(x => x.docId === item.docId || x.id === item.docId);
                        if (pMatch && pMatch.gridUrl && window.convertAndUploadGridAndZoom) {
                            var zUrl = (pMatch.zoomUrl && pMatch.zoomUrl !== "None") ? pMatch.zoomUrl : pMatch.gridUrl;
                            await window.convertAndUploadGridAndZoom(blob, pMatch.gridUrl, zUrl, item.designId);
                            if (window.clearProductFolderCache) window.clearProductFolderCache(pMatch.gridUrl);
                        }
                    } catch (gzErr) {
                        console.warn("Direct grid/zoom upload in outbox skipped:", gzErr);
                    }
                }

                var uploadUrl = `https://firebasestorage.googleapis.com/v0/b/durga-sarees.firebasestorage.app/o?name=Uploads%2FRaw%2F` + encodeURIComponent(filename);

                var uploadRes = await window.fetchWithRetry(uploadUrl, {
                    method: 'POST',
                    headers: { 'Content-Type': 'image/jpeg' },
                    body: blob
                }, 1);

                if (uploadRes.ok) {
                    await window.deleteFromOutbox(item.id);
                    var uploadDuration = ((Date.now() - uploadStartTime) / 1000).toFixed(2);
                    var totalJourney = ((Date.now() - item.ts) / 1000).toFixed(2);
                    console.log(`✅ Upload Success: File: ${filename} | Net Time: ${uploadDuration}s | Total Journey: ${totalJourney}s`);
                    console.log(`✅ Successfully uploaded: ${filename} in ${uploadDuration}s`);
                } else {
                    throw new Error(`Status ${uploadRes.status}`);
                }
            } catch (err) {
                var errMsg = String(err && err.message ? err.message : err);
                if (/does not exist|enoent|no such file|readfile/i.test(errMsg)) {
                    await window.deleteFromOutbox(item.id);
                    console.warn("Removed dead missing outbox file:", filename, errMsg);
                } else if ((typeof navigator !== 'undefined' && navigator.onLine === false) || /offline|Failed to fetch|NetworkError|Load failed|abort/i.test(errMsg)) {
                    console.warn("Outbox paused offline:", filename);
                } else {
                    if (window.isAdminMode) alert("Camera Upload Error: " + errMsg);
                    window.logAppError('Outbox Uploader', 'Failed to upload ' + filename + ': ' + errMsg);
                }
            }
        }
    } catch (e) {
        console.error("Outbox process error", e);
    } finally {
        window.isOutboxSyncing = false;
        // If items were skipped due to time-lock while uploader was active, schedule a sweep
        if (hasSkippedItems) {
            setTimeout(window.processCameraOutbox, 2500);
        }
    }
};












// ==========================================
// 🖨️ NAS PRINT RELAY: HTML-TO-BITMAP TSPL ENGINE
// ==========================================

window.currentPrintType = null;
window.currentPrintCanvas = null;

function previewLabel(type) {
    if (!window.isSuperAdmin && !window.isAdmin) return;
    if (!curProduct) return;
    window.currentPrintType = type;

    var typeLabels = { sticker: '(Sticker)' };
    document.getElementById('printTypeSpan').innerText = typeLabels[type] || '';

    var stickerContainer = document.getElementById('stickerPreviewContainer');

    // Reset visibility
    stickerContainer.style.display = 'block';
    window.currentPrintCanvas = null;

    var btnEdit = document.getElementById('btnEditStickerLayout');
    if (btnEdit) {
        btnEdit.style.display = window.isSuperAdmin ? 'block' : 'none';
    }

    var sel = document.getElementById('stickerTemplateSelect');
    if (sel && window.stickerLayoutsMap) {
        sel.innerHTML = '';
        Object.keys(window.stickerLayoutsMap).forEach(k => {
            var layout = window.stickerLayoutsMap[k];
            var opt = document.createElement('option');
            opt.value = k;
            opt.innerText = k;
            if (k === (window.currentTemplateName || "Default")) opt.selected = true;
            sel.appendChild(opt);
        });
        sel.style.display = Object.keys(window.stickerLayoutsMap).length > 1 ? 'block' : 'none';
    }



    if (typeof renderStickerTemplate === 'function') {
        renderStickerTemplate('stickerTemplate', false);
    }

    // Generate QR code (encodes SKU so it can be scanned)
    var qrEl = document.getElementById('stkQRCode');
    if (qrEl) {
        qrEl.innerHTML = '';
        if (window.QRCode) {
            var productUrl = "https://durga-sarees.web.app/?pid=" + encodeURIComponent(curProduct.docId || curProduct.id);
            new QRCode(qrEl, {
                text: productUrl,
                width: 100,
                height: 100,
                correctLevel: QRCode.CorrectLevel.M
            });
        }
    }

    setTimeout(() => {
        if (typeof updateStickerCanvasScale === 'function') {
            updateStickerCanvasScale('stickerTemplate');
        }
    }, 100);

    loadPrinters();
    openModal('printPreviewModal');
}


window.changePrintQty = function (delta) {
    var el = document.getElementById('printQtyInput');
    if (el) {
        var v = parseInt(el.value || 1) + delta;
        el.value = Math.max(1, Math.min(100, v));
    }
}

function confirmPrint() {
    if (!window.isSuperAdmin && !window.isAdmin) return;
    var PRINTER_IP = document.getElementById('printerIpInput').value.trim();
    if (!PRINTER_IP) { alert("Please enter a Printer IP!"); return; }

    var qty = document.getElementById('printQtyInput').value;
    if (!qty || isNaN(qty) || parseInt(qty) < 1) return;

    var btn = document.getElementById('btnPrintConfirm');
    btn.innerText = "Rendering...";
    btn.disabled = true;

    var doSendCanvas = function (canvas) {
        var tsplPayload = generateTSPL(canvas, window.currentPrintType, parseInt(qty));
        var base64Payload = uint8ToBase64(tsplPayload);

        if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.TcpSocket) {
            var TcpSocket = window.Capacitor.Plugins.TcpSocket;
            btn.innerText = "Connecting...";
            TcpSocket.connect({ ipAddress: PRINTER_IP, port: 9100 })
                .then(function (res) {
                    btn.innerText = "Sending...";
                    var clientId = res.client;
                    TcpSocket.send({ client: clientId, data: base64Payload, encoding: 'base64' })
                        .then(function () {
                            btn.innerText = "Sent ✅";
                            setTimeout(() => { TcpSocket.disconnect({ client: clientId }); }, 500);
                            setTimeout(() => { closeModals(); btn.innerText = "PRINT"; btn.disabled = false; }, 1500);
                        })
                        .catch(function (err) {
                            btn.innerText = "Send Error";
                            btn.disabled = false;
                            alert("Send failed: " + err.message);
                        });
                })
                .catch(function (err) {
                    btn.innerText = "Connect Error";
                    btn.disabled = false;
                    alert("TCP connect failed: " + err.message);
                });
        } else {
            btn.innerText = "No Printer Plugin";
            btn.disabled = false;
            alert("TcpSocket plugin not available.");
        }
    };

    // ── STICKER: render the live contenteditable template ─────────────
    var tpl = document.getElementById('stickerTemplate');

    // Temporarily hide the dashed preview border, focus indicators, and transform scaling
    var origBorder = tpl.style.border;
    var origBoxShadow = tpl.style.boxShadow;
    var origTransform = tpl.style.transform;

    tpl.style.border = 'none';
    tpl.style.boxShadow = 'none';
    tpl.style.transform = 'none';

    // Also hide any active focus underlines on contenteditable fields
    ['stkProduct', 'stkPrice', 'stkDesign', 'stkFabric', 'stkCut'].forEach(function (id) {
        var el = document.getElementById(id);
        if (el) el.style.borderBottom = 'none';
    });

    setTimeout(function () {
        html2canvas(tpl, { scale: 1, useCORS: true, backgroundColor: '#ffffff' }).then(function (canvas) {
            // Restore the preview styling
            tpl.style.border = origBorder;
            tpl.style.boxShadow = origBoxShadow;
            tpl.style.transform = origTransform;
            window.currentPrintCanvas = canvas;
            doSendCanvas(canvas);
        }).catch(function (err) {
            tpl.style.border = origBorder;
            tpl.style.boxShadow = origBoxShadow;
            tpl.style.transform = origTransform;
            btn.innerText = "Render Error";
            btn.disabled = false;
            alert("Could not render sticker: " + err.message);
        });
    }, 50);
}

// ==========================================
// MULTI-PRINTER UI LOGIC
// ==========================================
function loadPrinters() {
    var printers = JSON.parse(localStorage.getItem('dsPrinters') || "[]");
    var sel = document.getElementById('printerSelect');
    sel.innerHTML = '<option value="">-- Add New Printer --</option>';

    printers.forEach((p, i) => {
        var opt = document.createElement('option');
        opt.value = i;
        opt.innerText = p.name + " (" + p.ip + ")";
        sel.appendChild(opt);
    });

    // Auto-select the last used IP for this type
    var lastIp = localStorage.getItem("dsStickerPrinterIp_" + (window.currentTemplateName || "Default"));

    if (lastIp) {
        var foundIdx = printers.findIndex(p => p.ip === lastIp);
        if (foundIdx !== -1) {
            sel.value = foundIdx;
            document.getElementById('printerNameInput').value = printers[foundIdx].name;
            document.getElementById('printerIpInput').value = printers[foundIdx].ip;
        } else {
            sel.value = "";
            document.getElementById('printerNameInput').value = "";
            document.getElementById('printerIpInput').value = lastIp;
        }
    } else {
        sel.value = "";
        document.getElementById('printerNameInput').value = "";
        document.getElementById('printerIpInput').value = "";
    }
}

function onPrinterSelectChange() {
    var sel = document.getElementById('printerSelect');
    var printers = JSON.parse(localStorage.getItem('dsPrinters') || "[]");

    if (sel.value === "") {
        document.getElementById('printerNameInput').value = "";
        document.getElementById('printerIpInput').value = "";
    } else {
        var p = printers[sel.value];
        document.getElementById('printerNameInput').value = p.name;
        document.getElementById('printerIpInput').value = p.ip;
    }
}

function savePrinter() {
    var name = document.getElementById('printerNameInput').value.trim();
    var ip = document.getElementById('printerIpInput').value.trim();

    if (!name || !ip) {
        alert("Please enter both Name and IP Address!");
        return;
    }

    var printers = JSON.parse(localStorage.getItem('dsPrinters') || "[]");
    var sel = document.getElementById('printerSelect');

    if (sel.value === "") {
        // Add new
        printers.push({ name: name, ip: ip });
    } else {
        // Update existing
        printers[sel.value] = { name: name, ip: ip };
    }

    localStorage.setItem('dsPrinters', JSON.stringify(printers));

    // Set as default for this type
    localStorage.setItem("dsStickerPrinterIp_" + (window.currentTemplateName || "Default"), ip);

    loadPrinters();
    alert("Printer saved!");
}

function deletePrinter() {
    var sel = document.getElementById('printerSelect');
    if (sel.value === "") return;

    if (!confirm("Delete this printer?")) return;

    var printers = JSON.parse(localStorage.getItem('dsPrinters') || "[]");
    printers.splice(sel.value, 1);
    localStorage.setItem('dsPrinters', JSON.stringify(printers));
    loadPrinters();
}

function generateTSPL(canvas, type, qty) {
    var ctx = canvas.getContext('2d');
    var w = canvas.width;
    var h = canvas.height;
    var imgData = ctx.getImageData(0, 0, w, h).data;

    var widthBytes = Math.ceil(w / 8);
    var bitmapLength = widthBytes * h;
    var bitmapData = new Uint8Array(bitmapLength);

    // Floyd-Steinberg or simple thresholding to 1-bit monochrome
    for (var y = 0; y < h; y++) {
        for (var x = 0; x < w; x++) {
            var i = (y * w + x) * 4;

            var r = imgData[i];
            var g = imgData[i + 1];
            var b = imgData[i + 2];
            var a = imgData[i + 3];

            // Treat transparent pixels as white (background)
            if (a < 128) {
                r = 255; g = 255; b = 255;
            }

            // RGB to Grayscale
            var gray = (r * 0.299 + g * 0.587 + b * 0.114);
            var isBlack = gray < 128; // Simple threshold

            // Fix inverted color specifically for sticker printers
            if (type === 'sticker') {
                isBlack = !isBlack;
            }

            if (isBlack) {
                var byteIndex = (y * widthBytes) + Math.floor(x / 8);
                var bitIndex = 7 - (x % 8);
                bitmapData[byteIndex] |= (1 << bitIndex);
            }
        }
    }

    // TSPL Commands
    var headerStr = "";

    // Sticker dynamic size from canvas dimensions exactly (converted to mm with decimals)
    var stkW_mm = (w / 8).toFixed(2);
    var stkH_mm = (h / 8).toFixed(2);
    var stkGap = window.stickerLayout ? (window.stickerLayout.gap_mm !== undefined && window.stickerLayout.gap_mm !== null ? window.stickerLayout.gap_mm : 3) : 3;
    var stkSensor = window.stickerLayout ? (window.stickerLayout.sensor || "GAP") : "GAP";

    headerStr += "SIZE " + stkW_mm + " mm, " + stkH_mm + " mm\n";
    if (stkSensor === "BLINE") {
        headerStr += "BLINE " + stkGap + " mm, 0 mm\n";
    } else if (stkSensor === "CONT") {
        headerStr += "GAP 0 mm, 0 mm\n";
    } else {
        headerStr += "GAP " + stkGap + " mm, 0 mm\n";
    }
    headerStr += "DIRECTION 1\n"; // 180 degree rotate for stickers
    headerStr += "REFERENCE 0,0\n";
    headerStr += "CLS\n";

    // BITMAP X,Y,width_bytes,height,mode,bitmap_data
    var bitmapCmdStr = "BITMAP 0,0," + widthBytes + "," + h + ",0,";

    var footerStr = "\nPRINT " + (qty || 1) + "\n";

    var headerBytes = new TextEncoder().encode(headerStr + bitmapCmdStr);
    var footerBytes = new TextEncoder().encode(footerStr);

    var finalPayload = new Uint8Array(headerBytes.length + bitmapData.length + footerBytes.length);
    finalPayload.set(headerBytes, 0);
    finalPayload.set(bitmapData, headerBytes.length);
    finalPayload.set(footerBytes, headerBytes.length + bitmapData.length);

    return finalPayload;
}

function uint8ToBase64(u8Arr) {
    var CHUNK_SIZE = 0x8000;
    var index = 0;
    var length = u8Arr.length;
    var result = '';
    var slice;
    while (index < length) {
        slice = u8Arr.subarray(index, Math.min(index + CHUNK_SIZE, length));
        result += String.fromCharCode.apply(null, slice);
        index += CHUNK_SIZE;
    }
    return btoa(result);
}


// Force status bar icons to be dark on startup (backward-compatible for 1.0.19/1.0.20 APKs)
document.addEventListener('DOMContentLoaded', () => {
    try {
        const sb = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.StatusBar;
        if (sb && typeof sb.setStyle === 'function') {
            Promise.resolve(sb.setStyle({ style: 'LIGHT' })).catch(e => console.log('StatusBar error:', e));
        }
    } catch (e) {}
});

// Deep Link Native Handling
window.pendingDeepLinkPid = null;
if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App) {
    window.Capacitor.Plugins.App.addListener('appUrlOpen', data => {
        if (data && data.url) {
            try {
                var parsed = (typeof window.extractDeepLinkParams === 'function') ? window.extractDeepLinkParams(data.url) : null;
                if (!parsed) {
                    let urlObj = new URL(data.url);
                    let path = (urlObj.pathname || '').replace(/\/+$/, '');
                    let pMatch = path.match(/^\/p\/([^/?#]+)$/i);
                    let lMatch = path.match(/^\/l\/([^/?#]+)$/i);
                    parsed = {
                        pid: (urlObj.searchParams.get('pid') || (pMatch && pMatch[1] ? decodeURIComponent(pMatch[1]) : '')).trim(),
                        list: (urlObj.searchParams.get('list') || (lMatch && lMatch[1] ? decodeURIComponent(lMatch[1]) : '')).trim(),
                        favids: (urlObj.searchParams.get('favids') || '').trim(),
                        design: (urlObj.searchParams.get('d') || urlObj.searchParams.get('design') || '').trim()
                    };
                }
                if (parsed.design) window._pendingDeepLinkDesign = parsed.design;
                if (parsed.pid) {
                    if (typeof allProducts !== 'undefined' && allProducts.length > 0 && typeof openDetail === 'function') {
                        openDetail(parsed.pid);
                    } else {
                        window.pendingDeepLinkPid = parsed.pid;
                    }
                } else if (parsed.list || parsed.favids) {
                    var normUrl = data.url.includes('?') ? data.url : ('https://durga-sarees.web.app/?list=' + encodeURIComponent(parsed.list));
                    window.pendingSharedListUrl = normUrl;
                    try { localStorage.setItem('ds_pending_shared_list_url', JSON.stringify({ url: normUrl, ts: Date.now() })); } catch (se) { }
                    if (typeof allProducts !== 'undefined' && allProducts.length > 0 && typeof window.handleSharedFavListUrl === 'function') {
                        window.handleSharedFavListUrl(normUrl);
                    }
                }
            } catch (e) { }
        }
    });
}

// Share Target Listener
window.pendingSharedImages = null;
window.openShareTargetRouterModal = function (files) {
    if (!files || files.length === 0) return;
    window.pendingSharedImages = files;

    var isShareAdmin = Boolean(window.isSuperAdmin || window.isAdmin || localStorage.getItem('dsIsAdmin') === 'true');
    if (isShareAdmin) {
        var admCount = document.getElementById('adminShareCount');
        if (admCount) admCount.innerText = files.length;
        window.openModal('adminShareModal');
    } else {
        var custCount = document.getElementById('customerShareCount');
        if (custCount) custCount.innerText = files.length;

        // Populate category dropdown
        var catSelect = document.getElementById('custShareCat');
        if (catSelect) {
            catSelect.innerHTML = '<option value="">(Optional) Select Category...</option>';
            var catSet = new Set();
            (window.allProducts || []).forEach(p => { if (p.cat) catSet.add(p.cat); });
            Array.from(catSet).sort().forEach(c => {
                var opt = document.createElement('option');
                opt.value = c; opt.innerText = c;
                catSelect.appendChild(opt);
            });
        }

        window.openModal('customerShareModal');
    }
};

if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.CapacitorShareTarget) {
    window.Capacitor.Plugins.CapacitorShareTarget.addListener('shareReceived', (event) => {
        if (!event.files || event.files.length === 0) return;
        window.openShareTargetRouterModal(event.files);
    });
}

window.routeShareToNewProduct = function () {
    closeModals(true); // pass true to prevent history.back() race condition
    setTimeout(function () {
        if (typeof window.openAddProductModal === 'function') {
            window.openAddProductModal();
        } else if (typeof openAddProductModal === 'function') {
            openAddProductModal();
        } else {
            alert("Error: openAddProductModal is not defined.");
        }
    }, 100);
};

window.adminShareSearchProduct = function () {
    if (!window.isSuperAdmin && !window.isAdmin) return;
    var q = document.getElementById('adminShareSearch').value.toLowerCase().trim();
    var resDiv = document.getElementById('adminShareSearchResults');
    if (q.length < 2) {
        resDiv.style.display = 'none';
        return;
    }

    var matches = window.allProducts.filter(p =>
        (p.name && p.name.toLowerCase().includes(q)) ||
        (p.sku && p.sku.toLowerCase().includes(q))
    ).slice(0, 15); // Top 15 matches

    if (matches.length === 0) {
        resDiv.innerHTML = '<div style="padding: 10px; color: #888; text-align: center;">No matches found</div>';
    } else {
        var html = '';
        matches.forEach(p => {
            html += `<div onclick="window.selectAdminShareProduct('${p.id}')" style="padding: 10px; border-bottom: 1px solid #eee; cursor: pointer; display: flex; justify-content: space-between; align-items: center;">
                <div>
                    <div style="font-weight: bold; color: #333;">${p.name}</div>
                    <div style="font-size: 11px; color: #777;">SKU: ${p.sku || 'N/A'} &bull; ${p.cat || ''}</div>
                </div>
                <i class="fas fa-chevron-right" style="color: #ccc; font-size: 12px;"></i>
            </div>`;
        });
        resDiv.innerHTML = html;
    }
    resDiv.style.display = 'block';
};

window.selectAdminShareProduct = function (pid) {
    if (!window.isSuperAdmin && !window.isAdmin) return;
    closeModals(true);

    // Reset search UI for next time
    document.getElementById('adminShareSearch').value = '';
    document.getElementById('adminShareSearchResults').style.display = 'none';
    var addBtn = document.getElementById('adminShareSearch').parentElement.previousElementSibling;
    if (addBtn) addBtn.style.display = 'block';
    document.getElementById('adminShareExistingWrapper').style.display = 'none';

    // Open detail page then paste
    setTimeout(function () {
        if (typeof openDetail === 'function') {
            openDetail(pid);
            setTimeout(function () {
                window.pasteSharedImages();
            }, 300); // Give it a tiny bit to render
        }
    }, 100);
};

window.routeShareToExistingProduct = function () {
    // Deprecated. Handled directly by search now.
};

window.pasteSharedImages = async function () {
    if (!window.pendingSharedImages || window.pendingSharedImages.length === 0) return;
    if (!window.curProduct) return alert("Open a product first!");

    window.tempCamDocId = window.curProduct.docId;
    window.tempCamPid = window.curProduct.id;
    window.tempCamProductName = window.curProduct.name;
    window.tempCamIsNewProduct = false;
    window.sharedImagePasteIndex = 0;

    window.showNextSharedImagePreview();
};

window.showNextSharedImagePreview = async function () {
    if (!window.pendingSharedImages || window.sharedImagePasteIndex >= window.pendingSharedImages.length) {
        window.pendingSharedImages = null;
        window.sharedImagePasteIndex = 0;
        window.tempCamIsBulk = false;
        var fabPaste = document.getElementById('fabPasteImages');
        if (fabPaste) fabPaste.style.display = 'none';
        var modal = document.getElementById('adminCameraPreviewModal');
        if (modal) modal.style.display = 'none';
        if (window.processCameraOutbox) window.processCameraOutbox();
        alert("All images confirmed and queued for upload!");
        return;
    }

    let sFile = window.pendingSharedImages[window.sharedImagePasteIndex];
    if (sFile.file && (sFile.file instanceof Blob || (typeof File !== 'undefined' && sFile.file instanceof File))) {
        window.tempCamPhotoBlob = sFile.file;
        window.tempCamPhotoPath = sFile.uri || URL.createObjectURL(sFile.file);
    } else {
        window.tempCamPhotoBlob = null;
        window.tempCamPhotoPath = sFile.uri || sFile.webPath;
    }

    if (sFile.docId) window.tempCamDocId = sFile.docId;
    if (sFile.pid) window.tempCamPid = sFile.pid;
    if (sFile.productName) window.tempCamProductName = sFile.productName;
    if (sFile.category) window.tempCamCat = sFile.category;
    if (sFile.section) window.tempCamSection = sFile.section;

    var maxNum = 0;
    if (window.lastRenderedDesignNames && !window.tempCamIsNewProduct) {
        var names = window.lastRenderedDesignNames.split(',');
        names.forEach(n => {
            var match = n.trim().match(/^(\d{1,4})/);
            if (match) {
                var num = parseInt(match[1], 10);
                if (num > maxNum) maxNum = num;
            }
        });
    }
    var nextNum = maxNum + 1 + window.sharedImagePasteIndex;
    var defaultDesignId = sFile.cleanName || nextNum.toString().padStart(2, '0');

    var modal = document.getElementById('adminCameraPreviewModal');
    var previewImg = document.getElementById('adminPreviewImg');
    var designInput = document.getElementById('adminDesignNumberInput');
    var nameLabel = document.getElementById('adminPreviewProductName');
    var counterEl = document.getElementById('adminPreviewCounter');

    if (previewImg) {
        var capUri = window.tempCamPhotoPath;
        if (capUri && window.Capacitor && window.Capacitor.convertFileSrc && !capUri.startsWith('blob:') && !capUri.startsWith('data:')) {
            capUri = window.Capacitor.convertFileSrc(capUri);
        }
        previewImg.src = capUri;
    }

    if (designInput) {
        designInput.readOnly = false;
        designInput.disabled = false;
        designInput.value = defaultDesignId;
        setTimeout(function () {
            designInput.focus();
            designInput.select();
        }, 120);
    }

    if (nameLabel) {
        var isBulk = !!(sFile && sFile.isBulk) || !!window.tempCamIsBulk;
        var p = (window.allProducts || []).find(x => x.id === window.tempCamPid || x.docId === window.tempCamDocId) || window.curProduct;
        var pName = (p && p.name) || window.tempCamProductName || '';
        if (isBulk) {
            var pSec = window.tempCamSection || (p && p.section) || window.activeSection || 'Sarees';
            var pCat = window.tempCamCat || (p && p.cat) || '';
            var breadcrumb = window.formatProductBreadcrumb(pSec, pCat, pName);
            nameLabel.value = breadcrumb;
            nameLabel.title = breadcrumb;
        } else {
            var detailTitle = document.getElementById('detailTitle');
            var regularName = (detailTitle && detailTitle.innerText) ? detailTitle.innerText : (pName || 'Product Preview');
            nameLabel.value = regularName;
            nameLabel.title = regularName;
        }
    }

    if (counterEl) {
        if (window.pendingSharedImages.length > 1) {
            counterEl.style.display = 'block';
            counterEl.innerText = `Image ${window.sharedImagePasteIndex + 1} of ${window.pendingSharedImages.length}`;
        } else {
            counterEl.style.display = 'none';
        }
    }

    if (modal) modal.style.display = 'flex';
};

window.submitCustomerSharedImages = async function () {
    if (!window.pendingSharedImages || window.pendingSharedImages.length === 0) return;

    var btn = event.currentTarget;
    var originalText = btn.innerHTML;
    btn.innerHTML = "Submitting...";
    btn.disabled = true;

    var cat = document.getElementById('custShareCat').value.trim();
    var notes = document.getElementById('custShareNotes').value.trim();

    var uploaderName = "Unknown";
    if (typeof firebase !== 'undefined' && firebase.auth().currentUser) {
        uploaderName = firebase.auth().currentUser.displayName || firebase.auth().currentUser.phoneNumber || "Customer";
    }

    var timestamp = Date.now();
    var submissionPayload = {
        fields: {
            uploaderName: { stringValue: uploaderName },
            category: { stringValue: cat },
            notes: { stringValue: notes },
            timestamp: { integerValue: timestamp },
            status: { stringValue: "Pending" },
            imageCount: { integerValue: window.pendingSharedImages.length },
            images: { arrayValue: { values: [] } } // We'll just push to outbox for now
        }
    };

    try {
        // Just push them to outbox under a special docId
        var tempDocId = "CUSTOMER_SUBMIT_" + timestamp;
        for (let idx = 0; idx < window.pendingSharedImages.length; idx++) {
            let sFile = window.pendingSharedImages[idx];
            let designNum = (idx + 1).toString().padStart(2, '0');
            await window.saveToOutbox(tempDocId, designNum, sFile.uri, uploaderName + " - " + notes, true);
        }

        window.pendingSharedImages = null;
        window.processCameraOutbox();
        closeModals();
        alert("Images submitted to Admin successfully!");
    } catch (e) {
        alert("Error submitting: " + e.message);
    } finally {
        btn.innerHTML = originalText;
        btn.disabled = false;
    }
};


// Instagram Links Logic
window.openIgLinks = function () {
    if (!window.curProduct) return;

    var links = [];
    try {
        links = JSON.parse(window.curProduct.igLinks || "[]");
    } catch (e) { }

    var editBtn = document.getElementById('igEditBtn');
    if (editBtn) {
        editBtn.style.display = window.isAdminMode ? 'block' : 'none';
    }

    if (links.length === 0) {
        if (window.isAdminMode) {
            window.openIgLinksEditor();
        } else {
            alert("No reference links available for this product.");
        }
    } else {
        var isSingleNonIg = links.length === 1 && !window.isAdminMode && !(links[0].url.includes("instagram.com/p/") || links[0].url.includes("instagram.com/reel/"));
        if (isSingleNonIg) {
            window.open(links[0].url, '_blank');
            return;
        }

        // Multiple links, Admin Mode, or Embeddable IG links
        var listContainer = document.getElementById('igLinksList');
        listContainer.innerHTML = '';
        links.forEach(l => {
            var container = document.createElement('div');
            container.style.display = "block";
            container.style.padding = "12px";
            container.style.border = "1px solid #ddd";
            container.style.borderRadius = "8px";
            container.style.marginBottom = "10px";
            container.style.position = "relative";

            var isIg = l.url && (l.url.includes("instagram.com/p/") || l.url.includes("instagram.com/reel/"));
            if (isIg) {
                // Ensure it ends with /embed and add hidecaption
                var embedUrl = l.url.split('?')[0]; // remove query params
                if (!embedUrl.endsWith('/')) embedUrl += '/';
                embedUrl += 'embed?hidecaption=true';

                // Add iframe with a CSS crop hack to hide the top Instagram profile header
                container.innerHTML = `
                <div class="ig-embed-container" data-src="${embedUrl}" style="width: 100%; height: 500px; overflow: hidden; border-radius: 6px; position: relative; background: #000;">
                    <iframe width="100%" height="560" frameborder="0" scrolling="no" allowtransparency="true" allowfullscreen="true" style="border:none; display:block; margin-top: -54px; width:100%;"></iframe>
                    <div onclick="window.toggleIgFullscreen(this.parentElement)" style="position: absolute; bottom: 15px; right: 15px; background: rgba(0,0,0,0.6); color: white; width: 36px; height: 36px; border-radius: 50%; display: flex; align-items: center; justify-content: center; cursor: pointer; z-index: 10; box-shadow: 0 2px 5px rgba(0,0,0,0.3);">
                        <i class="fas fa-expand"></i>
                    </div>
                </div>`;
            } else {
                // Fallback to normal link
                container.innerHTML = `<a href="${l.url}" target="_blank" style="font-size:13px; color:blue; word-break: break-all; text-decoration:none;">${l.url}</a>`;
            }
            listContainer.appendChild(container);
        });

        window.openModal('igLinksViewerModal');

        // Use Intersection Observer to only load and play the visible reel
        setTimeout(() => {
            var observer = new IntersectionObserver((entries) => {
                entries.forEach(entry => {
                    var iframe = entry.target.querySelector('iframe');
                    var src = entry.target.getAttribute('data-src');
                    if (entry.isIntersecting) {
                        if (iframe && iframe.src !== src) {
                            iframe.src = src;
                        }
                    } else {
                        if (iframe && iframe.src) {
                            iframe.src = ''; // Stops the video/sound
                        }
                    }
                });
            }, {
                root: document.getElementById('igLinksList'),
                threshold: 0.5
            });

            var embedContainers = document.querySelectorAll('#igLinksList .ig-embed-container');
            embedContainers.forEach(c => observer.observe(c));

            // Store observer on the modal so we can disconnect it later if needed, though it's bound to the DOM elements anyway.
            window.currentIgObserver = observer;
        }, 100);
    }
};

window.toggleIgFullscreen = function (container) {
    if (!document.fullscreenElement) {
        // Enter fullscreen
        var req = container.requestFullscreen || container.webkitRequestFullscreen || container.msRequestFullscreen;
        if (req) {
            req.call(container).then(() => {
                var iframe = container.querySelector('iframe');
                if (iframe) {
                    iframe.style.height = "100vh";
                    iframe.style.marginTop = "0";
                }
                var icon = container.querySelector('.fa-expand');
                if (icon) {
                    icon.classList.remove('fa-expand');
                    icon.classList.add('fa-compress');
                }
            }).catch(e => console.log("Fullscreen err:", e));
        }
    } else {
        // Exit fullscreen (fullscreenchange event listener resets iframe styles and icons automatically)
        var ext = document.exitFullscreen || document.webkitExitFullscreen || document.msExitFullscreen;
        if (ext) {
            ext.call(document).catch(e => console.log("Exit fullscreen err:", e));
        }
    }
};

// Also listen for hardware/escape key fullscreen exits
document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement) {
        document.querySelectorAll('.ig-embed-container').forEach(container => {
            var iframe = container.querySelector('iframe');
            if (iframe) {
                iframe.style.height = "560px";
                iframe.style.marginTop = "-54px";
            }
            var icon = container.querySelector('.fa-compress');
            if (icon) {
                icon.classList.remove('fa-compress');
                icon.classList.add('fa-expand');
            }
        });
    }
});

window.openIgLinksEditor = function () {
    document.querySelectorAll('.action-modal').forEach(m => m.style.display = 'none');
    if (!window.curProduct || !window.isAdminMode) return;

    var links = [];
    try {
        links = JSON.parse(window.curProduct.igLinks || "[]");
    } catch (e) { }

    var container = document.getElementById('igLinksEditContainer');
    container.innerHTML = '';

    if (links.length === 0) {
        window.addIgLinkRow();
    } else {
        links.forEach(l => window.addIgLinkRow(l.text, l.url));
    }

    window.openModal('igLinksEditorModal');
};

window.addIgLinkRow = function (text = "", url = "") {
    var container = document.getElementById('igLinksEditContainer');

    var row = document.createElement('div');
    row.className = "ig-link-row";
    row.style.display = "flex";
    row.style.flexDirection = "column";
    row.style.gap = "8px";
    row.style.padding = "12px";
    row.style.border = "1px solid #eee";
    row.style.borderRadius = "8px";
    row.style.position = "relative";

    row.innerHTML = `
        <i class="fas fa-times" onclick="this.parentElement.remove()" style="position:absolute; right:10px; top:10px; color:red; cursor:pointer;"></i>
        <input type="text" class="ig-link-text" placeholder="Link Title (e.g., Reel 1)" value="${text}" style="padding:10px; border:1px solid #ccc; border-radius:6px; font-size:14px; width:100%;">
        <input type="url" class="ig-link-url" placeholder="https://instagram.com/..." value="${url}" style="padding:10px; border:1px solid #ccc; border-radius:6px; font-size:14px; width:100%;">
    `;

    container.appendChild(row);
};

window.saveIgLinks = async function () {
    if (!window.curProduct || !window.isAdminMode) return;

    var container = document.getElementById('igLinksEditContainer');
    var rows = container.querySelectorAll('.ig-link-row');

    var links = [];
    rows.forEach(r => {
        var text = r.querySelector('.ig-link-text').value.trim();
        var url = r.querySelector('.ig-link-url').value.trim();
        if (url) {
            links.push({ text: text || "Reference Link", url: url });
        }
    });

    var linksStr = JSON.stringify(links);

    var docUrl = "https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/Products/" + window.curProduct.docId + "?updateMask.fieldPaths=igLinks";
    try {
        var res = await window.fetchWithRetry(docUrl, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ fields: { igLinks: { stringValue: linksStr } } })
        }, 1);

        if (!res.ok) throw new Error("Failed to save to Firestore");

        window.curProduct.igLinks = linksStr;

        // Also update allProducts locally
        var pLocal = window.allProducts.find(x => x.id === window.curProduct.id);
        if (pLocal) pLocal.igLinks = linksStr;

        closeModals();
        alert("Reference Links saved successfully!");

    } catch (e) {
        alert("Error saving links: " + e.message);
    }
};

window.promptRenameDesign = async function (docId, pid, oldDesignId, imgUrl) {
    if (!window.isAdminMode) return;
    var p = allProducts.find(x => x.id === pid);
    if (!p) return;

    var newDesignId = prompt("Enter new design number to rename '" + oldDesignId + "' to:", oldDesignId);
    if (!newDesignId || newDesignId.trim() === "" || newDesignId.trim() === oldDesignId) return;
    newDesignId = newDesignId.trim().toUpperCase();

    if (!imgUrl) {
        alert("Error: Could not find image URL to rename.");
        return;
    }

    document.body.insertAdjacentHTML('beforeend', '<div id="renamingLoader" style="position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.8);color:#fff;display:flex;align-items:center;justify-content:center;z-index:9999;font-size:20px;font-weight:bold;">Renaming ' + oldDesignId + ' to ' + newDesignId + '...</div>');

    try {
        var fmtFolders = window.getProductFormatFolders ? window.getProductFormatFolders(p) : null;
        var folders = fmtFolders
            ? [fmtFolders.grid, fmtFolders.zoom].concat(fmtFolders.jpgAll || [], fmtFolders.inputAll || []).filter(Boolean)
            : [];
        if (folders.length === 0) {
            if (p.gridUrl && p.gridUrl.toLowerCase() !== "none") {
                folders.push(p.gridUrl);
                folders.push(p.gridUrl.replace(/\/?Grid\/?/i, "/Jpg/").replace(/^\//, ""));
                folders.push(p.gridUrl.replace(/\/?Grid\/?/i, "/Input/").replace(/^\//, ""));
            }
            if (p.zoomUrl && p.zoomUrl.toLowerCase() !== "none") {
                folders.push(p.zoomUrl);
            }
        }
        folders = [...new Set(folders)];

        var uploadPromises = folders.map(async (folderPath) => {
            var cleanFolder = String(folderPath).trim().replace(/\\/g, '/').split('/').filter(Boolean).map(s => encodeURIComponent(s.trim())).join('%2F');

            // Try .webp first
            var oldFileName = encodeURIComponent(oldDesignId + ".webp");
            var oldFileUrl = "https://firebasestorage.googleapis.com/v0/b/durga-sarees.firebasestorage.app/o/" + cleanFolder + "%2F" + oldFileName + "?alt=media";
            var res = await fetch(oldFileUrl);
            var ext = ".webp";
            var type = "image/webp";

            if (!res.ok) {
                // Try .jpg
                oldFileName = encodeURIComponent(oldDesignId + ".jpg");
                oldFileUrl = "https://firebasestorage.googleapis.com/v0/b/durga-sarees.firebasestorage.app/o/" + cleanFolder + "%2F" + oldFileName + "?alt=media";
                res = await fetch(oldFileUrl);
                ext = ".jpg";
                type = "image/jpeg";
            }

            if (!res.ok) return; // File not found in this folder, skip

            var blob = await res.blob();
            var newFileName = encodeURIComponent(newDesignId + ext);
            var destUploadUrl = "https://firebasestorage.googleapis.com/v0/b/durga-sarees.firebasestorage.app/o?name=" + cleanFolder + "%2F" + newFileName;
            var delUrl = "https://firebasestorage.googleapis.com/v0/b/durga-sarees.firebasestorage.app/o/" + cleanFolder + "%2F" + oldFileName;

            await window.fetchWithRetry(destUploadUrl, {
                method: 'POST',
                headers: { 'Content-Type': type },
                body: blob
            }, 1);

            await window.fetchWithRetry(delUrl, { method: 'DELETE' }, 1).catch(e => console.log("Failed to delete", delUrl));

            // Clean up any accidental .jpg copies made during previous buggy version if this was a .webp
            if (ext === ".webp" && folderPath !== "Uploads/Raw") {
                var accidentalJpg = "https://firebasestorage.googleapis.com/v0/b/durga-sarees.firebasestorage.app/o/" + cleanFolder + "%2F" + encodeURIComponent(newDesignId + ".jpg");
                window.fetchWithRetry(accidentalJpg, { method: 'DELETE' }, 1).catch(() => { });
            }
        });

        await Promise.all(uploadPromises);

        var curStock = p.stock && p.stock[oldDesignId] !== undefined ? p.stock[oldDesignId] : 999;

        var fsUrl = "https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/Products/" + docId + "?updateMask.fieldPaths=stock.%60" + encodeURIComponent(newDesignId) + "%60&updateMask.fieldPaths=stock.%60" + encodeURIComponent(oldDesignId) + "%60&updateMask.fieldPaths=ready&updateMask.fieldPaths=updateTime";

        var oldReadyArr = p.ready ? (typeof window.getProductReadyDesigns === 'function' ? window.getProductReadyDesigns(p.ready) : String(p.ready).split(',').map(s => s.trim()).filter(Boolean)) : [];
        var cleanOldDesignId = String(oldDesignId || '').replace(/\.(webp|jpg|jpeg|png)$/i, '').trim().toLowerCase();
        var cleanNewDesignId = String(newDesignId).replace(/\.(webp|jpg|jpeg|png)$/i, '').trim();
        var nextReadyArr = [];
        var replacedInReady = false;
        oldReadyArr.forEach(function (rd) {
            var isMatch = (window.isSameDesign && window.isSameDesign(rd, cleanOldDesignId)) || rd.replace(/\.(webp|jpg|jpeg|png)$/i, '').toLowerCase() === cleanOldDesignId;
            if (isMatch) {
                if (nextReadyArr.indexOf(cleanNewDesignId) === -1) nextReadyArr.push(cleanNewDesignId);
                replacedInReady = true;
            } else if (nextReadyArr.indexOf(rd) === -1) {
                nextReadyArr.push(rd);
            }
        });
        if (!replacedInReady && oldReadyArr.length > 0 && nextReadyArr.indexOf(cleanNewDesignId) === -1) {
            nextReadyArr.push(cleanNewDesignId);
        }
        p.ready = nextReadyArr.join(',');
        if (Array.isArray(p.storageDesigns)) {
            p.storageDesigns = Array.from(new Set(p.storageDesigns.map(function (sd) {
                return (window.isSameDesign && window.isSameDesign(sd, cleanOldDesignId)) ? cleanNewDesignId : sd;
            })));
        }

        var payloadFields = {
            stock: {
                mapValue: {
                    fields: {
                        [newDesignId]: { integerValue: curStock }
                    }
                }
            },
            ready: { stringValue: p.ready },
            updateTime: { timestampValue: new Date().toISOString() }
        };

        var fsRes = await window.fetchWithRetry(fsUrl, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ fields: payloadFields })
        }, 3);

        if (!fsRes.ok) throw new Error("Failed to update Firestore stock");

        // Update active shopping cart to prevent ghost references
        var oldCartKey = p.id + '_' + oldDesignId;
        if (cart[oldCartKey]) {
            var cartItem = cart[oldCartKey];
            cartItem.design = newDesignId;
            cart[p.id + '_' + newDesignId] = cartItem;
            delete cart[oldCartKey];
            if (typeof window.saveCartToStorage === 'function') window.saveCartToStorage(false);
            else { try { localStorage.setItem("dsCart", JSON.stringify(cart)); } catch (e) { } }
            if (typeof updateCartHeader === 'function') updateCartHeader();
        }

        alert("Successfully renamed design " + oldDesignId + " to " + newDesignId + "!");
        if (typeof applyFilter === 'function') applyFilter();
    } catch (e) {
        alert("Error renaming design: " + e.message);
    } finally {
        var ldr = document.getElementById('renamingLoader');
        if (ldr) ldr.remove();
    }
};

window.promptDeleteDesign = async function (docId, pid, designId) {
    if (!window.isSuperAdmin) return alert("Access Denied: Only Super Admin can delete designs.");
    var p = (window.allProducts || []).find(function (x) { return x.id === pid || x.docId === docId; });
    if (!p) return;
    var msg = "Permanently delete design '" + designId + "' from '" + p.name + "'?";
    msg += "\n\nTip: To keep the photo safe & only mark it out of stock, press Cancel and set Stock = 0 instead.";
    if (!confirm(msg)) return;

    document.body.insertAdjacentHTML('beforeend', '<div id="deletingDesignLoader" style="position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.8);color:#fff;display:flex;align-items:center;justify-content:center;z-index:9999;font-size:18px;font-weight:bold;">Deleting ' + escHtml(designId) + '...</div>');
    try {
        var fmtFolders = window.getProductFormatFolders ? window.getProductFormatFolders(p) : null;
        var folders = fmtFolders
            ? [fmtFolders.grid, fmtFolders.zoom].concat(fmtFolders.jpgAll || [], fmtFolders.inputAll || []).filter(Boolean)
            : [];
        if (folders.length === 0) {
            if (p.gridUrl && p.gridUrl.toLowerCase() !== "none") folders.push(p.gridUrl);
            if (p.zoomUrl && p.zoomUrl.toLowerCase() !== "none") folders.push(p.zoomUrl);
        }
        folders = [...new Set(folders)];

        var exts = ['.webp', '.jpg', '.jpeg', '.png'];
        var token = (typeof window.getCachedAuthToken === 'function') ? await window.getCachedAuthToken(false) : null;
        var delHeaders = token ? { 'Authorization': 'Bearer ' + token } : {};
        var fbBase = "https://firebasestorage.googleapis.com/v0/b/durga-sarees.firebasestorage.app/o/";

        var tasks = [];
        folders.forEach(function (folderPath) {
            var cleanFolder = String(folderPath).trim().replace(/\\/g, '/').split('/').filter(Boolean).map(function (s) { return encodeURIComponent(s.trim()); }).join('%2F');
            exts.forEach(function (ext) {
                var fname = /\.(webp|jpe?g|png)$/i.test(designId) ? designId : (designId + ext);
                var delUrl = fbBase + cleanFolder + "%2F" + encodeURIComponent(fname);
                tasks.push(fetch(delUrl, { method: 'DELETE', headers: delHeaders }).catch(function () { }));
                if (typeof deleteImageFromDB === 'function') tasks.push(deleteImageFromDB(delUrl + "?alt=media").catch(function () { }));
            });
        });
        await Promise.all(tasks);

        var stockDelMasks = ['stock.%60' + encodeURIComponent(designId) + '%60'];
        if (p.stock) {
            if (p.stock[designId] !== undefined) delete p.stock[designId];
            Object.keys(p.stock).forEach(function (sk) {
                if (sk === 'DIRECT' || sk === 'FULLY_PACKED' || /^cover\d*$/i.test(sk)) return;
                if (window.isSameDesign && window.isSameDesign(sk, designId)) {
                    delete p.stock[sk];
                    var m = 'stock.%60' + encodeURIComponent(sk) + '%60';
                    if (stockDelMasks.indexOf(m) === -1) stockDelMasks.push(m);
                }
            });
        }

        var oldDelReadyArr = p.ready ? (typeof window.getProductReadyDesigns === 'function' ? window.getProductReadyDesigns(p.ready) : String(p.ready).split(',').map(function (s) { return s.trim(); }).filter(Boolean)) : [];
        var cleanDelId = String(designId).replace(/\.(webp|jpg|jpeg|png)$/i, '').trim().toLowerCase();
        var nextDelReadyArr = oldDelReadyArr.filter(function (rd) {
            return !((window.isSameDesign && window.isSameDesign(rd, designId)) || rd.replace(/\.(webp|jpg|jpeg|png)$/i, '').toLowerCase() === cleanDelId);
        });
        p.ready = nextDelReadyArr.join(',');
        if (Array.isArray(p.storageDesigns)) {
            p.storageDesigns = p.storageDesigns.filter(function (sd) {
                return !(window.isSameDesign && window.isSameDesign(sd, designId));
            });
        }

        var fsUrl = "https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/Products/" + encodeURIComponent(docId) +
            "?" + stockDelMasks.map(function (m) { return "updateMask.fieldPaths=" + m; }).join('&') +
            "&updateMask.fieldPaths=ready&updateMask.fieldPaths=updateTime";
        var patchFields = { ready: { stringValue: p.ready }, updateTime: { timestampValue: new Date().toISOString() } };
        await window.fetchWithRetry(fsUrl, {
            method: 'PATCH',
            headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { 'Authorization': 'Bearer ' + token } : {}),
            body: JSON.stringify({ fields: patchFields })
        }, 2);

        if (typeof window.clearProductFolderCache === 'function') window.clearProductFolderCache(p.gridUrl);
        try { localStorage.setItem("dsOfflineProducts", JSON.stringify(window.allProducts)); } catch (e) { }
        alert("Deleted design '" + designId + "'.");
        if (typeof openDetail === 'function') openDetail(p.id, true);
        if (typeof applyFilter === 'function') applyFilter();
    } catch (e) {
        alert("Delete failed: " + e.message);
    } finally {
        var ldr = document.getElementById('deletingDesignLoader');
        if (ldr) ldr.remove();
    }
};

window.generateShareMessage = function (prod) {
    if (!prod) return "";
    var link = "https://durga-sarees.web.app/p/" + encodeURIComponent(prod.docId || prod.id);
    var details = [];
    var readyCount = 0;

    // Accurate calculation of in-stock designs (never counting DIRECT, FULLY_PACKED, or Cover twice)
    var isFullyPacked = prod.stock && prod.stock['FULLY_PACKED'] === 1;

    if (!isFullyPacked) {
        // 1. Try actual folder items from dsFolderCache (highest accuracy)
        var folderFiles = null;
        if (prod.gridUrl) {
            var bucket = "durga-sarees.firebasestorage.app";
            var cleanGrid = String(prod.gridUrl).trim().replace(/\\/g, '/').split('/').filter(Boolean).map(s => encodeURIComponent(s.trim())).join('/') + '/';
            var listUrl = "https://firebasestorage.googleapis.com/v0/b/" + bucket + "/o?prefix=" + cleanGrid + "&delimiter=/";
            if (window.dsFolderCache && window.dsFolderCache[listUrl]) {
                folderFiles = window.dsFolderCache[listUrl];
            } else {
                try {
                    var fc = JSON.parse(localStorage.getItem("dsFolderCache") || "{}");
                    if (fc[listUrl]) folderFiles = fc[listUrl];
                } catch (e) { }
            }
        }

        if (folderFiles && folderFiles.length > 0) {
            var imgFiles = folderFiles
                .map(it => it.name ? it.name.substring(it.name.lastIndexOf('/') + 1) : "")
                .filter(f => /\.(webp|jpg|jpeg|png)$/i.test(f));

            var nonCoverFiles = imgFiles.filter(f => !/^(cover|cover1)\./i.test(f));
            var designsToCheck = nonCoverFiles.length > 0 ? nonCoverFiles : imgFiles;
            var uniqueDesigns = Array.from(new Set(designsToCheck.map(f => f.replace(/\.[^/.]+$/, '').toLowerCase())));

            var inStockCount = 0;
            uniqueDesigns.forEach(dName => {
                if (typeof window.isDesignInStock === 'function') {
                    if (window.isDesignInStock(prod, dName)) inStockCount++;
                } else {
                    inStockCount++;
                }
            });
            readyCount = inStockCount;
        }

        // 2. Fallback to DOM swipe-cards if open on current product page
        if (readyCount === 0 && typeof curProduct !== 'undefined' && curProduct && (curProduct.id === prod.id || curProduct.docId === prod.docId)) {
            var deck = document.getElementById('dtDesigns');
            if (deck) {
                var cards = deck.querySelectorAll('.swipe-card');
                if (cards && cards.length > 0) {
                    var nonCoverCards = Array.from(cards).filter(c => {
                        var d = (c.getAttribute('data-design') || '').toLowerCase();
                        return d && d !== 'direct' && !d.startsWith('cover');
                    });
                    readyCount = nonCoverCards.length > 0 ? nonCoverCards.length : cards.length;
                }
            }
        }

        // 3. Fallback to stock map (strictly excluding DIRECT, FULLY_PACKED, Cover)
        if (readyCount === 0 && prod.stock) {
            var specificKeys = Object.keys(prod.stock).filter(k => k !== 'DIRECT' && k !== 'FULLY_PACKED' && !k.toLowerCase().startsWith('cover'));
            if (specificKeys.length > 0) {
                readyCount = specificKeys.filter(k => prod.stock[k] > 0).length;
            } else if (prod.stock['Cover'] > 0 || prod.stock['DIRECT'] > 0) {
                readyCount = 1;
            }
        }

        // 4. Fallback to ready field string
        if (readyCount === 0 && prod.ready) {
            var rArr = String(prod.ready).split(',').map(s => s.trim().replace(/\.[^/.]+$/, '').toLowerCase()).filter(Boolean);
            var filtered = rArr.filter(k => k !== 'direct' && k !== 'fully_packed' && !k.startsWith('cover'));
            readyCount = filtered.length > 0 ? filtered.length : (rArr.length > 0 ? 1 : 0);
        }
    }

    if (readyCount > 0) {
        details.push(`Designs : *${readyCount}*`);
    }

    if (prod.mult) {
        details.push(`Colours : ${prod.mult} Selected Colour Matching`);
        details.push("");
    }

    var fabricJari = [];
    if (prod.fabric && prod.fabric !== "None") fabricJari.push(prod.fabric);
    if (prod.jari && prod.jari !== "None") fabricJari.push(prod.jari);
    if (fabricJari.length > 0) {
        details.push(`Fabric : ${fabricJari.join(' & ')}`);
        details.push("");
    }

    if (prod.work && prod.work !== "None") {
        details.push(`Work : ${prod.work}`);
        details.push("");
    }

    if (prod.border && prod.border !== "None") {
        details.push(`Border : ${prod.border}`);
        details.push("");
    }

    if (prod.blouse && prod.blouse !== "None") {
        details.push(`Blouse : ${prod.blouse}`);
        details.push("");
    }

    if (prod.pallu && prod.pallu !== "None") {
        details.push(`Pallu : ${prod.pallu}`);
        details.push("");
    }

    if (prod.cut && prod.cut !== "None") {
        details.push(`Cut : ${prod.cut}`);
        details.push("");
    }

    details.push(`Check Live Designs & Stock here`);
    details.push(link);
    details.push("");

    var isCrmUser = Boolean(window.hasCRMAccess && window.hasCRMAccess());
    var currentTier = window.activePricingTier || 'retail';
    if (!isCrmUser) {
        var myCd = {};
        try { myCd = JSON.parse(localStorage.getItem('dsCustomerDetails') || '{}'); } catch (e) { }
        var isApp = Boolean(myCd.isApproved === true || myCd.approvalStatus === 'approved');
        var rawTier = myCd.pricingTier || (isApp ? 'b2b' : 'retail');
        var assignedTier = (rawTier === 'super_b2b' || rawTier === 'b2b') ? rawTier : 'retail';
        var custMode = localStorage.getItem('ds_customer_price_mode') || 'wholesale';
        currentTier = (custMode === 'retail') ? 'retail' : assignedTier;
    }
    var isB2bOrSuper = (currentTier === 'b2b' || currentTier === 'super_b2b');
    var effPrice = window.getProductEffectivePrice ? (isCrmUser ? window.getProductEffectivePrice(prod, currentTier) : window.getProductEffectivePrice(prod)) : prod.price;
    var priceLabel = isB2bOrSuper ? 'Rate' : 'Price';

    details.push(priceLabel);
    var pricePacking = [];
    if (effPrice) pricePacking.push(`${effPrice}/-`);
    if (prod.packing && prod.packing !== "None") pricePacking.push(prod.packing);
    if (pricePacking.length > 0) details.push(`*${pricePacking.join(' ')}*`);

    details.push("");
    details.push("_Limited Stock_");
    details.push("");
    details.push("Warm regards,");
    details.push("*Durga Sarees, Surat*");

    return `*${prod.name}*\n\n` + details.join("\n");
};

window.shareWhatsAppLink = async function () {
    if (typeof closeModals === 'function') closeModals();

    var textMsg = "";
    var targetProd = (typeof curProduct !== 'undefined' && curProduct) ? curProduct : null;

    if (!targetProd) {
        // Main page share link: Share active favorite list via single short link, or store catalog
        var favProducts = (typeof window.getFavListProducts === 'function') ? window.getFavListProducts() : ((typeof allProducts !== 'undefined' && Array.isArray(allProducts) && typeof favorites !== 'undefined') ? allProducts.filter(p => favorites[p.id] || (p.docId && favorites[p.docId])) : []);
        if (favProducts.length > 0) {
            var activeListTitle = (typeof window.getActiveFavListName === 'function') ? window.getActiveFavListName() : 'Favorite Catalog';
            var listLink = (typeof window.buildSharedFavListLink === 'function') ? await window.buildSharedFavListLink(favProducts, activeListTitle) : 'https://durga-sarees.web.app';
            var lines = ["*Durga Sarees, Surat - " + activeListTitle + "*", ""];
            lines.push("View " + favProducts.length + " selected saree catalogs in one link:");
            lines.push(listLink);
            lines.push("");
            lines.push("🌐 Website: https://www.durgasarees.com");
            lines.push("");
            lines.push("Warm regards,");
            lines.push("*Durga Sarees, Surat*");
            textMsg = lines.join("\n");
            targetProd = favProducts[0];
        } else {
            textMsg = "*Durga Sarees, Surat*\nWholesale Exclusive Saree Collection\n\nBrowse our live catalog & ready designs:\nhttps://durga-sarees.web.app\n\n🌐 Website: https://www.durgasarees.com\n\nWarm regards,\n*Durga Sarees, Surat*";
        }
    } else {
        textMsg = (typeof window.generateShareMessage === 'function') ? window.generateShareMessage(targetProd) : ("*Durga Sarees, Surat*\n" + targetProd.name);
    }

    var isNative = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
    var sharePlugin = isNative ? (window.CapacitorShare || (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Share)) : null;
    var fsPlugin = isNative ? (window.CapacitorFilesystem || (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Filesystem)) : null;

    if (sharePlugin) {
        var writeRes = null;

        if (targetProd && fsPlugin) {
            document.body.insertAdjacentHTML('beforeend', '<div id="shareLoader" style="position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.8);color:#fff;display:flex;align-items:center;justify-content:center;z-index:9999;font-size:20px;font-weight:bold;">Preparing Image...</div>');
            window.isSharing = true;

            try {
                var coverSrc = "";
                if (typeof window.resolveCorrectUrl === 'function') {
                    var viewedFile = (typeof window.getMainPageViewedFile === 'function') ? window.getMainPageViewedFile(targetProd) : null;
                    if (!viewedFile && typeof window.pickMainProductDesignFile === 'function') viewedFile = window.pickMainProductDesignFile(targetProd);
                    var readyDesigns = (targetProd.ready) ? String(targetProd.ready).split(',').map(d => d.trim()).filter(d => d && (!targetProd.stock || targetProd.stock[d] !== 0)) : [];
                    var targetDesignId = viewedFile || (readyDesigns.length > 0 ? readyDesigns[0] : '01');

                    coverSrc = await window.resolveCorrectUrl(targetProd, targetDesignId);
                }

                var base64data = "";
                if (coverSrc && coverSrc.startsWith("data:")) {
                    base64data = coverSrc;
                } else if (coverSrc && typeof window.getBase64FromCache === 'function') {
                    base64data = await window.getBase64FromCache(coverSrc, true);
                }

                if (base64data) {
                    var pureBase64 = base64data.includes(',') ? base64data.split(',')[1] : base64data;
                    var pathName = "share_" + Date.now() + ".jpg";
                    writeRes = await fsPlugin.writeFile({
                        path: pathName,
                        data: pureBase64,
                        directory: 'CACHE'
                    });
                }
            } catch (imgErr) {
                console.warn("Cover image attachment failed, sharing text only:", imgErr);
            } finally {
                window.isSharing = false;
                var ldr = document.getElementById('shareLoader');
                if (ldr) ldr.remove();
            }
        }

        try {
            var shareOpts = {
                title: targetProd ? targetProd.name : "Durga Sarees",
                text: textMsg
            };
            if (writeRes && writeRes.uri) {
                shareOpts.files = [writeRes.uri];
            }
            await sharePlugin.share(shareOpts);
            return;
        } catch (shareErr) {
            if (shareErr && shareErr.message && shareErr.message.toLowerCase().includes("cancel")) {
                return;
            }
            console.warn("Native share failed, falling back to direct WhatsApp link:", shareErr);
        }
    }

    // Web Fallback: Try navigator.share if available
    if (typeof navigator !== 'undefined' && navigator.share) {
        try {
            await navigator.share({
                title: targetProd ? targetProd.name : "Durga Sarees",
                text: textMsg
            });
            return;
        } catch (e) {
            if (e && (e.name === 'AbortError' || (e.message && e.message.toLowerCase().includes('cancel')))) return;
        }
    }

    // Ultimate Fallback: Open WhatsApp link directly
    window.open("https://wa.me/?text=" + encodeURIComponent(textMsg), '_blank');
};
