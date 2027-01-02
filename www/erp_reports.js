// ==========================================
// 👥 ADMIN CUSTOMER DIRECTORY & ERP REPORTS CONTROLLER (ADMIN ONLY)
// ==========================================
window._currentCustDirFilter = 'all';
window._compiledCustomersList = [];
window._accountingReportsCache = null;
window._currentReportingCustomer = null;
window._activeCustomerReportTab = 'ledger';

function escHtml(str) {
    if (str == null) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

// 1. Unified ERP & CRM Workspace Controller (Reports, Directory & CRM Hub — Single Modal)
window._wsActiveMode = 'erp';
window._wsReturnMode = null;

window._getSelectedMainMenuParty = function () {
    if (window._currentReportingCustomer && window._currentReportingCustomer.c && window._currentReportingCustomer.c !== 'ALL') {
        return { code: window._currentReportingCustomer.c, cust: window._currentReportingCustomer, sisters: window._currentReportingSisterAccounts || null };
    }
    var candidates = [];
    if (window.activeOrderOnBehalf) candidates.push(window.activeOrderOnBehalf);
    try { var ob = JSON.parse(localStorage.getItem('ds_active_on_behalf') || 'null'); if (ob) candidates.push(ob); } catch (e) { }
    try {
        var cd = JSON.parse(localStorage.getItem('dsCustomerDetails') || 'null');
        if (cd && (cd.onBehalf || cd.firm) && !(window.hasCRMAccess && window.hasCRMAccess() && !cd.onBehalf && cd.isAdmin)) {
            candidates.push(cd);
        }
    } catch (e) { }
    for (var i = 0; i < candidates.length; i++) {
        var p = candidates[i];
        var pc = p && String(p.firm || p.code || p.c || p.name || '').trim();
        if (pc && pc.toUpperCase() !== 'ALL' && pc.toUpperCase() !== 'GUEST') {
            return { code: pc, cust: null, sisters: window._currentActivePartySisterAccounts || null };
        }
    }
    var fEl = document.getElementById('cdFirm');
    var nEl = document.getElementById('cdName');
    var domCode = (fEl && fEl.value && fEl.value.trim()) || (nEl && nEl.value && nEl.value.trim()) || '';
    if (domCode && domCode.toUpperCase() !== 'ALL' && domCode.toUpperCase() !== 'GUEST') {
        return { code: domCode, cust: null, sisters: window._currentActivePartySisterAccounts || null };
    }
    return null;
};

window._MJ_ALL_TABS = ['m_pend', 'm_rec', 'j_full', 'j_pend', 'g_pur', 'f_pur'];
window.isSupplierModuleTab = function (tab) {
    return window._MJ_ALL_TABS.indexOf(tab) !== -1;
};

window.handleMergedWaPdfAction = function () {
    var tab = window._activeCustomerReportTab || 'sales';
    var isMillTab = window.isSupplierModuleTab(tab);
    var cust = window._currentReportingCustomer;
    var pCode = (cust && cust.c && cust.c !== 'ALL') ? cust.c : '';
    if (!isMillTab && pCode && typeof window.openWaSendPdfsForParty === 'function') {
        var preSel = (tab === 'outstanding' ? 'os' : (tab === 'ledger' ? 'ledger' : (tab === 'sales' ? 'sales' : 'os')));
        window.openWaSendPdfsForParty(pCode, preSel);
        return;
    }
    if (typeof window.shareReportPDF === 'function') {
        window.shareReportPDF();
    }
};

window.switchWorkspaceMode = function (mode, preserveReturn) {
    var rawMode = mode || 'erp';
    var isLookup = (rawMode === 'lookup');
    var isExplicitDir = (rawMode === 'erp_list' || isLookup || rawMode === 'mill');
    if (rawMode === 'mill') {
        rawMode = 'erp';
        window._currentCustDirFilter = 'mill_jw';
    }
    if (isLookup || rawMode === 'erp_list') rawMode = 'erp';
    if (window._currentReportingCustomer && window._currentReportingCustomer.c === 'ALL') {
        window._currentReportingCustomer = null;
    }
    var normMode = (rawMode === 'reports' || rawMode === 'erp' || rawMode === 'crm') ? rawMode : 'erp';
    var isCrmStaff = Boolean(window.hasCRMAccess && window.hasCRMAccess());
    var isNativeCap = Boolean(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
    if (!isCrmStaff) {
        normMode = 'reports';
    } else {
        var hasRealParty = Boolean(window._currentReportingCustomer && window._currentReportingCustomer.c && window._currentReportingCustomer.c !== 'ALL');
        if (normMode === 'erp' && !isExplicitDir && preserveReturn !== true) {
            if (hasRealParty) {
                normMode = 'reports';
            } else {
                var mainSel = window._getSelectedMainMenuParty();
                if (mainSel && mainSel.code && typeof window.openCustomerReportsModal === 'function') {
                    window.openCustomerReportsModal(mainSel.code, false, mainSel.sisters || null, window._activeCustomerReportTab || 'sales');
                    return;
                }
            }
        } else if (normMode === 'reports' && !hasRealParty) {
            normMode = 'erp';
        }
    }
    if (preserveReturn !== true) {
        window._wsReturnMode = null;
    }
    window._wsActiveMode = normMode;
    if (normMode === 'erp' || normMode === 'crm') {
        window._activeCustomerHubSection = normMode;
    }

    var tabBar = document.getElementById('workspaceModeTabBar');
    if (tabBar) tabBar.style.display = isCrmStaff ? 'flex' : 'none';
    var quickWorkBtn = document.getElementById('btnWsQuickNewWork');
    if (quickWorkBtn) quickWorkBtn.style.display = isCrmStaff ? 'inline-flex' : 'none';
    var showNativeDirBtns = Boolean(isCrmStaff && isNativeCap && normMode !== 'reports');
    var syncPhoneBtn = document.getElementById('btnSyncPhoneContacts');
    if (syncPhoneBtn) syncPhoneBtn.style.display = showNativeDirBtns ? 'inline-flex' : 'none';
    var wsSyncBtn = document.getElementById('btnWsSyncData');
    if (wsSyncBtn) wsSyncBtn.style.display = isCrmStaff ? 'inline-flex' : 'none';
    var topRepActs = document.getElementById('wsTopReportActions');
    if (topRepActs) topRepActs.style.display = (normMode === 'reports') ? 'inline-flex' : 'none';
    var topCrmActs = document.getElementById('wsTopCrmActions');
    if (topCrmActs) topCrmActs.style.display = (isCrmStaff && normMode === 'crm') ? 'inline-flex' : 'none';
    var topScoreBtn = document.getElementById('wsCrmTop_scorecard');
    if (topScoreBtn) topScoreBtn.style.display = window.isSuperAdmin ? 'inline-block' : 'none';
    var pcAlertTopBtn = document.getElementById('btnWsPcAlerts');
    if (pcAlertTopBtn) {
        var showPcAlertAsk = Boolean(isCrmStaff && !isNativeCap && typeof Notification !== 'undefined' && Notification.permission === 'default');
        pcAlertTopBtn.style.display = showPcAlertAsk ? 'inline-flex' : 'none';
    }
    var popupBtn = document.getElementById('btnToggleCallPopup');
    if (popupBtn) {
        if (!isCrmStaff || !isNativeCap || normMode === 'reports') {
            popupBtn.style.display = 'none';
        } else if (typeof window.updateCallPopupToggleUI === 'function') {
            window.updateCallPopupToggleUI(true);
        }
    }

    var erpTabBtn = document.getElementById('wsTabBtn_erp');
    var crmTabBtn = document.getElementById('wsTabBtn_crm');
    var erpTabActive = (normMode === 'erp' || normMode === 'reports');
    if (erpTabBtn) {
        erpTabBtn.style.color = erpTabActive ? 'var(--myntra-pink)' : '#64748b';
        erpTabBtn.style.borderBottom = erpTabActive ? '2px solid var(--myntra-pink)' : '2px solid transparent';
        erpTabBtn.style.background = erpTabActive ? '#fdf2f8' : 'none';
        erpTabBtn.style.fontWeight = erpTabActive ? 'bold' : '600';
    }
    if (crmTabBtn) {
        var crmActive = (normMode === 'crm');
        crmTabBtn.style.color = crmActive ? 'var(--myntra-pink)' : '#64748b';
        crmTabBtn.style.borderBottom = crmActive ? '2px solid var(--myntra-pink)' : '2px solid transparent';
        crmTabBtn.style.background = crmActive ? '#fdf2f8' : 'none';
        crmTabBtn.style.fontWeight = crmActive ? 'bold' : '600';
    }

    ['reports', 'erp', 'crm'].forEach(function (m) {
        var sec = document.getElementById('workspaceSection_' + m);
        if (sec) sec.style.display = (m === normMode) ? 'flex' : 'none';
    });

    if (normMode === 'erp') {
        if (!window._mjData && typeof window.loadMillJobWorkData === 'function') {
            window.loadMillJobWorkData(false, true).then(function () {
                if (window._wsActiveMode === 'erp' && typeof window.renderCustomerDirectoryUI === 'function') {
                    window.renderCustomerDirectoryUI();
                }
            }).catch(function () { });
        }
        if (window._compiledCustomersList && window._compiledCustomersList.length > 0) {
            window.renderCustomerDirectoryUI();
        } else {
            window.loadAccountingDirectoryData(false);
        }
        if (isLookup) {
            setTimeout(function () {
                var inp = document.getElementById('custHubPhoneLookupInput');
                if (inp) inp.focus();
            }, 60);
        }
    } else if (normMode === 'crm') {
        if ((!window._compiledCustomersList || !window._compiledCustomersList.length) && typeof window.loadAccountingDirectoryData === 'function') {
            window.loadAccountingDirectoryData(false).catch(function () { });
        }
        if (typeof window.switchCRMHubTab === 'function') {
            window.switchCRMHubTab(window._activeCRMHubTab || 'followups');
        }
    } else if (normMode === 'reports' && preserveReturn !== true) {
        if (typeof window.renderCustomerReportActiveTab === 'function' && !window.isSupplierModuleTab(window._activeCustomerReportTab)) {
            if (document.getElementById('custReportContentArea') && !document.getElementById('custReportContentArea').innerHTML.trim()) {
                window.renderCustomerReportActiveTab(false);
            }
        }
    }
};

window.openHeaderQuickWork = async function () {
    if (!window.hasCRMAccess || !window.hasCRMAccess()) return;
    if (typeof window.openAssignWorkModal !== 'function' && typeof window.loadTeamModulesIfAuthorized === 'function') {
        await window.loadTeamModulesIfAuthorized().catch(function () { return false; });
    }
    if (typeof window.openAssignWorkModal !== 'function') {
        alert('Work assignment module is still loading. Please try again.');
        return;
    }
    var cust = window._currentReportingCustomer;
    var isReportsOpen = Boolean(window._wsActiveMode === 'reports');
    if (isReportsOpen && window._custRepActiveWorkCtx && (window._custRepActiveWorkCtx.partyCode || window._custRepActiveWorkCtx.partyName)) {
        window.openAssignWorkModal(window._custRepActiveWorkCtx);
        return;
    }
    if (isReportsOpen && cust && cust.c && cust.c !== 'ALL') {
        var phs = Array.isArray(cust.cleanPhones) && cust.cleanPhones.length ? cust.cleanPhones : (Array.isArray(cust.phones) ? cust.phones : (cust.p ? [cust.p] : []));
        var grp = cust._isSupplier ? (cust.grp || 'SUPPLIER') : (cust.role === 'agent' ? 'AGENT' : 'CUSTOMER');
        window.openAssignWorkModal({
            refType: window._activeCustomerReportTab || 'report',
            refId: 'PARTY',
            partyCode: cust.c || cust.n || '',
            partyName: cust.n || cust.c || '',
            partyPhone: phs[0] || cust.p || '',
            partyPhones: phs,
            station: cust.ct || cust.station || '',
            agent: cust.ag || cust.agent || '',
            partyGroup: grp
        });
        return;
    }
    window.openAssignWorkModal({});
};

window.openCustomerWorkspaceModal = async function (mode, preserveReturn) {
    var hasTeam = Boolean(window.hasCRMAccess && window.hasCRMAccess());
    if (!hasTeam) {
        var myCdWs = {};
        try { myCdWs = JSON.parse(localStorage.getItem('dsCustomerDetails') || '{}'); } catch (e) { }
        var isApprovedCust = Boolean((myCdWs.isApproved === true || myCdWs.approvalStatus === 'approved') && (myCdWs.linkedAccount || (Array.isArray(myCdWs.matchedAccounts) && myCdWs.matchedAccounts.length > 0)));
        if (!isApprovedCust || (mode && mode !== 'reports')) return;
    } else if (!window._teamModulesLoaded && typeof window.loadTeamModulesIfAuthorized === 'function') {
        await window.loadTeamModulesIfAuthorized().catch(function () { return false; });
    }
    var modal = document.getElementById('customerWorkspaceModal') || document.getElementById('customerDirectoryModal');
    var waInbox = document.getElementById('whatsappInboxModal');
    var isWsOpen = Boolean(modal && modal.style.display === 'flex');
    var isWaOpen = Boolean(waInbox && waInbox.style.display === 'flex');
    if (!isWsOpen && !isWaOpen && typeof closeModals === 'function') {
        closeModals(true);
    }
    if (modal) {
        if (isWaOpen) modal.style.zIndex = '10000';
        modal.style.display = 'flex';
        if (!isWsOpen && typeof window.updateAndroidBackState === 'function') {
            window.updateAndroidBackState();
        }
    }
    if (window.hasCRMAccess && window.hasCRMAccess()) {
        if (typeof window.expandCustHubHeader === 'function') window.expandCustHubHeader();
        if (typeof window.updateCustomerHubSyncBadge === 'function') window.updateCustomerHubSyncBadge();
        if (typeof window.updateCallPopupToggleUI === 'function') window.updateCallPopupToggleUI();
        if (typeof window.checkSuperAdminContactsStartup === 'function') window.checkSuperAdminContactsStartup(true);
        if (typeof window.loadMillJobWorkData === 'function' && (!window._mjData || !Array.isArray(window._mjData.suppliers))) {
            window.loadMillJobWorkData(false).catch(function () { });
        }
    }
    window.switchWorkspaceMode(mode || 'erp', preserveReturn);
};

window.closeCustomerWorkspaceModal = function () {
    window._wsReturnMode = null;
    ['customerWorkspaceModal', 'customerDirectoryModal', 'customerDetailReportsModal'].forEach(function (mid) {
        var el = document.getElementById(mid);
        if (el) el.style.display = 'none';
    });
    var acctWrapper = document.getElementById('custRepAccountSelectWrapper');
    if (acctWrapper) acctWrapper.style.display = 'none';
    var acctSelect = document.getElementById('custRepAccountSelect');
    if (acctSelect) {
        acctSelect.innerHTML = '';
        acctSelect.value = '';
    }
    window._currentReportingSisterAccounts = null;
    if (typeof window.updateAndroidBackState === 'function') {
        window.updateAndroidBackState();
    }
    if (window.hasCRMAccess && !window.hasCRMAccess() && typeof window.updateLivePresence === 'function') {
        window.updateLivePresence(null, true, 'Browsing Catalog');
    }
};

window.switchCustomerHubSection = function (section) {
    window.switchWorkspaceMode(section || 'erp');
};

window.openUnifiedCustomerHub = async function (section) {
    if (!window.hasCRMAccess()) {
        alert("🔒 Access Denied: Customer Hub is restricted to Staff or Administrators.");
        return;
    }
    if (!window._teamModulesLoaded && typeof window.loadTeamModulesIfAuthorized === 'function') {
        await window.loadTeamModulesIfAuthorized().catch(function () { return false; });
    }
    if (typeof window.checkErpSyncFreshness === 'function') {
        window.checkErpSyncFreshness(false).catch(function () { });
    }
    if (!section || section === 'erp') {
        var mainSel = (typeof window._getSelectedMainMenuParty === 'function') ? window._getSelectedMainMenuParty() : null;
        if (mainSel && mainSel.code && typeof window.openCustomerReportsModal === 'function') {
            window.openCustomerReportsModal(mainSel.code, false, mainSel.sisters || null, window._activeCustomerReportTab || 'sales');
            return;
        }
    }
    var targetMode = (section === 'erp_list') ? 'erp_list' : (section || 'erp');
    window.openCustomerWorkspaceModal(targetMode);
};

window.openCustomerDirectoryModal = function () {
    window.openUnifiedCustomerHub('erp');
};

// 2. Load Customers Master List from Cloud Firestore (Zero monolithic JSON load)
window.parseFirestoreCustomerDoc = function (d) {
    if (!d || !d.fields) return null;
    var f = d.fields;
    var aRole = (f.role && f.role.stringValue) ? f.role.stringValue : 'customer';
    var isAgent = aRole === 'agent' || (f.atype && f.atype.stringValue === '12');
    var rawList = [];
    if (f.cleanPhones && f.cleanPhones.arrayValue && Array.isArray(f.cleanPhones.arrayValue.values)) {
        f.cleanPhones.arrayValue.values.forEach(function (v) { if (v && v.stringValue) rawList.push(v.stringValue); });
    }
    if (f.phones && f.phones.arrayValue && Array.isArray(f.phones.arrayValue.values)) {
        f.phones.arrayValue.values.forEach(function (v) { if (v && v.stringValue) rawList.push(v.stringValue); });
    }
    if (f.phone && f.phone.stringValue) {
        rawList.push(f.phone.stringValue);
    }
    var dedupeMap = new Set();
    var clean10List = [];
    rawList.forEach(function (p) {
        var p10 = String(p || '').replace(/\D/g, '').slice(-10);
        if (p10.length === 10 && !dedupeMap.has(p10)) {
            dedupeMap.add(p10);
            clean10List.push(p10);
        }
    });
    var primaryP = clean10List[0] || (f.phone ? f.phone.stringValue : '');
    return {
        c: decodeURIComponent(f.code ? f.code.stringValue : (d.name ? d.name.split('/').pop() : '')),
        n: f.name ? f.name.stringValue : '',
        p: primaryP,
        cleanPhones: clean10List,
        phones: clean10List,
        ct: f.station ? f.station.stringValue : '',
        st: f.state ? f.state.stringValue : '',
        a: f.address ? f.address.stringValue : '',
        g: f.gst ? f.gst.stringValue : '',
        ag: f.agent ? f.agent.stringValue : '',
        tr: f.transport ? f.transport.stringValue : '',
        b: f.netBalance ? parseInt(f.netBalance.integerValue || f.netBalance.doubleValue || 0) : 0,
        d: f.drCr ? f.drCr.stringValue : 'Dr',
        totDr: f.totalDebit ? parseInt(f.totalDebit.integerValue || f.totalDebit.doubleValue || 0) : 0,
        pb: f.outstandingCount ? parseInt(f.outstandingCount.integerValue || 0) : 0,
        sbills: f.salesBillsCount ? parseInt(f.salesBillsCount.integerValue || 0) : 0,
        ho: (f.outstandingCount && parseInt(f.outstandingCount.integerValue || 0) > 0),
        hs: (f.salesBillsCount && parseInt(f.salesBillsCount.integerValue || 0) > 0),
        role: aRole,
        isAgent: isAgent
    };
};

window.sanitizeDocId = function (str) {
    if (!str) return 'UNKNOWN';
    return String(str).trim().toUpperCase()
        .replace(/\//g, '__SLASH__')
        .replace(/\.+$/g, match => '__DOT'.repeat(match.length))
        .replace(/^\.+/g, match => '__DOT'.repeat(match.length))
        .replace(/\./g, '_DOT_')
        .replace(/\s{2,}/g, match => '__SP'.repeat(match.length))
        .replace(/\s/g, '_');
};

window.parseFirestoreReportDoc = function (d) {
    if (!d || !d.fields) return { finishSales: [], outstanding: [], ledger: [], salesItems: [], transport: [], bills: {} };

    function unpackValue(v) {
        if (!v) return null;
        if (v.stringValue !== undefined) return v.stringValue;
        if (v.integerValue !== undefined) return parseInt(v.integerValue);
        if (v.doubleValue !== undefined) return v.doubleValue;
        if (v.booleanValue !== undefined) return v.booleanValue;
        if (v.arrayValue !== undefined) return (v.arrayValue.values || []).map(unpackValue);
        if (v.mapValue !== undefined) {
            if (v.mapValue.fields && v.mapValue.fields._a !== undefined) {
                return unpackValue(v.mapValue.fields._a);
            }
            var obj = {};
            var fields = v.mapValue.fields || {};
            for (var k in fields) obj[k] = unpackValue(fields[k]);
            return obj;
        }
        return null;
    }

    return {
        code: d.fields.code ? d.fields.code.stringValue : '',
        finishSales: unpackValue(d.fields.finishSales) || [],
        outstanding: unpackValue(d.fields.outstanding) || [],
        ledger: unpackValue(d.fields.ledger) || [],
        salesItems: unpackValue(d.fields.salesItems) || [],
        transport: unpackValue(d.fields.transport) || [],
        bills: unpackValue(d.fields.bills) || {}
    };
};

window.formatErpSyncTime = function (isoStr) {
    if (!isoStr) return '--';
    try {
        var d = new Date(isoStr);
        if (isNaN(d.getTime())) return isoStr;
        return d.toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' }) + ', ' +
            d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
    } catch (e) {
        return isoStr;
    }
};

window.updateCustomerHubSyncBadge = async function () {
    var txtEl = document.getElementById('custDirLastSyncText');
    var rawSync = (window._accountingMetaDashboard && (window._accountingMetaDashboard.lastCheckedAt || window._accountingMetaDashboard.lastSyncedAt)) || window._accountingLastCheckedAt || window._accountingLastSyncedAt;
    if (rawSync) {
        var disp = window.formatErpSyncTime(rawSync);
        if (txtEl) txtEl.innerText = disp;
    }
    try {
        var meta = await window.loadAccountingDashboardMeta();
        if (meta && (meta.lastCheckedAt || meta.lastSyncedAt)) {
            if (meta.lastSyncedAt) window._accountingLastSyncedAt = meta.lastSyncedAt;
            if (meta.lastCheckedAt) window._accountingLastCheckedAt = meta.lastCheckedAt;
            var disp = window.formatErpSyncTime(meta.lastCheckedAt || meta.lastSyncedAt);
            if (txtEl) txtEl.innerText = disp;
        }
    } catch (e) { }
};

window.loadAccountingDashboardMeta = async function (forceRefresh = false) {
    if (!window.hasCRMAccess || !window.hasCRMAccess()) return null;
    if (!forceRefresh && window._accountingMetaDashboard) return window._accountingMetaDashboard;
    try {
        var token = await getCachedAuthToken();
        if (!token) return window._accountingMetaDashboard || null;
        var headers = { 'Authorization': 'Bearer ' + token };
        var url = "https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/AccountingMeta/dashboard";
        var res = await (window.fetchWithRetry ? window.fetchWithRetry(url, { headers: headers, cache: 'no-store' }, 1) : fetch(url, { headers: headers, cache: 'no-store' }));
        if (res && res.ok) {
            var doc = await res.json();
            var d = {};
            if (doc.fields) {
                if (doc.fields.totalCustomers) d.totalCustomers = parseInt(doc.fields.totalCustomers.integerValue || 0);
                if (doc.fields.totalAgents) d.totalAgents = parseInt(doc.fields.totalAgents.integerValue || 0);
                if (doc.fields.lastSyncedAt) d.lastSyncedAt = doc.fields.lastSyncedAt.stringValue;
                if (doc.fields.lastCheckedAt) d.lastCheckedAt = doc.fields.lastCheckedAt.stringValue;
                if (doc.fields.custMasterHash) d.custMasterHash = doc.fields.custMasterHash.stringValue;
                if (doc.fields.dirChunkCount) d.dirChunkCount = parseInt(doc.fields.dirChunkCount.integerValue || 0);
                if (doc.fields.states && doc.fields.states.arrayValue && doc.fields.states.arrayValue.values) {
                    d.states = doc.fields.states.arrayValue.values.map(v => v.stringValue).filter(Boolean);
                }
                if (doc.fields.agents && doc.fields.agents.arrayValue && doc.fields.agents.arrayValue.values) {
                    d.agents = doc.fields.agents.arrayValue.values.map(v => v.stringValue).filter(Boolean);
                }
            }
            window._accountingMetaDashboard = d;
            if (d.lastSyncedAt) window._accountingLastSyncedAt = d.lastSyncedAt;
            if (d.lastCheckedAt) window._accountingLastCheckedAt = d.lastCheckedAt;
            var badgeRaw = d.lastCheckedAt || d.lastSyncedAt;
            if (badgeRaw) {
                var txtEl = document.getElementById('custDirLastSyncText');
                var disp = window.formatErpSyncTime(badgeRaw);
                if (txtEl) txtEl.innerText = disp;
            }
            return d;
        }
    } catch (e) {
        console.warn("Could not load AccountingMeta/dashboard:", e);
    }
    return null;
};

window.invalidateStaleErpReportCaches = function (newSyncedAt) {
    window._accountingReportsCache = {};
    window._selfAccountingCustomersCache = {};
    window._mjData = null;
    try {
        var rmKeys = [];
        for (var i = 0; i < localStorage.length; i++) {
            var k = localStorage.key(i);
            if (k && k.indexOf('ds_rep_cache_') === 0) rmKeys.push(k);
        }
        rmKeys.forEach(function (k) { try { localStorage.removeItem(k); } catch (e) { } });
        if (newSyncedAt) localStorage.setItem('ds_erp_known_sync_at', newSyncedAt);
    } catch (e) { }
};

window.checkErpSyncFreshness = async function (forceCheck) {
    if (!window.hasCRMAccess || !window.hasCRMAccess()) return null;
    var nowMs = Date.now();
    if (!forceCheck && window._erpFreshCheckPromise) return window._erpFreshCheckPromise;
    if (!forceCheck && window._lastErpFreshCheckMs && (nowMs - window._lastErpFreshCheckMs) < 20000) {
        return window._accountingMetaDashboard || null;
    }
    window._lastErpFreshCheckMs = nowMs;
    window._erpFreshCheckPromise = (async function () {
        try {
            var meta = await window.loadAccountingDashboardMeta(true);
            if (!meta || !meta.lastSyncedAt) return meta;
            var known = '';
            try { known = localStorage.getItem('ds_erp_known_sync_at') || ''; } catch (e) { }
            var loadedAt = window._dirLoadedSyncedAt || known || '';
            if (forceCheck || (loadedAt && meta.lastSyncedAt !== loadedAt)) {
                window.invalidateStaleErpReportCaches(meta.lastSyncedAt);
                await window.loadAccountingDirectoryData(true);
                if (typeof window.loadMillJobWorkData === 'function') {
                    window.loadMillJobWorkData(true, true).catch(function () { });
                }
                var repModal = document.getElementById('customerWorkspaceModal') || document.getElementById('customerDetailReportsModal');
                var isWsRep = Boolean(repModal && repModal.style.display === 'flex' && (repModal.id !== 'customerWorkspaceModal' || window._wsActiveMode === 'reports'));
                if (isWsRep && typeof window.renderCustomerReportActiveTab === 'function') {
                    if (window.isSupplierModuleTab(window._activeCustomerReportTab) && typeof window.renderMillJobWorkShell === 'function') {
                        window.loadMillJobWorkData(true).then(function () { window.renderMillJobWorkShell(); }).catch(function () { });
                    } else {
                        window.renderCustomerReportActiveTab(true);
                    }
                }
            } else if (!known) {
                try { localStorage.setItem('ds_erp_known_sync_at', meta.lastSyncedAt); } catch (e) { }
            }
            return meta;
        } catch (e) {
            return null;
        } finally {
            window._erpFreshCheckPromise = null;
        }
    })();
    return window._erpFreshCheckPromise;
};

window.loadAccountingDirectoryData = async function (forceRefresh = false) {
    if (!Boolean(window.isSuperAdmin || window.isAdminMode || (window.hasCRMAccess && window.hasCRMAccess()))) return;

    var container = document.getElementById('customerListContainer');
    var syncIcon = document.getElementById('custSyncIcon');
    if (syncIcon) syncIcon.classList.add('fa-spin');

    // Helper to check AccountingMeta/dashboard in background and auto-refresh directory + reports + Mill/JW when NAS sync updates
    function scheduleDirMetaBgCheck(cachedHash, cachedSyncedAt) {
        var nowBg = Date.now();
        if (window._dirBgMetaCheckPromise || (window._lastDirMetaBgCheckMs && (nowBg - window._lastDirMetaBgCheckMs) < 15000)) return;
        window._lastDirMetaBgCheckMs = nowBg;
        window._dirBgMetaCheckPromise = (async function () {
            try {
                var meta = await window.loadAccountingDashboardMeta(true);
                if (meta && (meta.lastCheckedAt || meta.lastSyncedAt)) {
                    if (meta.lastSyncedAt) window._accountingLastSyncedAt = meta.lastSyncedAt;
                    if (meta.lastCheckedAt) window._accountingLastCheckedAt = meta.lastCheckedAt;
                    if (typeof window.updateCustomerHubSyncBadge === 'function') window.updateCustomerHubSyncBadge();
                    if (typeof window.updateCallPopupToggleUI === 'function') window.updateCallPopupToggleUI();
                }
                var isFresh = false;
                if (meta && meta.lastSyncedAt && cachedSyncedAt && meta.lastSyncedAt !== cachedSyncedAt) {
                    isFresh = false;
                } else if (meta && meta.custMasterHash && cachedHash && meta.custMasterHash === cachedHash) {
                    isFresh = true;
                } else if (meta && meta.lastSyncedAt && cachedSyncedAt && meta.lastSyncedAt === cachedSyncedAt) {
                    isFresh = true;
                } else if (!meta) {
                    isFresh = true;
                }
                if (!isFresh) {
                    window.invalidateStaleErpReportCaches(meta && meta.lastSyncedAt);
                    if (typeof window.loadMillJobWorkData === 'function') {
                        window.loadMillJobWorkData(true, true).catch(function () { });
                    }
                    await window.loadAccountingDirectoryData(true);
                }
            } catch (bgErr) { } finally {
                window._dirBgMetaCheckPromise = null;
            }
        })();
    }

    // 1. In-memory cache check
    if (!forceRefresh && window._compiledCustomersList && window._compiledCustomersList.length > 0) {
        if (syncIcon) syncIcon.classList.remove('fa-spin');
        if (typeof window.updateCustomerHubSyncBadge === 'function') window.updateCustomerHubSyncBadge();
        window.renderCustomerDirectoryUI();
        scheduleDirMetaBgCheck(window._dirLoadedCustHash || null, window._dirLoadedSyncedAt || window._accountingLastSyncedAt || null);
        return;
    }

    // 2. Persistent IndexedDB cache check (instant offline / persistent cache across reloads)
    if (!forceRefresh && (!window._compiledCustomersList || window._compiledCustomersList.length === 0)) {
        try {
            var db = await getDB();
            var idbData = await new Promise(resolve => {
                var tx = db.transaction(storeName, "readonly");
                var req = tx.objectStore(storeName).get("accounting_customers_cache");
                req.onsuccess = () => resolve(req.result || null);
                req.onerror = () => resolve(null);
            });
            if (idbData && Array.isArray(idbData.list) && idbData.list.length > 0) {
                window._compiledCustomersList = idbData.list;
                window._accountingLastSyncedAt = idbData.syncedAt || null;
                window._dirLoadedCustHash = idbData.custMasterHash || null;
                window._dirLoadedSyncedAt = idbData.syncedAt || null;
                if (typeof window.updateCustomerHubSyncBadge === 'function') window.updateCustomerHubSyncBadge();
                if (typeof window.updateCallPopupToggleUI === 'function') window.updateCallPopupToggleUI();
                if (syncIcon) syncIcon.classList.remove('fa-spin');
                window.renderCustomerDirectoryUI();
                if ((window.isSuperAdmin || (window.hasCRMAccess && window.hasCRMAccess())) && typeof window.syncCallerDirectoryToNative === 'function') window.syncCallerDirectoryToNative();

                // Check AccountingMeta/dashboard non-blocking in background so live call / UI opens immediately
                scheduleDirMetaBgCheck(idbData.custMasterHash || null, idbData.syncedAt || null);
                return;
            }
        } catch (e) { }
    }

    if (container && (!window._compiledCustomersList || window._compiledCustomersList.length === 0)) {
        container.innerHTML = `
        <div style="text-align:center; padding:35px 20px; color:#6b7280; font-size:13px;">
          <i class="fas fa-spinner fa-spin" style="font-size:24px; color:var(--myntra-pink); margin-bottom:10px;"></i>
          <div style="font-weight:600; color:#374151;">Connecting to Cloud ERP...</div>
          <div style="font-size:11px; margin-top:4px;">Retrieving accounts and balances from Firestore...</div>
        </div>`;
    }

    // Fetch dashboard metadata
    var meta = await window.loadAccountingDashboardMeta(forceRefresh);

    try {
        var token = await getCachedAuthToken();
        if (!token) return window._accountingMetaDashboard || null;
        var headers = { 'Authorization': 'Bearer ' + token };
        var loadedList = [];

        // 1. Check if compact directory chunks exist in AccountingMeta (dirChunkCount > 0)
        var chunkCount = (meta && meta.dirChunkCount) ? Number(meta.dirChunkCount) : 0;
        if (chunkCount > 0) {
            try {
                var chunkPromises = [];
                for (var ci = 0; ci < chunkCount; ci++) {
                    (function (chunkIdx) {
                        var chunkUrl = "https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/AccountingMeta/dir_chunk_" + chunkIdx;
                        chunkPromises.push(
                            (window.fetchWithRetry ? window.fetchWithRetry(chunkUrl, { headers: headers, cache: 'no-store' }, 2) : fetch(chunkUrl, { headers: headers, cache: 'no-store' }))
                                .then(function (r) { return r && r.ok ? r.json() : null; })
                                .then(function (doc) {
                                    if (!doc || !doc.fields) return [];
                                    var f = doc.fields;
                                    var jsonStr = f.itemsJson && f.itemsJson.stringValue;
                                    if (jsonStr) {
                                        try { return JSON.parse(jsonStr); } catch (e) { return []; }
                                    }
                                    if (f.items && f.items.arrayValue && f.items.arrayValue.values) {
                                        return f.items.arrayValue.values.map(function (v) {
                                            var m = (v && v.mapValue && v.mapValue.fields) || {};
                                            return {
                                                c: m.c && m.c.stringValue,
                                                n: m.n && m.n.stringValue,
                                                ct: m.ct && m.ct.stringValue,
                                                st: m.st && m.st.stringValue,
                                                a: m.a && m.a.stringValue,
                                                ag: m.ag && m.ag.stringValue,
                                                tr: m.tr && m.tr.stringValue,
                                                p: m.p && m.p.stringValue,
                                                g: m.g && m.g.stringValue,
                                                b: m.b ? Number(m.b.doubleValue || m.b.integerValue || 0) : 0,
                                                d: m.d && m.d.stringValue,
                                                cleanPhones: (m.cleanPhones && m.cleanPhones.arrayValue && m.cleanPhones.arrayValue.values)
                                                    ? m.cleanPhones.arrayValue.values.map(function (x) { return x.stringValue; }).filter(Boolean)
                                                    : [],
                                                pb: m.pb ? Number(m.pb.integerValue || m.pb.doubleValue || 0) : 0,
                                                sbills: m.sbills ? Number(m.sbills.integerValue || m.sbills.doubleValue || 0) : 0,
                                                ho: m.ho ? Boolean(m.ho.booleanValue) : false,
                                                hs: m.hs ? Boolean(m.hs.booleanValue) : false
                                            };
                                        });
                                    }
                                    return [];
                                })
                                .catch(function () { return []; })
                        );
                    })(ci);
                }

                var chunkResults = await Promise.all(chunkPromises);
                var flatChunks = [];
                chunkResults.forEach(function (cr) { if (Array.isArray(cr)) flatChunks.push(...cr); });
                if (flatChunks.length > 0) {
                    loadedList = flatChunks;
                }
            } catch (chunkErr) {
                console.warn("Fast chunk loading failed, falling back to paginated AccountingCustomers:", chunkErr);
            }
        }

        // 2. Fallback to paginated AccountingCustomers if chunks were not available
        if (loadedList.length === 0) {
            var allDocs = [];
            var pageToken = '';
            var maxPages = 50;
            for (var p = 0; p < maxPages; p++) {
                var url = "https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/AccountingCustomers?pageSize=300" + (pageToken ? `&pageToken=${pageToken}` : '');
                var res = await (window.fetchWithRetry ? window.fetchWithRetry(url, { headers: headers, cache: 'no-store' }, 1) : fetch(url, { headers: headers, cache: 'no-store' }));
                if (res && res.ok) {
                    var data = await res.json();
                    var docs = (data && data.documents) ? data.documents : [];
                    allDocs.push(...docs);
                    pageToken = data.nextPageToken || '';
                    if (!pageToken) break;
                } else {
                    break;
                }
            }

            if (allDocs.length > 0) {
                loadedList = allDocs.map(function (d) { return window.parseFirestoreCustomerDoc(d); }).filter(Boolean);
            }
        }

        if (loadedList.length > 0) {
            var seen = new Set();
            window._compiledCustomersList = loadedList.filter(function (c) {
                var k = (c.n || c.c || '').trim().toUpperCase();
                if (!k || seen.has(k)) return false;
                seen.add(k);

                // Ensure cleanPhones is always a deduplicated array of 10-digit strings
                var rawList = Array.isArray(c.cleanPhones) && c.cleanPhones.length ? c.cleanPhones : (Array.isArray(c.phones) && c.phones.length ? c.phones : (c.p || c.phone ? [c.p || c.phone] : []));
                var phoneSet = new Set();
                var clean10List = [];
                rawList.forEach(function (num) {
                    var p10 = String(num || '').replace(/\D/g, '').slice(-10);
                    if (p10.length === 10 && !phoneSet.has(p10)) {
                        phoneSet.add(p10);
                        clean10List.push(p10);
                    }
                });
                c.cleanPhones = clean10List;
                if (!c.p && clean10List.length > 0) c.p = clean10List[0];
                return true;
            });

            if (typeof window.mergeFirebasePartyLinks === 'function') {
                window.mergeFirebasePartyLinks(window._compiledCustomersList);
            }
            window._accountingLastSyncedAt = (meta && meta.lastSyncedAt) || window._accountingLastSyncedAt || null;
            window._dirLoadedCustHash = (meta && meta.custMasterHash) || null;
            window._dirLoadedSyncedAt = window._accountingLastSyncedAt;
            if (window._accountingLastSyncedAt) {
                try { localStorage.setItem('ds_erp_known_sync_at', window._accountingLastSyncedAt); } catch (e) { }
            }
            if (typeof window.updateCustomerHubSyncBadge === 'function') window.updateCustomerHubSyncBadge();
            if (typeof window.updateCallPopupToggleUI === 'function') window.updateCallPopupToggleUI();

            // Cache in IndexedDB for fast subsequent opens
            try {
                var db = await getDB();
                var tx = db.transaction(storeName, "readwrite");
                tx.objectStore(storeName).put({
                    list: window._compiledCustomersList,
                    syncedAt: window._accountingLastSyncedAt,
                    custMasterHash: (meta && meta.custMasterHash) || null
                }, "accounting_customers_cache");
            } catch (e) { }

            window.renderCustomerDirectoryUI();
            if ((window.isSuperAdmin || (window.hasCRMAccess && window.hasCRMAccess())) && typeof window.syncCallerDirectoryToNative === 'function') window.syncCallerDirectoryToNative();
        }
    } catch (e) {
        console.warn("Could not load AccountingCustomers from Firestore:", e);
    }

    if (syncIcon) syncIcon.classList.remove('fa-spin');
};

// 3. Background / On-Demand Loader for Detailed Customer Reports
window.loadAccountingReportsData = async function () {
    return window._accountingReportsCache || {};
};

// 4. Quick Filter Selector
window.setCustDirectoryFilter = function (filterType) {
    window._currentCustDirFilter = filterType;
    var chipIds = {
        all: 'chipCustAll',
        os: 'chipCustOs',
        finishsales: 'chipCustFs',
        debit: 'chipCustDebit',
        bills: 'chipCustBills',
        reports: 'chipCustReports',
        mill_jw: 'chipCustMj'
    };
    Object.keys(chipIds).forEach(ft => {
        var btn = document.getElementById(chipIds[ft]);
        if (btn) {
            if (ft === filterType) {
                btn.style.background = 'var(--myntra-pink)';
                btn.style.color = '#fff';
                btn.style.borderColor = 'var(--myntra-pink)';
            } else {
                btn.style.background = '#f3f4f6';
                btn.style.color = '#374151';
                btn.style.borderColor = '#e5e7eb';
            }
        }
    });
    window.renderCustomerDirectoryUI();
};

// 5. Render Virtualized Customer List (Crash-Proof for 10,000+ accounts)
window._custDirPageSize = 40;
window._custDirRenderedCount = 40;
window._currentFilteredCustomers = [];

window.populateCustomerFilterDropdowns = function (list) {
    var stationSel = document.getElementById('custStationFilter');
    if (!stationSel) return;
    if (window._hasPopulatedCustDropdowns && stationSel.options.length > 1) return;

    var curSt = stationSel.value;

    var stations = new Set();
    (list || []).forEach(c => {
        if (c.ct) stations.add(String(c.ct).trim());
    });

    var sortedStations = Array.from(stations).sort((a, b) => a.localeCompare(b));

    stationSel.innerHTML = '<option value="">All Stations / Cities</option>' + sortedStations.map(s => `<option value="${escHtml(s)}">${escHtml(s)}</option>`).join('');

    if (curSt) stationSel.value = curSt;
    window._hasPopulatedCustDropdowns = true;
};

window.handleCustNameSearchInput = function (val) {
    var clr = document.getElementById('btnClearCustSearch');
    if (clr) clr.style.display = (val && String(val).trim()) ? 'block' : 'none';
    if (val && String(val).trim()) {
        var pInp = document.getElementById('custHubPhoneLookupInput');
        if (pInp && pInp.value) {
            pInp.value = '';
            var pClr = document.getElementById('btnClearCustPhoneLookup');
            if (pClr) pClr.style.display = 'none';
        }
    }
    window.renderCustomerDirectoryUI();
};

window.clearCustSearchInput = function () {
    var inp = document.getElementById('custSearchInput');
    if (inp) {
        inp.value = '';
        inp.focus();
    }
    var clr = document.getElementById('btnClearCustSearch');
    if (clr) clr.style.display = 'none';
    window.renderCustomerDirectoryUI();
};

window.handleCustHubPhoneLookup = function (val) {
    var clr = document.getElementById('btnClearCustPhoneLookup');
    if (clr) clr.style.display = (val && String(val).trim()) ? 'block' : 'none';
    if (val && String(val).trim()) {
        var nInp = document.getElementById('custSearchInput');
        if (nInp && nInp.value) {
            nInp.value = '';
            var nClr = document.getElementById('btnClearCustSearch');
            if (nClr) nClr.style.display = 'none';
        }
    }
    window.renderCustomerDirectoryUI();
};

window.clearCustHubPhoneLookup = function () {
    var inp = document.getElementById('custHubPhoneLookupInput');
    if (inp) {
        inp.value = '';
        inp.focus();
    }
    var clr = document.getElementById('btnClearCustPhoneLookup');
    if (clr) clr.style.display = 'none';
    window.renderCustomerDirectoryUI();
};

window.handleCustAgentSearchInput = function (val) {
    var raw = String(val || '').trim();
    var q = raw.toLowerCase().replace(/\./g, '');
    var clr = document.getElementById('btnClearCustAgentSearch');
    if (clr) clr.style.display = raw ? 'block' : 'none';
    var resDiv = document.getElementById('custAgentSearchResults');

    window._selectedAgentFilter = raw;

    if (!q || !resDiv) {
        if (resDiv) { resDiv.style.display = 'none'; resDiv.innerHTML = ''; }
        window.renderCustomerDirectoryUI();
        return;
    }

    var list = window._compiledCustomersList || [];
    var agentMap = new Map();
    list.forEach(c => {
        var ag = String(c.ag || '').trim();
        if (ag) {
            var norm = ag.toLowerCase().replace(/\./g, '');
            if (!agentMap.has(norm)) {
                agentMap.set(norm, { name: ag, count: 0, balance: 0 });
            }
            var item = agentMap.get(norm);
            item.count++;
            if (c.b && c.d === 'Dr') item.balance += c.b;
        }
    });

    var matchedAgents = Array.from(agentMap.values()).filter(a => {
        return a.name.toLowerCase().replace(/\./g, '').includes(q);
    }).slice(0, 15);

    if (matchedAgents.length === 0) {
        resDiv.innerHTML = '<div style="padding:8px 12px; font-size:11px; color:#94a3b8; text-align:center;">No agent matching "' + escHtml(raw) + '"</div>';
        resDiv.style.display = 'block';
    } else {
        resDiv.innerHTML = matchedAgents.map(a => {
            var safeA = encodeURIComponent(a.name).replace(/'/g, "%27");
            return `<div onclick="window.selectAgentFilter(decodeURIComponent('${safeA}'))"
                         style="padding:8px 12px; border-bottom:1px solid #f1f5f9; cursor:pointer; display:flex; justify-content:space-between; align-items:center;"
                         onmouseover="this.style.background='#faf5ff'" onmouseout="this.style.background='#fff'">
                <div style="font-weight:600; font-size:12px; color:#4c1d95;">
                  <i class="fas fa-user-tie" style="color:#7c3aed; font-size:11px; margin-right:4px;"></i> ${escHtml(a.name)}
                </div>
                <div style="font-size:10px; color:#6b7280;">
                  ${a.count} Parties ${a.balance > 0 ? '&bull; ₹ ' + Math.round(a.balance).toLocaleString('en-IN') : ''}
                </div>
            </div>`;
        }).join('');
        resDiv.style.display = 'block';
    }

    window.renderCustomerDirectoryUI();
};

window.selectAgentFilter = function (agentName) {
    window._selectedAgentFilter = String(agentName || '').trim();
    var inp = document.getElementById('custAgentSearchInput');
    if (inp) inp.value = window._selectedAgentFilter;
    var clr = document.getElementById('btnClearCustAgentSearch');
    if (clr) clr.style.display = window._selectedAgentFilter ? 'block' : 'none';
    var resDiv = document.getElementById('custAgentSearchResults');
    if (resDiv) { resDiv.style.display = 'none'; resDiv.innerHTML = ''; }
    window.renderCustomerDirectoryUI();
};

window.clearCustAgentSearch = function () {
    window._selectedAgentFilter = '';
    var inp = document.getElementById('custAgentSearchInput');
    if (inp) inp.value = '';
    var clr = document.getElementById('btnClearCustAgentSearch');
    if (clr) clr.style.display = 'none';
    var resDiv = document.getElementById('custAgentSearchResults');
    if (resDiv) { resDiv.style.display = 'none'; resDiv.innerHTML = ''; }
    window.renderCustomerDirectoryUI();
};

window.updateTeamMemberRole = async function (rawPhone, newRole, docIdHint, staffName, teamGroup) {
    if (!window.isSuperAdmin) {
        alert('Access Denied: Only Super Admin can change Staff / Admin status.');
        return;
    }
    var p10 = String(rawPhone || '').replace(/\D/g, '').slice(-10);
    if (p10.length !== 10) {
        alert('Invalid 10-digit mobile number.');
        return;
    }
    if (p10 === '9998232380' || p10 === '9712277640' || p10 === '9328193525') {
        alert('Super Admin owner account cannot be modified.');
        return;
    }
    var rNorm = (newRole === 'superadmin' || newRole === 'admin' || newRole === 'staff') ? newRole : 'customer';
    if (rNorm === 'customer') {
        if (!confirm('Revoke Staff/Admin access for +91 ' + p10 + ' and change back to Customer?')) {
            var cancelSlot = document.getElementById('crmWorkTeamRolesSection') || document.getElementById('crmScorecardTeamSection');
            if (typeof window.renderErpTeamMembers === 'function' && cancelSlot) {
                window.renderErpTeamMembers(cancelSlot, '', '', false);
            }
            if (typeof window._refreshLiveAdminNow === 'function' && document.getElementById('adminLiveModal')?.style.display === 'flex') {
                window._refreshLiveAdminNow();
            }
            return;
        }
    }
    var fullPhone = '+91' + p10;
    try {
        var token = (typeof getCachedAuthToken === 'function') ? await getCachedAuthToken(true) : '';
        var hdrs = Object.assign({ 'Content-Type': 'application/json' }, token ? { 'Authorization': 'Bearer ' + token } : {});
        var base = 'https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents';

        var roleVal = (rNorm === 'customer') ? '' : rNorm;
        var rolesRes = await fetch(base + '/Settings/Roles?updateMask.fieldPaths=' + encodeURIComponent('`' + fullPhone + '`') + '&updateMask.fieldPaths=' + encodeURIComponent('`' + p10 + '`'), {
            method: 'PATCH',
            headers: hdrs,
            body: JSON.stringify({
                fields: {
                    [fullPhone]: { stringValue: roleVal },
                    [p10]: { stringValue: roleVal }
                }
            })
        });
        if (!rolesRes.ok) {
            var errTxt = await rolesRes.text().catch(() => '');
            console.warn('Settings/Roles PATCH failed:', rolesRes.status, errTxt);
            throw new Error('Settings/Roles HTTP ' + rolesRes.status);
        }

        var isSup = (rNorm === 'superadmin');
        var isAdm = (rNorm === 'superadmin' || rNorm === 'admin');
        var isStf = (rNorm === 'superadmin' || rNorm === 'admin' || rNorm === 'staff');
        var cleanStaffName = String(staffName || '').trim();
        var hasDeptArg = (teamGroup !== undefined);
        var cleanDept = hasDeptArg ? String(teamGroup || '').trim().toLowerCase() : '';
        var userMask = 'updateMask.fieldPaths=isSuperAdmin&updateMask.fieldPaths=isAdmin&updateMask.fieldPaths=isStaff&updateMask.fieldPaths=role&updateMask.fieldPaths=phone'
            + (cleanStaffName ? '&updateMask.fieldPaths=name' : '')
            + (hasDeptArg ? '&updateMask.fieldPaths=teamGroup' : '');
        var userFields = {
            phone: { stringValue: fullPhone },
            isSuperAdmin: { booleanValue: isSup },
            isAdmin: { booleanValue: isAdm },
            isStaff: { booleanValue: isStf },
            role: { stringValue: rNorm }
        };
        if (cleanStaffName) userFields.name = { stringValue: cleanStaffName };
        if (hasDeptArg) userFields.teamGroup = { stringValue: cleanDept };

        var userTargets = [fullPhone];
        [p10, docIdHint].forEach(function (t) {
            if (t && userTargets.indexOf(t) === -1) userTargets.push(t);
        });
        for (var ui = 0; ui < userTargets.length; ui++) {
            var uId = userTargets[ui];
            if (uId !== fullPhone) {
                var chkU = await fetch(base + '/Users/' + encodeURIComponent(uId), { headers: hdrs }).catch(() => null);
                if (!chkU || !chkU.ok) continue;
            }
            await fetch(base + '/Users/' + encodeURIComponent(uId) + '?' + userMask, {
                method: 'PATCH',
                headers: hdrs,
                body: JSON.stringify({ fields: userFields })
            }).catch(() => { });
        }

        var liveMask = 'updateMask.fieldPaths=isSuperAdmin&updateMask.fieldPaths=isAdmin&updateMask.fieldPaths=isStaff&updateMask.fieldPaths=role';
        var liveFields = {
            isSuperAdmin: { booleanValue: isSup },
            isAdmin: { booleanValue: isAdm },
            isStaff: { booleanValue: isStf },
            role: { stringValue: rNorm }
        };
        for (var li = 0; li < userTargets.length; li++) {
            var lId = userTargets[li];
            var chkL = await fetch(base + '/LiveSessions/' + encodeURIComponent(lId), { headers: hdrs }).catch(() => null);
            if (chkL && chkL.ok) {
                await fetch(base + '/LiveSessions/' + encodeURIComponent(lId) + '?' + liveMask, {
                    method: 'PATCH',
                    headers: hdrs,
                    body: JSON.stringify({ fields: liveFields })
                }).catch(() => { });
            }
        }

        var existingCacheRec = (window._erpTeamCache && Array.isArray(window._erpTeamCache.items))
            ? window._erpTeamCache.items.find(function (it) { return it.phone10 === p10; })
            : null;
        var resolvedName = cleanStaffName || (existingCacheRec ? existingCacheRec.name : '');
        var resolvedDept = hasDeptArg ? cleanDept : (existingCacheRec ? (existingCacheRec.teamGroup || '') : '');
        await fetch(base + '/Settings/StaffDirectory?updateMask.fieldPaths=' + encodeURIComponent('`' + p10 + '`'), {
            method: 'PATCH',
            headers: hdrs,
            body: JSON.stringify({
                fields: {
                    [p10]: (rNorm === 'customer')
                        ? { nullValue: null }
                        : {
                            mapValue: {
                                fields: {
                                    name: { stringValue: String(resolvedName || '') },
                                    role: { stringValue: rNorm },
                                    teamGroup: { stringValue: String(resolvedDept || '') }
                                }
                            }
                        }
                }
            })
        }).catch(() => { });

        window._erpTeamCache = null;
        window._staffTeamRoster = null;
        window._forceLiveMetaRefresh = true;
        var slot = document.getElementById('crmWorkTeamRolesSection') || document.getElementById('crmScorecardTeamSection');
        if (slot && typeof window.renderErpTeamMembers === 'function') {
            window.renderErpTeamMembers(slot, '', '', false);
        }
        if (typeof window._refreshLiveAdminNow === 'function') {
            var liveOverlay = document.getElementById('adminLiveModal');
            if (liveOverlay && liveOverlay.style.display === 'flex') {
                window._refreshLiveAdminNow();
            }
        }
        var labelTxt = rNorm === 'superadmin' ? 'Super Admin' : (rNorm === 'admin' ? 'Admin' : (rNorm === 'staff' ? 'Staff CRM' : 'Customer (Access Revoked)'));
        alert('✓ +91 ' + p10 + ' updated to: ' + labelTxt);
    } catch (e) {
        alert('Failed to update role: ' + e.message);
    }
};

window.updateTeamMemberProfile = async function (rawPhone, displayName, teamGroup, currentRole) {
    if (!window.isSuperAdmin) {
        alert('Access Denied: Only Super Admin can edit team names & departments.');
        return;
    }
    var p10 = String(rawPhone || '').replace(/\D/g, '').slice(-10);
    if (p10.length !== 10) {
        alert('Invalid 10-digit mobile number.');
        return;
    }
    var fullPhone = '+91' + p10;
    var cleanName = String(displayName || '').trim();
    var hasDept = (teamGroup !== undefined);
    var cleanDept = hasDept ? String(teamGroup || '').trim().toLowerCase() : '';
    var existingCacheRec = (window._erpTeamCache && Array.isArray(window._erpTeamCache.items))
        ? window._erpTeamCache.items.find(function (it) { return it.phone10 === p10; })
        : null;
    var isOwner = (p10 === '9998232380' || p10 === '9712277640' || p10 === '9328193525');
    var roleArg = String(currentRole || '').trim().toLowerCase();
    var validArgRole = (roleArg === 'superadmin' || roleArg === 'admin' || roleArg === 'staff') ? roleArg : '';
    var roleStr = isOwner ? 'superadmin' : (validArgRole || (existingCacheRec ? (existingCacheRec.isSuperAdmin ? 'superadmin' : (existingCacheRec.isAdmin ? 'admin' : 'staff')) : ''));
    var finalName = cleanName || (existingCacheRec ? existingCacheRec.name : '');
    var finalDept = hasDept ? cleanDept : (existingCacheRec ? (existingCacheRec.teamGroup || '') : '');

    try {
        var token = (typeof getCachedAuthToken === 'function') ? await getCachedAuthToken(true) : '';
        var hdrs = Object.assign({ 'Content-Type': 'application/json' }, token ? { 'Authorization': 'Bearer ' + token } : {});
        var base = 'https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents';

        if (!roleStr) {
            try {
                var rDoc = await fetch(base + '/Settings/Roles', { headers: hdrs }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
                var rv = (rDoc && rDoc.fields && ((rDoc.fields[fullPhone] && rDoc.fields[fullPhone].stringValue) || (rDoc.fields[p10] && rDoc.fields[p10].stringValue))) || '';
                roleStr = (rv === 'superadmin' || rv === 'admin' || rv === 'staff') ? rv : 'staff';
            } catch (e) { roleStr = 'staff'; }
        }

        var userMask = 'updateMask.fieldPaths=phone&updateMask.fieldPaths=name' + (hasDept ? '&updateMask.fieldPaths=teamGroup' : '');
        var userFields = {
            phone: { stringValue: fullPhone },
            name: { stringValue: finalName }
        };
        if (hasDept) userFields.teamGroup = { stringValue: finalDept };

        await fetch(base + '/Users/' + encodeURIComponent(fullPhone) + '?' + userMask, {
            method: 'PATCH',
            headers: hdrs,
            body: JSON.stringify({ fields: userFields })
        }).catch(() => { });

        var sdRes = await fetch(base + '/Settings/StaffDirectory?updateMask.fieldPaths=' + encodeURIComponent('`' + p10 + '`'), {
            method: 'PATCH',
            headers: hdrs,
            body: JSON.stringify({
                fields: {
                    [p10]: {
                        mapValue: {
                            fields: {
                                name: { stringValue: finalName },
                                role: { stringValue: roleStr },
                                teamGroup: { stringValue: finalDept }
                            }
                        }
                    }
                }
            })
        });
        if (!sdRes.ok) throw new Error('StaffDirectory HTTP ' + sdRes.status);

        window._erpTeamCache = null;
        window._staffTeamRoster = null;
        window._forceLiveMetaRefresh = true;
        var slot = document.getElementById('crmWorkTeamRolesSection') || document.getElementById('crmScorecardTeamSection');
        if (slot && typeof window.renderErpTeamMembers === 'function') {
            window.renderErpTeamMembers(slot, '', '', false);
        }
        alert('✓ Saved profile for +91 ' + p10 + (finalName ? (' (' + finalName + ')') : ''));
    } catch (e) {
        alert('Failed to save profile: ' + e.message);
    }
};

window.filterCrmTeamCandidates = function (rawQuery) {
    if (!window.isSuperAdmin) return;
    var resEl = document.getElementById('crmTeamCandidateResults');
    if (!resEl) return;
    var q = String(rawQuery || '').trim().toLowerCase();
    var qDigits = q.replace(/\D/g, '');
    var qDigits10 = qDigits.length > 10 ? qDigits.slice(-10) : qDigits;
    if (!q) {
        resEl.innerHTML = '<div style="font-size:11px; color:#6b7280; padding:4px 2px;">Type a name or mobile number to search and select Staff CRM or Admin.</div>';
        return;
    }

    var cache = window._erpTeamCache || {};
    var pool = [];
    var seen = new Set();
    (cache.items || []).forEach(function (m) {
        if (!m || m.isSuperOwner || !m.phone10) return;
        seen.add(m.phone10);
        pool.push({
            phone10: m.phone10,
            name: m.name || '',
            station: m.station || '',
            lastActiveMs: m.lastActiveMs || 0,
            currentRole: m.isSuperAdmin ? 'superadmin' : (m.isAdmin ? 'admin' : 'staff')
        });
    });
    (cache.liveCandidates || []).forEach(function (c) {
        if (!c || !c.phone10 || seen.has(c.phone10)) return;
        seen.add(c.phone10);
        pool.push({
            phone10: c.phone10,
            name: c.name || '',
            station: c.station || '',
            lastActiveMs: c.lastActiveMs || 0,
            currentRole: 'customer'
        });
    });

    var matches = pool.filter(function (u) {
        if (qDigits10 && u.phone10.includes(qDigits10)) return true;
        var hay = ((u.name || '') + ' ' + (u.station || '') + ' ' + u.phone10).toLowerCase();
        return hay.includes(q);
    }).slice(0, 25);

    if (matches.length === 0 && qDigits10.length === 10) {
        matches.push({ phone10: qDigits10, name: '+91 ' + qDigits10, station: 'Direct mobile', lastActiveMs: 0, currentRole: 'customer' });
    }

    if (matches.length === 0) {
        resEl.innerHTML = '<div style="font-size:11px; color:#64748b; padding:6px 2px;">No matching user found. Enter full 10 digits to add by number.</div>';
        return;
    }

    resEl.innerHTML = '<div style="display:flex; flex-direction:column; gap:5px; max-height:240px; overflow-y:auto;">' +
        matches.map(function (u) {
            var isLive = u.lastActiveMs > 0 && (Date.now() - u.lastActiveMs < 180000);
            var nm = (u.name && u.name !== 'Guest') ? u.name : ('+91 ' + u.phone10);
            var curBadge = u.currentRole === 'superadmin'
                ? '<span style="background:#7f1d1d; color:#fff; font-size:9px; font-weight:800; padding:1px 4px; border-radius:3px;">SUPER ADMIN</span>'
                : (u.currentRole === 'admin'
                    ? '<span style="background:#fee2e2; color:#b91c1c; font-size:9px; font-weight:800; padding:1px 4px; border-radius:3px;">ADMIN</span>'
                    : (u.currentRole === 'staff' ? '<span style="background:#fef3c7; color:#92400e; font-size:9px; font-weight:800; padding:1px 4px; border-radius:3px;">STAFF CRM</span>' : ''));
            return `<div style="display:flex; align-items:center; justify-content:space-between; gap:6px; background:#fff; border:1px solid #e9d5ff; border-radius:6px; padding:6px 8px;">
                <div style="min-width:0; flex:1;">
                    <div style="display:flex; align-items:center; gap:4px; flex-wrap:wrap;">
                        <span style="font-weight:bold; font-size:12px; color:#0f172a; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${isLive ? '🟢 ' : ''}${escHtml(nm)}</span>
                        ${curBadge}
                    </div>
                    <div style="font-size:10.5px; color:#64748b;">+91 ${u.phone10}${u.station ? ' • ' + escHtml(u.station) : ''}</div>
                </div>
                <div style="display:flex; align-items:center; gap:4px; flex-shrink:0;">
                    <button type="button" onclick="window.updateTeamMemberRole('+91${u.phone10}', 'staff')"
                        style="background:${u.currentRole === 'staff' ? '#d97706' : '#fef3c7'}; color:${u.currentRole === 'staff' ? '#fff' : '#92400e'}; border:1px solid #fcd34d; padding:4px 7px; border-radius:5px; font-size:10.5px; font-weight:bold; cursor:pointer;">CRM</button>
                    <button type="button" onclick="window.updateTeamMemberRole('+91${u.phone10}', 'admin')"
                        style="background:${u.currentRole === 'admin' ? '#dc2626' : '#fee2e2'}; color:${u.currentRole === 'admin' ? '#fff' : '#b91c1c'}; border:1px solid #fca5a5; padding:4px 7px; border-radius:5px; font-size:10.5px; font-weight:bold; cursor:pointer;">Admin</button>
                    ${u.currentRole !== 'customer' ? `<button type="button" onclick="window.updateTeamMemberRole('+91${u.phone10}', 'customer')"
                        style="background:#f1f5f9; color:#475569; border:1px solid #cbd5e1; padding:4px 6px; border-radius:5px; font-size:10.5px; font-weight:bold; cursor:pointer;" title="Revoke access"><i class="fas fa-times"></i></button>` : ''}
                </div>
            </div>`;
        }).join('') + '</div>';
};

window.promoteSelectedLiveUserToTeam = async function () {
    if (!window.isSuperAdmin) return;
    var sel = document.getElementById('crmAddLiveUserSelect');
    var roleSel = document.getElementById('crmAddLiveUserRole');
    if (!sel || !sel.value) {
        alert('Please select a live/registered customer from the list.');
        return;
    }
    var targetRole = (roleSel && (roleSel.value === 'superadmin' || roleSel.value === 'admin')) ? roleSel.value : 'staff';
    await window.updateTeamMemberRole(sel.value, targetRole);
};

window.renderErpTeamMembers = async function (targetContainer, query, phoneQuery, isEmbedded) {
    if (!window.isSuperAdmin) return;
    if (!targetContainer) return;
    if (!isEmbedded) {
        targetContainer.innerHTML = '<div style="text-align:center; padding:25px; color:#64748b;"><i class="fas fa-spinner fa-spin"></i> Loading Staff & Admins...</div>';
    }
    try {
        var now = Date.now();
        var cache = window._erpTeamCache;
        var list = (cache && (now - cache.ts < 15000)) ? cache.items : null;
        var liveCandidates = (cache && (now - cache.ts < 15000)) ? (cache.liveCandidates || []) : [];

        if (!list) {
            var token = (typeof getCachedAuthToken === 'function') ? await getCachedAuthToken(false) : '';
            var hdrs = Object.assign({ 'Content-Type': 'application/json' }, token ? { 'Authorization': 'Bearer ' + token } : {});
            var base = 'https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents';
            var [rolesRes, staffDirRes, usersRes, liveRes] = await Promise.all([
                fetch(base + '/Settings/Roles', { headers: hdrs }).then(r => r.ok ? r.json() : null).catch(() => null),
                fetch(base + '/Settings/StaffDirectory', { headers: hdrs }).then(r => r.ok ? r.json() : null).catch(() => null),
                fetch(base + ':runQuery', { method: 'POST', headers: hdrs, body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'Users' }], limit: 500 } }) }).then(r => r.ok ? r.json() : []).catch(() => []),
                fetch(base + ':runQuery', { method: 'POST', headers: hdrs, body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'LiveSessions' }], orderBy: [{ field: { fieldPath: 'lastActive' }, direction: 'DESCENDING' }], limit: 250 } }) }).then(r => r.ok ? r.json() : []).catch(() => [])
            ]);

            var map = {};
            var nonTeamMap = {};
            function getRec(p10, rawPhone) {
                if (!p10 || p10.length !== 10) return null;
                if (!map[p10]) {
                    map[p10] = {
                        phone10: p10,
                        phone: rawPhone || ('+91' + p10),
                        name: '',
                        station: '',
                        isSuperOwner: (p10 === '9998232380' || p10 === '9712277640' || p10 === '9328193525'),
                        isSuperAdmin: (p10 === '9998232380' || p10 === '9712277640' || p10 === '9328193525'),
                        isAdmin: (p10 === '9998232380' || p10 === '9712277640' || p10 === '9328193525'),
                        isStaff: false,
                        teamGroup: '',
                        pricingTier: 'retail',
                        lastActiveMs: 0,
                        activity: '',
                        recentSurfing: []
                    };
                }
                return map[p10];
            }
            function upsertCandidate(p10, name, station, lastActiveMs, roleStr) {
                if (!p10 || p10.length !== 10 || map[p10]) return;
                if (!nonTeamMap[p10]) {
                    nonTeamMap[p10] = { phone10: p10, name: name || '', station: station || '', lastActiveMs: lastActiveMs || 0, role: roleStr || 'customer' };
                } else {
                    if (name && (!nonTeamMap[p10].name || nonTeamMap[p10].name === 'Guest')) nonTeamMap[p10].name = name;
                    if (station && !nonTeamMap[p10].station) nonTeamMap[p10].station = station;
                    if (lastActiveMs > nonTeamMap[p10].lastActiveMs) nonTeamMap[p10].lastActiveMs = lastActiveMs;
                    if (roleStr && nonTeamMap[p10].role === 'customer') nonTeamMap[p10].role = roleStr;
                }
            }

            ['9998232380', '9712277640', '9328193525'].forEach(p => getRec(p, '+91' + p));

            if (rolesRes && rolesRes.fields) {
                Object.keys(rolesRes.fields).forEach(k => {
                    var p10 = String(k).replace(/\D/g, '').slice(-10);
                    var rVal = rolesRes.fields[k] && rolesRes.fields[k].stringValue;
                    if (p10.length === 10 && (rVal === 'superadmin' || rVal === 'admin' || rVal === 'staff')) {
                        var rec = getRec(p10, k);
                        if (rVal === 'superadmin') { rec.isSuperAdmin = true; rec.isAdmin = true; rec.isStaff = true; }
                        if (rVal === 'admin') rec.isAdmin = true;
                        if (rVal === 'staff') rec.isStaff = true;
                    }
                });
            }

            if (staffDirRes && staffDirRes.fields) {
                Object.keys(staffDirRes.fields).forEach(k => {
                    var p10 = String(k).replace(/\D/g, '').slice(-10);
                    var mv = staffDirRes.fields[k] && staffDirRes.fields[k].mapValue && staffDirRes.fields[k].mapValue.fields;
                    if (p10.length === 10 && mv) {
                        var sdRole = (mv.role && mv.role.stringValue) || '';
                        var sdName = (mv.name && mv.name.stringValue) || '';
                        var sdDept = (mv.teamGroup && mv.teamGroup.stringValue) || '';
                        if (sdName || sdDept || sdRole === 'superadmin' || sdRole === 'admin' || sdRole === 'staff') {
                            var rec = getRec(p10, '+91' + p10);
                            if (sdRole === 'superadmin') { rec.isSuperAdmin = true; rec.isAdmin = true; rec.isStaff = true; }
                            else if (sdRole === 'admin') { rec.isAdmin = true; rec.isStaff = true; }
                            else if (sdRole === 'staff') { rec.isStaff = true; }
                            if (sdName) rec.name = sdName;
                            if (sdDept) rec.teamGroup = sdDept.toLowerCase();
                        }
                    }
                });
            }

            (Array.isArray(usersRes) ? usersRes : []).forEach(row => {
                if (!row.document || !row.document.fields) return;
                var f = row.document.fields;
                var docId = row.document.name.split('/').pop();
                var rawPhone = (f.phone && f.phone.stringValue) || docId;
                var p10 = String(rawPhone).replace(/\D/g, '').slice(-10);
                if (p10.length !== 10) return;
                var isSupAdm = Boolean((f.isSuperAdmin && f.isSuperAdmin.booleanValue) || (f.role && f.role.stringValue === 'superadmin') || map[p10]?.isSuperAdmin);
                var isAdm = Boolean(isSupAdm || (f.isAdmin && f.isAdmin.booleanValue) || (f.role && f.role.stringValue === 'admin') || map[p10]?.isAdmin);
                var isStf = Boolean(isAdm || (f.isStaff && f.isStaff.booleanValue) || (f.role && f.role.stringValue === 'staff') || map[p10]?.isStaff);
                var nm = (f.name && f.name.stringValue) || (f.firm && f.firm.stringValue) || (f.linkedAccountName && f.linkedAccountName.stringValue) || '';
                var st = (f.station && f.station.stringValue) || '';
                if (!isAdm && !isStf) {
                    upsertCandidate(p10, nm, st, 0, (f.role && f.role.stringValue) || 'customer');
                    return;
                }
                var rec = getRec(p10, rawPhone);
                rec.isSuperAdmin = isSupAdm;
                rec.isAdmin = isAdm;
                rec.isStaff = isStf;
                if (nm && !rec.name) rec.name = nm;
                if (st && !rec.station) rec.station = st;
                if (f.teamGroup && f.teamGroup.stringValue) rec.teamGroup = f.teamGroup.stringValue.toLowerCase();
                if (f.pricingTier && f.pricingTier.stringValue) rec.pricingTier = f.pricingTier.stringValue;
            });

            (Array.isArray(liveRes) ? liveRes : []).forEach(row => {
                if (!row.document || !row.document.fields) return;
                var f = row.document.fields;
                var docId = row.document.name.split('/').pop();
                var rawPhone = (f.user && f.user.stringValue) || docId;
                var p10 = String(rawPhone).replace(/\D/g, '').slice(-10);
                if (p10.length !== 10) return;
                var isSupAdm = Boolean((f.isSuperAdmin && f.isSuperAdmin.booleanValue) || (f.role && f.role.stringValue === 'superadmin') || map[p10]?.isSuperAdmin);
                var isAdm = Boolean(isSupAdm || (f.isAdmin && f.isAdmin.booleanValue) || (f.role && f.role.stringValue === 'admin') || map[p10]?.isAdmin);
                var isStf = Boolean(isAdm || (f.isStaff && f.isStaff.booleanValue) || (f.role && f.role.stringValue === 'staff') || map[p10]?.isStaff);
                var nm = (f.customerName && f.customerName.stringValue) || (f.linkedAccountName && f.linkedAccountName.stringValue) || '';
                var st = (f.customerStation && f.customerStation.stringValue) || '';
                var la = f.lastActive && f.lastActive.timestampValue ? Date.parse(f.lastActive.timestampValue) : 0;
                if (!isAdm && !isStf) {
                    upsertCandidate(p10, nm, st, la, (f.role && f.role.stringValue) || 'customer');
                    return;
                }
                var rec = getRec(p10, rawPhone);
                rec.isSuperAdmin = isSupAdm;
                rec.isAdmin = isAdm;
                rec.isStaff = isStf;
                if (nm && (!rec.name || rec.name === 'Guest')) rec.name = nm;
                if (st && !rec.station) rec.station = st;
                if (f.pricingTier && f.pricingTier.stringValue && rec.pricingTier === 'retail') rec.pricingTier = f.pricingTier.stringValue;
                if (la > rec.lastActiveMs) {
                    rec.lastActiveMs = la;
                    rec.activity = (f.currentActivity && f.currentActivity.stringValue) || rec.activity;
                    if (f.recentSurfing && f.recentSurfing.arrayValue && Array.isArray(f.recentSurfing.arrayValue.values)) {
                        rec.recentSurfing = f.recentSurfing.arrayValue.values.map(v => (v.mapValue && v.mapValue.fields && v.mapValue.fields.name && v.mapValue.fields.name.stringValue) || v.stringValue || '').filter(Boolean);
                    }
                }
            });

            list = Object.values(map).sort((a, b) => (b.lastActiveMs - a.lastActiveMs) || (Boolean(a.isSuperAdmin) === Boolean(b.isSuperAdmin) ? 0 : (a.isSuperAdmin ? -1 : 1)) || (a.isAdmin === b.isAdmin ? 0 : (a.isAdmin ? -1 : 1)));
            liveCandidates = Object.values(nonTeamMap)
                .filter(c => !map[c.phone10])
                .sort((a, b) => (b.lastActiveMs - a.lastActiveMs) || (a.name || '').localeCompare(b.name || ''));
            window._erpTeamCache = { ts: now, items: list, liveCandidates: liveCandidates };
        }

        var shown = list.filter(m => {
            if (phoneQuery && !m.phone10.includes(phoneQuery)) return false;
            if (query) {
                var hay = ((m.name || '') + ' ' + m.phone10 + ' ' + (m.isSuperAdmin ? 'superadmin super admin' : (m.isAdmin ? 'admin' : 'staff'))).toLowerCase();
                if (!hay.includes(query)) return false;
            }
            return true;
        });

        var cards = shown.map(m => {
            var isLive = m.lastActiveMs > 0 && (Date.now() - m.lastActiveMs < 90000);
            var lastStr = m.lastActiveMs > 0
                ? new Date(m.lastActiveMs).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true })
                : 'No live session yet';
            var isSuperDisp = Boolean(m.isSuperOwner || m.isSuperAdmin);
            var roleBg = isSuperDisp ? '#7f1d1d' : (m.isAdmin ? '#fee2e2' : '#fef3c7');
            var roleClr = isSuperDisp ? '#fff' : (m.isAdmin ? '#b91c1c' : '#92400e');
            var roleTxt = isSuperDisp ? 'SUPER ADMIN' : (m.isAdmin ? 'ADMIN' : 'STAFF CRM');
            var curRoleVal = m.isSuperAdmin ? 'superadmin' : (m.isAdmin ? 'admin' : 'staff');
            var curDeptVal = String(m.teamGroup || '').toLowerCase();
            var deptLblMap = { accounts: 'ACCOUNTS', sales: 'SALES', dispatch: 'DISPATCH', management: 'MANAGEMENT', maintenance: 'MAINTENANCE' };
            var deptBadge = deptLblMap[curDeptVal]
                ? `<span style="background:#e0f2fe; color:#0369a1; font-size:9px; font-weight:800; padding:1px 5px; border-radius:4px;">${deptLblMap[curDeptVal]}</span>`
                : '';

            return `<div style="border:1px solid ${isLive ? '#86efac' : '#e2e8f0'}; border-left:4px solid ${isLive ? '#16a34a' : (isSuperDisp ? '#7f1d1d' : (m.isAdmin ? '#dc2626' : '#d97706'))}; border-radius:8px; background:#fff; padding:8px 10px; display:flex; flex-direction:column; gap:4px;">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
                    <div style="min-width:0; flex:1;">
                        <div style="display:flex; align-items:center; gap:5px; flex-wrap:wrap;">
                            <span style="font-weight:bold; font-size:13px; color:#0f172a;">${escHtml(m.name || ('+91 ' + m.phone10))}</span>
                            <span style="background:${roleBg}; color:${roleClr}; font-size:9px; font-weight:800; padding:1px 5px; border-radius:4px;">${roleTxt}</span>
                            ${deptBadge}
                            <span style="background:${isLive ? '#dcfce7' : '#f1f5f9'}; color:${isLive ? '#15803d' : '#475569'}; font-size:9.5px; font-weight:700; padding:1px 5px; border-radius:10px;">
                                ${isLive ? '🟢 Live' : '🕒 ' + escHtml(lastStr)}
                            </span>
                        </div>
                        <div style="font-size:11px; color:#64748b; margin-top:2px;">+91 ${m.phone10}${m.station ? ' • ' + escHtml(m.station) : ''}</div>
                    </div>
                    <div style="display:flex; align-items:center; gap:5px; flex-shrink:0;">
                        <a href="tel:+91${m.phone10}" style="background:#f1f5f9; color:#2563eb; border:1px solid #cbd5e1; border-radius:6px; padding:4px 7px; font-size:11px; text-decoration:none;"><i class="fas fa-phone-alt"></i></a>
                        <a href="https://wa.me/91${m.phone10}" target="_blank" style="background:#25d366; color:#fff; border-radius:6px; padding:4px 7px; font-size:11px; text-decoration:none;"><i class="fab fa-whatsapp"></i></a>
                    </div>
                </div>
                ${window.isSuperAdmin ? `<div style="display:flex; flex-direction:column; gap:5px; padding-top:5px; border-top:1px dashed #e2e8f0;">
                    <div style="display:flex; align-items:center; gap:5px;">
                        <input type="text" id="teamNameInput_${m.phone10}" value="${escHtml(m.name || '')}" placeholder="Enter team member name..."
                            style="flex:1; min-width:110px; font-size:11px; padding:4px 7px; border-radius:5px; border:1px solid #cbd5e1; background:#fff; color:#0f172a; outline:none;">
                        <button type="button" onclick="var ni=document.getElementById('teamNameInput_${m.phone10}'); window.updateTeamMemberProfile('+91${m.phone10}', ni?ni.value:'', '${curDeptVal}', '${curRoleVal}');"
                            style="background:#6d28d9; color:#fff; border:none; border-radius:5px; padding:4px 9px; font-size:10.5px; font-weight:700; cursor:pointer;">Save</button>
                    </div>
                    <div style="display:flex; align-items:center; justify-content:space-between; gap:6px; flex-wrap:wrap;">
                        <span style="font-size:10.5px; font-weight:700; color:#475569;">${m.isSuperOwner ? 'Dept (Owner Locked):' : 'Role &amp; Dept:'}</span>
                        <div style="display:flex; gap:5px; flex-wrap:wrap;">
                        ${!m.isSuperOwner ? `<select onchange="var ni=document.getElementById('teamNameInput_${m.phone10}'); window.updateTeamMemberRole('+91${m.phone10}', this.value, null, ni?ni.value:'', '${curDeptVal}')" style="font-size:11px; font-weight:700; padding:3px 7px; border-radius:5px; border:1px solid #cbd5e1; background:#f8fafc; color:#0f172a; cursor:pointer;">
                            <option value="staff" ${curRoleVal === 'staff' ? 'selected' : ''}>Staff CRM</option>
                            <option value="admin" ${curRoleVal === 'admin' ? 'selected' : ''}>Admin</option>
                            <option value="customer">Revoke (Customer)</option>
                        </select>` : ''}
                        <select onchange="var ni=document.getElementById('teamNameInput_${m.phone10}'); window.updateTeamMemberProfile('+91${m.phone10}', ni?ni.value:'${escHtml(m.name || '').replace(/'/g, '&#39;')}', this.value, '${curRoleVal}')" style="font-size:11px; font-weight:700; padding:3px 7px; border-radius:5px; border:1px solid #cbd5e1; background:#eff6ff; color:#1e40af; cursor:pointer;">
                            <option value="" ${!curDeptVal ? 'selected' : ''}>Dept: General</option>
                            <option value="accounts" ${curDeptVal === 'accounts' ? 'selected' : ''}>Accounts</option>
                            <option value="sales" ${curDeptVal === 'sales' ? 'selected' : ''}>Sales</option>
                            <option value="dispatch" ${curDeptVal === 'dispatch' ? 'selected' : ''}>Dispatch</option>
                            <option value="management" ${curDeptVal === 'management' ? 'selected' : ''}>Management</option>
                            <option value="maintenance" ${curDeptVal === 'maintenance' ? 'selected' : ''}>Maintenance</option>
                        </select>
                        </div>
                    </div>
                </div>` : ''}
            </div>`;
        }).join('');

        var addLiveHtml = '';
        if (window.isSuperAdmin) {
            addLiveHtml = `
            <div style="border:1px solid #ddd6fe; border-radius:8px; background:#faf5ff; padding:10px; margin-top:4px;">
                <div style="font-size:11.5px; font-weight:bold; color:#5b21b6; margin-bottom:6px;">
                    <i class="fas fa-search"></i> Find &amp; Add Live Customer as CRM / Admin
                </div>
                <input type="text" id="crmTeamCandidateSearch" placeholder="Type name or mobile number..."
                    oninput="window.filterCrmTeamCandidates(this.value)" autocomplete="off"
                    style="width:100%; box-sizing:border-box; padding:8px 10px; border:1px solid #c4b5fd; border-radius:6px; font-size:12px; background:#fff; color:#1e293b; outline:none;">
                <div id="crmTeamCandidateResults" style="margin-top:6px;">
                    <div style="font-size:11px; color:#6b7280; padding:4px 2px;">Type a name or mobile number to search and select Staff CRM or Admin.</div>
                </div>
            </div>`;
        }

        var wrapHtml = `<div style="border:1px solid #e2e8f0; border-radius:8px; background:#fff; padding:10px; display:flex; flex-direction:column; gap:8px;">
            <div style="display:flex; align-items:center; justify-content:space-between; padding:2px 2px;">
                <span style="font-size:12.5px; font-weight:800; color:#4c1d95;"><i class="fas fa-users-cog"></i> Staff &amp; Admins (${shown.length})</span>
                <button type="button" onclick="window._erpTeamCache=null; window.renderErpTeamMembers(document.getElementById('crmWorkTeamRolesSection') || document.getElementById('crmScorecardTeamSection') || this.parentElement.parentElement.parentElement, '', '', false);" style="background:#f5f3ff; border:1px solid #ddd6fe; color:#6d28d9; border-radius:6px; padding:3px 9px; font-size:10.5px; font-weight:700; cursor:pointer;"><i class="fas fa-sync-alt"></i> Refresh</button>
            </div>
            ${cards || '<div style="text-align:center; padding:16px; color:#64748b; font-size:12px;">No Staff or Admin found.</div>'}
            ${addLiveHtml}
        </div>`;

        targetContainer.innerHTML = wrapHtml;
    } catch (e) {
        if (!isEmbedded) targetContainer.innerHTML = '<div style="padding:20px; color:#dc2626; font-size:12px;">Error loading team: ' + escHtml(e.message) + '</div>';
    }
};

window.renderCustomerDirectoryUI = function (isAppend = false) {
    if (!window.hasCRMAccess || !window.hasCRMAccess()) return;

    var container = document.getElementById('customerListContainer');
    if (!container) return;

    var rawQuery = (document.getElementById('custSearchInput') ? document.getElementById('custSearchInput').value : "").toLowerCase().trim();
    var query = rawQuery.replace(/\./g, '');
    var phoneQuery = (document.getElementById('custHubPhoneLookupInput') ? document.getElementById('custHubPhoneLookupInput').value : "").replace(/\D/g, '').trim();
    var selAgent = (window._selectedAgentFilter || (document.getElementById('custAgentSearchInput') ? document.getElementById('custAgentSearchInput').value : "")).toLowerCase().replace(/\./g, '').trim();
    var filterType = window._currentCustDirFilter || 'all';
    var list = window._compiledCustomersList || [];
    var tokens = query ? query.split(/\s+/).filter(Boolean) : [];

    if (!isAppend) {
        window._custDirRenderedCount = 40;
        container.scrollTop = 0;

        if (list.length === 0) {
            container.innerHTML = `
            <div style="text-align:center; padding:35px 20px; color:#6b7280; font-size:13px;">
              <i class="fas fa-folder-open" style="font-size:24px; color:#d1d5db; margin-bottom:8px;"></i>
              <div>No customer records loaded.</div>
              <div style="font-size:11px; margin-top:4px;">Tap "Refresh Customer List" below to reload.</div>
            </div>`;
            return;
        }

        var isSearchActive = Boolean(tokens.length > 0 || phoneQuery.length > 0 || selAgent || filterType !== 'all');
        var filtered = [];

        if (!isSearchActive) {
            // Default to party selected on the main page when opening (no list dump)
            var activeParty = window.activeOrderOnBehalf;
            if (!activeParty) {
                try { activeParty = JSON.parse(localStorage.getItem('ds_active_on_behalf') || 'null'); } catch (e) { }
            }
            if (!activeParty) {
                try { activeParty = JSON.parse(localStorage.getItem('dsCustomerDetails') || 'null'); } catch (e) { }
            }
            if (activeParty && (activeParty.firm || activeParty.name)) {
                var pCode = String(activeParty.firm || activeParty.c || activeParty.code || '').trim().toUpperCase();
                var pName = String(activeParty.name || activeParty.n || '').trim().toUpperCase();
                var mainParty = list.find(c => {
                    var cCode = String(c.c || c.code || '').trim().toUpperCase();
                    var cName = String(c.n || c.name || '').trim().toUpperCase();
                    return (pCode && cCode === pCode) || (pName && cName === pName);
                });
                if (!mainParty && (activeParty.name || activeParty.firm)) {
                    mainParty = {
                        c: activeParty.firm || activeParty.code || activeParty.name,
                        n: activeParty.name || activeParty.firm,
                        ct: activeParty.station || '',
                        st: activeParty.state || '',
                        ag: activeParty.agent || '',
                        p: activeParty.phone || '',
                        cleanPhones: activeParty.phone ? [activeParty.phone] : [],
                        phones: activeParty.phone ? [activeParty.phone] : [],
                        b: 0,
                        d: '',
                        pb: 0
                    };
                }
                if (mainParty) {
                    mainParty._isSelectedMainPage = true;
                    filtered = [mainParty];
                }
            }
        } else {
            if (filterType !== 'mill_jw') {
                filtered = list.filter(c => {
                    if (selAgent) {
                        var cAg = String(c.ag || '').toLowerCase().replace(/\./g, '');
                        if (!cAg.includes(selAgent)) return false;
                    }

                    if (phoneQuery.length >= 2) {
                        var rawNums = Array.isArray(c.cleanPhones) && c.cleanPhones.length ? c.cleanPhones : (Array.isArray(c.phones) && c.phones.length ? c.phones : (c.p ? [c.p] : []));
                        var matchP = rawNums.some(function (num) { return String(num || '').replace(/\D/g, '').includes(phoneQuery); });
                        if (!matchP) return false;
                    }

                    if (tokens.length > 0) {
                        var digitsQuery = query.replace(/\D/g, '');
                        var isPhoneMatch = digitsQuery.length >= 3 && (
                            (c.p && String(c.p).includes(digitsQuery)) ||
                            (Array.isArray(c.cleanPhones) && c.cleanPhones.some(n => n.includes(digitsQuery))) ||
                            (Array.isArray(c.phones) && c.phones.some(n => n.includes(digitsQuery)))
                        );
                        if (!isPhoneMatch) {
                            var searchStr = [
                                c.n, c.c, c.p,
                                (Array.isArray(c.cleanPhones) ? c.cleanPhones.join(' ') : ''),
                                (Array.isArray(c.phones) ? c.phones.join(' ') : ''),
                                c.ct, c.ag, c.tr, c.a, c.g
                            ].join(' ').toLowerCase().replace(/\./g, '');
                            var matchesAll = tokens.every(t => searchStr.includes(t));
                            if (!matchesAll) return false;
                        }
                    }
                    if (filterType === 'debit') return c.d === 'Dr' && c.b > 0;
                    if (filterType === 'bills') return (c.pb || 0) > 0;
                    if (filterType === 'os') return c.ho === true || (c.pb || 0) > 0 || (c.d === 'Dr' && c.b > 0);
                    if (filterType === 'finishsales') return c.hs === true || (c.sbills || 0) > 0;
                    if (filterType === 'reports') return c.hl || c.hs || c.ht || c.ho || c.b > 0;
                    return true;
                });
            }

            if (filtered.length > 1 && typeof window.comparePartySearchMatches === 'function') {
                filtered.sort((a, b) => window.comparePartySearchMatches(a, b, query, tokens));
            }

            // Merge Mill / JobWork / Supplier accounts into ERP Directory when searching or Mill & JobWork / O/S / Dr filter is active
            if ((filterType === 'mill_jw' || filterType === 'all' || filterType === 'os' || filterType === 'debit') && window._mjData && Array.isArray(window._mjData.suppliers)) {
                var supSeen = new Set(filtered.map(function (x) { return String(x.n || x.c || '').trim().toUpperCase(); }));
                var supStockMap = (typeof window.getSupplierStockMap === 'function') ? window.getSupplierStockMap() : {};
                var supMatched = [];
                window._mjData.suppliers.forEach(function (s) {
                    var sKey = String(s.n || s.c || '').trim().toUpperCase();
                    if (!sKey || (filterType !== 'mill_jw' && supSeen.has(sKey))) return;
                    if (filterType === 'os' && !(s.ho || Math.abs(Number(s.b) || 0) > 0 || (Number(s.pb) || 0) > 0)) return;
                    if (filterType === 'debit' && !(s.d === 'Dr' && Number(s.b) > 0)) return;
                    if (selAgent) {
                        var sBr = String(s.br || '').toLowerCase().replace(/\./g, '');
                        if (!sBr.includes(selAgent)) return;
                    }
                    var sPhones = Array.isArray(s.ps) ? s.ps : (s.p ? [s.p] : []);
                    if (phoneQuery.length >= 2) {
                        if (!sPhones.some(function (n) { return String(n || '').replace(/\D/g, '').includes(phoneQuery); })) return;
                    }
                    if (tokens.length > 0) {
                        var digitsQ = query.replace(/\D/g, '');
                        var phHit = digitsQ.length >= 3 && sPhones.some(function (n) { return String(n || '').includes(digitsQ); });
                        if (!phHit) {
                            var sHay = [s.n, s.c, s.ct, s.st, s.br, s.g, s.grp, sPhones.join(' ')].join(' ').toLowerCase().replace(/\./g, '');
                            if (!tokens.every(function (t) { return sHay.includes(t); })) return;
                        }
                    }
                    var stInfo = supStockMap[sKey] || null;
                    if (filterType === 'mill_jw' && tokens.length === 0 && !s.grp.includes('MILL') && !s.grp.includes('JOBWORK') && (!stInfo || !stInfo.hasStock)) return;
                    supMatched.push({
                        _isSupplier: true,
                        _supGrp: s.grp || 'SUPPLIER',
                        _stockInfo: stInfo,
                        c: s.c || s.n,
                        n: s.n || s.c,
                        p: s.p || '',
                        cleanPhones: sPhones,
                        phones: sPhones,
                        ct: s.ct || '',
                        st: s.st || '',
                        ag: s.br || '',
                        g: s.g || '',
                        a: s.ad || '',
                        b: Number(s.b) || 0,
                        d: s.d || '',
                        pb: Number(s.pb) || 0,
                        ho: Boolean(s.ho),
                        hl: Boolean(s.hl)
                    });
                });
                if (supMatched.length > 1 && typeof window.compareSupplierSearchMatches === 'function') {
                    supMatched.sort(function (a, b) { return window.compareSupplierSearchMatches(a, b, query, tokens); });
                }
                filtered = (filterType === 'mill_jw') ? supMatched : filtered.concat(supMatched);
            }
        }

        window._currentFilteredCustomers = filtered;

        // On-demand Cloud Search across all 13,500+ parties when searching
        if (query.length >= 2) {
            if (!window._erpDirSearchDebounce) window._erpDirSearchDebounce = null;
            clearTimeout(window._erpDirSearchDebounce);
            window._erpDirSearchDebounce = setTimeout(async function () {
                try {
                    var token = await getCachedAuthToken();
                    var headers = token ? { 'Authorization': 'Bearer ' + token } : {};
                    var uQ = (tokens[0] || query).toUpperCase();

                    var runQueryBody = {
                        structuredQuery: {
                            from: [{ collectionId: "AccountingCustomers" }],
                            where: {
                                compositeFilter: {
                                    op: "AND",
                                    filters: [
                                        { fieldFilter: { field: { fieldPath: "nameUpper" }, op: "GREATER_THAN_OR_EQUAL", value: { stringValue: uQ } } },
                                        { fieldFilter: { field: { fieldPath: "nameUpper" }, op: "LESS_THAN_OR_EQUAL", value: { stringValue: uQ + "\uf8ff" } } }
                                    ]
                                }
                            },
                            limit: 50
                        }
                    };

                    if (/^\d{3,10}$/.test(query)) {
                        runQueryBody = {
                            structuredQuery: {
                                from: [{ collectionId: "AccountingCustomers" }],
                                where: {
                                    fieldFilter: {
                                        field: { fieldPath: "cleanPhones" },
                                        op: "ARRAY_CONTAINS",
                                        value: { stringValue: query }
                                    }
                                },
                                limit: 30
                            }
                        };
                    }

                    var cRes = await fetch("https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents:runQuery", {
                        method: 'POST',
                        headers: Object.assign({ 'Content-Type': 'application/json' }, headers),
                        body: JSON.stringify(runQueryBody)
                    });

                    if (cRes.ok) {
                        var cData = await cRes.json();
                        var newDocs = (cData || []).map(r => r.document ? window.parseFirestoreCustomerDoc(r.document) : null).filter(Boolean);
                        if (newDocs.length > 0) {
                            var existingCodes = new Set((window._compiledCustomersList || []).map(x => (x.c || x.n || '').trim().toUpperCase()));
                            var added = false;
                            newDocs.forEach(nd => {
                                var k = (nd.c || nd.n || '').trim().toUpperCase();
                                if (!existingCodes.has(k)) {
                                    existingCodes.add(k);
                                    window._compiledCustomersList.push(nd);
                                    added = true;
                                }
                            });
                            if (added) {
                                window.populateCustomerFilterDropdowns(window._compiledCustomersList);
                                window.renderCustomerDirectoryUI();
                                if ((window.isSuperAdmin || (window.hasCRMAccess && window.hasCRMAccess())) && typeof window.syncCallerDirectoryToNative === 'function') window.syncCallerDirectoryToNative();
                            }
                        }
                    }
                } catch (e) {
                    console.warn("ERP customer cloud search error:", e);
                }
            }, 200);
        }
    }

    var filteredList = window._currentFilteredCustomers || [];

    if (filteredList.length === 0) {
        var isSearchingCloud = query.length >= 2;
        container.innerHTML = `
        <div style="text-align:center; padding:35px 20px; color:#6b7280; font-size:13px;">
          ${tokens.length > 0 ? (isSearchingCloud ? '<i class="fas fa-spinner fa-spin" style="font-size:24px; color:var(--myntra-pink); margin-bottom:8px;"></i><div>Searching cloud database for "' + escHtml(rawQuery) + '"...</div>' : '<i class="fas fa-search" style="font-size:24px; color:#d1d5db; margin-bottom:8px;"></i><div>No customers match your search criteria.</div>') : '<i class="fas fa-search" style="font-size:28px; color:#cbd5e1; margin-bottom:8px;"></i><div style="font-weight:600; color:#334155;">Type to search customer accounts</div><div style="font-size:11px; margin-top:4px; color:#94a3b8;">Enter party name, phone, city, or GST above to view reports.</div><button type="button" onclick="window.openUnifiedReportsWindow(\'m_pend\')" style="margin-top:12px; background:#be185d; color:#fff; border:none; padding:7px 14px; border-radius:8px; font-size:12px; font-weight:bold; cursor:pointer; display:inline-flex; align-items:center; gap:5px; box-shadow:0 2px 6px rgba(190,24,93,0.22);"><i class="fas fa-chart-line"></i> View Reports</button>'}
        </div>`;
        return;
    }

    var prevScroll = container.scrollTop;
    var toRender = filteredList.slice(0, window._custDirRenderedCount);
    var html = '';

    toRender.forEach((c, idx) => {
        var cardId = 'custCard_' + idx;
        if (c._isSupplier) {
            var sNameSafe = encodeURIComponent(c.n || c.c).replace(/'/g, "%27");
            var sGrpSafe = encodeURIComponent(c._supGrp || 'SUPPLIER').replace(/'/g, "%27");
            var sNameDisp = (tokens && tokens.length > 0 && typeof highlightContactMatch === 'function') ? highlightContactMatch(c.n, tokens) : escHtml(c.n);
            var sLocDisp = [c.ct, (c.st && c.st !== c.ct ? c.st : '')].filter(Boolean).map(x => (tokens && tokens.length > 0 && typeof highlightContactMatch === 'function') ? highlightContactMatch(x, tokens) : escHtml(x)).join(', ');
            var sWaPhone = (c.p && c.p.length === 10) ? ('91' + c.p) : (c.p || '');
            var sWaMsg = window.buildPartyWhatsAppGreeting(c, true);
            var st = c._stockInfo || null;
            var stockBadges = '';
            if (st && st.mCount > 0) stockBadges += `<span style="font-size:10px; font-weight:700; color:#15803d; background:#dcfce7; border:1px solid #86efac; padding:1px 6px; border-radius:4px;"><i class="fas fa-boxes"></i> Mill Stock: ${st.mCount} (${Math.round(st.pmts).toLocaleString('en-IN')}m)</span>`;
            if (st && st.jCount > 0) stockBadges += `<span style="font-size:10px; font-weight:700; color:#6d28d9; background:#ede9fe; border:1px solid #c4b5fd; padding:1px 6px; border-radius:4px;"><i class="fas fa-hourglass-half"></i> JW Stock: ${st.jCount} (${Math.round(st.bp).toLocaleString('en-IN')} pcs)</span>`;
            var openSupCmd = `window.openSupplierFromDirectory('${sNameSafe}','${sGrpSafe}')`;
            var badgeBg = (c._supGrp === 'JOBWORK') ? '#ede9fe' : '#e0f2fe';
            var badgeCol = (c._supGrp === 'JOBWORK') ? '#6d28d9' : '#0369a1';
            var supBalVal = Number(c.b) || 0;
            var supBalHtml = (supBalVal > 0)
                ? `<span style="font-size:11px; font-weight:800; color:${c.d === 'Dr' ? '#dc2626' : '#0369a1'}; background:${c.d === 'Dr' ? '#fef2f2' : '#f0f9ff'}; border:1px solid ${c.d === 'Dr' ? '#fecaca' : '#bae6fd'}; padding:2px 6px; border-radius:6px; white-space:nowrap;">₹ ${Math.round(supBalVal).toLocaleString('en-IN')} ${escHtml(c.d || '')}</span>`
                : '';
            html += `
            <div id="${cardId}" style="border:1px solid ${st && st.hasStock ? '#86efac' : '#e2e8f0'}; border-radius:10px; background:${st && st.hasStock ? '#f0fdf4' : '#f8fafc'}; padding:12px; display:flex; flex-direction:column; gap:8px;">
              <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px; cursor:pointer;" onclick="${openSupCmd}">
                <div style="flex:1;">
                  <div style="font-weight:bold; font-size:14px; color:#0f172a; line-height:1.3;">${sNameDisp}</div>
                  <div style="display:flex; align-items:center; gap:6px; margin-top:4px; flex-wrap:wrap;">
                    <span style="font-size:10px; font-weight:700; color:${badgeCol}; background:${badgeBg}; padding:1px 6px; border-radius:4px;">${escHtml(c._supGrp || 'SUPPLIER')}</span>
                    ${stockBadges}
                    ${sLocDisp ? `<span style="font-size:11px; color:#64748b;"><i class="fas fa-map-marker-alt" style="color:#ef4444; font-size:10px;"></i> ${sLocDisp}</span>` : ''}
                    ${c.ag ? `<span style="font-size:10px; font-weight:600; color:#475569; background:#fff; padding:1px 5px; border-radius:3px;"><i class="fas fa-user-tie"></i> ${escHtml(c.ag)}</span>` : ''}
                    ${c.g ? `<span style="font-size:10px; font-weight:600; color:#0369a1; background:#e0f2fe; padding:1px 5px; border-radius:3px;">GST: ${escHtml(c.g)}</span>` : ''}
                  </div>
                </div>
                <div style="display:flex; flex-direction:column; align-items:flex-end; gap:4px;">
                  ${supBalHtml}
                  <button type="button" onclick="event.stopPropagation(); ${openSupCmd}"
                    style="background:${badgeCol}; color:#fff; border:none; padding:4px 10px; border-radius:6px; font-size:11px; font-weight:bold; cursor:pointer; white-space:nowrap;">
                    <i class="fas fa-chart-line"></i> Reports
                  </button>
                </div>
              </div>
              <div style="display:flex; justify-content:space-between; align-items:center; padding-top:6px; border-top:1px dashed #cbd5e1; flex-wrap:wrap; gap:6px;">
                <div style="display:flex; gap:6px;">
                  ${c.p ? `
                    <a href="https://wa.me/${sWaPhone}?text=${encodeURIComponent(sWaMsg)}" target="_blank" style="display:inline-flex; align-items:center; gap:4px; background:#25d366; color:#fff; padding:4px 8px; border-radius:6px; font-size:11px; font-weight:bold; text-decoration:none;"><i class="fab fa-whatsapp"></i> WhatsApp</a>
                    <a href="tel:${escHtml(c.p)}" onclick="event.stopPropagation();" style="display:inline-flex; align-items:center; gap:4px; background:#fff; color:#374151; padding:4px 8px; border-radius:6px; font-size:11px; font-weight:600; border:1px solid #cbd5e1; text-decoration:none;"><i class="fas fa-phone-alt" style="color:#2563eb; font-size:10px;"></i> ${escHtml(c.p)}</a>
                    ${(c.cleanPhones && c.cleanPhones.length > 1) ? `<span style="font-size:10px; color:#64748b; align-self:center;">+${c.cleanPhones.length - 1} more</span>` : ''}
                  ` : `<span style="font-size:11px; color:#94a3b8; font-style:italic;">No phone</span>`}
                </div>
                <button type="button" onclick="event.stopPropagation(); ${openSupCmd}" style="background:#0284c7; color:#fff; border:none; padding:4px 10px; border-radius:6px; font-size:11px; font-weight:bold; cursor:pointer;">View Reports <i class="fas fa-chevron-right" style="font-size:9px;"></i></button>
              </div>
            </div>`;
            return;
        }

        var cardId = 'custCard_' + idx;

        var waMsg = window.buildPartyWhatsAppGreeting(c, false);
        var waPhone = (c.p && c.p.length === 10) ? ('91' + c.p) : (c.p || '');

        var codeSafe = encodeURIComponent(c.c).replace(/'/g, "%27");
        var nameSafe = encodeURIComponent(c.n || c.c).replace(/'/g, "%27");
        var ctSafe = encodeURIComponent(c.ct || '').replace(/'/g, "%27");
        var agSafe = encodeURIComponent(c.ag || '').replace(/'/g, "%27");
        var nameDisplay = (tokens && tokens.length > 0 && typeof highlightContactMatch === 'function') ? highlightContactMatch(c.n, tokens) : escHtml(c.n);
        var locDisplay = [c.ct, (c.st && c.st !== c.ct ? c.st : '')].filter(Boolean).map(x => (tokens && tokens.length > 0 && typeof highlightContactMatch === 'function') ? highlightContactMatch(x, tokens) : escHtml(x)).join(', ');

        var isCardAgent = window.isAgentAccount(c);
        var sisterCount = 0;
        var pList = Array.isArray(c.cleanPhones) && c.cleanPhones.length ? c.cleanPhones : (Array.isArray(c.phones) && c.phones.length ? c.phones : (c.p ? [c.p] : []));
        var p10Set = new Set(pList.map(function (num) { return String(num || '').replace(/\D/g, '').slice(-10); }).filter(function (x) { return x.length === 10; }));
        if (p10Set.size > 0) {
            var sisters = (window._compiledCustomersList || []).filter(function (x) {
                if (isCardAgent !== window.isAgentAccount(x)) return false;
                var rawL = Array.isArray(x.cleanPhones) && x.cleanPhones.length ? x.cleanPhones : (Array.isArray(x.phones) && x.phones.length ? x.phones : (x.p ? [x.p] : []));
                return rawL.some(function (num) { return p10Set.has(String(num || '').replace(/\D/g, '').slice(-10)); });
            });
            if (sisters.length > 1) sisterCount = sisters.length;
        }

        html += `
        <div id="${cardId}" style="border:1px solid #e5e7eb; border-radius:10px; background:#fff; padding:12px; display:flex; flex-direction:column; gap:8px; box-shadow:0 1px 3px rgba(0,0,0,0.03);">
          
          <!-- Top Row: Name, Station, Agent & View Action (NO BALANCE SHOWN) -->
          <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px; cursor:pointer;" onclick="window.openCustomerReportsModal(decodeURIComponent('${codeSafe}'))">
            <div style="flex:1;">
              <div style="font-weight:bold; font-size:14px; color:var(--text-main); line-height:1.3;">
                ${nameDisplay}
              </div>
              <div style="display:flex; align-items:center; gap:6px; margin-top:3px; flex-wrap:wrap;">
                ${c._isSelectedMainPage ? `<span style="font-size:10px; font-weight:700; color:#be185d; background:#fdf2f8; border:1px solid #fbcfe8; padding:1px 6px; border-radius:3px;"><i class="fas fa-check-circle"></i> Selected on Main Page</span>` : ''}
                ${sisterCount > 1 ? `<span style="font-size:10px; font-weight:700; color:#7c3aed; background:#ede9fe; border:1px solid #ddd6fe; padding:1px 6px; border-radius:3px;"><i class="fas fa-layer-group"></i> ${sisterCount} Merged</span>` : ''}
                ${locDisplay ? `<span style="font-size:11px; color:#64748b;"><i class="fas fa-map-marker-alt" style="color:#ef4444; font-size:10px;"></i> ${locDisplay}</span>` : ''}
                ${c.ag ? `<span style="font-size:10px; font-weight:600; color:#475569; background:#f1f5f9; padding:1px 5px; border-radius:3px;"><i class="fas fa-user-tie"></i> ${escHtml(c.ag)}</span>` : ''}
                ${c.g ? `<span style="font-size:10px; font-weight:600; color:#0369a1; background:#e0f2fe; padding:1px 5px; border-radius:3px;">GST: ${escHtml(c.g)}</span>` : ''}
                ${c.pb > 0 ? `<span style="font-size:10px; font-weight:700; color:#be185d; background:#fdf2f8; border:1px solid #fbcfe8; padding:1px 5px; border-radius:3px;"><i class="fas fa-file-invoice"></i> ${c.pb} Due</span>` : ''}
              </div>
            </div>
            <div style="text-align:right;">
              <div style="display:inline-flex; align-items:center; gap:4px; font-size:11px; font-weight:bold; color:var(--myntra-pink); background:#fdf2f8; border:1px solid #fbcfe8; padding:3px 8px; border-radius:6px;">
                <i class="fas fa-chart-line"></i> ${sisterCount > 1 ? 'Merged (' + sisterCount + ')' : 'View'}
              </div>
            </div>
          </div>

          ${c.a ? `<div style="font-size:11px; color:#64748b; line-height:1.3;">${escHtml(c.a)}</div>` : ''}

          <!-- History Indicators & Action Buttons -->
          <div style="display:flex; justify-content:space-between; align-items:center; padding-top:6px; border-top:1px dashed #f1f5f9; margin-top:2px; flex-wrap:wrap; gap:6px;">
            <div style="display:flex; gap:6px;">
              ${c.p ? `
                <a href="https://wa.me/${waPhone}?text=${encodeURIComponent(waMsg)}" target="_blank"
                   style="display:inline-flex; align-items:center; gap:4px; background:#25d366; color:#fff; padding:4px 8px; border-radius:6px; font-size:11px; font-weight:bold; text-decoration:none;">
                  <i class="fab fa-whatsapp"></i> WhatsApp
                </a>
                <button type="button" onclick="event.stopPropagation(); window.startCRMCall(decodeURIComponent('${codeSafe}'), decodeURIComponent('${nameSafe}'), '${c.p}', decodeURIComponent('${ctSafe}'), decodeURIComponent('${agSafe}'), ${c.b || 0}, '${c.d || ''}')"
                   style="display:inline-flex; align-items:center; gap:4px; background:#f3f4f6; color:#374151; padding:4px 8px; border-radius:6px; font-size:11px; font-weight:600; border:1px solid #e5e7eb; cursor:pointer;">
                  <i class="fas fa-phone-alt" style="color:#2563eb; font-size:10px;"></i> Call
                </button>
                ${(Array.isArray(c.cleanPhones) && c.cleanPhones.length > 1) ? `
                <span style="font-size:10px; color:#64748b; background:#f8fafc; border:1px solid #e2e8f0; border-radius:4px; padding:2px 5px; align-self:center;" title="${escHtml(c.cleanPhones.join(', '))}">
                  +${c.cleanPhones.length - 1} more
                </span>` : ''}
              ` : `<span style="font-size:11px; color:#9ca3af; font-style:italic;">No phone</span>`}
              <button type="button" onclick="event.stopPropagation(); window.openAddEditPartyContactModal(decodeURIComponent('${codeSafe}'))" style="display:inline-flex; align-items:center; gap:3px; background:#f1f5f9; color:#475569; padding:4px 8px; border-radius:6px; font-size:11px; font-weight:600; border:1px solid #cbd5e1; cursor:pointer;" title="Edit Contact"><i class="fas fa-edit" style="color:#64748b; font-size:10px;"></i> Edit</button>
            </div>

            <!-- Prominent Take Order & View Reports Buttons -->
            <div style="display:inline-flex; align-items:center; gap:6px;">
              <button type="button" onclick="event.stopPropagation(); window.startOrderFromDirectory(decodeURIComponent('${codeSafe}'))"
                style="background:#059669; color:#fff; border:none; padding:4px 9px; border-radius:6px; font-size:11px; font-weight:bold; cursor:pointer; display:inline-flex; align-items:center; gap:4px;" title="Take Order for this customer">
                <i class="fas fa-cart-plus"></i> Take Order
              </button>
              <button type="button" onclick="window.openCustomerReportsModal(decodeURIComponent('${codeSafe}'))"
                style="background:var(--myntra-pink); color:#fff; border:none; padding:4px 10px; border-radius:6px; font-size:11px; font-weight:bold; cursor:pointer; display:inline-flex; align-items:center; gap:5px;">
                <i class="fas fa-chart-line"></i> ${sisterCount > 1 ? 'Merged Reports (' + sisterCount + ')' : 'View Reports'} <i class="fas fa-chevron-right" style="font-size:9px;"></i>
              </button>
            </div>
          </div>

        </div>`;
    });

    if (tokens.length === 0 && filteredList.length === 1 && filteredList[0]._isSelectedMainPage) {
        html += `
        <div style="text-align:center; padding:18px 10px; color:#64748b; font-size:12px;">
          <i class="fas fa-search" style="font-size:16px; margin-bottom:4px; color:#cbd5e1;"></i>
          <div>Showing party selected on main page. Type above to search all accounts.</div>
        </div>`;
    } else if (window._custDirRenderedCount < filteredList.length) {
        html += `
        <div style="text-align:center; padding:12px; color:#64748b; font-size:12px; font-weight:600;">
          Showing ${toRender.length} of ${filteredList.length.toLocaleString('en-IN')} accounts (scroll down for more)
        </div>`;
    }

    container.innerHTML = html;
    if (isAppend) {
        container.scrollTop = prevScroll;
    }

    function collapseHubHeader() {
        if (window._isHubCollapsed) return;
        window._isHubCollapsed = true;
        var col = document.getElementById('custHubCollapsibleHeader');
        var bar = document.getElementById('custHubTabBar');
        var mini = document.getElementById('custHubCollapsedMiniBar');
        if (col) {
            col.style.maxHeight = '0px';
            col.style.opacity = '0';
            col.style.marginBottom = '0px';
            col.style.pointerEvents = 'none';
        }
        if (bar) {
            bar.style.maxHeight = '0px';
            bar.style.opacity = '0';
            bar.style.pointerEvents = 'none';
        }
        if (mini) mini.style.display = 'flex';
    }

    container.onpointerdown = function () {
        if (!window._isHubCollapsed && container.scrollTop > 5) {
            collapseHubHeader();
        }
    };

    container.onscroll = function () {
        var st = container.scrollTop;
        if (!window._isHubCollapsed && st > 5) {
            collapseHubHeader();
        }

        if (container.scrollTop + container.clientHeight >= container.scrollHeight - 100) {
            if (window._custDirRenderedCount < (window._currentFilteredCustomers || []).length) {
                window._custDirRenderedCount += 40;
                window.renderCustomerDirectoryUI(true);
            }
        }
    };
};

window.expandCustHubHeader = function () {
    window._isHubCollapsed = false;
    var col = document.getElementById('custHubCollapsibleHeader');
    var bar = document.getElementById('custHubTabBar');
    var mini = document.getElementById('custHubCollapsedMiniBar');
    if (col) {
        col.style.maxHeight = '500px';
        col.style.opacity = '1';
        col.style.marginBottom = '';
        col.style.pointerEvents = 'auto';
    }
    if (bar) {
        bar.style.maxHeight = '50px';
        bar.style.opacity = '1';
        bar.style.pointerEvents = 'auto';
    }
    if (mini) mini.style.display = 'none';
};

window.showMoreCustDirCards = function () {
    window._custDirRenderLimit = (window._custDirRenderLimit || 60) + 60;
    window.renderCustomerDirectoryUI(true);
};

window.startOrderFromDirectory = function (partyCode) {
    if (!partyCode) return;
    var list = window._compiledCustomersList || [];
    var cust = list.find(c => c.c === partyCode || c.n === partyCode) || (window._customerDirectoryMaster || []).find(c => c.c === partyCode || c.n === partyCode);
    if (!cust) {
        cust = { c: partyCode, n: partyCode };
    }
    if (typeof window.startOrderOnBehalf === 'function') {
        window.startOrderOnBehalf(cust);
    } else if (typeof window.selectPartyForOrder === 'function') {
        window.selectPartyForOrder(cust);
        var wsM = document.getElementById('customerWorkspaceModal');
        if (wsM) wsM.style.display = 'none';
        var dirM = document.getElementById('customerDirectoryModal');
        if (dirM) dirM.style.display = 'none';
        if (typeof closeModals === 'function') closeModals(true);
    }
};

// ==========================================
// 📊 CUSTOMER DETAILED REPORTS CONTROLLER
// (Ledger, Sales Item Wise, Transport Receipt, Outstanding)
// ==========================================

window.getAgentKeywords = function (myCd) {
    var kws = [];
    if (!myCd) return kws;
    if (myCd.name) kws.push(String(myCd.name).trim().toUpperCase());
    if (myCd.linkedAccountName) kws.push(String(myCd.linkedAccountName).trim().toUpperCase());
    if (myCd.accountCode) kws.push(String(myCd.accountCode).trim().toUpperCase());
    if (myCd.linkedAccount) kws.push(String(myCd.linkedAccount).trim().toUpperCase());
    if (Array.isArray(myCd.matchedAccounts)) {
        myCd.matchedAccounts.forEach(function (m) {
            if (m.name || m.n) kws.push(String(m.name || m.n).trim().toUpperCase());
            if (m.code || m.c) kws.push(String(m.code || m.c).trim().toUpperCase());
        });
    }
    return Array.from(new Set(kws.filter(Boolean)));
};

window.customerMatchesAgent = function (c, agentKeywords) {
    if (!c || !agentKeywords || agentKeywords.length === 0) return false;
    var cAgent = String(c.ag || c.agent || '').trim().toUpperCase();
    if (cAgent && agentKeywords.some(function (kw) { return cAgent.includes(kw) || kw.includes(cAgent); })) return true;
    var agList = Array.isArray(c.agList) ? c.agList : (Array.isArray(c.agents) ? c.agents : []);
    return agList.some(function (a) {
        var aUpper = String(a || '').trim().toUpperCase();
        return aUpper && agentKeywords.some(function (kw) { return aUpper.includes(kw) || kw.includes(aUpper); });
    });
};

window.hydrateSelfServiceMatchedAccounts = async function (myCd, p10) {
    if (!myCd || !p10 || p10.length !== 10) return myCd;
    if (!window._selfPhoneDirRefreshed) window._selfPhoneDirRefreshed = {};
    if (!window._selfPhoneDirRefreshed[p10] && typeof window.findAccountsByPhone === 'function') {
        window._selfPhoneDirRefreshed[p10] = true;
        try {
            var pdMatches = await window.findAccountsByPhone(p10);
            if (Array.isArray(pdMatches) && pdMatches.length > 0) {
                var existing = Array.isArray(myCd.matchedAccounts) ? myCd.matchedAccounts : [];
                var seen = new Set(existing.map(function (m) { return String((m && (m.code || m.c)) || '').trim().toUpperCase(); }).filter(Boolean));
                var merged = existing.slice();
                pdMatches.forEach(function (pm) {
                    var pmCode = String((pm && (pm.code || pm.c)) || '').trim().toUpperCase();
                    if (pmCode && !seen.has(pmCode)) {
                        seen.add(pmCode);
                        merged.push(pm);
                    }
                });
                if (merged.length > existing.length) {
                    myCd.matchedAccounts = merged;
                    try { localStorage.setItem('dsCustomerDetails', JSON.stringify(myCd)); } catch (e) { }
                }
            }
        } catch (e) { }
    }
    return myCd;
};

window.buildSelfServiceCustomerSisters = function (myCd, p10) {
    var list = window._compiledCustomersList || [];
    var custSisters = list.filter(function (x) {
        if (window.isAgentAccount(x)) return false;
        var rawList = Array.isArray(x.cleanPhones) && x.cleanPhones.length ? x.cleanPhones : (Array.isArray(x.phones) && x.phones.length ? x.phones : (x.p || x.phone ? [x.p || x.phone] : []));
        return rawList.some(function (num) { return String(num || '').replace(/\D/g, '').slice(-10) === p10; });
    });
    var seenCustCodes = new Set(custSisters.map(function (s) { return String(s.c || s.code || '').trim().toUpperCase(); }).filter(Boolean));
    function addSelfSister(m) {
        if (!m || window.isAgentAccount(m)) return;
        var mCode = m.code || m.c || m.name || m.n;
        if (!mCode) return;
        var mc = String(mCode).trim().toUpperCase();
        if (seenCustCodes.has(mc)) return;
        seenCustCodes.add(mc);
        var scDoc = window.sanitizeDocId ? window.sanitizeDocId(mCode) : mc.replace(/[\/\.\s]/g, '_');
        var cached = window._selfAccountingCustomersCache && window._selfAccountingCustomersCache[scDoc];
        custSisters.push(cached ? Object.assign({}, cached) : {
            c: m.code || m.c || mCode,
            n: m.name || m.n || mCode,
            ct: m.station || m.ct || '',
            st: m.state || m.st || '',
            ag: m.agent || m.ag || '',
            g: m.gst || m.g || '',
            p: (myCd && myCd.phone) || '',
            b: (m.b !== undefined ? m.b : undefined),
            d: m.d || '',
            role: m.role || 'customer'
        });
    }
    if (myCd && myCd.linkedAccount) {
        addSelfSister({ code: myCd.linkedAccount, name: myCd.linkedAccountName || myCd.name || myCd.linkedAccount, station: myCd.station, state: myCd.state, agent: myCd.agent, gst: myCd.gst, role: myCd.role || 'customer' });
    }
    if (myCd && Array.isArray(myCd.matchedAccounts)) {
        myCd.matchedAccounts.forEach(addSelfSister);
    }
    return custSisters;
};

window.openMyReportsSelfService = async function () {
    var myCd = {};
    try { myCd = JSON.parse(localStorage.getItem('dsCustomerDetails') || '{}'); } catch (e) { }

    if (!window.hasCRMAccess()) {
        if ((myCd.isApproved !== true && myCd.approvalStatus !== 'approved') || !myCd.linkedAccount) {
            if (typeof window.syncMyLivePricingTier === 'function') {
                await window.syncMyLivePricingTier();
                try { myCd = JSON.parse(localStorage.getItem('dsCustomerDetails') || '{}'); } catch (e) { }
            }
        }
        if (myCd.isApproved !== true && myCd.approvalStatus !== 'approved') {
            var btnTop = document.getElementById('btnTopMyReports');
            if (btnTop) btnTop.style.display = 'none';
            var menuRep = document.getElementById('menuMyReports');
            if (menuRep) menuRep.style.display = 'none';
            alert("Your account is pending admin approval.");
            return;
        }
        if (typeof window.updateLivePresence === 'function') {
            window.updateLivePresence('reports', true, 'Viewing Reports');
        }
    }

    var isAgentUser = Boolean(myCd.role === 'agent' || myCd.isAgent || (myCd.linkedAccount && String(myCd.linkedAccount).startsWith('AG')));
    var list = window._compiledCustomersList || [];
    var p10 = String(myCd.phone || '').replace(/\D/g, '').slice(-10);

    if (isAgentUser) {
        if (p10.length === 10) {
            if (!window._agentCustomersList || !window._agentCustomersList.length) {
                var cachedAgStr = '';
                try { cachedAgStr = localStorage.getItem('dsAgentCustomers_' + p10) || ''; } catch (e) { }
                if (cachedAgStr) {
                    try { window._agentCustomersList = JSON.parse(cachedAgStr); } catch (e) { }
                }
            }
            if (window._selfAgentDirLoadedPhone !== p10 || !window._agentCustomersList || !window._agentCustomersList.length) {
                try {
                    var tok = await getCachedAuthToken(false);
                    var hdrs = tok ? { 'Authorization': 'Bearer ' + tok } : {};
                    var pdUrl = "https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/AgentDirectories/" + p10;
                    var pdRes = await (window.fetchWithRetry ? window.fetchWithRetry(pdUrl, { headers: hdrs }, 1) : fetch(pdUrl, { headers: hdrs }));
                    if (pdRes && pdRes.ok) {
                        window._selfAgentDirLoadedPhone = p10;
                        var pdDoc = await pdRes.json();
                        if (pdDoc && pdDoc.fields && pdDoc.fields.agentCustomersJson && pdDoc.fields.agentCustomersJson.stringValue) {
                            window._agentCustomersList = JSON.parse(pdDoc.fields.agentCustomersJson.stringValue);
                            try { localStorage.setItem('dsAgentCustomers_' + p10, pdDoc.fields.agentCustomersJson.stringValue); } catch (e) { }
                        }
                    } else if (pdRes && pdRes.status !== 404 && typeof window.logAppError === 'function') {
                        window.logAppError('AgentDirectory Fetch Error', 'Reports HTTP ' + pdRes.status + ' for ' + p10);
                    }
                } catch (e) {
                    if (typeof window.logAppError === 'function') window.logAppError('AgentDirectory Fetch Error', 'Reports net error: ' + (e && e.message ? e.message : String(e)));
                }
            }
        }
        // Agent user: strictly merge agent sister accounts, NEVER show customer accounts or customer reports
        var agentSisters = list.filter(function (x) {
            if (!window.isAgentAccount(x)) return false;
            var rawList = Array.isArray(x.cleanPhones) && x.cleanPhones.length ? x.cleanPhones : (Array.isArray(x.phones) && x.phones.length ? x.phones : (x.p || x.phone ? [x.p || x.phone] : []));
            return rawList.some(function (num) { return String(num || '').replace(/\D/g, '').slice(-10) === p10; });
        });
        var targetCode = myCd.linkedAccount || (agentSisters[0] && (agentSisters[0].c || agentSisters[0].code));
        if (!targetCode && myCd.matchedAccounts && myCd.matchedAccounts.length > 0) {
            var firstAg = myCd.matchedAccounts.find(m => window.isAgentAccount(m));
            if (firstAg) targetCode = firstAg.code || firstAg.c;
        }
        if (targetCode) {
            window.openCustomerReportsModal(targetCode, false, agentSisters.length > 1 ? agentSisters : null);
            return;
        }
    } else {
        // Customer user: strictly show merged customer accounts, NEVER show agent reports
        myCd = await window.hydrateSelfServiceMatchedAccounts(myCd, p10);
        var custSisters = window.buildSelfServiceCustomerSisters(myCd, p10);
        var targetCode = myCd.linkedAccount || (custSisters[0] && (custSisters[0].c || custSisters[0].code));
        if (!targetCode && myCd.matchedAccounts && myCd.matchedAccounts.length > 0) {
            var firstCust = myCd.matchedAccounts.find(m => !window.isAgentAccount(m));
            if (firstCust) targetCode = firstCust.code || firstCust.c;
        }
        if (targetCode) {
            window.openCustomerReportsModal(targetCode, false, custSisters.length > 1 ? custSisters : null);
            return;
        }
    }

    if (!targetCode) {
        alert("Your account is pending admin linking. Please contact Durga Sarees support or wait for approval.");
        return;
    }
    window.openCustomerReportsModal(targetCode, false);
};

window.switchCustomerReportsAccount = function (newCode) {
    if (newCode) {
        window.openCustomerReportsModal(newCode, false, null, window._activeCustomerReportTab);
    }
};

window.fetchPartyCRMLogs = async function (cust, forceRefresh) {
    if (!window.hasCRMAccess || !window.hasCRMAccess()) return { allLogs: [], latestField: null };
    if (!cust) return { allLogs: [], latestField: null };
    try {
        window._partyCrmCache = window._partyCrmCache || {};
        window._partyCrmInFlight = window._partyCrmInFlight || {};
        var sisCount = (window._currentReportingSisterAccounts && Array.isArray(window._currentReportingSisterAccounts)) ? window._currentReportingSisterAccounts.length : 0;
        var cacheKey = String(cust.c || cust.n || cust.p || '').trim().toUpperCase() + '|s' + sisCount;

        if (!forceRefresh && cacheKey && window._partyCrmCache[cacheKey] && (Date.now() - window._partyCrmCache[cacheKey].ts < 120000)) {
            return window._partyCrmCache[cacheKey].val;
        }
        if (!forceRefresh && cacheKey && window._partyCrmInFlight[cacheKey]) {
            return await window._partyCrmInFlight[cacheKey];
        }

        var loaderPromise = (async function () {
            var token = await getCachedAuthToken(false);
            var headers = token ? { 'Authorization': 'Bearer ' + token } : {};

            var candidateKeys = new Set();
            var addKey = function (v, isPhoneOnly) {
                if (!v) return;
                var s = String(v).trim();
                if (!s) return;
                if (!isPhoneOnly) {
                    if (window.sanitizeDocId) candidateKeys.add(window.sanitizeDocId(s));
                    candidateKeys.add(s.replace(/[\/\.#\?\[\]\s]/g, '_'));
                    var enc = encodeURIComponent(s);
                    if (enc !== s) candidateKeys.add(enc);
                }
                var p10 = s.replace(/\D/g, '').slice(-10);
                if (p10.length === 10) {
                    candidateKeys.add(p10);
                    candidateKeys.add('91' + p10);
                    candidateKeys.add('+91' + p10);
                }
            };

            addKey(cust.c);
            addKey(cust.n);
            addKey(cust.p, true);
            (cust.cleanPhones || []).forEach(function (ph) { addKey(ph, true); });
            (cust.phones || []).forEach(function (ph) { addKey(ph, true); });

            if (window._currentReportingSisterAccounts && Array.isArray(window._currentReportingSisterAccounts)) {
                window._currentReportingSisterAccounts.forEach(function (s) {
                    addKey(s.c || s.code);
                    addKey(s.n || s.name);
                    addKey(s.p || s.phone, true);
                    (s.cleanPhones || []).forEach(function (ph) { addKey(ph, true); });
                });
            }

            var keyList = Array.from(candidateKeys).filter(Boolean);
            var fetchPromises = keyList.map(function (k) {
                return fetch("https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/PartyCRM/" + k, { headers: headers })
                    .then(function (r) { return r && r.ok ? r.json() : null; })
                    .catch(function () { return null; });
            });

            var results = await Promise.all(fetchPromises);
            var validDocs = results.filter(function (d) { return d && d.fields; });

            var allLogs = [];
            var seenLogIds = new Set();
            var latestField = null;

            validDocs.forEach(function (doc) {
                var f = doc.fields;
                if (!latestField && (f.lastNote || f.lastDisposition || f.lastCallAt)) {
                    latestField = f;
                }
                if (f.recentLogsJson && f.recentLogsJson.stringValue) {
                    try {
                        var parsed = JSON.parse(f.recentLogsJson.stringValue);
                        if (Array.isArray(parsed)) {
                            parsed.forEach(function (log) {
                                var logKey = log.id || (String(log.createdAt || '') + '_' + String(log.note || ''));
                                if (!seenLogIds.has(logKey)) {
                                    seenLogIds.add(logKey);
                                    allLogs.push(log);
                                }
                            });
                        }
                    } catch (e) { }
                }
                if (allLogs.length === 0 && (f.lastNote || f.lastDisposition)) {
                    var singleKey = (f.lastCallAt ? f.lastCallAt.timestampValue : '') + '_' + (f.lastNote ? f.lastNote.stringValue : '');
                    if (!seenLogIds.has(singleKey)) {
                        seenLogIds.add(singleKey);
                        allLogs.push({
                            disposition: f.lastDisposition ? f.lastDisposition.stringValue : '',
                            note: f.lastNote ? f.lastNote.stringValue : '',
                            promisedAmount: f.promisedAmount ? (f.promisedAmount.doubleValue || f.promisedAmount.integerValue || 0) : 0,
                            promisedDate: f.promisedDate ? f.promisedDate.stringValue : '',
                            staffName: f.lastStaffName ? f.lastStaffName.stringValue : '',
                            createdAt: f.lastCallAt ? (f.lastCallAt.timestampValue || f.lastCallAt.stringValue) : ''
                        });
                    }
                }
            });

            allLogs.sort(function (a, b) {
                return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
            });

            var finalRes = {
                allLogs: allLogs, latestField: latestField || (allLogs[0] ? {
                    lastDisposition: { stringValue: allLogs[0].disposition || '' },
                    lastNote: { stringValue: allLogs[0].note || '' },
                    promisedAmount: { doubleValue: allLogs[0].promisedAmount || 0 },
                    promisedDate: { stringValue: allLogs[0].promisedDate || '' },
                    lastCallAt: { timestampValue: allLogs[0].createdAt || '' }
                } : null)
            };
            if (cacheKey) window._partyCrmCache[cacheKey] = { ts: Date.now(), val: finalRes };
            return finalRes;
        })();

        if (cacheKey) window._partyCrmInFlight[cacheKey] = loaderPromise;
        try {
            return await loaderPromise;
        } finally {
            if (cacheKey) delete window._partyCrmInFlight[cacheKey];
        }
    } catch (e) {
        return { allLogs: [], latestField: null };
    }
};

window.toggleCustRepCrmTalk = function (e, focusMic) {
    if (e && e.stopPropagation) e.stopPropagation();
    var bar = document.getElementById('custRepQuickCRMBar');
    if (!bar) return;
    var isHidden = (bar.style.display === 'none' || !bar.style.display);
    var nextOpen = Boolean(focusMic || isHidden);
    bar.style.display = nextOpen ? 'flex' : 'none';
    var fuInline = document.getElementById('custRepFollowUpExpanded');
    if (fuInline) fuInline.style.display = nextOpen ? 'inline-flex' : 'none';
    var snipEl = document.getElementById('custRepSnippetText');
    if (snipEl) {
        snipEl.style.whiteSpace = nextOpen ? 'normal' : 'nowrap';
        snipEl.style.overflow = nextOpen ? 'visible' : 'hidden';
        snipEl.style.textOverflow = nextOpen ? 'clip' : 'ellipsis';
    }
    if (bar.style.display === 'flex') {
        var inp = document.getElementById('custRepQuickNote');
        if (focusMic && typeof window.toggleQuickNoteSpeech === 'function') {
            window.toggleQuickNoteSpeech();
        } else if (inp) {
            try { inp.focus(); } catch (err) { }
        }
    }
};

window.loadCustRepLastTalkBanner = async function (partyCode) {
    var lastTalkBanner = document.getElementById('custRepLastTalkBanner');
    if (!lastTalkBanner) return;
    try {
        var cust = window._currentReportingCustomer || { c: partyCode };
        var res = await window.fetchPartyCRMLogs(cust);
        var allLogs = res.allLogs || [];
        var f = res.latestField;
        if (f && (f.lastNote || f.lastDisposition || f.lastCallAt || f.nextFollowUpDate || allLogs.length > 0)) {
            var disp = f.lastDisposition ? f.lastDisposition.stringValue : (allLogs[0] ? allLogs[0].disposition : '');
            var note = f.lastNote ? f.lastNote.stringValue : (allLogs[0] ? allLogs[0].note : '');
            var followUpDate = (f.nextFollowUpDate ? f.nextFollowUpDate.stringValue : '') || (allLogs[0] ? (allLogs[0].followUpDate || allLogs[0].nextFollowUpDate || '') : '');
            var promised = f.promisedAmount ? (f.promisedAmount.doubleValue || f.promisedAmount.stringValue || f.promisedAmount.integerValue || '') : (allLogs[0] ? allLogs[0].promisedAmount : '');
            var promisedDate = f.promisedDate ? f.promisedDate.stringValue : (allLogs[0] ? allLogs[0].promisedDate : '');
            var callTime = f.lastCallAt ? new Date(f.lastCallAt.timestampValue || f.lastCallAt.stringValue).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : (allLogs[0] && allLogs[0].createdAt ? new Date(allLogs[0].createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Recent');

            var snippetTxt = String(note || 'Call discussion').replace(/\s+/g, ' ').trim();
            lastTalkBanner.innerHTML = `
                <div onclick="window.toggleCustRepCrmTalk(event)" title="Tap to expand CRM talk & follow-up" style="display:flex; justify-content:space-between; align-items:center; gap:5px; overflow:hidden; cursor:pointer;">
                    <div style="display:flex; align-items:center; gap:4px; min-width:0; flex:1; overflow:hidden;">
                        <span style="font-weight:700; color:#0369a1; flex-shrink:0;"><i class="fas fa-comments"></i> ${escHtml(callTime || 'Last')}:</span>
                        ${disp ? `<span style="background:#e0f2fe; color:#0369a1; padding:0 4px; border-radius:3px; font-weight:700; font-size:9.5px; flex-shrink:0;">${escHtml(disp)}</span>` : ''}
                        <span id="custRepSnippetText" style="color:#334155; font-size:10.5px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; flex:1; min-width:0;">${escHtml(snippetTxt)}</span>
                    </div>
                    <div style="display:flex; align-items:center; gap:4px; flex-shrink:0;">
                        ${followUpDate ? `<span id="custRepFollowUpExpanded" style="display:none; background:#fef3c7; color:#92400e; padding:0 4px; border-radius:3px; font-weight:700; font-size:9px;"><i class="fas fa-calendar-check"></i> ${escHtml(followUpDate)}</span>` : ''}
                        ${allLogs.length > 1 ? `<button type="button" onclick="event.stopPropagation(); var el=document.getElementById('rep_all_crm_history'); if(el){el.style.display=el.style.display==='none'?'flex':'none';}" style="background:#e0f2fe; border:1px solid #bae6fd; color:#0369a1; padding:0 5px; border-radius:4px; font-size:9.5px; font-weight:700; cursor:pointer;">All (${allLogs.length}) ▾</button>` : ''}
                        <button type="button" onclick="window.toggleCustRepCrmTalk(event, true)" title="Speak CRM Note" style="background:#fee2e2; border:1px solid #fecaca; color:#dc2626; padding:1px 6px; border-radius:4px; font-size:10px; cursor:pointer;"><i class="fas fa-microphone"></i></button>
                    </div>
                </div>
                ${promised ? `<div style="color:#15803d; font-weight:bold; font-size:9.5px; margin-top:2px;">💰 Promised: ₹ ${Number(promised).toLocaleString('en-IN')} ${promisedDate ? ('by ' + promisedDate) : ''}</div>` : ''}
                ${allLogs.length > 1 ? `
                <div id="rep_all_crm_history" style="display:none; max-height:135px; overflow-y:auto; margin-top:4px; flex-direction:column; gap:3px; border-top:1px dashed #bae6fd; padding-top:4px;">
                    ${allLogs.map(function (l) {
                var dt = l.createdAt ? new Date(l.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) + ' ' + new Date(l.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '';
                var lfu = l.followUpDate || l.nextFollowUpDate || '';
                return `
                        <div style="background:#fff; border:1px solid #e0f2fe; border-left:3px solid #0284c7; border-radius:4px; padding:3px 6px; font-size:10px;">
                            <div style="display:flex; justify-content:space-between; font-weight:600; color:#0f172a;">
                                <span>${escHtml(l.disposition || 'Note')} ${l.staffName ? `<span style="font-weight:normal; color:#64748b;">(${escHtml(l.staffName)})</span>` : ''}</span>
                                <span style="font-size:9px; color:#64748b;">${dt}</span>
                            </div>
                            ${lfu ? `<div style="color:#92400e; font-weight:bold; font-size:9px;">Follow-up: ${escHtml(lfu)}</div>` : ''}
                            ${l.note ? `<div style="color:#334155;">${escHtml(l.note)}</div>` : ''}
                        </div>`;
            }).join('')}
                </div>` : ''}
            `;
            lastTalkBanner.style.display = 'block';
            return;
        }
        lastTalkBanner.innerHTML = `
            <div onclick="window.toggleCustRepCrmTalk(event)" style="display:flex; justify-content:space-between; align-items:center; gap:6px; cursor:pointer;">
                <span style="color:#64748b; font-size:10.5px;"><i class="fas fa-comments" style="color:#0369a1;"></i> Tap to speak / log CRM talk with party...</span>
                <button type="button" onclick="window.toggleCustRepCrmTalk(event, true)" title="Speak CRM Note" style="background:#fee2e2; border:1px solid #fecaca; color:#dc2626; padding:1px 6px; border-radius:4px; font-size:10px; cursor:pointer; flex-shrink:0;"><i class="fas fa-microphone"></i></button>
            </div>`;
        lastTalkBanner.style.display = 'block';
    } catch (e) {
        lastTalkBanner.style.display = 'none';
    }
};

window.saveCustRepQuickNote = async function (disposition) {
    if (!window.hasCRMAccess || !window.hasCRMAccess()) return;
    var cust = window._currentReportingCustomer;
    if (!cust) return;

    var noteInp = document.getElementById('custRepQuickNote');
    var noteVal = noteInp ? noteInp.value.trim() : '';

    var promisedAmt = 0;
    var promisedDt = '';
    if (disposition === 'Promised to Pay') {
        var pInput = prompt("Enter promised payment amount (₹):", "25000");
        if (pInput === null) return;
        promisedAmt = parseFloat(pInput) || 0;
        var pDateInput = prompt("Enter promised payment date (DD/MM/YYYY):", new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toLocaleDateString('en-IN'));
        if (pDateInput) promisedDt = pDateInput;
    }

    if (!noteVal && disposition === 'Note') {
        noteVal = prompt("Enter call note / discussion summary:");
        if (!noteVal) return;
    }
    if (!noteVal && disposition !== 'Note') {
        noteVal = disposition + (promisedAmt ? (' - ₹ ' + promisedAmt + (promisedDt ? (' by ' + promisedDt) : '')) : '');
    }

    var msgEl = document.getElementById('custRepQuickNoteMsg');
    if (msgEl) {
        msgEl.innerText = "Saving note...";
        msgEl.style.display = 'block';
    }

    try {
        var token = await getCachedAuthToken(true);
        var headers = { 'Content-Type': 'application/json' };
        if (token) headers['Authorization'] = 'Bearer ' + token;

        var safeC = window.sanitizeDocId ? window.sanitizeDocId(cust.c) : String(cust.c || '').replace(/[\/\.\s]/g, '_');
        var nowIso = new Date().toISOString();

        var existingLogs = [];
        try {
            var gRes = await fetch("https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/PartyCRM/" + safeC, { headers: headers });
            if (gRes && gRes.ok) {
                var gd = await gRes.json();
                if (gd && gd.fields && gd.fields.recentLogsJson) {
                    existingLogs = JSON.parse(gd.fields.recentLogsJson.stringValue || '[]');
                }
            }
        } catch (e) { }

        var staffProfile = null;
        try { staffProfile = JSON.parse(localStorage.getItem('dsAdminOwnProfile') || '{}'); } catch (e) { }
        var staffName = (staffProfile && staffProfile.name) || 'Admin';

        existingLogs.unshift({
            id: 'quick_' + Date.now(),
            partyCode: cust.c || '',
            partyName: cust.n || cust.c || '',
            phone: cust.p || '',
            station: cust.ct || '',
            agent: cust.ag || '',
            staffName: staffName,
            callType: 'outgoing',
            disposition: disposition,
            note: noteVal,
            promisedAmount: promisedAmt,
            followUpDate: promisedDt,
            createdAt: nowIso
        });
        if (existingLogs.length > 25) existingLogs = existingLogs.slice(0, 25);

        var body = {
            fields: {
                partyCode: { stringValue: cust.c || '' },
                partyName: { stringValue: cust.n || '' },
                phone: { stringValue: cust.p || '' },
                station: { stringValue: cust.ct || '' },
                lastCallAt: { timestampValue: nowIso },
                lastDisposition: { stringValue: disposition },
                lastNote: { stringValue: noteVal },
                promisedAmount: { doubleValue: promisedAmt },
                promisedDate: { stringValue: promisedDt },
                status: { stringValue: disposition === 'Promised to Pay' ? 'promised' : 'contacted' },
                recentLogsJson: { stringValue: JSON.stringify(existingLogs) },
                updatedAt: { timestampValue: nowIso }
            }
        };

        await fetch("https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/PartyCRM/" + safeC + "?updateMask.fieldPaths=lastCallAt&updateMask.fieldPaths=lastDisposition&updateMask.fieldPaths=lastNote&updateMask.fieldPaths=promisedAmount&updateMask.fieldPaths=promisedDate&updateMask.fieldPaths=status&updateMask.fieldPaths=updatedAt&updateMask.fieldPaths=partyCode&updateMask.fieldPaths=partyName&updateMask.fieldPaths=phone&updateMask.fieldPaths=station&updateMask.fieldPaths=recentLogsJson", {
            method: 'PATCH',
            headers: headers,
            body: JSON.stringify(body)
        });

        if (noteInp) noteInp.value = '';
        if (msgEl) {
            msgEl.innerText = "✓ Note recorded!";
            setTimeout(() => { if (msgEl) msgEl.style.display = 'none'; }, 3000);
        }

        window._partyCrmCache = {};
        window._partyCrmInFlight = {};
        if (typeof window.loadCustRepLastTalkBanner === 'function') {
            window.loadCustRepLastTalkBanner(cust.c);
        }
        if (typeof window.syncCrmFollowUpWidget === 'function') {
            window.syncCrmFollowUpWidget();
        }
    } catch (e) {
        console.warn("Error saving quick note:", e);
        if (msgEl) {
            msgEl.innerText = "Error saving note";
        }
    }
};

window.handleCustRepPhoneAction = function (actionType) {
    if (!window.hasCRMAccess || !window.hasCRMAccess()) return;
    var cust = window._currentReportingCustomer;
    if (!cust || cust.c === 'ALL') return;
    var cleanNums = [];
    if (typeof window.getPartyAllMasterPhones === 'function') {
        cleanNums = window.getPartyAllMasterPhones(cust.c || cust.n || '').phones;
    }
    var rawList = Array.isArray(cust.cleanPhones) && cust.cleanPhones.length ? cust.cleanPhones : (Array.isArray(cust.phones) && cust.phones.length ? cust.phones : (cust.p ? [cust.p] : []));
    rawList.forEach(function (num) {
        var c = String(num || '').replace(/\D/g, '');
        if (c.length > 10) c = c.slice(-10);
        if (c.length === 10 && !cleanNums.includes(c)) cleanNums.push(c);
    });

    if (cleanNums.length === 0) {
        alert('No valid phone number on record for this party.');
        return;
    }

    if (cleanNums.length === 1) {
        window.executePartyPhoneAction(actionType, cleanNums[0], cust);
        return;
    }

    var lastTop = (typeof window.getPartyLastUsedPhones === 'function') ? (window.getPartyLastUsedPhones(cust.c || cust.n || '')[0] || '') : '';
    var modal = document.getElementById('partyPhoneSelectModal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'partyPhoneSelectModal';
        modal.className = 'action-modal';
        modal.style.cssText = 'display:none; position:fixed; inset:0; background:rgba(0,0,0,0.5); z-index:10050; align-items:center; justify-content:center;';
        modal.onclick = function (e) { if (e.target === modal) window.closePartyPhoneSelectModal(); };
        document.body.appendChild(modal);
    }

    var isWa = (actionType === 'whatsapp');
    var iconClass = isWa ? 'fab fa-whatsapp' : 'fas fa-phone-alt';
    var iconColor = isWa ? '#25d366' : '#2563eb';
    var actionTitle = isWa ? 'WhatsApp' : 'Call';

    var btnHtml = cleanNums.map(function (num, idx) {
        var tag = (num === lastTop) ? 'Last Used' : (idx === 0 ? 'Primary' : 'Alt ' + idx);
        return `
        <button type="button" onclick="window.executePartyPhoneAction('${actionType}', '${num}'); window.closePartyPhoneSelectModal();"
          style="display:flex; align-items:center; justify-content:space-between; width:100%; padding:10px 14px; margin-bottom:8px; background:#f8fafc; border:1px solid #cbd5e1; border-radius:8px; font-size:13px; font-weight:600; color:#1e293b; cursor:pointer;">
          <span style="display:flex; align-items:center; gap:8px;">
            <i class="${iconClass}" style="color:${iconColor}; font-size:15px;"></i>
            <span>+91 ${num}</span>
          </span>
          <span style="font-size:10px; color:${num === lastTop ? '#15803d' : '#64748b'}; background:${num === lastTop ? '#dcfce7' : '#e2e8f0'}; padding:2px 6px; border-radius:4px;">${tag}</span>
        </button>
        `;
    }).join('');

    modal.innerHTML = `
    <div style="background:#fff; border-radius:12px; width:90%; max-width:340px; padding:16px; box-sizing:border-box; box-shadow:0 10px 25px rgba(0,0,0,0.2);">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px; border-bottom:1px solid #e2e8f0; padding-bottom:8px;">
        <div style="font-weight:bold; font-size:13px; color:#0f172a; display:flex; align-items:center; gap:6px;">
          <i class="${iconClass}" style="color:${iconColor};"></i> Select Number for ${actionTitle}
        </div>
        <i class="fas fa-times" onclick="window.closePartyPhoneSelectModal()" style="cursor:pointer; color:#94a3b8; font-size:14px;"></i>
      </div>
      <div style="font-size:11px; color:#64748b; margin-bottom:10px;">
        Choose which number to ${actionTitle.toLowerCase()} for <b>${escHtml(cust.n || cust.c)}</b>:
      </div>
      <div style="max-height:220px; overflow-y:auto;">
        ${btnHtml}
      </div>
      <button type="button" onclick="window.closePartyPhoneSelectModal()"
        style="width:100%; padding:8px; background:#f1f5f9; border:none; border-radius:6px; color:#475569; font-weight:600; font-size:12px; cursor:pointer; margin-top:4px;">
        Cancel
      </button>
    </div>
    `;
    modal.style.display = 'flex';
};

window.closePartyPhoneSelectModal = function () {
    var modal = document.getElementById('partyPhoneSelectModal');
    if (modal) modal.style.display = 'none';
};

window.buildPartyWhatsAppGreeting = function (party, isSupplier) {
    if (!party) return 'Namaste 🙏,\n\nGreetings from *Durga Sarees, Surat*.\n\nWarm regards,\n*Durga Sarees, Surat*';
    var name = String(party.n || party.name || party.c || party.code || '').trim();
    var lines = ['Namaste' + (name ? (' *' + name + '*') : '') + ' 🙏,', '', 'Greetings from *Durga Sarees, Surat*.'];
    if (isSupplier || party._isSupplier) {
        lines.push('Kindly share the latest dispatch / bill status update for our pending account.');
        lines.push('', 'Thank you,', '*Durga Sarees, Surat*');
        return lines.join('\n');
    }
    var bal = Number(party.b || 0);
    var drCr = party.d || 'Dr';
    var pb = Number(party.pb || 0);
    if (bal > 0) lines.push('• Current Ledger Balance: *₹ ' + bal.toLocaleString('en-IN') + ' ' + drCr + '*');
    if (pb > 0) lines.push('• Pending Bills: *' + pb + '*');
    lines.push('', 'Kindly let us know if you require any invoice copies, ledger statements, or our latest saree catalog.');
    lines.push('🔗 Catalog: https://durga-sarees.web.app');
    lines.push('', 'Warm regards,', '*Durga Sarees, Surat*');
    return lines.join('\n');
};

window.executePartyPhoneAction = function (actionType, phone, custObj) {
    var cust = custObj || window._currentReportingCustomer;
    if (!cust) return;
    if (phone && typeof window.recordPartyLastUsedPhones === 'function') {
        window.recordPartyLastUsedPhones(cust.c || cust.n || '', [phone]);
    }
    var activeTab = window._activeCustomerReportTab || 'sales';
    if (actionType === 'whatsapp' && window.isSupplierModuleTab(activeTab) && typeof window.sendSupplierReminderFromReport === 'function') {
        window.sendSupplierReminderFromReport(activeTab, phone);
        return;
    }
    if (actionType === 'whatsapp') {
        var waPhone = (phone.length === 10) ? ('91' + phone) : phone;
        var waMsg = window.buildPartyWhatsAppGreeting(cust, Boolean(cust && cust._isSupplier));
        window.open(`https://wa.me/${waPhone}?text=${encodeURIComponent(waMsg)}`, '_blank');
    } else if (actionType === 'call') {
        window.startCRMCall(cust.c, cust.n || cust.c, phone, cust.ct || '', cust.a || cust.ag || '', cust.b || 0, cust.d || '');
    }
};

// 6. Open Customer Detail Reports Modal
window.openCustomerReportsModal = async function (partyCode, isCallTriggered, sisterAccountsList, initialTab) {
    window._custRepActiveWorkCtx = null;
    var myCd = {};
    try { myCd = JSON.parse(localStorage.getItem('dsCustomerDetails') || '{}'); } catch (e) { }

    if (!partyCode) {
        var actParty = window.activeOrderOnBehalf;
        if (!actParty) {
            try { actParty = JSON.parse(localStorage.getItem('ds_active_on_behalf') || 'null'); } catch (e) { }
        }
        if (!actParty) {
            try { actParty = JSON.parse(localStorage.getItem('dsCustomerDetails') || 'null'); } catch (e) { }
        }
        if (actParty && (actParty.firm || actParty.code || actParty.name)) {
            partyCode = actParty.firm || actParty.code || actParty.name;
        }
    }

    if (!window.hasCRMAccess()) {
        if ((myCd.isApproved !== true && myCd.approvalStatus !== 'approved') || !myCd.linkedAccount) {
            if (typeof window.syncMyLivePricingTier === 'function') {
                await window.syncMyLivePricingTier();
                try { myCd = JSON.parse(localStorage.getItem('dsCustomerDetails') || '{}'); } catch (e) { }
            }
        }
        if (myCd.isApproved !== true && myCd.approvalStatus !== 'approved') {
            var btnTop = document.getElementById('btnTopMyReports');
            if (btnTop) btnTop.style.display = 'none';
            var menuRep = document.getElementById('menuMyReports');
            if (menuRep) menuRep.style.display = 'none';
            alert("Your account is pending admin approval.");
            return;
        }
        if (typeof window.updateLivePresence === 'function') {
            window.updateLivePresence('reports', true, 'Viewing Reports');
        }
    }

    var isSelfService = !window.hasCRMAccess();
    var isAgentUser = !window.hasCRMAccess() && Boolean(myCd.role === 'agent' || myCd.isAgent || (myCd.linkedAccount && String(myCd.linkedAccount).startsWith('AG')));
    var agentKeywords = isAgentUser ? (window.getAgentKeywords ? window.getAgentKeywords(myCd) : []) : [];

    if (isSelfService && !isAgentUser && typeof window.hydrateSelfServiceMatchedAccounts === 'function') {
        myCd = await window.hydrateSelfServiceMatchedAccounts(myCd, String(myCd.phone || '').replace(/\D/g, '').slice(-10));
    }

    var list = window._compiledCustomersList || [];
    var linkedAcc = String(myCd.linkedAccount || '').trim().toUpperCase();
    var matches = myCd.matchedAccounts || [];
    var allowedCodes = [linkedAcc, ...matches.map(m => String(m.code || m.c || '').trim().toUpperCase())].filter(Boolean);

    var agentCustomers = [];
    if (isAgentUser) {
        var myP10 = String(myCd.phone || '').replace(/\D/g, '').slice(-10);
        if (myP10.length === 10) {
            if (!window._agentCustomersList || !window._agentCustomersList.length) {
                var agLs = '';
                try { agLs = localStorage.getItem('dsAgentCustomers_' + myP10) || ''; } catch (e) { }
                if (agLs) {
                    try { window._agentCustomersList = JSON.parse(agLs); } catch (e) { }
                }
            }
            if (window._selfAgentDirLoadedPhone !== myP10 || !window._agentCustomersList || !window._agentCustomersList.length) {
                try {
                    var pdTok = await getCachedAuthToken(false);
                    var pdHdrs = pdTok ? { 'Authorization': 'Bearer ' + pdTok } : {};
                    var pdRUrl = "https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/AgentDirectories/" + myP10;
                    var pdR = await (window.fetchWithRetry ? window.fetchWithRetry(pdRUrl, { headers: pdHdrs }, 1) : fetch(pdRUrl, { headers: pdHdrs }));
                    if (pdR && pdR.ok) {
                        window._selfAgentDirLoadedPhone = myP10;
                        var pdJ = await pdR.json();
                        if (pdJ && pdJ.fields && pdJ.fields.agentCustomersJson && pdJ.fields.agentCustomersJson.stringValue) {
                            window._agentCustomersList = JSON.parse(pdJ.fields.agentCustomersJson.stringValue);
                            try { localStorage.setItem('dsAgentCustomers_' + myP10, pdJ.fields.agentCustomersJson.stringValue); } catch (e) { }
                        }
                    } else if (pdR && pdR.status !== 404 && typeof window.logAppError === 'function') {
                        window.logAppError('AgentDirectory Fetch Error', 'Modal HTTP ' + pdR.status + ' for ' + myP10);
                    }
                } catch (e) {
                    if (typeof window.logAppError === 'function') window.logAppError('AgentDirectory Fetch Error', 'Modal net error: ' + (e && e.message ? e.message : String(e)));
                }
            }
        }
        var cachedAgCusts = Array.isArray(window._agentCustomersList) ? window._agentCustomersList : [];
        var compiledAgCusts = list.filter(function (c) {
            return window.customerMatchesAgent ? window.customerMatchesAgent(c, agentKeywords) : false;
        });
        var seenAgCust = new Set();
        cachedAgCusts.forEach(function (c) {
            var cu = String(c.c || c.code || '').trim().toUpperCase();
            if (cu && !seenAgCust.has(cu)) {
                seenAgCust.add(cu);
                agentCustomers.push(c);
            }
        });
        compiledAgCusts.forEach(function (c) {
            var cu = String(c.c || c.code || '').trim().toUpperCase();
            if (cu && !seenAgCust.has(cu)) {
                seenAgCust.add(cu);
                agentCustomers.push(c);
            }
        });
        agentCustomers.forEach(function (c) {
            var codeUpper = String(c.c || c.code || '').trim().toUpperCase();
            var docUpper = String(c.docId || '').trim().toUpperCase();
            if (codeUpper && !allowedCodes.includes(codeUpper)) allowedCodes.push(codeUpper);
            if (docUpper && !allowedCodes.includes(docUpper)) allowedCodes.push(docUpper);
        });
    }

    var cleanPartyCode = String(partyCode || '').trim();
    while (cleanPartyCode.includes('%')) {
        try {
            var nextDec = decodeURIComponent(cleanPartyCode);
            if (nextDec === cleanPartyCode) break;
            cleanPartyCode = nextDec;
        } catch (e) { break; }
    }
    partyCode = cleanPartyCode;
    var pCodeNorm = cleanPartyCode.toUpperCase();

    if (isSelfService) {
        var isAllowed = allowedCodes.some(function (c) {
            if (!c) return false;
            var cClean = String(c).trim().toUpperCase();
            return pCodeNorm === cClean || (cClean.length >= 3 && (pCodeNorm.startsWith(cClean + '_') || pCodeNorm.startsWith(cClean + ' ')));
        });
        if (!isAllowed) {
            alert("🔒 Access Denied: You can only view reports for your own approved accounts.");
            return;
        }
    }

    var cust = list.find(x => String(x.c || '').trim().toUpperCase() === pCodeNorm || String(x.n || '').trim().toUpperCase() === pCodeNorm);
    if (!cust && agentCustomers.length > 0) {
        cust = agentCustomers.find(x => String(x.c || '').trim().toUpperCase() === pCodeNorm || String(x.docId || '').trim().toUpperCase() === pCodeNorm || String(x.n || '').trim().toUpperCase() === pCodeNorm);
    }
    if (!cust && Array.isArray(myCd.matchedAccounts) && myCd.matchedAccounts.length > 0) {
        var mMatch = myCd.matchedAccounts.find(m => String(m.code || m.c || '').trim().toUpperCase() === pCodeNorm || String(m.name || m.n || '').trim().toUpperCase() === pCodeNorm);
        if (mMatch) {
            cust = {
                c: mMatch.code || mMatch.c || partyCode,
                n: mMatch.name || mMatch.n || mMatch.code || mMatch.c || partyCode,
                ct: mMatch.station || mMatch.ct || '',
                g: mMatch.gst || mMatch.g || '',
                p: myCd.phone || '',
                role: mMatch.role || myCd.role || 'customer',
                isAgent: Boolean(mMatch.isAgent || mMatch.role === 'agent')
            };
        }
    }
    if (!cust && window._customerDirectoryMaster && window._customerDirectoryMaster.length > 0) {
        cust = window._customerDirectoryMaster.find(x => String(x.c || '').trim().toUpperCase() === pCodeNorm || String(x.n || '').trim().toUpperCase() === pCodeNorm);
    }
    if (!cust) {
        var num10 = pCodeNorm.replace(/\D/g, '').slice(-10);
        if (num10.length === 10) {
            var fullList = (list && list.length > 0) ? list : (window._customerDirectoryMaster || []);
            var phoneMatches = fullList.filter(function (x) {
                var rawList = Array.isArray(x.cleanPhones) && x.cleanPhones.length ? x.cleanPhones : (Array.isArray(x.phones) && x.phones.length ? x.phones : (x.p || x.phone ? [x.p || x.phone] : []));
                return rawList.some(function (num) { return String(num || '').replace(/\D/g, '').slice(-10) === num10; });
            });
            if (phoneMatches.length > 0) {
                var hasAg = phoneMatches.some(x => window.isAgentAccount(x));
                if (isAgentUser || (!isSelfService && hasAg)) {
                    // "if there is multiple account with same number in agent and customer then treat it is a agent account and dont show customer reports even if number is feed in account"
                    cust = phoneMatches.find(x => window.isAgentAccount(x)) || phoneMatches[0];
                } else if (isSelfService) {
                    // "same if a customer is linked and same number is in agent database then only show merged customer account dont show agent reports"
                    cust = phoneMatches.find(x => !window.isAgentAccount(x)) || phoneMatches[0];
                } else {
                    cust = phoneMatches[0];
                }
            }
        }
    }
    if (!cust && !isSelfService) {
        if (!window._mjData && typeof window.loadMillJobWorkData === 'function') {
            try { await window.loadMillJobWorkData(false); } catch (e) { }
        }
        if (window._mjData && Array.isArray(window._mjData.suppliers)) {
            var num10Sup = pCodeNorm.replace(/\D/g, '').slice(-10);
            var supDirect = window._mjData.suppliers.find(function (s) {
                if (!s) return false;
                var sc = String(s.c || '').trim().toUpperCase();
                var sn = String(s.n || '').trim().toUpperCase();
                if (sc === pCodeNorm || sn === pCodeNorm) return true;
                if (num10Sup.length === 10) {
                    var rawL = Array.isArray(s.ps) && s.ps.length ? s.ps : (s.p ? [s.p] : []);
                    return rawL.some(function (num) { return String(num || '').replace(/\D/g, '').slice(-10) === num10Sup; });
                }
                return false;
            });
            if (supDirect) {
                var sNameD = String(supDirect.n || supDirect.c || '').trim();
                var sGrpD = String(supDirect.grp || '').toUpperCase().indexOf('JOB') !== -1 ? 'JOBWORK' : 'MILL';
                return window.openSupplierFromDirectory(encodeURIComponent(sNameD), encodeURIComponent(sGrpD), isCallTriggered);
            }
        }
    }
    if (!cust) {
        if (isCallTriggered) return; // Number is not in the software database -> do not fetch or open reports
        var pDigits = pCodeNorm.replace(/\D/g, '').slice(-10);
        var fallbackName = (pDigits.length === 10 && window._lastActiveCallName) ? window._lastActiveCallName : partyCode;
        cust = {
            c: partyCode,
            n: fallbackName,
            p: pDigits.length === 10 ? pDigits : '',
            ct: '',
            g: '',
            b: 0,
            d: ''
        };
    }

    window._currentReportingCustomer = cust;
    if (!isSelfService && typeof window.selectPartyForOrder === 'function' && cust && !cust._isSupplier) {
        window.selectPartyForOrder(cust);
    }
    if (sisterAccountsList && Array.isArray(sisterAccountsList) && sisterAccountsList.length > 1) {
        var combinedSisters = sisterAccountsList.slice();
        if (!isSelfService && window._mjData && Array.isArray(window._mjData.suppliers)) {
            var pSetSis = new Set();
            combinedSisters.forEach(function (sa) {
                var rl = Array.isArray(sa.cleanPhones) && sa.cleanPhones.length ? sa.cleanPhones : (Array.isArray(sa.phones) && sa.phones.length ? sa.phones : (sa.p ? [sa.p] : []));
                rl.forEach(function (n) { var n10 = String(n || '').replace(/\D/g, '').slice(-10); if (n10.length === 10) pSetSis.add(n10); });
            });
            var seenSisUp = new Set(combinedSisters.map(function (a) { return String(a.c || a.code || a.n || '').trim().toUpperCase(); }).filter(Boolean));
            var isPrimaryAgent = combinedSisters.some(function (a) { return window.isAgentAccount(a); });
            if (pSetSis.size > 0 && !isPrimaryAgent) {
                window._mjData.suppliers.forEach(function (s) {
                    var sL = Array.isArray(s.ps) && s.ps.length ? s.ps : (s.p ? [s.p] : []);
                    if (sL.some(function (num) { var n10 = String(num || '').replace(/\D/g, '').slice(-10); return n10.length === 10 && pSetSis.has(n10); })) {
                        var sc = String(s.c || s.n || '').trim();
                        var su = sc.toUpperCase();
                        if (su && !seenSisUp.has(su)) {
                            seenSisUp.add(su);
                            combinedSisters.push({ c: sc, n: s.n, ct: s.ct || '', st: s.st || '', g: s.g || '', ag: s.br || '', p: s.p || '', cleanPhones: s.ps || [], _isSupplier: true, _supGrp: s.grp || 'SUPPLIER' });
                        }
                    }
                });
            }
        }
        window._currentReportingSisterAccounts = combinedSisters;
        var getSisterLedBal = function (s) {
            var sc = window.sanitizeDocId ? window.sanitizeDocId(s.c || s.code || s.n || '') : String(s.c || '').replace(/[\/\.\s]/g, '_');
            var r = window._accountingReportsCache && window._accountingReportsCache[sc];
            var calc = Math.abs(window.computeAccountOsBalance ? window.computeAccountOsBalance(s, r) : 0);
            return Math.max(calc, Math.abs(Number(s.b) || 0), Number(s.pb) || 0);
        };
        combinedSisters.sort(function (a, b) { return getSisterLedBal(b) - getSisterLedBal(a); });
        var cachedTop = combinedSisters[0] || null;
        if (cachedTop) {
            cust = cachedTop;
            window._currentReportingCustomer = cust;
            if (!isSelfService && typeof window.selectPartyForOrder === 'function' && !cust._isSupplier) {
                window.selectPartyForOrder(cust);
            }
        }
    } else {
        window._currentReportingSisterAccounts = null;
        var isTargetAgent = window.isAgentAccount(cust);
        var custPhoneList = Array.isArray(cust.cleanPhones) && cust.cleanPhones.length ? cust.cleanPhones : (Array.isArray(cust.phones) && cust.phones.length ? cust.phones : (cust.p || cust.phone ? String(cust.p || cust.phone).split(/[,;/ ]+/) : []));
        var custP10s = new Set(custPhoneList.map(function (num) { return String(num || '').replace(/\D/g, '').slice(-10); }).filter(function (x) { return x.length === 10; }));
        var sisters = [];
        var seenSisterCodes = new Set();
        function pushSisterAcc(obj) {
            if (!obj) return;
            var sc = String(obj.c || obj.code || obj.n || obj.name || '').trim();
            if (!sc) return;
            var su = sc.toUpperCase();
            if (seenSisterCodes.has(su)) return;
            seenSisterCodes.add(su);
            sisters.push(obj);
        }
        if (custP10s.size > 0 && list.length > 0) {
            list.forEach(function (x) {
                if (isTargetAgent !== window.isAgentAccount(x)) return;
                var rawList = Array.isArray(x.cleanPhones) && x.cleanPhones.length ? x.cleanPhones : (Array.isArray(x.phones) && x.phones.length ? x.phones : (x.p || x.phone ? String(x.p || x.phone).split(/[,;/ ]+/) : []));
                if (rawList.some(function (num) {
                    var n10 = String(num || '').replace(/\D/g, '').slice(-10);
                    return n10.length === 10 && custP10s.has(n10);
                })) {
                    pushSisterAcc(x);
                }
            });
        }
        if (!isSelfService && !isTargetAgent && custP10s.size > 0 && window._mjData && Array.isArray(window._mjData.suppliers)) {
            window._mjData.suppliers.forEach(function (s) {
                var sList = Array.isArray(s.ps) && s.ps.length ? s.ps : (s.p ? [s.p] : []);
                if (sList.some(function (num) {
                    var n10 = String(num || '').replace(/\D/g, '').slice(-10);
                    return n10.length === 10 && custP10s.has(n10);
                })) {
                    pushSisterAcc({
                        c: s.c || s.n, n: s.n, ct: s.ct || '', st: s.st || '', g: s.g || '',
                        ag: s.br || '', p: s.p || '', cleanPhones: s.ps || [],
                        _isSupplier: true, _supGrp: s.grp || 'SUPPLIER'
                    });
                }
            });
        }
        if (isSelfService && !isAgentUser && Array.isArray(myCd.matchedAccounts) && myCd.matchedAccounts.length > 0) {
            myCd.matchedAccounts.forEach(function (m) {
                if (!m || window.isAgentAccount(m)) return;
                var mCode = m.code || m.c || m.name || m.n;
                if (!mCode) return;
                var cachedMc = window._selfAccountingCustomersCache && window._selfAccountingCustomersCache[window.sanitizeDocId ? window.sanitizeDocId(mCode) : String(mCode).trim().toUpperCase().replace(/[\/\.\s]/g, '_')];
                pushSisterAcc(cachedMc || {
                    c: m.code || m.c,
                    n: m.name || m.n || m.code || m.c,
                    ct: m.station || m.ct || '',
                    st: m.state || m.st || '',
                    ag: m.agent || m.ag || '',
                    g: m.gst || m.g || '',
                    p: myCd.phone || '',
                    role: m.role || 'customer'
                });
            });
        }
        if (sisters.length > 1) {
            var getSisLedBal2 = function (s) {
                var sc = window.sanitizeDocId ? window.sanitizeDocId(s.c || s.code || s.n || '') : String(s.c || '').replace(/[\/\.\s]/g, '_');
                var r = window._accountingReportsCache && window._accountingReportsCache[sc];
                var calc = Math.abs(window.computeAccountOsBalance ? window.computeAccountOsBalance(s, r) : 0);
                return Math.max(calc, Math.abs(Number(s.b) || 0), Number(s.pb) || 0);
            };
            sisters.sort(function (a, b) { return getSisLedBal2(b) - getSisLedBal2(a); });
            window._currentReportingSisterAccounts = sisters;
            if (sisters[0]) { cust = sisters[0]; window._currentReportingCustomer = cust; }
        }
    }

    // Reset In-Window Quick Party Search
    var searchContainer = document.getElementById('custRepSearchContainer');
    if (searchContainer) {
        searchContainer.style.display = window.hasCRMAccess() ? 'block' : 'none';
    }
    var qSearchInp = document.getElementById('custRepQuickPartySearch');
    if (qSearchInp) qSearchInp.value = '';
    var qSearchDrop = document.getElementById('custRepQuickSearchResults');
    if (qSearchDrop) { qSearchDrop.style.display = 'none'; qSearchDrop.innerHTML = ''; }
    var qSearchClr = document.getElementById('btnCustRepClearSearch');
    if (qSearchClr) qSearchClr.style.display = 'none';

    // Multi-Account Switcher for Customers/Agents with Multiple Linked Sister Firms or Brokered Accounts
    var acctWrapper = document.getElementById('custRepAccountSelectWrapper');
    var acctSelect = document.getElementById('custRepAccountSelect');
    var isTargetAgentNow = Boolean(cust && (cust.role === 'agent' || cust.isAgent || (cust.atype === '12') || (cust.c && String(cust.c).startsWith('AG'))));
    var preservedAgentRef = (!isAgentUser && !isTargetAgentNow && window._activeAgentForReportSwitcher && Array.isArray(window._activeAgentBrokeredParties))
        ? window._activeAgentBrokeredParties.find(function (ap) {
            return String(ap.c || ap.code || '').trim().toUpperCase() === pCodeNorm || String(ap.n || ap.name || '').trim().toUpperCase() === pCodeNorm;
        })
        : null;
    if (!isAgentUser && isTargetAgentNow) {
        var tgtAgKws = [cust.n, cust.name, cust.c, cust.code].filter(Boolean).map(function (x) { return String(x).trim().toUpperCase(); });
        var adminAgParties = (list || []).filter(function (c) {
            return !window.isAgentAccount(c) && typeof window.customerMatchesAgent === 'function' && window.customerMatchesAgent(c, tgtAgKws);
        });
        adminAgParties.sort(function (a, b) {
            var aBal = (a.d === 'Dr' ? (Number(a.b) || 0) : 0);
            var bBal = (b.d === 'Dr' ? (Number(b.b) || 0) : 0);
            if ((aBal > 0) !== (bBal > 0)) return aBal > 0 ? -1 : 1;
            if (aBal !== bBal) return bBal - aBal;
            return String(a.n || a.c || '').localeCompare(String(b.n || b.c || ''));
        });
        window._activeAgentForReportSwitcher = adminAgParties.length > 0 ? cust : null;
        window._activeAgentBrokeredParties = adminAgParties.length > 0 ? adminAgParties : null;
    } else if (!isAgentUser && !preservedAgentRef) {
        window._activeAgentForReportSwitcher = null;
        window._activeAgentBrokeredParties = null;
    }

    if (acctWrapper && acctSelect) {
        var lblSpan = acctWrapper.querySelector('span');
        if (!isAgentUser && window._activeAgentForReportSwitcher && Array.isArray(window._activeAgentBrokeredParties) && window._activeAgentBrokeredParties.length > 0) {
            var agRef = window._activeAgentForReportSwitcher;
            var agRefCode = String(agRef.c || agRef.code || agRef.n || '').trim();
            var agList = window._activeAgentBrokeredParties;
            if (lblSpan) lblSpan.innerText = "Agent's Parties (" + agList.length + "):";
            var isAgHomeSel = (agRefCode && agRefCode.toUpperCase() === pCodeNorm) ? 'selected' : '';
            acctSelect.innerHTML = `<option value="${esc(agRefCode)}" ${isAgHomeSel}>★ All ${esc(agRef.n || agRefCode)} Bills (${agList.length} parties)</option>` +
                agList.map(function (c) {
                    var cCode = c.c || c.code || '';
                    var cName = c.n || c.name || cCode;
                    var cCity = c.ct ? ` (${c.ct})` : '';
                    var cBal = (Number(c.b) > 0) ? ` — ₹${Math.round(Number(c.b)).toLocaleString('en-IN')} ${c.d || ''}` : '';
                    var isSel = (cCode && String(cCode).trim().toUpperCase() === pCodeNorm) ? 'selected' : '';
                    return `<option value="${esc(cCode)}" ${isSel}>${esc(cName + cCity + cBal)}</option>`;
                }).join('');
            acctSelect.onchange = function () { if (this.value) window.switchCustomerReportsAccount(this.value); };
            acctWrapper.style.display = 'block';
        } else if (isAgentUser && agentCustomers.length > 0) {
            if (lblSpan) lblSpan.innerText = "Switch Linked Account:";
            var agHomeCode = linkedAcc || myCd.accountCode || pCodeNorm;
            var agHomeSel = (!pCodeNorm || pCodeNorm === String(agHomeCode).trim().toUpperCase()) ? 'selected' : '';
            var agOptionsHtml = (agHomeCode ? `<option value="${esc(agHomeCode)}" ${agHomeSel}>Merged (${agentCustomers.length})</option>` : '') +
                agentCustomers.map(c => {
                    var cCode = c.c || c.code || '';
                    var cName = c.n || c.name || cCode;
                    var cCity = c.ct ? ` (${c.ct})` : '';
                    var isSel = (cCode && String(cCode).trim().toUpperCase() === pCodeNorm) ? 'selected' : '';
                    return `<option value="${esc(cCode)}" ${isSel}>${esc(cName + cCity)} [${esc(cCode)}]</option>`;
                }).join('');
            acctSelect.innerHTML = agOptionsHtml;
            acctSelect.onchange = function () { if (this.value) window.switchCustomerReportsAccount(this.value); };
            acctWrapper.style.display = 'block';
        } else if (window._currentReportingSisterAccounts && window._currentReportingSisterAccounts.length > 1) {
            if (lblSpan) lblSpan.innerText = "Switch Linked Account:";
            var isAgentTarget = Boolean(cust && (cust.role === 'agent' || cust.isAgent || cust.atype === '12' || (cust.c && String(cust.c).startsWith('AG'))));
            var isMergedDefault = Boolean(window._currentReportingSisterAccounts && window._currentReportingSisterAccounts.length > 1);
            var optMatchesCust = false;
            var sisterOptionsHtml = window._currentReportingSisterAccounts.map(s => {
                var sCode = s.c || s.code;
                var sName = s.n || s.name || sCode;
                var isThisCust = !isMergedDefault && ((sCode && String(sCode).trim().toUpperCase() === pCodeNorm) || (sName && String(sName).trim().toUpperCase() === pCodeNorm));
                if (isThisCust) optMatchesCust = true;
                return `<option value="${esc(sCode)}" ${isThisCust ? 'selected' : ''}>${esc(sName)} [${esc(sCode)}]</option>`;
            }).join('');

            acctSelect.innerHTML = `
                <option value="__MERGED__" ${(!optMatchesCust || isMergedDefault) ? 'selected' : ''}>${isAgentTarget ? 'Merged' : 'Merged'} (${window._currentReportingSisterAccounts.length})</option>
                ${sisterOptionsHtml}
            `;
            acctSelect.onchange = function () {
                var val = this.value;
                if (val !== '__MERGED__') {
                    var found = (window._compiledCustomersList || []).find(x => x.c === val || x.n === val)
                        || (window._currentReportingSisterAccounts || []).find(x => x.c === val || x.n === val);
                    if (found) {
                        window._currentReportingCustomer = found;
                        window._mjSelectedParty = found.n || found.c || '';
                    }
                } else {
                    window._currentReportingCustomer = cust;
                    window._mjSelectedParty = cust.n || cust.c || '';
                    if (!isSelfService && typeof window.selectPartyForOrder === 'function' && cust && !cust._isSupplier) {
                        window.selectPartyForOrder(cust);
                    }
                }
                if (typeof window.syncUnifiedReportHeader === 'function') window.syncUnifiedReportHeader();
                if (typeof window.updateVisibleReportModuleTabs === 'function') window.updateVisibleReportModuleTabs();
                if (window.isSupplierModuleTab(window._activeCustomerReportTab)) {
                    window.renderMillJobWorkShell();
                } else {
                    window.renderCustomerReportActiveTab();
                }
            };
            acctWrapper.style.display = 'block';
        } else if (isAgentUser && agentCustomers.length > 1) {
            acctSelect.innerHTML = agentCustomers.map(c => {
                var cCode = c.c || c.code;
                var cName = c.n || c.name || cCode;
                var isSel = (cCode && String(cCode).trim().toUpperCase() === pCodeNorm) ? 'selected' : '';
                return `<option value="${esc(cCode)}" ${isSel}>${esc(cName)} [${esc(cCode)}]</option>`;
            }).join('');
            acctSelect.onchange = null;
            acctWrapper.style.display = 'block';
        } else if (allowedCodes.length > 1 && matches.length > 1) {
            acctSelect.innerHTML = matches.map(m => {
                var mCode = m.code || m.c;
                var mName = m.name || m.n || mCode;
                var isSel = (mCode && String(mCode).trim().toUpperCase() === pCodeNorm) ? 'selected' : '';
                return `<option value="${esc(mCode)}" ${isSel}>${esc(mName)} [${esc(mCode)}]</option>`;
            }).join('');
            acctSelect.onchange = null;
            acctWrapper.style.display = 'block';
        } else {
            acctWrapper.style.display = 'none';
            acctSelect.innerHTML = '';
            acctSelect.value = '';
        }
    }

    // Privacy Controls for Customer & Agent Self-Service Mode
    var crmContainer = document.getElementById('custRepUnifiedCRMContainer');
    if (crmContainer) crmContainer.style.display = (isSelfService || isAgentUser) ? 'none' : 'block';

    var crmTab = document.getElementById('tabBtnCRM');
    if (crmTab) crmTab.style.display = (isSelfService || isAgentUser) ? 'none' : 'inline-block';

    var quickCRM = document.getElementById('custRepQuickCRMBar');
    if (quickCRM) quickCRM.style.display = 'none';

    var takeOrderBtn = document.getElementById('btnCustRepTakeOrder');
    if (takeOrderBtn) takeOrderBtn.style.display = (isSelfService || isAgentUser) ? 'none' : 'inline-flex';

    // Agent Privacy: Do NOT show party ledger to agent 100%
    var ledgerTab = document.getElementById('tabBtnLedger');
    if (ledgerTab) {
        ledgerTab.style.display = isAgentUser ? 'none' : 'inline-block';
    }

    var firmWrapper = document.getElementById('custRepFirmWrapper');
    if (firmWrapper && isAgentUser) {
        firmWrapper.style.display = 'none';
    }

    if (isAgentUser && (window._activeCustomerReportTab === 'ledger' || window._activeCustomerReportTab === 'crm')) {
        window._activeCustomerReportTab = 'sales';
    }

    // Populate Header: Name, Station, Agent (below station), GST (remove code)
    var nameEl = document.getElementById('custRepName');
    if (nameEl) nameEl.innerText = cust.n || cust.c;

    var cityEl = document.getElementById('custRepCity');
    if (cityEl) {
        cityEl.innerHTML = cust.ct ? `<i class="fas fa-map-marker-alt" style="color:#ef4444; font-size:9px;"></i> ${escHtml(cust.ct)}` : '';
        cityEl.style.display = cust.ct ? 'inline-flex' : 'none';
    }

    var gstEl = document.getElementById('custRepGst');
    if (gstEl) {
        gstEl.innerText = cust.g ? `GST: ${cust.g}` : '';
        gstEl.style.display = cust.g ? 'inline-flex' : 'none';
    }

    var agRow = document.getElementById('custRepAgentRow');
    var agNameEl = document.getElementById('custRepAgentName');
    var agVal = cust.ag || cust.agent || (Array.isArray(cust.agents) && cust.agents.length > 0 ? cust.agents.join(', ') : '');
    if (agRow && agNameEl) {
        if (agVal) {
            agNameEl.innerText = agVal;
            agRow.style.display = 'inline-flex';
        } else {
            agRow.style.display = 'none';
        }
    }

    var codeEl = document.getElementById('custRepCode');
    if (codeEl) {
        codeEl.style.display = 'none';
    }

    var balBadge = document.getElementById('custRepBalBadge');
    if (balBadge) {
        if (isAgentUser) {
            balBadge.innerText = 'OS: Calculating...';
            balBadge.style.color = '#64748b';
            balBadge.style.background = '#f1f5f9';
        } else if (window._currentReportingSisterAccounts && window._currentReportingSisterAccounts.length > 1) {
            var sumBal = window._currentReportingSisterAccounts.reduce(function (s, a) {
                var sc = window.sanitizeDocId ? window.sanitizeDocId(a.c || a.code || '') : '';
                var sRep = (window._accountingReportsCache && sc) ? window._accountingReportsCache[sc] : null;
                return s + window.computeAccountOsBalance(a, sRep);
            }, 0);
            window.formatOsBalanceBadge(balBadge, sumBal);
        } else {
            var cSc = window.sanitizeDocId ? window.sanitizeDocId(cust.c || cust.code || '') : '';
            var cRep = (window._accountingReportsCache && cSc) ? window._accountingReportsCache[cSc] : null;
            window.formatOsBalanceBadge(balBadge, window.computeAccountOsBalance(cust, cRep));
        }
    }

    // Quick action buttons (Sized to match workspace top bar)
    var actionsEl = document.getElementById('custRepActionButtons');
    if (actionsEl) {
        if (isSelfService) {
            actionsEl.style.display = 'flex';
            actionsEl.innerHTML = `<button type="button" onclick="window.shareReportPDF()" title="Download / Share Report PDF" style="display:inline-flex; align-items:center; gap:2px; background:#be185d; color:#fff; padding:2px 5px; border-radius:5px; font-size:9.5px; font-weight:700; border:none; cursor:pointer; white-space:nowrap;"><i class="fas fa-file-pdf"></i> PDF</button>`;
        } else {
            actionsEl.style.display = 'flex';
            var waPhone = (cust.p && cust.p.length === 10) ? ('91' + cust.p) : (cust.p || '');
            var waBal = (cust.b > 0) ? `₹ ${cust.b.toLocaleString('en-IN')} ${cust.d}` : '0.00';
            var waMsg = `Namaste ${cust.n},\nGreeting from Durga Sarees!\nYour current ledger balance is ${waBal}.\nKindly let us know if you require any invoices or ledger statements. Thank you!`;
            var codeSafe = encodeURIComponent(cust.c).replace(/'/g, "%27");
            var nameSafe = encodeURIComponent(cust.n || cust.c).replace(/'/g, "%27");
            var ctSafe = encodeURIComponent(cust.ct || '').replace(/'/g, "%27");
            var agSafe = encodeURIComponent(agVal || '').replace(/'/g, "%27");

            var hasPhone = Boolean(cust.p || (Array.isArray(cust.cleanPhones) && cust.cleanPhones.length > 0));
            var actHtml = '';
            actHtml += `
            <button type="button" onclick="window.handleMergedWaPdfAction()" title="Send WhatsApp / PDF"
               style="display:inline-flex; align-items:center; gap:2px; background:#16a34a; color:#fff; padding:2px 5px; border-radius:5px; font-size:9.5px; font-weight:700; border:none; cursor:pointer; white-space:nowrap;">
              <i class="fab fa-whatsapp"></i> PDF
            </button>`;
            if (hasPhone) {
                actHtml += `
                <button type="button" onclick="window.handleCustRepPhoneAction('call')" title="Call Party"
                   style="display:inline-flex; align-items:center; background:#f3f4f6; color:#2563eb; padding:2px 5px; border-radius:5px; font-size:9.5px; font-weight:700; border:1px solid #cbd5e1; cursor:pointer; white-space:nowrap;">
                  <i class="fas fa-phone-alt"></i>
                </button>`;
            }
            actionsEl.innerHTML = actHtml;
        }
    }

    // Check & display live call indicator
    var isLive = Boolean(isCallTriggered);
    if (!isLive) {
        try {
            var rawTrk = localStorage.getItem('ds_active_tracked_call');
            if (rawTrk) {
                var trk = JSON.parse(rawTrk);
                if (trk && (trk.code === cust.c || trk.phone === cust.p)) isLive = true;
            }
        } catch (e) { }
        if (!isLive && window._lastActiveCallPhone && cust) {
            var custP10List = Array.isArray(cust.cleanPhones) && cust.cleanPhones.length ? cust.cleanPhones : (Array.isArray(cust.phones) && cust.phones.length ? cust.phones : (cust.p ? [cust.p] : []));
            if (custP10List.some(function (num) { return String(num || '').replace(/\D/g, '').slice(-10) === window._lastActiveCallPhone; })) {
                isLive = true;
            }
        }
    }
    window._currentReportIsLiveCall = isLive;
    var liveBadge = document.getElementById('liveCallStatusBadge');
    if (liveBadge) {
        liveBadge.style.display = 'none';
    }

    // Phone number badge removed after party name
    var repPhoneBadge = document.getElementById('custRepPhoneBadge');
    if (repPhoneBadge) {
        repPhoneBadge.style.display = 'none';
    }
    if (typeof window.initReportPinchZoom === 'function') {
        window.initReportPinchZoom();
    }

    // Populate Last Talk / CRM Follow-Up Summary Banner (SuperAdmin & Staff)
    var lastSalesCard = document.getElementById('custRepLastCallSalesCard');
    if (lastSalesCard) { lastSalesCard.style.display = 'none'; lastSalesCard.innerHTML = ''; }
    if (!isSelfService && typeof window.loadCustRepLastTalkBanner === 'function') {
        window.loadCustRepLastTalkBanner(cust.c);
    } else {
        var lastTalkBanner = document.getElementById('custRepLastTalkBanner');
        if (lastTalkBanner) lastTalkBanner.style.display = 'none';
    }
    if (typeof window.syncCustRepMetaRowVisibility === 'function') window.syncCustRepMetaRowVisibility();
    window._mjSelectedParty = cust.n || cust.c || '';
    if (typeof window.updateVisibleReportModuleTabs === 'function') window.updateVisibleReportModuleTabs();
    // Silently warm Mill/JobWork & Supplier Master directory + re-merge common phone suppliers
    if (!isSelfService && typeof window.loadMillJobWorkData === 'function') {
        var hadMjBefore = Boolean(window._mjData && !window._mjData.empty);
        window.loadMillJobWorkData(false).then(function () {
            if (!hadMjBefore && window._mjData && Array.isArray(window._mjData.suppliers) && typeof window.getPartyAllMasterPhones === 'function') {
                var pSet = new Set((window.getPartyAllMasterPhones(cust.c || cust.n || '').phones || []));
                if (pSet.size > 0 && !window.isAgentAccount(cust)) {
                    var sis = Array.isArray(window._currentReportingSisterAccounts) ? window._currentReportingSisterAccounts.slice() : [cust];
                    var seenCodes = new Set(sis.map(function (a) { return String(a.c || a.code || a.n || '').trim().toUpperCase(); }).filter(Boolean));
                    var addedSup = false;
                    window._mjData.suppliers.forEach(function (s) {
                        var sL = Array.isArray(s.ps) && s.ps.length ? s.ps : (s.p ? [s.p] : []);
                        if (sL.some(function (n) { var n10 = String(n || '').replace(/\D/g, '').slice(-10); return n10.length === 10 && pSet.has(n10); })) {
                            var sc = String(s.c || s.n || '').trim();
                            var su = sc.toUpperCase();
                            if (su && !seenCodes.has(su)) {
                                seenCodes.add(su);
                                sis.push({ c: sc, n: s.n, ct: s.ct || '', st: s.st || '', g: s.g || '', ag: s.br || '', p: s.p || '', cleanPhones: s.ps || [], b: Number(s.b) || 0, d: s.d || '', pb: Number(s.pb) || 0, totDr: Number(s.totDr) || 0, totCr: Number(s.totCr) || 0, ho: Boolean(s.ho), hl: Boolean(s.hl), _isSupplier: true, _supGrp: s.grp || 'SUPPLIER' });
                                addedSup = true;
                            }
                        }
                    });
                    if (addedSup && sis.length > 1) {
                        var getBgSisBal = function (s) {
                            var sc = window.sanitizeDocId ? window.sanitizeDocId(s.c || s.code || s.n || '') : '';
                            var r = (window._accountingReportsCache && sc) ? window._accountingReportsCache[sc] : null;
                            var calc = Math.abs(window.computeAccountOsBalance ? window.computeAccountOsBalance(s, r) : 0);
                            return Math.max(calc, Math.abs(Number(s.b) || 0), Number(s.pb) || 0);
                        };
                        sis.sort(function (a, b) { return getBgSisBal(b) - getBgSisBal(a); });
                        window._currentReportingSisterAccounts = sis;
                        if (sis[0] && (!acctSelect || !acctSelect.value || acctSelect.value === '__MERGED__')) {
                            cust = sis[0];
                            window._currentReportingCustomer = cust;
                            window._mjSelectedParty = cust.n || cust.c || '';
                        }
                        if (acctWrapper && acctSelect) {
                            var lblSpan2 = acctWrapper.querySelector('span');
                            if (lblSpan2) lblSpan2.innerText = 'Switch Linked Account:';
                            acctSelect.innerHTML = `<option value="__MERGED__" selected>Merged (${sis.length})</option>` +
                                sis.map(function (s) {
                                    var sCode = s.c || s.code;
                                    var sName = s.n || s.name || sCode;
                                    return `<option value="${esc(sCode)}">${esc(sName)} [${esc(sCode)}]</option>`;
                                }).join('');
                            if (!acctSelect.onchange) {
                                acctSelect.onchange = function () {
                                    var val = this.value;
                                    if (val !== '__MERGED__') {
                                        var found = (window._compiledCustomersList || []).find(x => x.c === val || x.n === val)
                                            || (window._currentReportingSisterAccounts || []).find(x => x.c === val || x.n === val);
                                        if (found) { window._currentReportingCustomer = found; window._mjSelectedParty = found.n || found.c || ''; }
                                    } else {
                                        var topSis = (window._currentReportingSisterAccounts && window._currentReportingSisterAccounts[0]) || cust;
                                        window._currentReportingCustomer = topSis;
                                        window._mjSelectedParty = topSis.n || topSis.c || '';
                                    }
                                    if (typeof window.syncUnifiedReportHeader === 'function') window.syncUnifiedReportHeader();
                                    if (typeof window.updateVisibleReportModuleTabs === 'function') window.updateVisibleReportModuleTabs();
                                    if (window.isSupplierModuleTab(window._activeCustomerReportTab)) window.renderMillJobWorkShell();
                                    else window.renderCustomerReportActiveTab();
                                };
                            }
                            acctWrapper.style.display = 'block';
                        }
                        if (typeof window.syncUnifiedReportHeader === 'function') window.syncUnifiedReportHeader();
                    }
                }
            }
            if (typeof window.updateVisibleReportModuleTabs === 'function') window.updateVisibleReportModuleTabs();
        }).catch(function () { });
    }
    if (!isSelfService && typeof window.checkErpSyncFreshness === 'function') {
        window.checkErpSyncFreshness(false).catch(function () { });
    }

    // Open Reports Mode inside Single Unified Workspace
    var wsM = document.getElementById('customerWorkspaceModal');
    if (wsM && wsM.style.display === 'flex' && (window._wsActiveMode === 'erp' || window._wsActiveMode === 'crm')) {
        window._wsReturnMode = window._wsActiveMode;
    } else if (!wsM || wsM.style.display !== 'flex') {
        window._wsReturnMode = null;
    }
    if (typeof window.openCustomerWorkspaceModal === 'function') {
        window.openCustomerWorkspaceModal('reports', true);
    } else {
        var modal = document.getElementById('customerDetailReportsModal');
        if (modal) modal.style.display = 'flex';
    }
    if (typeof window.expandCustRepHeader === 'function') window.expandCustRepHeader();

    // Set Default Date Range (Default to Last 3 Months; keep custom date inputs collapsed until tapped)
    var fromEl = document.getElementById('repFromDate');
    var toEl = document.getElementById('repToDate');
    var todayStr = new Date().toISOString().slice(0, 10);
    var dPast3m = new Date(Date.now() - (90 * 24 * 60 * 60 * 1000)).toISOString().slice(0, 10);
    if (fromEl) fromEl.value = dPast3m;
    if (toEl) toEl.value = todayStr;
    var custDateBox = document.getElementById('custRepCustomDateInputs');
    if (custDateBox) custDateBox.style.display = 'none';
    if (typeof window._highlightRepDatePreset === 'function') window._highlightRepDatePreset('3m');

    // Default firm to Durga Sarees (DS)
    var firmSel = document.getElementById('custRepFirmSelect');
    if (firmSel) firmSel.value = 'DS';

    // Set Default Tab to initialTab or Finish Sales & Transport
    window._mjCustomDateApplied = false;
    window._mjQualityUserToggled = false;
    var allAllowedTabs = ['sales', 'outstanding', 'ledger', 'crm', 'm_pend', 'm_rec', 'j_full', 'j_pend', 'g_pur', 'f_pur'];
    var tabToOpen = (initialTab && allAllowedTabs.includes(initialTab)) ? initialTab : 'sales';
    window.switchCustomerReportTab(tabToOpen);
};

window.openUnifiedReportsWindow = async function (initialTab) {
    if (!window.hasCRMAccess || !window.hasCRMAccess()) return;
    if (window._currentReportingCustomer && window._currentReportingCustomer.c !== 'ALL') {
        var wsM = document.getElementById('customerWorkspaceModal');
        if (wsM && wsM.style.display === 'flex' && (window._wsActiveMode === 'erp' || window._wsActiveMode === 'crm')) {
            window._wsReturnMode = window._wsActiveMode;
        }
        if (typeof window.openCustomerWorkspaceModal === 'function') {
            window.openCustomerWorkspaceModal('reports', true);
        }
        if (typeof window.expandCustRepHeader === 'function') window.expandCustRepHeader();
        if (typeof window.updateVisibleReportModuleTabs === 'function') window.updateVisibleReportModuleTabs();
        window.switchCustomerReportTab(initialTab || 'sales');
        return;
    }
    var actParty = window.activeOrderOnBehalf;
    if (!actParty) {
        try { actParty = JSON.parse(localStorage.getItem('ds_active_on_behalf') || 'null'); } catch (e) { }
    }
    var pCode = (actParty && (actParty.firm || actParty.code || actParty.name)) || '';
    if (pCode) {
        await window.openCustomerReportsModal(pCode, false, window._currentActivePartySisterAccounts || null, initialTab || 'sales');
    } else {
        window._currentReportingCustomer = null;
        window._currentReportingSisterAccounts = null;
        window._mjSelectedParty = '';
        window._mjPartySearchText = '';
        if (initialTab && window.isSupplierModuleTab(initialTab) && typeof window.setCustDirectoryFilter === 'function') {
            window._currentCustDirFilter = 'mill_jw';
        }
        if (typeof window.openCustomerWorkspaceModal === 'function') {
            window.openCustomerWorkspaceModal('erp_list', true);
        }
    }
};

// 7. Close / Back from Customer Reports View (returns to CRM if opened from CRM, else closes modal cleanly)
window.closeCustomerReportsModal = function (forceCloseAll) {
    window._custRepActiveWorkCtx = null;
    if (forceCloseAll !== true && window._wsReturnMode === 'crm' && window.hasCRMAccess && window.hasCRMAccess()) {
        window._wsReturnMode = null;
        window.switchWorkspaceMode('crm');
        return;
    }
    if (typeof window.closeCustomerWorkspaceModal === 'function') {
        window.closeCustomerWorkspaceModal(true);
    } else {
        var modal = document.getElementById('customerDetailReportsModal');
        if (modal) modal.style.display = 'none';
    }
};

// 8. Tab Switcher
window.switchCustomerReportTab = function (tabName) {
    var myCd = {};
    try { myCd = JSON.parse(localStorage.getItem('dsCustomerDetails') || '{}'); } catch (e) { }
    var isSelfService = !window.hasCRMAccess();
    var isAgentUser = isSelfService && Boolean(myCd.role === 'agent' || myCd.isAgent || (myCd.linkedAccount && String(myCd.linkedAccount).startsWith('AG')));
    if (isAgentUser && tabName === 'ledger') {
        alert("🔒 Ledger statement is restricted for agent accounts.");
        tabName = 'sales';
    }
    if ((isSelfService || isAgentUser) && tabName === 'crm') {
        tabName = 'sales';
    }
    window._activeCustomerReportTab = tabName;
    if (!window.hasCRMAccess() && typeof window.updateLivePresence === 'function') {
        window.updateLivePresence('reports', true, 'Viewing Reports: ' + tabName.toUpperCase());
    }
    var tabs = ['sales', 'outstanding', 'ledger', 'crm', 'm_pend', 'm_rec', 'j_full', 'j_pend', 'g_pur', 'f_pur'];
    var tabNamesMap = {
        sales: 'tabBtnSales',
        outstanding: 'tabBtnOutstanding',
        ledger: 'tabBtnLedger',
        crm: 'tabBtnCRM',
        m_pend: 'tabBtnMillPend',
        m_rec: 'tabBtnMillRec',
        j_full: 'tabBtnJwFull',
        j_pend: 'tabBtnJwPend',
        g_pur: 'tabBtnGreyPur',
        f_pur: 'tabBtnFinishPur'
    };
    var isMillTab = window.isSupplierModuleTab(tabName);
    var custNow = window._currentReportingCustomer;
    var hasPartySelected = Boolean((custNow && custNow.c !== 'ALL') || (window._mjSelectedParty && window._mjSelectedParty.trim()));

    var millOnlyEl = document.getElementById('custRepMillOnlyControls');
    if (millOnlyEl) millOnlyEl.style.display = (isMillTab && hasPartySelected) ? 'block' : 'none';
    var qActRow = document.getElementById('wsTopReportActions');
    if (qActRow) qActRow.style.display = (window._wsActiveMode === 'reports' && hasPartySelected) ? 'inline-flex' : 'none';
    var crmBox = document.getElementById('custRepUnifiedCRMContainer');
    if (crmBox) crmBox.style.display = (hasPartySelected && !isSelfService && !isAgentUser) ? 'block' : 'none';
    var dateBar = document.getElementById('custRepDateBar');
    if (dateBar) dateBar.style.display = hasPartySelected ? 'flex' : 'none';

    if (typeof window.syncUnifiedReportHeader === 'function') {
        window.syncUnifiedReportHeader(tabName);
    }
    if (typeof window.updateVisibleReportModuleTabs === 'function') {
        window.updateVisibleReportModuleTabs();
    }

    var prevTab = window._prevCustomerReportTab || '';
    window._prevCustomerReportTab = tabName;

    // Firm selector: show on Ledger (default Durga Sarees), hide on Outstanding & Mill
    var firmWrapper = document.getElementById('custRepFirmWrapper');
    if (firmWrapper) {
        firmWrapper.style.display = (tabName === 'ledger') ? 'flex' : 'none';
    }

    var fromEl = document.getElementById('repFromDate');
    var toEl = document.getElementById('repToDate');
    var today = new Date().toISOString().slice(0, 10);

    // When switching to Ledger or Purchase reports, ensure full financial year is displayed
    if (tabName === 'ledger' && fromEl && (!fromEl.value || fromEl.value > '2026-04-01')) {
        fromEl.value = '2026-04-01';
        if (toEl) toEl.value = today;
        if (typeof window._highlightRepDatePreset === 'function') window._highlightRepDatePreset('fy');
    }

    if (isMillTab) {
        window._mjActiveTab = tabName;
        window._mjColMenuOpen = false;
        if (tabName === 'm_pend' || tabName === 'm_rec') {
            if (!window._mjQualityUserToggled) {
                window._mjQualityWise = true;
                window._mjQualitySummaryOnly = true;
            }
        }
        if (prevTab !== tabName) window._mjCustomDateApplied = false;
        if (!window._mjCustomDateApplied && fromEl && toEl) {
            if (tabName === 'm_pend' || tabName === 'j_pend') {
                fromEl.value = '';
                toEl.value = '';
                if (typeof window._highlightRepDatePreset === 'function') window._highlightRepDatePreset('all');
            } else if (tabName === 'g_pur' || tabName === 'f_pur') {
                fromEl.value = '2026-04-01';
                toEl.value = today;
                if (typeof window._highlightRepDatePreset === 'function') window._highlightRepDatePreset('fy');
            } else {
                var dPast3m = new Date(Date.now() - (90 * 24 * 60 * 60 * 1000)).toISOString().slice(0, 10);
                fromEl.value = dPast3m;
                toEl.value = today;
                if (typeof window._highlightRepDatePreset === 'function') window._highlightRepDatePreset('3m');
            }
        }
        window.initMillJobWorkHub(false);
        return;
    }

    window.renderCustomerReportActiveTab();
};

// 8b. Date Range Filter Handlers
window.applyReportDateFilter = function () {
    if (window.isSupplierModuleTab(window._activeCustomerReportTab)) {
        window._mjCustomDateApplied = true;
        window.renderMillJobWorkTable();
        return;
    }
    window.renderCustomerReportActiveTab();
};

window.toggleCustRepCustomDates = function (forceShow) {
    var box = document.getElementById('custRepCustomDateInputs');
    if (!box) return;
    if (forceShow === true) box.style.display = 'flex';
    else if (forceShow === false) box.style.display = 'none';
    else box.style.display = (box.style.display === 'none' || !box.style.display) ? 'flex' : 'none';
};

window._highlightRepDatePreset = function (preset) {
    document.querySelectorAll('.rep-date-preset-btn').forEach(function (b) {
        var active = (b.getAttribute('data-preset') === preset);
        b.style.background = active ? '#fdf2f8' : '#fff';
        b.style.borderColor = active ? '#fbcfe8' : '#cbd5e1';
        b.style.color = active ? '#be185d' : '#334155';
        b.style.fontWeight = active ? '700' : '600';
    });
};

window.setReportDatePreset = function (preset) {
    var fromEl = document.getElementById('repFromDate');
    var toEl = document.getElementById('repToDate');
    if (!fromEl || !toEl) return;

    var today = new Date().toISOString().slice(0, 10);
    if (preset === '3m') {
        var dPast = new Date(Date.now() - (90 * 24 * 60 * 60 * 1000));
        fromEl.value = dPast.toISOString().slice(0, 10);
        toEl.value = today;
    } else if (preset === '6m') {
        var dPast6 = new Date(Date.now() - (180 * 24 * 60 * 60 * 1000));
        fromEl.value = dPast6.toISOString().slice(0, 10);
        toEl.value = today;
    } else if (preset === 'fy') {
        fromEl.value = '2026-04-01';
        toEl.value = '2027-03-31';
    } else if (preset === 'month') {
        var dPast30 = new Date(Date.now() - (30 * 24 * 60 * 60 * 1000));
        fromEl.value = dPast30.toISOString().slice(0, 10);
        toEl.value = today;
    } else if (preset === 'all') {
        fromEl.value = '';
        toEl.value = '';
    }
    window._highlightRepDatePreset(preset);
    if (preset === '3m' || preset === '6m') {
        window.toggleCustRepCustomDates(true);
    } else {
        window.toggleCustRepCustomDates(false);
    }
    window.applyReportDateFilter();
};

window.expandCustRepHeader = function () {
    window._isRepCollapsed = false;
    var col = document.getElementById('custRepCollapsibleHeader');
    var mini = document.getElementById('custRepCollapsedMiniBar');
    if (col) {
        col.style.maxHeight = '650px';
        col.style.opacity = '1';
        col.style.marginBottom = '';
        col.style.pointerEvents = 'auto';
    }
    if (mini) mini.style.display = 'none';
};

window.computeAccountOsBalance = function (acc, repDoc) {
    if (repDoc && Array.isArray(repDoc.outstanding) && repDoc.outstanding.length > 0) {
        var osSum = 0;
        for (var i = 0; i < repDoc.outstanding.length; i++) {
            var r = repDoc.outstanding[i];
            var pVal = Array.isArray(r)
                ? parseFloat(r[6])
                : parseFloat(r && (r.pamt !== undefined ? r.pamt : (r.pending !== undefined ? r.pending : r.bamt)));
            if (!isNaN(pVal)) osSum += pVal;
        }
        return osSum;
    }
    if (repDoc && (!repDoc.outstanding || repDoc.outstanding.length === 0)) {
        if (acc && acc.b !== undefined && acc.b !== null && String(acc.d || '').trim().toUpperCase() === 'CR') {
            return -Math.abs(parseFloat(acc.b) || 0);
        }
        return 0;
    }
    if (!acc || acc.b === undefined || acc.b === null) return 0;
    var mag = Math.abs(parseFloat(acc.b) || 0);
    return (String(acc.d || '').trim().toUpperCase() === 'CR') ? -mag : mag;
};

window.formatOsBalanceBadge = function (balBadge, signedAmt) {
    if (!balBadge) return;
    var val = Number(signedAmt) || 0;
    if (Math.abs(val) < 1) {
        balBadge.innerText = 'OS: Clear';
        balBadge.style.color = '#16a34a';
        balBadge.style.background = '#dcfce7';
    } else if (val > 0) {
        balBadge.innerText = 'OS: ₹ ' + Math.round(val).toLocaleString('en-IN') + ' Dr';
        balBadge.style.color = '#dc2626';
        balBadge.style.background = '#fee2e2';
    } else {
        balBadge.innerText = 'OS: ₹ ' + Math.round(Math.abs(val)).toLocaleString('en-IN') + ' Cr';
        balBadge.style.color = '#16a34a';
        balBadge.style.background = '#dcfce7';
    }
};

// 9. Render Active Report Tab (Exact layouts matching user ERP software)
window.renderCustomerReportActiveTab = async function (isForceRefresh = false) {
    var myCd = {};
    try { myCd = JSON.parse(localStorage.getItem('dsCustomerDetails') || '{}'); } catch (e) { }
    var isSelfService = !window.hasCRMAccess();
    var hasApprovedLinkedAcc = Boolean((myCd.linkedAccount || (myCd.matchedAccounts && myCd.matchedAccounts.length > 0)) && (myCd.isApproved === true || myCd.approvalStatus === 'approved'));
    if (isSelfService && !hasApprovedLinkedAcc) return;

    var area = document.getElementById('custReportContentArea');
    if (!area) return;

    function collapseRepHeader() {
        if (window._isRepCollapsed) return;
        window._isRepCollapsed = true;
        var col = document.getElementById('custRepCollapsibleHeader');
        var mini = document.getElementById('custRepCollapsedMiniBar');
        if (col) {
            col.style.maxHeight = '0px';
            col.style.opacity = '0';
            col.style.marginBottom = '0px';
            col.style.pointerEvents = 'none';
        }
        if (mini) mini.style.display = 'flex';
    }

    area.onpointerdown = function () {
        if (!window._isRepCollapsed && area.scrollTop > 5) {
            collapseRepHeader();
        }
    };

    area.onscroll = function () {
        var st = area.scrollTop;
        if (!window._isRepCollapsed && st > 5) {
            collapseRepHeader();
        }
    };

    var cust = window._currentReportingCustomer;
    if (!cust) return;

    var acctSelEl = document.getElementById('custRepAccountSelect');
    var acctWrapEl = document.getElementById('custRepAccountSelectWrapper');
    var isSelectVisible = Boolean(acctWrapEl && acctWrapEl.style.display !== 'none');
    var selectedAcctCode = (isSelectVisible && acctSelEl && acctSelEl.value && acctSelEl.value !== '__MERGED__') ? acctSelEl.value : null;
    if (selectedAcctCode) {
        var matchedCust = (window._compiledCustomersList || []).find(x => x.c === selectedAcctCode || x.n === selectedAcctCode)
            || (window._currentReportingSisterAccounts || []).find(x => x.c === selectedAcctCode || x.n === selectedAcctCode);
        if (matchedCust) cust = matchedCust;
    }

    var rawCode = (selectedAcctCode || cust.c || cust.n || '');
    try { rawCode = decodeURIComponent(rawCode); } catch (e) { }
    var codeClean = window.sanitizeDocId ? window.sanitizeDocId(rawCode) : String(rawCode).trim().toUpperCase().replace(/[\/\.\s]/g, '_');

    var isAgentUser = !window.hasCRMAccess() && Boolean(myCd.role === 'agent' || myCd.isAgent || (myCd.linkedAccount && String(myCd.linkedAccount).startsWith('AG')));
    var isTargetAgent = Boolean(cust && (cust.role === 'agent' || cust.isAgent || (cust.atype === '12') || (cust.c && String(cust.c).startsWith('AG'))));
    var isViewingAgent = isAgentUser || isTargetAgent;
    var activeAgentKws = isAgentUser ? (window.getAgentKeywords ? window.getAgentKeywords(myCd) : []) : (isTargetAgent ? [cust.n, cust.name, cust.c, cust.code].filter(Boolean).map(x => String(x).trim().toUpperCase()) : []);

    function matchesAgentBill(val) {
        if (!isViewingAgent) return true;
        if (!val || activeAgentKws.length === 0) return false;
        var normVal = String(val).trim().toUpperCase().replace(/\./g, ' ').replace(/\s+/g, ' ').trim();
        if (normVal.length < 2 || ['-', '.', 'NA', 'N/A', 'DIRECT', 'SELF', 'NONE'].includes(normVal)) return false;
        return activeAgentKws.some(kw => {
            var normKw = String(kw || '').trim().toUpperCase().replace(/\./g, ' ').replace(/\s+/g, ' ').trim();
            if (!normKw || normKw.length < 2) return false;
            return normVal.includes(normKw) || (normKw.length >= 3 && normKw.includes(normVal));
        });
    }

    window._accountingReportsCache = window._accountingReportsCache || {};

    // Instant Stale-While-Revalidate Cache (renders immediately if any cache exists, refreshes silently if > 2h)
    var TWO_HOURS = 2 * 60 * 60 * 1000;
    var bgRefreshCodes = [];
    var isMergedView = Boolean(isSelectVisible && acctSelEl && acctSelEl.value === '__MERGED__' && window._currentReportingSisterAccounts && window._currentReportingSisterAccounts.length > 1);

    var agentBrokeredParties = [];
    var isAgentMergedView = false;
    if (isViewingAgent && isTargetAgent && !isMergedView) {
        var agPool = [];
        if (!isAgentUser && Array.isArray(window._activeAgentBrokeredParties) && window._activeAgentBrokeredParties.length > 0) {
            agPool = window._activeAgentBrokeredParties;
        } else if (isAgentUser && Array.isArray(window._agentCustomersList) && window._agentCustomersList.length > 0) {
            agPool = window._agentCustomersList;
        } else if (Array.isArray(window._compiledCustomersList) && activeAgentKws.length > 0 && typeof window.customerMatchesAgent === 'function') {
            agPool = window._compiledCustomersList.filter(function (c) {
                return !window.isAgentAccount(c) && window.customerMatchesAgent(c, activeAgentKws);
            });
        }
        if (agPool.length > 0) {
            agentBrokeredParties = agPool.slice().sort(function (a, b) {
                var aAct = (a.ho || a.hs || (Number(a.pb) || 0) > 0 || Math.abs(Number(a.b) || 0) > 0) ? 1 : 0;
                var bAct = (b.ho || b.hs || (Number(b.pb) || 0) > 0 || Math.abs(Number(b.b) || 0) > 0) ? 1 : 0;
                if (aAct !== bAct) return bAct - aAct;
                var aBal = Math.abs(Number(a.pb || a.b) || 0);
                var bBal = Math.abs(Number(b.pb || b.b) || 0);
                if (aBal !== bBal) return bBal - aBal;
                return String(a.n || a.c || '').localeCompare(String(b.n || b.c || ''));
            });
            isAgentMergedView = true;
        }
    }

    function hydrateReportFromLocal(targetClean) {
        if (!targetClean) return false;
        if (isForceRefresh) return false;
        if (window._accountingReportsCache[targetClean]) return true;
        try {
            var rawCache = localStorage.getItem("ds_rep_cache_" + targetClean);
            if (rawCache) {
                var parsedCache = JSON.parse(rawCache);
                var expectedSync = window._accountingLastSyncedAt || window._dirLoadedSyncedAt || '';
                if (parsedCache && parsedCache.data) {
                    if (expectedSync && parsedCache.syncedAt && parsedCache.syncedAt !== expectedSync) {
                        try { localStorage.removeItem("ds_rep_cache_" + targetClean); } catch (e) { }
                        return false;
                    }
                    window._accountingReportsCache[targetClean] = parsedCache.data;
                    if (Date.now() - (parsedCache.cachedAt || 0) >= TWO_HOURS && bgRefreshCodes.indexOf(targetClean) === -1) {
                        bgRefreshCodes.push(targetClean);
                    }
                    return true;
                }
            }
        } catch (e) { }
        return false;
    }

    var needFetchSet = new Set();
    if (isForceRefresh || !hydrateReportFromLocal(codeClean)) {
        needFetchSet.add(codeClean);
    }

    if (isMergedView) {
        window._currentReportingSisterAccounts.forEach(function (sAcc) {
            var sCode = sAcc.c || sAcc.code || sAcc.n || sAcc.name || '';
            var sClean = window.sanitizeDocId ? window.sanitizeDocId(sCode) : String(sCode).trim().toUpperCase().replace(/[\/\.\s]/g, '_');
            if (sClean && (isForceRefresh || !hydrateReportFromLocal(sClean))) {
                needFetchSet.add(sClean);
            }
        });
    } else if (isAgentMergedView) {
        var agFetchBudget = 60;
        agentBrokeredParties.forEach(function (bAcc) {
            var bCode = bAcc.c || bAcc.code || bAcc.n || bAcc.name || '';
            var bClean = window.sanitizeDocId ? window.sanitizeDocId(bCode) : String(bCode).trim().toUpperCase().replace(/[\/\.\s]/g, '_');
            if (!bClean) return;
            var hasLocal = !isForceRefresh && hydrateReportFromLocal(bClean);
            if (!hasLocal && agFetchBudget > 0) {
                var hasSignal = Boolean(bAcc.ho || bAcc.hs || (Number(bAcc.pb) || 0) > 0 || Math.abs(Number(bAcc.b) || 0) > 0);
                if (hasSignal || isAgentUser || agFetchBudget > 35) {
                    needFetchSet.add(bClean);
                    agFetchBudget--;
                }
            }
        });
    }

    window._selfAccountingCustomersCache = window._selfAccountingCustomersCache || {};
    var custMetaFetchSet = new Set();
    function queueCustMetaIfMissing(accObj, accClean) {
        if (!accClean || (accObj && accObj._isSupplier) || window.isAgentAccount(accObj)) return;
        if (window._selfAccountingCustomersCache[accClean]) {
            Object.assign(accObj, window._selfAccountingCustomersCache[accClean]);
            return;
        }
        if (accObj && accObj.b === undefined && !isViewingAgent) {
            custMetaFetchSet.add(accClean);
        }
    }
    queueCustMetaIfMissing(cust, codeClean);
    if (isMergedView) {
        window._currentReportingSisterAccounts.forEach(function (sAcc) {
            var sCode = sAcc.c || sAcc.code || sAcc.n || sAcc.name || '';
            var sClean = window.sanitizeDocId ? window.sanitizeDocId(sCode) : String(sCode).trim().toUpperCase().replace(/[\/\.\s]/g, '_');
            queueCustMetaIfMissing(sAcc, sClean);
        });
    }

    if (needFetchSet.size > 0 || custMetaFetchSet.size > 0) {
        var fetchList = Array.from(needFetchSet);
        var custMetaList = Array.from(custMetaFetchSet);
        if (fetchList.length > 0) {
            area.innerHTML = isMergedView
                ? `<div style="text-align:center; padding:40px 20px; color:#6b7280; font-size:13px;"><i class="fas fa-spinner fa-spin" style="font-size:24px; color:var(--myntra-pink); margin-bottom:10px;"></i><div style="font-weight:600; color:#374151;">Merging Reports for ${window._currentReportingSisterAccounts.length} Accounts...</div><div style="font-size:11px; margin-top:4px;">Retrieving ledger, sales bills, and transport...</div></div>`
                : (isAgentMergedView
                    ? `<div style="text-align:center; padding:40px 20px; color:#6b7280; font-size:13px;"><i class="fas fa-spinner fa-spin" style="font-size:24px; color:var(--myntra-pink); margin-bottom:10px;"></i><div style="font-weight:600; color:#374151;">Merging Agent Report (${agentBrokeredParties.length} Parties)...</div><div style="font-size:11px; margin-top:4px;">Collecting brokered Finish Sales, Bills &amp; Outstanding...</div></div>`
                    : `<div style="text-align:center; padding:40px 20px; color:#6b7280; font-size:13px;"><i class="fas fa-spinner fa-spin" style="font-size:24px; color:var(--myntra-pink); margin-bottom:10px;"></i><div style="font-weight:600; color:#374151;">Loading Cloud ERP Report...</div><div style="font-size:11px; margin-top:4px;">Retrieving on-demand ledger, sales bills, and transport...</div></div>`);
        }
        try {
            var token = await getCachedAuthToken();
            var headers = token ? { 'Authorization': 'Bearer ' + token } : {};
            var primaryErrorStatus = null;
            var fetchOneReportDoc = async function (tClean) {
                try {
                    var tUrl = "https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/AccountingReports/" + encodeURIComponent(tClean);
                    var tRes = await (window.fetchWithRetry ? window.fetchWithRetry(tUrl, { headers: headers, cache: 'no-store' }, 1) : fetch(tUrl, { headers: headers, cache: 'no-store' }));
                    if (tRes && (tRes.status === 401 || tRes.status === 403) && typeof getCachedAuthToken === 'function') {
                        var freshTok = await getCachedAuthToken(true).catch(() => '');
                        if (freshTok) {
                            tRes = await fetch(tUrl, { headers: { 'Authorization': 'Bearer ' + freshTok }, cache: 'no-store' });
                        }
                    }
                    if (tRes && tRes.ok) {
                        var tDoc = await tRes.json();
                        var tParsed = window.parseFirestoreReportDoc(tDoc);
                        window._accountingReportsCache[tClean] = tParsed;
                        try {
                            localStorage.setItem("ds_rep_cache_" + tClean, JSON.stringify({ data: tParsed, cachedAt: Date.now(), syncedAt: window._accountingLastSyncedAt || window._dirLoadedSyncedAt || '' }));
                        } catch (e) { }
                    } else if (tRes && tRes.status === 404) {
                        window._accountingReportsCache[tClean] = { finishSales: [], outstanding: [], ledger: [], bills: {} };
                    } else if (tClean === codeClean) {
                        primaryErrorStatus = tRes ? tRes.status : 'error';
                    } else if (!window._accountingReportsCache[tClean]) {
                        window._accountingReportsCache[tClean] = { finishSales: [], outstanding: [], ledger: [], bills: {} };
                    }
                } catch (err) {
                    if (tClean === codeClean && !window._accountingReportsCache[tClean]) {
                        primaryErrorStatus = 'network';
                    } else if (!window._accountingReportsCache[tClean]) {
                        window._accountingReportsCache[tClean] = { finishSales: [], outstanding: [], ledger: [], bills: {} };
                    }
                }
            };
            for (var fi = 0; fi < fetchList.length; fi += 8) {
                if (cust !== window._currentReportingCustomer) return;
                await Promise.all(fetchList.slice(fi, fi + 8).map(fetchOneReportDoc));
            }
            if (custMetaList.length > 0 && cust === window._currentReportingCustomer) {
                await Promise.all(custMetaList.map(async function (mClean) {
                    try {
                        var cUrl = "https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/AccountingCustomers/" + encodeURIComponent(mClean);
                        var cRes = await (window.fetchWithRetry ? window.fetchWithRetry(cUrl, { headers: headers, cache: 'no-store' }, 1) : fetch(cUrl, { headers: headers, cache: 'no-store' }));
                        if (cRes && cRes.ok) {
                            var cDoc = await cRes.json();
                            var parsedCust = window.parseFirestoreCustomerDoc(cDoc);
                            if (parsedCust) {
                                window._selfAccountingCustomersCache[mClean] = parsedCust;
                                if ((window.sanitizeDocId ? window.sanitizeDocId(cust.c || '') : '') === mClean) Object.assign(cust, parsedCust);
                                if (Array.isArray(window._currentReportingSisterAccounts)) {
                                    window._currentReportingSisterAccounts.forEach(function (sa) {
                                        var saClean = window.sanitizeDocId ? window.sanitizeDocId(sa.c || sa.code || '') : '';
                                        if (saClean === mClean) Object.assign(sa, parsedCust);
                                    });
                                }
                            }
                        }
                    } catch (e) { }
                }));
            }
            if (primaryErrorStatus && !window._accountingReportsCache[codeClean]) {
                var isOffRep = (primaryErrorStatus === 'network') || (typeof navigator !== 'undefined' && navigator.onLine === false);
                if (!isOffRep && typeof window.logAppError === 'function') {
                    window.logAppError('ERP Report Load Error', (cust.c || codeClean || '') + ' | status: ' + primaryErrorStatus);
                }
                area.innerHTML = `
                <div style="text-align:center; padding:40px 20px; color:#dc2626; font-size:13px;">
                  <i class="fas fa-exclamation-circle" style="font-size:28px; margin-bottom:8px;"></i>
                  <div style="font-weight:bold;">Report Temporarily Unavailable</div>
                  <div style="font-size:11px; color:#64748b; margin-top:4px;">Could not load report from cloud server (${primaryErrorStatus === 'network' ? 'network error' : 'HTTP ' + primaryErrorStatus}).</div>
                  <button type="button" onclick="window.renderCustomerReportActiveTab(true)" style="margin-top:12px; background:var(--myntra-pink); color:#fff; border:none; padding:6px 14px; border-radius:6px; font-size:11px; font-weight:bold; cursor:pointer;">
                    <i class="fas fa-sync-alt"></i> Retry Loading
                  </button>
                </div>`;
                return;
            }
        } catch (e) {
            console.warn("Could not fetch AccountingReports on-demand:", e);
            return;
        }
    } else if (bgRefreshCodes.length > 0 && !window._repBgRefreshing) {
        window._repBgRefreshing = true;
        (async function (codesToRefresh, expectedRawCode) {
            try {
                var token = await getCachedAuthToken();
                var headers = token ? { 'Authorization': 'Bearer ' + token } : {};
                var anyUpdated = false;
                await Promise.all(codesToRefresh.map(async function (rClean) {
                    try {
                        var rUrl = "https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/AccountingReports/" + encodeURIComponent(rClean);
                        var rRes = await (window.fetchWithRetry ? window.fetchWithRetry(rUrl, { headers: headers }, 1) : fetch(rUrl, { headers: headers }));
                        if (rRes && rRes.ok) {
                            var rDoc = await rRes.json();
                            var rParsed = window.parseFirestoreReportDoc(rDoc);
                            var prevStr = JSON.stringify(window._accountingReportsCache[rClean] || {});
                            var nextStr = JSON.stringify(rParsed || {});
                            window._accountingReportsCache[rClean] = rParsed;
                            try { localStorage.setItem("ds_rep_cache_" + rClean, JSON.stringify({ data: rParsed, cachedAt: Date.now() })); } catch (e) { }
                            if (prevStr !== nextStr) anyUpdated = true;
                        }
                    } catch (e) { }
                }));
                if (anyUpdated) {
                    var repModal = document.getElementById('customerWorkspaceModal') || document.getElementById('customerDetailReportsModal');
                    var isRepVis = Boolean(repModal && repModal.style.display === 'flex' && (repModal.id !== 'customerWorkspaceModal' || window._wsActiveMode === 'reports'));
                    var curCust = window._currentReportingCustomer;
                    if (isRepVis && curCust && (curCust.c === expectedRawCode || curCust.n === expectedRawCode)) {
                        window.renderCustomerReportActiveTab(false);
                    }
                }
            } catch (e) { } finally {
                window._repBgRefreshing = false;
            }
        })(bgRefreshCodes.slice(), rawCode);
    }

    var partyRep = window._accountingReportsCache[codeClean] || { finishSales: [], outstanding: [], ledger: [], bills: {} };
    if (cust !== window._currentReportingCustomer) return;
    if (typeof window.updateVisibleReportModuleTabs === 'function') {
        setTimeout(window.updateVisibleReportModuleTabs, 0);
    }

    if (isMergedView && Array.isArray(window._currentReportingSisterAccounts)) {

        var mergedFs = [];
        var mergedOs = [];
        var mergedLedger = [];
        var mergedBills = {};
        var totDeb = 0;
        var sisterDispatchMap = new Map();
        window._currentReportingSisterAccounts.forEach(function (sAcc) {
            var sCode = sAcc.c || sAcc.code || sAcc.n || sAcc.name || '';
            var sClean = window.sanitizeDocId ? window.sanitizeDocId(sCode) : String(sCode).trim().toUpperCase().replace(/[\/\.\s]/g, '_');
            var sRep = window._accountingReportsCache[sClean] || { finishSales: [], outstanding: [], ledger: [], bills: {} };
            if (sRep.bills && typeof sRep.bills === 'object') {
                Object.assign(mergedBills, sRep.bills);
            }
            var pLabel = sAcc.n || sAcc.name || sAcc.c || sAcc.code || '';
            var isAccAgent = Boolean(sAcc.role === 'agent' || sAcc.isAgent || sAcc.atype === '12' || (sAcc.c && String(sAcc.c).startsWith('AG')));
            var sDispatchAmt = 0;
            var sDispatchPcs = 0;
            (sRep.finishSales || []).forEach(function (r) {
                var bBroker = Array.isArray(r) ? r[16] : (r && (r.haste || r.ag || r.agent || r.broker));
                if (isViewingAgent && !matchesAgentBill(bBroker)) return;
                if (Array.isArray(r)) {
                    var rowCopy = r.slice();
                    if (!isAccAgent) {
                        rowCopy[18] = pLabel;
                    }
                    rowCopy.party = rowCopy[18] || pLabel;
                    mergedFs.push(rowCopy);
                    sDispatchAmt += (parseFloat(r[10]) || parseFloat(r[9]) || 0);
                    sDispatchPcs += (parseInt(r[6]) || 0);
                } else if (r && typeof r === 'object') {
                    var rowCopy = Object.assign({}, r);
                    if (!rowCopy.party && !isAccAgent) {
                        rowCopy.party = pLabel;
                    }
                    mergedFs.push(rowCopy);
                    sDispatchAmt += (parseFloat(r.amt || r.net || r.bamt) || 0);
                    sDispatchPcs += (parseInt(r.pcs || r.tpcs) || 0);
                }
            });
            var accLedBal = Math.abs(window.computeAccountOsBalance(sAcc, sRep));
            var accFinalBal = Math.max(accLedBal, Math.abs(Number(sAcc.b) || 0), Number(sAcc.pb) || 0);
            sisterDispatchMap.set(sCode, { bal: accFinalBal, amt: sDispatchAmt, pcs: sDispatchPcs, count: (sRep.finishSales || []).length, acc: sAcc });
            (sRep.outstanding || []).forEach(function (r) {
                var rAg = r && (r.ag || r.agent || r.broker || (Array.isArray(r) ? r[9] : ''));
                if (isViewingAgent && !matchesAgentBill(rAg)) return;
                if (r && typeof r === 'object') {
                    var osCopy = Object.assign({}, r);
                    if (!osCopy.party && !isAccAgent) osCopy.party = pLabel;
                    mergedOs.push(osCopy);
                } else if (Array.isArray(r)) {
                    var osCopy = r.slice();
                    if (!osCopy[10] && !isAccAgent) osCopy[10] = pLabel;
                    if (!osCopy.party && !isAccAgent) osCopy.party = osCopy[10] || pLabel;
                    mergedOs.push(osCopy);
                }
            });
            (sRep.ledger || []).forEach(function (r) {
                if (Array.isArray(r)) {
                    var lCopy = r.slice();
                    lCopy[2] = (r[2] ? r[2] + ' ' : '') + `[${pLabel}]`;
                    mergedLedger.push(lCopy);
                } else if (r && typeof r === 'object') {
                    var lCopy = Object.assign({}, r);
                    lCopy.t = (lCopy.t ? lCopy.t + ' ' : '') + `[${pLabel}]`;
                    mergedLedger.push(lCopy);
                }
            });
            totDeb += window.computeAccountOsBalance(sAcc, sRep);
        });

        mergedFs.sort((a, b) => {
            var da = Array.isArray(a) ? (a[0] || '') : (a.date || a.d || '');
            var db = Array.isArray(b) ? (b[0] || '') : (b.date || b.d || '');
            return String(db).localeCompare(String(da));
        });
        mergedLedger.sort((a, b) => {
            var da = Array.isArray(a) ? (a[0] || '') : (a.d || a.date || '');
            var db = Array.isArray(b) ? (b[0] || '') : (b.d || b.date || '');
            return String(da).localeCompare(String(db));
        });

        var isTargetAgentRep = Boolean(cust && (cust.role === 'agent' || cust.isAgent || cust.atype === '12' || (cust.c && String(cust.c).startsWith('AG'))));
        if (!isTargetAgentRep && sisterDispatchMap.size > 0) {
            var highestSisterObj = Array.from(sisterDispatchMap.values()).sort(function (a, b) {
                if ((b.bal || 0) !== (a.bal || 0)) return (b.bal || 0) - (a.bal || 0);
                if (b.amt !== a.amt) return b.amt - a.amt;
                if (b.pcs !== a.pcs) return b.pcs - a.pcs;
                return b.count - a.count;
            })[0];
            if (highestSisterObj && highestSisterObj.acc) {
                var topAcc = highestSisterObj.acc;
                var nameEl = document.getElementById('custRepName');
                if (nameEl) nameEl.innerText = topAcc.n || topAcc.c;
                var cityEl = document.getElementById('custRepCity');
                if (cityEl) {
                    cityEl.innerHTML = topAcc.ct ? `<i class="fas fa-map-marker-alt" style="color:#ef4444; font-size:9px;"></i> ${escHtml(topAcc.ct)}` : '';
                    cityEl.style.display = topAcc.ct ? 'inline-flex' : 'none';
                }
                var gstEl = document.getElementById('custRepGst');
                if (gstEl) {
                    gstEl.innerText = topAcc.g ? `GST: ${topAcc.g}` : '';
                    gstEl.style.display = topAcc.g ? 'inline-flex' : 'none';
                }
                var agRow = document.getElementById('custRepAgentRow');
                var agNameEl = document.getElementById('custRepAgentName');
                var agVal = topAcc.ag || topAcc.agent || (Array.isArray(topAcc.agents) && topAcc.agents.length > 0 ? topAcc.agents.join(', ') : '');
                if (agRow && agNameEl) {
                    if (agVal) {
                        agNameEl.innerText = agVal;
                        agRow.style.display = 'inline-flex';
                    } else {
                        agRow.style.display = 'none';
                    }
                }
                window._lastActiveCallName = topAcc.n || topAcc.c;
                window._currentReportingCustomer = topAcc;
                if (!isSelfService && topAcc.c !== cust.c && typeof window.selectPartyForOrder === 'function' && !topAcc._isSupplier) {
                    window.selectPartyForOrder(topAcc);
                }
            }
        }
        partyRep = { finishSales: mergedFs, outstanding: mergedOs, ledger: mergedLedger, bills: mergedBills, isMerged: true };

        var balBadge = document.getElementById('custRepBalBadge');
        if (balBadge) {
            window.formatOsBalanceBadge(balBadge, totDeb);
        }
    } else if (isAgentMergedView && agentBrokeredParties.length > 0) {
        var agMergedFs = [];
        var agMergedOs = [];
        var agMergedBills = {};
        var seenAgFsKeys = new Set();
        var seenAgOsKeys = new Set();
        var agCustSummaryMap = {};
        var partyMetaByKey = {};
        agentBrokeredParties.forEach(function (bp) {
            var bc = String(bp.c || bp.code || '').trim().toUpperCase();
            var bn = String(bp.n || bp.name || '').trim().toUpperCase();
            if (bc) partyMetaByKey[bc] = bp;
            if (bn) partyMetaByKey[bn] = bp;
        });

        function touchAgCustSummary(pCode, pName, pCity) {
            var k = String(pCode || pName || '').trim().toUpperCase();
            if (!k) return null;
            if (!agCustSummaryMap[k]) {
                agCustSummaryMap[k] = { code: pCode || pName, name: pName || pCode, city: pCity || '', salesBills: new Set(), salesAmt: 0, osCount: 0, osAmt: 0 };
            } else if (pCity && !agCustSummaryMap[k].city) {
                agCustSummaryMap[k].city = pCity;
            }
            return agCustSummaryMap[k];
        }

        function stampAndPushAgSales(r, pName, pCity, pCode) {
            var bno = String((Array.isArray(r) ? r[1] : (r && (r.bno || r.bill))) || '').trim();
            var dt = String((Array.isArray(r) ? r[0] : (r && (r.date || r.d))) || '').trim();
            var item = String((Array.isArray(r) ? r[2] : (r && (r.item || r.scr))) || '').trim();
            var pcs = Array.isArray(r) ? (parseInt(r[6]) || 0) : (parseInt(r && (r.pcs || r.tpcs)) || 0);
            var gross = Array.isArray(r) ? (parseFloat(r[9]) || 0) : (parseFloat(r && (r.amt || r.gross)) || 0);
            var billAmt = Array.isArray(r) ? (parseFloat(r[10]) || gross || 0) : (parseFloat(r && (r.bamt || r.net || r.amt)) || gross || 0);
            var isFirstRow = Array.isArray(r) ? (r[17] === true || r[17] === undefined) : true;
            var dedupKey = bno + '|' + dt + '|' + item + '|' + pcs + '|' + gross.toFixed(2);
            if (seenAgFsKeys.has(dedupKey)) return;
            seenAgFsKeys.add(dedupKey);
            if (Array.isArray(r)) {
                var rc = r.slice();
                if (pName) rc[18] = pName;
                rc.party = pName || rc[18] || '';
                rc.partyCity = pCity || '';
                rc.partyCode = pCode || '';
                agMergedFs.push(rc);
            } else if (r && typeof r === 'object') {
                var ro = Object.assign({}, r);
                if (pName) ro.party = pName;
                ro.partyCity = pCity || ro.partyCity || '';
                ro.partyCode = pCode || ro.partyCode || '';
                agMergedFs.push(ro);
            }
            var bUp = bno.toUpperCase();
            var isCn = bUp.includes('/CS') || bUp.includes('/GR') || bUp.includes('/CN') || bUp.includes('/CR') || bUp.endsWith('CS') || bUp.endsWith('GR');
            if (!isCn && pName) {
                var sumObj = touchAgCustSummary(pCode, pName, pCity);
                if (sumObj) {
                    if (bno) sumObj.salesBills.add(bno);
                    if (isFirstRow) sumObj.salesAmt += billAmt;
                }
            }
        }

        function stampAndPushAgOs(r, pName, pCity, pCode) {
            var dt = Array.isArray(r) ? (r[0] || '') : (r.dt || r.d || r.date || '');
            var bno = String(Array.isArray(r) ? (r[1] || '') : (r.bno || r.bill || r.b || '')).trim();
            var pamt = Array.isArray(r) ? (parseFloat(r[6]) || 0) : (parseFloat(r.pamt !== undefined ? r.pamt : (r.pending || r.bamt || 0)));
            var dedupKey = bno + '|' + dt + '|' + pamt.toFixed(2);
            if (seenAgOsKeys.has(dedupKey)) return;
            seenAgOsKeys.add(dedupKey);
            if (Array.isArray(r)) {
                var oc = r.slice();
                if (pName) oc[10] = pName;
                oc.party = pName || oc[10] || '';
                oc.partyCity = pCity || '';
                oc.partyCode = pCode || '';
                agMergedOs.push(oc);
            } else if (r && typeof r === 'object') {
                var oo = Object.assign({}, r);
                if (pName) oo.party = pName;
                oo.partyCity = pCity || oo.partyCity || '';
                oo.partyCode = pCode || oo.partyCode || '';
                agMergedOs.push(oo);
            }
            if (pName) {
                var sumObj = touchAgCustSummary(pCode, pName, pCity);
                if (sumObj) {
                    sumObj.osCount += 1;
                    sumObj.osAmt += pamt;
                }
            }
        }

        agentBrokeredParties.forEach(function (bAcc) {
            var bCode = String(bAcc.c || bAcc.code || bAcc.n || bAcc.name || '').trim();
            var bName = String(bAcc.n || bAcc.name || bCode).trim();
            var bCity = String(bAcc.ct || bAcc.city || '').trim();
            var bClean = window.sanitizeDocId ? window.sanitizeDocId(bCode) : String(bCode).trim().toUpperCase().replace(/[\/\.\s]/g, '_');
            var bRep = window._accountingReportsCache[bClean];
            if (!bRep) return;
            if (bRep.bills && typeof bRep.bills === 'object') Object.assign(agMergedBills, bRep.bills);
            (bRep.finishSales || bRep.fs || []).forEach(function (r) {
                var bBroker = Array.isArray(r) ? r[16] : (r && (r.haste || r.ag || r.agent || r.broker));
                var effBroker = bBroker || bAcc.ag || bAcc.agent || '';
                if (!matchesAgentBill(effBroker)) return;
                stampAndPushAgSales(r, bName, bCity, bCode);
            });
            (bRep.outstanding || bRep.os || []).forEach(function (r) {
                var rAg = (r && (r.ag || r.agent || r.broker || (Array.isArray(r) ? r[9] : ''))) || bAcc.ag || bAcc.agent || '';
                if (!matchesAgentBill(rAg)) return;
                stampAndPushAgOs(r, bName, bCity, bCode);
            });
        });

        // Also include any rows stored directly on AccountingReports/<agentDocId> (do not drop rows if r[16] is empty)
        if (partyRep.bills && typeof partyRep.bills === 'object') Object.assign(agMergedBills, partyRep.bills);
        (partyRep.finishSales || partyRep.fs || []).forEach(function (r) {
            var bno = String((Array.isArray(r) ? r[1] : (r && (r.bno || r.bill))) || '').trim();
            var billMeta = bno && agMergedBills[bno];
            var billParty = Array.isArray(billMeta) ? (billMeta[2] || '') : (billMeta && (billMeta.party || billMeta.name) || '');
            var rawP = String((Array.isArray(r) ? r[18] : (r && r.party)) || billParty || '').trim();
            var matchedMeta = rawP ? (partyMetaByKey[rawP.toUpperCase()] || null) : null;
            var pName = (matchedMeta && (matchedMeta.n || matchedMeta.name)) || rawP || '';
            var pCity = (matchedMeta && (matchedMeta.ct || matchedMeta.city)) || (Array.isArray(r) ? (r[14] || '') : '') || '';
            var pCode = (matchedMeta && (matchedMeta.c || matchedMeta.code)) || rawP || '';
            stampAndPushAgSales(r, pName, pCity, pCode);
        });
        (partyRep.outstanding || partyRep.os || []).forEach(function (r) {
            var bno = String(Array.isArray(r) ? (r[1] || '') : (r.bno || r.bill || r.b || '')).trim();
            var billMeta = bno && agMergedBills[bno];
            var billParty = Array.isArray(billMeta) ? (billMeta[2] || '') : (billMeta && (billMeta.party || billMeta.name) || '');
            var rawP = String((Array.isArray(r) ? r[10] : (r && r.party)) || billParty || '').trim();
            var matchedMeta = rawP ? (partyMetaByKey[rawP.toUpperCase()] || null) : null;
            var pName = (matchedMeta && (matchedMeta.n || matchedMeta.name)) || rawP || '';
            var pCity = (matchedMeta && (matchedMeta.ct || matchedMeta.city)) || (Array.isArray(r) ? (r[8] || '') : (r.ct || '')) || '';
            var pCode = (matchedMeta && (matchedMeta.c || matchedMeta.code)) || rawP || '';
            stampAndPushAgOs(r, pName, pCity, pCode);
        });

        agMergedFs.sort(function (a, b) {
            var da = Array.isArray(a) ? (a[0] || '') : (a.date || a.d || '');
            var db = Array.isArray(b) ? (b[0] || '') : (b.date || b.d || '');
            return String(db).localeCompare(String(da));
        });
        var agSummaries = Object.keys(agCustSummaryMap).map(function (k) {
            var s = agCustSummaryMap[k];
            return { code: s.code, name: s.name, city: s.city, salesBillsCount: s.salesBills.size, salesAmt: s.salesAmt, osCount: s.osCount, osAmt: s.osAmt };
        }).sort(function (a, b) {
            if (b.osAmt !== a.osAmt) return b.osAmt - a.osAmt;
            if (b.salesAmt !== a.salesAmt) return b.salesAmt - a.salesAmt;
            return a.name.localeCompare(b.name);
        });
        partyRep = {
            finishSales: agMergedFs,
            outstanding: agMergedOs,
            ledger: partyRep.ledger || [],
            bills: agMergedBills,
            isMerged: true,
            _isAgentMerged: true,
            _agentCustomerSummaries: agSummaries
        };
    }

    window._currentActiveReport = partyRep;
    var callSalesEl = document.getElementById('custRepLastCallSalesCard');
    if (callSalesEl) {
        var recSales = (!isSelfService && window._currentReportIsLiveCall && typeof window.getRecentSalesItems === 'function')
            ? window.getRecentSalesItems(partyRep, 3) : [];
        if (recSales.length > 0) {
            var rowsHtml = recSales.map(function (s) {
                var qtyStr = s.pcs ? (s.pcs + 'pc') : (s.mtr ? (Number(s.mtr).toFixed(1) + 'm') : '');
                var rateStr = s.rate ? (' @ ₹' + Math.round(s.rate)) : '';
                var lrPart = s.lrNo ? `<span style="background:#e0f2fe; color:#0369a1; font-weight:700; padding:1px 5px; border-radius:4px;">LR: ${escHtml(s.lrNo)}</span>` : '<span style="color:#94a3b8;">No LR</span>';
                var billArg = escHtml(s.billNo || '').replace(/'/g, "\\'");
                return `<div onclick="if('${billArg}'&&typeof window.openBillInvoiceModal==='function') window.openBillInvoiceModal('${billArg}');" style="display:flex; justify-content:space-between; align-items:center; gap:6px; font-size:10.5px; padding:3px 0; border-top:1px dashed #fed7aa; cursor:pointer;">
                  <div style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:#1e293b;"><b>${escHtml(s.item || 'Sale')}</b> <span style="color:#64748b;">${escHtml(qtyStr + rateStr)} • ${escHtml(s.shortDate)}</span></div>
                  <div style="flex-shrink:0; display:flex; align-items:center; gap:4px;">${lrPart}${s.transport ? `<span style="color:#475569; font-size:9.5px;">(${escHtml(s.transport.slice(0, 10))})</span>` : ''}</div>
                </div>`;
            }).join('');
            callSalesEl.innerHTML = `<div style="font-size:10px; font-weight:800; color:#c2410c; margin-bottom:2px; display:flex; justify-content:space-between;"><span><i class="fas fa-receipt"></i> Last ${recSales.length} Sales &amp; LR</span><span style="font-weight:600; color:#9a3412;">Live Call</span></div>${rowsHtml}`;
            callSalesEl.style.display = 'block';
        } else {
            callSalesEl.style.display = 'none';
            callSalesEl.innerHTML = '';
        }
    }
    var activeTab = window._activeCustomerReportTab || 'sales';
    var activeAgentFilter = (window._selectedAgentFilter || '').trim().toLowerCase().replace(/\./g, '');

    var agPill = document.getElementById('custRepActiveAgentPill');
    if (agPill) {
        if (activeAgentFilter) {
            agPill.innerHTML = `<i class="fas fa-user-tie"></i> Agent: ${escHtml(window._selectedAgentFilter)} <span onclick="window.clearCustAgentSearch(); window.renderCustomerReportActiveTab();" style="cursor:pointer; margin-left:4px; font-weight:bold; font-size:12px;" title="Clear Agent Filter">&times;</span>`;
            agPill.style.display = 'inline-flex';
        } else {
            agPill.style.display = 'none';
            agPill.innerHTML = '';
        }
    }

    var fromDate = document.getElementById('repFromDate') ? document.getElementById('repFromDate').value : '';
    var toDate = document.getElementById('repToDate') ? document.getElementById('repToDate').value : '';

    function dateInRange(dStr) {
        if (!dStr) return true;
        if (fromDate && dStr < fromDate) return false;
        if (toDate && dStr > toDate) return false;
        return true;
    }

    function fmtDate(dStr) {
        if (!dStr) return '';
        if (window.DS_PDF_REPORT_SPEC && typeof window.DS_PDF_REPORT_SPEC.fmtPdfDateShort === 'function') {
            return window.DS_PDF_REPORT_SPEC.fmtPdfDateShort(dStr);
        }
        var s = String(dStr).trim();
        var parts = s.split(/[\/\-]/);
        if (parts.length === 3) {
            if (parts[0].length === 4) return `${parts[2].slice(0, 2).padStart(2, '0')}-${parts[1].padStart(2, '0')}-${parts[0].slice(-2)}`;
            return `${parts[0].padStart(2, '0')}-${parts[1].padStart(2, '0')}-${parts[2].slice(-2)}`;
        }
        return s;
    }

    if (activeTab === 'crm') {
        window.renderCustomerCRMTab(cust.c, cust.n, cust.ct, cust.p, cust.ag);
        return;
    }

    // Re-verify viewing agent context
    if (!isViewingAgent && cust && (cust.role === 'agent' || cust.isAgent || cust.atype === '12' || (cust.c && String(cust.c).startsWith('AG')))) {
        isTargetAgent = true;
        isViewingAgent = true;
        activeAgentKws = [cust.n, cust.name, cust.c, cust.code].filter(Boolean).map(x => String(x).trim().toUpperCase());
    }

    if (isViewingAgent) {
        var rawOs = partyRep.outstanding || partyRep.os || [];
        var agTotPend = 0;
        rawOs.forEach(function (r) {
            var agName = r.ag || r.agent || r.broker || (Array.isArray(r) ? r[9] : '');
            if (partyRep._isAgentMerged || (!agName && isTargetAgent) || matchesAgentBill(agName)) {
                var pAmt = r.pamt !== undefined ? r.pamt : (r.pending || (Array.isArray(r) ? r[6] : 0));
                agTotPend += (parseFloat(pAmt) || 0);
            }
        });
        var balBadge = document.getElementById('custRepBalBadge');
        if (balBadge) {
            balBadge.innerText = (agTotPend > 0) ? `OS: ₹ ${Math.round(agTotPend).toLocaleString('en-IN')}` : 'OS: Clear';
            balBadge.style.color = (agTotPend > 0) ? '#dc2626' : '#16a34a';
            balBadge.style.background = (agTotPend > 0) ? '#fee2e2' : '#dcfce7';
        }
    } else if (partyRep && partyRep.isMerged) {
        // Handled in merged accounts aggregation
    } else {
        var balBadge = document.getElementById('custRepBalBadge');
        if (balBadge && cust) {
            window.formatOsBalanceBadge(balBadge, window.computeAccountOsBalance(cust, partyRep));
        }
    }

    // ==========================================
    // 📋 REPORT 1: FINISH SALES DETAILED REPORT (Image 1 & 2)
    // ==========================================
    if (activeTab === 'sales') {
        var rawFsList = partyRep.finishSales || partyRep.fs || [];
        // Strictly exclude Credit Notes (/CS, /CN, /CR) and Goods Return (/GR) from Finish Sales Report
        var fsList = rawFsList.filter(r => {
            var b = String(r[1] || '').toUpperCase();
            if (b.includes('/CS') || b.includes('/GR') || b.includes('/CN') || b.includes('/CR') || b.endsWith('CS') || b.endsWith('GR')) return false;
            var bBroker = Array.isArray(r) ? r[16] : (r && (r.haste || r.ag || r.agent || r.broker));
            if (isViewingAgent && !partyRep._isAgentMerged) {
                if (bBroker && !matchesAgentBill(bBroker)) return false;
                if (!bBroker && !isTargetAgent) return false;
            }
            if (activeAgentFilter && !String(bBroker || '').toLowerCase().replace(/\./g, '').includes(activeAgentFilter)) return false;
            return dateInRange(r[0]);
        });

        // Group rows by bill and sort bills descending by date (latest sales first)
        var billGroups = new Map();
        fsList.forEach(r => {
            var bno = r[1] || '';
            if (!billGroups.has(bno)) billGroups.set(bno, []);
            billGroups.get(bno).push(r);
        });
        var sortedBills = Array.from(billGroups.entries()).sort((a, b) => {
            var rowA = a[1][0] || [];
            var rowB = b[1][0] || [];
            var dateCmp = (rowB[0] || '').localeCompare(rowA[0] || '');
            if (dateCmp !== 0) return dateCmp;
            return String(b[0] || '').localeCompare(String(a[0] || ''));
        });
        fsList = sortedBills.flatMap(entry => entry[1]);

        var agentSummaryBarHtml = '';
        if (isViewingAgent && Array.isArray(partyRep._agentCustomerSummaries) && partyRep._agentCustomerSummaries.length > 0) {
            var sumChips = partyRep._agentCustomerSummaries.map(function (cs) {
                var cArg = encodeURIComponent(cs.code || cs.name).replace(/'/g, "%27");
                var subParts = [];
                if (cs.salesAmt > 0) subParts.push('Sales ₹' + Math.round(cs.salesAmt).toLocaleString('en-IN') + ' (' + cs.salesBillsCount + ')');
                if (cs.osAmt > 0) subParts.push('<span style="color:#dc2626; font-weight:700;">OS ₹' + Math.round(cs.osAmt).toLocaleString('en-IN') + '</span>');
                return `<button type="button" onclick="window.openCustomerReportsModal(decodeURIComponent('${cArg}'), false, null, 'sales')" style="text-align:left; background:#fff; border:1px solid #bfdbfe; border-radius:6px; padding:4px 8px; cursor:pointer; font-size:10px; line-height:1.3; box-shadow:0 1px 2px rgba(0,0,0,0.03);">
                  <div style="font-weight:700; color:#1e40af;">${escHtml(cs.name)}${cs.city ? ' <span style="color:#64748b; font-weight:500;">(' + escHtml(cs.city) + ')</span>' : ''}</div>
                  ${subParts.length ? '<div style="color:#475569; font-size:9.5px;">' + subParts.join(' • ') + '</div>' : ''}
                </button>`;
            }).join('');
            agentSummaryBarHtml = `<details open style="margin-bottom:8px; border:1px solid #bfdbfe; border-radius:8px; background:#eff6ff; padding:6px 8px;">
              <summary style="cursor:pointer; font-size:11px; font-weight:800; color:#1e3a8a; user-select:none;"><i class="fas fa-users"></i> Brokered Customers Summary (${partyRep._agentCustomerSummaries.length} active)</summary>
              <div style="display:flex; flex-wrap:wrap; gap:6px; margin-top:6px; max-height:140px; overflow-y:auto;">${sumChips}</div>
            </details>`;
        }

        if (fsList.length === 0) {
            var emptyRangeHint = (fromDate || toDate)
                ? `<div style="margin-top:8px;"><button type="button" onclick="if(document.getElementById('repFromDate'))document.getElementById('repFromDate').value='';if(document.getElementById('repToDate'))document.getElementById('repToDate').value='';window.renderCustomerReportActiveTab();" style="background:#eff6ff; color:#1d4ed8; border:1px solid #bfdbfe; padding:5px 12px; border-radius:6px; font-size:11px; font-weight:700; cursor:pointer;">Show FY 26-27 / All</button></div>`
                : '';
            area.innerHTML = `${agentSummaryBarHtml}
            <div style="text-align:center; padding:32px 20px; color:#64748b; font-size:13px;">
              <i class="fas fa-box-open" style="font-size:28px; color:#cbd5e1; margin-bottom:8px;"></i>
              <div style="font-weight:bold;">No Finish Sales Records Found</div>
              <div style="font-size:11px; color:#94a3b8; margin-top:4px;">No saree sales or transport receipts recorded for ${escHtml(cust.n)}${(fromDate || toDate) ? ' in selected date range' : ''}.</div>
              ${emptyRangeHint}
            </div>`;
            return;
        }

        var totPcs = 0, totMtr = 0, totGross = 0, totBill = 0, totParcels = 0;
        fsList.forEach(r => {
            totPcs += (r[6] || 0);
            totMtr += (r[7] || 0);
            totGross += (r[9] || 0);
            if (r[17] === true || r[17] === undefined) {
                totBill += (r[10] || 0);
                if (r[15]) totParcels += (parseInt(r[15]) || 0);
            }
        });
        var avgRate = (totMtr > 0) ? (totGross / totMtr) : (totPcs > 0 ? (totGross / totPcs) : 0);

        var fsDateText = (fromDate || toDate)
            ? `--- FROM DATE:${fmtDate(fromDate || '2026-04-01')} TO DATE:${fmtDate(toDate || '2027-03-31')}`
            : `--- FINANCIAL YEAR 2026-2027`;

        var fsPartyNames = new Set(fsList.map(r => String((Array.isArray(r) ? r[18] : (r.party || r[18])) || '').trim()).filter(Boolean));
        var hasMultipleParties = fsPartyNames.size > 1;
        var showAgentPartyCol = isViewingAgent;
        var showMergedPartyCol = !showAgentPartyCol && partyRep.isMerged && hasMultipleParties;

        var osPendAttr = totPend > 0 ? totPend.toFixed(2) : '0';
        var html = `
        <div id="erpReportPrintWrapper" data-os-pend-total="${osPendAttr}" style="font-family:'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; font-size:10px; color:#1e293b; width:100%;">
          ${agentSummaryBarHtml}
          <!-- Table Container with Horizontal Scroll -->
          <div style="overflow-x:auto; border:1px solid #cbd5e1; border-radius:6px; background:#fff; box-shadow:0 1px 3px rgba(0,0,0,0.05); -webkit-overflow-scrolling:touch;">
            <table style="min-width:100%; width:max-content; border-collapse:collapse; font-size:10px; text-align:left; white-space:nowrap; table-layout:auto;">
              <thead>
                <tr style="background:#f1f5f9; color:#334155; border-bottom:1.5px solid #cbd5e1; font-weight:bold; font-size:9.5px;">
                  <th style="padding:4px 6px; border-right:1px solid #e2e8f0;">DATE</th>
                  <th style="padding:4px 6px; border-right:1px solid #e2e8f0;">BILL</th>
                  ${showAgentPartyCol ? '<th style="padding:4px 6px; border-right:1px solid #e2e8f0; color:#1e40af; background:#eff6ff; white-space:nowrap;">PARTY NAME</th>' : ''}
                  <th style="padding:4px 6px; border-right:1px solid #e2e8f0;">SCREEN NAME</th>
                  <th style="padding:4px 6px; border-right:1px solid #e2e8f0;">COLOUR</th>
                  <th style="padding:4px 6px; border-right:1px solid #e2e8f0;">PACI</th>
                  <th style="padding:4px 6px; border-right:1px solid #e2e8f0;">UN</th>
                  <th style="padding:4px 6px; text-align:right; border-right:1px solid #e2e8f0;">PC</th>
                  <th style="padding:4px 6px; text-align:right; border-right:1px solid #e2e8f0;">MTR</th>
                  <th style="padding:4px 6px; text-align:right; border-right:1px solid #e2e8f0;">RATE</th>
                  <th style="padding:4px 6px; text-align:right; border-right:1px solid #e2e8f0;">GROS</th>
                  <th style="padding:4px 6px; text-align:right; border-right:1px solid #e2e8f0;">BILL AMT</th>
                  <th style="padding:4px 6px; text-align:center; border-right:1px solid #e2e8f0;">DAYS</th>
                  <th style="padding:4px 6px; border-right:1px solid #e2e8f0;">TRANSPO</th>
                  <th style="padding:4px 6px; border-right:1px solid #e2e8f0;">L/R NO.</th>
                  ${showMergedPartyCol ? '<th style="padding:4px 6px; border-right:1px solid #e2e8f0; color:#1e40af; background:#eff6ff; white-space:nowrap;">CUSTOMER NAME</th>' : ''}
                  <th style="padding:4px 6px; border-right:1px solid #e2e8f0;">DESTINATION</th>
                  <th style="padding:4px 6px; text-align:center; border-right:1px solid #e2e8f0;">P/</th>
                  <th style="padding:4px 6px;${!isSelfService ? ' border-right:1px solid #e2e8f0;' : ''}">HASTE</th>
                  ${!isSelfService ? '<th style="padding:4px 6px; text-align:center; background:#fff1f2; color:#be185d;"><label style="display:inline-flex;align-items:center;gap:3px;cursor:pointer;"><input type="checkbox" onchange="window._toggleAllReportWorkRows(this.checked)"> WORK</label></th>' : ''}
                </tr>
              </thead>
              <tbody>
        `;

        window._repMultiWorkItems = [];
        window._repMultiWorkSelected = new Set();
        window.computeLiveOverdueDays = function (dtStr, fallbackDu) {
            if (dtStr) {
                var t = new Date(dtStr).getTime();
                if (!isNaN(t)) return Math.max(0, Math.floor((Date.now() - t) / 86400000));
            }
            return parseInt(fallbackDu || 0) || 0;
        };

        var pendingBillsMap = new Map();
        (partyRep.outstanding || partyRep.os || []).forEach(o => {
            var bno = String(o.bno || o.bill || (Array.isArray(o) ? o[1] : '') || '').trim();
            if (bno) {
                var dtVal = o.dt || o.d || o.date || (Array.isArray(o) ? o[0] : '');
                var fallbackVal = o.du !== undefined ? o.du : (o.days || (Array.isArray(o) ? o[7] : 0));
                pendingBillsMap.set(bno, window.computeLiveOverdueDays(dtVal, fallbackVal));
            }
        });

        fsList.forEach((r, idx) => {
            var isFirst = (r[17] === true || r[17] === undefined);
            var billClick = `onclick="window.openBillInvoiceModal('${escHtml(r[1])}')"`;
            var billNo = String(r[1] || '').trim();
            var billDt = r[0] || '';
            var isUnpaid = pendingBillsMap.has(billNo);
            var rawDt = String(r[11] || '').toLowerCase();
            var isExplicitPaid = rawDt.startsWith('paid');
            if (!isUnpaid && !isExplicitPaid && r[11]) {
                if (rawDt === 'due' || rawDt.includes('due') || rawDt.includes('o/s')) {
                    isUnpaid = true;
                }
            }

            var daysBadge = '';
            if (isUnpaid) {
                var unpDays = pendingBillsMap.get(billNo);
                if (!unpDays && billDt) {
                    var diff = Date.now() - new Date(billDt).getTime();
                    if (!isNaN(diff) && diff > 0) unpDays = Math.floor(diff / (1000 * 60 * 60 * 24));
                }
                daysBadge = `<span style="font-weight:bold; color:#dc2626; background:#fee2e2; padding:1px 5px; border-radius:3px; font-size:9.5px;">${unpDays || 0}d</span>`;
            } else {
                var pDays = null;
                if (rawDt.startsWith('paid:')) {
                    pDays = parseInt(rawDt.split(':')[1]);
                }
                var pText = (pDays !== null && !isNaN(pDays)) ? `${pDays}d` : 'Paid';
                daysBadge = `<span style="font-weight:bold; color:#16a34a; background:#dcfce7; padding:1px 5px; border-radius:3px; font-size:9.5px;">${pText}</span>`;
            }

            var dateCell = isFirst ? escHtml(fmtDate(r[0])) : '';
            var billCell = isFirst ? `
              <span style="font-weight:bold; color:#0284c7; cursor:pointer;" ${billClick} title="Click to view Tax Invoice">
                <i class="fas fa-file-invoice" style="font-size:9px; margin-right:2px;"></i>${escHtml(r[1])}
              </span>` : '';
            var billAmtCell = isFirst ? (r[10] ? Math.round(r[10]).toLocaleString('en-IN') : '-') : '';
            var daysCell = isFirst ? daysBadge : '';
            var trnCell = isFirst ? escHtml(r[12]) : '';
            var lrCell = isFirst ? `<span style="font-weight:600; color:#0369a1;">${escHtml(r[13])}</span>` : '';
            var destCell = isFirst ? escHtml(r[14]) : '';
            var prclCell = isFirst ? escHtml(r[15] || '1') : '';
            var hasteCell = isFirst ? escHtml(r[16]) : '';

            var fsPartyDisp = String((Array.isArray(r) ? r[18] : '') || r.party || '').trim();
            var fsPartyCity = String(r.partyCity || r[14] || '').trim();
            var fsPartyTarget = String(r.partyCode || fsPartyDisp).trim();
            var fsPartyArg = encodeURIComponent(fsPartyTarget).replace(/'/g, "%27");
            var fsPartyCellHtml = fsPartyDisp
                ? `<span onclick="window.openCustomerReportsModal(decodeURIComponent('${fsPartyArg}'), false, null, 'sales')" style="color:#1e40af; cursor:pointer; text-decoration:underline;" title="View customer report">${escHtml(fsPartyDisp)}${fsPartyCity ? ' <span style="color:#64748b; font-weight:500; text-decoration:none;">(' + escHtml(fsPartyCity) + ')</span>' : ''}</span>`
                : '<span style="color:#94a3b8;">-</span>';

            html += `
            <tr style="border-bottom:1px solid #f1f5f9; background:${idx % 2 === 0 ? '#fff' : '#f8fafc'};">
              <td style="padding:4px 6px; border-right:1px solid #f1f5f9; color:#475569;">${dateCell}</td>
              <td style="padding:4px 6px; border-right:1px solid #f1f5f9;">${billCell}</td>
              ${showAgentPartyCol ? `<td style="padding:4px 6px; border-right:1px solid #f1f5f9; font-weight:600; color:#1e40af; white-space:nowrap;">${isFirst ? fsPartyCellHtml : ''}</td>` : ''}
              <td style="padding:4px 6px; border-right:1px solid #f1f5f9; font-weight:600; color:#1e293b;">${escHtml(r[2])}</td>
              <td style="padding:4px 6px; border-right:1px solid #f1f5f9; color:#64748b;">${escHtml(r[3])}</td>
              <td style="padding:4px 6px; border-right:1px solid #f1f5f9; color:#475569;">${escHtml(r[4])}</td>
              <td style="padding:4px 6px; border-right:1px solid #f1f5f9; color:#64748b;">${escHtml(r[5])}</td>
              <td style="padding:4px 6px; text-align:right; border-right:1px solid #f1f5f9; font-weight:600;">${r[6] ? r[6].toLocaleString('en-IN') : '-'}</td>
              <td style="padding:4px 6px; text-align:right; border-right:1px solid #f1f5f9;">${r[7] ? r[7].toFixed(2) : '-'}</td>
              <td style="padding:4px 6px; text-align:right; border-right:1px solid #f1f5f9;">${r[8] ? r[8].toFixed(2) : '-'}</td>
              <td style="padding:4px 6px; text-align:right; border-right:1px solid #f1f5f9; font-weight:600;">${r[9] ? Math.round(r[9]).toLocaleString('en-IN') : '-'}</td>
              <td style="padding:4px 6px; text-align:right; border-right:1px solid #f1f5f9; font-weight:bold; color:#1e293b;">${billAmtCell}</td>
              <td style="padding:4px 6px; text-align:center; border-right:1px solid #f1f5f9;">${daysCell}</td>
              <td style="padding:4px 6px; border-right:1px solid #f1f5f9; color:#475569;">${trnCell}</td>
              <td style="padding:4px 6px; border-right:1px solid #f1f5f9;">${lrCell}</td>
              ${showMergedPartyCol ? `<td style="padding:4px 6px; border-right:1px solid #f1f5f9; font-weight:bold; color:#1e40af; background:#f8fafc; white-space:nowrap;">${isFirst ? escHtml(r[18] || r.party || '') : ''}</td>` : ''}
              <td style="padding:4px 6px; border-right:1px solid #f1f5f9; color:#64748b;">${destCell}</td>
              <td style="padding:4px 6px; text-align:center; border-right:1px solid #f1f5f9;">${prclCell}</td>
              <td style="padding:4px 6px;${!isSelfService ? ' border-right:1px solid #f1f5f9;' : ''} color:#64748b;">${hasteCell}</td>
              ${!isSelfService ? (function () {
                  var wIdx = window._repMultiWorkItems.push({ refType: 'sales', refId: String(r[1] || ''), partyName: String(fsPartyDisp || cust.n || cust.c || ''), summary: String((r[2] || '') + ' | ' + (r[6] || 0) + ' pcs | ' + (r[0] || '')) }) - 1;
                  return `<td style="padding:4px 6px; text-align:center; white-space:nowrap;"><input type="checkbox" class="rep-work-chk" data-widx="${wIdx}" onchange="window._onReportWorkCheckChange()" style="vertical-align:middle;margin-right:3px;cursor:pointer;"><button type="button" onclick="window._openReportWorkAt(${wIdx})" style="background:#fff1f2; border:1px solid #fecdd3; color:#be185d; padding:1px 5px; border-radius:4px; font-size:9px; font-weight:bold; cursor:pointer;">+Work</button></td>`;
              })() : ''}
            </tr>`;
        });

        // Grand Total row
        html += `
              </tbody>
              <tfoot>
                <tr style="background:#dbeafe; font-weight:bold; border-top:2px solid #93c5fd; color:#1e3a8a;">
                  <td colspan="${showAgentPartyCol ? 7 : 6}" style="padding:6px; border-right:1px solid #bfdbfe; font-weight:bold; text-align:center;">GRAND TOTAL</td>
                  <td style="padding:6px; text-align:right; border-right:1px solid #bfdbfe;">${totPcs.toLocaleString('en-IN')}</td>
                  <td style="padding:6px; text-align:right; border-right:1px solid #bfdbfe;">${totMtr.toFixed(2)}</td>
                  <td style="padding:6px; text-align:right; border-right:1px solid #bfdbfe;">${avgRate.toFixed(2)}</td>
                  <td style="padding:6px; text-align:right; border-right:1px solid #bfdbfe;">₹ ${Math.round(totGross).toLocaleString('en-IN')}</td>
                  <td style="padding:6px; text-align:right; border-right:1px solid #bfdbfe;">₹ ${Math.round(totBill).toLocaleString('en-IN')}</td>
                  <td colspan="${showMergedPartyCol ? 5 : 4}" style="padding:6px; border-right:1px solid #bfdbfe;"></td>
                  <td style="padding:6px; text-align:center; border-right:1px solid #bfdbfe;">${totParcels}</td>
                  <td${!isSelfService ? ' colspan="2"' : ''}></td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>`;

        area.innerHTML = html;
        if (window._reportZoomLevel && window._reportZoomLevel !== 1) {
            var wrap = document.getElementById('erpReportPrintWrapper');
            if (wrap) wrap.style.zoom = window._reportZoomLevel;
        }
        return;
    }

    // ==========================================
    // ⏰ REPORT 2: OUTSTANDING REPORT (Image 3 & 4)
    // ==========================================
    if (activeTab === 'outstanding') {
        var calcDueDays = window.computeLiveOverdueDays || function (dtStr, fallbackDu) {
            if (dtStr) {
                var t = new Date(dtStr).getTime();
                if (!isNaN(t)) return Math.max(0, Math.floor((Date.now() - t) / 86400000));
            }
            return parseInt(fallbackDu || 0) || 0;
        };
        var rawOsList = partyRep.outstanding || partyRep.os || [];
        var osList = rawOsList.map(r => {
            if (Array.isArray(r)) {
                var dt = r[0] || '';
                return {
                    dt: dt,
                    bno: r[1] || '',
                    bamt: parseFloat(r[2]) || 0,
                    ret: parseFloat(r[3]) || 0,
                    grpend: parseFloat(r[4]) || 0,
                    paid: parseFloat(r[5]) || 0,
                    pamt: parseFloat(r[6]) || 0,
                    du: calcDueDays(dt, r[7]),
                    ct: r[8] || '',
                    ag: r[9] || '',
                    party: r.party || r[10] || '',
                    partyCity: r.partyCity || r[8] || '',
                    partyCode: r.partyCode || ''
                };
            }
            var dt = r.dt || r.d || r.date || '';
            return {
                dt: dt,
                bno: r.bno || r.bill || r.b || '',
                bamt: parseFloat(r.bamt || r.net || r.famt || 0),
                ret: parseFloat(r.ret || 0),
                grpend: parseFloat(r.grpend || 0),
                paid: parseFloat(r.paid || 0),
                pamt: parseFloat(r.pamt !== undefined ? r.pamt : (r.pending || r.bamt || 0)),
                du: calcDueDays(dt, r.du !== undefined ? r.du : (r.days || r.dueDays || 0)),
                ct: r.ct || r.city || r.dest || '',
                ag: r.ag || r.agent || r.broker || '',
                f: r.f || 'DS',
                party: r.party || '',
                partyCity: r.partyCity || r.ct || r.city || '',
                partyCode: r.partyCode || ''
            };
        });

        // Outstanding bills represent all active pending amounts. Only filter by 'To' date if set:
        if (toDate) {
            osList = osList.filter(r => !r.dt || r.dt <= toDate);
        }

        if (isViewingAgent && !partyRep._isAgentMerged) {
            osList = osList.filter(r => (!r.ag && isTargetAgent) || matchesAgentBill(r.ag));
        }

        if (activeAgentFilter) {
            osList = osList.filter(r => {
                var ag = String(r.ag || '').toLowerCase().replace(/\./g, '');
                return ag.includes(activeAgentFilter);
            });
        }

        // Sort descending by bill date (latest bills first), then second sort by bill no
        osList.sort((a, b) =>
            (b.dt || '').localeCompare(a.dt || '') ||
            String(b.bno || '').localeCompare(String(a.bno || ''), undefined, { numeric: true, sensitivity: 'base' })
        );

        var agentOsSummaryBarHtml = '';
        if (isViewingAgent && Array.isArray(partyRep._agentCustomerSummaries) && partyRep._agentCustomerSummaries.length > 0) {
            var osSumChips = partyRep._agentCustomerSummaries.map(function (cs) {
                var cArg = encodeURIComponent(cs.code || cs.name).replace(/'/g, "%27");
                var subParts = [];
                if (cs.osAmt > 0) subParts.push('<span style="color:#dc2626; font-weight:700;">OS ₹' + Math.round(cs.osAmt).toLocaleString('en-IN') + ' (' + cs.osCount + ')</span>');
                if (cs.salesAmt > 0) subParts.push('Sales ₹' + Math.round(cs.salesAmt).toLocaleString('en-IN'));
                return `<button type="button" onclick="window.openCustomerReportsModal(decodeURIComponent('${cArg}'), false, null, 'outstanding')" style="text-align:left; background:#fff; border:1px solid #fecaca; border-radius:6px; padding:4px 8px; cursor:pointer; font-size:10px; line-height:1.3; box-shadow:0 1px 2px rgba(0,0,0,0.03);">
                  <div style="font-weight:700; color:#991b1b;">${escHtml(cs.name)}${cs.city ? ' <span style="color:#64748b; font-weight:500;">(' + escHtml(cs.city) + ')</span>' : ''}</div>
                  ${subParts.length ? '<div style="color:#475569; font-size:9.5px;">' + subParts.join(' • ') + '</div>' : ''}
                </button>`;
            }).join('');
            agentOsSummaryBarHtml = `<details open style="margin-bottom:8px; border:1px solid #fecaca; border-radius:8px; background:#fff1f2; padding:6px 8px;">
              <summary style="cursor:pointer; font-size:11px; font-weight:800; color:#991b1b; user-select:none;"><i class="fas fa-users"></i> Brokered Customers Summary (${partyRep._agentCustomerSummaries.length} active)</summary>
              <div style="display:flex; flex-wrap:wrap; gap:6px; margin-top:6px; max-height:140px; overflow-y:auto;">${osSumChips}</div>
            </details>`;
        }

        if (osList.length === 0) {
            var emptyOsHint = (fromDate || toDate)
                ? `<div style="margin-top:8px;"><button type="button" onclick="if(document.getElementById('repFromDate'))document.getElementById('repFromDate').value='';if(document.getElementById('repToDate'))document.getElementById('repToDate').value='';window.renderCustomerReportActiveTab();" style="background:#eff6ff; color:#1d4ed8; border:1px solid #bfdbfe; padding:5px 12px; border-radius:6px; font-size:11px; font-weight:700; cursor:pointer;">Show FY 26-27 / All</button></div>`
                : '';
            area.innerHTML = `${agentOsSummaryBarHtml}
            <div style="text-align:center; padding:32px 20px; color:#15803d; font-size:13px;">
              <i class="fas fa-check-circle" style="font-size:32px; color:#22c55e; margin-bottom:10px;"></i>
              <div style="font-weight:bold; font-size:15px;">Account Clear!</div>
              <div style="font-size:11px; color:#64748b; margin-top:4px;">No outstanding or pending bills recorded for ${escHtml(cust.n)}${(fromDate || toDate) ? ' in selected date range' : ''}.</div>
              ${emptyOsHint}
            </div>`;
            return;
        }

        var totNet = 0, totRet = 0, totPaid = 0, totPend = 0, totalDays = 0;
        osList.forEach(r => {
            totNet += (r.bamt || 0);
            totRet += (r.ret || 0);
            totPaid += (r.paid || 0);
            totPend += (r.pamt || 0);
            totalDays += (r.du || 0);
        });
        var avgDays = osList.length > 0 ? Math.round(totalDays / osList.length) : 0;

        var osDateText = (fromDate || toDate)
            ? `&nbsp;&nbsp; <b>DATES:</b> ${fmtDate(fromDate || '2026-04-01')} TO ${fmtDate(toDate || '2027-03-31')}`
            : '';

        var osPartyNames = new Set(osList.map(r => String(r.party || (Array.isArray(r) ? r[10] : '') || '').trim()).filter(Boolean));
        var hasMultipleOsParties = osPartyNames.size > 1;
        var showAgentOsPartyCol = isViewingAgent;
        var showMergedOsPartyCol = !showAgentOsPartyCol && partyRep.isMerged && hasMultipleOsParties;

        var osPendAttr = totPend > 0 ? totPend.toFixed(2) : '0';
        var html = `
        <div id="erpReportPrintWrapper" data-os-pend-total="${osPendAttr}" style="font-family:'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; font-size:10px; color:#1e293b; width:100%;">
          ${agentOsSummaryBarHtml}
          <!-- Table Container with Horizontal Scroll -->
          <div style="overflow-x:auto; border:1px solid #cbd5e1; border-radius:6px; background:#fff; box-shadow:0 1px 3px rgba(0,0,0,0.05); -webkit-overflow-scrolling:touch;">
            <table style="min-width:100%; width:max-content; border-collapse:collapse; font-size:10px; text-align:left; white-space:nowrap; table-layout:auto;">
              <thead>
                <tr style="background:#f1f5f9; color:#334155; border-bottom:1.5px solid #cbd5e1; font-weight:bold; font-size:9.5px;">
                  <th style="padding:4px 6px; border-right:1px solid #e2e8f0;">BILL DATE</th>
                  <th style="padding:4px 6px; border-right:1px solid #e2e8f0;">BILL NO.</th>
                  ${showAgentOsPartyCol ? '<th style="padding:4px 6px; border-right:1px solid #e2e8f0; color:#1e40af; background:#eff6ff; white-space:nowrap;">PARTY NAME</th>' : ''}
                  <th style="padding:4px 6px; text-align:right; border-right:1px solid #e2e8f0;">NET BILL AMT</th>
                  <th style="padding:4px 6px; text-align:right; border-right:1px solid #e2e8f0;">GOODS RET.</th>
                  <th style="padding:4px 6px; text-align:right; border-right:1px solid #e2e8f0;">GR PEND</th>
                  <th style="padding:4px 6px; text-align:right; border-right:1px solid #e2e8f0;">PAID AMT.</th>
                  <th style="padding:4px 6px; text-align:right; border-right:1px solid #e2e8f0; background:#fee2e2; color:#991b1b;">PEND. AMT.</th>
                  <th style="padding:4px 6px; text-align:center; border-right:1px solid #e2e8f0;">DA</th>
                  ${showMergedOsPartyCol ? '<th style="padding:4px 6px; border-right:1px solid #e2e8f0; color:#1e40af; background:#eff6ff; white-space:nowrap;">CUSTOMER NAME</th>' : ''}
                  <th style="padding:4px 6px; border-right:1px solid #e2e8f0;">DESTINATION</th>
                  <th style="padding:4px 6px;${!isSelfService ? ' border-right:1px solid #e2e8f0;' : ''}">BROKER</th>
                  ${!isSelfService ? '<th style="padding:4px 6px; text-align:center; background:#fff1f2; color:#be185d;"><label style="display:inline-flex;align-items:center;gap:3px;cursor:pointer;"><input type="checkbox" onchange="window._toggleAllReportWorkRows(this.checked)"> WORK</label></th>' : ''}
                </tr>
              </thead>
              <tbody>
        `;

        window._repMultiWorkItems = [];
        window._repMultiWorkSelected = new Set();
        osList.forEach((r, idx) => {
            var billClick = `onclick="window.openBillInvoiceModal('${escHtml(r.bno)}')"`;
            var frmBadge = (r.f && r.f !== 'DS') ? `<span style="font-size:9px; background:#e2e8f0; color:#334155; padding:1px 4px; border-radius:3px; margin-left:3px; font-weight:bold;">${escHtml(r.f)}</span>` : '';
            var crBadge = (r.pamt < 0 || String(r.bno || '').includes('GR-')) ? `<span style="background:#fef08a; color:#854d0e; font-size:9px; padding:1px 4px; border-radius:3px; margin-left:3px; font-weight:bold;">CR NOTE</span>` : '';
            var pBadge = (r.party && !partyRep.isMerged && !showAgentOsPartyCol) ? `<span style="font-size:9px; background:#eff6ff; color:#1d4ed8; padding:1px 4px; border-radius:3px; margin-left:3px; font-weight:bold;">${escHtml(r.party)}</span>` : '';
            var osPartyDisp = String(r.party || '').trim();
            var osPartyCity = String(r.partyCity || r.ct || '').trim();
            var osPartyTarget = String(r.partyCode || osPartyDisp).trim();
            var osPartyArg = encodeURIComponent(osPartyTarget).replace(/'/g, "%27");
            var osPartyCellHtml = osPartyDisp
                ? `<span onclick="window.openCustomerReportsModal(decodeURIComponent('${osPartyArg}'), false, null, 'outstanding')" style="color:#1e40af; cursor:pointer; text-decoration:underline;" title="View customer O/S">${escHtml(osPartyDisp)}${osPartyCity ? ' <span style="color:#64748b; font-weight:500; text-decoration:none;">(' + escHtml(osPartyCity) + ')</span>' : ''}</span>`
                : '<span style="color:#94a3b8;">-</span>';
            html += `
            <tr style="border-bottom:1px solid #f1f5f9; background:${idx % 2 === 0 ? '#fff' : '#f8fafc'};">
              <td style="padding:4px 6px; border-right:1px solid #f1f5f9; color:#475569;">${escHtml(fmtDate(r.dt))}</td>
              <td style="padding:4px 6px; border-right:1px solid #f1f5f9; font-weight:bold; color:#0284c7; cursor:pointer;" ${billClick} title="Click to view Tax Invoice">
                <i class="fas fa-file-invoice" style="font-size:9px; margin-right:2px;"></i>${escHtml(r.bno)}${frmBadge}${crBadge}${pBadge}
              </td>
              ${showAgentOsPartyCol ? `<td style="padding:4px 6px; border-right:1px solid #f1f5f9; font-weight:600; color:#1e40af; white-space:nowrap;">${osPartyCellHtml}</td>` : ''}
              <td style="padding:4px 6px; text-align:right; border-right:1px solid #f1f5f9; font-weight:600;">${r.bamt ? r.bamt.toFixed(2) : '0.00'}</td>
              <td style="padding:4px 6px; text-align:right; border-right:1px solid #f1f5f9; color:#64748b;">${r.ret ? r.ret.toFixed(2) : '0.00'}</td>
              <td style="padding:4px 6px; text-align:right; border-right:1px solid #f1f5f9; color:#64748b;">${r.grpend ? r.grpend.toFixed(2) : '0.00'}</td>
              <td style="padding:4px 6px; text-align:right; border-right:1px solid #f1f5f9; color:#16a34a;">${r.paid ? r.paid.toFixed(2) : '0.00'}</td>
              <td style="padding:4px 6px; text-align:right; border-right:1px solid #f1f5f9; font-weight:bold; color:${r.pamt < 0 ? '#047857' : '#dc2626'}; background:${r.pamt < 0 ? '#ecfdf5' : '#fff1f2'};">${r.pamt ? (r.pamt < 0 ? (Math.abs(r.pamt).toFixed(2) + ' Cr') : r.pamt.toFixed(2)) : '0.00'}</td>
              <td style="padding:4px 6px; text-align:center; border-right:1px solid #f1f5f9; font-weight:bold; color:#b91c1c;">${r.du || 0}</td>
              ${showMergedOsPartyCol ? `<td style="padding:4px 6px; border-right:1px solid #f1f5f9; font-weight:bold; color:#1e40af; background:#f8fafc; white-space:nowrap;">${escHtml(r.party || '')}</td>` : ''}
              <td style="padding:4px 6px; border-right:1px solid #f1f5f9; color:#475569;">${escHtml(r.ct)}</td>
              <td style="padding:4px 6px;${!isSelfService ? ' border-right:1px solid #f1f5f9;' : ''} color:#64748b;">${escHtml(r.ag)}</td>
              ${!isSelfService ? (function () {
                  var wIdx = window._repMultiWorkItems.push({ refType: 'outstanding', refId: String(r.bno || ''), partyName: String(r.party || cust.n || cust.c || ''), summary: 'Bill ' + String(r.bno || '') + ' | OS ₹' + Math.round(r.pamt || 0) + ' | ' + (r.du || 0) + 'd' }) - 1;
                  return `<td style="padding:4px 6px; text-align:center; white-space:nowrap;"><input type="checkbox" class="rep-work-chk" data-widx="${wIdx}" onchange="window._onReportWorkCheckChange()" style="vertical-align:middle;margin-right:3px;cursor:pointer;"><button type="button" onclick="window._openReportWorkAt(${wIdx})" style="background:#fff1f2; border:1px solid #fecdd3; color:#be185d; padding:1px 5px; border-radius:4px; font-size:9px; font-weight:bold; cursor:pointer;">+Work</button></td>`;
              })() : ''}
            </tr>`;
        });

        // Grand Total row
        html += `
              </tbody>
              <tfoot>
                <tr style="background:#fee2e2; font-weight:bold; border-top:2px solid #fca5a5; color:#991b1b;">
                  <td colspan="${showAgentOsPartyCol ? 3 : 2}" style="padding:6px; border-right:1px solid #fecaca; text-align:center;">GRAND TOTAL</td>
                  <td style="padding:6px; text-align:right; border-right:1px solid #fecaca;">₹ ${totNet.toFixed(2)}</td>
                  <td style="padding:6px; text-align:right; border-right:1px solid #fecaca;">${totRet ? ('-₹ ' + Math.abs(totRet).toFixed(2)) : '0.00'}</td>
                  <td style="padding:6px; text-align:right; border-right:1px solid #fecaca;">0.00</td>
                  <td style="padding:6px; text-align:right; border-right:1px solid #fecaca;">${totPaid ? ('-₹ ' + Math.abs(totPaid).toFixed(2)) : '0.00'}</td>
                  <td style="padding:6px; text-align:right; border-right:1px solid #fecaca; font-size:11px; color:${totPend < 0 ? '#047857' : '#dc2626'}; font-weight:bold;">₹ ${Math.abs(totPend).toFixed(2)}${totPend < 0 ? ' Cr' : (totPend > 0 ? ' Dr' : '')}</td>
                  <td style="padding:6px; text-align:center; border-right:1px solid #fecaca;">${avgDays}</td>
                  <td colspan="${(showMergedOsPartyCol ? 3 : 2) + (!isSelfService ? 1 : 0)}"></td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>`;

        area.innerHTML = html;
        if (window._reportZoomLevel && window._reportZoomLevel !== 1) {
            var wrap = document.getElementById('erpReportPrintWrapper');
            if (wrap) wrap.style.zoom = window._reportZoomLevel;
        }
        return;
    }

    // ==========================================
    // 📒 REPORT 3: LEDGER STATEMENT (Image 5)
    // ==========================================
    if (activeTab === 'ledger') {
        if (isAgentUser) {
            alert("🔒 Ledger statement is restricted for agent accounts.");
            window.switchCustomerReportTab('sales');
            return;
        }
        var firmFilter = document.getElementById('custRepFirmSelect') ? document.getElementById('custRepFirmSelect').value : 'DS';

        var rawLdList = partyRep.ledger || partyRep.ld || [];
        var allLd = rawLdList.map(r => {
            if (Array.isArray(r)) {
                return {
                    d: r[0] || '',
                    v: r[1] || '',
                    t: r[2] || '',
                    r: r[3] || '',
                    dr: parseFloat(r[4]) || 0,
                    cr: parseFloat(r[5]) || 0,
                    bal: r[6] !== undefined ? parseFloat(r[6]) : undefined,
                    vno: r[7] || '',
                    rmk: r[8] || '',
                    f: r[9] || 'DS'
                };
            }
            var frm = r.f || r.frm || (r.cno === '2' ? 'R.F' : (r.cno === '1' ? 'DSPL' : 'DS'));
            if (!r.f && r.vno === '26' && (r.d === '2026-04-01' || r.date === '2026-04-01')) frm = 'R.F';
            if (!r.f && r.vno === '27' && (r.d === '2026-04-01' || r.date === '2026-04-01')) frm = 'DS';
            return {
                d: r.d || r.dt || r.date || '',
                v: r.v || r.docno || r.vno || r.bill || '',
                t: r.t || r.type || '',
                r: r.r || r.rfcode || r.rmk || r.account || '',
                dr: parseFloat(r.dr || r.dramt || 0),
                cr: parseFloat(r.cr || r.cramt || 0),
                bal: r.bal !== undefined ? parseFloat(r.bal) : undefined,
                vno: r.vno || r.v || '',
                rmk: r.rmk || r.r || '',
                f: frm || 'DS'
            };
        });

        // Filter by firm if not ALL (Default is Durga Sarees 'DS')
        if (firmFilter && firmFilter !== 'ALL') {
            allLd = allLd.filter(r => (r.f === firmFilter) || (!r.f && firmFilter === 'DS'));
        }

        // Sort chronologically ascending so running balance and ledger flow are accurate
        allLd.sort((a, b) => (a.d || '').localeCompare(b.d || ''));

        // Consolidate opening balance entries if multiple exist on the start date (e.g. from DS and R.F)
        var openingEntries = [];
        var transactionEntries = [];
        allLd.forEach(r => {
            var isOpening = (r.r && r.r.toUpperCase().includes('OPENING')) || (r.d === '2026-04-01' && (r.t === '00' || !r.v));
            if (isOpening) {
                openingEntries.push(r);
            } else {
                transactionEntries.push(r);
            }
        });

        var ldList = [];
        if (fromDate && fromDate > '2026-04-01') {
            // User picked a custom date range later in the year: sum all prior transactions into Opening Balance B/F
            var priorDr = 0, priorCr = 0;
            openingEntries.forEach(r => { priorDr += (r.dr || 0); priorCr += (r.cr || 0); });
            transactionEntries.forEach(r => {
                if (r.d && r.d < fromDate) {
                    priorDr += (r.dr || 0);
                    priorCr += (r.cr || 0);
                } else if (!toDate || !r.d || r.d <= toDate) {
                    ldList.push(r);
                }
            });
            var opBal = priorDr - priorCr;
            ldList.unshift({
                d: fromDate,
                v: 'OP-BAL',
                t: 'OB',
                r: 'OPENING BALANCE B/F',
                dr: opBal > 0 ? opBal : 0,
                cr: opBal < 0 ? Math.abs(opBal) : 0,
                bal: opBal,
                vno: '',
                rmk: 'Balance brought forward'
            });
        } else {
            // Standard financial year view: merge multiple opening balance rows into ONE consolidated opening balance
            var opDr = 0, opCr = 0;
            openingEntries.forEach(r => { opDr += (r.dr || 0); opCr += (r.cr || 0); });
            var netOpBal = opDr - opCr;
            if (openingEntries.length > 0) {
                ldList.push({
                    d: '2026-04-01',
                    v: '',
                    t: 'OB',
                    r: 'OPENING BALANCE',
                    dr: netOpBal > 0 ? netOpBal : 0,
                    cr: netOpBal < 0 ? Math.abs(netOpBal) : 0,
                    bal: netOpBal,
                    vno: '',
                    rmk: openingEntries.length > 1 ? 'Consolidated' : (openingEntries[0].rmk || '')
                });
            }
            transactionEntries.forEach(r => {
                if (!toDate || !r.d || r.d <= toDate) {
                    ldList.push(r);
                }
            });
        }

        if (ldList.length === 0) {
            area.innerHTML = `
            <div style="text-align:center; padding:40px 20px; color:#64748b; font-size:13px;">
              <i class="fas fa-book-open" style="font-size:28px; color:#cbd5e1; margin-bottom:8px;"></i>
              <div style="font-weight:bold;">No Ledger Transactions Recorded</div>
              <div style="font-size:11px; color:#94a3b8; margin-top:4px;">No debit/credit entries for ${escHtml(cust.n)}${(fromDate || toDate) ? ' in selected date range' : ''}.</div>
            </div>`;
            return;
        }

        var totDr = 0, totCr = 0;
        var running = 0;
        ldList.forEach(r => {
            totDr += (r.dr || 0);
            totCr += (r.cr || 0);
            running += ((r.dr || 0) - (r.cr || 0));
            if (Math.abs(running) < 0.01) running = 0;
            r.bal = running;
        });
        if (Math.abs(running) < 0.01) running = 0;

        // Auto-balance if party has 0 pending bills in outstanding and residual balance is small discount/adjustment
        if (partyRep && (!partyRep.outstanding || partyRep.outstanding.length === 0) && Math.abs(running) > 0 && Math.abs(running) < 500) {
            var hasAdj = ldList.some(r => r.r && r.r.toUpperCase().includes('DISCOUNT'));
            if (!hasAdj) {
                var adjAmt = Math.abs(running);
                var isDr = (running < 0);
                var lastD = ldList[ldList.length - 1] ? ldList[ldList.length - 1].d : '2026-09-27';
                var lastV = ldList[ldList.length - 1] ? ldList[ldList.length - 1].v : '';
                ldList.push({
                    d: lastD,
                    v: lastV,
                    t: 'V1',
                    r: 'DISCOUNT ON SALES (NON-GST)',
                    dr: isDr ? adjAmt : 0,
                    cr: isDr ? 0 : adjAmt,
                    bal: 0,
                    vno: '',
                    rmk: ''
                });
                if (isDr) totDr += adjAmt; else totCr += adjAmt;
                running = 0;
            }
        }

        var closingBal = running;
        var closingBalText = (closingBal !== 0) ? `₹ ${Math.abs(closingBal).toFixed(2)} ${closingBal > 0 ? 'Dr' : 'Cr'}` : '₹ 0.00';

        var ldFrom = fmtDate(fromDate || '2026-04-01');
        var ldTo = fmtDate(toDate || '2027-03-31');

        var osPendAttr = totPend > 0 ? totPend.toFixed(2) : '0';
        var html = `
        <div id="erpReportPrintWrapper" data-os-pend-total="${osPendAttr}" style="font-family:'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; font-size:10px; color:#1e293b; width:100%;">
          <!-- Table Container with Horizontal Scroll -->
          <div style="overflow-x:auto; border:1px solid #cbd5e1; border-radius:6px; background:#fff; box-shadow:0 1px 3px rgba(0,0,0,0.05); -webkit-overflow-scrolling:touch;">
            <table style="width:100%; border-collapse:collapse; font-size:10px; text-align:left; white-space:nowrap;">
              <thead>
                <tr style="background:#f1f5f9; color:#334155; border-bottom:1.5px solid #cbd5e1; font-weight:bold; font-size:9.5px;">
                  <th style="padding:4px 6px; border-right:1px solid #e2e8f0;">DATE</th>
                  <th style="padding:4px 6px; border-right:1px solid #e2e8f0;">CHQ/BILL</th>
                  <th style="padding:4px 6px; border-right:1px solid #e2e8f0;">A/C</th>
                  <th style="padding:4px 6px; text-align:right; border-right:1px solid #e2e8f0; color:#dc2626;">DEBIT</th>
                  <th style="padding:4px 6px; text-align:right; border-right:1px solid #e2e8f0; color:#16a34a;">CREDIT</th>
                  <th style="padding:4px 6px; text-align:right; border-right:1px solid #e2e8f0;">BALANCE</th>
                  <th style="padding:4px 6px; border-right:1px solid #e2e8f0;">V NO.</th>
                  <th style="padding:4px 6px;${!isSelfService ? ' border-right:1px solid #e2e8f0;' : ''}">REMARK</th>
                  ${!isSelfService ? '<th style="padding:4px 6px; text-align:center; background:#fff1f2; color:#be185d;"><label style="display:inline-flex;align-items:center;gap:3px;cursor:pointer;"><input type="checkbox" onchange="window._toggleAllReportWorkRows(this.checked)"> WORK</label></th>' : ''}
                </tr>
              </thead>
              <tbody>
        `;

        window._repMultiWorkItems = [];
        window._repMultiWorkSelected = new Set();
        ldList.forEach((r, idx) => {
            var chqStr = String(r.v || '');
            var isBill = chqStr.includes('/GST') || chqStr.includes('/');
            var chqDisplay = isBill ? `<span onclick="window.openBillInvoiceModal('${escHtml(chqStr)}')" style="color:#0284c7; font-weight:bold; cursor:pointer;" title="Click to view Tax Invoice"><i class="fas fa-file-invoice" style="font-size:9px; margin-right:2px;"></i>${escHtml(chqStr)}</span>` : escHtml(chqStr);

            var balStr = (r.bal !== undefined) ? ((r.bal !== 0) ? `${Math.abs(r.bal).toFixed(2)} ${r.bal > 0 ? 'Dr' : 'Cr'}` : '0.00') : '';

            html += `
            <tr style="border-bottom:1px solid #f1f5f9; background:${idx % 2 === 0 ? '#fff' : '#f8fafc'};">
              <td style="padding:4px 6px; border-right:1px solid #f1f5f9; color:#475569;">${escHtml(fmtDate(r.d))}</td>
              <td style="padding:4px 6px; border-right:1px solid #f1f5f9;">${chqDisplay}</td>
              <td style="padding:4px 6px; border-right:1px solid #f1f5f9; font-weight:600; color:#334155;">${escHtml(r.r)}</td>
              <td style="padding:4px 6px; text-align:right; border-right:1px solid #f1f5f9; font-weight:bold; color:${r.dr > 0 ? '#dc2626' : '#94a3b8'};">${r.dr ? r.dr.toFixed(2) : '0.00'}</td>
              <td style="padding:4px 6px; text-align:right; border-right:1px solid #f1f5f9; font-weight:bold; color:${r.cr > 0 ? '#16a34a' : '#94a3b8'};">${r.cr ? r.cr.toFixed(2) : '0.00'}</td>
              <td style="padding:4px 6px; text-align:right; border-right:1px solid #f1f5f9; font-weight:bold; color:#1e293b;">${balStr}</td>
              <td style="padding:4px 6px; border-right:1px solid #f1f5f9; color:#64748b;">${escHtml(r.vno)}</td>
              <td style="padding:4px 6px;${!isSelfService ? ' border-right:1px solid #f1f5f9;' : ''} color:#64748b;">${escHtml(r.rmk)}</td>
              ${!isSelfService ? (function () {
                  var wIdx = window._repMultiWorkItems.push({ refType: 'ledger', refId: String(r.v || r.vno || ''), partyName: String(cust.n || cust.c || ''), summary: String(r.d || '') + ' | ' + String(r.v || '') + ' | Dr ' + (r.dr || 0) + ' / Cr ' + (r.cr || 0) }) - 1;
                  return `<td style="padding:4px 6px; text-align:center; white-space:nowrap;"><input type="checkbox" class="rep-work-chk" data-widx="${wIdx}" onchange="window._onReportWorkCheckChange()" style="vertical-align:middle;margin-right:3px;cursor:pointer;"><button type="button" onclick="window._openReportWorkAt(${wIdx})" style="background:#fff1f2; border:1px solid #fecdd3; color:#be185d; padding:1px 5px; border-radius:4px; font-size:9px; font-weight:bold; cursor:pointer;">+Work</button></td>`;
              })() : ''}
            </tr>`;
        });

        // Totals & Closing Balance
        html += `
              </tbody>
              <tfoot>
                <tr style="background:#f1f5f9; font-weight:bold; border-top:2px solid #cbd5e1; color:#1e293b;">
                  <td colspan="3" style="padding:6px; border-right:1px solid #cbd5e1; text-align:center;">TRANSACTION TOTAL</td>
                  <td style="padding:6px; text-align:right; border-right:1px solid #cbd5e1; color:#dc2626;">₹ ${totDr.toFixed(2)}</td>
                  <td style="padding:6px; text-align:right; border-right:1px solid #cbd5e1; color:#16a34a;">₹ ${totCr.toFixed(2)}</td>
                  <td colspan="${!isSelfService ? 4 : 3}"></td>
                </tr>
                <tr style="background:#e2e8f0; font-weight:bold; color:#0f172a; font-size:11px;">
                  <td colspan="3" style="padding:6px; border-right:1px solid #cbd5e1; text-align:center;">CLOSING BALANCE</td>
                  <td colspan="2" style="padding:6px; text-align:right; border-right:1px solid #cbd5e1; color:${closingBal > 0 ? '#dc2626' : '#16a34a'};">${closingBalText}</td>
                  <td colspan="${!isSelfService ? 4 : 3}"></td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>`;

        area.innerHTML = html;
        if (window._reportZoomLevel && window._reportZoomLevel !== 1) {
            var wrap = document.getElementById('erpReportPrintWrapper');
            if (wrap) wrap.style.zoom = window._reportZoomLevel;
        }
        return;
    }
};

// ==========================================
// 🔍 IN-WINDOW PARTY SEARCH & REPORT ZOOM
// ==========================================
window._reportZoomLevel = 1.0;
window.initReportPinchZoom = function () {
    var area = document.getElementById('custReportContentArea');
    if (!area || area._pinchInit) return;
    area._pinchInit = true;

    var startDist = 0;
    var startZoom = 1.0;
    var lastTap = 0;

    area.addEventListener('touchstart', function (e) {
        if (e.touches && e.touches.length === 2) {
            startDist = Math.hypot(
                e.touches[0].clientX - e.touches[1].clientX,
                e.touches[0].clientY - e.touches[1].clientY
            );
            startZoom = window._reportZoomLevel || 1.0;
        } else if (e.touches && e.touches.length === 1) {
            var now = Date.now();
            if (now - lastTap < 300) {
                // Double-tap to reset/zoom
                window._reportZoomLevel = (window._reportZoomLevel && window._reportZoomLevel > 1.1) ? 1.0 : 1.4;
                var wrap = document.getElementById('erpReportPrintWrapper') || area.firstElementChild;
                if (wrap) wrap.style.zoom = window._reportZoomLevel;
                lastTap = 0;
            } else {
                lastTap = now;
            }
        }
    }, { passive: true });

    area.addEventListener('touchmove', function (e) {
        if (e.touches && e.touches.length === 2 && startDist > 0) {
            if (e.cancelable) e.preventDefault();
            var dist = Math.hypot(
                e.touches[0].clientX - e.touches[1].clientX,
                e.touches[0].clientY - e.touches[1].clientY
            );
            if (dist > 0) {
                var factor = dist / startDist;
                var newZoom = Math.max(0.6, Math.min(2.5, Math.round(startZoom * factor * 100) / 100));
                window._reportZoomLevel = newZoom;
                var wrap = document.getElementById('erpReportPrintWrapper') || area.firstElementChild;
                if (wrap) wrap.style.zoom = newZoom;
            }
        }
    }, { passive: false });

    area.addEventListener('touchend', function (e) {
        if (!e.touches || e.touches.length < 2) {
            startDist = 0;
        }
    }, { passive: true });
};

window.zoomCustomerReport = function (delta) {
    window._reportZoomLevel = Math.max(0.6, Math.min(2.5, Math.round((window._reportZoomLevel + delta) * 10) / 10));
    var wrap = document.getElementById('erpReportPrintWrapper');
    if (wrap) wrap.style.zoom = window._reportZoomLevel;
};

window.resetCustomerReportZoom = function () {
    window._reportZoomLevel = 1.0;
    var wrap = document.getElementById('erpReportPrintWrapper');
    if (wrap) wrap.style.zoom = 1.0;
};

window._custRepDirFilter = window._custRepDirFilter || 'all';
window.setCustRepQuickFilter = function (flt, evt) {
    if (evt && evt.stopPropagation) evt.stopPropagation();
    window._custRepDirFilter = flt || 'all';
    var inp = document.getElementById('custRepQuickPartySearch');
    window.handleCustRepQuickSearch(inp ? inp.value : '', true);
};

window.handleCustRepQuickSearch = function (query, showQuickFilters) {
    if (!window.hasCRMAccess()) return;
    var q = String(query || '').trim().toLowerCase().replace(/\./g, '');
    var drop = document.getElementById('custRepQuickSearchResults');
    var clrBtn = document.getElementById('btnCustRepClearSearch');
    if (clrBtn) clrBtn.style.display = q ? 'inline' : 'none';
    if (!drop) return;
    if (!q && !showQuickFilters) {
        drop.style.display = 'none';
        drop.innerHTML = '';
        return;
    }
    var list = window._compiledCustomersList || window._customerDirectoryMaster || [];
    var tokens = q ? q.split(/\s+/).filter(Boolean) : [];
    var curFlt = window._custRepDirFilter || 'all';
    var fltBar = `<div onclick="event.stopPropagation();" style="display:flex; gap:4px; flex-wrap:wrap; padding:6px 8px; background:#f8fafc; border-bottom:1px solid #e2e8f0; align-items:center;">
        <button type="button" onclick="window.setCustRepQuickFilter('all', event)" style="padding:2px 7px; border-radius:10px; font-size:10px; font-weight:700; cursor:pointer; border:1px solid ${curFlt==='all'?'var(--myntra-pink)':'#cbd5e1'}; background:${curFlt==='all'?'var(--myntra-pink)':'#fff'}; color:${curFlt==='all'?'#fff':'#334155'};">All</button>
        <button type="button" onclick="window.setCustRepQuickFilter('os', event)" style="padding:2px 7px; border-radius:10px; font-size:10px; font-weight:700; cursor:pointer; border:1px solid ${curFlt==='os'?'#dc2626':'#cbd5e1'}; background:${curFlt==='os'?'#dc2626':'#fff'}; color:${curFlt==='os'?'#fff':'#334155'};">O/S</button>
        <button type="button" onclick="window.setCustRepQuickFilter('dr', event)" style="padding:2px 7px; border-radius:10px; font-size:10px; font-weight:700; cursor:pointer; border:1px solid ${curFlt==='dr'?'#d97706':'#cbd5e1'}; background:${curFlt==='dr'?'#d97706':'#fff'}; color:${curFlt==='dr'?'#fff':'#334155'};">Due (Dr)</button>
        <button type="button" onclick="window.setCustRepQuickFilter('mill_jw', event)" style="padding:2px 7px; border-radius:10px; font-size:10px; font-weight:700; cursor:pointer; border:1px solid ${curFlt==='mill_jw'?'#0284c7':'#cbd5e1'}; background:${curFlt==='mill_jw'?'#0284c7':'#fff'}; color:${curFlt==='mill_jw'?'#fff':'#334155'};">Mill &amp; JW</button>
        <button type="button" onclick="event.stopPropagation(); document.getElementById('custRepQuickSearchResults').style.display='none'; if(typeof window.openAddEditPartyContactModal==='function') window.openAddEditPartyContactModal();" style="margin-left:auto; padding:2px 7px; border-radius:10px; font-size:10px; font-weight:700; cursor:pointer; border:1px solid #fecdd3; background:#fff1f2; color:#be185d;">+ Add</button>
    </div>`;
    var agentPartySet = new Set();
    if (Array.isArray(window._activeAgentBrokeredParties)) {
        window._activeAgentBrokeredParties.forEach(function (ap) {
            var ac = String(ap.c || ap.code || ap.n || '').trim().toUpperCase();
            if (ac) agentPartySet.add(ac);
        });
    }
    var agentMatches = [];
    var otherMatches = [];
    for (var i = 0; i < list.length; i++) {
        if (curFlt === 'mill_jw') break;
        var c = list[i];
        if (curFlt === 'os' && !(Number(c.ho) || Number(c.b) > 0)) continue;
        if (curFlt === 'dr' && !(c.d === 'Dr' && Number(c.b) > 0)) continue;
        var phonesStr = Array.isArray(c.cleanPhones) ? c.cleanPhones.join(' ') : '';
        var haystack = ((c.n || '') + ' ' + (c.c || '') + ' ' + (c.ct || '') + ' ' + (c.p || '') + ' ' + phonesStr + ' ' + (c.ag || '')).toLowerCase().replace(/\./g, '');
        var matchAll = tokens.length === 0 || tokens.every(t => haystack.includes(t));
        if (matchAll) {
            var ck = String(c.c || c.code || c.n || '').trim().toUpperCase();
            if (agentPartySet.has(ck)) {
                agentMatches.push(c);
            } else {
                otherMatches.push(c);
            }
        }
    }
    if (agentMatches.length > 1 && typeof window.comparePartySearchMatches === 'function') {
        agentMatches.sort((a, b) => window.comparePartySearchMatches(a, b, q, tokens));
    }
    if (otherMatches.length > 1 && typeof window.comparePartySearchMatches === 'function') {
        otherMatches.sort((a, b) => window.comparePartySearchMatches(a, b, q, tokens));
    }
    var supMatches = [];
    var supsMissing = !(window._mjData && Array.isArray(window._mjData.suppliers));
    if (supsMissing && typeof window.loadMillJobWorkData === 'function' && !window._mjBgSearchQueued) {
        window._mjBgSearchQueued = true;
        window.loadMillJobWorkData(false).then(function () {
            window._mjBgSearchQueued = false;
            var qi = document.getElementById('custRepQuickPartySearch');
            var drp = document.getElementById('custRepQuickSearchResults');
            if (drp && drp.style.display === 'block') {
                window.handleCustRepQuickSearch(qi ? qi.value : '', true);
            }
        }).catch(function () { window._mjBgSearchQueued = false; });
    }
    var sups = !supsMissing ? window._mjData.suppliers : [];
    var supStockMap = (typeof window.getSupplierStockMap === 'function') ? window.getSupplierStockMap() : {};
    for (var j = 0; j < sups.length; j++) {
        if (curFlt !== 'all' && curFlt !== 'mill_jw' && curFlt !== 'os' && curFlt !== 'dr') break;
        var s = sups[j];
        if (curFlt === 'os' && !(s.ho || Math.abs(Number(s.b) || 0) > 0 || (Number(s.pb) || 0) > 0)) continue;
        if (curFlt === 'dr' && !(s.d === 'Dr' && Number(s.b) > 0)) continue;
        var sPhones = Array.isArray(s.ps) ? s.ps.join(' ') : (s.p || '');
        var sHay = ((s.n || '') + ' ' + (s.c || '') + ' ' + (s.ct || '') + ' ' + sPhones + ' ' + (s.br || '') + ' ' + (s.grp || '')).toLowerCase().replace(/\./g, '');
        if (tokens.length === 0 || tokens.every(t => sHay.includes(t))) {
            var sKey = String(s.n || s.c || '').trim().toUpperCase();
            supMatches.push(Object.assign({}, s, { _stockInfo: supStockMap[sKey] || null }));
        }
    }
    if (supMatches.length > 1 && typeof window.compareSupplierSearchMatches === 'function') {
        supMatches.sort((a, b) => window.compareSupplierSearchMatches(a, b, q, tokens));
    }
    supMatches = supMatches.slice(0, curFlt === 'mill_jw' ? 20 : 12);
    var custHits = agentMatches.slice(0, 8).concat(otherMatches).slice(0, 10);
    if (custHits.length === 0 && supMatches.length === 0) {
        drop.innerHTML = fltBar + `<div style="padding:10px; font-size:11px; color:#64748b; text-align:center;">${supsMissing ? '<i class="fas fa-spinner fa-spin"></i> Loading suppliers...' : 'No matching customer or supplier found'}</div>`;
        drop.style.display = 'block';
        return;
    }
    var custHtml = custHits.map(m => {
        var mCodeSafe = encodeURIComponent(m.c || m.n).replace(/'/g, "%27");
        var isAgParty = agentPartySet.has(String(m.c || m.code || m.n || '').trim().toUpperCase());
        var mBal = (m.b > 0) ? `<span style="font-size:10px; font-weight:bold; color:${m.d === 'Dr' ? '#dc2626' : '#16a34a'};">₹ ${m.b.toLocaleString('en-IN')} ${m.d || ''}</span>` : '';
        return `
        <div onclick="window.selectCustRepQuickSearch('${mCodeSafe}')"
          style="padding:7px 10px; border-bottom:1px solid #f1f5f9; cursor:pointer; display:flex; justify-content:space-between; align-items:center; background:${isAgParty ? '#f5f3ff' : '#fff'};"
          onmouseover="this.style.background='#f8fafc'" onmouseout="this.style.background='${isAgParty ? '#f5f3ff' : '#fff'}'">
          <div>
            <div style="font-weight:bold; font-size:12px; color:#1e293b;">${escHtml(m.n)} ${isAgParty ? '<span style="font-size:9px; background:#ede9fe; color:#6d28d9; padding:1px 5px; border-radius:4px; margin-left:4px;">🤝 Agent Party</span>' : '<span style="font-size:9px; background:#fce7f3; color:#be185d; padding:1px 5px; border-radius:4px; margin-left:4px;">Customer</span>'}</div>
            <div style="font-size:10px; color:#64748b; display:flex; gap:6px; align-items:center; margin-top:2px;">
              ${m.ct ? `<span><i class="fas fa-map-marker-alt" style="color:#ef4444; font-size:9px;"></i> ${escHtml(m.ct)}</span>` : ''}
              ${m.ag ? `<span><i class="fas fa-user-tie" style="color:#0284c7; font-size:9px;"></i> ${escHtml(m.ag)}</span>` : ''}
              ${m.p ? `<span><i class="fas fa-phone-alt" style="font-size:9px;"></i> ${escHtml(m.p)}</span>` : ''}
            </div>
          </div>
          <div style="text-align:right;">
            ${mBal}
          </div>
        </div>`;
    }).join('');

    var supHtml = supMatches.map(s => {
        var sNameSafe = encodeURIComponent(s.n || s.c).replace(/'/g, "%27");
        var sGrpSafe = encodeURIComponent(s.grp || 'MILL').replace(/'/g, "%27");
        var badgeCol = (s.grp === 'JOBWORK') ? '#7c3aed' : '#0284c7';
        var badgeBg = (s.grp === 'JOBWORK') ? '#ede9fe' : '#e0f2fe';
        var st = s._stockInfo;
        var stkPill = (st && st.hasStock)
            ? `<span style="font-size:9px; font-weight:700; background:#dcfce7; color:#15803d; padding:1px 5px; border-radius:4px; margin-left:4px;">Stock: ${st.mCount > 0 ? (st.mCount + ' Mill') : ''}${st.mCount > 0 && st.jCount > 0 ? '+' : ''}${st.jCount > 0 ? (st.jCount + ' JW') : ''}</span>`
            : '';
        var sBalVal = Number(s.b) || 0;
        var sBalHtml = (sBalVal > 0)
            ? `<div style="font-size:10px; font-weight:bold; color:${s.d === 'Dr' ? '#dc2626' : '#0369a1'}; white-space:nowrap;">₹ ${Math.round(sBalVal).toLocaleString('en-IN')} ${escHtml(s.d || '')}</div>`
            : '';
        return `
        <div onclick="window.selectCustRepQuickSupplier('${sNameSafe}','${sGrpSafe}')"
          style="padding:7px 10px; border-bottom:1px solid #f1f5f9; cursor:pointer; display:flex; justify-content:space-between; align-items:center; background:${st && st.hasStock ? '#f0fdf4' : '#f8fafc'};"
          onmouseover="this.style.background='#f0f9ff'" onmouseout="this.style.background='${st && st.hasStock ? '#f0fdf4' : '#f8fafc'}'">
          <div>
            <div style="font-weight:bold; font-size:12px; color:#0c4a6e;">${escHtml(s.n)} <span style="font-size:9px; background:${badgeBg}; color:${badgeCol}; padding:1px 5px; border-radius:4px; margin-left:4px;">${escHtml(s.grp || 'SUPPLIER')}</span>${stkPill}</div>
            <div style="font-size:10px; color:#64748b; display:flex; gap:6px; align-items:center; margin-top:2px;">
              ${s.ct ? `<span><i class="fas fa-map-marker-alt" style="color:#ef4444; font-size:9px;"></i> ${escHtml(s.ct)}</span>` : ''}
              ${s.br ? `<span><i class="fas fa-user-tie" style="color:#0284c7; font-size:9px;"></i> ${escHtml(s.br)}</span>` : ''}
              ${s.p ? `<span><i class="fas fa-phone-alt" style="font-size:9px;"></i> ${escHtml(s.p)}${(s.ps && s.ps.length > 1) ? (' +' + (s.ps.length - 1)) : ''}</span>` : ''}
            </div>
          </div>
          <div style="text-align:right;">
            ${sBalHtml}
            <div style="font-size:10px; font-weight:bold; color:${badgeCol};">Open ▸</div>
          </div>
        </div>`;
    }).join('');

    drop.innerHTML = fltBar + custHtml + supHtml;
    drop.style.display = 'block';
};

window.selectCustRepQuickSupplier = function (nameSafe, grpSafe, isCallTriggered) {
    if (!window.hasCRMAccess || !window.hasCRMAccess()) return;
    var sName = decodeURIComponent(nameSafe);
    var sGrp = decodeURIComponent(grpSafe || 'MILL');
    window._currentReportIsLiveCall = Boolean(isCallTriggered);
    var drop = document.getElementById('custRepQuickSearchResults');
    if (drop) drop.style.display = 'none';
    var sInp = document.getElementById('custRepQuickPartySearch');
    if (sInp) sInp.value = '';
    var clrBtn = document.getElementById('btnCustRepClearSearch');
    if (clrBtn) clrBtn.style.display = 'none';

    var keyUp = sName.trim().toUpperCase();
    var sup = (window._mjData && window._mjData.supMap && window._mjData.supMap[keyUp])
        || (window._mjData && Array.isArray(window._mjData.suppliers) && window._mjData.suppliers.find(function (x) { return String(x.n || x.c || '').trim().toUpperCase() === keyUp; }))
        || { c: sName, n: sName, p: '', ps: [], ct: '', st: '', br: '', g: '', grp: sGrp };

    // Merge all Suppliers & Customers sharing ANY common 10-digit phone number
    var supP10s = new Set();
    if (Array.isArray(sup.ps)) sup.ps.forEach(function (x) { var p = String(x || '').replace(/\D/g, '').slice(-10); if (p.length === 10) supP10s.add(p); });
    if (sup.p) { var p0 = String(sup.p).replace(/\D/g, '').slice(-10); if (p0.length === 10) supP10s.add(p0); }

    var sisters = [];
    var seen = new Set();
    function addSis(obj) {
        if (!obj) return;
        var k = String(obj.c || obj.code || obj.n || obj.name || '').trim().toUpperCase();
        if (!k || seen.has(k)) return;
        seen.add(k);
        sisters.push(obj);
    }
    var supNode = { c: sup.c || sup.n, n: sup.n, ct: sup.ct || '', st: sup.st || '', g: sup.g || '', ag: sup.br || '', p: sup.p || '', cleanPhones: sup.ps || [], b: Number(sup.b) || 0, d: sup.d || '', pb: Number(sup.pb) || 0, totDr: Number(sup.totDr) || 0, totCr: Number(sup.totCr) || 0, ho: Boolean(sup.ho), hl: Boolean(sup.hl), _isSupplier: true, _supGrp: sup.grp || sGrp };
    addSis(supNode);

    var custList = window._compiledCustomersList || window._customerDirectoryMaster || [];
    var matchedCust = custList.find(function (c) { return String(c.c || '').trim().toUpperCase() === keyUp || String(c.n || '').trim().toUpperCase() === keyUp; });
    if (supP10s.size > 0) {
        custList.forEach(function (x) {
            if (window.isAgentAccount && window.isAgentAccount(x)) return;
            var rawL = Array.isArray(x.cleanPhones) && x.cleanPhones.length ? x.cleanPhones : (Array.isArray(x.phones) && x.phones.length ? x.phones : (x.p ? [x.p] : []));
            if (rawL.some(function (n) { var n10 = String(n || '').replace(/\D/g, '').slice(-10); return n10.length === 10 && supP10s.has(n10); })) {
                addSis(x);
                if (!matchedCust) matchedCust = x;
            }
        });
        if (window._mjData && Array.isArray(window._mjData.suppliers)) {
            window._mjData.suppliers.forEach(function (s) {
                var sL = Array.isArray(s.ps) && s.ps.length ? s.ps : (s.p ? [s.p] : []);
                if (sL.some(function (n) { var n10 = String(n || '').replace(/\D/g, '').slice(-10); return n10.length === 10 && supP10s.has(n10); })) {
                    addSis({ c: s.c || s.n, n: s.n, ct: s.ct || '', st: s.st || '', g: s.g || '', ag: s.br || '', p: s.p || '', cleanPhones: s.ps || [], b: Number(s.b) || 0, d: s.d || '', pb: Number(s.pb) || 0, totDr: Number(s.totDr) || 0, totCr: Number(s.totCr) || 0, ho: Boolean(s.ho), hl: Boolean(s.hl), _isSupplier: true, _supGrp: s.grp || 'SUPPLIER' });
                }
            });
        }
    }

    if (sisters.length > 1) {
        var getSupSisBal = function (x) {
            var sc = window.sanitizeDocId ? window.sanitizeDocId(x.c || x.n || '') : '';
            var r = (window._accountingReportsCache && sc) ? window._accountingReportsCache[sc] : null;
            var calc = Math.abs(window.computeAccountOsBalance ? window.computeAccountOsBalance(x, r) : 0);
            return Math.max(calc, Math.abs(Number(x.b) || 0), Number(x.pb) || 0);
        };
        sisters.sort(function (a, b) { return getSupSisBal(b) - getSupSisBal(a); });
    }
    var defaultPrimarySis = (sisters.length > 1 && sisters[0]) ? sisters[0] : (matchedCust || supNode);
    window._currentReportingCustomer = defaultPrimarySis;
    window._currentReportingSisterAccounts = sisters.length > 1 ? sisters : null;
    window._mjSelectedParty = defaultPrimarySis.n || sName;
    window._mjPartySearchText = defaultPrimarySis.n || sName;

    var acctWrapper = document.getElementById('custRepAccountSelectWrapper');
    var acctSelect = document.getElementById('custRepAccountSelect');
    if (acctWrapper && acctSelect) {
        if (sisters.length > 1) {
            var lblSpan = acctWrapper.querySelector('span');
            if (lblSpan) lblSpan.innerText = 'Switch Linked Account:';
            acctSelect.innerHTML = '<option value="__MERGED__" selected>Merged (' + sisters.length + ')</option>'
                + sisters.map(function (s) {
                    var bTxt = (Number(s.b) > 0) ? (' (₹' + Math.round(Number(s.b)).toLocaleString('en-IN') + ' ' + esc(s.d || '') + ')') : '';
                    return '<option value="' + esc(s.c || s.n) + '">' + esc(s.n) + (s._supGrp ? (' [' + esc(s._supGrp) + ']') : '') + bTxt + '</option>';
                }).join('');
            acctSelect.onchange = function () {
                var v = this.value;
                if (v !== '__MERGED__') {
                    var f = sisters.find(function (x) { return (x.c || x.n) === v; });
                    if (f) { window._currentReportingCustomer = f; window._mjSelectedParty = f.n || f.c || ''; }
                } else {
                    window._currentReportingCustomer = defaultPrimarySis;
                    window._mjSelectedParty = defaultPrimarySis.n || sName;
                }
                window.syncUnifiedReportHeader();
                window.updateVisibleReportModuleTabs();
                if (window.isSupplierModuleTab(window._activeCustomerReportTab)) {
                    window.renderMillJobWorkShell();
                } else {
                    window.renderCustomerReportActiveTab();
                }
            };
            acctWrapper.style.display = 'block';
        } else {
            acctWrapper.style.display = 'none';
            acctSelect.innerHTML = '';
        }
    }

    if (typeof window.syncUnifiedReportHeader === 'function') window.syncUnifiedReportHeader();
    if (typeof window.updateVisibleReportModuleTabs === 'function') window.updateVisibleReportModuleTabs();
    if (typeof window.loadCustRepLastTalkBanner === 'function') {
        window.loadCustRepLastTalkBanner(window._currentReportingCustomer.c || sName);
    }

    window._mjCustomDateApplied = false;
    window._mjQualityUserToggled = false;
    var cur = window._activeCustomerReportTab || 'm_pend';
    var dMj = window._mjData || {};
    var nSet = window.getActiveMjPartyNamesSet();
    var hasCnt = function (arr, f) { return (arr || []).some(function (r) { return nSet.has(String(r[f] || '').trim().toUpperCase()); }); };
    var curHasData = Boolean(
        (cur === 'm_pend' && hasCnt(dMj.m_pend, 'mill')) ||
        (cur === 'm_rec' && hasCnt(dMj.m_rec, 'mill')) ||
        (cur === 'j_full' && hasCnt(dMj.j_full, 'party')) ||
        (cur === 'j_pend' && hasCnt(dMj.j_pend, 'party')) ||
        (cur === 'g_pur' && hasCnt(dMj.g_pur, 'party')) ||
        (cur === 'f_pur' && hasCnt(dMj.f_pur, 'party'))
    );
    var targetTab = cur;
    if (!window.isSupplierModuleTab(cur) || !curHasData) {
        if (sGrp === 'JOBWORK' && hasCnt(dMj.j_pend, 'party')) targetTab = 'j_pend';
        else if (hasCnt(dMj.f_pur, 'party') && (sGrp === 'FINISH PUR' || !hasCnt(dMj.g_pur, 'party'))) targetTab = 'f_pur';
        else if (hasCnt(dMj.g_pur, 'party')) targetTab = 'g_pur';
        else if (hasCnt(dMj.m_pend, 'mill')) targetTab = 'm_pend';
        else if (hasCnt(dMj.m_rec, 'mill')) targetTab = 'm_rec';
        else if (hasCnt(dMj.j_full, 'party')) targetTab = 'j_full';
        else if (sup && sup.ho) targetTab = 'outstanding';
        else if (sup && sup.hl) targetTab = 'ledger';
        else targetTab = (sGrp === 'JOBWORK') ? 'j_pend' : ((sGrp === 'FINISH PUR') ? 'f_pur' : ((sGrp === 'GREY PUR') ? 'g_pur' : 'm_pend'));
    }
    window.switchCustomerReportTab(targetTab);
};

window.selectCustRepQuickSearch = function (codeSafe) {
    if (!window.hasCRMAccess || !window.hasCRMAccess()) return;
    var drop = document.getElementById('custRepQuickSearchResults');
    if (drop) drop.style.display = 'none';
    var sInp = document.getElementById('custRepQuickPartySearch');
    if (sInp) sInp.value = '';
    var clrBtn = document.getElementById('btnCustRepClearSearch');
    if (clrBtn) clrBtn.style.display = 'none';
    var keepTab = ['sales', 'outstanding', 'ledger', 'crm'].includes(window._activeCustomerReportTab) ? window._activeCustomerReportTab : 'sales';
    window.openCustomerReportsModal(decodeURIComponent(codeSafe), false, null, keepTab);
};

window.clearCustRepQuickSearch = function () {
    var sInp = document.getElementById('custRepQuickPartySearch');
    if (sInp) sInp.value = '';
    var drop = document.getElementById('custRepQuickSearchResults');
    if (drop) { drop.style.display = 'none'; drop.innerHTML = ''; }
    var clrBtn = document.getElementById('btnCustRepClearSearch');
    if (clrBtn) clrBtn.style.display = 'none';
};

// ==========================================
// 📄 1-CLICK BILL / TAX INVOICE MODAL VIEWER
// (Click any Bill No to open full Tax Invoice)
// ==========================================
window._currentActiveBillData = null;

window.openBillInvoiceModal = function (billNo) {
    if (!billNo) return;
    var normBill = String(billNo).trim();
    var normClean = normBill.toUpperCase();
    var normDigits = normBill.replace(/\D/g, '');

    var billsDict = (window._currentActiveReport && window._currentActiveReport.bills) || (window._accountingReportsCache && window._accountingReportsCache.bills) || {};
    var b = billsDict[normBill] || billsDict[normClean];

    if (!b && window._accountingReportsCache) {
        for (var cacheKey in window._accountingReportsCache) {
            var cached = window._accountingReportsCache[cacheKey];
            if (cached && cached.bills) {
                if (cached.bills[normBill]) { b = cached.bills[normBill]; break; }
                if (cached.bills[normClean]) { b = cached.bills[normClean]; break; }
                for (var bk in cached.bills) {
                    if (bk.toUpperCase() === normClean || (normDigits && bk.replace(/\D/g, '') === normDigits)) {
                        b = cached.bills[bk];
                        break;
                    }
                }
                if (b) break;
            }
        }
    }

    if (!b) {
        // Fallback search across keys
        for (var k in billsDict) {
            if (k.toUpperCase().includes(normClean) || normClean.includes(k.toUpperCase()) || (normDigits && k.replace(/\D/g, '') === normDigits)) {
                b = billsDict[k];
                break;
            }
        }
    }

    // Dynamic synthesis from finishSales items if bill record was missing in accounting cache (merged party or agent report)
    if (!b) {
        var matchedFsRows = [];
        var fsSource = (window._currentActiveReport && window._currentActiveReport.finishSales) || [];
        fsSource.forEach(function (r) {
            var rBill = String(Array.isArray(r) ? r[1] : (r.bill || r.bno || '')).trim();
            if (rBill === normBill || rBill.toUpperCase() === normClean || (normDigits && rBill.replace(/\D/g, '') === normDigits)) {
                matchedFsRows.push(r);
            }
        });

        if (matchedFsRows.length === 0 && window._accountingReportsCache) {
            for (var ck in window._accountingReportsCache) {
                var cRep = window._accountingReportsCache[ck];
                if (cRep && Array.isArray(cRep.finishSales)) {
                    cRep.finishSales.forEach(function (r) {
                        var rBill = String(Array.isArray(r) ? r[1] : (r.bill || r.bno || '')).trim();
                        if (rBill === normBill || rBill.toUpperCase() === normClean || (normDigits && rBill.replace(/\D/g, '') === normDigits)) {
                            matchedFsRows.push(r);
                        }
                    });
                    if (matchedFsRows.length > 0) break;
                }
            }
        }

        if (matchedFsRows.length > 0) {
            var firstRow = matchedFsRows[0];
            var bDate = Array.isArray(firstRow) ? firstRow[0] : (firstRow.date || firstRow.d || '');
            var bParty = Array.isArray(firstRow) ? (firstRow[18] || firstRow.party || '') : (firstRow.party || '');
            var bCity = Array.isArray(firstRow) ? (firstRow[14] || '') : (firstRow.destination || firstRow.station || '');
            var bTransport = Array.isArray(firstRow) ? (firstRow[12] || '') : (firstRow.transport || '');
            var bLrNo = Array.isArray(firstRow) ? (firstRow[13] || '') : (firstRow.lrNo || '');
            var bBroker = Array.isArray(firstRow) ? (firstRow[16] || '') : (firstRow.haste || firstRow.broker || firstRow.agent || '');
            var bParcels = Array.isArray(firstRow) ? (firstRow[15] || '1') : (firstRow.parcels || '1');
            var bTotalNet = 0;
            var bTotalGross = 0;
            var bItems = [];

            matchedFsRows.forEach(function (r) {
                var itQuality = Array.isArray(r) ? (r[2] || 'SAREE FINISH') : (r.quality || 'SAREE FINISH');
                var itDesign = Array.isArray(r) ? (r[3] || '') : (r.design || '');
                var itPcs = parseFloat(Array.isArray(r) ? r[6] : r.pcs) || 0;
                var itMts = parseFloat(Array.isArray(r) ? r[7] : r.mts) || 0;
                var itRate = parseFloat(Array.isArray(r) ? r[8] : r.rate) || 0;
                var itGross = parseFloat(Array.isArray(r) ? r[9] : r.gross) || (itPcs * itRate);
                var itNet = parseFloat(Array.isArray(r) ? r[10] : r.net) || itGross;

                bTotalGross += itGross;
                bTotalNet += itNet;

                bItems.push([
                    itQuality,
                    itDesign || '-',
                    'THAILI',
                    'MTS',
                    itPcs,
                    itMts,
                    itRate,
                    itGross,
                    '',
                    itDesign ? ('D.No: ' + itDesign) : ''
                ]);
            });

            var custRec = window._currentReportingCustomer || {};
            if (!bParty && custRec) {
                bParty = custRec.n || custRec.name || '';
            }
            var calcGst = bTotalNet > bTotalGross ? (bTotalNet - bTotalGross) : Math.round(bTotalGross * 0.05);

            b = [
                normBill,
                bDate,
                bParty,
                custRec.p || '',
                bCity || custRec.ct || 'SURAT',
                custRec.st || 'GUJARAT',
                bTransport,
                bLrNo,
                bDate,
                bParcels,
                '-- KG',
                '',
                '',
                bBroker,
                bTotalGross,
                0,
                0,
                0,
                bTotalGross,
                calcGst,
                bTotalNet || bTotalGross,
                '',
                '',
                bItems,
                custRec.g || ''
            ];
        }
    }

    if (!b) {
        alert("Invoice details not found for Bill #" + normBill);
        return;
    }

    // Agent & Customer Privacy: strictly restrict invoice viewing
    var myCd = {};
    try { myCd = JSON.parse(localStorage.getItem('dsCustomerDetails') || '{}'); } catch (e) { }
    var isSelfService = !window.hasCRMAccess();
    var isAgentUser = isSelfService && Boolean(myCd.role === 'agent' || myCd.isAgent || (myCd.linkedAccount && String(myCd.linkedAccount).startsWith('AG')));
    if (isAgentUser) {
        var agentKws = window.getAgentKeywords ? window.getAgentKeywords(myCd) : [];
        var billBroker = String(b[13] || '').trim().toUpperCase();
        var isBrokerMatch = agentKws.some(function (kw) {
            if (!kw || kw.length < 2) return false;
            return billBroker.includes(kw) || (kw.length >= 3 && kw.includes(billBroker));
        });
        if (!isBrokerMatch) {
            alert("🔒 Access Denied: You can only view invoices where you are the broker.");
            return;
        }
    } else if (isSelfService) {
        var billParty = String(b[2] || '').trim().toUpperCase();
        var allowedNames = [
            String(myCd.linkedAccountName || '').trim().toUpperCase(),
            String(myCd.name || '').trim().toUpperCase(),
            String(myCd.linkedAccount || '').trim().toUpperCase(),
            ...(myCd.matchedAccounts || []).map(m => String(m.name || m.n || m.code || m.c || '').trim().toUpperCase())
        ].filter(Boolean);
        var isPartyMatch = allowedNames.some(function (n) {
            return n.length >= 3 && (billParty.includes(n) || n.includes(billParty));
        });
        if (!isPartyMatch) {
            alert("🔒 Access Denied: You can only view invoices for your own account.");
            return;
        }
    }

    window._currentActiveBillData = b;

    var container = document.getElementById('billInvoicePrintableContainer');
    if (!container) return;

    var cust = window._currentReportingCustomer || {};
    var billItems = b[23] || [];
    var totPcs = 0, totMts = 0;
    billItems.forEach(it => {
        totPcs += (parseFloat(it[4]) || 0);
        totMts += (parseFloat(it[5]) || 0);
    });

    var grossAmt = parseFloat(b[14]) || 0;
    var discAmt = parseFloat(b[17]) || 0;
    var discPct = parseFloat(b[16]) || 0;
    var gstAmt = parseFloat(b[19]) || 0;
    var netAmt = parseFloat(b[20]) || (grossAmt - Math.abs(discAmt) + gstAmt);
    if (!grossAmt && netAmt) grossAmt = netAmt;

    var taxableVal = Math.max(0, grossAmt - Math.abs(discAmt));
    var partyGstin = String((cust && cust.g) ? cust.g : (b[24] || '')).trim();
    var isGujarat = (partyGstin ? partyGstin.startsWith('24') : false) || String(b[5] || '').toUpperCase().includes('GUJARAT') || String((cust && cust.st) || '').toUpperCase().includes('GUJARAT') || String((cust && cust.ct) || '').toUpperCase().includes('SURAT');
    var rawStationState = b[5] || (cust && (cust.st || cust.ct)) || '';
    var placeOfSupply = rawStationState ? escHtml(rawStationState) : (isGujarat ? '24-Gujarat' : '-');
    var partyPan = (cust && cust.pan) ? String(cust.pan).trim() : (partyGstin.length >= 12 ? partyGstin.slice(2, 12) : '-');
    var buyerCityState = [cust && cust.ct ? cust.ct : '', b[5] || (cust && cust.st ? cust.st : '')].filter(Boolean).join(', ');
    var buyerPhone = b[3] || (cust && cust.p) || '-';
    var dueDaysLabel = (b[25] || (cust && cust.dueDays)) ? ('DUE DAYS: ' + escHtml(b[25] || cust.dueDays)) : 'DUE: As per terms';
    var wordsStr = window.numberToWordsIndian(netAmt);

    var cgstVal = isGujarat ? (gstAmt ? (gstAmt / 2) : (taxableVal * 0.025)) : 0;
    var sgstVal = isGujarat ? (gstAmt ? (gstAmt / 2) : (taxableVal * 0.025)) : 0;
    var igstVal = !isGujarat ? (gstAmt || (taxableVal * 0.05)) : 0;

    var SPEC = window.DS_PDF_REPORT_SPEC || {};
    var B = SPEC.BANK || {
        acLine: 'DURGA SAREES   |   HDFC BANK   |   IFSC: HDFC0000251',
        numIfscLine: 'A/C No.: 59209427113115   |   UPI ID: durgasarees@hdfcbank',
        upiUri: 'upi://pay?pa=durgasarees@hdfcbank&pn=DURGA%20SAREES&cu=INR'
    };
    var docKind = (SPEC && typeof SPEC.getBillDocKind === 'function')
        ? SPEC.getBillDocKind(b[0], b[22])
        : 'bill';
    var isCn = (docKind === 'cn');
    var isDn = (docKind === 'dn');
    var isCnOrDn = isCn || isDn;
    var docThemeHex = isCn ? '#1d4ed8' : (isDn ? '#b45309' : '#991b1b');
    var docTintBg = isCn ? '#eff6ff' : (isDn ? '#fffbeb' : '#fef2f2');
    var docWordsClr = isCn ? '#1e3a8a' : (isDn ? '#78350f' : '#7f1d1d');
    var docBadgeText = isCn ? 'CREDIT NOTE' : (isDn ? 'DEBIT NOTE' : 'TAX INVOICE');
    var docCopyLabel = isCn ? 'CREDIT NOTE COPY' : (isDn ? 'DEBIT NOTE COPY' : 'ORIGINAL FOR RECIPIENT');
    var docNoLabel = isCn ? 'CR. NOTE NO.' : (isDn ? 'DR. NOTE NO.' : 'BILL NO. ');
    var docRefLabel = isCnOrDn ? 'REF. INV. ' : 'CHALLAN  ';
    var docDueOrTotalLabel = isCn ? 'NET CREDIT AMT' : (isDn ? 'NET DEBIT AMT' : dueDaysLabel);

    var fmtBillDt = (SPEC && typeof SPEC.fmtPdfDateShort === 'function')
        ? SPEC.fmtPdfDateShort
        : function (v) {
            var s = String(v || '').trim();
            var m = s.match(/^(\d{4})[\/\-](0?[1-9]|1[0-2])[\/\-](0?[1-9]|[12]\d|3[01])/);
            if (m) return m[3].padStart(2, '0') + '-' + m[2].padStart(2, '0') + '-' + m[1].slice(2);
            var m2 = s.match(/^(0?[1-9]|[12]\d|3[01])[\/\-](0?[1-9]|1[0-2])[\/\-](\d{2}|\d{4})$/);
            if (m2) return m2[1].padStart(2, '0') + '-' + m2[2].padStart(2, '0') + '-' + (m2[3].length === 4 ? m2[3].slice(2) : m2[3]);
            return s;
        };
    var billDateFmt = fmtBillDt(b[1] || '');
    var lrDateFmt = fmtBillDt(b[8] || b[1] || '') || '-';
    var stationForUpi = (cust && cust.ct) || b[5] || '';
    var defaultUpiRemark = (SPEC && typeof SPEC.formatUpiScannerRemark === 'function')
        ? SPEC.formatUpiScannerRemark({ billNo: b[0], partyName: b[2], station: stationForUpi })
        : String('Bill ' + String(b[0] || '').trim() + (b[2] ? (' ' + String(b[2]).trim()) : '') + (stationForUpi ? (', ' + stationForUpi) : '')).trim().slice(0, 50);
    var billUpiObj = (SPEC && typeof SPEC.buildDynamicUpiUri === 'function')
        ? SPEC.buildDynamicUpiUri({ amount: netAmt, remark: defaultUpiRemark, billNo: b[0], partyName: b[2], station: stationForUpi, upiId: B.upiId })
        : { uri: B.upiUri || 'upi://pay?pa=durgasarees@hdfcbank&pn=DURGA%20SAREES&cu=INR', amount: (netAmt > 0 && netAmt <= 100000 ? Math.round(netAmt * 100) / 100 : 0), overLimit: netAmt > 100000, remark: defaultUpiRemark };
    var defaultUpiAmt = billUpiObj.amount;
    var upiUri = billUpiObj.uri || (B.upiUri || 'upi://pay?pa=durgasarees@hdfcbank&pn=DURGA%20SAREES&cu=INR');
    window._activeBillUpiState = isCnOrDn ? null : {
        amt: defaultUpiAmt,
        remark: billUpiObj.remark || defaultUpiRemark,
        overLimit: Boolean(billUpiObj.overLimit),
        rawNetAmt: netAmt,
        upiId: B.upiId || 'durgasarees@hdfcbank',
        uri: upiUri,
        docKind: docKind
    };
    window._currentActiveBillDocKind = docKind;

    var fmtIn2 = function (n) {
        return Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    };

    var html = `
    <div id="taxInvoicePrintDoc" style="font-family:'Segoe UI', Roboto, Arial, sans-serif; font-size:10px; color:#0f172a; background:#fff; padding:14px 16px; border:1.5px solid #334155; border-radius:4px; width:100%; max-width:740px; margin:0 auto; box-sizing:border-box; line-height:1.28; word-break:break-word; overflow-wrap:break-word;">
      
      <!-- Top invocation & phones -->
      <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:2px;">
        <span style="flex:1; font-size:8.5px; color:#475569; font-weight:600;">${docCopyLabel}</span>
        <span style="font-weight:800; font-size:11px; letter-spacing:0.8px; text-align:center; flex:2; color:${docThemeHex};">!! Shree Ganeshaya Namah !!</span>
        <span style="flex:1; text-align:right; font-size:9px; color:#1e293b; line-height:1.25; font-weight:600;">
          A/C. Mob.: 8128002150<br>
          PHONES: 0261-2337216
        </span>
      </div>

      <!-- Main Company Title & Original Logo -->
      <div style="text-align:center; margin-bottom:6px;">
        <div style="display:flex; align-items:center; justify-content:center; margin-bottom:3px;">
          <img id="taxInvoiceLogoImg" src="logo.png" alt="Durga Sarees" style="height:52px; max-width:260px; width:auto; object-fit:contain; display:inline-block;">
        </div>
        <div style="font-size:9.5px; font-weight:700; color:#0f172a;">
          GSTIN: <b>24ACMPT6714A1ZP</b> &nbsp;|&nbsp; Udyam (MSME): <b>UDYAM-GJ-22-0033441 (SMALL)</b> &nbsp;|&nbsp; PAN NO.: <b>ACMPT6714A</b>
        </div>
        <div style="font-size:8.5px; color:#334155; margin-top:2px;">
          1ST FLOOR, DURGA HOUSE, FP 48, BEHIND SAI KHATI MARKET, NEAR WATER TANK, UMARWADA, RING ROAD, SURAT - 395002
        </div>
        <div style="margin-top:5px; display:inline-block; background:${docThemeHex}; color:#fff; padding:3px 28px; font-size:12px; font-weight:800; letter-spacing:3px; border-radius:3px;">
          ${docBadgeText}
        </div>
      </div>

      <!-- Section: Buyer & Bill Details Grid -->
      <div style="border:1px solid #334155; border-radius:3px; overflow:hidden; margin-bottom:4px;">
        <div style="display:grid; grid-template-columns:1.25fr 0.75fr; font-size:9.5px; border-bottom:1px solid #cbd5e1;">
          <div style="padding:5px 8px; background:#f8fafc;">
            <div><b style="color:#475569;">${isCnOrDn ? 'Party:' : 'Buyer:'}</b> <span style="font-weight:800; font-size:11px; color:#0f172a;">${escHtml(b[2])}</span></div>
            ${b[4] ? `<div style="color:#334155; font-size:9px; line-height:1.25; margin-top:1px;">${escHtml(b[4])}</div>` : ''}
            <div style="margin-top:2px;"><b>CITY / STATE:</b> ${escHtml(buyerCityState || '-')} &nbsp;&nbsp; <b>PH.:</b> ${escHtml(buyerPhone)}</div>
            <div style="margin-top:2px; font-size:9px;">
              <b>GSTIN:</b> ${escHtml(partyGstin || 'Unregistered / N/A')} &nbsp;|&nbsp; <b>Place of Supply:</b> ${placeOfSupply} &nbsp;|&nbsp; <b>PAN:</b> ${escHtml(partyPan)}
            </div>
          </div>
          <div style="border-left:1px solid #cbd5e1; padding:5px 8px; background:${docTintBg}; font-size:9.5px; line-height:1.35;">
            <div><b>${docNoLabel}:</b> <span style="font-weight:800; font-size:11.5px; color:${docThemeHex};">${escHtml(b[0])}</span></div>
            <div><b>${docRefLabel}:</b> ${escHtml(b[0])}</div>
            <div><b>DATE     :</b> <b>${escHtml(billDateFmt)}</b></div>
            <div><b>ORDER NO :</b> - &nbsp;|&nbsp; <b>PAN:</b> ${escHtml(partyPan)}</div>
          </div>
        </div>

        <!-- Consignee & Agent -->
        <div style="display:grid; grid-template-columns:1.25fr 0.75fr; font-size:9px; border-bottom:1px solid #cbd5e1; padding:4px 8px; gap:6px;">
          <div>
            <b>Consignee:</b> <b>${escHtml(b[2])}</b> &nbsp;|&nbsp; <b>GSTIN:</b> ${escHtml(partyGstin || 'Unregistered / N/A')} &nbsp;|&nbsp; <b>ADDR:</b> ${escHtml(buyerCityState || '-')}
          </div>
          <div style="border-left:1px solid #e2e8f0; padding-left:8px;">
            <b>AGENT:</b> ${escHtml(b[13] || 'DIRECT')}
          </div>
        </div>

        <!-- Dispatch & Transport Info -->
        <div style="padding:4px 8px; display:grid; grid-template-columns:1.1fr 1fr 0.9fr; gap:2px 8px; font-size:9px; background:#f8fafc;">
          <div><b>L. R. NO.:</b> ${escHtml(b[7] || '-')}</div>
          <div><b>LR DATE:</b> ${escHtml(lrDateFmt)}</div>
          <div><b>WEIGHT:</b> ${escHtml(b[10] || '-')}</div>
          <div><b>TRANSPORT:</b> ${escHtml(b[6] || 'Local Dispatch')}</div>
          <div><b>CASE NO:</b> ${escHtml(b[9] || '1')}</div>
          <div><b>FREIGHT:</b> ${b[11] ? ('₹ ' + escHtml(b[11])) : '-'}</div>
          <div><b>STATION:</b> ${escHtml(b[5] || 'SURAT')}</div>
          <div style="grid-column:span 2; text-align:right;"><b>HSN:</b> 540752</div>
        </div>
      </div>

      <!-- Section: Itemized Table -->
      <table style="width:100%; table-layout:fixed; border-collapse:collapse; margin-top:2px; font-size:9.2px; word-break:break-word; border:1px solid #334155;">
        <thead>
          <tr style="background:#f1f5f9; color:#0f172a; border-bottom:1.2px solid #334155; font-weight:800;">
            <th style="padding:4px 2px; text-align:center; width:4%; border-right:1px solid #cbd5e1;">SR.</th>
            <th style="padding:4px 4px; text-align:left; width:28%; border-right:1px solid #cbd5e1;">PARTICULARS</th>
            <th style="padding:4px 2px; text-align:center; width:10%; border-right:1px solid #cbd5e1;">COLOUR</th>
            <th style="padding:4px 2px; text-align:center; width:9%; border-right:1px solid #cbd5e1;">PACKING</th>
            <th style="padding:4px 3px; text-align:right; width:7%; border-right:1px solid #cbd5e1;">PICS</th>
            <th style="padding:4px 3px; text-align:right; width:6%; border-right:1px solid #cbd5e1;">CUT</th>
            <th style="padding:4px 3px; text-align:right; width:9%; border-right:1px solid #cbd5e1;">METERS</th>
            <th style="padding:4px 3px; text-align:right; width:9%; border-right:1px solid #cbd5e1;">RATE</th>
            <th style="padding:4px 2px; text-align:center; width:5%; border-right:1px solid #cbd5e1;">PER</th>
            <th style="padding:4px 4px; text-align:right; width:13%;">AMOUNT</th>
          </tr>
        </thead>
        <tbody>
          ${billItems.length > 0 ? billItems.map((it, idx) => `
            <tr style="border-bottom:1px solid #e2e8f0; background:${idx % 2 === 1 ? '#f8fafc' : '#fff'};">
              <td style="padding:3px 2px; text-align:center; vertical-align:top; border-right:1px solid #e2e8f0;">${idx + 1}</td>
              <td style="padding:3px 4px; vertical-align:top; font-weight:700; border-right:1px solid #e2e8f0;">
                ${escHtml(it[0] || 'SAREE FINISH')}
                ${it[9] ? `<div style="font-weight:normal; font-size:8.5px; color:#475569;">(${escHtml(it[9])})</div>` : ''}
              </td>
              <td style="padding:3px 2px; text-align:center; vertical-align:top; border-right:1px solid #e2e8f0;">${escHtml(it[1] || '-')}</td>
              <td style="padding:3px 2px; text-align:center; vertical-align:top; border-right:1px solid #e2e8f0;">${escHtml(it[2] || 'THAILI')}</td>
              <td style="padding:3px 3px; text-align:right; vertical-align:top; font-variant-numeric:tabular-nums; border-right:1px solid #e2e8f0;">${Number(it[4] || 0).toLocaleString('en-IN')}</td>
              <td style="padding:3px 3px; text-align:right; vertical-align:top; font-variant-numeric:tabular-nums; border-right:1px solid #e2e8f0;">0.00</td>
              <td style="padding:3px 3px; text-align:right; vertical-align:top; font-variant-numeric:tabular-nums; border-right:1px solid #e2e8f0;">${it[5] ? fmtIn2(it[5]) : '0.00'}</td>
              <td style="padding:3px 3px; text-align:right; vertical-align:top; font-variant-numeric:tabular-nums; border-right:1px solid #e2e8f0;">${it[6] ? fmtIn2(it[6]) : '0.00'}</td>
              <td style="padding:3px 2px; text-align:center; vertical-align:top; border-right:1px solid #e2e8f0;">${escHtml(it[3] || 'MTS')}</td>
              <td style="padding:3px 4px; text-align:right; vertical-align:top; font-weight:700; font-variant-numeric:tabular-nums;">${fmtIn2(it[7])}</td>
            </tr>
          `).join('') : `
            <tr style="border-bottom:1px solid #e2e8f0;">
              <td style="padding:3px 2px; text-align:center; border-right:1px solid #e2e8f0;">1</td>
              <td style="padding:3px 4px; font-weight:700; border-right:1px solid #e2e8f0;">SAREE FINISH GOODS</td>
              <td style="padding:3px 2px; text-align:center; border-right:1px solid #e2e8f0;">-</td>
              <td style="padding:3px 2px; text-align:center; border-right:1px solid #e2e8f0;">THAILI</td>
              <td style="padding:3px 3px; text-align:right; border-right:1px solid #e2e8f0;">${(totPcs || 1).toLocaleString('en-IN')}</td>
              <td style="padding:3px 3px; text-align:right; border-right:1px solid #e2e8f0;">0.00</td>
              <td style="padding:3px 3px; text-align:right; border-right:1px solid #e2e8f0;">${totMts ? fmtIn2(totMts) : '0.00'}</td>
              <td style="padding:3px 3px; text-align:right; border-right:1px solid #e2e8f0;">-</td>
              <td style="padding:3px 2px; text-align:center; border-right:1px solid #e2e8f0;">MTS</td>
              <td style="padding:3px 4px; text-align:right; font-weight:700;">${fmtIn2(grossAmt)}</td>
            </tr>
          `}
        </tbody>
      </table>

      <!-- Section: Sub Total Row -->
      <div style="border:1px solid #334155; border-top:none; padding:4px 8px; background:#f1f5f9; display:flex; justify-content:space-between; font-weight:800; font-size:9.8px; font-variant-numeric:tabular-nums;">
        <span style="flex:1;">SUB TOTAL</span>
        <span style="width:70px; text-align:right;">${totPcs.toLocaleString('en-IN')} Pcs</span>
        <span style="width:95px; text-align:right;">${totMts ? fmtIn2(totMts) : '0.00'} Mts</span>
        <span style="width:120px; text-align:right;">₹ ${fmtIn2(grossAmt)}</span>
      </div>

      <!-- Section: Bank & UPI QR (for Tax Invoice) OR Note Adjustment Summary (for CN/DN) + Tax & Net Totals -->
      <div style="display:grid; grid-template-columns:1.15fr 0.85fr; border:1px solid #334155; border-top:none; background:#fff;">
        ${isCnOrDn ? `
        <div style="padding:7px 9px; border-right:1px solid #cbd5e1; display:flex; flex-direction:column; justify-content:center; gap:3px; background:#f8fafc;">
          <div style="font-weight:800; color:${docThemeHex}; font-size:9.2px;">${isCn ? 'CREDIT NOTE ADJUSTMENT' : 'DEBIT NOTE ADJUSTMENT'}</div>
          <div style="font-size:8.6px; color:#334155; line-height:1.35;">
            Issued against ${isCn ? 'goods return / rate difference / sales credit adjustment' : 'account debit / rate or charge adjustment'}.
          </div>
          ${b[7] ? `<div style="font-size:8.4px; color:#475569;"><b>REF L.R. NO.:</b> ${escHtml(b[7])} (${escHtml(b[6] || 'Direct')})</div>` : ''}
        </div>` : `
        <div id="taxInvoiceBankQrBox" style="padding:6px 8px; border-right:1px solid #cbd5e1; display:flex; justify-content:space-between; align-items:center; gap:8px; cursor:pointer;" onclick="window.open(window._activeBillUpiState && window._activeBillUpiState.uri ? window._activeBillUpiState.uri : 'upi://pay?pa=durgasarees@hdfcbank&pn=DURGA%20SAREES&cu=INR', '_self')">
          <div style="font-size:8.8px; line-height:1.35;">
            <div style="font-weight:800; color:#991b1b; margin-bottom:2px;">BANK &amp; UPI PAYMENT DETAILS</div>
            <div><b>BANK A/C:</b> 59209427113115 (HDFC BANK)</div>
            <div><b>IFSC:</b> HDFC0000251 &nbsp;|&nbsp; <b>UPI:</b> <span style="color:#0369a1; font-weight:800; text-decoration:underline;">durgasarees@hdfcbank</span></div>
          </div>
          <div style="text-align:center; flex-shrink:0;">
            <img id="taxInvoiceQrImg" alt="Scan UPI QR" style="width:64px; height:64px; border:1px solid #cbd5e1; border-radius:4px; padding:2px; background:#fff; display:none;">
            <div id="taxInvoiceQrAmtText" style="font-size:7.6px; font-weight:800; color:${billUpiObj.overLimit ? '#b45309' : '#0369a1'}; margin-top:1px;">${defaultUpiAmt > 0 ? ('Pay ₹' + fmtIn2(defaultUpiAmt)) : (billUpiObj.overLimit ? 'Open Amt (<= ₹1L)' : 'Scan to Pay')}</div>
            <div style="font-size:7px; font-weight:700; color:#0369a1; text-decoration:underline;">Tap / Scan to Pay</div>
          </div>
        </div>`}
        <div style="padding:5px 8px; font-size:9.5px; display:flex; flex-direction:column; justify-content:center; gap:2px; font-variant-numeric:tabular-nums;">
          ${discAmt ? `
          <div style="display:flex; justify-content:space-between;">
            <span>LESS (${fmtIn2(grossAmt)} × ${discPct ? discPct.toFixed(2) : '0.00'}%):</span>
            <b>-${fmtIn2(Math.abs(discAmt))}</b>
          </div>` : ''}
          ${isGujarat ? `
          <div style="display:flex; justify-content:space-between;">
            <span>CGST @ 2.50% (on ₹${fmtIn2(taxableVal)}):</span>
            <span>${fmtIn2(cgstVal)}</span>
          </div>
          <div style="display:flex; justify-content:space-between;">
            <span>SGST @ 2.50% (on ₹${fmtIn2(taxableVal)}):</span>
            <span>${fmtIn2(sgstVal)}</span>
          </div>` : `
          <div style="display:flex; justify-content:space-between;">
            <span>IGST @ 5.00% (on ₹${fmtIn2(taxableVal)}):</span>
            <span>${fmtIn2(igstVal)}</span>
          </div>`}
          <div style="border-top:1px solid #cbd5e1; margin-top:3px; padding-top:4px; display:flex; justify-content:space-between; align-items:center; font-weight:800; font-size:11.5px; color:${docThemeHex};">
            <span>${docDueOrTotalLabel}</span>
            <span>₹ ${fmtIn2(netAmt)}</span>
          </div>
        </div>
      </div>

      <!-- Amount in words -->
      <div style="border:1px solid #334155; border-top:none; padding:4px 8px; background:${docTintBg}; font-weight:700; font-size:9.2px; color:${docWordsClr};">
        <b>Amount in Words:</b> ${wordsStr}
      </div>

      <!-- Section: Terms & Conditions and Signature -->
      <div style="border:1px solid #334155; border-top:none; padding:6px 8px; font-size:8.5px; display:flex; justify-content:space-between; align-items:flex-end;">
        <div style="max-width:66%; line-height:1.35; color:#334155;">
          <b style="color:#0f172a;">TERMS &amp; CONDITIONS:</b><br>
          1) SUBJECT TO SURAT JURISDICTION.<br>
          ${isCnOrDn ? '2) THIS NOTE IS ISSUED ONLY FOR ACCOUNT ADJUSTMENT AGAINST REFERENCED TRANSACTION.<br>3) E. &amp; O.E.' : '2) GOODS HAVE BEEN SOLD &amp; DESPATCHED AT THE ENTIRE RISK OF THE PURCHASER.<br>3) COMPLAINTS REGARDING THIS INVOICE MUST BE INFORMED IN WRITING WITHIN 48 HOURS.'}
        </div>
        <div style="text-align:right; font-weight:800; font-size:9.5px; line-height:1.4; color:#0f172a;">
          FOR DURGA SAREES<br><br><br>
          AUTH. SIGNATORY
        </div>
      </div>

      <!-- Bottom dispatch footer -->
      <div style="display:flex; justify-content:space-between; align-items:center; font-size:8.8px; font-weight:700; margin-top:6px; color:#334155; flex-wrap:wrap; gap:6px;">
        <span>SALES MAN: ${escHtml(b[13] || 'DIRECT')}</span>
        <span>DELIVERED BY: -</span>
        <span>E-WAY BILL No: ${escHtml(b[12] || '-')}</span>
        <span>TRANSPORT: ${escHtml(b[6] || '-')}</span>
      </div>

    </div>`;

    container.innerHTML = html;

    if (typeof window.getDsLogoDataUrl === 'function') {
        window.getDsLogoDataUrl().then(function (lUrl) {
            var imgEl = document.getElementById('taxInvoiceLogoImg');
            if (imgEl && lUrl) imgEl.src = lUrl;
        }).catch(function () { });
    }
    if (!isCnOrDn && typeof window.generateDsUpiQrDataUrl === 'function') {
        window.generateDsUpiQrDataUrl(upiUri, 140).then(function (qrUrl) {
            var qrEl = document.getElementById('taxInvoiceQrImg');
            if (qrEl && qrUrl) {
                qrEl.src = qrUrl;
                qrEl.style.display = 'inline-block';
            }
        }).catch(function () { });
    }

    var modal = document.getElementById('billDetailModal');
    if (modal) {
        var wasBillOpen = (modal.style.display === 'flex');
        modal.style.display = 'flex';
        if (!wasBillOpen && typeof history !== 'undefined' && typeof history.pushState === 'function') {
            try { history.pushState({ modal: 'billDetailModal' }, '', '#billDetailModal'); } catch (e) { }
        }
        if (typeof window.updateAndroidBackState === 'function') {
            window.updateAndroidBackState();
        }
    }
};

window.getDsLogoDataUrl = async function () {
    if (window._dsLogoDataUrlCache) return window._dsLogoDataUrlCache;
    return new Promise(function (resolve) {
        try {
            var img = new Image();
            img.crossOrigin = 'Anonymous';
            img.onload = function () {
                try {
                    var c = document.createElement('canvas');
                    var natW = img.naturalWidth || img.width || 220;
                    var natH = img.naturalHeight || img.height || 80;
                    var targetW = Math.min(natW, 220);
                    var targetH = Math.max(1, Math.round(natH * (targetW / natW)));
                    c.width = targetW;
                    c.height = targetH;
                    c.getContext('2d').drawImage(img, 0, 0, targetW, targetH);
                    var dataUrl = c.toDataURL('image/png');
                    window._dsLogoDataUrlCache = dataUrl;
                    resolve(dataUrl);
                } catch (e) { resolve(''); }
            };
            img.onerror = function () { resolve(''); };
            img.src = './logo.png';
        } catch (e) { resolve(''); }
    });
};

window.generateDsUpiQrDataUrl = async function (upiUri, size) {
    var uri = String(upiUri || (window.DS_PDF_REPORT_SPEC && window.DS_PDF_REPORT_SPEC.BANK && window.DS_PDF_REPORT_SPEC.BANK.upiUri) || 'upi://pay?pa=durgasarees@hdfcbank&pn=DURGA%20SAREES&cu=INR');
    var px = size || 180;
    if (typeof window.QRCode !== 'function') return '';
    var tmp = document.createElement('div');
    tmp.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:' + px + 'px;height:' + px + 'px;';
    document.body.appendChild(tmp);
    try {
        new window.QRCode(tmp, {
            text: uri,
            width: px,
            height: px,
            colorDark: '#0f172a',
            colorLight: '#ffffff',
            correctLevel: window.QRCode.CorrectLevel ? window.QRCode.CorrectLevel.M : 0
        });
        var cvs = tmp.querySelector('canvas');
        if (cvs && typeof cvs.toDataURL === 'function') {
            var cUrl = cvs.toDataURL('image/png');
            if (cUrl && cUrl.indexOf('data:image/') === 0 && cUrl.length > 100) return cUrl;
        }
        var img = tmp.querySelector('img');
        if (img) {
            for (var i = 0; i < 6; i++) {
                if (img.src && img.src.indexOf('data:image/') === 0 && img.src.length > 100) return img.src;
                await new Promise(function (r) { setTimeout(r, 20); });
            }
        }
        return '';
    } catch (e) {
        return '';
    } finally {
        try { document.body.removeChild(tmp); } catch (e2) { }
    }
};

window.openBillModal = window.openBillInvoiceModal;

window.closeBillModal = function (fromHistory) {
    var modal = document.getElementById('billDetailModal');
    var wasOpen = Boolean(modal && modal.style.display === 'flex');
    if (modal) modal.style.display = 'none';
    if (!fromHistory && wasOpen && typeof window !== 'undefined' && window.location && window.location.hash === '#billDetailModal' && typeof history !== 'undefined' && typeof history.back === 'function') {
        window._ignoreNextBillPop = true;
        try { history.back(); } catch (e) { window._ignoreNextBillPop = false; }
    }
    if (typeof window.updateAndroidBackState === 'function') {
        window.updateAndroidBackState();
    }
};

window.buildBillUpiUri = function (amtVal, remarkVal) {
    var SPEC = window.DS_PDF_REPORT_SPEC || {};
    var B = SPEC.BANK || {};
    var upiId = B.upiId || (window._activeBillUpiState && window._activeBillUpiState.upiId) || 'durgasarees@hdfcbank';
    if (SPEC && typeof SPEC.buildDynamicUpiUri === 'function') {
        return SPEC.buildDynamicUpiUri({
            amount: amtVal,
            remark: remarkVal,
            upiId: upiId
        }).uri;
    }
    var numAmt = parseFloat(amtVal);
    var cleanRem = String(remarkVal || '').replace(/\s+/g, ' ').trim().slice(0, 50);
    var uri = 'upi://pay?pa=' + encodeURIComponent(upiId) + '&pn=DURGA%20SAREES';
    if (numAmt > 0 && isFinite(numAmt) && numAmt <= 100000) uri += '&am=' + numAmt.toFixed(2);
    if (cleanRem) uri += '&tn=' + encodeURIComponent(cleanRem);
    uri += '&cu=INR';
    return uri;
};

// Build true A4 Portrait jsPDF (595.28 x 841.89 pt) from #taxInvoicePrintDoc using fixed 794px A4 width
window.generateBillInvoiceJsPDF = async function () {
    var invoiceEl = document.getElementById('taxInvoicePrintDoc');
    if (!invoiceEl || !window.html2canvas || !window.jspdf || !window.jspdf.jsPDF) return null;

    var logoUrl = (typeof window.getDsLogoDataUrl === 'function') ? await window.getDsLogoDataUrl() : '';
    var logoEl = document.getElementById('taxInvoiceLogoImg');
    if (logoEl && logoUrl) logoEl.src = logoUrl;
    var isCnOrDnDoc = (window._currentActiveBillDocKind === 'cn' || window._currentActiveBillDocKind === 'dn');
    var st = (!isCnOrDnDoc && window._activeBillUpiState) ? window._activeBillUpiState : {};
    var upiUri = (!isCnOrDnDoc) ? (st.uri || window.buildBillUpiUri(st.amt, st.remark)) : '';
    var qrUrl = (!isCnOrDnDoc && typeof window.generateDsUpiQrDataUrl === 'function') ? await window.generateDsUpiQrDataUrl(upiUri, 140) : '';
    var qrEl = document.getElementById('taxInvoiceQrImg');
    if (qrEl && qrUrl) {
        qrEl.src = qrUrl;
        qrEl.style.display = 'inline-block';
    }

    var hostWrap = document.createElement('div');
    hostWrap.style.cssText = 'position:fixed; left:-99999px; top:0; width:794px; background:#ffffff; padding:14px; box-sizing:border-box; z-index:-1;';
    var cloneDoc = invoiceEl.cloneNode(true);
    cloneDoc.style.width = '766px';
    cloneDoc.style.maxWidth = '766px';
    cloneDoc.style.minWidth = '766px';
    cloneDoc.style.margin = '0 auto';
    cloneDoc.style.boxSizing = 'border-box';
    var cloneLogo = cloneDoc.querySelector('#taxInvoiceLogoImg');
    if (cloneLogo && logoUrl) cloneLogo.src = logoUrl;
    var cloneQr = cloneDoc.querySelector('#taxInvoiceQrImg');
    if (cloneQr && qrUrl) {
        cloneQr.src = qrUrl;
        cloneQr.style.display = 'inline-block';
    }
    hostWrap.appendChild(cloneDoc);
    document.body.appendChild(hostWrap);

    try {
        var qrBoxEl = !isCnOrDnDoc ? cloneDoc.querySelector('#taxInvoiceBankQrBox') : null;
        var hostRect = hostWrap.getBoundingClientRect();
        var qrRect = qrBoxEl ? qrBoxEl.getBoundingClientRect() : null;
        var linkRel = (qrRect && hostRect.width > 0 && hostRect.height > 0) ? {
            xRatio: Math.max(0, (qrRect.left - hostRect.left) / hostRect.width),
            yRatio: Math.max(0, (qrRect.top - hostRect.top) / hostRect.height),
            wRatio: Math.min(1, qrRect.width / hostRect.width),
            hRatio: Math.min(1, qrRect.height / hostRect.height)
        } : null;

        var canvas = await window.html2canvas(hostWrap, {
            scale: 1.5,
            useCORS: true,
            backgroundColor: '#ffffff',
            width: 794,
            windowWidth: 794
        });
        var { jsPDF } = window.jspdf;
        var pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4', compress: true });
        var pw = pdf.internal.pageSize.getWidth();   // 595.28 pt
        var ph = pdf.internal.pageSize.getHeight();  // 841.89 pt
        var margin = 14;
        var maxW = pw - (margin * 2);
        var maxH = ph - (margin * 2);
        var totalDrawH = canvas.height * (maxW / canvas.width);

        if (totalDrawH <= maxH) {
            pdf.addImage(canvas.toDataURL('image/jpeg', 0.72), 'JPEG', margin, margin, maxW, totalDrawH, undefined, 'MEDIUM');
            if (linkRel && upiUri && typeof pdf.link === 'function') {
                pdf.link(margin + (linkRel.xRatio * maxW), margin + (linkRel.yRatio * totalDrawH), linkRel.wRatio * maxW, linkRel.hRatio * totalDrawH, { url: upiUri });
            }
        } else if (totalDrawH <= maxH * 1.18) {
            // Slightly tall single-bill fits cleanly onto 1 A4 portrait sheet without losing aspect ratio
            var fitScale = maxH / canvas.height;
            var fitW = canvas.width * fitScale;
            var fitX = (pw - fitW) / 2;
            pdf.addImage(canvas.toDataURL('image/jpeg', 0.72), 'JPEG', fitX, margin, fitW, maxH, undefined, 'MEDIUM');
            if (linkRel && upiUri && typeof pdf.link === 'function') {
                pdf.link(fitX + (linkRel.xRatio * fitW), margin + (linkRel.yRatio * maxH), linkRel.wRatio * fitW, linkRel.hRatio * maxH, { url: upiUri });
            }
        } else {
            // Multi-page A4 portrait pagination at full A4 width
            var slicePxH = Math.max(50, Math.floor(maxH * (canvas.width / maxW)));
            var boxTopPx = linkRel ? (linkRel.yRatio * canvas.height) : -1;
            var boxBotPx = linkRel ? ((linkRel.yRatio + linkRel.hRatio) * canvas.height) : -1;
            var yOffsetPx = 0;
            var pageIdx = 0;
            while (yOffsetPx < canvas.height) {
                var curH = Math.min(slicePxH, canvas.height - yOffsetPx);
                var sliceCvs = document.createElement('canvas');
                sliceCvs.width = canvas.width;
                sliceCvs.height = curH;
                sliceCvs.getContext('2d').drawImage(canvas, 0, yOffsetPx, canvas.width, curH, 0, 0, canvas.width, curH);
                if (pageIdx > 0) pdf.addPage();
                var curDrawH = curH * (maxW / canvas.width);
                pdf.addImage(sliceCvs.toDataURL('image/jpeg', 0.72), 'JPEG', margin, margin, maxW, curDrawH, undefined, 'MEDIUM');
                if (linkRel && upiUri && typeof pdf.link === 'function') {
                    var interTop = Math.max(boxTopPx, yOffsetPx);
                    var interBot = Math.min(boxBotPx, yOffsetPx + curH);
                    if (interBot > interTop) {
                        var ptPerPx = maxW / canvas.width;
                        pdf.link(
                            margin + (linkRel.xRatio * maxW),
                            margin + ((interTop - yOffsetPx) * ptPerPx),
                            linkRel.wRatio * maxW,
                            (interBot - interTop) * ptPerPx,
                            { url: upiUri }
                        );
                    }
                }
                yOffsetPx += curH;
                pageIdx++;
            }
        }
        return pdf;
    } finally {
        try { document.body.removeChild(hostWrap); } catch (e) { }
    }
};

// Print Bill Invoice (A4 Portrait — uses native Android PrintManager in Capacitor, popup on Web)
window.printBillInvoice = async function () {
    var printContent = document.getElementById('taxInvoicePrintDoc');
    if (!printContent) {
        alert("Invoice content not ready.");
        return;
    }
    var b = window._currentActiveBillData;
    var billNo = (b && b[0]) ? String(b[0]).replace(/[^a-zA-Z0-9_-]/g, '_') : 'Invoice';
    var jobName = 'DurgaSarees_Invoice_' + billNo;

    var isNative = Boolean(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
    var printerPlugin = isNative ? (window.CapacitorPrinter || (window.Capacitor.Plugins && window.Capacitor.Plugins.Printer)) : null;
    if (isNative) {
        if (printerPlugin && typeof printerPlugin.print === 'function') {
            try {
                // Prefer exact A4 Portrait PDF document so Android PrintManager uses A4 size
                var a4Pdf = await window.generateBillInvoiceJsPDF();
                if (a4Pdf) {
                    await printerPlugin.print({ content: "base64:" + a4Pdf.output('datauristring'), name: jobName, orientation: 'portrait' });
                    return;
                }
            } catch (pdfPrintErr) {
                var pErrMsg = (pdfPrintErr && pdfPrintErr.message) ? pdfPrintErr.message : String(pdfPrintErr || '');
                if (/cancel/i.test(pErrMsg)) return;
                console.warn("A4 PDF print fallback to HTML:", pdfPrintErr);
            }
            try {
                if (typeof window.getDsLogoDataUrl === 'function') {
                    var logoUrl = await window.getDsLogoDataUrl();
                    var logoEl = document.getElementById('taxInvoiceLogoImg');
                    if (logoEl && logoUrl) logoEl.src = logoUrl;
                }
                var qrEl = document.getElementById('taxInvoiceQrImg');
                if (qrEl && typeof window.generateDsUpiQrDataUrl === 'function') {
                    var st2 = window._activeBillUpiState || {};
                    var upiUri = st2.uri || window.buildBillUpiUri(st2.amt, st2.remark);
                    var qrUrl = await window.generateDsUpiQrDataUrl(upiUri, 180);
                    if (qrUrl) { qrEl.src = qrUrl; qrEl.style.display = 'inline-block'; }
                }
            } catch (e) { }
            var natCss = '@page { size: A4 portrait; margin: 8mm; } body { font-family: "Segoe UI", Roboto, Arial, sans-serif; margin: 0; padding: 8px; background: #fff; width: 766px; -webkit-print-color-adjust: exact; print-color-adjust: exact; } #taxInvoicePrintDoc { width: 766px !important; max-width: 766px !important; border-width: 1px !important; } @media print { body { margin: 0; padding: 0; } }';
            var natHtml = '<!DOCTYPE html><html><head><meta charset="utf-8"><title>' + jobName + '</title><style>' + natCss + '</style></head><body>' + printContent.outerHTML + '</body></html>';
            try {
                await printerPlugin.print({ content: natHtml, name: jobName, orientation: 'portrait' });
                return;
            } catch (err) {
                var em = (err && err.message) ? err.message : String(err || '');
                if (/cancel/i.test(em)) return;
                alert("Print error: " + em);
                return;
            }
        }
        // Never call window.open('') inside Capacitor Android (triggers external browser chooser)
        if (typeof window.shareBillInvoicePDF === 'function') {
            window.shareBillInvoicePDF();
        } else {
            alert("Native print service unavailable on this device.");
        }
        return;
    }

    var printCss = '@page { size: A4 portrait; margin: 8mm; } body { font-family: "Segoe UI", Roboto, Arial, sans-serif; margin: 0; padding: 8px; background: #fff; -webkit-print-color-adjust: exact; print-color-adjust: exact; } #taxInvoicePrintDoc { max-width: 100% !important; width: 100% !important; border-width: 1px !important; } @media print { body { margin: 0; padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; } }';
    var fullHtml = '<!DOCTYPE html><html><head><meta charset="utf-8"><title>' + jobName + '</title><style>' + printCss + '</style></head><body>' + printContent.outerHTML + '</body></html>';
    var printWindow = window.open('', '', 'width=850,height=1050');
    if (!printWindow) {
        window.print();
        return;
    }
    printWindow.document.write(fullHtml);
    printWindow.document.close();
    printWindow.focus();
    setTimeout(() => { printWindow.print(); printWindow.close(); }, 350);
};

// Share Tax Invoice as A4 Portrait PDF
window.shareBillInvoicePDF = async function () {
    var invoiceEl = document.getElementById('taxInvoicePrintDoc');
    if (!invoiceEl) {
        alert("Invoice content not ready.");
        return;
    }
    var b = window._currentActiveBillData;
    var billNo = (b && b[0]) ? String(b[0]).replace(/[^a-zA-Z0-9]/g, '_') : 'Invoice';
    var dk = window._currentActiveBillDocKind || 'bill';
    var docPrefix = dk === 'cn' ? 'CreditNote' : (dk === 'dn' ? 'DebitNote' : 'Invoice');
    var docDialogTitle = dk === 'cn' ? 'Share Credit Note PDF' : (dk === 'dn' ? 'Share Debit Note PDF' : 'Share Tax Invoice PDF');
    var fileName = `DurgaSarees_${docPrefix}_${billNo}.pdf`;

    var btn = window.event ? (window.event.currentTarget || window.event.target) : null;
    var oldText = btn ? btn.innerHTML : '';
    if (btn) btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> A4 PDF...';

    var isNative = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
    var isIOSBrowser = !isNative && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
    var preOpenedWindow = null;
    if (isIOSBrowser) {
        try {
            preOpenedWindow = window.open('', '_blank');
            if (preOpenedWindow) {
                preOpenedWindow.document.write('<!DOCTYPE html><html><body style="font-family:sans-serif; text-align:center; padding:50px; background:#f8fafc;"><div style="color:#be185d; font-size:18px; font-weight:bold;">Generating Invoice PDF...</div></body></html>');
            }
        } catch (e) { }
    }

    try {
        var pdf = await window.generateBillInvoiceJsPDF();
        if (pdf) {
            var fsPlugin = isNative ? (window.CapacitorFilesystem || (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Filesystem)) : null;
            var sharePlugin = isNative ? (window.CapacitorShare || (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Share)) : null;
            if (isNative && fsPlugin && sharePlugin) {
                var pureBase64 = pdf.output('datauristring').split(',')[1];
                var writeRes = await fsPlugin.writeFile({
                    path: fileName,
                    data: pureBase64,
                    directory: 'CACHE'
                });
                await (window.safeNativeShare ? window.safeNativeShare(sharePlugin, {
                    title: fileName,
                    files: [writeRes.uri],
                    dialogTitle: docDialogTitle
                }) : sharePlugin.share({
                    title: fileName,
                    files: [writeRes.uri],
                    dialogTitle: docDialogTitle
                }));
            } else {
                var pdfBlob = pdf.output('blob');
                if (preOpenedWindow && !preOpenedWindow.closed) {
                    preOpenedWindow.location.href = URL.createObjectURL(pdfBlob);
                } else if (navigator.share && navigator.canShare && navigator.canShare({ files: [new File([pdfBlob], fileName, { type: 'application/pdf' })] })) {
                    var fileObj = new File([pdfBlob], fileName, { type: 'application/pdf' });
                    await navigator.share({ files: [fileObj], title: fileName });
                } else {
                    pdf.save(fileName);
                }
            }
        } else {
            if (preOpenedWindow && !preOpenedWindow.closed) preOpenedWindow.close();
            window.printBillInvoice();
        }
    } catch (e) {
        console.warn("PDF generation error, fallback to print:", e);
        if (preOpenedWindow && !preOpenedWindow.closed) preOpenedWindow.close();
        window.printBillInvoice();
    } finally {
        if (btn) btn.innerHTML = oldText;
    }
};

// Number to Words in Indian Currency System
window.numberToWordsIndian = function (amount) {
    var num = Math.round(Math.abs(Number(amount) || 0));
    if (num === 0) return 'ZERO ONLY';
    var a = ['', 'ONE ', 'TWO ', 'THREE ', 'FOUR ', 'FIVE ', 'SIX ', 'SEVEN ', 'EIGHT ', 'NINE ', 'TEN ',
        'ELEVEN ', 'TWELVE ', 'THIRTEEN ', 'FOURTEEN ', 'FIFTEEN ', 'SIXTEEN ', 'SEVENTEEN ', 'EIGHTEEN ', 'NINETEEN '];
    var b = ['', '', 'TWENTY ', 'THIRTY ', 'FORTY ', 'FIFTY ', 'SIXTY ', 'SEVENTY ', 'EIGHTY ', 'NINETY '];

    function inWords(n) {
        if (n < 20) return a[n];
        var digit = n % 10;
        return b[Math.floor(n / 10)] + (digit ? a[digit] : '');
    }

    var str = '';
    var crore = Math.floor(num / 10000000);
    num %= 10000000;
    var lakh = Math.floor(num / 100000);
    num %= 100000;
    var thousand = Math.floor(num / 1000);
    num %= 1000;
    var hundred = Math.floor(num / 100);
    var rest = num % 100;

    if (crore > 0) str += inWords(crore) + 'CRORE ';
    if (lakh > 0) str += inWords(lakh) + 'LAKH ';
    if (thousand > 0) str += inWords(thousand) + 'THOUSAND ';
    if (hundred > 0) str += inWords(hundred) + 'HUNDRED ';
    if (rest > 0) {
        str += inWords(rest);
    }
    return (str.trim() + ' ONLY').toUpperCase();
};

// Share Bill via WhatsApp
window.shareBillWhatsApp = function () {
    var b = window._currentActiveBillData;
    if (!b) return;

    var bDtWa = (window.DS_PDF_REPORT_SPEC && typeof window.DS_PDF_REPORT_SPEC.fmtPdfDateShort === 'function')
        ? window.DS_PDF_REPORT_SPEC.fmtPdfDateShort(b[1] || '')
        : String(b[1] || '');
    var dkWa = window._currentActiveBillDocKind || 'bill';
    var docLabelWa = dkWa === 'cn' ? 'Credit Note' : (dkWa === 'dn' ? 'Debit Note' : 'Invoice');
    var phone = (b[3] && b[3].length === 10) ? ('91' + b[3]) : (b[3] || '');
    var msg = `Namaste ${b[2]},\nGreeting from Durga Sarees!\nHere are details of ${docLabelWa} #${b[0]} dated ${bDtWa}:\n• Net Amount: ₹ ${Math.round(b[20] || 0).toLocaleString('en-IN')}\n• Transport: ${b[6] || 'Direct'}\n• LR No: ${b[7] || 'N/A'}\n• Status: ${b[21] === 'Y' ? 'Paid' : 'Unpaid'}\nThank you!`;

    var url = `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`;
    window.open(url, '_blank');
};

// Share Active Customer Report as PDF (Landscape Format)
window.shareReportPDF = async function () {
    var printContent = document.getElementById('erpReportPrintWrapper');
    if (!printContent) {
        alert("Report content is still loading. Please wait a moment and try again.");
        return;
    }

    var cust = window._currentReportingCustomer;
    var activeTab = window._activeCustomerReportTab || 'report';
    var pTitle = (cust && cust.c !== 'ALL' && cust.n) ? cust.n : (window._mjSelectedParty || 'Party');
    var custName = String(pTitle).replace(/[^a-zA-Z0-9]/g, '_');
    var fileName = `DurgaSarees_${activeTab}_${custName}.pdf`;

    var btn = window.event ? (window.event.currentTarget || window.event.target) : null;
    var oldText = btn ? btn.innerHTML : '';
    if (btn) btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Generating PDF...';

    // Synchronously open window for iOS Safari in browser before async await
    var isNative = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
    var isIOSBrowser = !isNative && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
    var preOpenedWindow = null;
    if (isIOSBrowser) {
        try {
            preOpenedWindow = window.open('', '_blank');
            if (preOpenedWindow) {
                preOpenedWindow.document.write('<!DOCTYPE html><html><body style="font-family:sans-serif; text-align:center; padding:50px; background:#f8fafc;"><div style="color:#be185d; font-size:18px; font-weight:bold; margin-bottom:8px;">Generating Report PDF...</div><div style="color:#64748b; font-size:13px;">Please wait, opening in a moment.</div></body></html>');
            }
        } catch (e) { }
    }

    try {
        if (window.jspdf && window.jspdf.jsPDF) {
            var { jsPDF } = window.jspdf;
            if (typeof jsPDF.API.autoTable !== 'function' && window.jspdfAutoTable && window.jspdfAutoTable.applyPlugin) {
                window.jspdfAutoTable.applyPlugin(jsPDF);
            }

            var SPEC = window.DS_PDF_REPORT_SPEC;
            var pdf = new jsPDF({ orientation: SPEC.PAGE.orientation, unit: 'pt', format: SPEC.PAGE.size, compress: true });
            var M = SPEC.PAGE.margin;
            var pageW = pdf.internal.pageSize.getWidth();
            var pageH = pdf.internal.pageSize.getHeight();
            var totalPagesToken = '{total_pages_count_string}';

            // Resolve best firm label, party address & city from shared DS_PDF_REPORT_SPEC
            var firmSelEl = document.getElementById('custRepFirmSelect');
            var firmCode = firmSelEl ? String(firmSelEl.value || 'DS') : 'DS';
            var repBills = window._currentActiveReport && window._currentActiveReport.bills;
            var partyMeta = SPEC.resolvePartyPdfHeader(cust, repBills, window._mjSelectedParty || 'Party', 'N/A');
            var partyNameStr = partyMeta.rawName;
            var partyAddrCity = partyMeta.partyAddrCity;
            var fmtPdfDateShort = SPEC.fmtPdfDateShort;
            var fmtPdfIndianNum = SPEC.fmtPdfIndianNum;
            var genDateTimeStr = SPEC.fmtIstGenDateTime();

            // 1. Red Header Banner with Original Company Logo
            var bannerTitle = SPEC.getBannerTitle(activeTab, firmCode);
            var R = SPEC.RGB;
            var TY = SPEC.TYPOGRAPHY;
            var dsLogoUrl = (typeof window.getDsLogoDataUrl === 'function') ? await window.getDsLogoDataUrl() : '';

            pdf.setFillColor(...R.bannerBg);
            pdf.rect(M, 12, pageW - (M * 2), 24, 'F');
            if (dsLogoUrl) {
                try {
                    pdf.setFillColor(255, 255, 255);
                    pdf.roundedRect(M + 4, 14, 52, 20, 2, 2, 'F');
                    pdf.addImage(dsLogoUrl, 'PNG', M + 6, 15, 48, 18, undefined, 'FAST');
                } catch (lgErr) { }
            }
            pdf.setTextColor(...R.bannerText);
            pdf.setFontSize(TY.bannerSize);
            pdf.setFont('helvetica', 'bold');
            pdf.text(bannerTitle, dsLogoUrl ? (M + 62 + ((pageW - (M * 2) - 62) / 2)) : (pageW / 2), 27, { align: 'center' });

            // 2. Party (Name + Address, City) & Date Sub-header
            var pLine1Full = (`PARTY: ${partyNameStr}${partyAddrCity ? '   |   ' + partyAddrCity : ''}`).replace(/₹\s*/g, 'Rs. ');
            pdf.setFontSize(TY.partyLineSize);
            pdf.setFont('helvetica', 'bold');
            var pLine1Wrapped = pdf.splitTextToSize(pLine1Full, pageW - 42);

            var fromDate = document.getElementById('repFromDate') ? fmtPdfDateShort(document.getElementById('repFromDate').value) : '';
            var toDate = document.getElementById('repToDate') ? fmtPdfDateShort(document.getElementById('repToDate').value) : '';
            var dtRange = (fromDate || toDate) ? `Dates: ${fromDate || '01-04-26'} to ${toDate || 'Current'}` : 'All Dates';
            var pLine2Full = `PH: ${partyMeta.phoneStr}    |    GST: ${partyMeta.gstStr}    |    ${dtRange}`.replace(/₹\s*/g, 'Rs. ');
            pdf.setFontSize(TY.metaLineSize);
            pdf.setFont('helvetica', 'normal');
            var pLine2Wrapped = pdf.splitTextToSize(pLine2Full, pageW - 42);

            var subBoxH = 8 + (pLine1Wrapped.length * 10) + (pLine2Wrapped.length * 9) + 4;
            pdf.setFillColor(...R.subBoxBg);
            pdf.rect(M, 36, pageW - (M * 2), subBoxH, 'F');
            pdf.setDrawColor(...R.subBoxBorder);
            pdf.rect(M, 36, pageW - (M * 2), subBoxH, 'S');

            pdf.setTextColor(...R.subBoxTitle);
            pdf.setFontSize(TY.partyLineSize);
            pdf.setFont('helvetica', 'bold');
            pdf.text(pLine1Wrapped, M + 6, 46);

            pdf.setFont('helvetica', 'normal');
            pdf.setFontSize(TY.metaLineSize);
            pdf.setTextColor(...R.subBoxMeta);
            pdf.text(pLine2Wrapped, M + 6, 46 + (pLine1Wrapped.length * 10));

            var tableStartY = 36 + subBoxH + 6;

            // 3. Fast Vector Table (Portrait auto-fit, Indian commas, right-aligned numbers, DD-MM-YY dates)
            var tableEl = document.querySelector('#erpReportPrintWrapper table');
            if (tableEl && typeof pdf.autoTable === 'function') {
                var exportTable = tableEl.cloneNode(true);
                var workColIndices = [];
                var colHeaders = [];
                var headRow = exportTable.querySelector('thead tr');
                if (headRow) {
                    Array.from(headRow.children).forEach(function (cell, idx) {
                        var t = String(cell.textContent || '').trim().toUpperCase();
                        if (t === 'WORK' || t === '+WORK') {
                            workColIndices.push(idx);
                        } else {
                            colHeaders.push(t);
                        }
                    });
                }
                var numericColFlags = {};
                var isIdColHeader = SPEC.isIdColHeader;
                var isDateColHeader = SPEC.isDateColHeader;

                Array.from(exportTable.querySelectorAll('tr')).forEach(function (tr) {
                    for (var wi = workColIndices.length - 1; wi >= 0; wi--) {
                        var cIdx = workColIndices[wi];
                        if (tr.children[cIdx]) tr.removeChild(tr.children[cIdx]);
                    }
                    var isHeadTr = Boolean(tr.parentElement && tr.parentElement.tagName === 'THEAD');
                    Array.from(tr.children).forEach(function (cell, ci) {
                        var txt = String(cell.textContent || '').replace(/\s+/g, ' ').replace(/₹\s*/g, 'Rs. ').replace(/^[▼▶•]\s*/, '').trim();
                        if (isHeadTr) {
                            cell.textContent = txt;
                            return;
                        }
                        var hdr = colHeaders[ci] || '';
                        var nextTxt = fmtPdfDateShort(txt);
                        if (nextTxt !== txt || isDateColHeader(hdr)) {
                            cell.textContent = nextTxt;
                            return;
                        }
                        if (!isIdColHeader(hdr)) {
                            var numRes = fmtPdfIndianNum(txt);
                            if (numRes.isNum) {
                                numericColFlags[ci] = true;
                                cell.textContent = numRes.text;
                                return;
                            }
                        }
                        cell.textContent = txt;
                    });
                });

                var colCount = colHeaders.length || 6;
                var tblTypo = SPEC.getTableTypography(colCount);
                var pdfFontSz = tblTypo.fontSize;
                var pdfPad = tblTypo.cellPadding;
                var colStyles = {};
                Object.keys(numericColFlags).forEach(function (ciKey) {
                    colStyles[ciKey] = { halign: 'right' };
                });

                pdf.autoTable({
                    html: exportTable,
                    startY: tableStartY,
                    tableWidth: pageW - (M * 2),
                    margin: { left: M, right: M, top: 16, bottom: 24 },
                    theme: 'grid',
                    styles: {
                        fontSize: pdfFontSz,
                        cellPadding: pdfPad,
                        font: 'helvetica',
                        textColor: R.tableText,
                        lineColor: R.tableBorder,
                        lineWidth: 0.45,
                        overflow: 'linebreak'
                    },
                    headStyles: {
                        fillColor: R.tableHeadBg,
                        textColor: R.tableHeadText,
                        fontStyle: 'bold',
                        fontSize: pdfFontSz
                    },
                    footStyles: {
                        fillColor: (activeTab === 'outstanding') ? R.osFootBg : R.defaultFootBg,
                        textColor: (activeTab === 'outstanding') ? R.osFootText : R.defaultFootText,
                        fontStyle: 'bold',
                        fontSize: pdfFontSz + 0.3
                    },
                    columnStyles: colStyles,
                    didParseCell: function (data) {
                        var rawCellTxt = Array.isArray(data.cell.text) ? data.cell.text.join(' ').trim() : String(data.cell.text || '').trim();
                        if (data.section === 'head') {
                            if (numericColFlags[data.column.index]) data.cell.styles.halign = 'right';
                            return;
                        }
                        if (!isIdColHeader(colHeaders[data.column.index]) && fmtPdfIndianNum(rawCellTxt).isNum) {
                            data.cell.styles.halign = 'right';
                        } else if (numericColFlags[data.column.index] && (rawCellTxt === '-' || rawCellTxt === '—')) {
                            data.cell.styles.halign = 'right';
                        }
                    },
                    didDrawPage: function () {
                        pdf.setDrawColor(...R.footerRule);
                        pdf.setLineWidth(0.4);
                        pdf.line(M, pageH - 16, pageW - M, pageH - 16);
                        pdf.setFont('helvetica', 'normal');
                        pdf.setFontSize(TY.footerSize);
                        pdf.setTextColor(...R.footerText);
                        pdf.text(`Generated: ${genDateTimeStr}`, M, pageH - 7);
                        pdf.text(`Page ${pdf.internal.getNumberOfPages()} of ${totalPagesToken}  |  Durga Sarees`, pageW - M, pageH - 7, { align: 'right' });
                    }
                });
            } else if (typeof html2canvas === 'function') {
                var fbWrap = document.createElement('div');
                fbWrap.style.cssText = 'position:fixed; left:-99999px; top:0; width:794px; background:#ffffff; padding:8px; box-sizing:border-box; z-index:-1;';
                fbWrap.appendChild(printContent.cloneNode(true));
                document.body.appendChild(fbWrap);
                try {
                    var canvas = await html2canvas(fbWrap, { scale: 1.4, useCORS: true, backgroundColor: '#ffffff', width: 794, windowWidth: 794 });
                    var imgW = pageW - (M * 2);
                    var firstMaxH = Math.max(100, pageH - tableStartY - 22);
                    var nextMaxH = pageH - (M * 2) - 22;
                    var totalDrawH = (canvas.height * imgW) / canvas.width;
                    if (totalDrawH <= firstMaxH) {
                        pdf.addImage(canvas.toDataURL('image/jpeg', 0.72), 'JPEG', M, tableStartY, imgW, totalDrawH, undefined, 'MEDIUM');
                    } else {
                        var yPx = 0;
                        var pIdx = 0;
                        while (yPx < canvas.height) {
                            var availH = (pIdx === 0) ? firstMaxH : nextMaxH;
                            var slicePx = Math.max(50, Math.floor(availH * (canvas.width / imgW)));
                            var curH = Math.min(slicePx, canvas.height - yPx);
                            var sCvs = document.createElement('canvas');
                            sCvs.width = canvas.width;
                            sCvs.height = curH;
                            sCvs.getContext('2d').drawImage(canvas, 0, yPx, canvas.width, curH, 0, 0, canvas.width, curH);
                            if (pIdx > 0) pdf.addPage();
                            pdf.addImage(sCvs.toDataURL('image/jpeg', 0.72), 'JPEG', M, pIdx === 0 ? tableStartY : M, imgW, curH * (imgW / canvas.width), undefined, 'MEDIUM');
                            yPx += curH;
                            pIdx++;
                        }
                    }
                } finally {
                    try { document.body.removeChild(fbWrap); } catch (fe) { }
                }
            }

            // 4. Bank Details & UPI Payment QR Code Box (shared DS_PDF_REPORT_SPEC.BANK)
            var B = SPEC.BANK;
            var bankBoxY = (pdf.lastAutoTable && pdf.lastAutoTable.finalY) ? (pdf.lastAutoTable.finalY + 10) : (tableStartY + 40);
            var bankBoxH = B.boxHeight;
            if (bankBoxY + bankBoxH > pageH - 22) {
                pdf.addPage();
                bankBoxY = 20;
                pdf.setDrawColor(...R.footerRule);
                pdf.setLineWidth(0.4);
                pdf.line(M, pageH - 16, pageW - M, pageH - 16);
                pdf.setFont('helvetica', 'normal');
                pdf.setFontSize(TY.footerSize);
                pdf.setTextColor(...R.footerText);
                pdf.text(`Generated: ${genDateTimeStr}`, M, pageH - 7);
                pdf.text(`Page ${pdf.internal.getNumberOfPages()} of ${totalPagesToken}  |  Durga Sarees`, pageW - M, pageH - 7, { align: 'right' });
            }

            pdf.setFillColor(...R.bankBoxBg);
            pdf.setDrawColor(...R.bankBoxBorder);
            pdf.setLineWidth(0.6);
            pdf.roundedRect(M, bankBoxY, pageW - (M * 2), bankBoxH, 4, 4, 'FD');

            pdf.setFont('helvetica', 'bold');
            pdf.setFontSize(TY.bankHeaderSize);
            pdf.setTextColor(...R.bankTitle);
            pdf.text(B.header, M + 8, bankBoxY + 14);

            pdf.setFont('helvetica', 'bold');
            pdf.setFontSize(TY.bankTextSize);
            pdf.setTextColor(...R.bankText);
            pdf.text(B.acLine, M + 8, bankBoxY + 27);
            pdf.text(B.numIfscLine, M + 8, bankBoxY + 39);

            var osPendForQr = 0;
            if (activeTab === 'outstanding') {
                osPendForQr = parseFloat(printContent.getAttribute('data-os-pend-total')) || 0;
                if (!osPendForQr && cust && Number(cust.b) > 0 && cust.d === 'Dr') osPendForQr = Number(cust.b);
            }
            var repUpiInfo = (SPEC && typeof SPEC.buildDynamicUpiUri === 'function')
                ? SPEC.buildDynamicUpiUri({
                    amount: osPendForQr,
                    partyName: partyNameStr,
                    station: (cust && (cust.ct || cust.station)) || '',
                    upiId: B.upiId
                })
                : { uri: B.upiUri, amount: 0, overLimit: false, remark: '' };
            var repUpiText = B.upiLine;
            if (repUpiInfo.amount > 0) {
                repUpiText = 'Tap Box to Pay UPI: ' + (B.upiId || 'durgasarees@hdfcbank') + '  |  Amt: Rs. ' + SPEC.fmtInd(repUpiInfo.amount, 2) + ' (' + repUpiInfo.remark + ')';
            } else if (repUpiInfo.overLimit) {
                repUpiText = 'Tap Box to Pay UPI: ' + (B.upiId || 'durgasarees@hdfcbank') + '  |  Open Amt (<=Rs. 1L UPI; NEFT/RTGS >1L)';
            } else if (repUpiInfo.remark) {
                repUpiText = 'Tap Box to Pay UPI: ' + (B.upiId || 'durgasarees@hdfcbank') + '  |  Note: ' + repUpiInfo.remark;
            }
            pdf.setFont('helvetica', 'bold');
            pdf.setFontSize(7.1);
            pdf.setTextColor(...R.bankUpi);
            pdf.text(SPEC.cleanPdfText(repUpiText), M + 8, bankBoxY + 52, { maxWidth: pageW - (M * 2) - (B.qrSize + 24) });

            // Generate UPI QR Code via reliable async helper
            var upiQrDataUrl = (typeof window.generateDsUpiQrDataUrl === 'function')
                ? await window.generateDsUpiQrDataUrl(repUpiInfo.uri || B.upiUri, 140)
                : '';
            if (upiQrDataUrl) {
                pdf.addImage(upiQrDataUrl, 'PNG', pageW - M - (B.qrSize + 7), bankBoxY + 5, B.qrSize, B.qrSize, undefined, 'FAST');
            }
            if (typeof pdf.link === 'function' && (repUpiInfo.uri || B.upiUri)) {
                pdf.link(M, bankBoxY, pageW - (M * 2), bankBoxH, { url: repUpiInfo.uri || B.upiUri });
            }

            if (typeof pdf.putTotalPages === 'function') {
                pdf.putTotalPages(totalPagesToken);
            }

            // 1. Native Capacitor Sharing (App on Android & iPhone)
            var fsPlugin = isNative ? (window.CapacitorFilesystem || (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Filesystem)) : null;
            var sharePlugin = isNative ? (window.CapacitorShare || (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Share)) : null;
            if (isNative && fsPlugin && sharePlugin) {
                try {
                    var pureBase64 = pdf.output('datauristring').split(',')[1];
                    var writeResult = await fsPlugin.writeFile({
                        path: fileName,
                        data: pureBase64,
                        directory: "CACHE"
                    });
                    await (window.safeNativeShare ? window.safeNativeShare(sharePlugin, {
                        title: `Durga Sarees - ${activeTab.toUpperCase()}`,
                        text: `Attached ERP Report (${activeTab.toUpperCase()}) for ${cust ? cust.n : ''}`,
                        files: [writeResult.uri]
                    }) : sharePlugin.share({
                        title: `Durga Sarees - ${activeTab.toUpperCase()}`,
                        text: `Attached ERP Report (${activeTab.toUpperCase()}) for ${cust ? cust.n : ''}`,
                        files: [writeResult.uri]
                    }));
                    if (btn) btn.innerHTML = oldText;
                    return;
                } catch (natErr) {
                    console.warn("Capacitor native share error:", natErr);
                }
            }

            var pdfBlob = pdf.output('blob');
            var blobUrl = URL.createObjectURL(pdfBlob);

            // 2. iOS Safari in browser: load into pre-opened window
            if (preOpenedWindow && !preOpenedWindow.closed) {
                preOpenedWindow.location.href = blobUrl;
                if (btn) btn.innerHTML = oldText;
                return;
            }

            // 3. Web Share API with File
            var pdfFile = new File([pdfBlob], fileName, { type: 'application/pdf' });
            if (navigator.canShare && navigator.canShare({ files: [pdfFile] })) {
                try {
                    await navigator.share({
                        title: `Durga Sarees - ${activeTab.toUpperCase()} (${cust ? cust.n : ''})`,
                        text: `Attached ERP Report (${activeTab.toUpperCase()}) for ${cust ? cust.n : ''}`,
                        files: [pdfFile]
                    });
                    if (btn) btn.innerHTML = oldText;
                    return;
                } catch (shareErr) {
                    if (shareErr.name === 'AbortError') {
                        if (btn) btn.innerHTML = oldText;
                        return;
                    }
                    console.warn("navigator.share error:", shareErr);
                }
            }

            // 4. Desktop / Web browser download fallback
            var dlLink = document.createElement('a');
            dlLink.href = blobUrl;
            dlLink.download = fileName;
            document.body.appendChild(dlLink);
            dlLink.click();
            setTimeout(function () {
                document.body.removeChild(dlLink);
            }, 1000);

            if (btn) btn.innerHTML = oldText;
            return;
        }
    } catch (e) {
        console.warn("jsPDF html2canvas error, using print fallback:", e);
    }

    if (preOpenedWindow && !preOpenedWindow.closed) preOpenedWindow.close();
    if (btn) btn.innerHTML = oldText;
    window.printActiveCustomerReport();
};
window.downloadReportPDF = window.shareReportPDF;

// Print Active Customer Report (A4 Portrait — uses native Android PrintManager in Capacitor, popup on Web)
window.printActiveCustomerReport = async function () {
    var printContent = document.getElementById('erpReportPrintWrapper');
    if (!printContent) return;
    var repCss = '@page { size: A4 portrait; margin: 8mm; } body { font-family: "Segoe UI", Roboto, Arial, sans-serif; padding: 10px; background: #fff; -webkit-print-color-adjust: exact; print-color-adjust: exact; } table { width:100%; border-collapse:collapse; font-size:9.5px; } th, td { border:1px solid #cbd5e1; padding:3px 5px; } @media print { body { margin:0; padding:0; -webkit-print-color-adjust: exact; print-color-adjust: exact; } }';
    var fullHtml = '<!DOCTYPE html><html><head><meta charset="utf-8"><title>ERP Report - Durga Sarees</title><style>' + repCss + '</style></head><body>' + printContent.outerHTML + '</body></html>';

    var isNative = Boolean(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
    var printerPlugin = isNative ? (window.CapacitorPrinter || (window.Capacitor.Plugins && window.Capacitor.Plugins.Printer)) : null;
    if (isNative) {
        if (printerPlugin && typeof printerPlugin.print === 'function') {
            try {
                await printerPlugin.print({ content: fullHtml, name: 'DurgaSarees_ERP_Report', orientation: 'portrait' });
                return;
            } catch (err) {
                var em = (err && err.message) ? err.message : String(err || '');
                if (/cancel/i.test(em)) return;
                alert("Print error: " + em);
                return;
            }
        }
        alert("Native print service unavailable on this device.");
        return;
    }

    var printWindow = window.open('', '', 'width=850,height=1050');
    if (!printWindow) {
        window.print();
        return;
    }
    printWindow.document.write(fullHtml);
    printWindow.document.close();
    printWindow.focus();
    setTimeout(() => { printWindow.print(); printWindow.close(); }, 350);
};

// Preferred Transport Setter & City-Ranked Search (Cart & Checkout)
window.setOrderTransport = function (val) {
    var valClean = String(val || '').trim();
    localStorage.setItem('ds_preferred_transport', valClean);
    try {
        var cd = JSON.parse(localStorage.getItem('dsCustomerDetails') || '{}');
        cd.transport = valClean;
        localStorage.setItem('dsCustomerDetails', JSON.stringify(cd));
    } catch (e) { }
    var inp = document.getElementById('orderTransportInput');
    if (inp && inp.value !== valClean) inp.value = valClean;
    var cdInp = document.getElementById('cdTransport');
    if (cdInp && cdInp.value !== valClean) cdInp.value = valClean;
};

window.getRankedTransportsForCity = function (cityName) {
    var rawCity = String(cityName || '').trim().toUpperCase().split('(')[0].trim();
    var map = new Map();
    function addTr(trRaw, ctRaw) {
        var tr = String(trRaw || '').trim();
        if (!tr || tr === '-' || tr.toUpperCase() === 'DIRECT' || tr.toUpperCase() === 'SELF' || tr.toUpperCase() === 'HAND DELIVERY') return;
        var key = tr.toUpperCase();
        var rec = map.get(key) || { name: tr, cityCount: 0, totalCount: 0 };
        rec.totalCount += 1;
        var ctClean = String(ctRaw || '').trim().toUpperCase().split('(')[0].trim();
        if (rawCity && ctClean && (ctClean === rawCity || ctClean.includes(rawCity) || rawCity.includes(ctClean))) {
            rec.cityCount += 1;
        }
        map.set(key, rec);
    }
    var list = window._compiledCustomersList || window._customerDirectoryMaster || [];
    for (var i = 0; i < list.length; i++) {
        if (list[i].tr) addTr(list[i].tr, list[i].ct || list[i].station || '');
    }
    try {
        var repMap = (window._accountingReportsCache && window._accountingReportsCache.reports) || {};
        Object.keys(repMap).forEach(function (k) {
            var rep = repMap[k];
            if (rep && Array.isArray(rep.finishSales)) {
                rep.finishSales.forEach(function (fs) { if (fs && fs[12]) addTr(fs[12], ''); });
            }
        });
    } catch (e) { }
    var arr = Array.from(map.values());
    arr.sort(function (a, b) {
        if ((b.cityCount > 0) !== (a.cityCount > 0)) return b.cityCount > 0 ? 1 : -1;
        if (b.cityCount !== a.cityCount) return b.cityCount - a.cityCount;
        return b.totalCount - a.totalCount;
    });
    return arr;
};

window.handleTransportSearchInput = function (query, dropId, stationInputId, targetInputId) {
    var drop = document.getElementById(dropId);
    if (!drop) return;
    var q = String(query || '').trim().toLowerCase();
    var cityName = '';
    if (stationInputId) {
        var stEl = document.getElementById(stationInputId);
        if (stEl) cityName = stEl.value || '';
    }
    if (!cityName) {
        try {
            var effCd = (typeof window.getEffectiveOrderCustomerDetails === 'function') ? window.getEffectiveOrderCustomerDetails() : {};
            var cd = JSON.parse(localStorage.getItem('dsCustomerDetails') || '{}');
            cityName = (window.activeOrderOnBehalf && window.activeOrderOnBehalf.station) || (effCd && effCd.station) || cd.station || '';
        } catch (e) { }
    }
    var list = window.getRankedTransportsForCity(cityName);
    var tokens = q ? q.split(/\s+/).filter(Boolean) : [];
    var hits = list.filter(function (item) {
        if (tokens.length === 0) return true;
        var low = item.name.toLowerCase();
        return tokens.every(function (t) { return low.indexOf(t) !== -1; });
    }).slice(0, 35);
    if (hits.length === 0) {
        drop.style.display = 'none';
        drop.innerHTML = '';
        return;
    }
    var cityShort = String(cityName || '').trim().split('(')[0].trim();
    drop.innerHTML = hits.map(function (h) {
        var valSafe = encodeURIComponent(h.name).replace(/'/g, '%27');
        var badge = h.cityCount > 0
            ? `<span style="background:#dcfce7; color:#15803d; padding:1px 5px; border-radius:4px; font-size:9px; font-weight:700;">📍 ${escHtml(cityShort || 'City')} (${h.cityCount})</span>`
            : `<span style="color:#64748b; font-size:9px;">${h.totalCount} parties</span>`;
        return `<div onclick="var v=decodeURIComponent('${valSafe}'); var el=document.getElementById('${targetInputId}'); if(el) el.value=v; if(window.setOrderTransport) window.setOrderTransport(v); var d=document.getElementById('${dropId}'); if(d) d.style.display='none';"
            style="padding:6px 9px; border-bottom:1px solid #f1f5f9; cursor:pointer; display:flex; justify-content:space-between; align-items:center; gap:6px; background:${h.cityCount > 0 ? '#f0fdf4' : '#fff'};"
            onmouseover="this.style.background='#f8fafc'" onmouseout="this.style.background='${h.cityCount > 0 ? '#f0fdf4' : '#fff'}'">
            <span style="font-size:11.5px; font-weight:${h.cityCount > 0 ? '700' : '600'}; color:#0f172a; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">🚚 ${escHtml(h.name)}</span>
            ${badge}
        </div>`;
    }).join('');
    drop.style.display = 'block';
};

// ==========================================
// 🛒 ADMIN ORDER & PARTY SELECT CONTROLLER
// (Select party, auto-prefill station/state/agent/transport/gst, editable fields, contact-style search)
// ==========================================

window.GST_STATE_MAP = {
    '01': 'JAMMU AND KASHMIR', '02': 'HIMACHAL PRADESH', '03': 'PUNJAB', '04': 'CHANDIGARH',
    '05': 'UTTARAKHAND', '06': 'HARYANA', '07': 'DELHI', '08': 'RAJASTHAN', '09': 'UTTAR PRADESH',
    '10': 'BIHAR', '11': 'SIKKIM', '12': 'ARUNACHAL PRADESH', '13': 'NAGALAND', '14': 'MANIPUR',
    '15': 'MIZORAM', '16': 'TRIPURA', '17': 'MEGHALAYA', '18': 'ASSAM', '19': 'WEST BENGAL',
    '20': 'JHARKHAND', '21': 'ODISHA', '22': 'CHHATTISGARH', '23': 'MADHYA PRADESH', '24': 'GUJARAT',
    '25': 'DAMAN AND DIU', '26': 'DADRA AND NAGAR HAVELI', '27': 'MAHARASHTRA', '28': 'ANDHRA PRADESH',
    '29': 'KARNATAKA', '30': 'GOA', '31': 'LAKSHADWEEP', '32': 'KERALA', '33': 'TAMIL NADU',
    '34': 'PUDUCHERRY', '35': 'ANDAMAN AND NICOBAR', '36': 'TELANGANA', '37': 'ANDHRA PRADESH', '38': 'LADAKH'
};

window.detectStateFromCustomer = function (cust) {
    if (!cust) return '';
    if (cust.st && typeof cust.st === 'string' && cust.st.trim() && cust.st.trim() !== '-') return cust.st.trim();
    var gst = String(cust.g || cust.gst || '').trim();
    if (gst.length >= 2 && window.GST_STATE_MAP[gst.substring(0, 2)]) {
        return window.GST_STATE_MAP[gst.substring(0, 2)];
    }
    var txt = ((cust.ct || cust.station || '') + ' ' + (cust.a || cust.address || '')).toUpperCase();
    if (txt.includes('(M.H') || txt.includes('(MH') || txt.includes('MAHARASHTRA') || txt.includes('MUMBAI') || txt.includes('PUNE') || txt.includes('NAGPUR') || txt.includes('BHUSAVAL')) return 'MAHARASHTRA';
    if (txt.includes('(G.J') || txt.includes('(GJ') || txt.includes('GUJARAT') || txt.includes('SURAT') || txt.includes('AHMEDABAD') || txt.includes('RAJKOT') || txt.includes('VADODARA')) return 'GUJARAT';
    if (txt.includes('(R.J') || txt.includes('(RJ') || txt.includes('(RAJ') || txt.includes('RAJASTHAN') || txt.includes('JAIPUR') || txt.includes('JODHPUR')) return 'RAJASTHAN';
    if (txt.includes('(M.P') || txt.includes('(MP') || txt.includes('MADHYA PRADESH') || txt.includes('INDORE') || txt.includes('BHOPAL') || txt.includes('JABALPUR')) return 'MADHYA PRADESH';
    if (txt.includes('(U.P') || txt.includes('(UP') || txt.includes('UTTAR PRADESH') || txt.includes('KANPUR') || txt.includes('LUCKNOW') || txt.includes('VARANASI') || txt.includes('AGRA')) return 'UTTAR PRADESH';
    if (txt.includes('(C.G') || txt.includes('(CG') || txt.includes('CHHATTISGARH') || txt.includes('RAIPUR') || txt.includes('BILASPUR')) return 'CHHATTISGARH';
    if (txt.includes('(A.P') || txt.includes('(AP') || txt.includes('ANDHRA PRADESH') || txt.includes('VIJAYWADA') || txt.includes('VISAKHAPATNAM') || txt.includes('GUNTUR')) return 'ANDHRA PRADESH';
    if (txt.includes('(T.S') || txt.includes('(TS') || txt.includes('TELANGANA') || txt.includes('HYDERABAD') || txt.includes('WARANGAL')) return 'TELANGANA';
    if (txt.includes('(O.D') || txt.includes('(OD') || txt.includes('ODISHA') || txt.includes('ORISSA') || txt.includes('CUTTACK') || txt.includes('BHUBANESWAR')) return 'ODISHA';
    if (txt.includes('(W.B') || txt.includes('(WB') || txt.includes('WEST BENGAL') || txt.includes('KOLKATA') || txt.includes('SILIGURI')) return 'WEST BENGAL';
    if (txt.includes('(B.R') || txt.includes('(BR') || txt.includes('BIHAR') || txt.includes('PATNA') || txt.includes('GAYA') || txt.includes('MUZAFFARPUR')) return 'BIHAR';
    if (txt.includes('(J.K') || txt.includes('(JK') || txt.includes('JHARKHAND') || txt.includes('RANCHI') || txt.includes('JAMSHEDPUR') || txt.includes('DHANBAD')) return 'JHARKHAND';
    if (txt.includes('(K.A') || txt.includes('(KA') || txt.includes('KARNATAKA') || txt.includes('BANGALORE') || txt.includes('BENGALURU') || txt.includes('MYSORE')) return 'KARNATAKA';
    if (txt.includes('(T.N') || txt.includes('(TN') || txt.includes('(T.M') || txt.includes('TAMIL NADU') || txt.includes('CHENNAI') || txt.includes('MADURAI') || txt.includes('COIMBATORE')) return 'TAMIL NADU';
    if (txt.includes('(K.L') || txt.includes('(KL') || txt.includes('KERALA') || txt.includes('KOCHI') || txt.includes('CALICUT')) return 'KERALA';
    if (txt.includes('(H.R') || txt.includes('(HR') || txt.includes('HARYANA') || txt.includes('ROHTAK') || txt.includes('PANIPAT') || txt.includes('AMBALA')) return 'HARYANA';
    if (txt.includes('(P.B') || txt.includes('(PB') || txt.includes('PUNJAB') || txt.includes('LUDHIANA') || txt.includes('AMRITSAR') || txt.includes('JALANDHAR')) return 'PUNJAB';
    if (txt.includes('(A.S') || txt.includes('(AS') || txt.includes('ASSAM') || txt.includes('GUWAHATI')) return 'ASSAM';
    if (txt.includes('DELHI')) return 'DELHI';
    return '';
};

function highlightContactMatch(text, tokens) {
    if (!text) return '';
    var escaped = esc(String(text));
    if (!tokens || tokens.length === 0) return escaped;
    var sorted = tokens.filter(Boolean).map(t => {
        var cleanT = t.replace(/\./g, '');
        if (!cleanT) return '';
        return cleanT.split('').map(function (ch) {
            return /[a-z0-9]/i.test(ch) ? (ch + '\\.?\\s*') : ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        }).join('');
    }).filter(Boolean).sort((a, b) => b.length - a.length);
    if (sorted.length === 0) return escaped;
    var regex = new RegExp('(' + sorted.join('|') + ')', 'gi');
    return escaped.replace(regex, '<mark style="background:#fef08a; color:#854d0e; font-weight:bold; padding:0 2px; border-radius:2px;">$1</mark>');
}

// ☁️ Overlay live party links from Firebase onto local accounts
window.mergeFirebasePartyLinks = async function (list) {
    if (!list || !Array.isArray(list)) return;
    try {
        var token = await getCachedAuthToken();
        var headers = {};
        if (token) headers['Authorization'] = 'Bearer ' + token;
        var res = await fetch("https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/PartyLinks?pageSize=1000", {
            headers: headers
        });
        if (!res.ok) return;
        var data = await res.json();
        var docs = (data && data.documents) ? data.documents : [];
        if (docs.length === 0) return;

        var linksMap = new Map();
        docs.forEach(doc => {
            if (!doc.fields) return;
            var f = doc.fields;
            var code = (f.partyCode && f.partyCode.stringValue) ? f.partyCode.stringValue.trim().toUpperCase() : doc.name.split('/').pop().toUpperCase();
            var pName = (f.partyName && f.partyName.stringValue) ? f.partyName.stringValue.trim().toUpperCase() : '';
            var info = {
                code: code,
                name: pName || code,
                phone: f.phone ? f.phone.stringValue : '',
                station: f.station ? f.station.stringValue : '',
                state: f.state ? f.state.stringValue : '',
                agent: f.agent ? f.agent.stringValue : '',
                transport: f.transport ? f.transport.stringValue : '',
                gst: f.gst ? f.gst.stringValue : '',
                role: f.role ? f.role.stringValue : 'customer',
                pricingTier: f.pricingTier ? f.pricingTier.stringValue : 'b2b',
                isApproved: f.isApproved ? f.isApproved.booleanValue : true
            };
            linksMap.set(code, info);
            if (pName && pName !== code) linksMap.set(pName, info);
            var p10 = String(info.phone || '').replace(/\D/g, '').slice(-10);
            if (p10.length === 10) {
                linksMap.set(p10, info);
                linksMap.set('+91' + p10, info);
            }
        });

        list.forEach(c => {
            var kCode = (c.c || '').trim().toUpperCase();
            var kName = (c.n || '').trim().toUpperCase();
            var l = linksMap.get(kCode) || (kName ? linksMap.get(kName) : null);
            if (!l && Array.isArray(c.cleanPhones)) {
                for (var p of c.cleanPhones) {
                    if (linksMap.get(p)) { l = linksMap.get(p); break; }
                }
            }
            if (l) {
                if (l.phone) {
                    if (!c.p) c.p = l.phone;
                    var lp10 = String(l.phone).replace(/\D/g, '').slice(-10);
                    if (lp10.length === 10) {
                        if (!Array.isArray(c.cleanPhones)) c.cleanPhones = [];
                        if (!c.cleanPhones.includes(lp10)) c.cleanPhones.push(lp10);
                        if (!Array.isArray(c.phones)) c.phones = [];
                        if (!c.phones.includes(lp10)) c.phones.push(lp10);
                    }
                }
                if (l.state) c.st = l.state;
                if (l.station && (!c.ct || c.ct === 'Unknown')) c.ct = l.station;
                if (l.agent && !c.ag) c.ag = l.agent;
                if (l.transport && !c.tr) c.tr = l.transport;
                if (l.pricingTier) c.pricingTier = l.pricingTier;
                if (l.gst && !c.g) c.g = l.gst;
                if (l.role) {
                    c.role = l.role;
                    if (l.role === 'agent') { c.isAgent = true; c.atype = '12'; }
                }
                c.isLinked = true;
                c.isApproved = l.isApproved;
            }
        });

        // Add any Firebase parties not yet in local ERP list so all contacts are searchable
        var existingCodes = new Set(list.map(c => (c.c || c.n || '').trim().toUpperCase()));
        linksMap.forEach(function (l, code) {
            if (/^\+?\d{10,13}$/.test(code)) return; // Strictly skip phone index keys
            if (!existingCodes.has(code)) {
                var cleanP = l.phone ? String(l.phone).replace(/\D/g, '').slice(-10) : '';
                var newCust = {
                    c: code,
                    n: code,
                    p: cleanP,
                    ct: l.station || '',
                    st: l.state || '',
                    ag: l.agent || '',
                    tr: l.transport || '',
                    g: l.gst || '',
                    b: 0,
                    d: '',
                    pb: 0,
                    isLinked: true,
                    isApproved: l.isApproved,
                    cleanPhones: cleanP.length === 10 ? [cleanP] : [],
                    phones: cleanP.length === 10 ? [cleanP] : []
                };
                list.push(newCust);
                existingCodes.add(code);
            }
        });

        try {
            var backupObj = {};
            linksMap.forEach((v, k) => { backupObj[k] = v; });
            localStorage.setItem('ds_party_links_backup', JSON.stringify(backupObj));
        } catch (e) { }
    } catch (err) {
        console.warn("mergeFirebasePartyLinks error:", err);
    }
};

window.handleCdPartySearchInput = function (val) {
    var clr = document.getElementById('btnClearCdPartySearch');
    if (clr) clr.style.display = (val && String(val).trim()) ? 'block' : 'none';
    window.searchAndSelectParty(val);
};

window.clearCdPartySearch = function () {
    var inp = document.getElementById('cdPartySearch');
    if (inp) {
        inp.value = '';
        inp.focus();
    }
    var clr = document.getElementById('btnClearCdPartySearch');
    if (clr) clr.style.display = 'none';
    var resEl = document.getElementById('cdPartySearchResults');
    if (resEl) {
        resEl.innerHTML = '';
        resEl.style.display = 'none';
    }
};

window.scorePartySearchMatch = function (c, cleanQuery, tokens) {
    if (!c) return 0;
    var qStr = String(cleanQuery || '').toLowerCase().replace(/\./g, '').trim();
    var toks = Array.isArray(tokens) && tokens.length ? tokens : (qStr ? qStr.split(/\s+/).filter(Boolean) : []);
    var firstTok = toks[0] || qStr;
    var n = String(c.n || c.name || '').toLowerCase().replace(/\./g, '').trim();
    var ct = String(c.ct || c.station || '').toLowerCase().replace(/\./g, '').trim();
    var code = String(c.c || c.code || '').toLowerCase().replace(/\./g, '').trim();
    var hasBal = (Math.abs(Number(c.b) || 0) > 0 || (Number(c.pb) || 0) > 0 || c.ho === true) ? 1 : 0;

    var score = hasBal ? 1500 : 0;
    if (qStr && n === qStr) score += 10000;
    else if (qStr && code === qStr) score += 9000;
    else if (qStr && n.startsWith(qStr)) score += 5000;
    else if (toks.length > 0 && toks.every(function (t) { return n.includes(t); })) {
        score += n.startsWith(firstTok) ? 3500 : (n.includes(' ' + firstTok) ? 2800 : 2200);
    } else if (firstTok && n.includes(firstTok)) {
        score += n.startsWith(firstTok) ? 2400 : (n.includes(' ' + firstTok) ? 2000 : 1600);
    } else if (firstTok) {
        if (ct.startsWith(firstTok)) score += 600;
        else if (ct.includes(' ' + firstTok)) score += 450;
        else if (ct.includes(firstTok)) score += 300;
        else score += 150;
    }
    return score;
};

window.comparePartySearchMatches = function (a, b, cleanQuery, tokens) {
    var qStr = String(cleanQuery || '').toLowerCase().replace(/\./g, '').trim();
    var toks = Array.isArray(tokens) && tokens.length ? tokens : (qStr ? qStr.split(/\s+/).filter(Boolean) : []);
    // Prioritize parties matching by name/code over station/agent-only matches, then highest balance FIRST
    var isNameMatch = function (item) {
        if (!qStr) return 1;
        var n = String((item && (item.n || item.name)) || '').toLowerCase().replace(/\./g, '');
        var code = String((item && (item.c || item.code)) || '').toLowerCase().replace(/\./g, '');
        return (toks.every(function (t) { return n.includes(t) || code.includes(t); })) ? 1 : 0;
    };
    var nmDiff = isNameMatch(b) - isNameMatch(a);
    if (nmDiff !== 0) return nmDiff;

    var aBal = Math.abs(Number(a && a.b) || 0);
    var bBal = Math.abs(Number(b && b.b) || 0);
    if (bBal !== aBal) return bBal - aBal;

    var aPb = (Number(a && a.pb) || 0);
    var bPb = (Number(b && b.pb) || 0);
    if (bPb !== aPb) return bPb - aPb;

    var sDiff = window.scorePartySearchMatch(b, cleanQuery, tokens) - window.scorePartySearchMatch(a, cleanQuery, tokens);
    if (sDiff !== 0) return sDiff;
    return String((a && (a.n || a.name)) || '').localeCompare(String((b && (b.n || b.name)) || ''));
};

window.getSupplierStockMap = function () {
    if (!window._mjData || window._mjData.empty) return {};
    if (window._mjStockMap && window._mjStockMapSrc === window._mjData) return window._mjStockMap;
    var map = {};
    var touch = function (nm) {
        var k = String(nm || '').trim().toUpperCase();
        if (!k) return null;
        if (!map[k]) map[k] = { mCount: 0, pmts: 0, ppcs: 0, jCount: 0, bp: 0, hasStock: false, stockScore: 0 };
        return map[k];
    };
    (window._mjData.m_pend || []).forEach(function (r) {
        var e = touch(r.mill);
        if (!e) return;
        e.mCount++;
        e.pmts += Number(r.pmts || 0);
        e.ppcs += Number(r.ppcs || 0);
        e.hasStock = true;
    });
    (window._mjData.j_pend || []).forEach(function (r) {
        var e = touch(r.party);
        if (!e) return;
        e.jCount++;
        e.bp += Number(r.bp || 0);
        e.hasStock = true;
    });
    (window._mjData.g_pur || []).forEach(function (r) {
        var e = touch(r.party);
        if (!e) return;
        e.gpCount = (e.gpCount || 0) + 1;
        e.hasStock = true;
    });
    (window._mjData.f_pur || []).forEach(function (r) {
        var e = touch(r.party);
        if (!e) return;
        e.fpCount = (e.fpCount || 0) + 1;
        e.hasStock = true;
    });
    Object.keys(map).forEach(function (k) {
        map[k].stockScore = map[k].mCount * 1000 + map[k].pmts + map[k].jCount * 1000 + map[k].bp + (map[k].gpCount || 0) * 500 + (map[k].fpCount || 0) * 500;
    });
    window._mjStockMap = map;
    window._mjStockMapSrc = window._mjData;
    return map;
};

window.compareSupplierSearchMatches = function (a, b, cleanQuery, tokens) {
    var map = window.getSupplierStockMap();
    var ak = String((a && (a.n || a.c || a)) || '').trim().toUpperCase();
    var bk = String((b && (b.n || b.c || b)) || '').trim().toUpperCase();
    var sa = (a && a._stockInfo) || map[ak] || { hasStock: false, stockScore: 0, mCount: 0, jCount: 0 };
    var sb = (b && b._stockInfo) || map[bk] || { hasStock: false, stockScore: 0, mCount: 0, jCount: 0 };
    if (Boolean(sa.hasStock) !== Boolean(sb.hasStock)) return sb.hasStock ? 1 : -1;
    if (sb.stockScore !== sa.stockScore) return sb.stockScore - sa.stockScore;
    if (typeof a === 'object' && typeof b === 'object' && cleanQuery) {
        var sDiff = window.scorePartySearchMatch(b, cleanQuery, tokens) - window.scorePartySearchMatch(a, cleanQuery, tokens);
        if (sDiff !== 0) return sDiff;
    }
    return ak.localeCompare(bk);
};

window.openSupplierFromDirectory = async function (nameSafe, grpSafe, isCallTriggered) {
    if (!window.hasCRMAccess || !window.hasCRMAccess()) return;
    var wsM = document.getElementById('customerWorkspaceModal');
    if (wsM && wsM.style.display === 'flex' && (window._wsActiveMode === 'erp' || window._wsActiveMode === 'crm')) {
        window._wsReturnMode = window._wsActiveMode;
    } else if (!wsM || wsM.style.display !== 'flex') {
        window._wsReturnMode = null;
    }
    if (typeof window.openCustomerWorkspaceModal === 'function') {
        window.openCustomerWorkspaceModal('reports', true);
    } else {
        var modal = document.getElementById('customerDetailReportsModal');
        if (modal) modal.style.display = 'flex';
    }
    if (typeof window.expandCustRepHeader === 'function') window.expandCustRepHeader();
    if (!window._mjData && typeof window.loadMillJobWorkData === 'function') {
        try { await window.loadMillJobWorkData(false); } catch (e) { }
    }
    window.selectCustRepQuickSupplier(nameSafe, grpSafe, isCallTriggered);
};

window.searchAndSelectParty = function (query) {
    if (!window.hasCRMAccess || !window.hasCRMAccess()) return;
    var resEl = document.getElementById('cdPartySearchResults');
    if (!resEl) return;
    var q = (query || '').trim().toLowerCase().replace(/\./g, '');
    if (q.length < 1) {
        resEl.innerHTML = '';
        resEl.style.display = 'none';
        return;
    }

    var list = window._compiledCustomersList || [];
    if (list.length === 0) {
        resEl.innerHTML = '<div style="padding:10px; font-size:12px; color:#64748b; text-align:center;"><i class="fas fa-spinner fa-spin"></i> Loading customer accounts...</div>';
        resEl.style.display = 'block';
        if (typeof window.loadAccountingDirectoryData === 'function') {
            window.loadAccountingDirectoryData(false).then(() => {
                window.searchAndSelectParty(query);
            });
        }
        return;
    }

    var tokens = q.split(/\s+/).filter(Boolean);

    // Contact-style multi-token search across Name OR Station OR Code (Excludes State)
    var scored = [];
    for (var i = 0; i < list.length; i++) {
        var c = list[i];
        var n = (c.n || '').toLowerCase().replace(/\./g, '');
        var ct = (c.ct || '').toLowerCase().replace(/\./g, '');
        var code = (c.c || '').toLowerCase().replace(/\./g, '');
        var ag = (c.ag || '').toLowerCase().replace(/\./g, '');
        var p = (c.p || '').toLowerCase();

        var allTokensMatch = true;
        for (var t = 0; t < tokens.length; t++) {
            var tok = tokens[t];
            if (!n.includes(tok) && !ct.includes(tok) && !code.includes(tok) && !ag.includes(tok) && !p.includes(tok)) {
                allTokensMatch = false;
                break;
            }
        }
        if (!allTokensMatch) continue;

        scored.push({ c: c, score: window.scorePartySearchMatch(c, q, tokens) });
    }

    scored.sort((a, b) => window.comparePartySearchMatches(a.c, b.c, q, tokens));
    var seenMatched = new Set();
    var matched = [];
    for (var i = 0; i < scored.length && matched.length < 30; i++) {
        var cObj = scored[i].c;
        var normK = (cObj.n || cObj.c || '').trim().toUpperCase();
        if (!seenMatched.has(normK)) {
            seenMatched.add(normK);
            matched.push(cObj);
        }
    }

    if (matched.length === 0) {
        if (!window.hasCRMAccess || !window.hasCRMAccess()) {
            resEl.innerHTML = '<div style="padding:12px; font-size:12px; color:#94a3b8; text-align:center;">No party matching "<b>' + esc(query) + '</b>"</div>';
            resEl.style.display = 'block';
            return;
        }
        if (!window._partySearchDebounce) window._partySearchDebounce = null;
        clearTimeout(window._partySearchDebounce);
        window._partySearchDebounce = setTimeout(async function () {
            try {
                var token = await getCachedAuthToken(true);
                var headers = token ? { 'Authorization': 'Bearer ' + token } : {};
                var uQ = (tokens[0] || q).toUpperCase();
                var runQueryBody = {
                    structuredQuery: {
                        from: [{ collectionId: "AccountingCustomers" }],
                        where: {
                            compositeFilter: {
                                op: "AND",
                                filters: [
                                    { fieldFilter: { field: { fieldPath: "nameUpper" }, op: "GREATER_THAN_OR_EQUAL", value: { stringValue: uQ } } },
                                    { fieldFilter: { field: { fieldPath: "nameUpper" }, op: "LESS_THAN_OR_EQUAL", value: { stringValue: uQ + "\uf8ff" } } }
                                ]
                            }
                        },
                        limit: 30
                    }
                };
                var cRes = await fetch("https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents:runQuery", {
                    method: 'POST',
                    headers: Object.assign({ 'Content-Type': 'application/json' }, headers),
                    body: JSON.stringify(runQueryBody)
                });
                if (cRes.ok) {
                    var cData = await cRes.json();
                    var newDocs = (cData || []).map(r => r.document ? window.parseFirestoreCustomerDoc(r.document) : null).filter(Boolean);
                    if (newDocs.length > 0) {
                        var existingCodes = new Set((window._compiledCustomersList || []).map(x => (x.n || x.c || '').trim().toUpperCase()));
                        newDocs.forEach(nd => {
                            var k = (nd.n || nd.c || '').trim().toUpperCase();
                            if (!existingCodes.has(k)) {
                                existingCodes.add(k);
                                window._compiledCustomersList.push(nd);
                            }
                        });
                        window.searchAndSelectParty(query);
                        return;
                    }
                }
            } catch (e) { }
            var curRes = document.getElementById('cdPartySearchResults');
            if (curRes) curRes.innerHTML = '<div style="padding:12px; font-size:12px; color:#94a3b8; text-align:center;">No party matching "<b>' + esc(query) + '</b>"</div>';
        }, 220);

        resEl.innerHTML = '<div style="padding:12px; font-size:12px; color:#64748b; text-align:center;"><i class="fas fa-spinner fa-spin"></i> Searching cloud accounts...</div>';
        resEl.style.display = 'block';
        return;
    }

    var html = matched.map(function (c) {
        var balText = '';
        if (typeof c.b === 'number' && c.b > 0) {
            balText = `₹${c.b.toLocaleString('en-IN')} ${c.d || 'Dr'}`;
        }
        var infoParts = [];
        var detectedSt = c.st || (typeof window.detectStateFromCustomer === 'function' ? window.detectStateFromCustomer(c) : '') || '';
        if (c.ct) infoParts.push('📍 ' + highlightContactMatch(c.ct, tokens));
        if (detectedSt) infoParts.push(highlightContactMatch(detectedSt, tokens));
        if (c.ag) infoParts.push('🤝 Ag: ' + highlightContactMatch(c.ag, tokens));
        if (c.tr) infoParts.push('🚚 ' + esc(c.tr));

        var safeCode = (c.c || '').replace(/'/g, "\\'");
        var nameHl = highlightContactMatch(c.n, tokens);

        return `<div onclick="window.pickPartyForOrder('${safeCode}')"
                     style="padding:9px 12px; border-bottom:1px solid #f1f5f9; cursor:pointer; display:flex; justify-content:space-between; align-items:center; transition:background 0.15s;"
                     onmouseover="this.style.background='#f8fafc'" onmouseout="this.style.background='#fff'">
            <div style="flex:1; min-width:0; padding-right:8px;">
                <div style="font-size:13px; font-weight:bold; color:#1e293b; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
                    ${nameHl}
                </div>
                <div style="font-size:11px; color:#64748b; margin-top:2px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
                    ${infoParts.join(' &bull; ') || 'No station info'}
                </div>
            </div>
            ${balText ? `<span style="font-size:11px; font-weight:bold; color:#be185d; white-space:nowrap; padding-left:6px;">${balText}</span>` : ''}
        </div>`;
    }).join('');

    resEl.innerHTML = html;
    resEl.style.display = 'block';
};

window.pickPartyForOrder = function (code) {
    var list = window._compiledCustomersList || [];
    var cust = null;
    for (var i = 0; i < list.length; i++) {
        if (list[i].c === code || list[i].n === code) {
            cust = list[i];
            break;
        }
    }
    if (!cust) return;

    var sInp = document.getElementById('cdPartySearch');
    if (sInp) sInp.value = cust.n;
    var resEl = document.getElementById('cdPartySearchResults');
    if (resEl) {
        resEl.innerHTML = '';
        resEl.style.display = 'none';
    }

    // Auto-detect transport from customer's latest Finish Sales bill if available
    var partyTransport = cust.tr || '';
    try {
        var rep = (window._accountingReportsCache && window._accountingReportsCache.reports) || {};
        var pRep = rep[cust.c] || rep[cust.n];
        if (pRep && pRep.finishSales && pRep.finishSales.length > 0) {
            partyTransport = pRep.finishSales[0][12] || partyTransport;
        }
    } catch (e) { }

    // Auto-detect state accurately from account or GST or station
    var partyState = cust.st || (typeof window.detectStateFromCustomer === 'function' ? window.detectStateFromCustomer(cust) : '') || '';

    // Auto-fill all inputs (fully editable by admin)
    var nEl = document.getElementById('cdName');
    if (nEl) nEl.value = cust.n || '';
    var fEl = document.getElementById('cdFirm');
    if (fEl) fEl.value = cust.c || cust.n || '';
    var stEl = document.getElementById('cdStation');
    if (stEl) stEl.value = cust.ct || '';
    var agEl = document.getElementById('cdAgent');
    if (agEl) agEl.value = cust.ag || '';
    var trEl = document.getElementById('cdTransport');
    if (trEl) trEl.value = partyTransport || localStorage.getItem('ds_preferred_transport') || '';
    var gstEl = document.getElementById('cdGst');
    if (gstEl) gstEl.value = cust.g || '';
    var pEl = document.getElementById('cdPhone');
    if (pEl) pEl.value = cust.p || '';
    var stateEl = document.getElementById('cdState');
    if (stateEl) stateEl.value = partyState;
    var addrEl = document.getElementById('cdAddress');
    if (addrEl) addrEl.value = cust.a || '';

    // Subtle highlight animation on inputs to confirm pre-fill
    var inputs = [nEl, fEl, stEl, agEl, trEl, gstEl, pEl, stateEl, addrEl];
    inputs.forEach(function (inp) {
        if (!inp) return;
        inp.style.transition = 'background 0.3s';
        var origBg = inp.style.background || '#fff';
        inp.style.background = '#dcfce7';
        setTimeout(function () {
            inp.style.background = origBg;
        }, 500);
    });

    window.selectPartyForOrder(cust);
};

// Close search dropdowns on click outside
document.addEventListener('click', function (e) {
    var sRes = document.getElementById('cdPartySearchResults');
    var sInp = document.getElementById('cdPartySearch');
    if (sRes && sRes.style.display !== 'none') {
        if (e.target !== sInp && !sRes.contains(e.target)) {
            sRes.style.display = 'none';
        }
    }
    [
        ['cdTransportResults', 'cdTransport'],
        ['cartTransportResults', 'orderTransportInput'],
        ['custRepQuickSearchResults', 'custRepQuickPartySearch']
    ].forEach(function (pair) {
        var drp = document.getElementById(pair[0]);
        var inp = document.getElementById(pair[1]);
        if (drp && drp.style.display !== 'none' && e.target !== inp && !drp.contains(e.target)) {
            drp.style.display = 'none';
        }
    });
});

window.selectPartyForOrder = function (cust) {
    if (!window.hasCRMAccess || !window.hasCRMAccess()) return;
    if (!cust) return;
    var partyTransport = cust.tr || '';
    try {
        var rep = (window._accountingReportsCache && window._accountingReportsCache.reports) || {};
        var pRep = rep[cust.c] || rep[cust.n];
        if (pRep && pRep.finishSales && pRep.finishSales.length > 0) {
            partyTransport = pRep.finishSales[0][12] || partyTransport;
        }
    } catch (e) { }

    var partyState = cust.st || (typeof window.detectStateFromCustomer === 'function' ? window.detectStateFromCustomer(cust) : '') || '';
    var details = {
        name: cust.n || cust.name || cust.c,
        firm: cust.c || cust.code || cust.n,
        phone: cust.p || (Array.isArray(cust.cleanPhones) && cust.cleanPhones[0]) || (Array.isArray(cust.phones) && cust.phones[0]) || '',
        station: cust.ct || cust.station || '',
        state: partyState,
        address: cust.a || '',
        agent: cust.ag || cust.agent || '',
        gst: cust.g || cust.gst || '',
        transport: partyTransport || localStorage.getItem('ds_preferred_transport') || '',
        onBehalf: true,
        role: cust.role || (cust.isAgent ? 'agent' : 'customer')
    };
    if (details.transport) localStorage.setItem('ds_preferred_transport', details.transport);

    // Auto-detect & apply customer's linked pricing tier ONLY for Super Admin
    if (window.isSuperAdmin) {
        var partyTier = cust.pricingTier || cust.tier;
        if (!partyTier) {
            var cleanCode = String(cust.c || cust.code || cust.n || '').trim().toUpperCase();
            var p10 = String(cust.p || (Array.isArray(cust.cleanPhones) && cust.cleanPhones[0]) || (Array.isArray(cust.phones) && cust.phones[0]) || '').replace(/\D/g, '').slice(-10);
            if (window.adminCustomerCache && window.adminCustomerCache[p10] && window.adminCustomerCache[p10].pricingTier) {
                partyTier = window.adminCustomerCache[p10].pricingTier;
            } else {
                try {
                    var pLinks = JSON.parse(localStorage.getItem('ds_party_links_backup') || '{}');
                    var link = pLinks[cleanCode] || (p10 ? pLinks[p10] : null);
                    if (link && link.pricingTier) partyTier = link.pricingTier;
                } catch (e) { }
            }
        }
        if (!partyTier) partyTier = 'b2b';
        details.pricingTier = partyTier;

        if (typeof window.setPricingTier === 'function') {
            window.setPricingTier(partyTier, true);
        }
    }

    var hasAdminPriv = Boolean(window.hasCRMAccess ? window.hasCRMAccess() : (window.isSuperAdmin || window.isAdminMode));
    if (hasAdminPriv) {
        var curProf = null;
        try { curProf = JSON.parse(localStorage.getItem("dsCustomerDetails") || "null"); } catch (e) { }
        if (curProf && !curProf.onBehalf) {
            localStorage.setItem("dsAdminOwnProfile", JSON.stringify(curProf));
        }
    }

    localStorage.setItem("dsCustomerDetails", JSON.stringify(details));
    localStorage.setItem("ds_active_on_behalf", JSON.stringify(details));
    window.activeOrderOnBehalf = details;

    // Sync to main page party inputs
    var sInp = document.getElementById('cdPartySearch');
    if (sInp) sInp.value = details.name;
    var nEl = document.getElementById('cdName');
    if (nEl) nEl.value = details.name;
    var fEl = document.getElementById('cdFirm');
    if (fEl) fEl.value = details.firm;
    var stEl = document.getElementById('cdStation');
    if (stEl) stEl.value = details.station;
    var agEl = document.getElementById('cdAgent');
    if (agEl) agEl.value = details.agent;
    var trEl = document.getElementById('cdTransport');
    if (trEl) trEl.value = details.transport;
    var gstEl = document.getElementById('cdGst');
    if (gstEl) gstEl.value = details.gst;
    var pEl = document.getElementById('cdPhone');
    if (pEl) pEl.value = details.phone;
    var stateEl = document.getElementById('cdState');
    if (stateEl) stateEl.value = details.state;
    var addrEl = document.getElementById('cdAddress');
    if (addrEl) addrEl.value = details.address;

    if (typeof window.updateOrderOnBehalfBanner === 'function') {
        window.updateOrderOnBehalfBanner();
    }

    var repRow = document.getElementById('cdSelectedPartyReportRow');
    var repLbl = document.getElementById('cdSelectedPartyReportLabel');
    var repBtn = document.getElementById('btnCdOpenPartyReport');
    if (repRow && repLbl && repBtn) {
        var p10 = String(details.phone || '').replace(/\D/g, '').slice(-10);
        var sisters = [];
        var list = window._compiledCustomersList || [];
        if (p10.length === 10) {
            var isDetailsAgent = window.isAgentAccount(details);
            sisters = list.filter(function (x) {
                if (isDetailsAgent !== window.isAgentAccount(x)) return false;
                var rawList = Array.isArray(x.cleanPhones) && x.cleanPhones.length ? x.cleanPhones : (Array.isArray(x.phones) && x.phones.length ? x.phones : (x.p || x.phone ? String(x.p || x.phone).split(/[,;/ ]+/) : []));
                return rawList.some(function (num) { return String(num || '').replace(/\D/g, '').slice(-10) === p10; });
            });
        }
        if (sisters.length > 1) {
            window._currentActivePartySisterAccounts = sisters;
            repLbl.innerHTML = `<i class="fas fa-layer-group"></i> ${escHtml(details.name || details.firm)} (${sisters.length} accounts merged)`;
            repBtn.innerHTML = `<i class="fas fa-chart-line"></i> Merged Report (${sisters.length})`;
            repRow.style.display = 'flex';
        } else {
            window._currentActivePartySisterAccounts = null;
            repLbl.innerHTML = `<i class="fas fa-file-invoice"></i> Reports for ${escHtml(details.name || details.firm)}`;
            repBtn.innerHTML = `<i class="fas fa-chart-line"></i> View Report`;
            repRow.style.display = 'flex';
        }
    }
};

window.startOrderOnBehalf = function (targetCust) {
    if (typeof window.hasCRMAccess === 'function' && !window.hasCRMAccess()) return;
    var cust = targetCust || window._currentReportingCustomer;
    if (!cust) return;

    var partyCodeVal = cust.c || cust.n;
    window._returnToReportPartyCode = partyCodeVal;
    try { localStorage.setItem('ds_return_to_report_party', partyCodeVal); } catch (e) { }

    window.selectPartyForOrder(cust);
    var details = window.activeOrderOnBehalf;

    window.closeCustomerReportsModal(true);
    var wsM = document.getElementById('customerWorkspaceModal');
    if (wsM) wsM.style.display = 'none';
    var hubM = document.getElementById('customerHubModal');
    if (hubM) hubM.style.display = 'none';
    var dirM = document.getElementById('customerDirectoryModal');
    if (dirM) dirM.style.display = 'none';
    if (typeof closeModals === 'function') closeModals(true);

    // Non-blocking toast notification to guide user
    var toastId = 'takeOrderToast_' + Date.now();
    var locAlert = [details.station, details.state].filter(Boolean).join(', ');
    var toastHtml = `<div id="${toastId}" style="position:fixed; bottom:70px; left:50%; transform:translateX(-50%); background:#059669; color:#fff; padding:10px 18px; border-radius:30px; font-size:12px; font-weight:bold; box-shadow:0 4px 15px rgba(0,0,0,0.3); z-index:999999; text-align:center; display:flex; align-items:center; gap:8px; pointer-events:none; transition:opacity 0.4s;">
      <i class="fas fa-check-circle" style="font-size:14px;"></i>
      <span>Order for: ${escHtml(cust.n)}${locAlert ? ' (' + escHtml(locAlert) + ')' : ''} (Press Back to return to report)</span>
    </div>`;
    document.body.insertAdjacentHTML('beforeend', toastHtml);
    setTimeout(() => {
        var t = document.getElementById(toastId);
        if (t) {
            t.style.opacity = '0';
            setTimeout(() => t.remove(), 400);
        }
    }, 3500);
};

window.openCurrentPartyDetailsReport = function () {
    var stored = null;
    try { stored = JSON.parse(localStorage.getItem('ds_active_on_behalf') || 'null'); } catch (e) { }
    if (!stored) {
        try { stored = JSON.parse(localStorage.getItem('dsCustomerDetails') || 'null'); } catch (e) { }
    }
    var codeOrName = stored ? (stored.firm || stored.code || stored.name) : null;
    var m = document.getElementById('customerDetailsModal');
    if (m) m.style.display = 'none';
    if (codeOrName && typeof window.openCustomerReportsModal === 'function') {
        window.openCustomerReportsModal(codeOrName, false, window._currentActivePartySisterAccounts);
    }
};

window.returnToCustomerReport = function () {
    var retParty = window._returnToReportPartyCode || localStorage.getItem('ds_return_to_report_party');
    if (!retParty) {
        var stored = null;
        try { stored = JSON.parse(localStorage.getItem('ds_active_on_behalf') || 'null'); } catch (e) { }
        if (stored && (stored.firm || stored.name)) retParty = stored.firm || stored.name;
    }
    if (retParty && typeof window.openCustomerReportsModal === 'function') {
        window.openCustomerReportsModal(retParty, false, window._currentActivePartySisterAccounts);
    }
};

window.exitOrderOnBehalf = function () {
    var stored = null;
    try { stored = JSON.parse(localStorage.getItem('ds_active_on_behalf') || 'null'); } catch (e) { }
    var pName = stored ? (stored.name || "party") : "party";
    if (confirm(`Clear selected party (${pName})?`)) {
        window._returnToReportPartyCode = null;
        try { localStorage.removeItem('ds_return_to_report_party'); } catch (e) { }
        localStorage.removeItem("ds_active_on_behalf");
        localStorage.removeItem("dsCustomerDetails");
        var adminOwn = localStorage.getItem("dsAdminOwnProfile");
        if (adminOwn) {
            localStorage.setItem("dsCustomerDetails", adminOwn);
        }
        window.activeOrderOnBehalf = null;
        if (window.isSuperAdmin) {
            window._manualAdminTierOverride = false;
            if (typeof window.setPricingTier === 'function') window.setPricingTier('retail');
        }
        window.updateOrderOnBehalfBanner();
        loadCartCustomerDetails();
    }
};

window.getSelfServiceSelectableParties = function () {
    var cd = {};
    try { cd = JSON.parse(localStorage.getItem('dsCustomerDetails') || '{}'); } catch (e) { }
    var p10 = String(cd.phone || (typeof activeUser !== 'undefined' ? activeUser : '') || '').replace(/\D/g, '').slice(-10);
    var isAgentUser = Boolean(cd && (cd.role === 'agent' || cd.isAgent || (cd.linkedAccount && String(cd.linkedAccount).startsWith('AG'))));
    var isApproved = Boolean(cd && (cd.isApproved === true || cd.approvalStatus === 'approved'));

    var parties = [];
    var seen = new Set();
    function addParty(obj) {
        if (!obj) return;
        var code = String(obj.code || obj.c || '').trim();
        var name = String(obj.name || obj.n || obj.firm || code).trim();
        if (!code && !name) return;
        var key = (code || name).toUpperCase();
        if (seen.has(key)) return;
        seen.add(key);
        parties.push({
            code: code || name,
            name: name || code,
            firm: String(obj.firm || code || name).trim(),
            station: String(obj.station || obj.ct || '').trim(),
            state: String(obj.state || obj.st || '').trim(),
            agent: String(obj.agent || obj.ag || '').trim(),
            gst: String(obj.gst || obj.g || '').trim(),
            transport: String(obj.transport || obj.tr || '').trim(),
            phone: String(obj.phone || obj.p || cd.phone || '').trim()
        });
    }

    if (isAgentUser) {
        var cachedAg = Array.isArray(window._agentCustomersList) ? window._agentCustomersList : [];
        if (cachedAg.length === 0 && p10.length === 10) {
            try {
                var rawAg = localStorage.getItem('dsAgentCustomers_' + p10) || '';
                if (rawAg) {
                    cachedAg = JSON.parse(rawAg);
                    if (Array.isArray(cachedAg)) window._agentCustomersList = cachedAg;
                }
            } catch (e) { }
        }
        (Array.isArray(cachedAg) ? cachedAg : []).forEach(addParty);
        var list = window._compiledCustomersList || [];
        if (list.length > 0 && typeof window.getAgentKeywords === 'function' && typeof window.customerMatchesAgent === 'function') {
            var kws = window.getAgentKeywords(cd);
            list.forEach(function (c) {
                if (window.customerMatchesAgent(c, kws)) addParty(c);
            });
        }
    } else {
        if (Array.isArray(cd.matchedAccounts)) {
            cd.matchedAccounts.forEach(function (m) {
                if (!window.isAgentAccount || !window.isAgentAccount(m)) addParty(m);
            });
        }
        var cList = window._compiledCustomersList || [];
        if (p10.length === 10 && cList.length > 0) {
            cList.forEach(function (x) {
                if (window.isAgentAccount && window.isAgentAccount(x)) return;
                var rawList = Array.isArray(x.cleanPhones) && x.cleanPhones.length ? x.cleanPhones : (Array.isArray(x.phones) && x.phones.length ? x.phones : (x.p || x.phone ? String(x.p || x.phone).split(/[,;/ ]+/) : []));
                if (rawList.some(function (num) { return String(num || '').replace(/\D/g, '').slice(-10) === p10; })) {
                    addParty(x);
                }
            });
        }
        if (parties.length === 0 && cd.linkedAccount) {
            addParty({ code: cd.linkedAccount, name: cd.linkedAccountName || cd.name || cd.linkedAccount, station: cd.station, state: cd.state, gst: cd.gst, agent: cd.agent, transport: cd.transport });
        }
    }

    parties.sort(function (a, b) { return (a.name || '').localeCompare(b.name || ''); });

    var selectedParty = null;
    if (p10.length === 10) {
        try {
            var savedSel = JSON.parse(localStorage.getItem('ds_self_selected_party_' + p10) || 'null');
            if (savedSel && savedSel.code) {
                var match = parties.find(p => String(p.code).toUpperCase() === String(savedSel.code).toUpperCase());
                selectedParty = match || savedSel;
            }
        } catch (e) { }
    }
    if (!selectedParty && !isAgentUser && parties.length > 0) {
        var linkedUpper = String(cd.linkedAccount || '').trim().toUpperCase();
        selectedParty = parties.find(p => String(p.code).toUpperCase() === linkedUpper) || parties[0];
    }

    return { cd: cd, p10: p10, isAgentUser: isAgentUser, isApproved: isApproved, parties: parties, selectedParty: selectedParty };
};

window.ensureSelfServiceAgentParties = async function () {
    if (window._selfAgentDirPromise) return window._selfAgentDirPromise;
    var preInfo = window.getSelfServiceSelectableParties();
    if (!preInfo.isAgentUser || preInfo.p10.length !== 10 || window._selfAgentDirLoadedPhone === preInfo.p10) {
        return preInfo;
    }
    window._selfAgentDirPromise = (async function () {
        try {
            var info = window.getSelfServiceSelectableParties();
            if (!info.isAgentUser || info.p10.length !== 10 || window._selfAgentDirLoadedPhone === info.p10) return info;
            var tok = (typeof getCachedAuthToken === 'function') ? await getCachedAuthToken(false) : '';
            var hdrs = tok ? { 'Authorization': 'Bearer ' + tok } : {};
            var agUrl = "https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/AgentDirectories/" + info.p10;
            var res = await (window.fetchWithRetry ? window.fetchWithRetry(agUrl, { headers: hdrs }, 1) : fetch(agUrl, { headers: hdrs }));
            if (res && res.ok) {
                window._selfAgentDirLoadedPhone = info.p10;
                var doc = await res.json();
                if (doc && doc.fields && doc.fields.agentCustomersJson && doc.fields.agentCustomersJson.stringValue) {
                    window._agentCustomersList = JSON.parse(doc.fields.agentCustomersJson.stringValue);
                    try { localStorage.setItem('dsAgentCustomers_' + info.p10, doc.fields.agentCustomersJson.stringValue); } catch (e) { }
                    if (typeof window.updateOrderOnBehalfBanner === 'function') window.updateOrderOnBehalfBanner();
                }
            } else if (res && (res.status === 404 || res.status === 403)) {
                window._selfAgentDirLoadedPhone = info.p10;
                if (res.status === 403 && typeof window.logAppError === 'function') {
                    window.logAppError('AgentDirectory Fetch Error', 'Banner HTTP 403 for ' + info.p10);
                }
            }
        } catch (e) {
            if (typeof window.logAppError === 'function') window.logAppError('AgentDirectory Fetch Error', 'Banner net error: ' + (e && e.message ? e.message : String(e)));
        }
        return window.getSelfServiceSelectableParties();
    })().finally(function () {
        window._selfAgentDirPromise = null;
    });
    return window._selfAgentDirPromise;
};

window.getEffectiveOrderCustomerDetails = function () {
    var cd = {};
    try { cd = JSON.parse(localStorage.getItem('dsCustomerDetails') || '{}') || {}; } catch (e) { cd = {}; }
    if (window.hasCRMAccess && window.hasCRMAccess()) {
        try {
            var onBehalf = JSON.parse(localStorage.getItem('ds_active_on_behalf') || 'null');
            if (onBehalf && onBehalf.name) {
                return Object.assign({}, cd, {
                    name: onBehalf.name || '',
                    firm: onBehalf.firm || onBehalf.name || '',
                    station: onBehalf.station || '',
                    state: onBehalf.state || '',
                    agent: onBehalf.agent || '',
                    gst: onBehalf.gst || '',
                    transport: onBehalf.transport || '',
                    phone: onBehalf.phone || cd.phone || ''
                });
            }
        } catch (e) { }
        return cd;
    }
    var p10 = String(cd.phone || (typeof activeUser !== 'undefined' ? activeUser : '') || '').replace(/\D/g, '').slice(-10);
    if (p10.length === 10) {
        try {
            var sp = JSON.parse(localStorage.getItem('ds_self_selected_party_' + p10) || 'null');
            if (sp && (sp.code || sp.name)) {
                return Object.assign({}, cd, {
                    name: sp.name || sp.code || '',
                    firm: sp.firm || sp.code || '',
                    station: sp.station || '',
                    state: sp.state || '',
                    agent: sp.agent || '',
                    gst: sp.gst || '',
                    transport: sp.transport || ''
                });
            }
        } catch (e) { }
    }
    return cd;
};

window.selectSelfServiceParty = function (partyCode, skipClose) {
    var info = window.getSelfServiceSelectableParties();
    var rawCode = String(partyCode || '').trim();
    var targetUpper = rawCode.toUpperCase();
    if (!targetUpper || targetUpper === '__ALL__') {
        if (info.p10 && info.p10.length === 10) {
            try { localStorage.removeItem('ds_self_selected_party_' + info.p10); } catch (e) { }
        }
        if (typeof window.updateOrderOnBehalfBanner === 'function') window.updateOrderOnBehalfBanner();
        if (typeof loadCartCustomerDetails === 'function') loadCartCustomerDetails();
        if (skipClose) {
            var cmAll = document.getElementById('customerDetailsModal');
            if (cmAll) cmAll.style.display = 'none';
        } else if (typeof closeModals === 'function') {
            closeModals();
        }
        return;
    }
    var sp = info.parties.find(p => String(p.code || '').trim().toUpperCase() === targetUpper || String(p.name || '').trim().toUpperCase() === targetUpper);
    if (!sp) return;
    if (info.p10 && info.p10.length === 10) {
        try { localStorage.setItem('ds_self_selected_party_' + info.p10, JSON.stringify(sp)); } catch (e) { }
    }
    if (typeof window.updateOrderOnBehalfBanner === 'function') window.updateOrderOnBehalfBanner();
    if (typeof loadCartCustomerDetails === 'function') loadCartCustomerDetails();
    if (skipClose) {
        var cm = document.getElementById('customerDetailsModal');
        if (cm) cm.style.display = 'none';
    } else if (typeof closeModals === 'function') {
        closeModals();
    }
};

window.openSelfPartyReportTab = async function (tabName) {
    if (window.hasCRMAccess && window.hasCRMAccess()) return;
    var info = window.getSelfServiceSelectableParties();
    if (!info.isApproved) {
        if (typeof window.syncMyLivePricingTier === 'function') {
            await window.syncMyLivePricingTier();
            info = window.getSelfServiceSelectableParties();
        }
        if (!info.isApproved) {
            alert("Your account is pending admin approval.");
            return;
        }
    }
    if (info.isAgentUser && info.parties.length === 0) {
        info = await window.ensureSelfServiceAgentParties();
    } else if (!info.isAgentUser && info.p10) {
        await window.hydrateSelfServiceMatchedAccounts(info.cd, info.p10);
        info = window.getSelfServiceSelectableParties();
    }
    var targetCode = (info.selectedParty && info.selectedParty.code)
        || (info.cd && info.cd.linkedAccount)
        || (info.parties[0] && info.parties[0].code);
    if (!targetCode) {
        alert("Your account is pending admin linking. Please contact Durga Sarees support or wait for approval.");
        return;
    }
    var sistersToPass = (!info.isAgentUser && info.p10) ? window.buildSelfServiceCustomerSisters(info.cd, info.p10) : null;
    window.openCustomerReportsModal(targetCode, false, (sistersToPass && sistersToPass.length > 1) ? sistersToPass : null, tabName || 'sales');
};

window.updateOrderOnBehalfBanner = function () {
    try {
        var banner = document.getElementById('orderOnBehalfBanner');
        if (!banner) return;

        var stored = null;
        try { stored = JSON.parse(localStorage.getItem('ds_active_on_behalf') || 'null'); } catch (e) { }

        var isAllowed = Boolean(window.hasCRMAccess && window.hasCRMAccess());

        if (isAllowed) {
            var tier = window.activePricingTier || 'retail';
            var tierLbl = tier === 'super_b2b' ? 'Super B2B (Col AC)' : (tier === 'b2b' ? 'B2B (Col AB)' : 'Retail (Col J)');
            var tierBg = tier === 'super_b2b' ? '#fef3c7' : (tier === 'b2b' ? '#dbeafe' : '#fff');
            var tierColor = tier === 'super_b2b' ? '#92400e' : (tier === 'b2b' ? '#1e40af' : '#be185d');

            if (stored && stored.name) {
                var locParts = [];
                if (stored.station) locParts.push(stored.station);
                if (stored.state && stored.state !== stored.station) locParts.push(stored.state);
                var locStr = locParts.length ? ' (' + locParts.join(', ') + ')' : '';

                // Detect merged sister accounts
                var list = window._compiledCustomersList || [];
                var p10 = String(stored.phone || '').replace(/\D/g, '').slice(-10);
                var sisterAccounts = [];
                var isDetailsAgent = window.isAgentAccount(stored);
                if (p10.length === 10) {
                    sisterAccounts = list.filter(function (x) {
                        if (isDetailsAgent !== window.isAgentAccount(x)) return false;
                        var rawList = Array.isArray(x.cleanPhones) && x.cleanPhones.length ? x.cleanPhones : (Array.isArray(x.phones) && x.phones.length ? x.phones : (x.p || x.phone ? String(x.p || x.phone).split(/[,;/ ]+/) : []));
                        return rawList.some(function (num) { return String(num || '').replace(/\D/g, '').slice(-10) === p10; });
                    });
                }
                var hasSisters = sisterAccounts.length > 1;
                window._currentActivePartySisterAccounts = hasSisters ? sisterAccounts : null;
                var safeTargetCode = encodeURIComponent(stored.firm || stored.name || '').replace(/'/g, "%27");

                var partyDisplayName = String(stored.name || stored.firm || '').trim();
                var mergedBracket = hasSisters ? ` (${sisterAccounts.length} accounts merged)` : '';

                var isLiveCallActive = false;
                try {
                    var rawTrk = localStorage.getItem('ds_active_tracked_call');
                    if (rawTrk) {
                        var trk = JSON.parse(rawTrk);
                        if (trk && (trk.code === stored.firm || (p10 && trk.phone === p10))) isLiveCallActive = true;
                    }
                } catch (e) { }
                if (!isLiveCallActive && window._lastActiveCallPhone && p10 && p10 === window._lastActiveCallPhone) {
                    isLiveCallActive = true;
                }
                var phoneBadgeHtml = p10 && p10.length === 10 ? `
                  <span style="display:inline-flex; align-items:center; gap:3px; font-size:10px; font-weight:bold; background:${isLiveCallActive ? '#22c55e' : 'rgba(34,197,94,0.18)'}; color:${isLiveCallActive ? '#fff' : '#86efac'}; border:1px solid ${isLiveCallActive ? '#16a34a' : 'rgba(134,239,172,0.4)'}; padding:1px 5px; border-radius:10px; margin-left:4px; flex-shrink:0;">
                    <i class="fas ${isLiveCallActive ? 'fa-phone-volume fa-shake' : 'fa-phone-alt'}" style="font-size:8.5px;"></i> ${p10}
                  </span>` : '';

                banner.style.background = '#be185d';
                banner.style.color = '#fff';
                banner.onclick = openCustomerDetailsModal;
                banner.innerHTML = `
                    <div style="display:flex; align-items:center; gap:6px; overflow:hidden; flex:1; min-width:0;">
                      <i class="fas fa-store" style="font-size:12px; color:#fbcfe8; flex-shrink:0;"></i>
                      <span id="orderOnBehalfText" style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis; font-weight:bold; font-size:12px;">${escHtml(partyDisplayName)}${hasSisters ? `<span style="font-weight:normal; opacity:0.9;">${escHtml(mergedBracket)}</span>` : ''}${phoneBadgeHtml}${locStr ? ` • ${escHtml(locStr.replace(/^[ ()•]+|[ ()•]+$/g, ''))}` : ''}</span>
                    </div>
                    <div style="display:flex; align-items:center; gap:5px; flex-shrink:0;">
                      ${window.isSuperAdmin ? `<span id="orderOnBehalfPricingBadge" onclick="event.stopPropagation(); window.cycleAdminPricingTier()" style="font-size:9.5px; background:${tierBg}; color:${tierColor}; border:1px solid rgba(255,255,255,0.5); padding:2px 6px; border-radius:4px; font-weight:800; white-space:nowrap; cursor:pointer;" title="Temp rate view (party won't see)">${tierLbl}</span>` : ''}
                      <button type="button" onclick="event.stopPropagation(); window.openCustomerReportsModal(decodeURIComponent('${safeTargetCode}'), false, window._currentActivePartySisterAccounts)"
                              style="background:#fff; color:#be185d; border:none; padding:3px 7px; border-radius:4px; font-size:10.5px; font-weight:bold; cursor:pointer; display:inline-flex; align-items:center; gap:3px;" title="${hasSisters ? 'View Merged Reports' : 'View Report'}">
                        <i class="fas fa-chart-line"></i> ${hasSisters ? 'Merged Report' : 'Report'}
                      </button>
                      <button type="button" onclick="event.stopPropagation(); window.exitOrderOnBehalf()" style="background:#fff; color:#be185d; border:none; padding:3px 6px; border-radius:4px; font-size:10px; font-weight:bold; cursor:pointer;" title="Clear Party">
                        <i class="fas fa-times"></i>
                      </button>
                    </div>
                `;
                banner.style.display = 'flex';
            } else {
                var own = null;
                try { own = JSON.parse(localStorage.getItem('dsAdminOwnProfile') || '{}'); } catch (e) { }
                if (!own || (!own.name && !own.firm)) {
                    try { own = JSON.parse(localStorage.getItem('dsCustomerDetails') || '{}'); } catch (e) { }
                }
                var adminName = (own && (own.name || own.firm)) || 'Durga Sarees Admin';
                var adminStation = (own && own.station) || '';
                var adminLoc = adminStation ? ` (${adminStation})` : '';
                banner.style.background = '#334155';
                banner.style.color = '#fff';
                banner.onclick = openCustomerDetailsModal;
                banner.innerHTML = `
                    <div style="display:flex; align-items:center; gap:8px; overflow:hidden;">
                      <i class="fas fa-user-shield" style="font-size:13px; color:#93c5fd;"></i>
                      <span id="orderOnBehalfText" style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escHtml(adminName)}${escHtml(adminLoc)}</span>
                      ${window.isSuperAdmin ? `<span id="orderOnBehalfPricingBadge" onclick="event.stopPropagation(); window.cycleAdminPricingTier()" style="font-size:9.5px; background:${tierBg}; color:${tierColor}; border:1px solid rgba(56,189,248,0.6); padding:1px 6px; border-radius:3px; font-weight:800; white-space:nowrap; cursor:pointer;" title="Temp rate view (party won't see)">${tierLbl}</span>` : ''}
                    </div>
                    <div style="display:flex; align-items:center; gap:6px; flex-shrink:0;">
                      <span style="font-size:10px; background:rgba(255,255,255,0.2); padding:2px 8px; border-radius:4px; font-weight:600;"><i class="fas fa-user-plus" style="font-size:9px; margin-right:3px;"></i> Select Party</span>
                    </div>
                `;
                banner.style.display = 'flex';
            }
        } else {
            var selfInfo = window.getSelfServiceSelectableParties();
            var cd = selfInfo.cd || {};
            if (!cd || (!cd.name && !cd.firm)) {
                try { cd = JSON.parse(localStorage.getItem('dsAdminOwnProfile') || '{}'); } catch (e) { }
            }
            if (selfInfo.isAgentUser && selfInfo.parties.length === 0 && selfInfo.p10.length === 10 && window._selfAgentDirLoadedPhone !== selfInfo.p10) {
                window.ensureSelfServiceAgentParties();
            }
            var isMultiOrAgent = Boolean(selfInfo.isAgentUser || selfInfo.parties.length > 1);
            var activeSel = selfInfo.selectedParty;
            var custName = (activeSel && (activeSel.name || activeSel.firm))
                || (cd && (cd.name || cd.firm))
                || (isMultiOrAgent ? 'Select Party' : 'Durga Sarees Customer');
            var custStation = (activeSel && activeSel.station)
                || (cd && cd.station)
                || localStorage.getItem('ds_guest_location') || '';
            var custLoc = custStation ? ` • ${custStation}` : '';
            var canShowSelfReports = Boolean(selfInfo.isApproved && ((cd && cd.linkedAccount) || selfInfo.parties.length > 0));

            banner.style.background = '#be185d';
            banner.style.color = '#fff';
            banner.onclick = openCustomerDetailsModal;
            banner.innerHTML = `
                <div style="display:flex; align-items:center; gap:6px; overflow:hidden; flex:1; min-width:0;">
                  <i class="fas ${isMultiOrAgent ? 'fa-store' : 'fa-user-circle'}" style="font-size:13px; color:#fbcfe8; flex-shrink:0;"></i>
                  <span id="orderOnBehalfText" style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escHtml(custName)}${escHtml(custLoc)}</span>
                </div>
                <div style="display:flex; align-items:center; gap:4px; flex-shrink:0;">
                  ${canShowSelfReports ? `
                  <button type="button" onclick="event.stopPropagation(); window.openSelfPartyReportTab('sales')"
                          style="background:#fff; color:#be185d; border:none; padding:3px 6px; border-radius:4px; font-size:10px; font-weight:bold; cursor:pointer; display:inline-flex; align-items:center; gap:3px; white-space:nowrap;" title="Sales Report">
                    <i class="fas fa-file-invoice"></i> Sales
                  </button>
                  <button type="button" onclick="event.stopPropagation(); window.openSelfPartyReportTab('outstanding')"
                          style="background:#fff1f2; color:#9f1239; border:none; padding:3px 6px; border-radius:4px; font-size:10px; font-weight:bold; cursor:pointer; white-space:nowrap;" title="Outstanding">
                    OS
                  </button>` : ''}
                  <span style="font-size:10px; background:rgba(255,255,255,0.22); padding:3px 6px; border-radius:4px; font-weight:600; white-space:nowrap;">${isMultiOrAgent ? 'Party ▾' : 'Edit'}</span>
                </div>
            `;
            banner.style.display = 'flex';
        }
    } catch (e) {
        console.warn("updateOrderOnBehalfBanner error:", e);
    }
};

// Auto-initialize Order on Behalf banner
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', window.updateOrderOnBehalfBanner);
} else {
    setTimeout(window.updateOrderOnBehalfBanner, 100);
}

// Helper for Customer Report rows -> Single & Multi-Select Work Assignment Modal
window._repMultiWorkItems = window._repMultiWorkItems || [];
window._repMultiWorkSelected = window._repMultiWorkSelected || new Set();

window._syncReportMultiWorkBar = function () {
    var cnt = 0;
    document.querySelectorAll('.rep-work-chk:checked').forEach(function () { cnt++; });
    var bar = document.getElementById('repMultiWorkActionBar');
    if (cnt <= 0) {
        if (bar) bar.style.display = 'none';
        return;
    }
    if (!bar) {
        bar = document.createElement('div');
        bar.id = 'repMultiWorkActionBar';
        bar.style.cssText = 'position:fixed; bottom:calc(16px + env(safe-area-inset-bottom)); left:50%; transform:translateX(-50%); background:#0f172a; color:#fff; padding:8px 14px; border-radius:30px; display:flex; align-items:center; gap:10px; box-shadow:0 8px 24px rgba(15,23,42,0.38); z-index:10045; font-size:12px; white-space:nowrap;';
        document.body.appendChild(bar);
    }
    bar.innerHTML = '<span style="font-weight:700;">☑ <span id="repMultiWorkSelCount">' + cnt + '</span> selected</span>'
        + '<button type="button" onclick="window._openSelectedReportsWork()" style="background:var(--myntra-pink); color:#fff; border:none; padding:5px 12px; border-radius:20px; font-size:11.5px; font-weight:bold; cursor:pointer;">Assign Work</button>'
        + '<button type="button" onclick="window._toggleAllReportWorkRows(false)" style="background:rgba(255,255,255,0.16); color:#fff; border:none; padding:4px 9px; border-radius:14px; font-size:11px; cursor:pointer;">Clear</button>';
    bar.style.display = 'flex';
};

window._onReportWorkCheckChange = function () {
    window._syncReportMultiWorkBar();
};

window._toggleAllReportWorkRows = function (checked) {
    document.querySelectorAll('.rep-work-chk').forEach(function (chk) { chk.checked = Boolean(checked); });
    var thChks = document.querySelectorAll('#erpReportPrintWrapper thead input[type="checkbox"]');
    thChks.forEach(function (tc) { tc.checked = Boolean(checked); });
    window._syncReportMultiWorkBar();
};

window._openReportWorkAt = function (idx) {
    var it = (window._repMultiWorkItems || [])[idx];
    if (!it) return;
    if (it.partyGroup === 'MILL' || it.partyGroup === 'JOBWORK' || it.partyGroup === 'QUALITY' || it.partyGroup === 'SUPPLIER') {
        if (typeof window.openAssignWorkModal === 'function') window.openAssignWorkModal(it);
        return;
    }
    window._assignWorkFromReport(it.refType, it.refId, it.partyName, it.summary);
};

window._openSelectedReportsWork = function () {
    if (typeof window.openAssignWorkModal !== 'function') {
        alert('Work assignment module is still loading. Please reopen Customer Hub.');
        return;
    }
    var picked = [];
    document.querySelectorAll('.rep-work-chk:checked').forEach(function (chk) {
        var idx = parseInt(chk.getAttribute('data-widx'), 10);
        var it = (!isNaN(idx) && window._repMultiWorkItems) ? window._repMultiWorkItems[idx] : null;
        if (it) picked.push(it);
    });
    if (!picked.length) return;
    if (picked.length === 1) {
        window._openReportWorkAt(parseInt(document.querySelector('.rep-work-chk:checked').getAttribute('data-widx'), 10));
        return;
    }
    var first = picked[0];
    var cust = window._currentReportingCustomer || {};
    var uniqueParties = Array.from(new Set(picked.map(function (x) { return String(x.partyName || '').trim(); }).filter(Boolean)));
    var combinedIds = picked.map(function (x) { return x.refId; }).filter(Boolean).slice(0, 6).join(', ') + (picked.length > 6 ? (' +' + (picked.length - 6)) : '');
    var combinedSummary = picked.map(function (x, i) {
        return (i + 1) + ') ' + (uniqueParties.length > 1 && x.partyName ? (x.partyName + ' • ') : '') + (x.refId ? ('#' + x.refId + ' ') : '') + (x.summary || '');
    }).join(' | ');
    var pName = uniqueParties.length === 1 ? uniqueParties[0] : (cust.n || uniqueParties[0] || '');
    var pCode = first.partyCode || (uniqueParties.length === 1 ? (cust.c || cust.code || pName) : pName);
    var pPh = first.partyPhone || cust.p || (Array.isArray(cust.cleanPhones) && cust.cleanPhones[0]) || '';
    var pGrp = first.partyGroup || (cust.role === 'agent' ? 'AGENT' : 'CUSTOMER');
    window._toggleAllReportWorkRows(false);
    window.openAssignWorkModal({
        refType: first.refType || 'report',
        refId: combinedIds || (picked.length + ' items'),
        partyCode: pCode,
        partyName: pName,
        partyPhone: pPh,
        partyGroup: pGrp,
        refSummary: picked.length + ' selected: ' + combinedSummary
    });
};

window._assignWorkFromReport = function (refType, refId, partyName, summary) {
    if (typeof window.openAssignWorkModal !== 'function') {
        alert('Work assignment module is still loading. Please reopen Customer Hub.');
        return;
    }
    var cust = window._currentReportingCustomer || {};
    var ph = cust.p || (Array.isArray(cust.cleanPhones) && cust.cleanPhones[0]) || '';
    window.openAssignWorkModal({
        refType: refType,
        refId: refId || '',
        partyCode: cust.c || cust.code || partyName || '',
        partyName: partyName || cust.n || '',
        partyPhone: ph,
        partyGroup: cust.role === 'agent' ? 'AGENT' : 'CUSTOMER',
        refSummary: summary || ''
    });
};

// =====================================================================
// PHASE 1: MILL PENDING, MILL RECEIPT, JOB WORK FULL & PENDING MODULE
// =====================================================================
window._mjActiveTab = window._mjActiveTab || 'm_pend';
window._mjSelectedParty = '';
window._mjPartySearchText = '';
window._mjSearchQuery = '';
window._mjQualityWise = false;
window._mjQualitySummaryOnly = false;
window._mjCollapsedQuals = {};
window._mjJwPendMode = 'all'; // 'all' | 'fy26' | 'gt1'
window._mjColMenuOpen = false;
window._mjLastFiltered = [];

window.getPartyLastUsedPhones = function (partyKey) {
    var k = String(partyKey || '').trim().toUpperCase();
    if (!k) return [];
    try {
        var map = JSON.parse(localStorage.getItem('ds_last_used_phones_v1') || '{}');
        return Array.isArray(map[k]) ? map[k] : [];
    } catch (e) { return []; }
};

window.recordPartyLastUsedPhones = function (partyKey, phonesArr) {
    var k = String(partyKey || '').trim().toUpperCase();
    if (!k || !Array.isArray(phonesArr) || !phonesArr.length) return;
    try {
        var map = JSON.parse(localStorage.getItem('ds_last_used_phones_v1') || '{}');
        var cur = Array.isArray(map[k]) ? map[k] : [];
        var added = phonesArr.map(function (p) { return String(p || '').replace(/\D/g, '').slice(-10); }).filter(function (p) { return p.length === 10; });
        var next = [];
        added.forEach(function (p) { if (next.indexOf(p) === -1) next.push(p); });
        cur.forEach(function (p) { if (next.indexOf(p) === -1) next.push(p); });
        map[k] = next.slice(0, 12);
        localStorage.setItem('ds_last_used_phones_v1', JSON.stringify(map));
    } catch (e) { }
};

window.getPartyAllMasterPhones = function (partyNameOrCode) {
    var key = String(partyNameOrCode || '').trim().toUpperCase();
    var set = new Set();
    var sup = (window._mjData && window._mjData.supMap && window._mjData.supMap[key]) || null;
    if (sup) {
        if (Array.isArray(sup.ps)) sup.ps.forEach(function (p) { var x = String(p || '').replace(/\D/g, '').slice(-10); if (x.length === 10) set.add(x); });
        if (sup.p) { var xp = String(sup.p).replace(/\D/g, '').slice(-10); if (xp.length === 10) set.add(xp); }
    }
    var cl = (window._compiledCustomersList || []).find(function (c) {
        return String(c.c || '').trim().toUpperCase() === key || String(c.n || '').trim().toUpperCase() === key;
    });
    if (cl) {
        if (Array.isArray(cl.cleanPhones)) cl.cleanPhones.forEach(function (p) { var x = String(p || '').replace(/\D/g, '').slice(-10); if (x.length === 10) set.add(x); });
        if (cl.p) { var xp2 = String(cl.p).replace(/\D/g, '').slice(-10); if (xp2.length === 10) set.add(xp2); }
    }
    var all = Array.from(set);
    var last = window.getPartyLastUsedPhones(key);
    all.sort(function (a, b) {
        var ia = last.indexOf(a), ib = last.indexOf(b);
        if (ia !== -1 && ib !== -1) return ia - ib;
        if (ia !== -1) return -1;
        if (ib !== -1) return 1;
        return 0;
    });
    return { phones: all, lastUsed: last[0] || '' };
};

window.syncCustRepMetaRowVisibility = function () {
    var metaRow = document.getElementById('custRepMetaRow');
    if (!metaRow) return;
    var ids = ['custRepCity', 'custRepGst', 'custRepAgentRow', 'custRepActiveAgentPill'];
    var anyVis = ids.some(function (id) {
        var el = document.getElementById(id);
        return el && el.style.display && el.style.display !== 'none';
    });
    metaRow.style.display = anyVis ? 'flex' : 'none';
};

window.getActiveMjPartyNamesSet = function () {
    var set = new Set();
    var acctSelEl = document.getElementById('custRepAccountSelect');
    var acctWrapEl = document.getElementById('custRepAccountSelectWrapper');
    var isSelVis = Boolean(acctWrapEl && acctWrapEl.style.display !== 'none');
    var isMerged = Boolean(isSelVis && acctSelEl && acctSelEl.value === '__MERGED__' && Array.isArray(window._currentReportingSisterAccounts) && window._currentReportingSisterAccounts.length > 1);
    if (isMerged) {
        window._currentReportingSisterAccounts.forEach(function (s) {
            if (s && s.n) set.add(String(s.n).trim().toUpperCase());
            if (s && s.c) set.add(String(s.c).trim().toUpperCase());
        });
    } else {
        var rc = window._currentReportingCustomer;
        if (rc && rc.c !== 'ALL') {
            if (rc.n) set.add(String(rc.n).trim().toUpperCase());
            if (rc.c) set.add(String(rc.c).trim().toUpperCase());
        }
        if (window._mjSelectedParty && window._mjSelectedParty.trim()) {
            set.add(window._mjSelectedParty.trim().toUpperCase());
        }
    }
    return set;
};

window.getActiveMjBrokerNormSet = function () {
    var bSet = new Set();
    var normB = function (s) { return String(s || '').toUpperCase().replace(/\./g, ' ').replace(/\s+/g, ' ').trim(); };
    var rc = window._currentReportingCustomer;
    if (rc && rc.c !== 'ALL' && window.isAgentAccount && window.isAgentAccount(rc)) {
        if (rc.c) bSet.add(normB(rc.c));
        if (rc.n) bSet.add(normB(rc.n));
    }
    if (Array.isArray(window._currentReportingSisterAccounts)) {
        window._currentReportingSisterAccounts.forEach(function (s) {
            if (s && window.isAgentAccount && window.isAgentAccount(s)) {
                if (s.c) bSet.add(normB(s.c));
                if (s.n) bSet.add(normB(s.n));
            }
        });
    }
    if (bSet.size > 0 && window._mjData && Array.isArray(window._mjData.suppliers)) {
        // Also collect any direct match variations
    }
    return bSet;
};

window.doesMjRowMatchParty = function (r, partyField, namesSet, brokerSet) {
    var pUpper = String((r && r[partyField]) || '').trim().toUpperCase();
    if (namesSet && namesSet.has(pUpper)) return true;
    if (brokerSet && brokerSet.size > 0) {
        var normB = function (s) { return String(s || '').toUpperCase().replace(/\./g, ' ').replace(/\s+/g, ' ').trim(); };
        var rBr = normB(r && (r.bcod || r.bcd || ''));
        if (rBr && brokerSet.has(rBr)) return true;
        var supRec = window._mjData && window._mjData.supMap && window._mjData.supMap[pUpper];
        if (supRec && supRec.br && brokerSet.has(normB(supRec.br))) return true;
    }
    return false;
};

window.updateVisibleReportModuleTabs = function () {
    var myCd = {};
    try { myCd = JSON.parse(localStorage.getItem('dsCustomerDetails') || '{}'); } catch (e) { }
    var isSelfService = !window.hasCRMAccess();
    var isAgentUser = isSelfService && Boolean(myCd.role === 'agent' || myCd.isAgent || (myCd.linkedAccount && String(myCd.linkedAccount).startsWith('AG')));
    var cust = window._currentReportingCustomer;
    var hasParty = Boolean((cust && cust.c !== 'ALL') || (window._mjSelectedParty && window._mjSelectedParty.trim()));

    var tabBtns = {
        sales: document.getElementById('tabBtnSales'),
        outstanding: document.getElementById('tabBtnOutstanding'),
        ledger: document.getElementById('tabBtnLedger'),
        crm: document.getElementById('tabBtnCRM'),
        m_pend: document.getElementById('tabBtnMillPend'),
        m_rec: document.getElementById('tabBtnMillRec'),
        j_full: document.getElementById('tabBtnJwFull'),
        j_pend: document.getElementById('tabBtnJwPend'),
        g_pur: document.getElementById('tabBtnGreyPur'),
        f_pur: document.getElementById('tabBtnFinishPur')
    };
    var active = window._activeCustomerReportTab || 'sales';

    if (!hasParty) {
        Object.keys(tabBtns).forEach(function (k) { if (tabBtns[k]) tabBtns[k].style.display = 'none'; });
        return;
    }

    // 1. Evaluate Customer + Supplier O/S & Ledger module availability
    var acctSelEl = document.getElementById('custRepAccountSelect');
    var acctWrapEl = document.getElementById('custRepAccountSelectWrapper');
    var isSelVis = Boolean(acctWrapEl && acctWrapEl.style.display !== 'none');
    var isMerged = Boolean(isSelVis && acctSelEl && acctSelEl.value === '__MERGED__' && Array.isArray(window._currentReportingSisterAccounts));
    var allAccounts = isMerged
        ? window._currentReportingSisterAccounts.filter(Boolean)
        : ((cust && cust.c !== 'ALL') ? [cust] : []);
    var hasNonSupplierAcc = allAccounts.some(function (a) { return a && !a._isSupplier; });

    var hasSales = false, hasOs = false, hasLedger = false;
    if (allAccounts.length > 0) {
        var anyCached = false;
        allAccounts.forEach(function (ca) {
            var cc = window.sanitizeDocId ? window.sanitizeDocId(ca.c || ca.code || ca.n || '') : String(ca.c || '').trim().toUpperCase().replace(/[\/\.\s]/g, '_');
            var rep = (window._accountingReportsCache && cc) ? window._accountingReportsCache[cc] : null;
            var supRec = ca._isSupplier && window._mjData && window._mjData.supMap
                ? window._mjData.supMap[String(ca.c || ca.n || '').trim().toUpperCase()]
                : null;
            var effPb = Number(ca.pb !== undefined ? ca.pb : (supRec && supRec.pb)) || 0;
            var effBal = Number(ca.b !== undefined ? ca.b : (supRec && supRec.b)) || 0;
            var effDr = Number(ca.totDr !== undefined ? ca.totDr : (supRec && supRec.totDr)) || 0;
            var effCr = Number(ca.totCr !== undefined ? ca.totCr : (supRec && supRec.totCr)) || 0;
            var effHo = Boolean(ca.ho || (supRec && supRec.ho));
            var effHl = Boolean(ca.hl || (supRec && supRec.hl));
            if (rep) {
                anyCached = true;
                if (!ca._isSupplier && Array.isArray(rep.finishSales) && rep.finishSales.length > 0) hasSales = true;
                if (Array.isArray(rep.outstanding) && rep.outstanding.length > 0) hasOs = true;
                if (Array.isArray(rep.ledger) && rep.ledger.length > 0) hasLedger = true;
            } else {
                if (!ca._isSupplier && ((Number(ca.sbills) || 0) > 0 || effDr > 0 || ca.hs)) hasSales = true;
                if (effPb > 0 || Math.abs(effBal) >= 1 || effHo) hasOs = true;
                if (effDr > 0 || effCr > 0 || Math.abs(effBal) >= 1 || (Number(ca.sbills) || 0) > 0 || effHl) hasLedger = true;
            }
        });
        if (!anyCached && hasNonSupplierAcc && !hasSales && !hasOs && !hasLedger) {
            // Allow initial fetch on sales when metadata counts are missing
            hasSales = true;
        }
    }

    // 2. Evaluate Mill, JobWork & Purchase module counts (strictly Staff/Admin only)
    var counts = { m_pend: 0, m_rec: 0, j_full: 0, j_pend: 0, g_pur: 0, f_pur: 0 };
    if (!isSelfService && window._mjData && !window._mjData.empty) {
        var namesSet = window.getActiveMjPartyNamesSet();
        var brokerSet = window.getActiveMjBrokerNormSet();
        if (namesSet.size > 0 || brokerSet.size > 0) {
            (window._mjData.m_pend || []).forEach(function (r) { if (window.doesMjRowMatchParty(r, 'mill', namesSet, brokerSet)) counts.m_pend++; });
            (window._mjData.m_rec || []).forEach(function (r) { if (window.doesMjRowMatchParty(r, 'mill', namesSet, brokerSet)) counts.m_rec++; });
            (window._mjData.j_full || []).forEach(function (r) { if (window.doesMjRowMatchParty(r, 'party', namesSet, brokerSet)) counts.j_full++; });
            (window._mjData.j_pend || []).forEach(function (r) { if (window.doesMjRowMatchParty(r, 'party', namesSet, brokerSet)) counts.j_pend++; });
            (window._mjData.g_pur || []).forEach(function (r) { if (window.doesMjRowMatchParty(r, 'party', namesSet, brokerSet)) counts.g_pur++; });
            (window._mjData.f_pur || []).forEach(function (r) { if (window.doesMjRowMatchParty(r, 'party', namesSet, brokerSet)) counts.f_pur++; });
        }
    }

    var visMap = {
        sales: hasSales,
        outstanding: hasOs,
        ledger: !isAgentUser && hasLedger,
        crm: !isSelfService && !isAgentUser,
        m_pend: !isSelfService && counts.m_pend > 0,
        m_rec: !isSelfService && counts.m_rec > 0,
        j_full: !isSelfService && counts.j_full > 0,
        j_pend: !isSelfService && counts.j_pend > 0,
        g_pur: !isSelfService && counts.g_pur > 0,
        f_pur: !isSelfService && counts.f_pur > 0
    };

    var baseLabels = {
        m_pend: '<i class="fas fa-industry"></i> Mill Pending (' + counts.m_pend + ')',
        m_rec: '<i class="fas fa-truck-loading"></i> Mill Receipt (' + counts.m_rec + ')',
        j_full: '<i class="fas fa-cut"></i> JobWork Full (' + counts.j_full + ')',
        j_pend: '<i class="fas fa-hourglass-half"></i> JobWork Pend (' + counts.j_pend + ')',
        g_pur: '<i class="fas fa-layer-group"></i> Grey Purchase (' + counts.g_pur + ')',
        f_pur: '<i class="fas fa-shopping-bag"></i> Finish Purchase (' + counts.f_pur + ')'
    };

    Object.keys(tabBtns).forEach(function (k) {
        var btn = tabBtns[k];
        if (!btn) return;
        btn.style.display = visMap[k] ? 'inline-block' : 'none';
        if (baseLabels[k]) btn.innerHTML = baseLabels[k];
        if (k === active) {
            btn.style.color = 'var(--myntra-pink)';
            btn.style.borderBottom = '2px solid var(--myntra-pink)';
        } else {
            btn.style.color = '#64748b';
            btn.style.borderBottom = '2px solid transparent';
        }
    });

    if (!visMap[active]) {
        var order = ['sales', 'outstanding', 'ledger', 'g_pur', 'f_pur', 'm_pend', 'm_rec', 'j_full', 'j_pend', 'crm'];
        var fallbackTab = order.find(function (t) { return visMap[t]; });
        if (fallbackTab && fallbackTab !== active) {
            window.switchCustomerReportTab(fallbackTab);
        }
    }
};

window.syncUnifiedReportHeader = function (tabName) {
    var tab = tabName || window._activeCustomerReportTab || 'sales';
    var isMillTab = window.isSupplierModuleTab(tab);
    var repTitleEl = document.getElementById('custRepName');
    var repPhoneBadge = document.getElementById('custRepPhoneBadge');
    var repPhoneText = document.getElementById('custRepPhoneText');
    var repBalBadge = document.getElementById('custRepBalBadge');
    var btnOrder = document.getElementById('btnCustRepTakeOrder');
    var cityEl = document.getElementById('custRepCity');
    var gstEl = document.getElementById('custRepGst');
    var agRow = document.getElementById('custRepAgentRow');
    var agNameEl = document.getElementById('custRepAgentName');
    var actionsEl = document.getElementById('custRepActionButtons');
    var isSelfService = !window.hasCRMAccess();

    var cust = window._currentReportingCustomer;
    var hasParty = Boolean((cust && cust.c !== 'ALL') || (window._mjSelectedParty && window._mjSelectedParty.trim()));
    if (!hasParty) {
        if (repTitleEl) repTitleEl.innerText = 'Select Party / Mill / JobWork';
        if (repPhoneBadge) repPhoneBadge.style.display = 'none';
        if (repBalBadge) repBalBadge.style.display = 'none';
        if (btnOrder) btnOrder.style.display = 'none';
        if (cityEl) cityEl.style.display = 'none';
        if (gstEl) gstEl.style.display = 'none';
        if (agRow) agRow.style.display = 'none';
        if (actionsEl) actionsEl.innerHTML = '';
        window.syncCustRepMetaRowVisibility();
        return;
    }

    var activeObj = (cust && cust.c !== 'ALL') ? cust : { c: window._mjSelectedParty, n: window._mjSelectedParty, _isSupplier: true };
    var partyKey = activeObj.c || activeObj.n || window._mjSelectedParty || '';
    var sup = (window._mjData && window._mjData.supMap) ? (window._mjData.supMap[String(partyKey).toUpperCase()] || window._mjData.supMap[String(window._mjSelectedParty || '').toUpperCase()]) : null;
    var sisCount = (window._currentReportingSisterAccounts && window._currentReportingSisterAccounts.length > 1) ? window._currentReportingSisterAccounts.length : 0;

    if (repTitleEl) {
        repTitleEl.innerText = sisCount ? ('[Merged ' + sisCount + '] ' + (activeObj.n || partyKey)) : (activeObj.n || partyKey);
    }

    var allPh = window.getPartyAllMasterPhones(partyKey);
    var p10 = allPh.phones[0] || activeObj.p || (sup && sup.p) || '';
    var repPhoneIcon = document.getElementById('custRepPhoneIcon');
    var isLiveCallNow = Boolean(window._currentReportIsLiveCall);
    // Phone number badge removed after party name
    if (repPhoneBadge) {
        repPhoneBadge.style.display = 'none';
    }

    var isPureSupplier = Boolean(activeObj._isSupplier && !(window._currentReportingSisterAccounts || []).some(function (a) { return !a._isSupplier; }));
    if (repBalBadge) {
        var supBalSigned = 0;
        var hasSupBal = false;
        if (sup && (Number(sup.b) >= 1 || Number(sup.pb) > 0 || sup.ho)) {
            supBalSigned = (String(sup.d || '').trim().toUpperCase() === 'CR') ? -Math.abs(Number(sup.b) || 0) : Math.abs(Number(sup.b) || 0);
            hasSupBal = true;
        } else if (activeObj && Math.abs(Number(activeObj.b) || 0) >= 1) {
            supBalSigned = (String(activeObj.d || '').trim().toUpperCase() === 'CR') ? -Math.abs(Number(activeObj.b) || 0) : Math.abs(Number(activeObj.b) || 0);
            hasSupBal = true;
        }
        if (hasSupBal && typeof window.formatOsBalanceBadge === 'function') {
            window.formatOsBalanceBadge(repBalBadge, supBalSigned);
            repBalBadge.style.display = 'inline-block';
        } else {
            var hasBalText = repBalBadge.innerText && repBalBadge.innerText !== 'OS: Clear' && !repBalBadge.innerText.includes('0.00');
            repBalBadge.style.display = (hasBalText || Math.abs(Number(activeObj.b) || 0) >= 1) ? 'inline-block' : 'none';
        }
    }
    if (btnOrder) btnOrder.style.display = (isSelfService || isPureSupplier) ? 'none' : 'inline-flex';

    var ctVal = activeObj.ct || (sup && sup.ct) || '';
    var gVal = activeObj.g || (sup && sup.g) || '';
    var agVal = activeObj.ag || activeObj.agent || (sup && sup.br) || '';
    if (cityEl) {
        cityEl.innerHTML = ctVal ? '<i class="fas fa-map-marker-alt" style="color:#ef4444; font-size:9px;"></i> ' + escHtml(ctVal) : '';
        cityEl.style.display = ctVal ? 'inline-flex' : 'none';
    }
    if (gstEl) {
        gstEl.innerText = gVal ? ('GST: ' + gVal) : '';
        gstEl.style.display = gVal ? 'inline-flex' : 'none';
    }
    if (agRow && agNameEl) {
        if (agVal) { agNameEl.innerText = agVal; agRow.style.display = 'inline-flex'; }
        else agRow.style.display = 'none';
    }

    // Store active party work context cleanly in JS (avoids broken HTML attribute quotes) and render condensed actions
    window._custRepActiveWorkCtx = {
        refType: tab,
        refId: 'PARTY',
        partyCode: activeObj.c || activeObj.n || partyKey,
        partyName: activeObj.n || partyKey,
        partyPhone: p10,
        partyPhones: allPh.phones,
        station: activeObj.ct || '',
        agent: agVal || '',
        partyGroup: isPureSupplier ? (activeObj.grp || 'SUPPLIER') : (activeObj.role === 'agent' ? 'AGENT' : 'CUSTOMER')
    };
    if (actionsEl && !isSelfService) {
        actionsEl.style.display = 'flex';
        var actHtml = '';
        actHtml += '<button type="button" onclick="window.handleMergedWaPdfAction()" title="Send WhatsApp / PDF" style="display:inline-flex; align-items:center; gap:2px; background:#16a34a; color:#fff; padding:2px 5px; border-radius:5px; font-size:9.5px; font-weight:700; border:none; cursor:pointer; white-space:nowrap;"><i class="fab fa-whatsapp"></i> PDF</button>';
        if (p10) {
            actHtml += '<button type="button" onclick="window.handleCustRepPhoneAction(\'call\')" title="Call Party" style="display:inline-flex; align-items:center; background:#f3f4f6; color:#2563eb; padding:2px 5px; border-radius:5px; font-size:9.5px; font-weight:700; border:1px solid #cbd5e1; cursor:pointer; white-space:nowrap;"><i class="fas fa-phone-alt"></i></button>';
        }
        actionsEl.innerHTML = actHtml;
    }
    window.syncCustRepMetaRowVisibility();
};

window._MJ_COLUMNS = {
    m_pend: [
        { k: 'dt', l: 'DESP DT', a: 'l', on: true },
        { k: 'chal', l: 'CHAL', a: 'l', on: true },
        { k: 'bill', l: 'BILL NO', a: 'l', on: false },
        { k: 'frm', l: 'M', a: 'l', on: false },
        { k: 'ql', l: 'QUALITY', a: 'l', on: true },
        { k: 'wmts', l: 'DIS.MTS', a: 'r', on: true },
        { k: 'mill', l: 'MILL', a: 'l', on: true },
        { k: 'ppcs', l: 'PEND PC', a: 'r', on: true },
        { k: 'pmts', l: 'PEND.M', a: 'r', on: true },
        { k: 'days', l: 'DAYS', a: 'r', on: true },
        { k: 'wvr', l: 'WEAVER', a: 'l', on: true },
        { k: 'pret', l: 'RATE', a: 'r', on: true },
        { k: 'bamt', l: 'BAL AMT', a: 'r', on: true },
        { k: 'bcod', l: 'BROKER', a: 'l', on: false },
        { k: 'lr', l: 'L.R.NO', a: 'l', on: false },
        { k: 'mrk', l: 'MARKA', a: 'l', on: false },
        { k: 'lot', l: 'LOT NO', a: 'l', on: false },
        { k: 'rmk', l: 'REMARK', a: 'l', on: false }
    ],
    m_rec: [
        { k: 'dt', l: 'DESP DT', a: 'l', on: true },
        { k: 'rec', l: 'REC NO', a: 'l', on: false },
        { k: 'gp', l: 'GP NO', a: 'l', on: true },
        { k: 'wpcs', l: 'DES P', a: 'r', on: false },
        { k: 'wmts', l: 'DES MTS', a: 'r', on: true },
        { k: 'lot', l: 'LOT NO', a: 'l', on: true },
        { k: 'rpcs', l: 'REC P', a: 'r', on: true },
        { k: 'rmts', l: 'REC MTS', a: 'r', on: true },
        { k: 'rec_days', l: 'DAYS', a: 'r', on: true },
        { k: 'bill', l: 'BILL NO', a: 'l', on: false },
        { k: 'mrt', l: 'JOB RT', a: 'r', on: true },
        { k: 'sht', l: 'SHORT%', a: 'r', on: true },
        { k: 'ql', l: 'QUALITY', a: 'l', on: true },
        { k: 'mill', l: 'MILL', a: 'l', on: true },
        { k: 'jamt', l: 'JOB AMT', a: 'r', on: false },
        { k: 'wvr', l: 'WEAVER', a: 'l', on: false },
        { k: 'lr', l: 'L.R.NO', a: 'l', on: false },
        { k: 'dsg', l: 'DESIGN/RMK', a: 'l', on: false }
    ],
    j_full: [
        { k: 'dt', l: 'DATE', a: 'l', on: true },
        { k: 'chal', l: 'CHAL', a: 'l', on: true },
        { k: 'party', l: 'PARTY NAME', a: 'l', on: true },
        { k: 'ql', l: 'ITEM NAME', a: 'l', on: true },
        { k: 'sps', l: 'PCS', a: 'r', on: true },
        { k: 'rps', l: 'REC PC', a: 'r', on: true },
        { k: 'bp', l: 'PEND', a: 'r', on: true },
        { k: 'sec', l: 'SEC+LO', a: 'r', on: true },
        { k: 'rm', l: 'REC QTY', a: 'r', on: false },
        { k: 'sm', l: 'SEND QTY', a: 'r', on: false },
        { k: 'rmk', l: 'REMARK', a: 'l', on: true },
        { k: 'ss', l: 'SALE SCRN', a: 'l', on: false },
        { k: 'd', l: 'DESC', a: 'l', on: false }
    ],
    j_pend: [
        { k: 'dt', l: 'DATE', a: 'l', on: true },
        { k: 'chal', l: 'CHAL', a: 'l', on: true },
        { k: 'party', l: 'PARTY NAME', a: 'l', on: true },
        { k: 'ql', l: 'ITEM NAME', a: 'l', on: true },
        { k: 'sps', l: 'PCS', a: 'r', on: true },
        { k: 'rps', l: 'REC PC', a: 'r', on: true },
        { k: 'bp', l: 'PEND', a: 'r', on: true },
        { k: 'sec', l: 'SEC+LO', a: 'r', on: true },
        { k: 'rmk', l: 'REMARK', a: 'l', on: true },
        { k: 'd', l: 'DESC', a: 'l', on: false }
    ],
    g_pur: [
        { k: 'dt', l: 'BILL DT', a: 'l', on: true },
        { k: 'bill', l: 'BILL NO', a: 'l', on: true },
        { k: 'party', l: 'SUPPLIER / WEAVER', a: 'l', on: true },
        { k: 'ql', l: 'GREY QUALITY', a: 'l', on: true },
        { k: 'pcs', l: 'PCS', a: 'r', on: true },
        { k: 'mts', l: 'MTRS', a: 'r', on: true },
        { k: 'rt', l: 'RATE', a: 'r', on: true },
        { k: 'amt', l: 'GROSS AMT', a: 'r', on: false },
        { k: 'bamt', l: 'BILL AMT', a: 'r', on: true },
        { k: 'bcod', l: 'BROKER', a: 'l', on: true },
        { k: 'pd', l: 'PAID', a: 'l', on: false },
        { k: 'frm', l: 'FIRM', a: 'l', on: false }
    ],
    f_pur: [
        { k: 'dt', l: 'BILL DT', a: 'l', on: true },
        { k: 'bill', l: 'BILL NO', a: 'l', on: true },
        { k: 'party', l: 'SUPPLIER / PARTY', a: 'l', on: true },
        { k: 'ql', l: 'FINISH QUALITY', a: 'l', on: true },
        { k: 'pcs', l: 'PCS', a: 'r', on: true },
        { k: 'mts', l: 'MTRS', a: 'r', on: true },
        { k: 'rt', l: 'RATE', a: 'r', on: true },
        { k: 'amt', l: 'GROSS AMT', a: 'r', on: false },
        { k: 'bamt', l: 'BILL AMT', a: 'r', on: true },
        { k: 'bcod', l: 'BROKER', a: 'l', on: true },
        { k: 'pd', l: 'PAID', a: 'l', on: false },
        { k: 'frm', l: 'FIRM', a: 'l', on: false }
    ]
};

window.getMjVisibleCols = function (tab) {
    var defs = window._MJ_COLUMNS[tab] || [];
    var saved = null;
    try { saved = JSON.parse(localStorage.getItem('ds_mj_cols_v2_' + tab) || 'null'); } catch (e) { }
    return defs.map(function (c) {
        return {
            k: c.k, l: c.l, a: c.a,
            on: (saved && typeof saved[c.k] === 'boolean') ? saved[c.k] : c.on
        };
    });
};

window.toggleMjColumn = function (tab, colKey) {
    var cols = window.getMjVisibleCols(tab);
    var map = {};
    cols.forEach(function (c) {
        map[c.k] = (c.k === colKey) ? !c.on : c.on;
    });
    try { localStorage.setItem('ds_mj_cols_v2_' + tab, JSON.stringify(map)); } catch (e) { }
    window.renderMillJobWorkTable();
};

window.loadMillJobWorkData = async function (forceRefresh, silent) {
    if (!window.hasCRMAccess || !window.hasCRMAccess()) return null;
    if (!forceRefresh && window._mjData) return window._mjData;
    var area = !silent ? document.getElementById('custReportContentArea') : null;
    if (area && (!window._mjData || forceRefresh)) {
        area.innerHTML = '<div style="text-align:center; padding:40px 15px; color:#64748b;"><i class="fas fa-spinner fa-spin" style="font-size:20px; color:var(--myntra-pink);"></i><div style="margin-top:8px; font-size:12px;">Loading Mill, Job Work &amp; Master Data...</div></div>';
    }
    var token = (typeof getCachedAuthToken === 'function') ? await getCachedAuthToken(false) : '';
    var hdrs = token ? { 'Authorization': 'Bearer ' + token } : {};
    var base = 'https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/AccountingMeta/';
    async function fetchDoc(id) {
        var r = await fetch(base + id, { headers: hdrs, cache: 'no-store' });
        if (!r.ok) return null;
        return await r.json();
    }
    function readInt(f, k, def) { return (f && f[k] && f[k].integerValue !== undefined) ? parseInt(f[k].integerValue, 10) : (def || 0); }
    function readStr(f, k) { return (f && f[k] && f[k].stringValue) ? f[k].stringValue : ''; }
    function readArr(f, k) {
        return (f && f[k] && f[k].arrayValue && Array.isArray(f[k].arrayValue.values))
            ? f[k].arrayValue.values.map(function (v) { return v.stringValue || ''; }).filter(Boolean) : [];
    }
    async function loadChunks(prefix, count) {
        if (!count || count <= 0) return [];
        var reqs = [];
        for (var i = 0; i < count; i++) reqs.push(fetchDoc(prefix + '_' + i));
        var docs = await Promise.all(reqs);
        var all = [];
        docs.forEach(function (d) {
            if (!d || !d.fields || !d.fields.itemsJson || !d.fields.itemsJson.stringValue) return;
            try {
                var arr = JSON.parse(d.fields.itemsJson.stringValue);
                if (Array.isArray(arr)) arr.forEach(function (x) { all.push(x); });
            } catch (e) { }
        });
        return all;
    }

    var metaDoc = await fetchDoc('mill_jobwork_meta');
    if (!metaDoc || !metaDoc.fields) {
        window._mjData = { empty: true };
        return window._mjData;
    }
    var mf = metaDoc.fields;
    var meta = {
        mPendChunks: readInt(mf, 'mPendChunks', 1),
        mRecChunks: readInt(mf, 'mRecChunks', 1),
        jFullChunks: readInt(mf, 'jFullChunks', 1),
        jPendChunks: readInt(mf, 'jPendChunks', 1),
        gPurChunks: readInt(mf, 'gPurChunks', 0),
        fPurChunks: readInt(mf, 'fPurChunks', 0),
        supChunks: readInt(mf, 'supChunks', 1),
        mills: readArr(mf, 'mills'),
        jobWorkers: readArr(mf, 'jobWorkers'),
        greySuppliers: readArr(mf, 'greySuppliers'),
        finishSuppliers: readArr(mf, 'finishSuppliers'),
        lastSyncedAt: readStr(mf, 'lastSyncedAt')
    };

    var [mPend, mRec, jFull, jPend, gPur, fPur, suppliers] = await Promise.all([
        loadChunks('mill_pending', meta.mPendChunks),
        loadChunks('mill_receipt', meta.mRecChunks),
        loadChunks('jobwork_full', meta.jFullChunks),
        loadChunks('jobwork_pending', meta.jPendChunks),
        loadChunks('grey_purchase', meta.gPurChunks),
        loadChunks('finish_purchase', meta.fPurChunks),
        loadChunks('supplier_masters', meta.supChunks)
    ]);

    var supMap = {};
    suppliers.forEach(function (s) {
        var k = String(s.c || s.n || '').trim().toUpperCase();
        if (k) supMap[k] = s;
    });

    window._mjData = {
        meta: meta,
        m_pend: mPend,
        m_rec: mRec,
        j_full: jFull,
        j_pend: jPend,
        g_pur: gPur,
        f_pur: fPur,
        suppliers: suppliers,
        supMap: supMap
    };
    if ((window.isSuperAdmin || (window.hasCRMAccess && window.hasCRMAccess())) && typeof window.syncCallerDirectoryToNative === 'function') {
        setTimeout(function () { window.syncCallerDirectoryToNative(); }, 150);
    }
    return window._mjData;
};

window.initMillJobWorkHub = async function (forceRefresh) {
    if (!window.hasCRMAccess || !window.hasCRMAccess()) return;
    try {
        await window.loadMillJobWorkData(forceRefresh);
        window.renderMillJobWorkShell();
    } catch (e) {
        var area = document.getElementById('custReportContentArea');
        if (area) area.innerHTML = '<div style="padding:20px; color:#dc2626; font-size:12px;">Failed to load Mill &amp; Job Work data: ' + escHtml(e.message) + '</div>';
    }
};

window.handleMjPartyTyping = function (val) {
    window._mjPartySearchText = val || '';
    if (!val || !val.trim()) {
        window._mjSelectedParty = '';
    } else if (window._mjSelectedParty && val.trim().toUpperCase() !== window._mjSelectedParty.toUpperCase()) {
        window._mjSelectedParty = '';
    }
    window.syncUnifiedReportHeader();
    window.renderMjPartySuggestions(true);
    window.renderMillJobWorkTable();
};

window.selectMjParty = function (name) {
    window._mjSelectedParty = name || '';
    window._mjPartySearchText = name || '';
    var inp = document.getElementById('mjPartySearchInput');
    if (inp) inp.value = name || '';
    window.syncUnifiedReportHeader();
    window.renderMjPartySuggestions(false);
    window.renderMillJobWorkTable();
};

window.renderMjPartySuggestions = function (showBox) {
    var box = document.getElementById('mjPartySuggestions');
    var clr = document.getElementById('btnClearMjParty');
    if (clr) clr.style.display = (window._mjPartySearchText || window._mjSelectedParty) ? 'inline' : 'none';
    if (!box) return;
    if (!showBox || !window._mjData) { box.style.display = 'none'; return; }
    var d = window._mjData;
    var tab = window._mjActiveTab || 'm_pend';
    var isMill = (tab === 'm_pend' || tab === 'm_rec');
    var partyList = isMill ? (d.meta.mills || []) : (d.meta.jobWorkers || []);
    var q = (window._mjPartySearchText || '').trim().toLowerCase();
    var hits = partyList.filter(function (nm) {
        if (!q) return true;
        var sup = d.supMap[String(nm).toUpperCase()];
        var ph = (sup && Array.isArray(sup.ps) && sup.ps.length) ? sup.ps.join(' ') : ((sup && sup.p) ? sup.p : '');
        return nm.toLowerCase().indexOf(q) !== -1 || ph.indexOf(q) !== -1;
    });
    if (hits.length > 1 && typeof window.compareSupplierSearchMatches === 'function') {
        hits = hits.slice().sort(function (a, b) { return window.compareSupplierSearchMatches(a, b, q, q ? q.split(/\s+/) : []); });
    }
    hits = hits.slice(0, 40);
    var supStockMap = (typeof window.getSupplierStockMap === 'function') ? window.getSupplierStockMap() : {};
    if (!hits.length) {
        box.innerHTML = '<div style="padding:8px 10px; font-size:11px; color:#64748b;">No matching ' + (isMill ? 'Mill' : 'Job Worker') + '</div>';
    } else {
        box.innerHTML = hits.map(function (nm) {
            var phInfo = window.getPartyAllMasterPhones(nm);
            var phDisp = phInfo.phones[0] ? (phInfo.phones[0] + (phInfo.phones.length > 1 ? (' +' + (phInfo.phones.length - 1)) : '')) : '';
            var st = supStockMap[String(nm).trim().toUpperCase()];
            var stBadge = (st && st.hasStock)
                ? '<span style="font-size:9.5px; font-weight:700; background:#dcfce7; color:#15803d; padding:1px 5px; border-radius:4px; margin-left:6px;">' + (isMill ? (st.mCount + ' Pend') : (st.jCount + ' Pend')) + '</span>'
                : '';
            var safeNm = escHtml(nm).replace(/'/g, '&#39;');
            return '<div onmousedown="window.selectMjParty(\'' + safeNm + '\')" onclick="window.selectMjParty(\'' + safeNm + '\')" style="padding:7px 10px; border-bottom:1px solid #f1f5f9; cursor:pointer; display:flex; justify-content:space-between; align-items:center; font-size:11.5px; background:' + (st && st.hasStock ? '#f0fdf4' : '#fff') + ';">'
                + '<span><span style="font-weight:600; color:#0f172a;">' + escHtml(nm) + '</span>' + stBadge + '</span>'
                + (phDisp ? '<span style="font-size:10px; color:#0369a1;">' + escHtml(phDisp) + '</span>' : '')
                + '</div>';
        }).join('');
    }
    box.style.display = 'block';
};

window.toggleMjQualCollapse = function (qKey) {
    if (window._mjQualitySummaryOnly) {
        window._mjExpandedInSummary = window._mjExpandedInSummary || {};
        window._mjExpandedInSummary[qKey] = !window._mjExpandedInSummary[qKey];
    } else {
        window._mjCollapsedQuals = window._mjCollapsedQuals || {};
        window._mjCollapsedQuals[qKey] = !window._mjCollapsedQuals[qKey];
    }
    window.renderMillJobWorkTable();
};

window.renderMillJobWorkShell = function () {
    if (!window.hasCRMAccess || !window.hasCRMAccess()) return;
    var sec = document.getElementById('custRepMillOnlyControls');
    var area = document.getElementById('custReportContentArea');
    if (!sec) return;
    var d = window._mjData;
    if (!d || d.empty) {
        sec.innerHTML = '';
        if (area) area.innerHTML = '<div style="padding:25px; text-align:center; color:#64748b; font-size:12px;">Mill &amp; Job Work data not synced yet. Wait for PC ERP sync or run <code>auto_sync_accounting.js</code>.</div>';
        return;
    }

    var tab = window._mjActiveTab || 'm_pend';
    var namesSet = window.getActiveMjPartyNamesSet();
    if (namesSet.size === 0) {
        sec.innerHTML = '';
        window.syncUnifiedReportHeader();
        if (typeof window.updateVisibleReportModuleTabs === 'function') window.updateVisibleReportModuleTabs();
        if (area) {
            area.innerHTML = '<div style="text-align:center; padding:40px 16px; color:#64748b;">'
                + '<i class="fas fa-search" style="font-size:28px; color:#cbd5e1; margin-bottom:10px;"></i>'
                + '<div style="font-weight:bold; font-size:13px; color:#334155;">Select any Customer, Mill, or Job Worker</div>'
                + '<div style="font-size:11.5px; margin-top:4px;">Use <b>Switch party</b> search above to view reports and log CRM notes.</div>'
                + '</div>';
        }
        return;
    }

    sec.innerHTML = ''
        + '<div style="display:flex; gap:5px; align-items:center; flex-wrap:wrap; font-size:10.5px;">'
        + '  <input id="mjSearchInput" type="text" value="' + escHtml(window._mjSearchQuery || '') + '" oninput="window._mjSearchQuery=this.value; window.renderMillJobWorkTable()" placeholder="Filter Quality, Challan, Lot..." style="flex:1; min-width:110px; padding:4px 7px; font-size:11px; border:1px solid #cbd5e1; border-radius:6px; outline:none;">'
        + '  <label style="display:inline-flex; align-items:center; gap:4px; background:#fff1f2; border:1px solid #fecdd3; color:#be185d; padding:3px 7px; border-radius:6px; font-weight:bold; cursor:pointer;">'
        + '    <input id="mjQualityWiseChk" type="checkbox" ' + (window._mjQualityWise ? 'checked' : '') + ' onchange="window._mjQualityUserToggled=true; window._mjQualityWise=this.checked; window.renderMillJobWorkShell()"> Quality Wise'
        + '  </label>'
        + (window._mjQualityWise ? '<label style="display:inline-flex; align-items:center; gap:3px; background:#f8fafc; border:1px solid #cbd5e1; color:#334155; padding:3px 7px; border-radius:6px; font-weight:600; cursor:pointer;"><input type="checkbox" ' + (window._mjQualitySummaryOnly ? 'checked' : '') + ' onchange="window._mjQualityUserToggled=true; window._mjQualitySummaryOnly=this.checked; window.renderMillJobWorkTable()"> Summary Only</label>' : '')
        + '  <button type="button" onclick="window._mjColMenuOpen=!window._mjColMenuOpen; window.renderMjColPopover()" style="padding:4px 7px; font-size:10.5px; font-weight:bold; border:1px solid #94a3b8; border-radius:6px; background:#f8fafc; color:#334155; cursor:pointer; white-space:nowrap;"><i class="fas fa-columns"></i> Cols</button>'
        + (tab === 'j_pend' ? ''
            + '<div style="display:flex; gap:3px;">'
            + '  <button type="button" onclick="window._mjJwPendMode=\'all\'; window.renderMillJobWorkShell()" style="padding:2px 6px; font-size:10px; border-radius:4px; cursor:pointer; border:1px solid ' + (window._mjJwPendMode === 'all' ? '#0284c7' : '#cbd5e1') + '; background:' + (window._mjJwPendMode === 'all' ? '#e0f2fe' : '#fff') + ';">All</button>'
            + '  <button type="button" onclick="window._mjJwPendMode=\'fy26\'; window.renderMillJobWorkShell()" style="padding:2px 6px; font-size:10px; border-radius:4px; cursor:pointer; border:1px solid ' + (window._mjJwPendMode === 'fy26' ? '#0284c7' : '#cbd5e1') + '; background:' + (window._mjJwPendMode === 'fy26' ? '#e0f2fe' : '#fff') + ';">2026-27</button>'
            + '  <button type="button" onclick="window._mjJwPendMode=\'gt1\'; window.renderMillJobWorkShell()" style="padding:2px 6px; font-size:10px; border-radius:4px; cursor:pointer; border:1px solid ' + (window._mjJwPendMode === 'gt1' ? '#0284c7' : '#cbd5e1') + '; background:' + (window._mjJwPendMode === 'gt1' ? '#e0f2fe' : '#fff') + ';">Pend&ge;1</button>'
            + '</div>' : '')
        + '</div>'
        + '<div id="mjColPopoverSlot" style="display:none; margin-top:5px;"></div>';

    window.syncUnifiedReportHeader();
    window.renderMjColPopover();
    window.renderMillJobWorkTable();
};

window.renderMjColPopover = function () {
    var slot = document.getElementById('mjColPopoverSlot');
    if (!slot) return;
    if (!window._mjColMenuOpen) {
        slot.style.display = 'none';
        slot.innerHTML = '';
        return;
    }
    var tab = window._mjActiveTab || 'm_pend';
    var cols = window.getMjVisibleCols(tab);
    slot.style.display = 'block';
    slot.innerHTML = '<div style="padding:6px 8px; background:#f8fafc; border:1px solid #cbd5e1; border-radius:6px; display:flex; flex-wrap:wrap; gap:6px; align-items:center;">'
        + '<span style="font-size:10px; font-weight:bold; color:#334155;">Columns:</span>'
        + cols.map(function (c) {
            return '<label style="display:inline-flex; align-items:center; gap:3px; font-size:10.5px; background:#fff; border:1px solid #e2e8f0; padding:2px 6px; border-radius:4px; cursor:pointer;">'
                + '<input type="checkbox" ' + (c.on ? 'checked' : '') + ' onchange="window.toggleMjColumn(\'' + tab + '\',\'' + c.k + '\')">'
                + escHtml(c.l) + '</label>';
        }).join('')
        + '</div>';
};

window.renderMillJobWorkTable = function () {
    if (!window.hasCRMAccess || !window.hasCRMAccess()) return;
    var d = window._mjData;
    var tblSlot = document.getElementById('custReportContentArea');
    var masterSlot = document.getElementById('mjPartyMasterSlot');
    if (!d || !tblSlot) return;

    var tab = window._mjActiveTab || 'm_pend';
    var isMill = (tab === 'm_pend' || tab === 'm_rec');
    var isPur = (tab === 'g_pur' || tab === 'f_pur');
    var partyField = isMill ? 'mill' : 'party';
    var rows = (d[tab] || []).slice();
    var namesSet = window.getActiveMjPartyNamesSet();
    var brokerSet = window.getActiveMjBrokerNormSet();
    if (namesSet.size === 0 && brokerSet.size === 0) {
        tblSlot.innerHTML = '<div style="text-align:center; padding:40px 16px; color:#64748b;"><div style="font-weight:bold; font-size:13px; color:#334155;">Select any Customer, Mill, or Job Worker</div><div style="font-size:11.5px; margin-top:4px;">Use Switch party search above to view reports.</div></div>';
        return;
    }
    var q = (window._mjSearchQuery || '').trim().toLowerCase();
    var fDt = (document.getElementById('repFromDate') || {}).value || '';
    var tDt = (document.getElementById('repToDate') || {}).value || '';

    var filtered = rows.filter(function (r) {
        if (!window.doesMjRowMatchParty(r, partyField, namesSet, brokerSet)) return false;
        if (fDt && (!r.dt || r.dt < fDt)) return false;
        if (tDt && (!r.dt || r.dt > tDt)) return false;
        if (tab === 'j_pend') {
            if (window._mjJwPendMode === 'fy26' && (!r.dt || r.dt < '2026-04-01')) return false;
            if (window._mjJwPendMode === 'gt1' && (Number(r.bp) || 0) < 1) return false;
        }
        if (q) {
            var hay = [r[partyField], r.chal, r.gp, r.bill, r.ql, r.lot, r.wvr, r.rmk, r.bcod, r.lr].join(' ').toLowerCase();
            if (hay.indexOf(q) === -1) return false;
        }
        return true;
    });
    window._mjLastFiltered = filtered;

    // Master Contact Strip only when a single Mill/JobWorker is selected
    if (masterSlot) {
        if (selParty) {
            var sup = d.supMap[selParty] || { n: selParty, p: '', ps: [], ct: '', st: '', br: '', g: '', grp: isMill ? 'MILL' : 'JOBWORK' };
            var phList = (sup.ps && sup.ps.length) ? sup.ps.join(', ') : (sup.p || 'No number in MST');
            var safePartyArg = escHtml(sup.n).replace(/'/g, '&#39;');
            masterSlot.innerHTML = '<div style="padding:5px 8px; background:#f0f9ff; border:1px solid #bae6fd; border-radius:6px; display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:6px; font-size:11px;">'
                + '<div style="min-width:150px;">'
                + '  <div style="font-weight:bold; color:#0c4a6e;">' + escHtml(sup.n) + '</div>'
                + '  <div style="font-size:10px; color:#334155;">' + escHtml([sup.ct, sup.st, sup.g ? ('GST:' + sup.g) : '', sup.br ? ('Brk:' + sup.br) : ''].filter(Boolean).join(' • ')) + '</div>'
                + '  <div style="font-size:10.5px; color:#0369a1; font-weight:600;"><i class="fas fa-phone-alt"></i> ' + escHtml(phList) + '</div>'
                + '</div>'
                + '<div style="display:flex; gap:4px; align-items:center;">'
                + (sup.p ? '<a href="tel:+91' + escHtml(sup.p) + '" style="background:#16a34a; color:#fff; text-decoration:none; padding:4px 7px; border-radius:5px; font-size:10px; font-weight:bold;"><i class="fas fa-phone"></i> Call</a>' : '')
                + '<button type="button" onclick="window.sendSupplierReminderFromReport(\'' + tab + '\')" style="background:#059669; color:#fff; border:none; padding:4px 7px; border-radius:5px; font-size:10px; font-weight:bold; cursor:pointer;"><i class="fab fa-whatsapp"></i> Reminder</button>'
                + '<button type="button" onclick="window.openAssignWorkModal({refType:\'' + tab + '\', refId:\'ALL\', partyCode:\'' + safePartyArg + '\', partyName:\'' + safePartyArg + '\', partyPhone:\'' + escHtml(sup.p || '') + '\', partyGroup:\'' + escHtml(sup.grp || 'SUPPLIER') + '\', refSummary:\'' + filtered.length + ' entries in ' + tab + '\'})" style="background:#be185d; color:#fff; border:none; padding:4px 7px; border-radius:5px; font-size:10px; font-weight:bold; cursor:pointer;">+ Work</button>'
                + '</div></div>';
        } else {
            masterSlot.innerHTML = '';
        }
    }

    function calcMillRecDays(r) {
        if (!r || !r.dt || !r.ddt) return null;
        var d1 = Date.parse(r.ddt), d2 = Date.parse(r.dt);
        if (isNaN(d1) || isNaN(d2)) return null;
        return Math.max(0, Math.round((d2 - d1) / 86400000));
    }
    function isPurPcsRow(r) {
        if (!r) return false;
        var u = String(r.un || '').trim().toUpperCase();
        if (u === 'PCS' || u === 'PC') return true;
        if (u === 'MTS' || u === 'MTR' || u.indexOf('KG') === 0) return false;
        var pcs = Number(r.pcs) || 0, mts = Number(r.mts) || 0, rt = Number(r.rt) || 0, amt = Number(r.amt) || 0;
        return (pcs > 0 && mts > 0 && rt > 0 && amt > 0 && Math.abs((rt * pcs) - amt) < Math.abs((rt * mts) - amt));
    }

    // Compute Tallied Grand Totals for bottom row ONLY (no blue top box)
    var tot = { wmts: 0, wpcs: 0, ppcs: 0, pmts: 0, bamt: 0, rpcs: 0, rmts: 0, jamt: 0, sps: 0, rps: 0, bp: 0, netBp: 0, sec: 0, pcs: 0, mts: 0, amt: 0, pcsAmt: 0, pcsQty: 0, mtsAmt: 0, mtsQty: 0, daysSum: 0, daysCnt: 0, maxDays: 0, recDaysSum: 0, recDaysCnt: 0 };
    var nowMs = Date.now();
    var allPartiesSet = new Set();
    filtered.forEach(function (r) {
        if (r[partyField]) allPartiesSet.add(String(r[partyField]).trim().toUpperCase());
        tot.wmts += Number(r.wmts) || 0;
        tot.wpcs += Number(r.wpcs) || 0;
        tot.ppcs += Number(r.ppcs) || 0;
        tot.pmts += Number(r.pmts) || 0;
        tot.bamt += Number(r.bamt) || 0;
        tot.rpcs += Number(r.rpcs) || 0;
        tot.rmts += Number(r.rmts) || 0;
        tot.jamt += Number(r.jamt) || 0;
        tot.pcs += Number(r.pcs) || 0;
        tot.mts += Number(r.mts) || 0;
        tot.amt += Number(r.amt) || 0;
        if (isPur) {
            if (isPurPcsRow(r)) { tot.pcsAmt += Number(r.amt) || 0; tot.pcsQty += Number(r.pcs) || 0; }
            else { tot.mtsAmt += Number(r.amt) || 0; tot.mtsQty += Number(r.mts) || 0; }
        }
        var sps = Number(r.sps) || 0;
        var rps = Number(r.rps) || 0;
        var sec = Number(r.sec) || 0;
        tot.sps += sps;
        tot.rps += rps;
        tot.bp += Number(r.bp) || 0;
        tot.sec += sec;
        var net = sps - rps - sec;
        if (net > 0) tot.netBp += net;
        if (r.dt) {
            var ds = Math.max(0, Math.floor((nowMs - Date.parse(r.dt)) / 86400000));
            if (!isNaN(ds)) {
                tot.daysSum += ds;
                tot.daysCnt++;
                if (ds > tot.maxDays) tot.maxDays = ds;
            }
        }
        if (tab === 'm_rec') {
            var rd = calcMillRecDays(r);
            if (rd !== null) {
                tot.recDaysSum += rd;
                tot.recDaysCnt++;
            }
        }
    });

    // QUALITY-WISE AGGREGATION MODE (Grouped Summary + Expandable Detail Rows, or Summary Only)
    if (window._mjQualityWise) {
        var qMap = new Map();
        filtered.forEach(function (r) {
            var qName = String(r.ql || 'UNKNOWN').trim();
            var qKey = qName.toUpperCase();
            if (!qMap.has(qKey)) {
                qMap.set(qKey, { ql: qName, key: qKey, cnt: 0, parties: new Set(), rows: [], wmts: 0, wpcs: 0, ppcs: 0, pmts: 0, bamt: 0, rpcs: 0, rmts: 0, jamt: 0, sps: 0, rps: 0, bp: 0, sec: 0, pcs: 0, mts: 0, amt: 0, pcsAmt: 0, pcsQty: 0, mtsAmt: 0, mtsQty: 0, maxDays: 0, recDaysSum: 0, recDaysCnt: 0 });
            }
            var g = qMap.get(qKey);
            g.cnt++;
            g.rows.push(r);
            if (r[partyField]) g.parties.add(String(r[partyField]).trim());
            g.wmts += Number(r.wmts) || 0;
            g.wpcs += Number(r.wpcs) || 0;
            g.ppcs += Number(r.ppcs) || 0;
            g.pmts += Number(r.pmts) || 0;
            g.bamt += Number(r.bamt) || 0;
            g.rpcs += Number(r.rpcs) || 0;
            g.rmts += Number(r.rmts) || 0;
            g.jamt += Number(r.jamt) || 0;
            g.sps += Number(r.sps) || 0;
            g.rps += Number(r.rps) || 0;
            g.bp += Number(r.bp) || 0;
            g.sec += Number(r.sec) || 0;
            g.pcs += Number(r.pcs) || 0;
            g.mts += Number(r.mts) || 0;
            g.amt += Number(r.amt) || 0;
            if (isPur) {
                if (isPurPcsRow(r)) { g.pcsAmt += Number(r.amt) || 0; g.pcsQty += Number(r.pcs) || 0; }
                else { g.mtsAmt += Number(r.amt) || 0; g.mtsQty += Number(r.mts) || 0; }
            }
            if (r.dt) {
                var rDs = Math.max(0, Math.floor((nowMs - Date.parse(r.dt)) / 86400000));
                if (!isNaN(rDs) && rDs > g.maxDays) g.maxDays = rDs;
            }
            if (tab === 'm_rec') {
                var rRecD = calcMillRecDays(r);
                if (rRecD !== null) {
                    g.recDaysSum += rRecD;
                    g.recDaysCnt++;
                }
            }
        });
        var qList = Array.from(qMap.values()).sort(function (a, b) {
            if (tab === 'm_pend') return b.pmts - a.pmts;
            if (tab === 'm_rec') return b.rmts - a.rmts;
            if (isPur) return b.bamt - a.bamt || b.mts - a.mts;
            return b.bp - a.bp || b.sps - a.sps;
        });

        var showMultiMillsCol = allPartiesSet.size > 1;
        var qCols = (tab === 'm_pend') ? [
            { k: 'ql', l: 'QUALITY', a: 'l' }
        ].concat(showMultiMillsCol ? [{ k: 'pc', l: 'MILLS', a: 'r' }] : []).concat([
            { k: 'wmts', l: 'DIS.MTS', a: 'r' }, { k: 'ppcs', l: 'PIC', a: 'r' }, { k: 'pmts', l: 'PEND.M', a: 'r' },
            { k: 'days', l: 'MAX DAYS', a: 'r' }, { k: 'rt', l: 'AVG RT', a: 'r' }, { k: 'bamt', l: 'BAL AMT', a: 'r' }
        ]) : (tab === 'm_rec') ? [
            { k: 'ql', l: 'QUALITY', a: 'l' }
        ].concat(showMultiMillsCol ? [{ k: 'pc', l: 'MILLS', a: 'r' }] : []).concat([
            { k: 'wpcs', l: 'DES P', a: 'r' }, { k: 'wmts', l: 'DES MTS', a: 'r' }, { k: 'rpcs', l: 'REC P', a: 'r' },
            { k: 'rmts', l: 'REC MTS', a: 'r' }, { k: 'sh', l: 'SHORT%', a: 'r' }, { k: 'rec_days', l: 'AVG DAYS', a: 'r' }, { k: 'mrt', l: 'JOB RT', a: 'r' }
        ]) : isPur ? [
            { k: 'ql', l: 'QUALITY', a: 'l' }, { k: 'cnt', l: 'BILLS', a: 'r' }, { k: 'pc', l: 'PARTIES', a: 'r' },
            { k: 'pcs', l: 'PCS', a: 'r' }, { k: 'mts', l: 'MTRS', a: 'r' }, { k: 'prt', l: 'AVG RT', a: 'r' },
            { k: 'bamt', l: 'BILL AMT', a: 'r' }
        ] : [
            { k: 'ql', l: 'ITEM NAME', a: 'l' }, { k: 'cnt', l: 'CHAL', a: 'r' }, { k: 'pc', l: 'PARTIES', a: 'r' },
            { k: 'sps', l: 'PCS', a: 'r' }, { k: 'rps', l: 'REC PC', a: 'r' }, { k: 'bp', l: 'PEND', a: 'r' }, { k: 'sec', l: 'SEC+LO', a: 'r' }
        ];
        var fmtQDt = (window.DS_PDF_REPORT_SPEC && typeof window.DS_PDF_REPORT_SPEC.fmtPdfDateShort === 'function')
            ? window.DS_PDF_REPORT_SPEC.fmtPdfDateShort
            : function (s) { if (!s || s.length < 10) return s || ''; return s.slice(8, 10) + '-' + s.slice(5, 7) + '-' + s.slice(2, 4); };

        window._repMultiWorkItems = [];
        window._repMultiWorkSelected = new Set();
        var qHtml = '<div id="erpReportPrintWrapper" style="font-family:\'Segoe UI\', Tahoma, Geneva, Verdana, sans-serif; font-size:10px; color:#1e293b; width:100%;"><div style="overflow-x:auto; border:1px solid #cbd5e1; border-radius:6px; background:#fff;">'
            + '<table style="min-width:100%; width:max-content; border-collapse:collapse; font-size:10px; white-space:nowrap;">'
            + '<thead><tr style="background:#f1f5f9; color:#334155; border-bottom:1.5px solid #cbd5e1; position:sticky; top:0; z-index:2;">'
            + qCols.map(function (c) { return '<th style="padding:5px 6px; border-right:1px solid #e2e8f0; text-align:' + (c.a === 'r' ? 'right' : 'left') + ';">' + c.l + '</th>'; }).join('')
            + '<th style="padding:5px 6px; text-align:center; background:#fff1f2; color:#be185d;"><label style="display:inline-flex;align-items:center;gap:3px;cursor:pointer;"><input type="checkbox" onchange="window._toggleAllReportWorkRows(this.checked)"> WORK</label></th></tr></thead><tbody>';

        var detailCount = 0;
        var MAX_DETAIL_ROWS = 500;
        qList.forEach(function (g, idx) {
            var safeQl = escHtml(g.ql).replace(/'/g, '&#39;');
            var safeKey = escHtml(g.key).replace(/'/g, '&#39;');
            var isExpanded = window._mjQualitySummaryOnly
                ? Boolean(window._mjExpandedInSummary && window._mjExpandedInSummary[g.key])
                : !(window._mjCollapsedQuals && window._mjCollapsedQuals[g.key]);
            var grpBg = (window._mjQualitySummaryOnly && !isExpanded) ? (idx % 2 === 0 ? '#fff' : '#f8fafc') : '#fdf2f8';
            qHtml += '<tr style="border-bottom:1px solid #e2e8f0; background:' + grpBg + '; font-weight:bold;">';
            qCols.forEach(function (c) {
                var v = '';
                if (c.k === 'ql') {
                    var icon = isExpanded ? '▼ ' : '▶ ';
                    v = '<span onclick="window.toggleMjQualCollapse(\'' + safeKey + '\')" style="color:#be185d; font-weight:bold; cursor:pointer;">' + icon + escHtml(g.ql) + '</span>';
                } else if (c.k === 'cnt') v = g.cnt;
                else if (c.k === 'pc') v = g.parties.size;
                else if (c.k === 'days') v = g.maxDays || 0;
                else if (c.k === 'rec_days') v = g.recDaysCnt > 0 ? Math.round(g.recDaysSum / g.recDaysCnt) : '-';
                else if (c.k === 'rt') v = (g.pmts > 0 ? (g.bamt / g.pmts) : 0).toFixed(2);
                else if (c.k === 'prt') {
                    v = (g.pcsAmt >= g.mtsAmt && g.pcsQty > 0)
                        ? (g.pcsAmt / g.pcsQty).toFixed(2)
                        : (g.mts > 0 ? (g.amt / g.mts) : (g.pcs > 0 ? (g.amt / g.pcs) : 0)).toFixed(2);
                } else if (c.k === 'mrt') v = (g.rmts > 0 ? (g.jamt / g.rmts) : 0).toFixed(2);
                else if (c.k === 'sh') v = (g.wmts > 0 ? (((g.wmts - g.rmts) / g.wmts) * 100) : 0).toFixed(2) + '%';
                else if (['ppcs', 'wpcs', 'rpcs', 'sps', 'pcs'].indexOf(c.k) !== -1) v = Math.round(g[c.k]).toLocaleString('en-IN');
                else v = Number(g[c.k] || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
                qHtml += '<td style="padding:4px 6px; border-right:1px solid #f1f5f9; text-align:' + (c.a === 'r' ? 'right' : 'left') + ';">' + v + '</td>';
            });
            var qWIdx = window._repMultiWorkItems.push({ refType: tab, refId: 'QUALITY', partyCode: String(g.ql || ''), partyName: String(window._mjSelectedParty || g.ql || ''), partyGroup: 'QUALITY', refSummary: String(g.ql || '') + ' | ' + g.cnt + ' challans' }) - 1;
            qHtml += '<td style="padding:4px 6px; text-align:center; white-space:nowrap;"><input type="checkbox" class="rep-work-chk" data-widx="' + qWIdx + '" onchange="window._onReportWorkCheckChange()" style="vertical-align:middle;margin-right:3px;cursor:pointer;"><button type="button" onclick="window._openReportWorkAt(' + qWIdx + ')" style="background:#fff1f2; border:1px solid #fecdd3; color:#be185d; padding:1px 5px; border-radius:4px; font-size:9px; font-weight:bold; cursor:pointer;">+Work</button></td></tr>';

            if (isExpanded && detailCount < MAX_DETAIL_ROWS) {
                g.rows.forEach(function (r) {
                    if (detailCount >= MAX_DETAIL_ROWS) return;
                    detailCount++;
                    var pNm = String(r[partyField] || '');
                    var chRef = r.chal || r.gp || r.bill || '';
                    qHtml += '<tr style="border-bottom:1px solid #f1f5f9; background:#fff; color:#334155;">';
                    qCols.forEach(function (c) {
                        var dv = '';
                        if (c.k === 'ql') {
                            dv = '<span style="padding-left:10px; color:#475569;">• ' + escHtml(fmtQDt(r.dt)) + ' Ch#' + escHtml(chRef) + (r.lot ? (' L:' + escHtml(r.lot)) : '') + '</span>';
                        } else if (c.k === 'cnt') dv = escHtml(chRef);
                        else if (c.k === 'pc') dv = '<span onclick="window.selectMjParty(\'' + escHtml(pNm).replace(/'/g, '&#39;') + '\')" style="color:#0369a1; cursor:pointer;">' + escHtml(pNm) + '</span>';
                        else if (c.k === 'days') dv = r.dt ? Math.max(0, Math.floor((nowMs - Date.parse(r.dt)) / 86400000)) : 0;
                        else if (c.k === 'rec_days') { var rrd = calcMillRecDays(r); dv = (rrd !== null ? rrd : '-'); }
                        else if (c.k === 'rt') dv = (Number(r.pret) || 0).toFixed(2);
                        else if (c.k === 'prt') dv = (Number(r.rt) || 0).toFixed(2);
                        else if (c.k === 'mrt') dv = (Number(r.mrt) || 0).toFixed(2);
                        else if (c.k === 'sh') dv = (Number(r.sht) || 0).toFixed(2) + '%';
                        else if (['ppcs', 'wpcs', 'rpcs', 'sps', 'pcs'].indexOf(c.k) !== -1) dv = Math.round(Number(r[c.k]) || 0).toLocaleString('en-IN');
                        else dv = Number(r[c.k] || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
                        qHtml += '<td style="padding:3px 6px; border-right:1px solid #f1f5f9; text-align:' + (c.a === 'r' ? 'right' : 'left') + ';">' + dv + '</td>';
                    });
                    var sumD = isMill ? ('Challan ' + chRef + ' | ' + g.ql + ' | Pend ' + (r.ppcs || r.rpcs || 0)) : ('Challan ' + chRef + ' | ' + g.ql + ' | Pend ' + (r.bp || 0));
                    var qDetWIdx = window._repMultiWorkItems.push({ refType: tab, refId: String(chRef || ''), partyCode: pNm, partyName: pNm, partyGroup: (isMill ? 'MILL' : 'JOBWORK'), refSummary: sumD }) - 1;
                    qHtml += '<td style="padding:3px 6px; text-align:center; white-space:nowrap;"><input type="checkbox" class="rep-work-chk" data-widx="' + qDetWIdx + '" onchange="window._onReportWorkCheckChange()" style="vertical-align:middle;margin-right:3px;cursor:pointer;"><button type="button" onclick="window._openReportWorkAt(' + qDetWIdx + ')" style="background:#f8fafc; border:1px solid #cbd5e1; color:#be185d; padding:1px 4px; border-radius:4px; font-size:8.5px; cursor:pointer;">+W</button></td></tr>';
                });
            }
        });
        if (!qList.length) qHtml += '<tr><td colspan="' + (qCols.length + 1) + '" style="padding:20px; text-align:center; color:#64748b;">No matching records found.</td></tr>';

        qHtml += '</tbody><tfoot><tr style="background:#dbeafe; font-weight:bold; border-top:2px solid #93c5fd; color:#1e3a8a; position:sticky; bottom:0;">';
        qCols.forEach(function (c, i) {
            var fv = '';
            if (i === 0) fv = 'GRAND TOTAL (' + qList.length + ' Qualities)';
            else if (c.k === 'cnt') fv = filtered.length.toLocaleString('en-IN');
            else if (c.k === 'days') fv = tot.maxDays || 0;
            else if (c.k === 'rec_days') fv = tot.recDaysCnt > 0 ? Math.round(tot.recDaysSum / tot.recDaysCnt) : '-';
            else if (c.k === 'rt') fv = (tot.pmts > 0 ? (tot.bamt / tot.pmts) : 0).toFixed(2);
            else if (c.k === 'prt') {
                fv = (tot.pcsAmt >= tot.mtsAmt && tot.pcsQty > 0)
                    ? (tot.pcsAmt / tot.pcsQty).toFixed(2)
                    : (tot.mts > 0 ? (tot.amt / tot.mts) : (tot.pcs > 0 ? (tot.amt / tot.pcs) : 0)).toFixed(2);
            } else if (c.k === 'mrt') fv = (tot.rmts > 0 ? (tot.jamt / tot.rmts) : 0).toFixed(2);
            else if (c.k === 'sh') fv = (tot.wmts > 0 ? (((tot.wmts - tot.rmts) / tot.wmts) * 100) : 0).toFixed(2) + '%';
            else if (['ppcs', 'wpcs', 'rpcs', 'sps', 'pcs'].indexOf(c.k) !== -1) fv = Math.round(tot[c.k] || 0).toLocaleString('en-IN');
            else if (tot[c.k] !== undefined) fv = Number(tot[c.k] || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
            qHtml += '<td style="padding:5px 6px; border-right:1px solid #bfdbfe; text-align:' + (c.a === 'r' ? 'right' : 'left') + ';">' + fv + '</td>';
        });
        qHtml += '<td></td></tr></tfoot></table></div></div>';
        tblSlot.innerHTML = qHtml;
        return;
    }

    var visCols = window.getMjVisibleCols(tab).filter(function (c) { return c.on; });
    var fmtDt = (window.DS_PDF_REPORT_SPEC && typeof window.DS_PDF_REPORT_SPEC.fmtPdfDateShort === 'function')
        ? window.DS_PDF_REPORT_SPEC.fmtPdfDateShort
        : function (s) { if (!s || s.length < 10) return s || ''; return s.slice(8, 10) + '-' + s.slice(5, 7) + '-' + s.slice(2, 4); };
    var MAX_RENDER = 400;
    var slice = filtered.slice(0, MAX_RENDER);

    window._repMultiWorkItems = [];
    window._repMultiWorkSelected = new Set();
    var html = '<div id="erpReportPrintWrapper" style="font-family:\'Segoe UI\', Tahoma, Geneva, Verdana, sans-serif; font-size:10px; color:#1e293b; width:100%;"><div style="overflow-x:auto; border:1px solid #cbd5e1; border-radius:6px; background:#fff;">'
        + '<table style="min-width:100%; width:max-content; border-collapse:collapse; font-size:10px; white-space:nowrap;">'
        + '<thead><tr style="background:#f1f5f9; color:#334155; border-bottom:1.5px solid #cbd5e1; position:sticky; top:0; z-index:2;">'
        + visCols.map(function (c) {
            return '<th style="padding:5px 6px; border-right:1px solid #e2e8f0; text-align:' + (c.a === 'r' ? 'right' : 'left') + ';">' + escHtml(c.l) + '</th>';
        }).join('')
        + '<th style="padding:5px 6px; text-align:center; background:#fff1f2; color:#be185d;"><label style="display:inline-flex;align-items:center;gap:3px;cursor:pointer;"><input type="checkbox" onchange="window._toggleAllReportWorkRows(this.checked)"> WORK</label></th></tr></thead><tbody>';

    slice.forEach(function (r, idx) {
        var rowBg = idx % 2 === 0 ? '#fff' : '#f8fafc';
        var pName = String(r[partyField] || '');
        var supRec = d.supMap[pName.toUpperCase()] || {};
        var refCode = r.chal || r.gp || r.bill || '';
        var summaryStr = isMill
            ? ('Challan ' + refCode + ' | ' + (r.ql || '') + ' | Pend ' + (r.ppcs || r.rpcs || 0) + ' pc / ' + (r.pmts || r.rmts || 0) + ' m')
            : (isPur
                ? ('Bill ' + refCode + ' | ' + (r.ql || '') + ' | ' + (r.pcs || 0) + ' pc / ' + (r.mts || 0) + ' m | ₹' + (r.bamt || 0))
                : ('Challan ' + refCode + ' | ' + (r.ql || '') + ' | Pend ' + (r.bp || 0) + ' pc (Send ' + (r.sps || 0) + ')'));

        html += '<tr style="border-bottom:1px solid #f1f5f9; background:' + rowBg + ';">';
        visCols.forEach(function (c) {
            var val = '';
            if (c.k === 'dt') val = fmtDt(r.dt);
            else if (c.k === 'days') val = r.dt ? Math.max(0, Math.floor((nowMs - Date.parse(r.dt)) / 86400000)) : 0;
            else if (c.k === 'rec_days') { var rdn = calcMillRecDays(r); val = (rdn !== null ? rdn : '-'); }
            else if (isPur && c.k === 'rt') {
                var rVal = Number(r.rt);
                if (!isNaN(rVal) && rVal > 0 && isPurPcsRow(r) && r.pcs > 0) {
                    val = (Number(r.amt) > 0 ? (Number(r.amt) / Number(r.pcs)) : rVal).toFixed(2);
                } else {
                    val = isNaN(rVal) ? '' : rVal.toFixed(2);
                }
            }
            else if (['wmts', 'pmts', 'pret', 'bamt', 'rmts', 'mrt', 'sht', 'jamt', 'sec', 'sm', 'rm', 'mts', 'rt', 'amt'].indexOf(c.k) !== -1) {
                var num = Number(r[c.k]);
                val = isNaN(num) ? '' : num.toFixed(2);
            } else if (c.k === 'party' || c.k === 'mill') {
                val = '<span onclick="window.selectMjParty(\'' + escHtml(pName).replace(/'/g, '&#39;') + '\')" style="color:#0369a1; font-weight:600; cursor:pointer;">' + escHtml(pName) + '</span>';
            } else {
                val = escHtml(r[c.k] !== undefined ? String(r[c.k]) : '');
            }
            html += '<td style="padding:4px 6px; border-right:1px solid #f1f5f9; text-align:' + (c.a === 'r' ? 'right' : 'left') + ';">' + val + '</td>';
        });
        var mjWIdx = window._repMultiWorkItems.push({ refType: tab, refId: String(refCode || ''), partyCode: pName, partyName: pName, partyPhone: String(supRec.p || ''), partyGroup: String(supRec.grp || (isMill ? 'MILL' : (isPur ? 'SUPPLIER' : 'JOBWORK'))), refSummary: summaryStr }) - 1;
        html += '<td style="padding:4px 6px; text-align:center; white-space:nowrap;"><input type="checkbox" class="rep-work-chk" data-widx="' + mjWIdx + '" onchange="window._onReportWorkCheckChange()" style="vertical-align:middle;margin-right:3px;cursor:pointer;"><button type="button" onclick="window._openReportWorkAt(' + mjWIdx + ')" style="background:#fff1f2; border:1px solid #fecdd3; color:#be185d; padding:1px 5px; border-radius:4px; font-size:9px; font-weight:bold; cursor:pointer;">+Work</button></td>';
        html += '</tr>';
    });

    if (filtered.length > MAX_RENDER) {
        html += '<tr><td colspan="' + (visCols.length + 1) + '" style="padding:8px; text-align:center; background:#fefce8; color:#854d0e; font-size:10.5px;">Showing first ' + MAX_RENDER + ' of ' + filtered.length + ' rows (Grand Total at bottom includes all ' + filtered.length + ' rows). Type Mill/Party or Search to filter.</td></tr>';
    }
    if (filtered.length === 0) {
        html += '<tr><td colspan="' + (visCols.length + 1) + '" style="padding:20px; text-align:center; color:#64748b;">No matching records found.</td></tr>';
    }

    html += '</tbody><tfoot><tr style="background:#dbeafe; font-weight:bold; border-top:2px solid #93c5fd; color:#1e3a8a; position:sticky; bottom:0;">';
    visCols.forEach(function (c, i) {
        var fVal = '';
        if (i === 0) fVal = 'GRAND TOTAL (' + filtered.length + ')';
        else if (['wmts', 'ppcs', 'pmts', 'bamt', 'wpcs', 'rpcs', 'rmts', 'jamt', 'sps', 'rps', 'bp', 'sec', 'pcs', 'mts', 'amt'].indexOf(c.k) !== -1) {
            var tv = tot[c.k] || 0;
            fVal = (c.k === 'ppcs' || c.k === 'wpcs' || c.k === 'rpcs' || c.k === 'sps' || c.k === 'pcs')
                ? Math.round(tv).toLocaleString('en-IN')
                : tv.toLocaleString('en-IN', { maximumFractionDigits: 2 });
        } else if (c.k === 'rt' && isPur) {
            fVal = (tot.pcsAmt >= tot.mtsAmt && tot.pcsQty > 0)
                ? (tot.pcsAmt / tot.pcsQty).toFixed(2)
                : (tot.mts > 0 ? (tot.amt / tot.mts) : (tot.pcs > 0 ? (tot.amt / tot.pcs) : 0)).toFixed(2);
        } else if (c.k === 'pret' && tab === 'm_pend') {
            fVal = (tot.pmts > 0 ? (tot.bamt / tot.pmts) : 0).toFixed(2);
        } else if (c.k === 'days' && tab === 'm_pend') {
            fVal = tot.daysCnt > 0 ? Math.round(tot.daysSum / tot.daysCnt) : '';
        } else if (c.k === 'rec_days' && tab === 'm_rec') {
            fVal = tot.recDaysCnt > 0 ? Math.round(tot.recDaysSum / tot.recDaysCnt) : '-';
        } else if (c.k === 'mrt' && tab === 'm_rec') {
            fVal = (tot.rmts > 0 ? (tot.jamt / tot.rmts) : 0).toFixed(2);
        } else if (c.k === 'sht' && tab === 'm_rec') {
            fVal = (tot.wmts > 0 ? (((tot.wmts - tot.rmts) / tot.wmts) * 100) : 0).toFixed(2) + '%';
        }
        html += '<td style="padding:5px 6px; border-right:1px solid #bfdbfe; text-align:' + (c.a === 'r' ? 'right' : 'left') + ';">' + fVal + '</td>';
    });
    html += '<td></td></tr></tfoot></table></div></div>';
    tblSlot.innerHTML = html;
};

// Phase 2-ready Supplier Reminder Hook (WhatsApp / 11za)
window.sendSupplierReminderFromReport = function (tab, overridePhone) {
    if (!window.hasCRMAccess || !window.hasCRMAccess()) return;
    var d = window._mjData;
    var pName = (window._mjSelectedParty || (window._currentReportingCustomer && window._currentReportingCustomer.n) || '').trim();
    if (!pName || !d) return;
    var phInfo = window.getPartyAllMasterPhones(pName);
    var phone10 = overridePhone ? String(overridePhone).replace(/\D/g, '').slice(-10) : (phInfo.phones[0] || '');
    var rows = (window._mjLastFiltered || []).slice(0, 12);
    var lines = rows.map(function (r) {
        if (tab === 'm_pend') return '• Ch#' + r.chal + ' (' + r.dt + '): ' + r.ql + ' — Pend ' + r.ppcs + ' pc / ' + r.pmts + ' m';
        if (tab === 'm_rec') return '• Ch#' + r.gp + ' (' + r.dt + '): ' + r.ql + ' — Rec ' + r.rpcs + ' pc / ' + r.rmts + ' m';
        if (tab === 'g_pur' || tab === 'f_pur') return '• Bill#' + r.bill + ' (' + r.dt + '): ' + r.ql + ' — ' + r.pcs + ' pc / ' + r.mts + ' m (₹' + r.bamt + ')';
        return '• Ch#' + r.chal + ' (' + r.dt + '): ' + r.ql + ' — Pend ' + r.bp + ' pc (Sent ' + r.sps + ')';
    });
    var msg = '*DURGA SAREES — ' + (tab === 'g_pur' ? 'Grey Purchase' : (tab === 'f_pur' ? 'Finish Purchase' : (tab.indexOf('m_') === 0 ? 'Mill Follow-Up' : 'JobWork Follow-Up'))) + '*\n'
        + 'Dear *' + pName + '*,\nPlease update dispatch / status for:\n'
        + lines.join('\n')
        + (window._mjLastFiltered.length > 12 ? '\n...and ' + (window._mjLastFiltered.length - 12) + ' more entries.' : '')
        + '\n\nRegards,\nDurga Sarees, Surat';
    var edited = prompt('Send WhatsApp / Copy Reminder to ' + pName + (phone10 ? (' (+91' + phone10 + ')') : ' (No phone in MST)') + ':', msg);
    if (edited === null) return;
    var target = phone10 || ((phInfo.phones.length > 1)
        ? prompt('Master Numbers (Last Used First):\n' + phInfo.phones.map(function (p, i) { return (i + 1) + '. ' + p; }).join('\n') + '\nEnter number to send:', phInfo.phones[0])
        : prompt('Enter 10-digit WhatsApp number for ' + pName + ':', ''));
    if (target) {
        var clean = target.replace(/\D/g, '').slice(-10);
        if (clean.length === 10) {
            window.recordPartyLastUsedPhones(pName, [clean]);
            window.open('https://wa.me/91' + clean + '?text=' + encodeURIComponent(edited), '_blank');
            return;
        }
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(edited).catch(function () {
            try {
                var ta = document.createElement('textarea'); ta.value = edited; document.body.appendChild(ta);
                ta.select(); document.execCommand('copy'); document.body.removeChild(ta);
            } catch (e) { }
        });
    }
    alert('Reminder message copied to clipboard.');
};