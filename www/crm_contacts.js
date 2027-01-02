// ===================================================================
// 📱 100% AUTOMATIC REAL-TIME NATIVE CONTACT SYNC ENGINE (ADMIN ONLY)
// ===================================================================
window.CONTACTS_DB_NAME = 'ds_contacts_db';
window.CONTACTS_STORE_NAME = 'ds_native_contacts_store';
window._isSyncingContacts = false;
window._devicePhonebookIndexed = false;

window.openContactsIndexedDB = function () {
    return new Promise(function (resolve, reject) {
        if (typeof indexedDB === 'undefined') return reject(new Error('IndexedDB not supported'));
        var req = indexedDB.open(window.CONTACTS_DB_NAME, 1);
        req.onupgradeneeded = function (e) {
            var db = e.target.result;
            if (!db.objectStoreNames.contains(window.CONTACTS_STORE_NAME)) {
                var store = db.createObjectStore(window.CONTACTS_STORE_NAME, { keyPath: 'code' });
                store.createIndex('phone10', 'phone10', { unique: false });
            }
        };
        req.onsuccess = function (e) { resolve(e.target.result); };
        req.onerror = function (e) { reject(e.target.error); };
    });
};

window.getAllContactSyncRecords = async function () {
    try {
        var db = await window.openContactsIndexedDB();
        return new Promise(function (resolve) {
            var tx = db.transaction(window.CONTACTS_STORE_NAME, 'readonly');
            var store = tx.objectStore(window.CONTACTS_STORE_NAME);
            var req = store.getAll();
            req.onsuccess = function () {
                var map = new Map();
                (req.result || []).forEach(function (r) { if (r && r.code) map.set(r.code, r); });
                resolve(map);
            };
            req.onerror = function () { resolve(new Map()); };
        });
    } catch (e) {
        return new Map();
    }
};

window.saveContactSyncRecord = async function (record) {
    try {
        var db = await window.openContactsIndexedDB();
        return new Promise(function (resolve) {
            var tx = db.transaction(window.CONTACTS_STORE_NAME, 'readwrite');
            var store = tx.objectStore(window.CONTACTS_STORE_NAME);
            store.put(record);
            tx.oncomplete = function () { resolve(true); };
            tx.onerror = function () { resolve(false); };
        });
    } catch (e) {
        return false;
    }
};

window.saveContactSyncRecordsBatch = async function (records) {
    if (!records || !records.length) return true;
    try {
        var db = await window.openContactsIndexedDB();
        return new Promise(function (resolve) {
            var tx = db.transaction(window.CONTACTS_STORE_NAME, 'readwrite');
            var store = tx.objectStore(window.CONTACTS_STORE_NAME);
            records.forEach(function (r) { store.put(r); });
            tx.oncomplete = function () { resolve(true); };
            tx.onerror = function () { resolve(false); };
        });
    } catch (e) {
        return false;
    }
};

window.fetchAllDeviceContacts = async function (capContacts, fields) {
    if (!capContacts || typeof capContacts.getContacts !== 'function') return [];
    var res = await capContacts.getContacts({ fields: fields });
    return (res && Array.isArray(res.contacts)) ? res.contacts : [];
};

window.getExistingPersonalPhoneSet = async function (forceRefresh) {
    var cache = window._personalPhoneCache;
    if (!forceRefresh && cache && (Date.now() - cache.ts < 120000) && cache.set && window._lastPersonalScanMeta && window._lastPersonalScanMeta.ok) {
        return cache.set;
    }
    var personalSet = new Set();
    window._lastPersonalScanMeta = { ok: false, scanned: 0, personalCount: 0, err: '' };
    var capContacts = (window.Capacitor && window.Capacitor.Plugins && (window.Capacitor.Plugins.CapacitorContacts || window.Capacitor.Plugins.Contacts)) || window.CapacitorContacts || null;
    if (!capContacts || typeof capContacts.getContacts !== 'function') {
        window._lastPersonalScanMeta.err = 'Contacts plugin unavailable';
        return personalSet;
    }
    try {
        if (typeof capContacts.checkPermissions === 'function' && typeof capContacts.requestPermissions === 'function') {
            var perm = await capContacts.checkPermissions().catch(function () { return null; });
            if (!perm || perm.readContacts !== 'granted' || perm.writeContacts !== 'granted') {
                perm = await capContacts.requestPermissions({ permissions: ['readContacts', 'writeContacts'] }).catch(function () { return null; });
            }
            if (perm && perm.readContacts && perm.readContacts !== 'granted') {
                window._lastPersonalScanMeta.err = 'readContacts permission denied';
                return personalSet;
            }
        }
        var allContacts = await window.fetchAllDeviceContacts(capContacts, ['account', 'phoneNumbers']);
        window._lastPersonalScanMeta.scanned = allContacts.length;

        for (var i = 0; i < allContacts.length; i++) {
            var c = allContacts[i];
            if (!c) continue;
            var acctType = String((c.account && c.account.type) || '').trim().toLowerCase();
            if (acctType === 'com.durgasarees.catalog') continue;
            if (acctType && (acctType.indexOf('whatsapp') !== -1 || acctType.indexOf('telegram') !== -1 || acctType.indexOf('signal') !== -1 || acctType.indexOf('viber') !== -1 || acctType.indexOf('imo') !== -1 || acctType.indexOf('coreapps') !== -1 || acctType.indexOf('tachyon') !== -1)) {
                continue;
            }
            var phones = Array.isArray(c.phoneNumbers) ? c.phoneNumbers : [];
            for (var pi = 0; pi < phones.length; pi++) {
                var ph = phones[pi];
                var raw = (typeof ph === 'string') ? ph : (ph && (ph.number || ph.value) ? (ph.number || ph.value) : '');
                var p10 = String(raw || '').replace(/\D/g, '').slice(-10);
                if (p10.length === 10) personalSet.add(p10);
            }
        }
        window._lastPersonalScanMeta.ok = allContacts.length > 0;
        window._lastPersonalScanMeta.personalCount = personalSet.size;
        if (window._lastPersonalScanMeta.ok) {
            window._personalPhoneCache = { ts: Date.now(), set: personalSet };
        }
    } catch (e) {
        window._lastPersonalScanMeta.err = (e && e.message) ? e.message : String(e);
        console.warn('getExistingPersonalPhoneSet error:', e);
        if (typeof window.logAppError === 'function') {
            window.logAppError('ContactSync PersonalScan', window._lastPersonalScanMeta.err);
        }
    }
    return personalSet;
};

window.updateSyncPhoneButtonState = function (count, visibleCount) {
    var cleanBtn = document.getElementById('btnCleanGoogleErpContacts');
    if (cleanBtn) {
        cleanBtn.style.display = 'none';
    }
    var badge = document.getElementById('syncPhoneBadge');
    var btn = document.getElementById('btnSyncPhoneContacts');
    if (!badge || !btn) return;
    if (!window.isSuperAdmin || !(window.Capacitor && window.Capacitor.isNativePlatform())) {
        badge.style.display = 'none';
        return;
    }
    if (typeof count === 'number' && count === 0) {
        badge.innerText = '0';
        badge.style.display = 'inline-block';
        btn.style.borderColor = '#dc2626';
        btn.style.background = '#fef2f2';
        btn.style.color = '#b91c1c';
    } else if (typeof count === 'number' && count > 0 && visibleCount === 0) {
        badge.innerText = 'Hidden';
        badge.style.display = 'inline-block';
        btn.style.borderColor = '#d97706';
        btn.style.background = '#fffbeb';
        btn.style.color = '#92400e';
    } else {
        badge.style.display = 'none';
        btn.style.borderColor = '#cbd5e1';
        btn.style.background = '#f1f5f9';
        btn.style.color = '#0f172a';
    }
};

window.checkSuperAdminContactsStartup = async function (badgeOnly) {
    if (typeof window.updateSyncPhoneButtonState === 'function') window.updateSyncPhoneButtonState();
    if (!Boolean(window.isSuperAdmin && window.Capacitor && window.Capacitor.isNativePlatform())) return;
    var nativePlugin = (window.Capacitor.Plugins && window.Capacitor.Plugins.NativeContacts);
    if (!nativePlugin || typeof nativePlugin.getAccountContactCount !== 'function') return;
    try {
        var res = await nativePlugin.getAccountContactCount().catch(function () { return null; });
        if (!res) return;
        var cnt = (typeof res.count === 'number') ? res.count : -1;
        var vis = (typeof res.visibleCount === 'number') ? res.visibleCount : -1;
        window.updateSyncPhoneButtonState(cnt, vis);
        if (!badgeOnly && cnt === 0 && !window._promptedEmptyErpContactsThisSession && !window._isSyncingContacts) {
            window._promptedEmptyErpContactsThisSession = true;
            if (confirm("📱 ERP Phonebook Contacts Not Synced Yet (0 in Durga Sarees ERP)\n\nThis is why party names are not showing in your Phone Contacts or Receiving Call screen (Settings only shows the sync service placeholder until synced).\n\nSync ERP Contacts now? Numbers already saved in your personal phonebook will be skipped automatically.")) {
                await window.startAutomaticContactSync(true);
            }
        }
    } catch (e) { }
};

window.cleanOldGoogleErpContactsSafe = async function () {
    alert("🛡️ Contact Cleanup Disabled for Safety\n\nAndroid's deleteContactById deletes merged personal Google/Phone contacts if they share a phone number with an ERP contact.\n\nSync Phone now ONLY writes unsaved numbers into the separate 'Durga Sarees ERP' account and never deletes Google or local Phone contacts.");
    return;
};

window._disabledCleanOldGoogleErpContactsLegacy = async function () {
    if (!Boolean(window.isSuperAdmin && window.Capacitor && window.Capacitor.isNativePlatform())) {
        alert("Available on Android for Super Admin only.");
        return;
    }
    if (window._isSyncingContacts) {
        alert("Contact sync is currently running. Please wait for it to finish.");
        return;
    }
    var capContacts = (window.Capacitor && window.Capacitor.Plugins && (window.Capacitor.Plugins.CapacitorContacts || window.Capacitor.Plugins.Contacts)) || window.CapacitorContacts || null;
    if (!capContacts || typeof capContacts.getContacts !== 'function' || typeof capContacts.deleteContactById !== 'function') {
        alert("Contacts plugin not available on this build.");
        return;
    }

    var banner = document.getElementById('contactSyncBanner');
    var bannerText = document.getElementById('contactSyncText');
    var bannerCount = document.getElementById('contactSyncCount');

    try {
        if (typeof capContacts.checkPermissions === 'function' && typeof capContacts.requestPermissions === 'function') {
            var perm = await capContacts.checkPermissions().catch(function () { return null; });
            if (!perm || perm.readContacts !== 'granted' || perm.writeContacts !== 'granted') {
                perm = await capContacts.requestPermissions({ permissions: ['readContacts', 'writeContacts'] }).catch(function () { return null; });
            }
            if (!perm || perm.readContacts !== 'granted' || perm.writeContacts !== 'granted') {
                alert("Please grant Contacts Read & Write permission to clean old Google ERP contacts.");
                return;
            }
        }

        window._isSyncingContacts = true;
        if (banner) banner.style.display = 'flex';
        if (bannerText) bannerText.innerHTML = '<i class="fas fa-search fa-spin"></i> Loading ERP Directory to verify exact names...';
        if (bannerCount) bannerCount.innerText = 'Preparing...';

        var erpList = window._compiledCustomersList || [];
        if ((!erpList || erpList.length === 0) && typeof window.loadAccountingDirectoryData === 'function') {
            try {
                await window.loadAccountingDirectoryData(false);
                erpList = window._compiledCustomersList || [];
            } catch (le) { }
        }
        if (!erpList || erpList.length === 0) {
            window._isSyncingContacts = false;
            if (banner) banner.style.display = 'none';
            alert("Could not load ERP Directory to verify exact contact names. Please connect to the internet and try again.");
            return;
        }

        function matchesStrictErpName(rawName) {
            var s = String(rawName || '').trim();
            if (!s) return false;
            if (/^★\s*Agent:/i.test(s)) return true;
            if (/\(Ag:\s*[^)]+\)\s*$/i.test(s)) return true;
            if (/^[^\[\]]+\s*\[[^\[\]]{1,50}\]$/.test(s)) return true;
            return false;
        }

        function normExactErpKey(rawName) {
            return String(rawName || '')
                .toLowerCase()
                .replace(/^★\s*agent:\s*/i, 'agent:')
                .replace(/\(ag:\s*/gi, '(ag:')
                .replace(/[^a-z0-9\[\]\(\):]/g, '');
        }

        var exactErpNamesToPhones = new Map();
        var allErpPhones = new Set();
        erpList.forEach(function (c) {
            var isAg = Boolean(c.role === 'agent' || c.isAgent || c.atype === '12');
            var pStation = String(c.ct || c.station || '').trim();
            var pAgent = String(c.ag || c.agent || '').trim();
            var rawPhones = Array.isArray(c.cleanPhones) && c.cleanPhones.length ? c.cleanPhones : (c.p ? [c.p] : []);
            var cleanList = [];
            rawPhones.forEach(function (ph) {
                var p10 = String(ph || '').replace(/\D/g, '').slice(-10);
                if (p10.length === 10 && cleanList.indexOf(p10) === -1) {
                    cleanList.push(p10);
                    allErpPhones.add(p10);
                }
            });
            if (cleanList.length === 0) return;

            var nameCandidates = [];
            [c.n, c.name, c.firm, c.c].forEach(function (nm) {
                var s = String(nm || '').trim();
                if (s && nameCandidates.indexOf(s) === -1) nameCandidates.push(s);
            });

            nameCandidates.forEach(function (pName) {
                var fmtVariants = [
                    (isAg ? '★ Agent: ' : '') + pName + (pStation ? ' [' + pStation + ']' : '') + (pAgent && !isAg ? ' (Ag: ' + pAgent + ')' : ''),
                    pName + (pStation ? ' [' + pStation + ']' : ''),
                    (isAg ? '★ Agent: ' : '') + pName + (pAgent && !isAg ? ' (Ag: ' + pAgent + ')' : ''),
                    (isAg ? '★ Agent: ' + pName + (pStation ? ' [' + pStation + ']' : '') : '')
                ];
                fmtVariants.forEach(function (fmt) {
                    if (!fmt || !matchesStrictErpName(fmt)) return;
                    var key = normExactErpKey(fmt);
                    var set = exactErpNamesToPhones.get(key);
                    if (!set) {
                        set = new Set();
                        exactErpNamesToPhones.set(key, set);
                    }
                    cleanList.forEach(function (p10) { set.add(p10); });
                });
            });
        });

        if (bannerText) bannerText.innerHTML = '<i class="fas fa-search fa-spin"></i> Matching exact Google &amp; Phone ERP names...';
        if (bannerCount) bannerCount.innerText = 'Scanning...';

        var erpGroupIdSet = new Set();
        if (typeof capContacts.getGroups === 'function') {
            try {
                var grpRes = await capContacts.getGroups();
                var grpArr = (grpRes && Array.isArray(grpRes.groups)) ? grpRes.groups : [];
                grpArr.forEach(function (g) {
                    if (g && g.id !== undefined && String(g.name || '').trim().toLowerCase() === 'durga sarees erp') {
                        erpGroupIdSet.add(String(g.id));
                    }
                });
            } catch (ge) { }
        }

        var fieldsToRead = ['id', 'account', 'phoneNumbers', 'fullName', 'displayName', 'groupIds', 'emailAddresses', 'postalAddresses', 'note'];
        var allContacts = await window.fetchAllDeviceContacts(capContacts, fieldsToRead);

        var safeToDelete = [];
        var personalPhones = new Set();
        var acctStats = {};
        var targetAcctStats = {};
        var skippedUnmatchedOrMeta = 0;
        var skipReasonStats = { noName: 0, noPhone: 0, phoneMiss: 0, meta: 0 };
        var unmatchedErpSamples = [];
        var phoneStorageSamples = [];

        for (var i = 0; i < allContacts.length; i++) {
            var c = allContacts[i];
            if (!c || !c.id) continue;
            var acctType = String((c.account && c.account.type) || 'local').trim().toLowerCase() || 'local';
            acctStats[acctType] = (acctStats[acctType] || 0) + 1;
            if (
                acctType === 'com.durgasarees.catalog' ||
                /whatsapp|telegram|signal|viber|imo|tachyon|coreapps|snapchat|facebook|instagram|durgasarees/i.test(acctType)
            ) {
                continue;
            }

            var dispName = String(c.fullName || c.displayName || '').trim();
            var metaTags = [];
            if (Array.isArray(c.emailAddresses) && c.emailAddresses.length > 0) metaTags.push('email');
            if (Array.isArray(c.postalAddresses) && c.postalAddresses.length > 0) metaTags.push('addr');
            if (c.note && String(c.note).trim().length > 0) metaTags.push('note');
            var hasPersonalMeta = metaTags.length > 0;

            var cleanPhones = [];
            (Array.isArray(c.phoneNumbers) ? c.phoneNumbers : []).forEach(function (ph) {
                var raw = (typeof ph === 'string') ? ph : (ph && (ph.number || ph.value) ? (ph.number || ph.value) : '');
                var p10 = String(raw || '').replace(/\D/g, '').slice(-10);
                if (p10.length === 10 && cleanPhones.indexOf(p10) === -1) cleanPhones.push(p10);
            });

            var isStrictErp = matchesStrictErpName(dispName);
            var candKey = normExactErpKey(dispName);
            var expectedPhoneSet = isStrictErp ? exactErpNamesToPhones.get(candKey) : null;
            var phoneMatchesExact = Boolean(
                expectedPhoneSet &&
                cleanPhones.length > 0 &&
                cleanPhones.some(function (p10) { return expectedPhoneSet.has(p10); }) &&
                cleanPhones.every(function (p10) { return allErpPhones.has(p10); })
            );

            if (expectedPhoneSet && phoneMatchesExact && !hasPersonalMeta) {
                safeToDelete.push({ id: String(c.id), name: dispName, phones: cleanPhones, acct: acctType });
                targetAcctStats[acctType] = (targetAcctStats[acctType] || 0) + 1;
            } else {
                cleanPhones.forEach(function (p10) { personalPhones.add(p10); });
                if (isStrictErp) {
                    skippedUnmatchedOrMeta++;
                    var reasonTag = '';
                    if (!expectedPhoneSet) {
                        skipReasonStats.noName++;
                        reasonTag = 'noName';
                    } else if (hasPersonalMeta) {
                        skipReasonStats.meta++;
                        reasonTag = 'meta:' + metaTags.join('+');
                    } else if (cleanPhones.length === 0) {
                        skipReasonStats.noPhone++;
                        reasonTag = 'noPhone';
                    } else {
                        skipReasonStats.phoneMiss++;
                        reasonTag = 'phone:' + cleanPhones[0] + '!=exp:' + (Array.from(expectedPhoneSet)[0] || '');
                    }
                    if (unmatchedErpSamples.length < 4) {
                        unmatchedErpSamples.push(dispName + ' [' + acctType + '|' + reasonTag + ']');
                    }
                } else if ((acctType === 'local' || acctType === 'vnd.sec.contact.phone') && phoneStorageSamples.length < 4 && dispName) {
                    phoneStorageSamples.push(dispName + ' [' + acctType + ']');
                }
            }
        }

        var alsoPersonalCount = 0;
        var erpOnlyCount = 0;
        safeToDelete.forEach(function (cand) {
            if (cand.phones.some(function (p10) { return personalPhones.has(p10); })) alsoPersonalCount++;
            else erpOnlyCount++;
        });

        if (banner) banner.style.display = 'none';
        window._isSyncingContacts = false;

        var acctDiagStr = Object.keys(acctStats).map(function (k) { return k + ':' + acctStats[k]; }).join(', ');
        var targetAcctStr = Object.keys(targetAcctStats).map(function (k) { return k + ':' + targetAcctStats[k]; }).join(', ');
        var skipDetailStr = 'NoName:' + skipReasonStats.noName + ',PhoneMiss:' + skipReasonStats.phoneMiss + ',NoPhone:' + skipReasonStats.noPhone + ',Meta:' + skipReasonStats.meta;

        if (safeToDelete.length === 0) {
            if (typeof window.logAppError === 'function') {
                window.logAppError(
                    'ContactSync',
                    'Clean Scan 0 Matches | Scanned:' + allContacts.length +
                    ' | ExactMap:' + exactErpNamesToPhones.size +
                    ' | BracketSkipped:' + skippedUnmatchedOrMeta + ' [' + skipDetailStr + ']' +
                    ' | Accounts:[' + acctDiagStr + ']' +
                    (unmatchedErpSamples.length ? ' | Samples:' + unmatchedErpSamples.join('; ') : '') +
                    (phoneStorageSamples.length ? ' | PhoneLocal:' + phoneStorageSamples.join('; ') : '')
                );
            }
            if (typeof window.autoPushLogsToGit === 'function') {
                setTimeout(function () { window.autoPushLogsToGit(true); }, 2000);
            }
            alert(
                "ℹ️ No exact old Google/Phone ERP contacts matched for deletion.\n\n" +
                "• Total Phonebook Scanned: " + allContacts.length + "\n" +
                "• Bracket/Agent contacts NOT matching exact ERP list (Protected): " + skippedUnmatchedOrMeta +
                (unmatchedErpSamples.length ? "\n  (e.g. " + unmatchedErpSamples.join(', ') + ")" : "") +
                "\n• Dedicated 'Durga Sarees ERP' & WhatsApp Accounts: Untouched"
            );
            return;
        }

        var previewNames = safeToDelete.slice(0, 8).map(function (x) { return "• " + x.name + " (" + x.acct + ")"; }).join("\n");
        if (safeToDelete.length > 8) previewNames += "\n...and " + (safeToDelete.length - 8) + " more";

        var ok = confirm(
            "🧹 Clean Exact-Match Old Google / Phone ERP Contacts?\n\n" +
            "• Exact ERP Matches to Delete: " + safeToDelete.length + " (" + targetAcctStr + ")\n" +
            "   - Also saved under your Personal Contacts: " + alsoPersonalCount + " (fixes WhatsApp names)\n" +
            "   - ERP-Only in Google/Phone: " + erpOnlyCount + " (re-sync to Durga Sarees ERP via Sync Phone)\n" +
            "• Non-matching / Extra-Info Contacts Protected: " + skippedUnmatchedOrMeta + "\n" +
            "• Dedicated 'Durga Sarees ERP' & WhatsApp Accounts: Untouched\n\n" +
            "Sample exact matches to delete:\n" + previewNames + "\n\nProceed with deleting ONLY these " + safeToDelete.length + " exact ERP contacts?"
        );
        if (!ok) return;

        window._isSyncingContacts = true;
        if (banner) banner.style.display = 'flex';
        if (bannerText) bannerText.innerHTML = '<i class="fas fa-broom fa-spin"></i> Cleaning exact old Google/Phone ERP contacts...';

        var deletedCount = 0;
        var failedCount = 0;
        var delErrorSamples = [];
        var attemptedIds = new Set();
        for (var di = 0; di < safeToDelete.length; di++) {
            attemptedIds.add(safeToDelete[di].id);
            try {
                await capContacts.deleteContactById({ id: safeToDelete[di].id });
                deletedCount++;
            } catch (delErr) {
                failedCount++;
                if (delErrorSamples.length < 3) {
                    delErrorSamples.push((delErr && delErr.message) ? delErr.message : String(delErr));
                }
            }
            if ((di + 1) % 25 === 0 || di === safeToDelete.length - 1) {
                if (bannerCount) bannerCount.innerText = (di + 1) + ' / ' + safeToDelete.length;
                await new Promise(function (r) { setTimeout(r, 20); });
            }
        }

        // Verify post-delete state directly against Android ContactsContract
        if (bannerText) bannerText.innerHTML = '<i class="fas fa-check-double fa-spin"></i> Verifying removed contacts...';
        var postContacts = await window.fetchAllDeviceContacts(capContacts, ['id', 'account']).catch(function () { return []; });
        var postAcctStats = {};
        var stillPresentCount = 0;
        var stillPresentAccts = {};
        for (var pi = 0; pi < postContacts.length; pi++) {
            var pc = postContacts[pi];
            if (!pc || !pc.id) continue;
            var pAcct = String((pc.account && pc.account.type) || 'local').trim().toLowerCase() || 'local';
            postAcctStats[pAcct] = (postAcctStats[pAcct] || 0) + 1;
            if (attemptedIds.has(String(pc.id))) {
                stillPresentCount++;
                stillPresentAccts[pAcct] = (stillPresentAccts[pAcct] || 0) + 1;
            }
        }
        var verifiedRemoved = postContacts.length > 0 ? Math.max(0, safeToDelete.length - stillPresentCount) : deletedCount;
        var postAcctStr = Object.keys(postAcctStats).map(function (k) { return k + ':' + postAcctStats[k]; }).join(', ');
        var stillPresentStr = Object.keys(stillPresentAccts).map(function (k) { return k + ':' + stillPresentAccts[k]; }).join(', ');

        window._personalPhoneCache = null;
        window._isSyncingContacts = false;
        if (bannerText && bannerCount) {
            bannerText.innerHTML = '<i class="fas fa-check-circle" style="color:#16a34a;"></i> Cleaned ' + verifiedRemoved + ' exact old Google/Phone ERP contacts';
            bannerCount.innerText = '✅ Done';
            setTimeout(function () { if (banner) banner.style.display = 'none'; }, 6000);
        }

        if (typeof window.logAppError === 'function') {
            window.logAppError(
                'ContactSync',
                'Clean Exact Old Google ERP: Scanned ' + allContacts.length +
                ' | Target:[' + targetAcctStr + ']' +
                ' | ApiDeleted:' + deletedCount + ' VerifiedGone:' + verifiedRemoved + ' StillPresent:' + stillPresentCount +
                (stillPresentStr ? ' [' + stillPresentStr + ']' : '') +
                ' | Failed:' + failedCount +
                (delErrorSamples.length ? ' Err:[' + delErrorSamples.join('; ') + ']' : '') +
                ' | Protected:' + skippedUnmatchedOrMeta + ' [' + skipDetailStr + ']' +
                (unmatchedErpSamples.length ? ' | SkipSamples:' + unmatchedErpSamples.join('; ') : '') +
                ' | PostAccts:[' + postAcctStr + ']'
            );
        }
        if (typeof window.autoPushLogsToGit === 'function') {
            setTimeout(function () { window.autoPushLogsToGit(true); }, 2000);
        }

        alert(
            "✅ Cleanup Complete!\n\n" +
            "• Deleted & Verified Gone: " + verifiedRemoved + " (" + targetAcctStr + ")\n" +
            (stillPresentCount > 0 ? "• Still Present in Device (blocked/synced back by account): " + stillPresentCount + " (" + stillPresentStr + ")\n" : "") +
            (failedCount > 0 ? "• Failed: " + failedCount + "\n" : "") +
            "• Protected Non-Exact Contacts: " + skippedUnmatchedOrMeta + "\n\n" +
            "Next: Check updated counts or tap Sync Phone if needed."
        );
    } catch (err) {
        window._isSyncingContacts = false;
        if (banner) banner.style.display = 'none';
        if (typeof window.logAppError === 'function') {
            window.logAppError('ContactSync Clean Error', (err && err.message) ? err.message : String(err));
        }
        alert("Cleanup Error: " + ((err && err.message) ? err.message : String(err)));
    }
};

window.startAutomaticContactSync = async function (isManual) {
    if (typeof isManual !== 'boolean') isManual = false;

    // Strict SuperAdmin + Native platform guard (Customers/Staff never prompted)
    if (!Boolean(window.isSuperAdmin && window.Capacitor && window.Capacitor.isNativePlatform())) {
        if (isManual) alert("Contact sync is available on Android for Super Admin only.");
        return;
    }

    if (window._isSyncingContacts) {
        if (isManual) alert("Contact sync is already running in background...");
        return;
    }

    var banner = document.getElementById('contactSyncBanner');
    var bannerText = document.getElementById('contactSyncText');
    var bannerCount = document.getElementById('contactSyncCount');

    // 1. Ensure directory data is loaded first (force load if manual)
    var list = window._compiledCustomersList || [];
    if ((!list || list.length === 0 || isManual) && typeof window.loadAccountingDirectoryData === 'function') {
        if (banner && bannerText) {
            banner.style.display = 'flex';
            bannerText.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Loading directory data...';
        }
        try {
            await window.loadAccountingDirectoryData(isManual);
            list = window._compiledCustomersList || [];
        } catch (lErr) { }
    }

    var nativePlugin = (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.NativeContacts);
    if (!nativePlugin || typeof nativePlugin.syncBatch !== 'function') {
        if (isManual) alert("Phonebook contact sync requires the latest APK build. Please update the APK.");
        return;
    }

    var nativeExistingBefore = -1;
    if (typeof nativePlugin.getAccountContactCount === 'function') {
        try {
            var cntRes = await nativePlugin.getAccountContactCount();
            if (cntRes && typeof cntRes.count === 'number') nativeExistingBefore = cntRes.count;
        } catch (e) { }
    }
    try {
        if (window.Capacitor.Plugins.App && typeof window.Capacitor.Plugins.App.getInfo === 'function') {
            var appInfo = await window.Capacitor.Plugins.App.getInfo();
            var apkBuild = parseInt(appInfo && appInfo.build, 10) || 0;
            if (apkBuild > 0 && apkBuild < 18 && nativeExistingBefore > 0) {
                if (banner) banner.style.display = 'none';
                if (isManual) alert("⚠️ Contacts already synced (" + nativeExistingBefore + " entries in Durga Sarees ERP).\n\nYour installed APK (build " + apkBuild + ") has an Android contact deduplication/visibility bug that OTA cannot patch.\n\nPlease install the new v1.0.17 APK (build 18), then tap Sync once to automatically remove duplicates and make Durga Sarees ERP contacts visible & editable.");
                return;
            }
        }
    } catch (e) { }
    if (isManual || nativeExistingBefore === 0) {
        try { localStorage.removeItem('ds_contact_sync_hashes_v2'); } catch (e) { }
    }

    // Filter to parties with at least one clean 10-digit phone
    var candidateList = (list || []).filter(function (c) {
        return Array.isArray(c.cleanPhones) && c.cleanPhones.length > 0;
    });

    // Ensure Agents (role === 'agent', isAgent, atype === '12') are sorted FIRST
    candidateList.sort(function (a, b) {
        var isAgA = Boolean(a.role === 'agent' || a.isAgent || a.atype === '12');
        var isAgB = Boolean(b.role === 'agent' || b.isAgent || b.atype === '12');
        if (isAgA && !isAgB) return -1;
        if (!isAgA && isAgB) return 1;
        return 0;
    });

    var agentPhones = new Set();
    candidateList.forEach(function (c) {
        if (c.role === 'agent' || c.isAgent || c.atype === '12') {
            (c.cleanPhones || []).forEach(p => agentPhones.add(p));
        }
    });

    if (candidateList.length === 0) {
        if (banner) banner.style.display = 'none';
        if (isManual) alert("No customer contacts with valid phone numbers to sync.");
        return;
    }

    window._isSyncingContacts = true;
    if (banner) banner.style.display = 'flex';
    if (bannerText) bannerText.innerHTML = '<i class="fas fa-address-book fa-spin"></i> Checking existing phonebook contacts...';
    if (bannerCount) bannerCount.innerText = 'Scanning...';

    // Ensure permissions & skip numbers already saved in user's personal Google/Phone contacts
    var personalPhones = await window.getExistingPersonalPhoneSet(true);
    var pScanMeta = window._lastPersonalScanMeta || {};
    if (!pScanMeta.ok || !pScanMeta.scanned) {
        window._isSyncingContacts = false;
        if (banner) banner.style.display = 'none';
        var abortReason = pScanMeta.err || '0 contacts read from device phonebook';
        if (typeof window.logAppError === 'function') {
            window.logAppError('ContactSync', 'Aborted before sync to protect personal contacts | Reason: ' + abortReason);
        }
        if (typeof window.autoPushLogsToGit === 'function') {
            setTimeout(function () { window.autoPushLogsToGit(true); }, 1500);
        }
        if (isManual) alert("⚠️ Sync paused: could not read your personal phonebook safely (" + abortReason + ").\n\nPlease verify Contacts permission is granted so ERP does not duplicate personal numbers.");
        return;
    }

    var syncPayloads = [];
    var skippedPersonalCount = 0;
    candidateList.forEach(function (c) {
        var isAg = Boolean(c.role === 'agent' || c.isAgent || c.atype === '12');
        var pName = (c.n || c.name || c.firm || '').trim();
        var pStation = (c.ct || c.station || '').trim();
        var pAgent = (c.ag || c.agent || '').trim();
        var displayName = (isAg ? '★ Agent: ' : '') + pName + (pStation ? ' [' + pStation + ']' : '') + (pAgent && !isAg ? ' (Ag: ' + pAgent + ')' : '');
        var cPhones = c.cleanPhones || [];
        if (!isAg && cPhones.length > 1) {
            var nonAgPhones = cPhones.filter(function (p) { return !agentPhones.has(p); });
            if (nonAgPhones.length > 0) cPhones = nonAgPhones;
        }
        var unsavedPhones = cPhones.filter(function (p) { return !personalPhones.has(p); });
        if (unsavedPhones.length === 0) {
            skippedPersonalCount++;
            return;
        }
        syncPayloads.push({
            name: displayName,
            org: isAg ? 'Agent / Broker' : (c.firm || c.n || c.name || '').trim(),
            phones: unsavedPhones,
            isAgent: isAg
        });
    });

    if (syncPayloads.length === 0) {
        window._isSyncingContacts = false;
        if (banner) banner.style.display = 'none';
        if (typeof window.logAppError === 'function') {
            window.logAppError('ContactSync', 'Skipped all ' + skippedPersonalCount + ' ERP contacts (already in personal phonebook: ' + personalPhones.size + ')');
        }
        if (isManual) alert("✅ All " + skippedPersonalCount + " ERP contacts are already in your personal phonebook — nothing to sync.");
        return;
    }

    if (bannerText) bannerText.innerHTML = '<i class="fas fa-sync-alt fa-spin"></i> Syncing ' + syncPayloads.length + ' unsaved ERP (' + skippedPersonalCount + ' phonebook skipped)...';
    if (bannerCount) bannerCount.innerText = '0 / ' + syncPayloads.length;

    var totalToSync = syncPayloads.length;
    var completedCount = 0;
    var totalAdded = 0;
    var totalUpdated = 0;
    var totalSkippedNative = 0;
    var totalExisting = 0;
    var totalVisible = -1;
    var lastGroupId = -1;
    var lastUngroupedVis = -1;
    var lastAccountUsed = '';
    var lastError = '';
    var BATCH_SIZE = 100;

    for (var b = 0; b < syncPayloads.length; b += BATCH_SIZE) {
        var batchPayload = syncPayloads.slice(b, b + BATCH_SIZE);

        try {
            var res = await nativePlugin.syncBatch({
                contacts: batchPayload,
                resetDeletedBlocklist: Boolean(isManual && b === 0)
            });
            if (res) {
                totalAdded += (res.added || 0);
                totalUpdated += (res.updated || 0);
                totalSkippedNative += (res.skippedPersonal || 0);
                if (res.existingCount !== undefined) totalExisting = (res.existingCount || 0);
                if (res.groupId !== undefined) lastGroupId = res.groupId;
                if (res.ungroupedVisible !== undefined) lastUngroupedVis = res.ungroupedVisible;
                if (res.accountUsed) lastAccountUsed = res.accountUsed;
                if (res.lastError) lastError = res.lastError;
            }
        } catch (batchErr) {
            console.warn("NativeContacts batch sync error:", batchErr);
            if (String(batchErr).includes("Permission denied")) {
                if (banner) banner.style.display = 'none';
                window._isSyncingContacts = false;
                if (isManual) alert("Contacts permission not granted. Please allow Contacts permission in Android App Settings.");
                return;
            }
        }

        completedCount += batchPayload.length;
        if (bannerText && bannerCount) {
            bannerText.innerHTML = '<i class="fas fa-sync-alt fa-spin"></i> Syncing ' + totalToSync + ' unsaved (' + skippedPersonalCount + ' personal skipped)...';
            bannerCount.innerText = completedCount + ' / ' + totalToSync;
        }

        // 50ms pause between batches
        await new Promise(function (r) { setTimeout(r, 50); });
    }

    if (typeof nativePlugin.requestCloudSync === 'function') {
        try { await nativePlugin.requestCloudSync(); } catch (e) { }
    }

    if (typeof nativePlugin.getAccountContactCount === 'function') {
        try {
            var finalCntRes = await nativePlugin.getAccountContactCount();
            if (finalCntRes && typeof finalCntRes.count === 'number') totalExisting = finalCntRes.count;
            if (finalCntRes && typeof finalCntRes.visibleCount === 'number') totalVisible = finalCntRes.visibleCount;
            if (finalCntRes && typeof finalCntRes.ungroupedVisible === 'number') lastUngroupedVis = finalCntRes.ungroupedVisible;
        } catch (e) { }
    }
    window.updateSyncPhoneButtonState(totalExisting, totalVisible);

    var totalSkippedAll = skippedPersonalCount + totalSkippedNative;
    if (bannerText && bannerCount) {
        bannerText.innerHTML = '<i class="fas fa-check-circle" style="color:#16a34a;"></i> Synced ' + completedCount + ' (' + totalAdded + ' added, ' + totalUpdated + ' updated, ' + totalSkippedAll + ' skipped already saved, ' + totalExisting + ' in ERP)';
        bannerCount.innerText = '✅ Complete';
        setTimeout(function () { if (banner) banner.style.display = 'none'; }, 5000);
    }
    if (totalAdded > 0 || totalUpdated > 0) {
        try { localStorage.setItem('ds_contacts_account_migrated_v8', 'true'); } catch (e) { }
    }
    window._isSyncingContacts = false;
    var syncSummaryMsg = "Processed: " + completedCount + " | Added: " + totalAdded + " | Updated: " + totalUpdated + " | SkippedPersonal: " + totalSkippedAll + " (PersonalPhones:" + personalPhones.size + ", Scanned:" + pScanMeta.scanned + ") | InAccount: " + totalExisting + (totalVisible >= 0 ? " | Visible: " + totalVisible + " (Grp:" + lastGroupId + ", UnGrpVis:" + lastUngroupedVis + ")" : "") + (lastAccountUsed ? " | Account: " + lastAccountUsed : "") + (lastError ? " | Error: " + lastError : "");
    if (typeof window.logAppError === 'function') window.logAppError('ContactSync', syncSummaryMsg);
    if (typeof window.autoPushLogsToGit === 'function') {
        setTimeout(function () { window.autoPushLogsToGit(true); }, 2000);
    }
    if (isManual) {
        var oldErpExtraNote = (totalExisting > totalToSync + 100)
            ? ("\n\nℹ️ Note: 'Durga Sarees ERP' account still holds " + (totalExisting - totalToSync) + " older entries synced earlier. To remove those old duplicates cleanly on this APK, remove 'Durga Sarees ERP' once in Android Settings → Accounts and tap Sync Phone again.")
            : "";
        alert("✅ Phonebook Contact Sync Complete!\n\n• Unsaved ERP Synced: " + completedCount + "\n• New Added: " + totalAdded + "\n• Existing Updated: " + totalUpdated + "\n• Skipped (Already in Phonebook): " + totalSkippedAll + "\n• Total in ERP Account: " + totalExisting + (totalVisible >= 0 ? "\n• Visible in Phonebook: " + totalVisible + " (Grp:" + lastGroupId + ", UnGrpVis:" + lastUngroupedVis + ")" : "") + (lastAccountUsed ? "\n• Target Account: " + lastAccountUsed : "") + (lastError ? "\n• Last Error: " + lastError : "") + oldErpExtraNote);
    }
};

window.syncSingleContactNative = async function (party) {
    if (!Boolean(window.isSuperAdmin && window.Capacitor && window.Capacitor.isNativePlatform())) return null;
    var nativePlugin = (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.NativeContacts);
    if (!nativePlugin || typeof nativePlugin.syncBatch !== 'function') return null;

    var rawList = Array.isArray(party.cleanPhones) && party.cleanPhones.length ? party.cleanPhones : (Array.isArray(party.phones) && party.phones.length ? party.phones : (party.p || party.phone ? [party.p || party.phone] : []));
    var clean10 = [];
    var seen = new Set();
    rawList.forEach(function (num) {
        var p10 = String(num || '').replace(/\D/g, '').slice(-10);
        if (p10.length === 10 && !seen.has(p10)) {
            seen.add(p10);
            clean10.push(p10);
        }
    });
    if (clean10.length === 0) return null;

    var personalPhones = await window.getExistingPersonalPhoneSet(false);
    clean10 = clean10.filter(function (p) { return !personalPhones.has(p); });
    if (clean10.length === 0) return { added: 0, updated: 0, skippedPersonal: 1 };

    var isAg = Boolean(party.role === 'agent' || party.isAgent || party.atype === '12');
    var pName = (party.name || party.n || party.firm || '').trim();
    var pStation = (party.station || party.ct || party.city || '').trim();
    var pAgent = (party.agent || party.ag || '').trim();
    var displayName = (isAg ? '★ Agent: ' : '') + pName + (pStation ? ' [' + pStation + ']' : '') + (pAgent && !isAg ? ' (Ag: ' + pAgent + ')' : '');

    try {
        var res = await nativePlugin.syncBatch({
            contacts: [{
                name: displayName,
                org: isAg ? 'Agent / Broker' : (party.firm || party.name || party.n || '').trim(),
                phones: clean10,
                isAgent: isAg
            }]
        });
        return res;
    } catch (e) {
        console.warn("syncSingleContactNative error:", e);
        return null;
    }
};
window.upsertSingleNativeContact = window.syncSingleContactNative;

window.openAddEditPartyContactModal = function (partyCode) {
    if (!window.isSuperAdmin) return;

    var modal = document.getElementById('adminPartyContactModal');
    if (!modal) return;

    var codeInput = document.getElementById('apcCode');
    var nameInput = document.getElementById('apcName');
    var phoneInput = document.getElementById('apcPhone');
    var stationInput = document.getElementById('apcStation');
    var stateInput = document.getElementById('apcState');
    var agentInput = document.getElementById('apcAgent');
    var transportInput = document.getElementById('apcTransport');
    var gstInput = document.getElementById('apcGst');
    var roleInput = document.getElementById('apcRole');
    var titleEl = document.getElementById('apcModalTitle');
    var errEl = document.getElementById('apcErr');

    if (errEl) errEl.innerText = '';

    if (partyCode) {
        var list = window._compiledCustomersList || [];
        var party = list.find(function (x) { return (x.c === partyCode || x.code === partyCode || x.n === partyCode); });
        if (titleEl) titleEl.innerText = "Edit Party Contact";
        if (codeInput) codeInput.value = party ? (party.c || party.code || partyCode) : partyCode;
        if (nameInput) nameInput.value = party ? (party.n || party.name || '') : partyCode;
        if (phoneInput) {
            var pArr = Array.isArray(party && (party.cleanPhones || party.phones)) ? (party.cleanPhones || party.phones) : (party && (party.p || party.phone) ? [party.p || party.phone] : []);
            phoneInput.value = pArr.join(', ');
        }
        if (stationInput) stationInput.value = party ? (party.ct || party.station || party.city || '') : '';
        if (stateInput) stateInput.value = party ? (party.st || party.state || '') : '';
        if (agentInput) agentInput.value = party ? (party.ag || party.agent || '') : '';
        if (transportInput) transportInput.value = party ? (party.tr || party.transport || '') : '';
        if (gstInput) gstInput.value = party ? (party.g || party.gst || '') : '';
        if (roleInput) roleInput.value = (party && party.role === 'agent') ? 'agent' : 'customer';
    } else {
        if (titleEl) titleEl.innerText = "Add New Party Contact";
        if (codeInput) codeInput.value = '';
        if (nameInput) nameInput.value = '';
        if (phoneInput) phoneInput.value = '';
        if (stationInput) stationInput.value = '';
        if (stateInput) stateInput.value = '';
        if (agentInput) agentInput.value = '';
        if (transportInput) transportInput.value = '';
        if (gstInput) gstInput.value = '';
        if (roleInput) roleInput.value = 'customer';
    }

    modal.style.display = 'flex';
};

window.closeAddEditPartyContactModal = function () {
    var modal = document.getElementById('adminPartyContactModal');
    if (modal) modal.style.display = 'none';
};

window.saveAddEditPartyContact = async function () {
    if (!window.isSuperAdmin) {
        alert("Access denied: Administrator only.");
        return;
    }

    var codeInput = document.getElementById('apcCode');
    var nameInput = document.getElementById('apcName');
    var phoneInput = document.getElementById('apcPhone');
    var stationInput = document.getElementById('apcStation');
    var stateInput = document.getElementById('apcState');
    var agentInput = document.getElementById('apcAgent');
    var transportInput = document.getElementById('apcTransport');
    var gstInput = document.getElementById('apcGst');
    var roleInput = document.getElementById('apcRole');
    var errEl = document.getElementById('apcErr');
    var saveBtn = document.getElementById('apcSaveBtn');

    if (errEl) errEl.innerText = '';

    var name = (nameInput ? nameInput.value : '').trim();
    var rawPhone = (phoneInput ? phoneInput.value : '').trim();
    var rawParts = rawPhone.split(/[,;/|\s]+/);
    var cleanNums = [];
    rawParts.forEach(function (part) {
        var p10 = part.replace(/\D/g, '').slice(-10);
        if (p10.length === 10 && !cleanNums.includes(p10)) cleanNums.push(p10);
    });
    var phone10 = cleanNums[0] || '';

    if (!name) {
        if (errEl) errEl.innerText = "Please enter party / business name.";
        return;
    }
    if (cleanNums.length === 0) {
        if (errEl) errEl.innerText = "Please enter a valid 10-digit mobile number.";
        return;
    }

    var station = (stationInput ? stationInput.value : '').trim();
    var state = (stateInput ? stateInput.value : '').trim();
    var agent = (agentInput ? agentInput.value : '').trim();
    var transport = (transportInput ? transportInput.value : '').trim();
    var gst = (gstInput ? gstInput.value : '').trim().toUpperCase();
    var role = (roleInput ? roleInput.value : 'customer').trim();
    var isEditingExisting = Boolean(codeInput && codeInput.value && codeInput.value.trim());
    var code = (isEditingExisting ? codeInput.value : ('APP_' + phone10)).trim();

    if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving & Syncing...';
    }

    var nowIso = new Date().toISOString();
    var partyObj = {
        code: code,
        name: name,
        phone: phone10,
        phones: cleanNums,
        cleanPhones: cleanNums,
        station: station,
        state: state,
        agent: agent,
        transport: transport,
        gst: gst,
        role: role,
        updatedAt: nowIso
    };

    try {
        var token = await getCachedAuthToken(true);
        var headers = Object.assign({ 'Content-Type': 'application/json' }, token ? { 'Authorization': 'Bearer ' + token } : {});

        var safeCode = String(code || '').replace(/[\/\\#\?\[\]\s]/g, '_');

        // 1. Write to PartyLinks/{code}
        var partyLinksBody = {
            fields: {
                partyCode: { stringValue: code },
                name: { stringValue: name },
                phone: { stringValue: phone10 },
                station: { stringValue: station },
                state: { stringValue: state },
                agent: { stringValue: agent },
                transport: { stringValue: transport },
                gst: { stringValue: gst },
                role: { stringValue: role },
                updatedAt: { timestampValue: nowIso }
            }
        };

        var plMask = Object.keys(partyLinksBody.fields).map(function (k) { return 'updateMask.fieldPaths=' + encodeURIComponent(k); }).join('&');
        await fetch("https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/PartyLinks/" + safeCode + "?" + plMask, {
            method: 'PATCH',
            headers: headers,
            body: JSON.stringify(partyLinksBody)
        });

        // 2. Write to AccountingCustomers/{code}
        var custSummaryBody = {
            fields: {
                code: { stringValue: code },
                name: { stringValue: name },
                nameUpper: { stringValue: name.toUpperCase() },
                phone: { stringValue: phone10 },
                cleanPhones: { arrayValue: { values: cleanNums.map(function (num) { return { stringValue: num }; }) } },
                phones: { arrayValue: { values: cleanNums.map(function (num) { return { stringValue: num }; }) } },
                station: { stringValue: station },
                state: { stringValue: state },
                agent: { stringValue: agent },
                transport: { stringValue: transport },
                gst: { stringValue: gst },
                role: { stringValue: role },
                updatedAt: { timestampValue: nowIso }
            }
        };
        if (!isEditingExisting) {
            custSummaryBody.fields.balance = { doubleValue: 0 };
            custSummaryBody.fields.drCr = { stringValue: '' };
            custSummaryBody.fields.absBalance = { doubleValue: 0 };
            custSummaryBody.fields.pendingBillsCount = { integerValue: "0" };
            custSummaryBody.fields.hasOutstanding = { booleanValue: false };
        }
        var custMask = Object.keys(custSummaryBody.fields).map(function (k) { return 'updateMask.fieldPaths=' + encodeURIComponent(k); }).join('&');

        await fetch("https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/AccountingCustomers/" + safeCode + "?" + custMask, {
            method: 'PATCH',
            headers: headers,
            body: JSON.stringify(custSummaryBody)
        });

        // 3. Write to PhoneDirectory/{phone10} for all available numbers
        for (var pi = 0; pi < cleanNums.length; pi++) {
            var curPhone = cleanNums[pi];
            var phoneDirBody = {
                fields: {
                    phone: { stringValue: curPhone },
                    primaryRole: { stringValue: role },
                    matchedAccountsJson: {
                        stringValue: JSON.stringify([{
                            code: code,
                            name: name,
                            station: station,
                            state: state,
                            agent: agent,
                            transport: transport,
                            gst: gst,
                            role: role
                        }])
                    },
                    updatedAt: { timestampValue: nowIso }
                }
            };

            await fetch("https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/PhoneDirectory/" + curPhone + "?updateMask.fieldPaths=phone&updateMask.fieldPaths=primaryRole&updateMask.fieldPaths=matchedAccountsJson&updateMask.fieldPaths=updatedAt", {
                method: 'PATCH',
                headers: headers,
                body: JSON.stringify(phoneDirBody)
            });
        }

        // 4. Immediately Sync Contact Natively to Android Contacts
        await window.syncSingleContactNative(partyObj);

        // 5. Update local in-memory compiled customer list
        if (!window._compiledCustomersList) window._compiledCustomersList = [];
        var exIdx = window._compiledCustomersList.findIndex(function (x) { return (x.c === code || x.code === code); });
        var localEntry = {
            c: code,
            n: name,
            p: phone10,
            cleanPhones: cleanNums,
            phones: cleanNums,
            ct: station,
            st: state,
            ag: agent,
            tr: transport,
            g: gst,
            role: role
        };
        if (exIdx >= 0) {
            window._compiledCustomersList[exIdx] = Object.assign(window._compiledCustomersList[exIdx], localEntry);
        } else {
            localEntry.b = 0;
            localEntry.d = '';
            localEntry.pb = 0;
            localEntry.ho = false;
            localEntry.totDr = 0;
            localEntry.totCr = 0;
            window._compiledCustomersList.unshift(localEntry);
        }

        if (typeof window.populateCustomerFilterDropdowns === 'function') {
            window.populateCustomerFilterDropdowns(window._compiledCustomersList);
        }
        if (typeof window.renderCustomerDirectoryUI === 'function') {
            window.renderCustomerDirectoryUI();
        }

        window.closeAddEditPartyContactModal();
        if (typeof window.selectPartyForOrder === 'function') {
            window.selectPartyForOrder(localEntry);
        }
        alert('✓ Contact "' + name + '" saved and synced successfully!');

    } catch (e) {
        console.error("Save party contact failed:", e);
        if (errEl) errEl.innerText = "Save failed: " + e.message;
    } finally {
        if (saveBtn) {
            saveBtn.disabled = false;
            saveBtn.innerHTML = '<i class="fas fa-save"></i> Save &amp; Sync Contact';
        }
    }
};


// ==========================================================================
// 📞 LIVE MULTI-STAFF CALL CRM & FOLLOW-UP HUB ENGINE
// ==========================================================================

window.activeCRMCallContext = null;
window._activeCRMRecognition = null;
window._isCRMRecognizing = false;

// 1. Click-to-Call Trigger
window.startCRMCall = function (code, name, phone, station, agent, balance, drCr) {
    if (!window.hasCRMAccess || !window.hasCRMAccess()) return;
    if (!phone) {
        alert("No phone number on record for this party.");
        return;
    }
    var clean10 = String(phone).replace(/\D/g, '').slice(-10);
    var targetCode = decodeURIComponent(String(code || ''));
    var callCtx = {
        code: targetCode,
        name: name || '',
        phone: clean10,
        station: station || '',
        agent: agent || '',
        balance: balance || 0,
        drCr: drCr || '',
        startTime: Date.now()
    };
    window.activeCRMCallContext = callCtx;
    try {
        localStorage.setItem('ds_active_tracked_call', JSON.stringify(callCtx));
    } catch (e) { }

    // Immediately push outgoing call mirror to Desktop PC and open Reports
    if (typeof window._pushLiveCallToCloudSync === 'function') {
        window._pushLiveCallToCloudSync({ active: true, phone: clean10, partyCode: targetCode || clean10, partyName: name || targetCode || clean10, partyKind: 'customer', direction: 'outgoing' });
    }
    if (targetCode && typeof window.openCustomerReportsModal === 'function') {
        try {
            window.openCustomerReportsModal(targetCode, true);
        } catch (e) { }
    }

    // Safely trigger phone dialer via temporary anchor without polluting WebView navigation/history
    try {
        var a = document.createElement('a');
        a.href = 'tel:+91' + clean10;
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        setTimeout(function () {
            if (a && a.parentNode) a.parentNode.removeChild(a);
        }, 500);
    } catch (e) {
        window.open('tel:+91' + clean10, '_system');
    }
};
window.initiateTrackedCall = window.startCRMCall;

// 2. Auto-Return App Resume Listener with localStorage persistence & checkPendingTrackedCall
window.checkPendingTrackedCall = async function () {
    if (typeof window.hasCRMAccess !== 'function' || !window.hasCRMAccess()) return;

    var rawData = null;
    try {
        var stored = localStorage.getItem('ds_active_tracked_call');
        if (stored) rawData = JSON.parse(stored);
    } catch (e) { }

    if (!rawData || !rawData.startTime) return;

    // If call audio is actively ongoing on device, do NOT end tracked call or open post-call modal yet
    if (window.Capacitor && window.Capacitor.isNativePlatform() && window.Capacitor.Plugins && window.Capacitor.Plugins.CallMonitor && typeof window.Capacitor.Plugins.CallMonitor.getCallState === 'function') {
        try {
            var st = await window.Capacitor.Plugins.CallMonitor.getCallState();
            if (st && st.isInCall) return;
        } catch (e) { }
    }

    var elapsed = Date.now() - rawData.startTime;
    if (elapsed > 2000 && elapsed < 1800000) { // between 2 seconds and 30 minutes
        localStorage.removeItem('ds_active_tracked_call');
        window.activeCRMCallContext = null;
        var durationSec = Math.round(elapsed / 1000);
        setTimeout(function () {
            if (typeof window.openPostCallCRMModal === 'function') {
                window.openPostCallCRMModal(rawData.code, rawData.name, rawData.phone, rawData.station, rawData.agent, 'outgoing', durationSec);
            }
        }, 400);
    }
};

window.sendCatalogDesignsWhatsApp = function (code, name, phone) {
    if (!phone) {
        alert("No mobile number on record for this customer.");
        return;
    }
    var clean10 = String(phone).replace(/\D/g, '').slice(-10);
    var custName = decodeURIComponent(name || 'Customer');
    var catalogUrl = "https://durga-sarees.web.app/?ref=" + encodeURIComponent(code || '');
    var msg = "Namaste " + custName + ",\n\nGreeting from Durga Sarees!\nPlease check our latest saree designs & ready stock catalog here:\n" + catalogUrl + "\n\nKindly reply here with design numbers to place your order. Thank you!";

    try {
        localStorage.setItem('ds_active_wa_customer', JSON.stringify({ name: custName, phone: clean10, code: code }));
    } catch (e) { }

    var waUrl = "https://wa.me/91" + clean10 + "?text=" + encodeURIComponent(msg);
    window.open(waUrl, '_blank');
};

// 📝 Safe Text Cursor Insertion for Voice Dictation
window.insertTextAtCursor = function (inputEl, textToInsert) {
    if (!inputEl) return;
    var val = inputEl.value || '';
    var start = (typeof inputEl._lastSelectionStart === 'number') ? inputEl._lastSelectionStart : ((typeof inputEl.selectionStart === 'number') ? inputEl.selectionStart : val.length);
    var end = (typeof inputEl._lastSelectionEnd === 'number') ? inputEl._lastSelectionEnd : ((typeof inputEl.selectionEnd === 'number') ? inputEl.selectionEnd : val.length);
    if (start < 0) start = 0;
    if (end < start) end = start;
    if (start > val.length) start = val.length;
    if (end > val.length) end = val.length;

    var prefix = val.slice(0, start);
    var suffix = val.slice(end);
    var insert = String(textToInsert || '').trim();
    if (!insert) return;

    if (prefix.length > 0 && !prefix.endsWith(' ') && !prefix.endsWith('\n')) {
        insert = ' ' + insert;
    }
    if (suffix.length > 0 && !suffix.startsWith(' ') && !suffix.startsWith('\n')) {
        insert = insert + ' ';
    }

    inputEl.value = prefix + insert + suffix;
    var newPos = prefix.length + insert.length;
    inputEl.focus();
    if (typeof inputEl.setSelectionRange === 'function') {
        try { inputEl.setSelectionRange(newPos, newPos); } catch (e) { }
    }
    inputEl._lastSelectionStart = newPos;
    inputEl._lastSelectionEnd = newPos;
};

window.saveQuickCRMNote = function () {
    if (!window.hasCRMAccess || !window.hasCRMAccess()) return;
    var cust = window._currentReportingCustomer || {};
    var inp = document.getElementById('custRepQuickNote');
    var noteText = (inp ? inp.value : '').trim();

    var code = cust.c || cust.code || (document.getElementById('custRepName') ? document.getElementById('custRepName').innerText.trim() : '');
    var name = cust.n || cust.name || code;
    var phone = cust.p || cust.phone || (document.getElementById('custRepPhoneText') ? document.getElementById('custRepPhoneText').innerText.replace(/\D/g, '').slice(-10) : '');
    var station = cust.ct || cust.station || (document.getElementById('custRepCity') ? document.getElementById('custRepCity').innerText.trim() : '');
    var agent = cust.ag || cust.agent || (document.getElementById('custRepAgentName') ? document.getElementById('custRepAgentName').innerText.trim() : '');
    var isSup = Boolean(cust._isSupplier || (window._currentReportData && window._currentReportData._isSupplier));
    var isAg = Boolean(cust.isAgent || cust.role === 'agent' || cust.atype === '12' || (code && String(code).startsWith('AG')));

    if (typeof window.openPostCallCRMModal === 'function') {
        window.openPostCallCRMModal({
            code: code,
            name: name,
            phone: phone,
            station: station,
            agent: agent,
            partyGroup: isSup ? 'SUPPLIER' : (isAg ? 'AGENT' : ''),
            balance: cust.b || 0,
            drCr: cust.d || '',
            note: noteText,
            isFromQuickNote: true
        });
    }
};

window.toggleQuickNoteSpeech = async function () {
    var inp = document.getElementById('custRepQuickNote');
    if (!inp) return;

    if (window.Capacitor && window.Capacitor.isNativePlatform() && window.Capacitor.Plugins && window.Capacitor.Plugins.NativeSpeech) {
        try {
            var res = await window.Capacitor.Plugins.NativeSpeech.startListening({ lang: 'hi-IN' });
            if (res && res.text) {
                window.insertTextAtCursor(inp, res.text);
            }
        } catch (e) {
            console.warn("Speech error:", e);
        }
        return;
    }

    var SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (SpeechRec) {
        try {
            var rec = new SpeechRec();
            rec.lang = 'hi-IN';
            rec.onresult = function (ev) {
                if (ev.results && ev.results[0] && ev.results[0][0]) {
                    window.insertTextAtCursor(inp, ev.results[0][0].transcript);
                }
            };
            rec.start();
        } catch (e) { }
    }
};

window.checkLiveCallOnResume = async function () {
    if (typeof window.hasCRMAccess === 'function' && !window.hasCRMAccess()) return;
    if (localStorage.getItem('ds_call_popup_enabled') === 'false') {
        window.hideLiveCallFloatBanner();
        return;
    }

    var callInfo = null;
    var isInCall = false;
    var cmPlugin = (window.Capacitor && window.Capacitor.isNativePlatform() && window.Capacitor.Plugins && window.Capacitor.Plugins.CallMonitor) ? window.Capacitor.Plugins.CallMonitor : null;
    if (cmPlugin) {
        var nativeRes = await Promise.all([
            typeof cmPlugin.getLastDetectedCall === 'function' ? cmPlugin.getLastDetectedCall().catch(function () { return null; }) : Promise.resolve(null),
            typeof cmPlugin.getCallState === 'function' ? cmPlugin.getCallState().catch(function () { return null; }) : Promise.resolve(null)
        ]);
        callInfo = nativeRes[0];
        isInCall = Boolean(nativeRes[1] && nativeRes[1].isInCall);
    }

    var tracked = null;
    try {
        var rawTrk = localStorage.getItem('ds_active_tracked_call');
        if (rawTrk) tracked = JSON.parse(rawTrk);
    } catch (e) { }

    var wsCurM = document.getElementById('customerWorkspaceModal');
    var legacyCurM = document.getElementById('customerDetailReportsModal');
    var isReportOpen = Boolean((wsCurM && wsCurM.style.display === 'flex' && window._wsActiveMode === 'reports') || (legacyCurM && legacyCurM.style.display === 'flex'));

    if (!isInCall) {
        var hadLiveCall = Boolean(window._lastActiveCallPhone || window._currentReportIsLiveCall);
        window.hideLiveCallFloatBanner();
        window._lastActiveCallPhone = null;
        window._lastActiveCallName = null;
        window._currentReportIsLiveCall = false;
        try {
            localStorage.removeItem('ds_active_tracked_call');
            localStorage.removeItem('ds_last_active_call_phone');
        } catch (e) { }
        var badge = document.getElementById('liveCallStatusBadge');
        if (badge) badge.style.display = 'none';
        if (hadLiveCall && typeof window.updateOrderOnBehalfBanner === 'function') {
            window.updateOrderOnBehalfBanner();
        }
        if (hadLiveCall && typeof window._pushLiveCallToCloudSync === 'function') {
            window._pushLiveCallToCloudSync({ active: false });
        }
        return;
    }

    // 1. Check native CallMonitor plugin for recently screened incoming/outgoing call (< 15 min)
    if (callInfo && callInfo.phone && callInfo.ageMs != null && callInfo.ageMs < 900000) {
        window._lastActiveCallPhone = callInfo.phone;
        window._lastActiveCallName = callInfo.name || '';
        try { localStorage.setItem('ds_last_active_call_phone', callInfo.phone); } catch (e) { }

        if (tracked && tracked.phone && tracked.phone !== callInfo.phone) {
            try { localStorage.removeItem('ds_active_tracked_call'); } catch (e) { }
            tracked = null;
        }

        var curRep = window._currentReportingCustomer;
        var curRepPhones = curRep ? (Array.isArray(curRep.cleanPhones) && curRep.cleanPhones.length ? curRep.cleanPhones : (Array.isArray(curRep.phones) && curRep.phones.length ? curRep.phones : (curRep.p ? [curRep.p] : []))) : [];
        var curRepMatchesCall = curRepPhones.some(function (num) { return String(num || '').replace(/\D/g, '').slice(-10) === callInfo.phone; });
        var curPartyMatchesCall = Boolean(window.activeOrderOnBehalf && String(window.activeOrderOnBehalf.phone || '').replace(/\D/g, '').slice(-10) === callInfo.phone);

        if (!isReportOpen || !curRepMatchesCall || (!curPartyMatchesCall && !(curRep && curRep._isSupplier)) || !window._currentReportIsLiveCall || window._lastHandledCallTimestamp !== callInfo.timestamp) {
            var handled = await window.handleDetectedNativeCall(callInfo.phone, callInfo.direction, callInfo.name);
            if (handled !== false) {
                window._lastHandledCallTimestamp = callInfo.timestamp;
            }
            return;
        }
    }

    // 2. If actively on a call initiated from the app (< 45 minutes ago)
    if (tracked && tracked.code && (Date.now() - (tracked.startTime || 0)) < 2700000) {
        window._lastActiveCallPhone = tracked.phone;
        window._lastActiveCallName = tracked.name || '';
        if (typeof window._pushLiveCallToCloudSync === 'function') {
            window._pushLiveCallToCloudSync({ active: true, phone: tracked.phone || '', partyCode: tracked.code, partyName: tracked.name || tracked.code, partyKind: tracked.isSupplier ? 'supplier' : 'customer', direction: 'outgoing' });
        }
        if (!isReportOpen || !window._currentReportingCustomer || window._currentReportingCustomer.c !== tracked.code) {
            if (typeof window.openCustomerReportsModal === 'function') {
                window.openCustomerReportsModal(tracked.code, true);
            }
        }
        window.showLiveCallFloatBanner(tracked.name, tracked.phone, 'outgoing');
        return;
    }

    // 3. Fallback: If live phone call audio is active on device
    var savedPhone = window._lastActiveCallPhone;
    if (!savedPhone) {
        try { savedPhone = localStorage.getItem('ds_last_active_call_phone'); } catch (e) { }
    }

    if (savedPhone) {
        if (!isReportOpen) {
            window.handleDetectedNativeCall(savedPhone, 'active', window._lastActiveCallName || '');
        } else {
            window.showLiveCallFloatBanner(window._lastActiveCallName || '', savedPhone, 'active');
            if (typeof window._pushLiveCallToCloudSync === 'function') {
                window._pushLiveCallToCloudSync({ active: true, phone: savedPhone, partyCode: savedPhone, partyName: window._lastActiveCallName || ('+91 ' + savedPhone), partyKind: 'phone', direction: 'active' });
            }
        }
        return;
    }

    // Clipboard fallback if active phone wasn't already stored
    try {
        if (navigator.clipboard && navigator.clipboard.readText) {
            var clipText = await navigator.clipboard.readText();
            var p10 = String(clipText || '').replace(/\D/g, '').slice(-10);
            if (p10.length === 10) {
                window.handleDetectedNativeCall(p10, 'active');
                return;
            }
        }
    } catch (e) { }

    var wsCurM2 = document.getElementById('customerWorkspaceModal');
    var legacyCurM2 = document.getElementById('customerDetailReportsModal');
    var isCur2Open = Boolean((wsCurM2 && wsCurM2.style.display === 'flex' && window._wsActiveMode === 'reports') || (legacyCurM2 && legacyCurM2.style.display === 'flex'));
    if (!isCur2Open) {
        window.showLiveCallFloatBanner(window._lastActiveCallName || 'Active Call', savedPhone || '', 'active');
    }
};

window.handleDetectedNativeCall = async function (phoneOrName, direction, partyNameHint) {
    if (typeof window.hasCRMAccess === 'function' && !window.hasCRMAccess()) return;
    if (localStorage.getItem('ds_call_popup_enabled') === 'false') return;

    var rawCheck = String((partyNameHint || '') + ' ' + (phoneOrName || '')).toUpperCase();
    if (rawCheck.includes('RECORD') || rawCheck.includes('AUDIO') || rawCheck.includes('VOICE') ||
        rawCheck.includes('SAVED') || rawCheck.includes('SAVING') || rawCheck.includes('.M4A') ||
        rawCheck.includes('.MP3') || rawCheck.includes('.WAV') || rawCheck.includes('.AMR')) {
        return;
    }
    if (window.Capacitor && window.Capacitor.isNativePlatform() && window.Capacitor.Plugins && window.Capacitor.Plugins.CallMonitor && typeof window.Capacitor.Plugins.CallMonitor.getCallState === 'function') {
        try {
            var st = await window.Capacitor.Plugins.CallMonitor.getCallState();
            if (st && !st.isInCall && direction !== 'incoming' && direction !== 'outgoing') {
                return false;
            }
        } catch (e) { }
    }
    var inputStr = String(phoneOrName || '').trim();
    if (!inputStr) return;

    var p10 = inputStr.replace(/\D/g, '').slice(-10);

    // Strictly require a valid 10-digit phone number. Do not match calls by similar or fuzzy name!
    if (p10.length !== 10) {
        return;
    }

    window._lastActiveCallPhone = p10;
    try { localStorage.setItem('ds_last_active_call_phone', p10); } catch (e) { }
    if (partyNameHint) {
        window._lastActiveCallName = partyNameHint;
    }

    // Push caller phone to PC IMMEDIATELY on ring (0ms, before waiting for directory downloads/UI)
    if ((direction === 'incoming' || direction === 'outgoing' || direction === 'active') && typeof window._pushLiveCallToCloudSync === 'function') {
        window._pushLiveCallToCloudSync({
            active: true,
            phone: p10,
            partyCode: '',
            partyName: partyNameHint || ('+91 ' + p10),
            partyKind: 'lookup_on_pc',
            direction: direction || 'incoming'
        });
    }

    var list = window._compiledCustomersList || [];
    if ((!list || list.length === 0) && typeof window.loadAccountingDirectoryData === 'function') {
        try {
            await window.loadAccountingDirectoryData(false);
            list = window._compiledCustomersList || [];
        } catch (e) { }
    }

    var allMatches = list.filter(function (c) {
        var rawList = Array.isArray(c.cleanPhones) && c.cleanPhones.length ? c.cleanPhones : (Array.isArray(c.phones) && c.phones.length ? c.phones : (c.p || c.phone ? [c.p || c.phone] : []));
        return rawList.some(function (num) { return String(num || '').replace(/\D/g, '').slice(-10) === p10; });
    });
    if (allMatches.length === 0 && window._customerDirectoryMaster && window._customerDirectoryMaster.length > 0) {
        allMatches = window._customerDirectoryMaster.filter(function (c) {
            var rawList = Array.isArray(c.cleanPhones) && c.cleanPhones.length ? c.cleanPhones : (Array.isArray(c.phones) && c.phones.length ? c.phones : (c.p || c.phone ? [c.p || c.phone] : []));
            return rawList.some(function (num) { return String(num || '').replace(/\D/g, '').slice(-10) === p10; });
        });
    }

    var isSupplierHint = /^\s*(?:Mill:|JW:)/i.test(String(partyNameHint || ''));
    if ((!window._mjData || window._mjData.empty) && typeof window.loadMillJobWorkData === 'function' && (allMatches.length === 0 || isSupplierHint)) {
        try {
            await window.loadMillJobWorkData(false);
        } catch (e) { }
    }
    var supMatches = [];
    if (window._mjData && Array.isArray(window._mjData.suppliers)) {
        supMatches = window._mjData.suppliers.filter(function (s) {
            if (!s) return false;
            var rawL = Array.isArray(s.ps) && s.ps.length ? s.ps : (s.p ? [s.p] : []);
            return rawL.some(function (num) { return String(num || '').replace(/\D/g, '').slice(-10) === p10; });
        });
    }

    // STRICT: Only search and give report by phone number. Still mirror active phone calls to Desktop even if unlinked.
    if (allMatches.length === 0 && supMatches.length === 0) {
        if ((direction === 'incoming' || direction === 'outgoing' || direction === 'active') && p10.length === 10 && typeof window._pushLiveCallToCloudSync === 'function') {
            window._pushLiveCallToCloudSync({ active: true, phone: p10, partyCode: p10, partyName: partyNameHint || ('+91 ' + p10), partyKind: 'phone', direction: direction });
        }
        return false;
    }

    // Pure Supplier (Mill / Job Work) or explicit Supplier hint -> open Supplier Report directly (common-phone customers stay merged in the same window)
    if ((allMatches.length === 0 || isSupplierHint) && supMatches.length > 0) {
        var supPick = supMatches[0];
        var mPendArr = (window._mjData && Array.isArray(window._mjData.m_pend)) ? window._mjData.m_pend : [];
        var jPendArr = (window._mjData && Array.isArray(window._mjData.j_pend)) ? window._mjData.j_pend : [];
        var gPurArr = (window._mjData && Array.isArray(window._mjData.g_pur)) ? window._mjData.g_pur : [];
        var fPurArr = (window._mjData && Array.isArray(window._mjData.f_pur)) ? window._mjData.f_pur : [];
        if (supMatches.length > 1) {
            var withPend = supMatches.find(function (s) {
                var sk = String(s.n || s.c || '').trim().toUpperCase();
                return mPendArr.some(function (r) { return String(r.mill || '').trim().toUpperCase() === sk; })
                    || jPendArr.some(function (r) { return String(r.party || '').trim().toUpperCase() === sk; })
                    || fPurArr.some(function (r) { return String(r.party || '').trim().toUpperCase() === sk; })
                    || gPurArr.some(function (r) { return String(r.party || '').trim().toUpperCase() === sk; });
            });
            if (withPend) supPick = withPend;
        }
        var supName = String(supPick.n || supPick.c || '').trim();
        var supUp = supName.toUpperCase();
        var hasMill = mPendArr.some(function (r) { return String(r.mill || '').trim().toUpperCase() === supUp; });
        var hasJw = jPendArr.some(function (r) { return String(r.party || '').trim().toUpperCase() === supUp; });
        var hasFpur = fPurArr.some(function (r) { return String(r.party || '').trim().toUpperCase() === supUp; });
        var hasGpur = gPurArr.some(function (r) { return String(r.party || '').trim().toUpperCase() === supUp; });
        var rawGrp = String(supPick.grp || '').toUpperCase();
        var supGrp = (/^\s*JW:/i.test(String(partyNameHint || '')) || (!hasMill && (hasJw || rawGrp.indexOf('JOB') !== -1)))
            ? 'JOBWORK'
            : (hasFpur && !hasMill && !hasGpur ? 'FINISH PUR' : (hasGpur && !hasMill ? 'GREY PUR' : (rawGrp || 'MILL')));
        var supPrefPhone = (p10.length === 10) ? p10 : String((Array.isArray(supPick.ps) && supPick.ps[0]) || supPick.p || '').replace(/\D/g, '').slice(-10);

        window._lastActiveCallName = supName;
        var wasLiveCall = Boolean(window._currentReportIsLiveCall);
        window._currentReportIsLiveCall = true;
        window.showLiveCallFloatBanner((supGrp === 'JOBWORK' ? 'JW: ' : 'Mill: ') + supName, supPrefPhone, direction);
        if (typeof window._pushLiveCallToCloudSync === 'function') {
            window._pushLiveCallToCloudSync({ active: true, phone: supPrefPhone, partyCode: supName, partyName: supName, partyKind: 'supplier', supplierGroup: supGrp, direction: direction });
        }

        if (typeof window.openSupplierFromDirectory === 'function') {
            var curM = document.getElementById('customerWorkspaceModal') || document.getElementById('customerDetailReportsModal');
            var curIsOpen = Boolean(curM && curM.style.display === 'flex' && (!curM.id || curM.id !== 'customerWorkspaceModal' || window._wsActiveMode === 'reports'));
            var curMjParty = String(window._mjSelectedParty || '').trim().toUpperCase();
            if (!curIsOpen || curMjParty !== supUp || !wasLiveCall) {
                await window.openSupplierFromDirectory(encodeURIComponent(supName), encodeURIComponent(supGrp), true);
            }
        }
        return true;
    }

    var agentMatch = allMatches.find(function (c) {
        return Boolean(c.role === 'agent' || c.isAgent || (c.c && String(c.c).startsWith('AG')));
    });

    var matched = allMatches[0] || null;
    var targetCode = matched ? matched.c : (p10.length === 10 ? p10 : inputStr);
    var matchedPhone = (matched && (matched.p || (Array.isArray(matched.cleanPhones) && matched.cleanPhones[0]) || (Array.isArray(matched.phones) && matched.phones[0]))) || '';
    var rawMatched10 = String(matchedPhone).replace(/\D/g, '').slice(-10);
    var dispPhone = (p10.length === 10) ? p10 : (rawMatched10.length === 10 ? rawMatched10 : '');

    if (agentMatch) {
        var agName = agentMatch.n || agentMatch.name || agentMatch.c;
        var agStation = agentMatch.ct || agentMatch.station || '';
        var dispName = '🤝 Agent: ' + agName + (agStation ? ` (${agStation})` : '');
        if (agentMatch.n) window._lastActiveCallName = agentMatch.n;

        // Auto-select agent on main page select party
        if (typeof window.selectPartyForOrder === 'function') {
            window.selectPartyForOrder(agentMatch);
        }

        window.showLiveCallFloatBanner(dispName, dispPhone, direction);
        if (typeof window._pushLiveCallToCloudSync === 'function') {
            window._pushLiveCallToCloudSync({ active: true, phone: dispPhone, partyCode: agentMatch.c, partyName: agName, partyKind: 'agent', direction: direction });
        }

        if (typeof window.openCustomerReportsModal === 'function') {
            var curM = document.getElementById('customerWorkspaceModal') || document.getElementById('customerDetailReportsModal');
            var curIsOpen = Boolean(curM && curM.style.display === 'flex' && (!curM.id || curM.id !== 'customerWorkspaceModal' || window._wsActiveMode === 'reports'));
            var curCode = window._currentReportingCustomer ? window._currentReportingCustomer.c : null;
            if (!curIsOpen || curCode !== agentMatch.c || !window._currentReportIsLiveCall) {
                window.openCustomerReportsModal(agentMatch.c, true);
            }
        }
    } else if (allMatches.length > 1) {
        // Customer with multiple accounts: pick the account with Highest Ledger Balance
        var getMatchLedBal = function (acc) {
            var accCode = window.sanitizeDocId ? window.sanitizeDocId(acc.c) : String(acc.c).replace(/[\/\.\s]/g, '_');
            var rep = window._accountingReportsCache && window._accountingReportsCache[accCode];
            var calc = Math.abs(window.computeAccountOsBalance ? window.computeAccountOsBalance(acc, rep) : 0);
            return Math.max(calc, Math.abs(Number(acc.b) || 0), Number(acc.pb) || 0);
        };
        var rankedMatches = allMatches.slice().sort(function (a, b) {
            var ba = getMatchLedBal(a), bb = getMatchLedBal(b);
            if (bb !== ba) return bb - ba;
            if (Boolean(b.isLinked) !== Boolean(a.isLinked)) return b.isLinked ? 1 : -1;
            return String(b.lastBillDate || '').localeCompare(String(a.lastBillDate || ''));
        });
        var accountWithLastBilling = rankedMatches[0] || allMatches[0];

        // Auto-select the highest ledger balance account on main page
        if (typeof window.selectPartyForOrder === 'function') {
            window.selectPartyForOrder(accountWithLastBilling);
        }

        var dispName = (accountWithLastBilling.n || accountWithLastBilling.name) + ` (${allMatches.length} Accounts)`;
        if (accountWithLastBilling.n) window._lastActiveCallName = accountWithLastBilling.n;

        window.showLiveCallFloatBanner(dispName, dispPhone, direction);
        if (typeof window._pushLiveCallToCloudSync === 'function') {
            window._pushLiveCallToCloudSync({ active: true, phone: dispPhone, partyCode: accountWithLastBilling.c, partyName: accountWithLastBilling.n || accountWithLastBilling.name, partyKind: 'customer', sisterCodes: allMatches.map(function (a) { return a.c; }).filter(Boolean), direction: direction });
        }

        // Open reports modal with all accounts merged
        if (typeof window.openCustomerReportsModal === 'function') {
            window.openCustomerReportsModal(accountWithLastBilling.c, true, allMatches);
        }
    } else if (allMatches.length === 1) {
        var singleCust = allMatches[0];
        // Auto-select calling customer on main page
        if (typeof window.selectPartyForOrder === 'function') {
            window.selectPartyForOrder(singleCust);
        }

        var dispName = singleCust.n || singleCust.name;
        if (singleCust.n) window._lastActiveCallName = singleCust.n;

        window.showLiveCallFloatBanner(dispName, dispPhone, direction);
        if (typeof window._pushLiveCallToCloudSync === 'function') {
            window._pushLiveCallToCloudSync({ active: true, phone: dispPhone, partyCode: singleCust.c, partyName: singleCust.n || singleCust.name, partyKind: 'customer', direction: direction });
        }

        if (typeof window.openCustomerReportsModal === 'function') {
            var curM = document.getElementById('customerWorkspaceModal') || document.getElementById('customerDetailReportsModal');
            var curIsOpen = Boolean(curM && curM.style.display === 'flex' && (!curM.id || curM.id !== 'customerWorkspaceModal' || window._wsActiveMode === 'reports'));
            var curCode = window._currentReportingCustomer ? window._currentReportingCustomer.c : null;
            if (!curIsOpen || curCode !== singleCust.c || !window._currentReportIsLiveCall) {
                window.openCustomerReportsModal(singleCust.c, true);
            }
        }
    } else {
        // Number is not in the ERP software database: Do not fetch or open reports in the APK
        return false;
    }
    return true;
};

window.handleDetectedLiveCall = window.handleDetectedNativeCall;

window.handleLiveDetectedCall = function (phone) {
    if (typeof window.handleDetectedNativeCall === 'function') {
        window.handleDetectedNativeCall(phone, 'incoming');
    }
};

window.checkLastDetectedCallOnResume = function () {
    if (typeof window.checkLiveCallOnResume === 'function') {
        window.checkLiveCallOnResume();
    }
};

window.isCallPopupEnabled = function () {
    return localStorage.getItem('ds_call_popup_enabled') !== 'false';
};

window.areCallPopupPermissionsReady = function (st) {
    return Boolean(st && st.held && st.notificationListenerEnabled && st.notificationsGranted !== false);
};

window.refreshCallPopupStatus = async function () {
    var hasTeam = Boolean(window.isSuperAdmin || (window.hasCRMAccess && window.hasCRMAccess()));
    var plugin = (hasTeam && window.Capacitor && window.Capacitor.isNativePlatform() && window.Capacitor.Plugins) ? window.Capacitor.Plugins.CallMonitor : null;
    if (!plugin) return null;
    try {
        if (typeof plugin.getPopupEnabled === 'function') {
            var pRes = await plugin.getPopupEnabled().catch(function () { return null; });
            if (pRes && pRes.enabled !== undefined) {
                localStorage.setItem('ds_call_popup_enabled', pRes.enabled ? 'true' : 'false');
            }
        }
        if (typeof plugin.checkCallerIdRole === 'function') {
            var st = await plugin.checkCallerIdRole().catch(function () { return null; });
            if (st) window._callPopupRoleStatus = st;
        }
    } catch (e) { }
    window.updateCallPopupToggleUI(true);
    return window._callPopupRoleStatus || null;
};

window.updateCallPopupToggleUI = function (skipNativeRefresh) {
    var btn = document.getElementById('btnToggleCallPopup');
    var icon = document.getElementById('iconToggleCallPopup');
    var text = document.getElementById('textToggleCallPopup');
    if (!btn) return;
    var isNativeCap = Boolean(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
    var hasTeam = Boolean(window.isSuperAdmin || (window.hasCRMAccess && window.hasCRMAccess()));
    if (!hasTeam || !isNativeCap) {
        btn.style.display = 'none';
        return;
    }
    btn.style.display = 'inline-flex';
    var enabled = window.isCallPopupEnabled();
    if (!skipNativeRefresh && isNativeCap && !window._callPopupStatusRefreshing) {
        window._callPopupStatusRefreshing = true;
        Promise.resolve(window.refreshCallPopupStatus()).finally(function () {
            setTimeout(function () { window._callPopupStatusRefreshing = false; }, 1500);
        });
    }
    var st = window._callPopupRoleStatus;
    var needsSetup = Boolean(enabled && isNativeCap && st && !window.areCallPopupPermissionsReady(st));
    if (needsSetup) {
        btn.style.background = '#fffbeb';
        btn.style.borderColor = '#d97706';
        btn.style.color = '#b45309';
        if (icon) icon.className = 'fas fa-exclamation-triangle';
        if (text) text.innerText = 'Setup';
    } else if (enabled) {
        btn.style.background = '#f0fdf4';
        btn.style.borderColor = '#16a34a';
        btn.style.color = '#16a34a';
        if (icon) icon.className = 'fas fa-toggle-on';
        if (text) text.innerText = 'Popup';
    } else {
        btn.style.background = '#fef2f2';
        btn.style.borderColor = '#dc2626';
        btn.style.color = '#dc2626';
        if (icon) icon.className = 'fas fa-toggle-off';
        if (text) text.innerText = 'Off';
    }
};

window.showCallPermissionsStatusModal = async function (stOverride) {
    var plugin = (window.Capacitor && window.Capacitor.isNativePlatform() && window.Capacitor.Plugins) ? window.Capacitor.Plugins.CallMonitor : null;
    var st = stOverride || null;
    if (!st && plugin && typeof plugin.checkCallerIdRole === 'function') {
        try { st = await plugin.checkCallerIdRole(); } catch (e) { }
    }
    if (st) window._callPopupRoleStatus = st;
    window.updateCallPopupToggleUI(true);

    var modal = document.getElementById('dsCallPermCheckModal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'dsCallPermCheckModal';
        modal.style.cssText = 'position:fixed; inset:0; background:rgba(15,23,42,0.58); z-index:10090; display:flex; align-items:center; justify-content:center; padding:14px;';
        document.body.appendChild(modal);
    }

    var held = Boolean(st && st.held);
    var notif = Boolean(st && st.notificationsGranted !== false);
    var listener = Boolean(st && st.notificationListenerEnabled);
    var allOk = held && notif && listener;

    function rowHtml(ok, title, sub, btnHtml) {
        return `<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:8px 10px; border-radius:8px; border:1px solid ${ok ? '#bbf7d0' : '#fecaca'}; background:${ok ? '#f0fdf4' : '#fef2f2'}; margin-bottom:7px;">
            <div style="min-width:0; flex:1;">
                <div style="font-size:12px; font-weight:700; color:#0f172a;">${ok ? '✅' : '❌'} ${title}</div>
                <div style="font-size:10.5px; color:#475569; margin-top:2px; line-height:1.3;">${sub}</div>
            </div>
            ${btnHtml || ''}
        </div>`;
    }

    modal.innerHTML = `<div style="background:#fff; border-radius:12px; max-width:410px; width:100%; padding:14px; box-shadow:0 18px 40px rgba(0,0,0,0.28); font-family:inherit;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
            <div style="font-weight:800; font-size:14px; color:#0f172a;">📞 Live Call Permissions Check</div>
            <button type="button" onclick="var m=document.getElementById('dsCallPermCheckModal'); if(m) m.style.display='none';" style="background:none; border:none; font-size:18px; color:#64748b; cursor:pointer; padding:0 4px;">&times;</button>
        </div>
        <div style="font-size:11px; color:#475569; margin-bottom:10px; line-height:1.35;">
            ${allOk
                ? '<span style="color:#15803d; font-weight:700;">All 3 permissions are active!</span> Incoming &amp; outgoing party calls will open reports automatically.'
                : '<span style="color:#b91c1c; font-weight:700;">Action needed:</span> Please enable the ❌ permission(s) below so calls are detected reliably.'}
        </div>
        ${rowHtml(
            held,
            '1. Caller ID &amp; Spam App',
            held ? 'Granted — detects incoming/outgoing numbers on ring.' : 'Required so Android sends incoming &amp; outgoing numbers before pickup.',
            held ? '<span style="font-size:10.5px; font-weight:700; color:#15803d;">Ready</span>' : '<button type="button" onclick="window._fixCallPermRole()" style="background:#be185d; color:#fff; border:none; border-radius:6px; padding:5px 9px; font-size:11px; font-weight:700; cursor:pointer; white-space:nowrap;">Turn ON</button>'
        )}
        ${rowHtml(
            listener,
            '2. Notification Access',
            listener
                ? 'Granted for <b>Durga Sarees Call Assistant</b> (works alongside Notisave).'
                : 'Needed to read live dialer calls (especially saved contacts &amp; outgoing calls).',
            listener ? '<span style="font-size:10.5px; font-weight:700; color:#15803d;">Ready</span>' : '<button type="button" onclick="window._fixCallPermListener()" style="background:#2563eb; color:#fff; border:none; border-radius:6px; padding:5px 9px; font-size:11px; font-weight:700; cursor:pointer; white-space:nowrap;">Open Settings</button>'
        )}
        ${rowHtml(
            notif,
            '3. App Notifications',
            notif ? 'Granted — live call alert banner can be shown.' : 'Needed to show call alerts on your phone.',
            notif ? '<span style="font-size:10.5px; font-weight:700; color:#15803d;">Ready</span>' : '<button type="button" onclick="window._fixCallPermRole()" style="background:#d97706; color:#fff; border:none; border-radius:6px; padding:5px 9px; font-size:11px; font-weight:700; cursor:pointer; white-space:nowrap;">Allow</button>'
        )}
        <div style="background:#f8fafc; border:1px solid #cbd5e1; border-radius:8px; padding:8px 10px; font-size:10.5px; color:#334155; line-height:1.4; margin-top:4px;">
            <b>How to turn ON Notification Access (even with Notisave installed):</b><br>
            1. Tap <b>Open Settings</b> above (or open Phone <i>Settings → Apps → Special app access → Notification read / access</i>).<br>
            2. Scroll and turn ON <b>Durga Sarees Call Assistant</b> (keep <b>Notisave</b> ON too — both work together).<br>
            3. <i>If the switch is greyed out (Android 13/14/15):</i> open Phone <i>Settings → Apps → Durga Sarees → tap <b>⋮</b> (top right) → <b>Allow restricted settings</b></i>, then turn ON <b>Durga Sarees Call Assistant</b>.
        </div>
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-top:10px;">
            <button type="button" onclick="window.showCallPermissionsStatusModal()" style="flex:1; background:#f1f5f9; color:#0f172a; border:1px solid #cbd5e1; border-radius:7px; padding:7px 10px; font-size:11.5px; font-weight:700; cursor:pointer;">🔄 Re-check Now</button>
            <button type="button" onclick="var m=document.getElementById('dsCallPermCheckModal'); if(m) m.style.display='none';" style="flex:1; background:#16a34a; color:#fff; border:none; border-radius:7px; padding:7px 10px; font-size:11.5px; font-weight:700; cursor:pointer;">Done</button>
        </div>
    </div>`;
    modal.style.display = 'flex';
};

window._fixCallPermRole = async function () {
    var plugin = (window.Capacitor && window.Capacitor.isNativePlatform() && window.Capacitor.Plugins) ? window.Capacitor.Plugins.CallMonitor : null;
    if (!plugin) return;
    try {
        var fn = (typeof plugin.requestCallerIdRole === 'function') ? plugin.requestCallerIdRole : plugin.requestCallScreeningRole;
        if (fn) await fn.call(plugin);
    } catch (e) { }
    await window.showCallPermissionsStatusModal();
};

window._fixCallPermListener = async function () {
    var plugin = (window.Capacitor && window.Capacitor.isNativePlatform() && window.Capacitor.Plugins) ? window.Capacitor.Plugins.CallMonitor : null;
    if (!plugin || typeof plugin.requestNotificationListener !== 'function') return;
    try {
        await plugin.requestNotificationListener();
    } catch (e) { }
    setTimeout(function () {
        var m = document.getElementById('dsCallPermCheckModal');
        if (m && m.style.display === 'flex') window.showCallPermissionsStatusModal();
    }, 800);
};

window.toggleCallPopupSetting = async function () {
    if (!window.isSuperAdmin && !(window.hasCRMAccess && window.hasCRMAccess())) {
        alert("🔒 Team CRM access required.");
        return;
    }
    var plugin = (window.Capacitor && window.Capacitor.isNativePlatform() && window.Capacitor.Plugins) ? window.Capacitor.Plugins.CallMonitor : null;
    var currentlyEnabled = window.isCallPopupEnabled();
    if (currentlyEnabled && plugin && typeof plugin.checkCallerIdRole === 'function') {
        try {
            var curRoleSt = await plugin.checkCallerIdRole();
            if (curRoleSt) window._callPopupRoleStatus = curRoleSt;
            if (curRoleSt && !window.areCallPopupPermissionsReady(curRoleSt)) {
                // Re-checked live permissions while ON and found missing access (e.g. after installing Notisave) -> keep ON & open fix checklist
                try { localStorage.setItem('ds_call_popup_enabled', 'true'); } catch (e) { }
                if (typeof plugin.setPopupEnabled === 'function') {
                    await plugin.setPopupEnabled({ enabled: true }).catch(function () { });
                }
                window.updateCallPopupToggleUI(true);
                await window.showCallPermissionsStatusModal(curRoleSt);
                return;
            }
        } catch (ce) { }
    }

    var newState = !currentlyEnabled;
    try {
        localStorage.setItem('ds_call_popup_enabled', newState ? 'true' : 'false');
    } catch (e) { }

    if (plugin && typeof plugin.setPopupEnabled === 'function') {
        try {
            await plugin.setPopupEnabled({ enabled: newState });
        } catch (e) {
            console.warn("CallMonitor.setPopupEnabled error:", e);
        }
    }

    window.updateCallPopupToggleUI(true);
    if (newState && plugin && typeof plugin.checkCallerIdRole === 'function') {
        try {
            var roleStatus = await plugin.checkCallerIdRole();
            if (roleStatus) window._callPopupRoleStatus = roleStatus;
            window.updateCallPopupToggleUI(true);
            if (roleStatus && !window.areCallPopupPermissionsReady(roleStatus)) {
                await window.showCallPermissionsStatusModal(roleStatus);
                return;
            }
            alert("✅ Call Popup ENABLED!\n\nAll permissions verified:\n• Caller ID & Spam App: ✅\n• Notification Access (Durga Sarees Call Assistant): ✅\n• App Notifications: ✅");
            return;
        } catch (roleErr) { }
    }
    var msg = newState ? "✅ Call Popup ENABLED.\n\nParty reports will pop up when an ERP customer calls." : "⏸️ Call Popup DISABLED.\n\nNo automatic call popups will appear.";
    alert(msg);
};

window.enableCallPopupSuperAdmin = async function () {
    if (!window.isSuperAdmin && !(window.hasCRMAccess && window.hasCRMAccess())) {
        alert("🔒 Team CRM access required.");
        return;
    }
    if (!window.Capacitor || !window.Capacitor.isNativePlatform()) {
        alert("Auto Call Popup is available on the Android app.");
        return;
    }
    var plugin = window.Capacitor.Plugins && window.Capacitor.Plugins.CallMonitor;
    if (!plugin || (typeof plugin.requestCallerIdRole !== 'function' && typeof plugin.requestCallScreeningRole !== 'function')) {
        alert("Please install the latest APK update for Live Call Popup.");
        return;
    }
    try {
        var fn = (typeof plugin.requestCallerIdRole === 'function') ? plugin.requestCallerIdRole : plugin.requestCallScreeningRole;
        await fn.call(plugin);

        if (typeof plugin.checkCallerIdRole === 'function') {
            var st = await plugin.checkCallerIdRole();
            if (st) window._callPopupRoleStatus = st;
            window.updateCallPopupToggleUI(true);
            if (st && !window.areCallPopupPermissionsReady(st)) {
                await window.showCallPermissionsStatusModal(st);
            } else if (st && window.areCallPopupPermissionsReady(st)) {
                var banner = document.getElementById('enableCallPopupBanner');
                if (banner) banner.style.display = 'none';
                alert("✅ Caller ID & Live Call Catching is ACTIVE!\n\nIncoming & outgoing party calls will automatically open Customer Reports with 1-tap CRM.");
            }
        }
    } catch (e) {
        alert("Error requesting Caller ID permission: " + (e.message || e));
    }
};

window.enableNativeCallScreening = async function () {
    await window.enableCallPopupSuperAdmin();
};

window.getRecentSalesItems = function (rep, maxCount) {
    if (!rep) return [];
    var rawFs = rep.finishSales || rep.fs || [];
    if (!Array.isArray(rawFs) || rawFs.length === 0) return [];
    var filtered = rawFs.filter(function (r) {
        var b = String((Array.isArray(r) ? r[1] : r.bno) || '').toUpperCase();
        return !(b.includes('/CS') || b.includes('/GR') || b.includes('/CN') || b.includes('/CR') || b.endsWith('CS') || b.endsWith('GR'));
    });
    if (filtered.length === 0) return [];
    var billMeta = {};
    filtered.forEach(function (r) {
        var bno = String((Array.isArray(r) ? r[1] : r.bno) || '').trim();
        if (!bno) return;
        var lr = String((Array.isArray(r) ? r[13] : r.lrNo) || '').trim();
        var tr = String((Array.isArray(r) ? r[12] : r.transport) || '').trim();
        if (!billMeta[bno]) billMeta[bno] = { lrNo: lr, transport: tr };
        else {
            if (!billMeta[bno].lrNo && lr) billMeta[bno].lrNo = lr;
            if (!billMeta[bno].transport && tr) billMeta[bno].transport = tr;
        }
    });
    var sorted = filtered.slice().sort(function (a, b) {
        var da = String((Array.isArray(a) ? a[0] : a.date) || '');
        var db = String((Array.isArray(b) ? b[0] : b.date) || '');
        var dc = db.localeCompare(da);
        if (dc !== 0) return dc;
        return String((Array.isArray(b) ? b[1] : b.bno) || '').localeCompare(String((Array.isArray(a) ? a[1] : a.bno) || ''));
    });
    return sorted.slice(0, maxCount || 3).map(function (r) {
        var dStr = String((Array.isArray(r) ? r[0] : r.date) || '');
        var dp = dStr.split('-');
        var shortDate = (dp.length === 3) ? (dp[2] + '/' + dp[1]) : dStr;
        var bno = String((Array.isArray(r) ? r[1] : r.bno) || '').trim();
        var meta = billMeta[bno] || {};
        return {
            date: dStr,
            shortDate: shortDate,
            billNo: bno,
            item: String((Array.isArray(r) ? r[2] : r.item) || '').trim(),
            pcs: Number((Array.isArray(r) ? r[6] : r.pcs) || 0) || 0,
            mtr: Number((Array.isArray(r) ? r[7] : r.mtr) || 0) || 0,
            rate: Number((Array.isArray(r) ? r[8] : r.rate) || 0) || 0,
            lrNo: String((Array.isArray(r) ? r[13] : r.lrNo) || meta.lrNo || '').trim(),
            transport: String((Array.isArray(r) ? r[12] : r.transport) || meta.transport || '').trim()
        };
    });
};

window.syncCallerDirectoryToNative = async function () {
    if ((!window.isSuperAdmin && !(window.hasCRMAccess && window.hasCRMAccess())) || !window.Capacitor || !window.Capacitor.isNativePlatform()) return;
    var plugin = window.Capacitor.Plugins && window.Capacitor.Plugins.CallMonitor;
    if (!plugin || typeof plugin.syncCallerDirectory !== 'function') return;

    var list = window._compiledCustomersList || [];
    if (!list || list.length === 0) return;

    var activeAgentKeys = new Set();
    list.forEach(function (x) {
        var xOs = Math.abs(parseFloat(x.b) || 0) > 0 || (parseInt(x.pb, 10) || 0) > 0;
        var xSales = (parseFloat(x.totDr || x.totalDebit || x.totalSales || 0) || 0) > 0 || x.hs === true || (parseInt(x.sbills, 10) || 0) > 0;
        if (xOs || xSales) {
            var agN = String(x.ag || x.agent || '').trim().toUpperCase();
            if (agN) activeAgentKeys.add(agN);
        }
    });

    var phoneMap = {};
    var phoneHasActivity = {};
    var salesHints = {};
    list.forEach(function (c) {
        var isAg = Boolean(c.role === 'agent' || c.isAgent || c.atype === '12');
        var pName = (c.n || c.name || c.firm || c.c || '').trim();
        var pStation = (c.ct || c.station || '').trim();
        var pAgent = (c.ag || c.agent || '').trim();
        var displayName = (isAg ? '★ Agent: ' : '') + pName + (pStation ? ' [' + pStation + ']' : '') + (pAgent && !isAg ? ' (Ag: ' + pAgent + ')' : '');

        var sales = parseFloat(c.totDr || c.totalDebit || c.totalSales || 0) || 0;
        var docId = window.sanitizeDocId ? window.sanitizeDocId(c.c) : String(c.c).replace(/[\/\.\s]/g, '_');
        var cachedRep = window._accountingReportsCache && window._accountingReportsCache[docId];
        if (!cachedRep) {
            try {
                var rawRep = localStorage.getItem("ds_rep_cache_" + docId);
                if (rawRep) {
                    var parsedRep = JSON.parse(rawRep);
                    if (parsedRep && parsedRep.data) cachedRep = parsedRep.data;
                }
            } catch (e) { }
        }
        if (cachedRep && cachedRep.finishSales && cachedRep.finishSales.length > 0) {
            var fsAmt = cachedRep.finishSales.reduce(function (tot, r) { return tot + (parseFloat(r[7] || r[6] || 0) || 0); }, 0);
            if (fsAmt > sales) sales = fsAmt;
        }

        var hasOs = Math.abs(parseFloat(c.b) || 0) > 0 || (parseInt(c.pb, 10) || 0) > 0 || Boolean(cachedRep && cachedRep.outstanding && cachedRep.outstanding.length > 0);
        var hasSales = sales > 0 || c.hs === true || (parseInt(c.sbills, 10) || 0) > 0 || Boolean(cachedRep && cachedRep.finishSales && cachedRep.finishSales.length > 0);
        var agUpper = pName.toUpperCase();
        var codeUpper = String(c.c || '').trim().toUpperCase();
        var hasActivity = hasOs || hasSales || (isAg && (activeAgentKeys.has(agUpper) || activeAgentKeys.has(codeUpper)));

        var hintText = '';
        if (cachedRep && cachedRep.finishSales && cachedRep.finishSales.length > 0) {
            var recItems = window.getRecentSalesItems(cachedRep, 3);
            if (recItems.length > 0) {
                hintText = recItems.map(function (s) {
                    var qStr = s.pcs ? (s.pcs + 'pc') : (s.mtr ? (Math.round(s.mtr) + 'm') : '');
                    var rStr = s.rate ? ('@' + Math.round(s.rate)) : '';
                    return s.shortDate + ' ' + (s.item || 'Sale') + (qStr || rStr ? ' ' + qStr + rStr : '') + (s.lrNo ? ' • LR:' + s.lrNo : '') + (s.transport ? ' (' + s.transport.slice(0, 8) + ')' : '');
                }).join('\n');
            }
        }

        var rawPhones = Array.isArray(c.cleanPhones) && c.cleanPhones.length ? c.cleanPhones : (Array.isArray(c.phones) && c.phones.length ? c.phones : (c.p ? [c.p] : []));
        rawPhones.forEach(function (ph) {
            var p10 = String(ph || '').replace(/\D/g, '').slice(-10);
            if (p10.length === 10) {
                if (hasActivity) phoneHasActivity[p10] = true;
                else if (phoneHasActivity[p10] === undefined) phoneHasActivity[p10] = false;
                if (hintText && !salesHints[p10]) salesHints[p10] = hintText;

                var existing = phoneMap[p10];
                if (!existing) {
                    phoneMap[p10] = { name: displayName, sales: sales, isAgent: isAg };
                } else {
                    if (isAg && !existing.isAgent) {
                        phoneMap[p10] = { name: displayName, sales: sales, isAgent: isAg };
                    } else if (!existing.isAgent && sales > existing.sales) {
                        phoneMap[p10] = { name: displayName, sales: sales, isAgent: isAg };
                    }
                }
            }
        });
    });

    // Include Mill & Job Work Suppliers with quality-wise pending pcs totals in caller notification
    var mjData = window._mjData;
    if (!mjData && typeof window.loadMillJobWorkData === 'function') {
        try { mjData = await window.loadMillJobWorkData(false, true); } catch (e) { mjData = null; }
    }
    if (mjData && Array.isArray(mjData.suppliers) && mjData.suppliers.length > 0) {
        function buildSupPendMap(rows, partyKey, pcsKey) {
            var map = {};
            (rows || []).forEach(function (r) {
                var nm = String((r && r[partyKey]) || '').trim().toUpperCase();
                var pcs = Number(r && r[pcsKey]) || 0;
                if (!nm || pcs <= 0) return;
                var ql = String((r && r.ql) || 'OTHER').trim();
                if (!map[nm]) map[nm] = { total: 0, quals: {} };
                map[nm].total += pcs;
                map[nm].quals[ql] = (map[nm].quals[ql] || 0) + pcs;
            });
            return map;
        }
        function formatSupPendLine(prefix, rec) {
            if (!rec || rec.total <= 0) return '';
            var sortedQ = Object.keys(rec.quals).sort(function (a, b) { return rec.quals[b] - rec.quals[a]; });
            var topQ = sortedQ.slice(0, 6).map(function (q) { return q + ': ' + Math.round(rec.quals[q]) + ' pc'; }).join(', ');
            if (sortedQ.length > 6) topQ += ' +' + (sortedQ.length - 6) + ' more';
            return prefix + ': ' + Math.round(rec.total) + ' pc | ' + topQ;
        }
        var millPendMap = buildSupPendMap(mjData.m_pend, 'mill', 'ppcs');
        var jwPendMap = buildSupPendMap(mjData.j_pend, 'party', 'bp');
        var gPurCntMap = {}, fPurCntMap = {};
        (mjData.g_pur || []).forEach(function (r) { var k = r && r.party ? String(r.party).trim().toUpperCase() : ''; if (k) gPurCntMap[k] = (gPurCntMap[k] || 0) + 1; });
        (mjData.f_pur || []).forEach(function (r) { var k = r && r.party ? String(r.party).trim().toUpperCase() : ''; if (k) fPurCntMap[k] = (fPurCntMap[k] || 0) + 1; });

        mjData.suppliers.forEach(function (s) {
            if (!s) return;
            var sName = String(s.n || s.c || '').trim();
            if (!sName) return;
            var sKey = sName.toUpperCase();
            var mLine = formatSupPendLine('Mill Pend', millPendMap[sKey]);
            var jLine = formatSupPendLine('JW Pend', jwPendMap[sKey]);
            var fpCnt = fPurCntMap[sKey] || 0;
            var gpCnt = gPurCntMap[sKey] || 0;
            var fLine = fpCnt > 0 ? ('Finish Pur: ' + fpCnt + ' bill' + (fpCnt > 1 ? 's' : '')) : '';
            var gLine = gpCnt > 0 ? ('Grey Pur: ' + gpCnt + ' bill' + (gpCnt > 1 ? 's' : '')) : '';
            var mjHint = [mLine, jLine, fLine, gLine].filter(Boolean).join('\n');
            var hasPend = Boolean(mjHint);
            var isMillSup = (s.grp && String(s.grp).toUpperCase().indexOf('MILL') !== -1) || Boolean(mLine);
            var prefixTag = isMillSup ? 'Mill: ' : (String(s.grp || '').indexOf('JOB') !== -1 || jLine ? 'JW: ' : '');
            var supDispName = prefixTag + sName + (s.ct ? ' [' + s.ct + ']' : '');

            var sPhones = Array.isArray(s.ps) && s.ps.length ? s.ps : (s.p ? [s.p] : []);
            sPhones.forEach(function (ph) {
                var p10 = String(ph || '').replace(/\D/g, '').slice(-10);
                if (p10.length !== 10) return;
                if (hasPend) {
                    phoneHasActivity[p10] = true;
                    salesHints[p10] = salesHints[p10] ? (mjHint + '\n' + salesHints[p10]) : mjHint;
                } else if (phoneHasActivity[p10] === undefined) {
                    phoneHasActivity[p10] = false;
                }
                if (!phoneMap[p10]) {
                    phoneMap[p10] = { name: supDispName, sales: hasPend ? 1 : 0, isAgent: false };
                }
            });
        });
    }

    var callers = {};
    var noNotify = {};
    for (var p in phoneMap) {
        callers[p] = phoneMap[p].name;
        if (!phoneHasActivity[p]) noNotify[p] = true;
    }

    try {
        await plugin.syncCallerDirectory({
            isSuperAdmin: Boolean(window.isSuperAdmin),
            hasCrmAccess: Boolean(window.hasCRMAccess && window.hasCRMAccess()),
            callers: callers,
            noNotify: noNotify,
            salesHints: salesHints
        });
    } catch (e) {
        console.warn("syncCallerDirectory error:", e);
    }
};

window.showLiveCallFloatBanner = function (partyName, phone, direction) {
    var isNativeCap = Boolean(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
    var banner = document.getElementById('dsLiveCallFloatBanner');
    if (isNativeCap || (window.hasCRMAccess && !window.hasCRMAccess())) {
        if (banner) banner.remove();
        return;
    }
    var pName = String(partyName || phone || 'Live Call').trim();
    var p10 = String(phone || '').replace(/\D/g, '').slice(-10);
    var dirTxt = direction === 'outgoing' ? 'OUTGOING' : (direction === 'active' ? 'ON CALL' : 'INCOMING');
    var needsNotifPerm = (typeof Notification !== 'undefined' && Notification.permission === 'default');
    if (!banner) {
        banner = document.createElement('div');
        banner.id = 'dsLiveCallFloatBanner';
        banner.style.cssText = 'position:fixed; top:calc(54px + env(safe-area-inset-top)); right:12px; z-index:10090; background:#0f172a; color:#fff; border:1px solid #16a34a; border-left:4px solid #22c55e; border-radius:10px; padding:8px 10px; box-shadow:0 10px 25px rgba(15,23,42,0.35); display:flex; align-items:center; gap:8px; max-width:430px; font-family:inherit; flex-wrap:wrap;';
        document.body.appendChild(banner);
    }
    banner.innerHTML = ''
        + '<span style="width:9px; height:9px; border-radius:50%; background:#22c55e; box-shadow:0 0 0 3px rgba(34,197,94,0.35); flex-shrink:0;"></span>'
        + '<div style="min-width:0; flex:1;">'
        + '  <div style="display:flex; align-items:center; gap:5px;">'
        + '    <span style="font-size:9px; font-weight:800; color:#86efac; background:rgba(22,163,74,0.22); padding:1px 5px; border-radius:4px;">' + escHtml(dirTxt) + '</span>'
        + '    <span style="font-size:12px; font-weight:800; color:#f8fafc; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">' + escHtml(pName) + '</span>'
        + '  </div>'
        + (p10 ? ('<div style="font-size:10.5px; color:#cbd5e1; margin-top:1px;">+91 ' + escHtml(p10) + '</div>') : '')
        + '</div>'
        + (needsNotifPerm ? '<button type="button" onclick="window._requestTeamDesktopNotifs()" style="background:#f59e0b; color:#0f172a; border:none; border-radius:6px; padding:4px 7px; font-size:10px; font-weight:800; cursor:pointer; white-space:nowrap;">🔔 Allow Popup</button>' : '')
        + '<button type="button" onclick="window._openLiveDesktopCallReport()" style="background:#16a34a; color:#fff; border:none; border-radius:6px; padding:4px 8px; font-size:10.5px; font-weight:700; cursor:pointer; white-space:nowrap;">Open Report</button>'
        + '<button type="button" onclick="window._openLiveDesktopCallWork()" style="background:#be185d; color:#fff; border:none; border-radius:6px; padding:4px 7px; font-size:10.5px; font-weight:700; cursor:pointer; white-space:nowrap;">+ Work</button>'
        + '<button type="button" onclick="window.hideLiveCallFloatBanner()" title="Dismiss" style="background:none; border:none; color:#94a3b8; font-size:16px; cursor:pointer; padding:0 3px; line-height:1;">&times;</button>';
};

window._openLiveDesktopCallReport = async function () {
    var d = window._liveDesktopCallCtx || {};
    var pName = String(d.partyName || d.partyCode || '').trim();
    if (d.partyKind === 'supplier') {
        if (typeof window.openSupplierFromDirectory === 'function') {
            await window.openSupplierFromDirectory(encodeURIComponent(d.partyCode || pName), encodeURIComponent(d.supplierGroup || 'MILL'), true);
        }
        return;
    }
    if (d.partyCode && d.partyKind !== 'phone' && typeof window.openCustomerReportsModal === 'function') {
        if ((!window._compiledCustomersList || !window._compiledCustomersList.length) && typeof window.loadAccountingDirectoryData === 'function') {
            await window.loadAccountingDirectoryData(false).catch(function () { });
        }
        var sisterObjs = null;
        try {
            var sCodes = JSON.parse(d.sisterCodesJson || '[]');
            if (Array.isArray(sCodes) && sCodes.length > 1 && Array.isArray(window._compiledCustomersList)) {
                sisterObjs = window._compiledCustomersList.filter(function (c) { return sCodes.indexOf(c.c) !== -1; });
            }
        } catch (e) { }
        await window.openCustomerReportsModal(d.partyCode, true, (sisterObjs && sisterObjs.length > 1) ? sisterObjs : null);
        return;
    }
    if (d.callerPhone && typeof window.openUnifiedCustomerHub === 'function') {
        window.openUnifiedCustomerHub('lookup');
    }
};

window._openLiveDesktopCallWork = function () {
    var d = window._liveDesktopCallCtx || {};
    if (typeof window.openPostCallCRMModal !== 'function') return;
    window.openPostCallCRMModal({
        isWorkMode: true,
        code: (d.partyKind !== 'phone' ? (d.partyCode || '') : ''),
        name: d.partyName || '',
        phone: d.callerPhone || '',
        partyGroup: d.partyKind === 'supplier' ? (d.supplierGroup || 'SUPPLIER') : (d.partyKind === 'agent' ? 'AGENT' : '')
    });
};

window.hideLiveCallFloatBanner = function () {
    var banner = document.getElementById('dsLiveCallFloatBanner');
    if (banner) banner.remove();
};
var _oldCallBanner = document.getElementById('dsLiveCallFloatBanner');
if (_oldCallBanner) _oldCallBanner.remove();

function setupCRMCallReturnListener() {
    if (window._crmReturnListenerAdded) return;
    window._crmReturnListenerAdded = true;

    function handleAppResumeEvents() {
        if (window.hasCRMAccess && window.hasCRMAccess()) {
            if (typeof window.checkErpSyncFreshness === 'function') {
                window.checkErpSyncFreshness(false).catch(function () { });
            }
            if (typeof window._pollTeamNotificationsRest === 'function') {
                window._pollTeamNotificationsRest();
            }
            if (typeof window.refreshTeamPendingBadge === 'function') {
                window.refreshTeamPendingBadge();
            }
        }
        if (typeof window._pollLiveSurfingNow === 'function') {
            window._pollLiveSurfingNow();
        }
        if (typeof window.checkPendingTrackedCall === 'function') {
            window.checkPendingTrackedCall();
        }
        if (typeof window.checkLiveCallOnResume === 'function') {
            window.checkLiveCallOnResume();
        }
        if (window.isSuperAdmin && window.Capacitor && window.Capacitor.isNativePlatform() && window.Capacitor.Plugins && window.Capacitor.Plugins.CallMonitor && typeof window.Capacitor.Plugins.CallMonitor.consumePendingAdminRoute === 'function') {
            window.Capacitor.Plugins.CallMonitor.consumePendingAdminRoute().then(function (res) {
                if (res && res.openLiveAdmin && typeof window.openLiveAdmin === 'function') {
                    window.openLiveAdmin();
                }
            }).catch(function () { });
        }
        if (window.isSuperAdmin && typeof window.checkPendingNativeCrmTarget === 'function') {
            window.checkPendingNativeCrmTarget();
        }
        if (window.isSuperAdmin && typeof window.syncCrmFollowUpWidget === 'function') {
            var nowW = Date.now();
            if (!window._lastWidgetResumeSyncAt || (nowW - window._lastWidgetResumeSyncAt > 60000)) {
                window._lastWidgetResumeSyncAt = nowW;
                window.syncCrmFollowUpWidget();
            }
        }
        if ((window.isSuperAdmin || (window.hasCRMAccess && window.hasCRMAccess())) && window.Capacitor && window.Capacitor.isNativePlatform() && window.Capacitor.Plugins && window.Capacitor.Plugins.CallMonitor && typeof window.Capacitor.Plugins.CallMonitor.checkCallerIdRole === 'function') {
            window.Capacitor.Plugins.CallMonitor.checkCallerIdRole().then(function (st) {
                if (st) window._callPopupRoleStatus = st;
                var permsOk = window.areCallPopupPermissionsReady ? window.areCallPopupPermissionsReady(st) : Boolean(st && st.held && st.notificationListenerEnabled);
                var banner = document.getElementById('enableCallPopupBanner');
                if (banner) {
                    banner.style.display = !permsOk ? 'flex' : 'none';
                }
                if (typeof window.updateCallPopupToggleUI === 'function') window.updateCallPopupToggleUI(true);
                var permM = document.getElementById('dsCallPermCheckModal');
                if (permM && permM.style.display === 'flex' && typeof window.showCallPermissionsStatusModal === 'function') {
                    window.showCallPermissionsStatusModal(st);
                }
            }).catch(function () { });
        }
        if (window.Capacitor && window.Capacitor.isNativePlatform() && window.Capacitor.Plugins && window.Capacitor.Plugins.CallMonitor && typeof window.Capacitor.Plugins.CallMonitor.getPopupEnabled === 'function') {
            window.Capacitor.Plugins.CallMonitor.getPopupEnabled().then(function (res) {
                if (res && res.enabled !== undefined) {
                    localStorage.setItem('ds_call_popup_enabled', res.enabled ? 'true' : 'false');
                    if (typeof window.updateCallPopupToggleUI === 'function') window.updateCallPopupToggleUI(true);
                }
            }).catch(function () { });
        }
    }

    document.addEventListener('visibilitychange', function () {
        if (!document.hidden) {
            handleAppResumeEvents();
        }
    });

    window.addEventListener('dsNativeAppResumed', function () {
        handleAppResumeEvents();
    });

    window.addEventListener('dsNativeCallDetected', function (ev) {
        var d = (ev && ev.detail) ? ev.detail : ev;
        if (d && (d.phone || d.name)) {
            var p10Now = String(d.phone || '').replace(/\D/g, '').slice(-10);
            if (p10Now.length === 10 && typeof window._pushLiveCallToCloudSync === 'function') {
                window._pushLiveCallToCloudSync({
                    active: true,
                    phone: p10Now,
                    partyCode: '',
                    partyName: d.name || ('+91 ' + p10Now),
                    partyKind: 'lookup_on_pc',
                    direction: d.direction || 'incoming'
                });
            }
            window.handleDetectedNativeCall(d.phone, d.direction, d.name);
        }
    });

    window.addEventListener('dsNativeCallEnded', function () {
        window.hideLiveCallFloatBanner();
        window._lastActiveCallPhone = null;
        window._lastActiveCallName = null;
        window._currentReportIsLiveCall = false;
        try {
            localStorage.removeItem('ds_active_tracked_call');
            localStorage.removeItem('ds_last_active_call_phone');
        } catch (e) { }
        var badge = document.getElementById('liveCallStatusBadge');
        if (badge) badge.style.display = 'none';
        if (typeof window.updateOrderOnBehalfBanner === 'function') window.updateOrderOnBehalfBanner();
        if (typeof window._pushLiveCallToCloudSync === 'function') window._pushLiveCallToCloudSync({ active: false });
    });

    window.addEventListener('dsOpenLiveAdmin', function () {
        if (!window.isSuperAdmin && localStorage.getItem('dsIsAdmin') !== 'true') return;
        if (window.Capacitor && window.Capacitor.isNativePlatform() && window.Capacitor.Plugins && window.Capacitor.Plugins.CallMonitor && typeof window.Capacitor.Plugins.CallMonitor.consumePendingAdminRoute === 'function') {
            window.Capacitor.Plugins.CallMonitor.consumePendingAdminRoute().catch(function () { });
        }
        if (typeof window.openLiveAdmin === 'function') {
            window.openLiveAdmin();
        }
    });

    window.addEventListener('dsOpenCrmTarget', function (ev) {
        var d = (ev && ev.detail) ? ev.detail : ev;
        if (d && typeof window.handleNativeCrmTarget === 'function') {
            window.handleNativeCrmTarget(d);
        }
    });

    window.addEventListener('dsNewUserLoggedIn', function (ev) {
        var d = (ev && ev.detail) ? ev.detail : ev;
        if (d && typeof window.triggerNewUserAdminAlert === 'function') {
            window.triggerNewUserAdminAlert(d.phone || '', d.name || '', '', true);
        }
    });

    if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App) {
        try {
            window.Capacitor.Plugins.App.addListener('appStateChange', function (state) {
                if (state && state.isActive) {
                    handleAppResumeEvents();
                }
            });
        } catch (e) { }
    }
    setTimeout(handleAppResumeEvents, 800);
}
window.setupCRMCallReturnListener = setupCRMCallReturnListener;
setupCRMCallReturnListener();

// Phone -> PC Live Call Mirror + Ticket Notifications + Floating CRM Pending Count (Strictly Team Only)
window._pushLiveCallToCloudSync = async function (payload) {
    try {
        if (!window.hasCRMAccess || !window.hasCRMAccess()) return;
        if (!window.Capacitor || !window.Capacitor.isNativePlatform()) return;
        var actor = (typeof window.getStaffActorInfo === 'function') ? window.getStaffActorInfo() : { phone10: '' };
        if (!actor.phone10 || actor.phone10.length !== 10) return;
        var isActive = Boolean(payload && payload.active);
        if (!isActive && !window._didPushLiveCallToCloud) return;
        var nowMs = Date.now();
        if (isActive && window._lastCloudCallPushSig === (payload.phone + '|' + payload.partyCode) && (nowMs - (window._lastCloudCallPushMs || 0)) < 10000) {
            return;
        }
        window._didPushLiveCallToCloud = isActive;
        if (isActive) {
            window._lastCloudCallPushSig = (payload.phone || '') + '|' + (payload.partyCode || '');
            window._lastCloudCallPushMs = nowMs;
        }
        var token = (typeof getCachedAuthToken === 'function') ? (await getCachedAuthToken(false) || await getCachedAuthToken(true)) : '';
        if (!token) return;
        var fields = {
            staffPhone10: { stringValue: actor.phone10 },
            callActive: { booleanValue: isActive },
            callerPhone: { stringValue: String((payload && payload.phone) || '') },
            partyCode: { stringValue: String((payload && payload.partyCode) || '') },
            partyName: { stringValue: String((payload && payload.partyName) || '') },
            partyKind: { stringValue: String((payload && payload.partyKind) || 'customer') },
            supplierGroup: { stringValue: String((payload && payload.supplierGroup) || '') },
            sisterCodesJson: { stringValue: JSON.stringify((payload && Array.isArray(payload.sisterCodes)) ? payload.sisterCodes : []) },
            direction: { stringValue: String((payload && payload.direction) || 'incoming') },
            updatedAtMs: { integerValue: String(nowMs) }
        };
        var endpoint = 'https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/TeamCallSync/' + encodeURIComponent(actor.phone10);
        var reqBody = JSON.stringify({ fields: fields });
        fetch(endpoint, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
            body: reqBody
        }).then(async function (r) {
            if (r && r.status === 401 && typeof getCachedAuthToken === 'function') {
                var freshTok = await getCachedAuthToken(true).catch(function () { return ''; });
                if (freshTok) {
                    r = await fetch(endpoint, {
                        method: 'PATCH',
                        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + freshTok },
                        body: reqBody
                    }).catch(function () { return null; });
                }
            }
            if (r && !r.ok && typeof window.logAppError === 'function') {
                window.logAppError('TeamCallSync Push Error', 'HTTP ' + r.status + ' for ' + actor.phone10);
            }
        }).catch(function () { });
    } catch (e) { }
};

window._showTeamInAppToast = function (title, body, taskId) {
    try {
        if (!window.hasCRMAccess || !window.hasCRMAccess()) return;
        var toast = document.getElementById('dsTeamAlertToast');
        if (!toast) {
            toast = document.createElement('div');
            toast.id = 'dsTeamAlertToast';
            toast.style.cssText = 'position:fixed; top:calc(54px + env(safe-area-inset-top)); right:12px; left:12px; max-width:390px; margin:0 auto; background:#0f172a; color:#fff; border-left:4px solid #7c3aed; border-radius:10px; padding:10px 12px; box-shadow:0 10px 25px rgba(15,23,42,0.35); z-index:10095; display:none; align-items:flex-start; justify-content:space-between; gap:8px; cursor:pointer;';
            document.body.appendChild(toast);
        }
        toast.innerHTML = '<div style="min-width:0; flex:1;" onclick="var el=document.getElementById(\'dsTeamAlertToast\'); if(el) el.style.display=\'none\'; if(typeof window.openUnifiedCustomerHub===\'function\'){ window.openUnifiedCustomerHub(\'crm\'); if(typeof window.switchCRMHubTab===\'function\') window.switchCRMHubTab(\'tasks\'); }">'
            + '<div style="font-size:12px; font-weight:800; color:#f8fafc;">' + escHtml(title) + '</div>'
            + '<div style="font-size:11px; color:#cbd5e1; margin-top:2px;">' + escHtml(body) + '</div>'
            + '</div>'
            + '<button type="button" onclick="event.stopPropagation(); var el=document.getElementById(\'dsTeamAlertToast\'); if(el) el.style.display=\'none\';" style="background:none; border:none; color:#94a3b8; font-size:16px; cursor:pointer; padding:0 4px;">&times;</button>';
        toast.style.display = 'flex';
        clearTimeout(window._dsTeamToastTimer);
        window._dsTeamToastTimer = setTimeout(function () { if (toast) toast.style.display = 'none'; }, 7000);
    } catch (e) { }
};

window._requestTeamDesktopNotifs = function () {
    if (typeof Notification === 'undefined') { alert('Browser notifications are not supported here.'); return; }
    Notification.requestPermission().then(function (perm) {
        var topBtn = document.getElementById('btnWsPcAlerts');
        if (topBtn) topBtn.style.display = (perm === 'granted' || perm === 'denied') ? 'none' : 'inline-flex';
        if (perm === 'granted') {
            window._showTeamInAppToast('✅ Desktop Alerts Enabled', 'You will now get instant notifications on PC for Live Calls & CRM work tickets.');
            if (typeof window.loadStaffWorkTasks === 'function') window.loadStaffWorkTasks();
        } else {
            alert('Browser notification permission was ' + perm + '.');
        }
    }).catch(function () { });
};

window._countTaskIsMine = function (t, actorPhone10, actorDept) {
    if (!t || !actorPhone10 || actorPhone10.length !== 10) return false;
    var toPhone = String(t.assignedToPhone || '');
    if (toPhone === actorPhone10 || toPhone === 'POOL') return true;
    var grps = [];
    if (t.assignedGroup) grps.push(String(t.assignedGroup).toLowerCase());
    if (t.assignedGroups) String(t.assignedGroups).split(',').forEach(function (g) { var c = g.trim().toLowerCase(); if (c) grps.push(c); });
    if (actorDept && grps.indexOf(actorDept) !== -1) return true;
    if (t.assignedToPhones && String(t.assignedToPhones).split(',').indexOf(actorPhone10) !== -1) return true;
    return false;
};

window._updateFabCrmBadgeCount = function (cnt) {
    var badge = document.getElementById('fabTeamCrmPendingCount');
    if (!badge) return;
    if (!window.hasCRMAccess || !window.hasCRMAccess()) {
        badge.style.display = 'none';
        return;
    }
    var n = parseInt(cnt, 10) || 0;
    badge.textContent = n > 0 ? ((n > 99 ? '99+' : n) + ' pend') : '';
    badge.style.display = n > 0 ? 'inline-block' : 'none';
};

window.refreshTeamPendingBadge = async function () {
    if (!window.hasCRMAccess || !window.hasCRMAccess()) {
        window._updateFabCrmBadgeCount(0);
        return;
    }
    try {
        var token = (typeof getCachedAuthToken === 'function') ? await getCachedAuthToken(false) : '';
        if (!token) return;
        var [tRes, roster] = await Promise.all([
            fetch('https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents:runQuery', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
                body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'StaffTasks' }], limit: 200 } })
            }),
            (typeof window.fetchErpStaffTeamRoster === 'function') ? window.fetchErpStaffTeamRoster(false).catch(function () { return []; }) : Promise.resolve([])
        ]);
        if (!tRes || !tRes.ok) return;
        var rows = await tRes.json();
        var actor = (typeof window.getStaffActorInfo === 'function') ? window.getStaffActorInfo() : { phone10: '' };
        var actorEntry = (roster || []).find(function (m) { return m.phone10 === actor.phone10; }) || null;
        var actorDept = actorEntry ? String(actorEntry.teamGroup || '').toLowerCase() : '';
        var cnt = 0;
        (Array.isArray(rows) ? rows : []).forEach(function (r) {
            if (!r.document || !r.document.fields) return;
            var f = r.document.fields;
            var st = (f.status && f.status.stringValue) || 'pending';
            if (st === 'done') return;
            var obj = {
                assignedToPhone: (f.assignedToPhone && f.assignedToPhone.stringValue) || '',
                assignedGroup: (f.assignedGroup && f.assignedGroup.stringValue) || '',
                assignedGroups: (f.assignedGroups && f.assignedGroups.stringValue) || '',
                assignedToPhones: (f.assignedToPhones && f.assignedToPhones.stringValue) || ''
            };
            if (window._countTaskIsMine(obj, actor.phone10, actorDept)) cnt++;
        });
        window._updateFabCrmBadgeCount(cnt);
    } catch (e) { }
};

window.teardownTeamRealtimeBridge = function () {
    ['_unsubTeamCallSync', '_unsubTeamNotifs', '_unsubTeamTasksBadge'].forEach(function (key) {
        if (typeof window[key] === 'function') {
            try { window[key](); } catch (e) { }
        }
        window[key] = null;
    });
    if (window._teamNotifPollTimer) {
        clearInterval(window._teamNotifPollTimer);
        window._teamNotifPollTimer = null;
    }
    if (window._teamCallSyncPollTimer) {
        clearInterval(window._teamCallSyncPollTimer);
        window._teamCallSyncPollTimer = null;
    }
    window._teamBridgePhone = '';
    window._updateFabCrmBadgeCount(0);
};

window._handleSyncedLiveCallSnapshot = async function (d, my10) {
    if (!d || d.callActive !== true) {
        if (window._lastPcSyncedCallMs && typeof window.hideLiveCallFloatBanner === 'function') {
            window.hideLiveCallFloatBanner();
            window._currentReportIsLiveCall = false;
        }
        try {
            if (window._dsOrigDocTitle) document.title = window._dsOrigDocTitle;
            clearTimeout(window._dsTitleFlashTimer);
        } catch (e) { }
        var pBadge = document.getElementById('custRepPhoneBadge');
        var pIcon = document.getElementById('custRepPhoneIcon');
        if (pBadge) {
            pBadge.style.background = '#f0fdf4';
            pBadge.style.color = '#16a34a';
            pBadge.style.border = '1px solid #bbf7d0';
            pBadge.style.boxShadow = 'none';
        }
        if (pIcon) pIcon.className = 'fas fa-phone-alt';
        return;
    }
    var updMs = Number(d.updatedAtMs || 0);
    if (!updMs || (Date.now() - updMs) > 300000 || updMs === window._lastPcSyncedCallMs) return;
    window._lastPcSyncedCallMs = updMs;
    window._liveDesktopCallCtx = d;

    var pName = String(d.partyName || d.partyCode || d.callerPhone || 'Live Call').trim();
    var p10 = String(d.callerPhone || '').replace(/\D/g, '').slice(-10);
    if (p10) window._lastActiveCallPhone = p10;
    window._lastActiveCallName = pName;

    if (typeof window.showLiveCallFloatBanner === 'function') {
        window.showLiveCallFloatBanner(pName, p10, d.direction || 'incoming');
    }
    window._lastPcToastByPhone = window._lastPcToastByPhone || {};
    var toastKey = p10 || pName || 'live';
    var prevToastMs = window._lastPcToastByPhone[toastKey] || 0;
    var shouldNotifyPc = !prevToastMs || (Date.now() - prevToastMs) > 15000;
    if (shouldNotifyPc) {
        window._lastPcToastByPhone[toastKey] = Date.now();
        if (typeof window._showTeamInAppToast === 'function') {
            window._showTeamInAppToast('📞 Live Call: ' + pName, p10 ? ('+91 ' + p10 + ' (' + (d.direction || 'incoming') + ')') : 'Active Call on Phone');
        }
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            try {
                var nCall = new Notification('📞 Live Call: ' + pName, {
                    body: (p10 ? ('+91 ' + p10 + ' • ') : '') + 'Click to view caller ERP report',
                    icon: '/icon.png?v=3',
                    tag: 'live_call_' + String(my10 || ''),
                    requireInteraction: true
                });
                nCall.onclick = function () {
                    try { window.focus(); } catch (e) { }
                    if (typeof window._openLiveDesktopCallReport === 'function') window._openLiveDesktopCallReport();
                    nCall.close();
                };
            } catch (e) { }
        }
    }

    // Auto-open caller's ERP/Supplier report if not already open for that caller
    var wsM = document.getElementById('customerWorkspaceModal');
    var isReportsOpen = Boolean(wsM && wsM.style.display === 'flex' && window._wsActiveMode === 'reports');
    var alreadyViewingCaller = false;
    if (isReportsOpen) {
        if (d.partyKind === 'supplier') {
            alreadyViewingCaller = String(window._mjSelectedParty || '').trim().toUpperCase() === String(d.partyCode || pName).trim().toUpperCase();
        } else if (d.partyCode && d.partyKind !== 'phone' && d.partyKind !== 'lookup_on_pc') {
            alreadyViewingCaller = Boolean(window._currentReportingCustomer && String(window._currentReportingCustomer.c || '').trim().toUpperCase() === String(d.partyCode || '').trim().toUpperCase());
        } else if (d.partyKind === 'lookup_on_pc' && p10.length === 10 && window._currentReportingCustomer) {
            var curC = window._currentReportingCustomer;
            var curPh = Array.isArray(curC.cleanPhones) && curC.cleanPhones.length ? curC.cleanPhones : (curC.p ? [curC.p] : []);
            alreadyViewingCaller = curPh.some(function (n) { return String(n || '').replace(/\D/g, '').slice(-10) === p10; });
        }
    }
    if (!alreadyViewingCaller) {
        if (d.partyKind !== 'phone' && d.partyKind !== 'lookup_on_pc' && (d.partyCode || d.partyName)) {
            await window._openLiveDesktopCallReport();
        } else if (p10.length === 10 && typeof window.handleDetectedNativeCall === 'function') {
            await window.handleDetectedNativeCall(p10, d.direction || 'incoming', pName);
        }
    }
    try {
        var origTitle = window._dsOrigDocTitle || document.title;
        window._dsOrigDocTitle = origTitle;
        document.title = '📞 CALL: ' + pName;
        clearTimeout(window._dsTitleFlashTimer);
        window._dsTitleFlashTimer = setTimeout(function () {
            document.title = window._dsOrigDocTitle || 'Durga Sarees';
        }, 12000);
    } catch (e) { }
};

window._pollTeamCallSyncRest = async function (my10) {
    try {
        if (!my10 || my10.length !== 10 || !window.hasCRMAccess || !window.hasCRMAccess()) return;
        var token = (typeof getCachedAuthToken === 'function') ? await getCachedAuthToken(false) : '';
        if (!token) return;
        var pollUrl = 'https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/TeamCallSync/' + encodeURIComponent(my10);
        var res = await fetch(pollUrl, {
            headers: { 'Authorization': 'Bearer ' + token },
            cache: 'no-store'
        });
        if (res && res.status === 401 && typeof getCachedAuthToken === 'function') {
            var freshPollTok = await getCachedAuthToken(true).catch(function () { return ''; });
            if (freshPollTok) {
                res = await fetch(pollUrl, {
                    headers: { 'Authorization': 'Bearer ' + freshPollTok },
                    cache: 'no-store'
                });
            }
        }
        if (!res || !res.ok) return;
        var doc = await res.json();
        var f = doc && doc.fields;
        if (!f) return;
        var d = {
            callActive: Boolean(f.callActive && f.callActive.booleanValue === true),
            callerPhone: (f.callerPhone && f.callerPhone.stringValue) || '',
            partyCode: (f.partyCode && f.partyCode.stringValue) || '',
            partyName: (f.partyName && f.partyName.stringValue) || '',
            partyKind: (f.partyKind && f.partyKind.stringValue) || 'customer',
            supplierGroup: (f.supplierGroup && f.supplierGroup.stringValue) || '',
            sisterCodesJson: (f.sisterCodesJson && f.sisterCodesJson.stringValue) || '[]',
            direction: (f.direction && f.direction.stringValue) || 'incoming',
            updatedAtMs: Number((f.updatedAtMs && (f.updatedAtMs.integerValue || f.updatedAtMs.doubleValue)) || 0)
        };
        await window._handleSyncedLiveCallSnapshot(d, my10);
    } catch (e) { }
};

window._pollTeamNotificationsRest = async function () {
    try {
        if (!window.hasCRMAccess || !window.hasCRMAccess()) return;
        var actor = (typeof window.getStaffActorInfo === 'function') ? window.getStaffActorInfo() : { phone10: '' };
        var my10 = String(actor.phone10 || '').replace(/\D/g, '').slice(-10);
        if (my10.length !== 10) return;
        var token = (typeof getCachedAuthToken === 'function') ? await getCachedAuthToken(false) : '';
        if (!token) return;
        if (!window._teamBridgeStartMs) window._teamBridgeStartMs = Date.now() - 5000;
        window._seenTeamNotifIds = window._seenTeamNotifIds || new Set();
        var res = await fetch('https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents:runQuery', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
            body: JSON.stringify({
                structuredQuery: {
                    from: [{ collectionId: 'TeamNotifications' }],
                    where: { fieldFilter: { field: { fieldPath: 'targetPhones' }, op: 'ARRAY_CONTAINS', value: { stringValue: my10 } } },
                    limit: 30
                }
            })
        });
        if (!res || !res.ok) return;
        var rows = await res.json();
        var gotNew = false;
        (Array.isArray(rows) ? rows : []).forEach(function (r) {
            if (!r.document || !r.document.fields) return;
            var docId = r.document.name.split('/').pop();
            if (window._seenTeamNotifIds.has(docId)) return;
            window._seenTeamNotifIds.add(docId);
            var f = r.document.fields;
            var createdMs = Number((f.createdAtMs && (f.createdAtMs.integerValue || f.createdAtMs.doubleValue)) || 0);
            var actorPh = (f.actorPhone && f.actorPhone.stringValue) || '';
            if (createdMs < window._teamBridgeStartMs || actorPh === my10) return;
            gotNew = true;
            var title = (f.title && f.title.stringValue) || 'CRM Ticket Update';
            var body = (f.body && f.body.stringValue) || '';
            var taskId = (f.taskId && f.taskId.stringValue) || '';
            window._showTeamInAppToast(title, body, taskId);
        });
        if (gotNew && typeof window.refreshTeamPendingBadge === 'function') window.refreshTeamPendingBadge();
    } catch (e) { }
};

window.initTeamRealtimeBridge = function () {
    if (!window.hasCRMAccess || !window.hasCRMAccess()) {
        window.teardownTeamRealtimeBridge();
        return;
    }
    var actor = (typeof window.getStaffActorInfo === 'function') ? window.getStaffActorInfo() : { phone10: '' };
    var my10 = String(actor.phone10 || '').replace(/\D/g, '').slice(-10);
    if (my10.length !== 10) return;

    window.refreshTeamPendingBadge();
    var isNativeCap = Boolean(window.Capacitor && window.Capacitor.isNativePlatform());
    if (isNativeCap && window.Capacitor.Plugins && window.Capacitor.Plugins.CallMonitor && typeof window.Capacitor.Plugins.CallMonitor.setStaffPhone === 'function') {
        window.Capacitor.Plugins.CallMonitor.setStaffPhone({ phone10: my10, hasCrmAccess: true }).catch(function () {});
    }
    var hasSdkAuth = Boolean(typeof firebase !== 'undefined' && firebase.firestore && firebase.auth && firebase.auth().currentUser);
    if (!hasSdkAuth) {
        if (window._teamBridgePhone === my10 && window._teamNotifPollTimer) return;
        window.teardownTeamRealtimeBridge();
        window._teamBridgePhone = my10;
        if (!window._teamBridgeStartMs) window._teamBridgeStartMs = Date.now() - 5000;
        window._seenTeamNotifIds = window._seenTeamNotifIds || new Set();
        window._pollTeamNotificationsRest();
        window._teamNotifPollTimer = setInterval(function () {
            if (!document.hidden) {
                window._pollTeamNotificationsRest();
                window.refreshTeamPendingBadge();
            }
        }, 25000);
        if (!isNativeCap) {
            window._pollTeamCallSyncRest(my10);
            window._teamCallSyncPollTimer = setInterval(function () {
                if (!document.hidden) window._pollTeamCallSyncRest(my10);
            }, 2000);
        }
        return;
    }
    if (window._teamBridgePhone === my10 && window._unsubTeamNotifs) return;

    window.teardownTeamRealtimeBridge();
    window._teamBridgePhone = my10;
    if (!window._teamBridgeStartMs) window._teamBridgeStartMs = Date.now() - 5000;
    window._seenTeamNotifIds = window._seenTeamNotifIds || new Set();

    var db = firebase.firestore();

    // 1. Live Call Mirror on PC (when same number is active on a phone call)
    if (!isNativeCap) {
        try {
            window._unsubTeamCallSync = db.collection('TeamCallSync').doc(my10).onSnapshot(async function (snap) {
                if (!snap || !snap.exists) return;
                await window._handleSyncedLiveCallSnapshot(snap.data() || {}, my10);
            }, function () {
                if (!window._teamCallSyncPollTimer) {
                    window._pollTeamCallSyncRest(my10);
                    window._teamCallSyncPollTimer = setInterval(function () {
                        if (!document.hidden) window._pollTeamCallSyncRest(my10);
                    }, 2000);
                }
            });
        } catch (e) { }
    }

    // 2. Real-Time Ticket Notifications (PC & Phone, never notifying the creator/actor)
    try {
        window._unsubTeamNotifs = db.collection('TeamNotifications')
            .where('targetPhones', 'array-contains', my10)
            .onSnapshot(function (snap) {
                if (!snap) return;
                snap.docChanges().forEach(function (chg) {
                    if (chg.type !== 'added') return;
                    var nd = chg.doc.data() || {};
                    if (window._seenTeamNotifIds.has(chg.doc.id)) return;
                    window._seenTeamNotifIds.add(chg.doc.id);
                    if (Number(nd.createdAtMs || 0) < (window._teamBridgeStartMs || 0)) return;
                    if (String(nd.actorPhone || '') === my10) return;

                    window._showTeamInAppToast(nd.title || 'CRM Ticket Update', nd.body || '', nd.taskId || '');
                    window.refreshTeamPendingBadge();
                    if (!isNativeCap && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
                        try {
                            var nObj = new Notification(nd.title || 'CRM Work Alert', {
                                body: nd.body || '',
                                icon: '/icon.png?v=3',
                                tag: String(nd.taskId || chg.doc.id)
                            });
                            nObj.onclick = function () {
                                try { window.focus(); } catch (e) { }
                                if (typeof window.openUnifiedCustomerHub === 'function') {
                                    window.openUnifiedCustomerHub('crm');
                                    if (typeof window.switchCRMHubTab === 'function') window.switchCRMHubTab('tasks');
                                }
                                nObj.close();
                            };
                        } catch (e) { }
                    }
                });
            }, function () { });
    } catch (e) { }

    // 3. Live Pending Work Count Badge Listener
    try {
        window._unsubTeamTasksBadge = db.collection('StaffTasks').onSnapshot(function (snap) {
            if (!snap) return;
            window.fetchErpStaffTeamRoster(false).then(function (roster) {
                var actorEntry = (roster || []).find(function (m) { return m.phone10 === my10; }) || null;
                var actorDept = actorEntry ? String(actorEntry.teamGroup || '').toLowerCase() : '';
                var cnt = 0;
                snap.forEach(function (doc) {
                    var d = doc.data() || {};
                    if (d.status !== 'done' && window._countTaskIsMine(d, my10, actorDept)) cnt++;
                });
                window._updateFabCrmBadgeCount(cnt);
            }).catch(function () { });
        }, function () { });
    } catch (e) { }
};

window.DEFAULT_CRM_OUTCOMES_CONFIG = {
    groups: [
        {
            id: 'customer',
            heading: 'Customer Call Outcome',
            chips: ['💰 Payment Promised', '📦 Order Confirmed', '📱 Catalog Sent', '⚠️ Rate / Goods Issue', '🔄 Call Back Later', '❌ No Answer']
        },
        {
            id: 'supplier',
            heading: 'Supplier Call Outcome',
            chips: ['🚚 Dispatch Today', '🧶 Grey / Mill Pending', '🏭 Job Work Status', '📄 LR / Bilty Pending', '⚠️ Quality / Rate Issue', '🔄 Call Back Later', '❌ No Answer']
        },
        {
            id: 'work',
            heading: 'Work / Task Outcome',
            chips: ['📞 Call & Follow-Up', '🚚 Dispatch Follow-Up', '🏭 Mill / JobWork Follow-Up', '💰 Payment Collection', '📄 Bill / Ledger Check', '⚠️ Urgent Action']
        }
    ]
};

window.fetchCRMOutcomesConfig = async function (forceRefresh) {
    if (!forceRefresh && window._crmOutcomesCache && Array.isArray(window._crmOutcomesCache.groups)) {
        return window._crmOutcomesCache;
    }
    if (!forceRefresh) {
        try {
            var lsCfg = JSON.parse(localStorage.getItem('ds_crm_outcomes_v1') || 'null');
            if (lsCfg && Array.isArray(lsCfg.groups) && lsCfg.groups.length > 0) {
                window._crmOutcomesCache = lsCfg;
            }
        } catch (e) { }
    }
    try {
        var token = (typeof getCachedAuthToken === 'function') ? await getCachedAuthToken(false) : '';
        var hdrs = Object.assign({ 'Content-Type': 'application/json' }, token ? { 'Authorization': 'Bearer ' + token } : {});
        var res = await fetch('https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/Settings/CRMOutcomes', { headers: hdrs });
        if (res && res.ok) {
            var doc = await res.json();
            var rawJson = doc && doc.fields && doc.fields.groupsJson && doc.fields.groupsJson.stringValue;
            if (rawJson) {
                var parsed = JSON.parse(rawJson);
                if (Array.isArray(parsed) && parsed.length > 0) {
                    var cfg = { groups: parsed };
                    window._crmOutcomesCache = cfg;
                    try { localStorage.setItem('ds_crm_outcomes_v1', JSON.stringify(cfg)); } catch (e) { }
                    return cfg;
                }
            }
        }
    } catch (e) { }
    if (!window._crmOutcomesCache) {
        window._crmOutcomesCache = JSON.parse(JSON.stringify(window.DEFAULT_CRM_OUTCOMES_CONFIG));
    }
    return window._crmOutcomesCache;
};

window.saveCRMOutcomesConfig = async function (groups) {
    if (!window.isSuperAdmin || !window.isAdminMode) { alert('Switch to Admin Mode as Super Admin to edit headings.'); return false; }
    var cleanGroups = (Array.isArray(groups) ? groups : []).filter(function (g) {
        return g && String(g.heading || '').trim();
    }).map(function (g, idx) {
        return {
            id: String(g.id || ('custom_' + idx)).replace(/[^a-zA-Z0-9_-]/g, ''),
            heading: String(g.heading || '').trim(),
            chips: (Array.isArray(g.chips) ? g.chips : []).map(function (c) { return String(c || '').trim(); }).filter(Boolean)
        };
    });
    var token = (typeof getCachedAuthToken === 'function') ? await getCachedAuthToken(true) : '';
    var hdrs = Object.assign({ 'Content-Type': 'application/json' }, token ? { 'Authorization': 'Bearer ' + token } : {});
    var res = await fetch('https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/Settings/CRMOutcomes?updateMask.fieldPaths=groupsJson&updateMask.fieldPaths=updatedAt', {
        method: 'PATCH',
        headers: hdrs,
        body: JSON.stringify({
            fields: {
                groupsJson: { stringValue: JSON.stringify(cleanGroups) },
                updatedAt: { timestampValue: new Date().toISOString() }
            }
        })
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    window._crmOutcomesCache = { groups: cleanGroups };
    try { localStorage.setItem('ds_crm_outcomes_v1', JSON.stringify(window._crmOutcomesCache)); } catch (e) { }
    window.renderCRMOutcomesUI(document.getElementById('crmOutcomeGroup').value || 'customer', document.getElementById('crmDisposition').value || '');
    return true;
};

window.renderCRMOutcomesUI = async function (activeGroupId, selectedDisp) {
    var container = document.getElementById('crmDispositionContainer');
    if (!container) return;
    var cfg = await window.fetchCRMOutcomesConfig(false);
    var groups = (cfg && Array.isArray(cfg.groups) && cfg.groups.length > 0) ? cfg.groups : window.DEFAULT_CRM_OUTCOMES_CONFIG.groups;
    var selDisp = String(selectedDisp !== undefined ? selectedDisp : ((document.getElementById('crmDisposition') || {}).value || '')).trim();
    var actGrp = String(activeGroupId || ((document.getElementById('crmOutcomeGroup') || {}).value || 'customer')).trim();
    var grpEl = document.getElementById('crmOutcomeGroup');
    var partyCat = window._crmModalPartyCategory || 'customer';
    var canEditHeadings = Boolean(window.isSuperAdmin && window.isAdminMode);
    if (partyCat === 'supplier') actGrp = 'supplier';
    else if (partyCat === 'customer') actGrp = 'customer';
    else if (!groups.some(function (g) { return g && g.id === actGrp; })) actGrp = 'work';
    if (grpEl) grpEl.value = actGrp;

    var chosenGroup = groups.find(function (g) { return g && g.id === actGrp; }) || groups[0];
    var filteredGroups = chosenGroup ? [chosenGroup] : [];
    var switcherHtml = (partyCat === 'all')
        ? '<div style="display:flex; gap:4px; flex-wrap:wrap; margin-bottom:2px;">'
            + groups.map(function (g) {
                var isAct = (g.id === actGrp);
                return '<button type="button" onclick="window.renderCRMOutcomesUI(\'' + escHtml(g.id) + '\')" style="padding:2px 8px; font-size:10px; font-weight:700; border-radius:10px; cursor:pointer; border:1px solid ' + (isAct ? '#be185d' : '#cbd5e1') + '; background:' + (isAct ? '#fff1f2' : '#fff') + '; color:' + (isAct ? '#be185d' : '#64748b') + ';">' + escHtml(g.heading) + '</button>';
            }).join('')
            + '</div>'
        : '';

    container.innerHTML = switcherHtml + filteredGroups.map(function (g) {
        var isActGrp = (g.id === actGrp);
        var hdrBg = isActGrp ? (g.id === 'supplier' ? '#eff6ff' : (g.id === 'work' ? '#faf5ff' : '#fff1f2')) : '#f8fafc';
        var hdrBorder = isActGrp ? (g.id === 'supplier' ? '#93c5fd' : (g.id === 'work' ? '#c4b5fd' : '#fda4af')) : '#e2e8f0';
        var hdrClr = g.id === 'supplier' ? '#1d4ed8' : (g.id === 'work' ? '#6d28d9' : '#be185d');
        var chipsHtml = (g.chips || []).map(function (ch) {
            var chClean = ch.replace(/^[^\w\s]+\s*/u, '').trim() || ch;
            var isSel = Boolean(selDisp && (selDisp === ch || selDisp === chClean || ch.indexOf(selDisp) !== -1));
            return '<span class="crm-disp-chip" data-group="' + escHtml(g.id) + '" data-val="' + escHtml(ch) + '" onclick="window.selectCRMDisposition(\'' + escHtml(ch).replace(/'/g, '&#39;') + '\', \'' + escHtml(g.id).replace(/'/g, '&#39;') + '\')" '
                + 'style="font-size:10.5px; padding:3px 7px; border-radius:14px; border:1px solid ' + (isSel ? 'var(--myntra-pink)' : '#cbd5e1') + '; background:' + (isSel ? 'var(--myntra-pink)' : '#fff') + '; color:' + (isSel ? '#fff' : '#334155') + '; cursor:pointer; font-weight:600; display:inline-block;">'
                + escHtml(ch) + '</span>';
        }).join('');
        return '<div style="border:1px solid ' + hdrBorder + '; background:' + hdrBg + '; border-radius:8px; padding:6px 8px;">'
            + '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">'
            + '  <span onclick="var gEl=document.getElementById(\'crmOutcomeGroup\'); if(gEl) gEl.value=\'' + escHtml(g.id) + '\'; window.renderCRMOutcomesUI(\'' + escHtml(g.id) + '\');" style="font-size:10.5px; font-weight:800; color:' + hdrClr + '; cursor:pointer;">' + escHtml(g.heading) + '</span>'
            + (canEditHeadings ? '<button type="button" onclick="window.openEditCRMOutcomesModal(\'' + escHtml(g.id) + '\')" style="background:none; border:none; font-size:9.5px; color:#6d28d9; cursor:pointer; padding:0 3px;" title="Edit heading or items"><i class="fas fa-pen"></i></button>' : '')
            + '</div>'
            + '<div style="display:flex; flex-wrap:wrap; gap:4px;">' + chipsHtml + '</div>'
            + '</div>';
    }).join('');
};

window.openEditCRMOutcomesModal = async function (focusGroupId) {
    if (!window.isSuperAdmin || !window.isAdminMode) { alert('Switch ON Admin Mode as Super Admin to edit headings.'); return; }
    var cfg = await window.fetchCRMOutcomesConfig(false);
    var groups = JSON.parse(JSON.stringify((cfg && cfg.groups) || window.DEFAULT_CRM_OUTCOMES_CONFIG.groups));
    var ov = document.getElementById('crmOutcomesEditorOverlay');
    if (!ov) {
        ov = document.createElement('div');
        ov.id = 'crmOutcomesEditorOverlay';
        ov.style.cssText = 'position:fixed; inset:0; background:rgba(0,0,0,0.65); z-index:10090; display:none; align-items:center; justify-content:center; padding:12px;';
        ov.onclick = function (e) { if (e.target === ov) ov.style.display = 'none'; };
        document.body.appendChild(ov);
    }
    window._editingOutcomeGroups = groups;
    function drawEditor() {
        var listHtml = window._editingOutcomeGroups.map(function (g, idx) {
            var isCore = (g.id === 'customer' || g.id === 'supplier' || g.id === 'work');
            return '<div style="border:1px solid #cbd5e1; border-radius:8px; padding:8px; background:#f8fafc; margin-bottom:8px;">'
                + '<div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:5px;">'
                + '  <input type="text" id="edOutHead_' + idx + '" value="' + escHtml(g.heading) + '" placeholder="Heading Title" style="flex:1; padding:5px 7px; border:1px solid #cbd5e1; border-radius:5px; font-size:12px; font-weight:bold;">'
                + (!isCore ? '<button type="button" onclick="window._editingOutcomeGroups.splice(' + idx + ',1); window._redrawCrmOutcomeEditor();" style="background:#fee2e2; color:#dc2626; border:1px solid #fecaca; border-radius:5px; padding:4px 8px; font-size:10.5px; cursor:pointer;">Delete</button>' : '')
                + '</div>'
                + '<label style="font-size:10px; color:#64748b; display:block; margin-bottom:2px;">Outcome Buttons (comma separated)</label>'
                + '<textarea id="edOutChips_' + idx + '" rows="2" style="width:100%; box-sizing:border-box; padding:5px 7px; border:1px solid #cbd5e1; border-radius:5px; font-size:11px;">' + escHtml((g.chips || []).join(', ')) + '</textarea>'
                + '</div>';
        }).join('');
        ov.innerHTML = '<div style="background:#fff; border-radius:12px; padding:14px; width:100%; max-width:460px; max-height:88vh; overflow-y:auto; box-shadow:0 12px 30px rgba(0,0,0,0.3);">'
            + '<div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid #e2e8f0; padding-bottom:7px; margin-bottom:9px;">'
            + '  <div style="font-weight:bold; font-size:13.5px; color:#0f172a;"><i class="fas fa-sliders-h" style="color:#6d28d9;"></i> Edit Call &amp; Work Headings</div>'
            + '  <button type="button" onclick="document.getElementById(\'crmOutcomesEditorOverlay\').style.display=\'none\'" style="background:none; border:none; font-size:18px; color:#64748b; cursor:pointer;">&times;</button>'
            + '</div>'
            + listHtml
            + '<button type="button" onclick="window._syncEditorGroupInputs(); window._editingOutcomeGroups.push({id:\'custom_\'+Date.now(), heading:\'New Heading\', chips:[\'Option 1\',\'Option 2\']}); window._redrawCrmOutcomeEditor();" style="width:100%; background:#f5f3ff; color:#6d28d9; border:1px dashed #c4b5fd; padding:7px; border-radius:6px; font-size:11.5px; font-weight:bold; cursor:pointer; margin-bottom:8px;">+ Add New Heading</button>'
            + '<button type="button" onclick="window._saveOutcomeEditorChanges()" style="width:100%; background:var(--myntra-pink); color:#fff; border:none; padding:9px; border-radius:8px; font-size:12.5px; font-weight:bold; cursor:pointer;">Save Headings</button>'
            + '</div>';
    }
    window._syncEditorGroupInputs = function () {
        window._editingOutcomeGroups.forEach(function (g, idx) {
            var hEl = document.getElementById('edOutHead_' + idx);
            var cEl = document.getElementById('edOutChips_' + idx);
            if (hEl) g.heading = hEl.value.trim();
            if (cEl) g.chips = cEl.value.split(',').map(function (s) { return s.trim(); }).filter(Boolean);
        });
    };
    window._redrawCrmOutcomeEditor = drawEditor;
    window._saveOutcomeEditorChanges = async function () {
        window._syncEditorGroupInputs();
        try {
            await window.saveCRMOutcomesConfig(window._editingOutcomeGroups);
            ov.style.display = 'none';
            alert('✓ CRM Headings updated!');
        } catch (e) {
            alert('Failed to save headings: ' + e.message);
        }
    };
    drawEditor();
    ov.style.display = 'flex';
    if (focusGroupId) {
        var fIdx = groups.findIndex(function (g) { return g.id === focusGroupId; });
        var fEl = document.getElementById('edOutHead_' + fIdx);
        if (fEl) setTimeout(function () { fEl.focus(); }, 60);
    }
};

window.buildPracticalCrmFollowUpMsg = function (opts) {
    opts = opts || {};
    var customMsg = String(opts.followUpMsg || '').trim();
    if (customMsg) return customMsg;

    var pGrp = String(opts.partyGroup || opts.thirdPartyKind || opts.partyKind || '').toUpperCase();
    var thirdParty = String(opts.thirdPartyName || opts.refPartyName || '').trim();
    var refType = String(opts.refType || '').toLowerCase();
    var refId = String(opts.refId || '').trim();
    var refSum = String(opts.refSummary || '').trim();
    var disp = String(opts.disposition || '').trim();
    var bal = Number(opts.balance || 0) || 0;
    var drCr = String(opts.drCr || '').trim();
    var promisedAmt = Number(opts.promisedAmt || 0) || 0;
    var dueDate = String(opts.dueDate || opts.followUpDate || '').trim();
    var isVendorJob = Boolean(/vendor|electrician|plumber|maintenance|contractor|transport/i.test(String(opts.partyGroup || opts.thirdPartyKind || opts.partyKind || '')) || opts.isVendorJob);

    var refLabel = refSum || (refId ? ((refType && refType !== 'general' ? (refType.toUpperCase() + ' ') : 'Ref ') + '#' + refId) : '');
    var isSup = Boolean(pGrp.includes('MILL') || pGrp.includes('JOB') || pGrp.includes('SUPPLIER') || pGrp.includes('GREY') || pGrp.includes('FINISH') || refType === 'm_pend' || refType === 'm_rec' || refType === 'j_pend' || refType === 'g_pur' || refType === 'f_pur');
    var isPay = Boolean(refType === 'os' || refType === 'ledger' || /payment|promised|os|due|balance|hisab/i.test(disp + ' ' + refLabel) || promisedAmt > 0 || (bal > 0 && drCr === 'Dr' && !isSup));

    var lines = ['Namaste 🙏,'];
    if (isVendorJob) {
        var siteStr = String(opts.site || opts.station || 'Durga House / Office').trim();
        var tpPrefix = thirdParty ? ('Regarding *' + thirdParty + '*: ') : '';
        lines.push(tpPrefix + 'Work update needed for ' + siteStr + (refLabel ? (' (' + refLabel + ')') : '') + '. Please check and share completion status.');
    } else if (isSup) {
        lines.push((thirdParty ? ('Regarding *' + thirdParty + '*: ') : '') + 'Kindly share current status / expected dispatch' + (refLabel ? (' for *' + refLabel + '*') : ' for pending lot/challan') + '.');
    } else if (isPay) {
        var payAmt = (bal > 0) ? bal : promisedAmt;
        var osTxt = (payAmt > 0) ? ('Pending O/S: *₹ ' + Math.round(payAmt).toLocaleString('en-IN') + (bal > 0 && drCr ? (' ' + drCr) : '') + '*') : '';
        var pRef = [refLabel, osTxt].filter(Boolean).join(' • ');
        var tpPay = thirdParty ? (' regarding *' + thirdParty + '*') : '';
        lines.push('Gentle reminder' + tpPay + (pRef ? (' — ' + pRef) : ' regarding pending payment') + '. Kindly share payment / UTR update today.');
    } else if (thirdParty) {
        lines.push('Regarding *' + thirdParty + '*' + (refLabel ? (' (' + refLabel + ')') : '') + ': Kindly confirm the latest status / update.');
    } else if (refLabel) {
        lines.push('Kindly share your update / confirmation regarding *' + refLabel + '*.');
    } else {
        lines.push('Kindly share the latest update / dispatch status at your convenience.');
    }
    if (dueDate) lines.push('Follow-Up / Target Date: *' + dueDate + '*');
    return lines.join('\n');
};

window._syncCrmWaFollowUpInput = function (forceOverwrite) {
    var msgEl = document.getElementById('crmFollowUpMsgInput');
    if (!msgEl) return;
    if (!forceOverwrite && msgEl._userEdited && msgEl.value.trim()) return;
    if (!forceOverwrite && msgEl.value.trim() && !msgEl._autoFilled) return;
    var refSel = document.getElementById('crmRefPartySelect');
    var refOptTxt = (refSel && refSel.value && refSel.selectedIndex >= 0) ? (refSel.options[refSel.selectedIndex].getAttribute('data-name') || '') : '';
    var tpNameVal = ((document.getElementById('crmThirdPartyName') || {}).value || '').trim();
    var built = window.buildPracticalCrmFollowUpMsg({
        partyCode: (document.getElementById('crmPartyCode') || {}).value || '',
        partyName: (document.getElementById('crmPartyName') || {}).value || '',
        station: (document.getElementById('crmPartyStation') || {}).value || '',
        partyGroup: (document.getElementById('crmPartyGroup') || {}).value || '',
        refType: (document.getElementById('crmRefType') || {}).value || '',
        refId: (document.getElementById('crmRefId') || {}).value || '',
        refSummary: (document.getElementById('crmRefSummary') || {}).value || '',
        heading: ((document.getElementById('crmHeadingInput') || {}).value || '').trim(),
        disposition: ((document.getElementById('crmDisposition') || {}).value || '').trim(),
        thirdPartyName: tpNameVal || refOptTxt,
        refPartyName: refOptTxt || tpNameVal,
        thirdPartyKind: (document.getElementById('crmThirdPartyKind') || {}).value || '',
        followUpDate: (document.getElementById('crmFollowUpDate') || {}).value || ''
    });
    msgEl.value = built;
    msgEl._autoFilled = true;
    msgEl._userEdited = false;
};

window._applyCrmWaPreset = function (kind) {
    var msgEl = document.getElementById('crmFollowUpMsgInput');
    if (!msgEl) return;
    var tpNameVal = String((document.getElementById('crmThirdPartyName') || {}).value || '').trim();
    var refSel = document.getElementById('crmRefPartySelect');
    var refOptTxt = (refSel && refSel.value && refSel.selectedIndex >= 0) ? (refSel.options[refSel.selectedIndex].getAttribute('data-name') || '') : '';
    var thirdParty = tpNameVal || refOptTxt;
    var tpNote = thirdParty ? (' regarding *' + thirdParty + '*') : '';
    var refId = String((document.getElementById('crmRefId') || {}).value || '').trim();
    var refSum = String((document.getElementById('crmRefSummary') || {}).value || '').trim();
    var ref = refSum || (refId ? ('Ref #' + refId) : '');
    var txt = '';
    if (kind === 'payment') {
        txt = 'Namaste 🙏, friendly reminder' + tpNote + (ref ? (' (' + ref + ')') : ' regarding pending payment') + '. Kindly share payment status / UTR.\n— Durga Sarees, Surat';
    } else if (kind === 'dispatch') {
        txt = 'Namaste 🙏, sharing dispatch update' + tpNote + (ref ? (' (' + ref + ')') : '') + '. Please confirm receipt / LR details.\n— Durga Sarees, Surat';
    } else if (kind === 'order') {
        txt = 'Namaste 🙏, following up on saree order' + tpNote + (ref ? (' (' + ref + ')') : '') + '. Please confirm shade / dispatch details.\n— Durga Sarees, Surat';
    } else {
        txt = 'Namaste 🙏,' + (thirdParty ? (' regarding *' + thirdParty + '*:') : '') + ' kindly share current status & expected dispatch date for ' + (ref || 'pending lot/challan') + '.\n— Durga Sarees, Surat';
    }
    msgEl.value = txt;
    msgEl._userEdited = true;
    msgEl._autoFilled = false;
    msgEl.focus();
};

window.openCRMWhatsAppFollowUp = function (opts) {
    opts = opts || {};
    var p10 = String(opts.phone || opts.partyPhone || '').replace(/\D/g, '').slice(-10);
    if (p10.length !== 10) {
        alert('No valid 10-digit WhatsApp number selected.');
        return;
    }
    if (opts.partyName && typeof window.recordPartyLastUsedPhones === 'function') {
        window.recordPartyLastUsedPhones(opts.partyCode || opts.partyName, [p10]);
    }
    var msgText = window.buildPracticalCrmFollowUpMsg(opts);
    if (!/durga sarees/i.test(msgText)) {
        msgText += '\n\nWarm regards,\n*Durga Sarees, Surat*';
    }
    var url = 'https://wa.me/91' + p10 + '?text=' + encodeURIComponent(msgText);
    window.open(url, '_blank');
};

window.sendCrmWindowWhatsApp = function () {
    var picked = [];
    document.querySelectorAll('#crmModalPhonesPickerContainer .crmPhoneChk:checked').forEach(function (c) {
        if (c.value && picked.indexOf(c.value) === -1) picked.push(c.value);
    });
    var manual = ((document.getElementById('crmManualPhoneInput') || {}).value || '').replace(/\D/g, '').slice(-10);
    if (manual.length === 10 && picked.indexOf(manual) === -1) picked.unshift(manual);
    var fallbackPh = ((document.getElementById('crmPartyPhone') || {}).value || '').replace(/\D/g, '').slice(-10);
    var phone10 = picked[0] || fallbackPh;
    if (phone10.length !== 10) {
        alert('Please tick or enter a 10-digit WhatsApp number first.');
        return;
    }
    var refSel = document.getElementById('crmRefPartySelect');
    var refOptTxt = (refSel && refSel.value) ? (refSel.options[refSel.selectedIndex].getAttribute('data-name') || '') : '';
    var tpNameVal = ((document.getElementById('crmThirdPartyName') || {}).value || '').trim();
    var fuEl = document.getElementById('crmFollowUpMsgInput');
    if (fuEl && !fuEl.value.trim()) {
        window._syncCrmWaFollowUpInput(true);
    }
    window.openCRMWhatsAppFollowUp({
        phone: phone10,
        partyCode: (document.getElementById('crmPartyCode') || {}).value || '',
        partyName: (document.getElementById('crmPartyName') || {}).value || '',
        station: (document.getElementById('crmPartyStation') || {}).value || '',
        partyGroup: (document.getElementById('crmPartyGroup') || {}).value || '',
        refType: (document.getElementById('crmRefType') || {}).value || '',
        refId: (document.getElementById('crmRefId') || {}).value || '',
        refSummary: (document.getElementById('crmRefSummary') || {}).value || '',
        heading: ((document.getElementById('crmHeadingInput') || {}).value || '').trim(),
        disposition: ((document.getElementById('crmDisposition') || {}).value || '').trim(),
        thirdPartyName: tpNameVal || refOptTxt,
        refPartyName: refOptTxt || tpNameVal,
        thirdPartyKind: (document.getElementById('crmThirdPartyKind') || {}).value || '',
        followUpMsg: fuEl ? fuEl.value : '',
        followUpDate: (document.getElementById('crmFollowUpDate') || {}).value || ''
    });
};

window._toggleCrmWorkAssignFields = function (checked) {
    var wrap = document.getElementById('crmWorkAssignFieldsWrap');
    if (wrap) wrap.style.display = checked ? 'flex' : 'none';
    var body = document.getElementById('crmAssignPickerBody');
    if (body && !checked) body.style.display = 'none';
    if (typeof window.renderCRMOutcomesUI === 'function') {
        window.renderCRMOutcomesUI();
    }
};

window._populateCrmAgentRefParties = async function (ctx, isAgentSelf, agentNameOrCode) {
    var wrap = document.getElementById('crmRefPartyWrap');
    var selWrap = document.getElementById('crmAgentRefSelectWrap');
    var sel = document.getElementById('crmRefPartySelect');
    var badge = document.getElementById('crmRefPartyCountBadge');
    if (!wrap || !sel) return;
    var hasLinkedThird = Boolean((document.getElementById('crmThirdPartyName') || {}).value);

    var cleanAgent = String(agentNameOrCode || '').trim();
    var hasAgentContext = Boolean(isAgentSelf || (cleanAgent && !/^(direct|self|none|-|)$/i.test(cleanAgent)));
    if (!hasAgentContext) {
        if (selWrap) selWrap.style.display = 'none';
        if (badge) badge.innerText = '';
        sel.innerHTML = '<option value="">-- Optional Reference Party --</option>';
        wrap.style.display = hasLinkedThird ? 'block' : 'none';
        return;
    }

    var custList = window._compiledCustomersList || [];
    var kws = [];
    if (isAgentSelf) {
        if (typeof window.getAgentKeywords === 'function') {
            kws = window.getAgentKeywords({ n: ctx.name || ctx.partyName, c: ctx.code || ctx.partyCode });
        }
        [ctx.name, ctx.partyName, ctx.code, ctx.partyCode].forEach(function (v) {
            var s = String(v || '').trim().toUpperCase();
            if (s && kws.indexOf(s) === -1) kws.push(s);
        });
    } else if (cleanAgent) {
        kws.push(cleanAgent.toUpperCase());
        var agObj = custList.find(function (c) {
            return window.isAgentAccount && window.isAgentAccount(c) && (String(c.n || '').trim().toUpperCase() === cleanAgent.toUpperCase() || String(c.c || '').trim().toUpperCase() === cleanAgent.toUpperCase());
        });
        if (agObj && agObj.c && kws.indexOf(agObj.c.toUpperCase()) === -1) kws.push(agObj.c.toUpperCase());
    }

    var partyMap = new Map();
    function addRefP(code, name, city, bal, drCr, kindTag, pendPcs) {
        var cClean = String(code || name || '').trim();
        var nClean = String(name || cClean).trim();
        if (!cClean && !nClean) return;
        var prefix = kindTag || 'CUST';
        var k = prefix + ':' + cClean.toUpperCase();
        if (!partyMap.has(k)) {
            partyMap.set(k, { code: cClean, name: nClean, city: city || '', bal: Number(bal) || 0, drCr: drCr || '', kindTag: prefix, pendPcs: Number(pendPcs) || 0 });
        }
    }

    if (Array.isArray(window._activeAgentBrokeredParties)) {
        window._activeAgentBrokeredParties.forEach(function (p) {
            addRefP(p.c || p.code, p.n || p.name, p.ct || p.city, p.b, p.d, p._isSupplier ? (p.grp || 'SUP') : 'CUST');
        });
    }
    custList.forEach(function (c) {
        if (window.isAgentAccount && window.isAgentAccount(c)) return;
        if (typeof window.customerMatchesAgent === 'function' && window.customerMatchesAgent(c, kws)) {
            addRefP(c.c || c.code, c.n || c.name, c.ct || c.city, c.b, c.d, 'CUST');
            return;
        }
        try {
            var did = window.sanitizeDocId ? window.sanitizeDocId(c.c) : String(c.c || '').replace(/[\/\.\s]/g, '_');
            var rep = window._accountingReportsCache && window._accountingReportsCache[did];
            if (rep) {
                var osRows = rep.outstanding || rep.os || [];
                var hitOs = osRows.some(function (r) {
                    var ag = String(Array.isArray(r) ? r[9] : (r && (r.ag || r.agent)) || '').trim().toUpperCase();
                    return ag && kws.some(function (kw) { return ag === kw || ag.includes(kw); });
                });
                if (hitOs) addRefP(c.c || c.code, c.n || c.name, c.ct || c.city, c.b, c.d, 'CUST');
            }
        } catch (e) { }
    });

    function appendSuppliersMatchingAgent() {
        var sups = (window._mjData && Array.isArray(window._mjData.suppliers)) ? window._mjData.suppliers : [];
        if (!sups.length) return;
        var supPend = {};
        ((window._mjData && window._mjData.m_pend) || []).forEach(function (r) {
            var nm = String(r.mill || '').trim().toUpperCase();
            if (nm) supPend[nm] = (supPend[nm] || 0) + (Number(r.ppcs) || 0);
        });
        ((window._mjData && window._mjData.j_pend) || []).forEach(function (r) {
            var nm = String(r.party || '').trim().toUpperCase();
            if (nm) supPend[nm] = (supPend[nm] || 0) + (Number(r.bp) || 0);
        });
        sups.forEach(function (s) {
            if (!s) return;
            var brUp = String(s.br || '').trim().toUpperCase();
            var matchedBr = brUp && kws.some(function (kw) { return brUp === kw || brUp.includes(kw) || kw.includes(brUp); });
            if (matchedBr) {
                var nmUp = String(s.n || s.c || '').trim().toUpperCase();
                addRefP(s.c || s.n, s.n || s.c, s.ct, 0, '', s.grp || 'SUP', supPend[nmUp] || 0);
            }
        });
    }
    appendSuppliersMatchingAgent();

    function renderSelectOpts() {
        var arr = Array.from(partyMap.values()).sort(function (a, b) {
            return String(a.name || a.code).localeCompare(String(b.name || b.code));
        });
        var preRef = String(ctx.refPartyCode || ctx.refPartyName || '').trim().toUpperCase();
        var optsHtml = '<option value="">-- Select Reference Party (' + arr.length + ' Cust/Sup) --</option>'
            + arr.map(function (p) {
                var val = p.code + '|' + p.name;
                var isSel = Boolean(preRef && (p.code.toUpperCase() === preRef || p.name.toUpperCase() === preRef));
                var tag = (p.kindTag && p.kindTag !== 'CUST') ? ('[' + p.kindTag + '] ') : '[Cust] ';
                var metric = p.bal > 0 ? (' • ₹' + Math.round(p.bal).toLocaleString('en-IN')) : (p.pendPcs > 0 ? (' • ' + Math.round(p.pendPcs) + ' pc') : '');
                var lbl = tag + p.name + (p.city ? (' (' + p.city + ')') : '') + metric;
                return '<option value="' + escHtml(val) + '" data-name="' + escHtml(p.name) + '"' + (isSel ? ' selected' : '') + '>' + escHtml(lbl) + '</option>';
            }).join('');
        sel.innerHTML = optsHtml;
        if (badge) badge.innerText = arr.length + ' part' + (arr.length === 1 ? 'y' : 'ies');
        var hasThird = Boolean((document.getElementById('crmThirdPartyName') || {}).value);
        if (selWrap) selWrap.style.display = arr.length > 0 ? 'block' : 'none';
        wrap.style.display = (arr.length > 0 || hasThird) ? 'block' : 'none';
    }

    renderSelectOpts();
    if ((!window._mjData || !Array.isArray(window._mjData.suppliers) || !window._mjData.suppliers.length) && typeof window.loadMillJobWorkData === 'function') {
        window.loadMillJobWorkData(false).then(function () {
            appendSuppliersMatchingAgent();
            renderSelectOpts();
        }).catch(function () { });
    }

    // Also pull 1-year brokered parties from AgentDirectories/{agentPhone10} when available
    var agPhone10 = isAgentSelf ? String(ctx.phone || ctx.partyPhone || '').replace(/\D/g, '').slice(-10) : '';
    if (!agPhone10 && cleanAgent) {
        var agRec = custList.find(function (c) {
            return window.isAgentAccount && window.isAgentAccount(c) && (String(c.n || '').trim().toUpperCase() === cleanAgent.toUpperCase() || String(c.c || '').trim().toUpperCase() === cleanAgent.toUpperCase());
        });
        if (agRec && agRec.p) agPhone10 = String(agRec.p).replace(/\D/g, '').slice(-10);
    }
    if (agPhone10.length === 10) {
        try {
            var token = (typeof getCachedAuthToken === 'function') ? await getCachedAuthToken(false) : '';
            var hdrs = token ? { 'Authorization': 'Bearer ' + token } : {};
            var res = await fetch('https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/AgentDirectories/' + agPhone10, { headers: hdrs });
            if (res && res.ok) {
                var doc = await res.json();
                var f = doc && doc.fields;
                var rawJson = (f && f.partiesJson && f.partiesJson.stringValue) || (f && f.matchedPartiesJson && f.matchedPartiesJson.stringValue) || '';
                if (rawJson) {
                    var parsedP = JSON.parse(rawJson);
                    if (Array.isArray(parsedP)) {
                        parsedP.forEach(function (ap) { addRefP(ap.c || ap.code, ap.n || ap.name, ap.ct || ap.city || ap.station, ap.b, ap.d); });
                        renderSelectOpts();
                    }
                }
            }
        } catch (e) { }
    }
};

window._clearUnifiedCrmEntryRef = function () {
    ['crmRefType', 'crmRefId', 'crmRefSummary'].forEach(function (id) {
        var el = document.getElementById(id);
        if (el) el.value = '';
    });
    var b = document.getElementById('crmEntryRefBanner');
    if (b) b.style.display = 'none';
};

window.fetchExternalContacts = async function (forceRefresh) {
    if (!forceRefresh && Array.isArray(window._externalContactsCache) && window._externalContactsCache.length > 0) {
        return window._externalContactsCache;
    }
    try {
        var token = (typeof getCachedAuthToken === 'function') ? await getCachedAuthToken(false) : '';
        var url = 'https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents:runQuery';
        var res = await fetch(url, {
            method: 'POST',
            headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { 'Authorization': 'Bearer ' + token } : {}),
            body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'ExternalContacts' }], orderBy: [{ field: { fieldPath: 'updatedAt' }, direction: 'DESCENDING' }], limit: 200 } })
        });
        var rows = res.ok ? await res.json() : [];
        var list = [];
        function sv(f, k) { return (f && f[k] && f[k].stringValue) ? f[k].stringValue : ''; }
        (Array.isArray(rows) ? rows : []).forEach(function (r) {
            if (!r.document || !r.document.fields) return;
            var f = r.document.fields;
            list.push({
                id: sv(f, 'id') || r.document.name.split('/').pop(),
                name: sv(f, 'name'),
                trade: sv(f, 'trade') || 'Vendor',
                phone: sv(f, 'phone').replace(/\D/g, '').slice(-10),
                site: sv(f, 'site') || 'General'
            });
        });
        window._externalContactsCache = list;
        return list;
    } catch (e) {
        return window._externalContactsCache || [];
    }
};

window.saveExternalContact = async function (obj) {
    var cleanName = String((obj && obj.name) || '').trim();
    if (!cleanName) throw new Error('Vendor / Electrician name is required.');
    var cleanTrade = String((obj && obj.trade) || 'Vendor').trim() || 'Vendor';
    var cleanPhone = String((obj && obj.phone) || '').replace(/\D/g, '').slice(-10);
    var cleanSite = String((obj && obj.site) || 'General').trim() || 'General';
    var actor = (typeof window.getStaffActorInfo === 'function') ? window.getStaffActorInfo() : { name: 'Staff' };
    var nowIso = new Date().toISOString();
    var id = (obj && obj.id) || ('ext_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6));
    var token = (typeof getCachedAuthToken === 'function') ? await getCachedAuthToken(true) : '';
    var headers = Object.assign({ 'Content-Type': 'application/json' }, token ? { 'Authorization': 'Bearer ' + token } : {});
    var res = await fetch('https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/ExternalContacts/' + encodeURIComponent(id), {
        method: 'PATCH',
        headers: headers,
        body: JSON.stringify({
            fields: {
                id: { stringValue: id },
                name: { stringValue: cleanName },
                trade: { stringValue: cleanTrade },
                phone: { stringValue: cleanPhone },
                site: { stringValue: cleanSite },
                addedBy: { stringValue: actor.name || 'Staff' },
                updatedAt: { timestampValue: nowIso }
            }
        })
    });
    if (!res.ok) throw new Error('Failed to save contact (HTTP ' + res.status + ')');
    var saved = { id: id, name: cleanName, trade: cleanTrade, phone: cleanPhone, site: cleanSite };
    window._externalContactsCache = (window._externalContactsCache || []).filter(function (x) { return x.id !== id; });
    window._externalContactsCache.unshift(saved);
    return saved;
};

window._saveInlineExternalVendor = async function () {
    var nEl = document.getElementById('crmExtVendorName');
    var tEl = document.getElementById('crmExtVendorTrade');
    var pEl = document.getElementById('crmExtVendorPhone');
    var sEl = document.getElementById('crmExtVendorSite');
    var name = nEl ? nEl.value.trim() : '';
    var trade = tEl ? tEl.value : 'Electrician';
    var phone = pEl ? pEl.value.replace(/\D/g, '').slice(-10) : '';
    var site = sEl ? sEl.value : 'General';
    if (!name) { alert('Enter Vendor / Electrician name'); return; }
    try {
        var saved = await window.saveExternalContact({ name: name, trade: trade, phone: phone, site: site });
        if (nEl) nEl.value = '';
        if (pEl) pEl.value = '';
        var box = document.getElementById('crmExtVendorBox');
        if (box) box.style.display = 'none';
        document.getElementById('crmPartyCode').value = saved.id;
        document.getElementById('crmPartyName').value = saved.name;
        document.getElementById('crmPartyPhone').value = saved.phone;
        document.getElementById('crmPartyStation').value = saved.site;
        document.getElementById('crmPartyAgent').value = '';
        document.getElementById('crmPartyGroup').value = saved.trade.toUpperCase();
        var srchInp = document.getElementById('crmUnifiedContactSearchInput');
        if (srchInp) srchInp.value = saved.name;
        var subEl = document.getElementById('crmModalPartySubtitle');
        if (subEl) subEl.innerText = saved.name + ' (' + saved.trade + ' • ' + saved.site + ')';
        var metaEl = document.getElementById('crmModalPartyMeta');
        if (metaEl) metaEl.innerText = '[🔧 VENDOR · ' + saved.trade.toUpperCase() + '] Phone: ' + (saved.phone || 'None');
        window._crmModalPartyCategory = 'all';
        window._renderCrmModalPhonesPicker(saved.phone ? [saved.phone] : [], saved.phone || '');
        window.renderCRMOutcomesUI('work');
    } catch (e) {
        alert(e.message || 'Could not save vendor');
    }
};

window._handleCrmThirdPartySearch = function (val) {
    var resEl = document.getElementById('crmThirdPartySearchResults');
    if (!resEl) return;
    var q = String(val || '').trim();
    if (q.length < 2) { resEl.innerHTML = ''; resEl.style.display = 'none'; return; }
    var hits = window.searchAllCRMContacts(q, function () {
        var inp = document.getElementById('crmThirdPartySearchInput');
        if (inp && inp.value === val) window._handleCrmThirdPartySearch(val);
    });
    window._crmThirdPartyHits = hits;
    if (!hits.length) {
        resEl.innerHTML = '<div style="padding:7px; font-size:11px; color:#94a3b8; text-align:center;">No matching Mill / Agent / Vendor / Party</div>';
        resEl.style.display = 'block';
        return;
    }
    resEl.innerHTML = hits.map(function (h, i) {
        return '<div onclick="window._pickCrmThirdParty(' + i + ')" style="padding:5px 8px; border-bottom:1px solid #fef3c7; cursor:pointer;">'
            + '<div style="display:flex; align-items:center; gap:5px; flex-wrap:wrap;">'
            + '<span style="font-weight:700; font-size:11px; color:#0f172a;">' + escHtml(h.name) + '</span>'
            + '<span style="font-size:8.5px; font-weight:800; padding:1px 5px; border-radius:4px; background:' + h.badgeBg + '; color:' + h.badgeClr + ';">' + escHtml(h.badge) + '</span>'
            + '</div>'
            + '<div style="font-size:9.5px; color:#64748b;">' + (h.station ? escHtml(h.station) + ' • ' : '') + escHtml(h.phones.join(', ') || 'No phone') + '</div>'
            + '</div>';
    }).join('');
    resEl.style.display = 'block';
};

window._pickCrmThirdParty = function (idx) {
    var h = (window._crmThirdPartyHits || [])[idx];
    var resEl = document.getElementById('crmThirdPartySearchResults');
    if (resEl) resEl.style.display = 'none';
    if (!h) return;
    document.getElementById('crmThirdPartyCode').value = h.code || '';
    document.getElementById('crmThirdPartyName').value = h.name || '';
    document.getElementById('crmThirdPartyPhone').value = h.phone || '';
    document.getElementById('crmThirdPartyKind').value = h.kind === 'vendor' ? (h.group || 'Vendor') : (h.badge || h.kind || '');
    var inp = document.getElementById('crmThirdPartySearchInput');
    if (inp) inp.value = '';
    var bEl = document.getElementById('crmSelectedThirdPartyBadge');
    var tEl = document.getElementById('crmSelectedThirdPartyText');
    if (tEl) tEl.innerText = '🔗 3rd Party: ' + h.name + ' [' + (h.badge || h.kind) + ']' + (h.phone ? (' • ' + h.phone) : '');
    if (bEl) bEl.style.display = 'flex';
    if (typeof window._syncCrmWaFollowUpInput === 'function') window._syncCrmWaFollowUpInput(false);
};

window._clearCrmThirdParty = function () {
    ['crmThirdPartyCode', 'crmThirdPartyName', 'crmThirdPartyPhone', 'crmThirdPartyKind'].forEach(function (id) {
        var el = document.getElementById(id);
        if (el) el.value = '';
    });
    var bEl = document.getElementById('crmSelectedThirdPartyBadge');
    if (bEl) bEl.style.display = 'none';
    if (typeof window._syncCrmWaFollowUpInput === 'function') window._syncCrmWaFollowUpInput(false);
};

window._renderCrmRepliesThread = function (replies, activityLog) {
    var listEl = document.getElementById('crmExistingRepliesList');
    if (!listEl) return;
    var repArr = Array.isArray(replies) ? replies : [];
    var actArr = Array.isArray(activityLog) ? activityLog : [];
    var merged = [];
    repArr.forEach(function (r) {
        if (!r || !r.text) return;
        merged.push({ ts: String(r.ts || ''), who: r.who || 'Party', by: r.by || 'Staff', text: r.text, kind: 'reply' });
    });
    actArr.forEach(function (a) {
        if (!a || !a.action) return;
        merged.push({ ts: String(a.ts || ''), who: a.by || 'Team', text: a.action + (a.detail ? (' • ' + a.detail) : ''), kind: 'status' });
    });
    merged.sort(function (a, b) { return a.ts.localeCompare(b.ts); });
    if (!merged.length) {
        listEl.innerHTML = '';
        listEl.style.display = 'none';
        return;
    }
    listEl.style.display = 'block';
    listEl.innerHTML = merged.map(function (r) {
        var dStr = '';
        try { if (r.ts) dStr = new Date(r.ts).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true }); } catch (e) { }
        if (r.kind === 'status') {
            return '<div style="padding:2px 0; border-bottom:1px dashed #e2e8f0; font-size:9.5px; color:#64748b;">'
                + '<span style="font-weight:700; color:#475569;">⏱ ' + escHtml(r.who) + '</span> '
                + escHtml(r.text) + (dStr ? (' <span style="color:#94a3b8;">(' + escHtml(dStr) + ')</span>') : '')
                + '</div>';
        }
        return '<div style="padding:3px 0; border-bottom:1px dashed #e2e8f0;">'
            + '<span style="font-weight:700; color:#0f766e;">🗣️ ' + escHtml(r.who) + '</span>'
            + (dStr ? (' <span style="font-size:9px; color:#94a3b8;">(' + escHtml(dStr) + ' • ' + escHtml(r.by || 'Staff') + ')</span>') : '')
            + ': ' + escHtml(r.text)
            + '</div>';
    }).join('');
};

window._renderCrmAssignChecklist = function (roster, preAssignStr, preGroupsStr, prePhonesStr) {
    var grpBox = document.getElementById('crmAssignGroupsGrid');
    var usrBox = document.getElementById('crmAssignUsersList');
    if (!grpBox || !usrBox) return;

    var selGroups = new Set();
    String(preGroupsStr || '').split(',').map(function (x) { return x.trim().toLowerCase(); }).filter(Boolean).forEach(function (g) { selGroups.add(g); });
    String(preAssignStr || '').split(',').forEach(function (tok) {
        var t = tok.trim();
        if (/^GROUP:/i.test(t)) selGroups.add(t.slice(6).toLowerCase());
    });

    var selPhones = new Set();
    String(prePhonesStr || '').split(',').concat(String(preAssignStr || '').split(',')).forEach(function (x) {
        if (/^GROUP:/i.test(x.trim())) return;
        var p10 = String(x || '').replace(/\D/g, '').slice(-10);
        if (p10.length === 10) selPhones.add(p10);
    });
    var isPool = Boolean(!selGroups.size && !selPhones.size && (!preAssignStr || String(preAssignStr).toUpperCase() === 'POOL'));
    var startMulti = Boolean((selGroups.size + selPhones.size) > 1);

    window._crmAssignSelGroups = selGroups;
    window._crmAssignSelPhones = selPhones;
    window._crmAssignPool = isPool;
    window._crmAssignMultiMode = startMulti;
    window._crmAssignRosterCache = Array.isArray(roster) ? roster : [];
    var multiChk = document.getElementById('crmAssignMultiToggle');
    if (multiChk) multiChk.checked = startMulti;

    var deptList = [
        { id: 'accounts', lbl: 'Accounts' },
        { id: 'sales', lbl: 'Sales' },
        { id: 'dispatch', lbl: 'Dispatch' },
        { id: 'management', lbl: 'Management' },
        { id: 'maintenance', lbl: 'Maintenance' }
    ];

    function redrawGroups() {
        grpBox.innerHTML = deptList.map(function (d) {
            var cnt = window._crmAssignRosterCache.filter(function (m) { return String(m.teamGroup || '').toLowerCase() === d.id; }).length;
            var chk = window._crmAssignSelGroups.has(d.id);
            return '<label style="display:inline-flex; align-items:center; gap:4px; padding:3px 7px; border-radius:14px; font-size:10.5px; font-weight:700; cursor:pointer; border:1px solid ' + (chk ? '#1d4ed8' : '#cbd5e1') + '; background:' + (chk ? '#dbeafe' : '#fff') + '; color:' + (chk ? '#1e40af' : '#334155') + ';">'
                + '<input type="checkbox" ' + (chk ? 'checked' : '') + ' onchange="window._toggleCrmAssignGroup(\'' + d.id + '\', this.checked)" style="margin:0;"> 🏢 ' + d.lbl + ' (' + cnt + ')</label>';
        }).join('')
            + '<label style="display:inline-flex; align-items:center; gap:4px; padding:3px 7px; border-radius:14px; font-size:10.5px; font-weight:700; cursor:pointer; border:1px solid ' + (window._crmAssignPool ? '#d97706' : '#cbd5e1') + '; background:' + (window._crmAssignPool ? '#fef3c7' : '#fff') + '; color:' + (window._crmAssignPool ? '#92400e' : '#475569') + ';">'
            + '<input type="checkbox" ' + (window._crmAssignPool ? 'checked' : '') + ' onchange="window._toggleCrmAssignPool(this.checked)" style="margin:0;"> Open Pool</label>';
    }

    window._redrawCrmAssignGroups = redrawGroups;
    redrawGroups();
    var pBody = document.getElementById('crmAssignPickerBody');
    if (pBody) pBody.style.display = 'none';
    window._filterCrmAssignUsers((document.getElementById('crmAssignSearchInput') || {}).value || '');
    window._updateCrmAssignSummary();
};

window._toggleCrmMultiMode = function (enabled) {
    window._crmAssignMultiMode = Boolean(enabled);
    if (!window._crmAssignMultiMode) {
        if (window._crmAssignSelGroups && window._crmAssignSelGroups.size > 0) {
            var firstG = Array.from(window._crmAssignSelGroups)[0];
            window._crmAssignSelGroups = new Set([firstG]);
            window._crmAssignSelPhones = new Set();
        } else if (window._crmAssignSelPhones && window._crmAssignSelPhones.size > 1) {
            var firstP = Array.from(window._crmAssignSelPhones)[0];
            window._crmAssignSelPhones = new Set([firstP]);
        }
        if (window._redrawCrmAssignGroups) window._redrawCrmAssignGroups();
        window._filterCrmAssignUsers((document.getElementById('crmAssignSearchInput') || {}).value || '');
        window._updateCrmAssignSummary();
    }
};

window._toggleCrmAssignGroup = function (grpId, checked) {
    window._crmAssignSelGroups = window._crmAssignSelGroups || new Set();
    if (checked) {
        if (!window._crmAssignMultiMode) {
            window._crmAssignSelGroups.clear();
            if (window._crmAssignSelPhones) window._crmAssignSelPhones.clear();
        }
        window._crmAssignSelGroups.add(grpId);
        window._crmAssignPool = false;
        if (!window._crmAssignMultiMode) {
            var pb = document.getElementById('crmAssignPickerBody');
            if (pb) pb.style.display = 'none';
        }
    } else {
        window._crmAssignSelGroups.delete(grpId);
    }
    if (window._redrawCrmAssignGroups) window._redrawCrmAssignGroups();
    if (!window._crmAssignMultiMode) window._filterCrmAssignUsers((document.getElementById('crmAssignSearchInput') || {}).value || '');
    window._updateCrmAssignSummary();
};

window._toggleCrmAssignUser = function (phone10, checked) {
    window._crmAssignSelPhones = window._crmAssignSelPhones || new Set();
    if (checked) {
        if (!window._crmAssignMultiMode) {
            window._crmAssignSelPhones.clear();
            if (window._crmAssignSelGroups) window._crmAssignSelGroups.clear();
            if (window._redrawCrmAssignGroups) window._redrawCrmAssignGroups();
            var pb = document.getElementById('crmAssignPickerBody');
            if (pb) pb.style.display = 'none';
        }
        window._crmAssignSelPhones.add(phone10);
        window._crmAssignPool = false;
    } else {
        window._crmAssignSelPhones.delete(phone10);
    }
    window._filterCrmAssignUsers((document.getElementById('crmAssignSearchInput') || {}).value || '');
    window._updateCrmAssignSummary();
};

window._toggleCrmAssignPool = function (checked) {
    window._crmAssignPool = Boolean(checked);
    if (checked) {
        window._crmAssignSelGroups = new Set();
        window._crmAssignSelPhones = new Set();
        if (!window._crmAssignMultiMode) {
            var pb = document.getElementById('crmAssignPickerBody');
            if (pb) pb.style.display = 'none';
        }
    }
    if (window._redrawCrmAssignGroups) window._redrawCrmAssignGroups();
    window._filterCrmAssignUsers((document.getElementById('crmAssignSearchInput') || {}).value || '');
    window._updateCrmAssignSummary();
};

window._filterCrmAssignUsers = function (query) {
    var usrBox = document.getElementById('crmAssignUsersList');
    if (!usrBox) return;
    var q = String(query || '').trim().toLowerCase();
    var aInfo = (typeof window.getStaffActorInfo === 'function') ? window.getStaffActorInfo() : { phone10: '', name: 'Myself' };
    var roster = (window._crmAssignRosterCache || []).slice();
    if (aInfo.phone10 && aInfo.phone10.length === 10 && !roster.some(function (m) { return m.phone10 === aInfo.phone10; })) {
        roster.unshift({ phone10: aInfo.phone10, name: aInfo.name || 'Myself', role: 'staff', teamGroup: '' });
    }
    var filtered = roster.filter(function (m) {
        if (!q) return true;
        return (String(m.name || '') + ' ' + m.phone10 + ' ' + String(m.teamGroup || '')).toLowerCase().indexOf(q) !== -1;
    });
    if (!filtered.length) {
        usrBox.innerHTML = '<div style="font-size:10.5px; color:#94a3b8; padding:4px;">No matching staff user</div>';
        return;
    }
    usrBox.innerHTML = filtered.map(function (m) {
        var isSelf = Boolean(aInfo.phone10 && m.phone10 === aInfo.phone10);
        var chk = window._crmAssignSelPhones && window._crmAssignSelPhones.has(m.phone10);
        var lbl = (isSelf ? '⭐ ' : '') + (m.name || m.phone10) + (m.teamGroup ? (' [' + m.teamGroup.slice(0, 4).toUpperCase() + ']') : '');
        return '<label style="display:inline-flex; align-items:center; gap:4px; padding:3px 7px; border-radius:6px; font-size:10.5px; font-weight:600; cursor:pointer; border:1px solid ' + (chk ? '#7c3aed' : '#e2e8f0') + '; background:' + (chk ? '#f5f3ff' : '#f8fafc') + '; color:' + (chk ? '#5b21b6' : '#334155') + ';">'
            + '<input type="checkbox" ' + (chk ? 'checked' : '') + ' onchange="window._toggleCrmAssignUser(\'' + escHtml(m.phone10) + '\', this.checked)" style="margin:0;"> ' + escHtml(lbl) + '</label>';
    }).join('');
};

window._getSelectedCrmAssignState = function () {
    var grps = Array.from(window._crmAssignSelGroups || []);
    var usrs = Array.from(window._crmAssignSelPhones || []);
    var roster = window._crmAssignRosterCache || [];
    var aInfo = (typeof window.getStaffActorInfo === 'function') ? window.getStaffActorInfo() : { phone10: '', name: 'Myself' };
    var mergedPhones = new Set(usrs);
    grps.forEach(function (gId) {
        roster.forEach(function (m) {
            if (String(m.teamGroup || '').toLowerCase() === gId && m.phone10) mergedPhones.add(m.phone10);
        });
    });
    var labels = [];
    grps.forEach(function (gId) { labels.push(gId.charAt(0).toUpperCase() + gId.slice(1) + ' Team'); });
    usrs.forEach(function (p10) {
        var f = roster.find(function (m) { return m.phone10 === p10; });
        var nm = (f && f.name) ? f.name : (aInfo.phone10 === p10 ? (aInfo.name || p10) : p10);
        labels.push(nm);
    });
    var assignTarget = 'POOL';
    var assignTargetName = 'Anyone / Team Pool';
    if (grps.length > 0 && usrs.length === 0 && grps.length === 1) {
        assignTarget = 'GROUP:' + grps[0];
        assignTargetName = labels[0];
    } else if (usrs.length === 1 && grps.length === 0) {
        assignTarget = usrs[0];
        assignTargetName = labels[0];
    } else if (grps.length > 0 || usrs.length > 0) {
        assignTarget = 'MULTI';
        assignTargetName = labels.join(' + ');
    }
    return {
        assignTarget: assignTarget,
        assignTargetName: assignTargetName,
        assignedGroup: grps[0] || '',
        assignedGroups: grps.join(','),
        assignedToPhonesStr: Array.from(mergedPhones).join(',')
    };
};

window._updateCrmAssignSummary = function () {
    var el = document.getElementById('crmAssignSummaryBadge');
    if (!el) return;
    var st = window._getSelectedCrmAssignState();
    el.innerText = 'Owner: ' + st.assignTargetName + (st.assignedToPhonesStr ? (' (' + st.assignedToPhonesStr.split(',').length + ')') : '');
};

window._renderCrmModalPhonesPicker = function (allPhones, lastUsedTop) {
    var box = document.getElementById('crmModalPhonesPickerContainer');
    if (!box) return;
    if (!Array.isArray(allPhones) || allPhones.length === 0) {
        box.innerHTML = '';
        box.style.display = 'none';
        return;
    }
    box.style.display = 'block';
    box.innerHTML = ''
        + '    <div style="border:1px solid #e2e8f0; border-radius:8px; padding:7px 9px; background:#f8fafc;">'
        + '      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:5px;">'
        + '        <span style="font-weight:700; color:#334155; font-size:11px;">Party / Supplier Numbers (' + allPhones.length + ')</span>'
        + '        <label style="display:inline-flex; align-items:center; gap:4px; font-size:10.5px; font-weight:bold; color:#0369a1; cursor:pointer;">'
        + '          <input type="checkbox" onchange="document.querySelectorAll(\'#crmModalPhonesPickerContainer .crmPhoneChk\').forEach(function(c){c.checked=this.checked;}.bind(this))"> Tick All'
        + '        </label>'
        + '      </div>'
        + '      <div style="display:flex; flex-wrap:wrap; gap:5px;">'
        + allPhones.map(function (ph, idx) {
            var isLast = (ph === lastUsedTop);
            var isChecked = isLast || (!lastUsedTop && idx === 0);
            return '<label style="display:inline-flex; align-items:center; gap:4px; padding:3px 7px; border-radius:6px; border:1px solid ' + (isLast ? '#86efac' : '#cbd5e1') + '; background:' + (isLast ? '#f0fdf4' : '#fff') + '; font-size:11px; cursor:pointer;">'
                + '<input type="checkbox" class="crmPhoneChk" value="' + ph + '" ' + (isChecked ? 'checked' : '') + '>'
                + '<b>' + ph + '</b>'
                + (isLast ? '<span style="font-size:9px; background:#16a34a; color:#fff; padding:0 4px; border-radius:3px;">Last Used</span>' : '')
                + '</label>';
        }).join('')
        + '      </div>'
        + '    </div>';
};

window._useManualUnifiedCrmName = function () {
    var inp = document.getElementById('crmUnifiedContactSearchInput');
    var val = inp ? inp.value.trim() : '';
    var resEl = document.getElementById('crmUnifiedContactSearchResults');
    if (resEl) resEl.style.display = 'none';
    if (!val) return;
    document.getElementById('crmPartyCode').value = '';
    document.getElementById('crmPartyName').value = val;
    document.getElementById('crmPartyPhone').value = '';
    document.getElementById('crmPartyStation').value = '';
    document.getElementById('crmPartyAgent').value = '';
    document.getElementById('crmPartyGroup').value = '';
    var subEl = document.getElementById('crmModalPartySubtitle');
    if (subEl) subEl.innerText = val;
    var metaEl = document.getElementById('crmModalPartyMeta');
    if (metaEl) metaEl.innerText = '[Manual Entry]';
};

window._handleUnifiedCrmContactSearch = function (val) {
    var resEl = document.getElementById('crmUnifiedContactSearchResults');
    if (!resEl) return;
    var q = String(val || '').trim();
    if (q.length < 2) {
        resEl.innerHTML = '';
        resEl.style.display = 'none';
        return;
    }
    var hits = window.searchAllCRMContacts(q, function () {
        var inp = document.getElementById('crmUnifiedContactSearchInput');
        if (inp && inp.value === val) window._handleUnifiedCrmContactSearch(val);
    });
    window._unifiedCrmContactHits = hits;
    var manualRowHtml = '<div onclick="window._useManualUnifiedCrmName()" style="padding:7px 8px; background:#f8fafc; cursor:pointer; font-size:11px; font-weight:700; color:#0284c7;">'
        + '+ Use &quot;' + escHtml(q) + '&quot; as manual name</div>';
    if (hits.length === 0) {
        resEl.innerHTML = '<div style="padding:6px 8px; font-size:10.5px; color:#94a3b8;">No matching customer, supplier, staff or vendor</div>' + manualRowHtml;
        resEl.style.display = 'block';
        return;
    }
    resEl.innerHTML = hits.map(function (h, i) {
        var phTxt = h.phones.length > 0 ? h.phones.join(', ') : 'No phone';
        return '<div onclick="window._pickUnifiedCrmContact(' + i + ')" style="padding:6px 8px; border-bottom:1px solid #f1f5f9; cursor:pointer;">'
            + '<div style="display:flex; align-items:center; gap:5px; flex-wrap:wrap;">'
            + '  <span style="font-weight:700; font-size:11.5px; color:#0f172a;">' + escHtml(h.name) + '</span>'
            + '  <span style="font-size:8.5px; font-weight:800; padding:1px 5px; border-radius:4px; background:' + h.badgeBg + '; color:' + h.badgeClr + ';">' + escHtml(h.badge) + '</span>'
            + '</div>'
            + '<div style="font-size:10px; color:#64748b;">' + (h.station ? escHtml(h.station) + ' • ' : '') + escHtml(phTxt) + '</div>'
            + '</div>';
    }).join('') + manualRowHtml;
    resEl.style.display = 'block';
};

window._pickUnifiedCrmContact = function (idx) {
    var h = (window._unifiedCrmContactHits || [])[idx];
    var resEl = document.getElementById('crmUnifiedContactSearchResults');
    if (resEl) resEl.style.display = 'none';
    if (!h) return;
    document.getElementById('crmPartyCode').value = h.code || '';
    document.getElementById('crmPartyName').value = h.name || '';
    document.getElementById('crmPartyPhone').value = h.phone || '';
    document.getElementById('crmPartyStation').value = h.station || '';
    document.getElementById('crmPartyAgent').value = h.agent || '';
    document.getElementById('crmPartyGroup').value = h.group || '';
    var srchInp = document.getElementById('crmUnifiedContactSearchInput');
    if (srchInp) srchInp.value = h.name || '';
    var subEl = document.getElementById('crmModalPartySubtitle');
    if (subEl) subEl.innerText = h.name + (h.station ? (' (' + h.station + ')') : '');
    var metaEl = document.getElementById('crmModalPartyMeta');
    if (metaEl) metaEl.innerText = '[' + h.badge + '] Phone: ' + (h.phones.join(', ') || 'None');

    if (h.kind === 'staff' && h.phone) {
        var toggle = document.getElementById('crmAssignWorkToggle');
        if (toggle) {
            toggle.checked = true;
            window._toggleCrmWorkAssignFields(true);
        }
        if (window._crmAssignSelPhones) {
            window._crmAssignSelPhones.add(h.phone);
            window._crmAssignPool = false;
            if (window._redrawCrmAssignGroups) window._redrawCrmAssignGroups();
            if (window._filterCrmAssignUsers) window._filterCrmAssignUsers('');
            if (window._updateCrmAssignSummary) window._updateCrmAssignSummary();
        }
    }
    var grpMode = h.kind === 'supplier' ? 'supplier' : ((h.kind === 'staff' || h.kind === 'vendor') ? 'work' : 'customer');
    window._crmModalPartyCategory = (h.kind === 'supplier') ? 'supplier' : ((h.kind === 'staff' || h.kind === 'vendor') ? 'all' : 'customer');
    if (typeof window._populateCrmAgentRefParties === 'function') {
        window._populateCrmAgentRefParties({ code: h.code, name: h.name, phone: h.phone }, h.kind === 'agent', h.agent);
    }
    window.renderCRMOutcomesUI(grpMode);

    var pKey = String(h.code || h.name || '').trim().toUpperCase();
    var lastList = (typeof window.getPartyLastUsedPhones === 'function' && pKey) ? window.getPartyLastUsedPhones(pKey) : [];
    var allPhones = (h.phones || []).slice().sort(function (a, b) {
        var ia = lastList.indexOf(a), ib = lastList.indexOf(b);
        if (ia !== -1 && ib !== -1) return ia - ib;
        if (ia !== -1) return -1;
        if (ib !== -1) return 1;
        return 0;
    });
    window._renderCrmModalPhonesPicker(allPhones, lastList[0] || '');
};

window._inlineAddStaffFromUnifiedCrmModal = async function () {
    if (!window.isSuperAdmin) {
        alert('Only Super Admin can add Staff/Admin roles.');
        return;
    }
    var pInp = document.getElementById('crmInlineStaffPhone');
    var nInp = document.getElementById('crmInlineStaffName');
    var rSel = document.getElementById('crmInlineStaffRole');
    var dSel = document.getElementById('crmInlineStaffDept');
    var raw = (pInp ? pInp.value : '').replace(/\D/g, '').slice(-10);
    if (raw.length !== 10) { alert('Enter valid 10-digit mobile number.'); return; }
    var sName = (nInp ? nInp.value : '').trim();
    var sRole = (rSel ? rSel.value : 'staff') || 'staff';
    var sDept = (dSel ? dSel.value : '') || '';
    if (typeof window.updateTeamMemberRole === 'function') {
        await window.updateTeamMemberRole('+91' + raw, sRole, null, sName, sDept);
    }
    window._staffTeamRoster = null;
    var roster = await window.fetchErpStaffTeamRoster(true);
    window._crmAssignRosterCache = roster || [];
    if (window._crmAssignSelPhones) {
        window._crmAssignSelPhones.add(raw);
        window._crmAssignPool = false;
        if (window._redrawCrmAssignGroups) window._redrawCrmAssignGroups();
        if (window._filterCrmAssignUsers) window._filterCrmAssignUsers('');
        if (window._updateCrmAssignSummary) window._updateCrmAssignSummary();
    }
    var box = document.getElementById('crmModalInlineAddStaffBox');
    if (box) box.style.display = 'none';
    if (pInp) pInp.value = '';
    if (nInp) nInp.value = '';
};

// 3. Unified Single-Window CRM Controller (Call Note / Follow-Up + Assign Work)
window.openPostCallCRMModal = async function (ctx, name, phone, station, agent, callType, durationSec) {
    if (!window.hasCRMAccess || !window.hasCRMAccess()) return;
    if (typeof ctx === 'string') {
        ctx = {
            code: ctx,
            name: name || '',
            phone: phone || '',
            station: station || '',
            agent: agent || '',
            callType: callType || 'outgoing',
            durationSec: durationSec || 0
        };
    }
    ctx = ctx || {};

    var modal = document.getElementById('postCallCRMModal');
    if (!modal) return;

    function decodeVal(v) {
        var s = String(v || '').trim();
        while (s.includes('%')) {
            try { var n = decodeURIComponent(s); if (n === s) break; s = n; } catch (e) { break; }
        }
        return s;
    }

    var rawCode = decodeVal(ctx.code || ctx.partyCode || '');
    var rawName = decodeVal(ctx.name || ctx.partyName || '');
    var rawStation = decodeVal(ctx.station || '');
    var rawAgent = decodeVal(ctx.agent || '');
    var rawGroup = String(ctx.partyGroup || '').trim().toUpperCase();
    var rawPhone = String(ctx.phone || ctx.partyPhone || '').replace(/\D/g, '').slice(-10);
    var refType = String(ctx.refType || '').trim();
    var refId = String(ctx.refId || '').trim();
    var refSummary = String(ctx.refSummary || '').trim();
    var isWorkMode = Boolean(ctx.isWorkMode || ctx.taskId || ctx.assignToPhone);

    if ((!window._compiledCustomersList || !window._compiledCustomersList.length) && typeof window.loadAccountingDirectoryData === 'function') {
        window.loadAccountingDirectoryData(false).catch(function () { });
    }
    if ((!window._mjData || !Array.isArray(window._mjData.suppliers) || !window._mjData.suppliers.length) && typeof window.loadMillJobWorkData === 'function') {
        window.loadMillJobWorkData(false).catch(function () { });
    }

    var isSupplier = Boolean(
        rawGroup === 'SUPPLIER' || rawGroup === 'MILL' || rawGroup === 'JOBWORK' ||
        /mill|jobwork/i.test(refType) ||
        (window._mjData && window._mjData.supMap && (window._mjData.supMap[(rawName || rawCode).toUpperCase()]))
    );

    document.getElementById('crmPartyCode').value = rawCode;
    document.getElementById('crmPartyName').value = rawName;
    document.getElementById('crmPartyPhone').value = rawPhone;
    document.getElementById('crmPartyStation').value = rawStation;
    document.getElementById('crmPartyAgent').value = rawAgent;
    document.getElementById('crmPartyGroup').value = rawGroup || (isSupplier ? 'SUPPLIER' : '');
    document.getElementById('crmTaskId').value = String(ctx.taskId || '');
    document.getElementById('crmRefType').value = refType;
    document.getElementById('crmRefId').value = refId;
    document.getElementById('crmRefSummary').value = refSummary;
    var tpCode = String(ctx.thirdPartyCode || '').trim();
    var tpName = String(ctx.thirdPartyName || '').trim();
    var tpPhone = String(ctx.thirdPartyPhone || '').replace(/\D/g, '').slice(-10);
    var tpKind = String(ctx.thirdPartyKind || '').trim();
    if (document.getElementById('crmThirdPartyCode')) document.getElementById('crmThirdPartyCode').value = tpCode;
    if (document.getElementById('crmThirdPartyName')) document.getElementById('crmThirdPartyName').value = tpName;
    if (document.getElementById('crmThirdPartyPhone')) document.getElementById('crmThirdPartyPhone').value = tpPhone;
    if (document.getElementById('crmThirdPartyKind')) document.getElementById('crmThirdPartyKind').value = tpKind;
    var sBadge = document.getElementById('crmSelectedThirdPartyBadge');
    var sTxt = document.getElementById('crmSelectedThirdPartyText');
    if (sBadge && sTxt) {
        if (tpName) {
            sTxt.innerText = '🔗 3rd Party: ' + tpName + (tpKind ? (' [' + tpKind + ']') : '') + (tpPhone ? (' • ' + tpPhone) : '');
            sBadge.style.display = 'flex';
        } else {
            sBadge.style.display = 'none';
        }
    }
    var tpInp = document.getElementById('crmThirdPartySearchInput');
    if (tpInp) tpInp.value = '';
    var tpRes = document.getElementById('crmThirdPartySearchResults');
    if (tpRes) { tpRes.innerHTML = ''; tpRes.style.display = 'none'; }

    var computedLinkedId = String(ctx.linkedPartyDocId || '').trim();
    if (!computedLinkedId && (rawCode || rawName)) {
        computedLinkedId = (window.sanitizeDocId ? window.sanitizeDocId(rawCode || rawName) : (rawCode || rawName).replace(/[\/\.#\?\[\]\s]/g, '_'));
    }
    if (document.getElementById('crmLinkedPartyDocId')) document.getElementById('crmLinkedPartyDocId').value = computedLinkedId;
    window._editingCrmTaskMeta = {
        taskId: String(ctx.taskId || ''),
        status: String(ctx.status || 'pending'),
        delayReason: String(ctx.delayReason || ''),
        missedCount: Number(ctx.missedCount || 0) || 0,
        createdAt: String(ctx.createdAt || ''),
        replies: Array.isArray(ctx.replies) ? ctx.replies.slice() : [],
        activityLog: Array.isArray(ctx.activityLog) ? ctx.activityLog.slice() : [],
        linkedPartyDocId: computedLinkedId
    };
    window._renderCrmRepliesThread(window._editingCrmTaskMeta.replies, window._editingCrmTaskMeta.activityLog);
    var repInp = document.getElementById('crmPartyReplyInput');
    if (repInp) repInp.value = '';
    var stSel = document.getElementById('crmTaskStatusSelect');
    if (stSel) stSel.value = ctx.status || 'pending';

    var hdrTitle = document.getElementById('crmModalHeaderTitle');
    if (hdrTitle) {
        hdrTitle.innerText = isWorkMode ? 'Assign Work & Follow-Up' : (isSupplier ? 'Supplier Call / Follow-Up & Work' : 'Call Follow-Up & Work');
    }

    var isNoPartyWork = Boolean(isWorkMode && !rawName && !rawCode);
    var subEl = document.getElementById('crmModalPartySubtitle');
    if (subEl) {
        subEl.innerText = isNoPartyWork
            ? 'Internal / General Work (No Party Needed)'
            : ((rawName || rawCode) ? ((rawName || rawCode) + (rawStation ? ' (' + rawStation + ')' : '')) : 'All Contacts (Select Customer / Supplier / Staff)');
    }
    var togglePickerBtn = document.getElementById('crmBtnToggleContactPicker');
    if (togglePickerBtn) togglePickerBtn.innerText = isNoPartyWork ? '+ Link Party (Optional)' : 'Switch Party';

    var pKey = String(rawCode || rawName || '').trim().toUpperCase();
    var masterPhInfo = (typeof window.getPartyAllMasterPhones === 'function' && pKey) ? window.getPartyAllMasterPhones(pKey) : { phones: [], lastUsed: '' };
    var mergedPhoneSet = new Set();
    masterPhInfo.phones.forEach(function (x) { mergedPhoneSet.add(x); });
    var rawPartyPhones = Array.isArray(ctx.partyPhones || ctx.phones) ? (ctx.partyPhones || ctx.phones) : [];
    rawPartyPhones.forEach(function (x) {
        var c = String(x || '').replace(/\D/g, '').slice(-10);
        if (c.length === 10) mergedPhoneSet.add(c);
    });
    if (rawPhone.length === 10) mergedPhoneSet.add(rawPhone);
    var allPhones = Array.from(mergedPhoneSet);
    var lastList = (typeof window.getPartyLastUsedPhones === 'function' && pKey) ? window.getPartyLastUsedPhones(pKey) : [];
    allPhones.sort(function (a, b) {
        var ia = lastList.indexOf(a), ib = lastList.indexOf(b);
        if (ia !== -1 && ib !== -1) return ia - ib;
        if (ia !== -1) return -1;
        if (ib !== -1) return 1;
        return 0;
    });
    var lastUsedTop = lastList[0] || '';
    window._renderCrmModalPhonesPicker(allPhones, lastUsedTop);
    var manPhEl = document.getElementById('crmManualPhoneInput');
    if (manPhEl) manPhEl.value = '';

    var metaEl = document.getElementById('crmModalPartyMeta');
    if (metaEl) {
        if (isNoPartyWork) {
            metaEl.innerText = 'Optional: tap + Link Party (Optional) above if related to a customer/supplier';
        } else {
            var balText = ctx.balance ? ('₹ ' + Number(ctx.balance).toLocaleString('en-IN') + ' ' + (ctx.drCr || '')) : (isSupplier ? 'Supplier' : 'Clear');
            var phShow = allPhones.length > 0 ? allPhones.map(function (p) { return '+91' + p; }).join(', ') : (rawPhone ? '+91' + rawPhone : 'No phone');
            metaEl.innerText = phShow + ' | ' + balText + (rawAgent ? (' | Agent: ' + rawAgent) : '');
        }
    }

    var pickerWrap = document.getElementById('crmUnifiedContactPickerWrap');
    if (pickerWrap) {
        pickerWrap.style.display = (!rawName && !rawCode && !isWorkMode) ? 'block' : 'none';
        var srchInp = document.getElementById('crmUnifiedContactSearchInput');
        if (srchInp) srchInp.value = '';
        var srchRes = document.getElementById('crmUnifiedContactSearchResults');
        if (srchRes) { srchRes.innerHTML = ''; srchRes.style.display = 'none'; }
    }

    var manPhWrap = document.getElementById('crmManualPhoneWrap');
    if (manPhWrap) manPhWrap.style.display = (allPhones.length === 0) ? 'block' : 'none';

    var refBanner = document.getElementById('crmEntryRefBanner');
    var refTextEl = document.getElementById('crmEntryRefText');
    if (refBanner && refTextEl) {
        if (refSummary || (refType && refType !== 'general') || refId) {
            var refBadge = (refType || 'REF').toUpperCase() + (refId ? (' #' + refId) : '');
            refTextEl.innerHTML = '<b>📌 ' + escHtml(refBadge) + ':</b> ' + escHtml([rawName || rawCode, refSummary].filter(Boolean).join(' • '));
            refBanner.style.display = 'block';
        } else {
            refBanner.style.display = 'none';
        }
    }

    var durLabel = document.getElementById('crmCallDurationLabel');
    if (durLabel) {
        var dSec = Number(ctx.durationSec || 0) || 0;
        if (dSec > 0) {
            durLabel.innerHTML = '<i class="fas fa-stopwatch"></i> Duration: ' + dSec + 's';
            durLabel.style.display = 'inline';
        } else {
            durLabel.style.display = 'none';
        }
    }

    var actor = (typeof window.getStaffActorInfo === 'function') ? window.getStaffActorInfo() : { phone10: '', name: 'You' };
    var staffLabel = document.getElementById('crmStaffIdentifier');
    if (staffLabel) staffLabel.innerText = 'Staff: ' + (actor.name || 'You');

    var isSuperAdmMode = Boolean(window.isSuperAdmin && window.isAdminMode);
    var editOutBtn = document.getElementById('crmBtnEditOutcomes');
    if (editOutBtn) editOutBtn.style.display = isSuperAdmMode ? 'inline-flex' : 'none';
    var addStfBtn = document.getElementById('crmModalAddStaffBtn');
    if (addStfBtn) addStfBtn.style.display = window.isSuperAdmin ? 'inline-block' : 'none';

    var isAgentSelf = Boolean(rawGroup === 'AGENT' || (rawCode && rawCode.startsWith('AG')) || (window.isAgentAccount && window.isAgentAccount({ c: rawCode, n: rawName })));
    window._crmModalPartyCategory = (!rawName && !rawCode) ? 'all' : (isSupplier ? 'supplier' : (rawGroup === 'STAFF' ? 'all' : 'customer'));
    var defaultGroup = isSupplier ? 'supplier' : (isWorkMode && (!rawName && !rawCode) ? 'work' : 'customer');
    window.selectCRMCallType(ctx.callType || 'call');

    var initialHeading = String(ctx.heading || ctx.defaultTitle || ctx.title || '');
    var initialDesc = String(ctx.description !== undefined ? ctx.description : (ctx.teamNote || ctx.note || ctx.initialNote || ''));
    if (!initialDesc && !isWorkMode) {
        var qInp = document.getElementById('custRepQuickNote');
        if (qInp && qInp.value) initialDesc = qInp.value.trim();
    }
    var headInp = document.getElementById('crmHeadingInput');
    if (headInp) headInp.value = initialHeading;
    window._crmAutoFilledHeading = '';
    document.getElementById('crmNoteInput').value = initialDesc;
    var fuMsgEl = document.getElementById('crmFollowUpMsgInput');
    if (fuMsgEl) {
        fuMsgEl.value = String(ctx.followUpMsg || '');
        fuMsgEl._userEdited = Boolean(ctx.followUpMsg);
        fuMsgEl._autoFilled = false;
    }
    var waDet = document.getElementById('crmWaSection');
    if (waDet) waDet.open = false;
    // Reset Grey/Finish Purchase Order fields inside modal
    var poTog = document.getElementById('crmPurOrderToggle');
    if (poTog) poTog.checked = Boolean(ctx.isPurOrderMode);
    if (typeof window._toggleCrmPurOrderFields === 'function') window._toggleCrmPurOrderFields(Boolean(ctx.isPurOrderMode));
    if (typeof window._setCrmPurOrderType === 'function') window._setCrmPurOrderType(ctx.purOrderType || 'grey');
    var poQInp = document.getElementById('crmPurQualityInput');
    if (poQInp) poQInp.value = String(ctx.purQuality || '');
    var poQtyInp = document.getElementById('crmPurQtyInput');
    if (poQtyInp) poQtyInp.value = ctx.purQty ? String(ctx.purQty) : '';
    var poRateInp = document.getElementById('crmPurRateInput');
    if (poRateInp) poRateInp.value = ctx.purRate ? String(ctx.purRate) : '';
    var poBrInp = document.getElementById('crmPurBrokerInput');
    if (poBrInp) poBrInp.value = String(ctx.purBroker || (isAgentSelf ? (rawName || rawCode || 'DIRECT') : (rawAgent || 'DIRECT')));
    var poWvInp = document.getElementById('crmPurWeaverInput');
    if (poWvInp) poWvInp.value = String(ctx.purWeaver || (isAgentSelf ? (tpName || '') : (rawName || rawCode || '')));
    var poDtInp = document.getElementById('crmPurOrderDateInput');
    if (poDtInp) poDtInp.value = new Date().toISOString().slice(0, 10);
    var poRmInp = document.getElementById('crmPurRemarkInput');
    if (poRmInp) poRmInp.value = '';
    var waSchChk = document.getElementById('crmWaScheduleToggle');
    if (waSchChk) waSchChk.checked = false;
    var waSchFlds = document.getElementById('crmWaScheduleFields');
    if (waSchFlds) waSchFlds.style.display = 'none';
    var waSchAt = document.getElementById('crmWaScheduleAt');
    if (waSchAt) waSchAt.value = '';
    document.getElementById('crmFollowUpDate').value = ctx.dueDate || ctx.followUpDate || (isWorkMode ? new Date().toISOString().slice(0, 10) : '');
    var prioEl = document.getElementById('crmWorkPrioritySelect');
    if (prioEl) prioEl.value = ctx.priority || 'Normal';
    var errEl = document.getElementById('crmErr');
    if (errEl) errEl.innerText = '';

    var assignToggle = document.getElementById('crmAssignWorkToggle');
    if (assignToggle) assignToggle.checked = isWorkMode;
    window._toggleCrmWorkAssignFields(isWorkMode);
    var initDisp = String(ctx.disposition || '').trim();
    window.selectCRMDisposition(initDisp, defaultGroup);
    window.renderCRMOutcomesUI(defaultGroup, initDisp);
    window._populateCrmAgentRefParties(ctx, isAgentSelf, rawAgent);
    if (typeof window._syncCrmWaFollowUpInput === 'function' && fuMsgEl && !fuMsgEl.value.trim()) {
        window._syncCrmWaFollowUpInput(true);
    }
    var refWrapEl = document.getElementById('crmRefPartyWrap');
    var refSelEl = document.getElementById('crmRefPartySelect');
    if (refWrapEl) {
        var hasRefOpts = Boolean(refSelEl && refSelEl.options && refSelEl.options.length > 1);
        refWrapEl.style.display = (hasRefOpts || Boolean(tpName)) ? 'block' : 'none';
    }

    // Smart Create vs Simple Add-Up / Compact Update Mode
    var isCompactUpdate = Boolean((ctx.taskId && ctx.focusReply) || ctx.isSimpleFollowupUpdate);
    var createWrap = document.getElementById('crmCreateFieldsWrap');
    var compactHdr = document.getElementById('crmCompactUpdateHeader');
    var repBox = document.getElementById('crmReplySectionBox');
    var repToggleBtn = document.getElementById('crmBtnToggleReplyBox');
    var pastBox = document.getElementById('crmPastHistoryBox');
    if (pastBox) { pastBox.style.display = 'none'; pastBox.innerHTML = ''; }
    if (isCompactUpdate) {
        if (createWrap) createWrap.style.display = 'none';
        if (compactHdr) compactHdr.style.display = 'block';
        var cuT = document.getElementById('crmCompactUpdateTitle');
        if (cuT) cuT.innerText = initialHeading || (rawName || 'Follow-Up / Ticket');
        var cuD = document.getElementById('crmCompactUpdateDesc');
        if (cuD) cuD.innerText = ctx.compactSubtitle || initialDesc || 'Type or speak practical update below (tap "✏️ Edit Ticket" to edit details).';
        if (repBox) repBox.style.display = 'block';
        if (repToggleBtn) repToggleBtn.style.display = 'none';
    } else {
        if (createWrap) createWrap.style.display = 'flex';
        if (compactHdr) compactHdr.style.display = 'none';
        if (repToggleBtn) repToggleBtn.style.display = 'inline-block';
        if (repBox) repBox.style.display = (Array.isArray(ctx.replies) && ctx.replies.length > 0) ? 'block' : 'none';
    }

    // Load Past Data (CRMLogs / PartyCRM) cleanly whenever a party is linked
    if (pastBox && (rawCode || rawName || rawPhone) && typeof window.fetchPartyCRMLogs === 'function') {
        pastBox.innerHTML = '<span style="color:#64748b;"><i class="fas fa-spinner fa-spin"></i> Loading past notes...</span>';
        pastBox.style.display = 'block';
        window.fetchPartyCRMLogs({ c: rawCode, n: rawName, p: rawPhone }).then(function (res) {
            var curPartyKey = String(document.getElementById('crmPartyCode').value || document.getElementById('crmPartyName').value || '').trim().toUpperCase();
            if (curPartyKey && curPartyKey !== String(rawCode || rawName).trim().toUpperCase()) return;
            var logs = (res && Array.isArray(res.allLogs)) ? res.allLogs : [];
            var seenNoteKeys = new Set();
            var uniqueLogs = logs.filter(function (l) {
                var cleanTxt = String(l.note || l.disposition || '').trim();
                if (!cleanTxt) return false;
                var dk = (l.disposition || '') + '|' + cleanTxt.toLowerCase();
                if (seenNoteKeys.has(dk)) return false;
                seenNoteKeys.add(dk);
                return true;
            });
            if (uniqueLogs.length === 0) {
                pastBox.style.display = 'none';
                pastBox.innerHTML = '';
                return;
            }
            var rowHtml = function (l) {
                var dtStr = l.createdAt ? new Date(l.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) : '';
                var dTag = l.disposition ? ('<span style="background:#e0f2fe;color:#0369a1;padding:0 4px;border-radius:3px;font-weight:700;font-size:9.5px;margin-right:4px;">' + escHtml(l.disposition) + '</span>') : '';
                var fuTag = (l.followUpDate || l.nextFollowUpDate) ? (' <span style="color:#92400e;font-weight:700;">(' + escHtml(l.followUpDate || l.nextFollowUpDate) + ')</span>') : '';
                return '<div style="padding:3px 0; border-bottom:1px dashed #e2e8f0; line-height:1.3;">'
                    + '<span style="color:#0369a1;font-weight:700;">' + escHtml(dtStr || 'Prev') + ':</span> '
                    + dTag + escHtml(String(l.note || '').trim())
                    + (l.staffName ? (' <span style="color:#64748b;font-size:9.5px;">(' + escHtml(l.staffName) + ')</span>') : '')
                    + fuTag + '</div>';
            };
            var latestTwo = uniqueLogs.slice(0, 2).map(rowHtml).join('');
            var olderHtml = uniqueLogs.length > 2
                ? '<details style="margin-top:3px;"><summary style="cursor:pointer; font-weight:700; color:#0284c7; font-size:10px;">Show all ' + uniqueLogs.length + ' past entries ▾</summary><div style="max-height:110px; overflow-y:auto;">' + uniqueLogs.slice(2, 15).map(rowHtml).join('') + '</div></details>'
                : '';
            pastBox.innerHTML = '<div style="font-weight:800; color:#0f172a; font-size:10.5px; margin-bottom:2px;"><i class="fas fa-history" style="color:#0284c7;"></i> Past Data (' + uniqueLogs.length + ')</div>' + latestTwo + olderHtml;
            pastBox.style.display = 'block';
        }).catch(function () {
            pastBox.style.display = 'none';
        });
    }

    modal.style.display = 'flex';
    if (ctx.focusReply || ctx.isSimpleFollowupUpdate) {
        setTimeout(function () {
            var rEl = document.getElementById('crmPartyReplyInput');
            if (rEl) { rEl.focus(); rEl.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
        }, 80);
    }

    // Populate typable multi-user & multi-group Assign To checklist asynchronously
    var sAssignInp = document.getElementById('crmAssignSearchInput');
    if (sAssignInp) sAssignInp.value = '';
    window.fetchErpStaffTeamRoster(false).then(function (roster) {
        window._renderCrmAssignChecklist(roster || [], ctx.assignToPhone || '', ctx.assignedGroups || ctx.assignedGroup || '', ctx.assignedToPhones || '');
    }).catch(function () { });
};

window.closePostCallCRMModal = function () {
    var modal = document.getElementById('postCallCRMModal');
    if (modal) modal.style.display = 'none';
    if (window._isCRMRecognizing && window._activeCRMRecognition) {
        try { window._activeCRMRecognition.stop(); } catch (e) { }
        window._isCRMRecognizing = false;
    }
};

window.selectCRMCallType = function (type) {
    var el = document.getElementById('crmCallType');
    if (el) el.value = type || 'call';
};

window.selectCRMDisposition = function (disp, groupId) {
    var dispEl = document.getElementById('crmDisposition');
    if (dispEl) dispEl.value = disp || '';
    var grpEl = document.getElementById('crmOutcomeGroup');
    if (grpEl && groupId) grpEl.value = groupId;
    var container = document.getElementById('crmDispositionContainer');
    if (container) {
        container.querySelectorAll('.crm-disp-chip').forEach(function (chip) {
            var val = chip.getAttribute('data-val') || chip.innerText || '';
            var isMatch = Boolean(disp && (val === disp || chip.innerText.includes(disp)));
            chip.style.background = isMatch ? 'var(--myntra-pink)' : '#fff';
            chip.style.color = isMatch ? '#fff' : '#334155';
            chip.style.borderColor = isMatch ? 'var(--myntra-pink)' : '#cbd5e1';
        });
    }
    if (groupId === 'work') {
        var assignToggle = document.getElementById('crmAssignWorkToggle');
        if (assignToggle && !assignToggle.checked) {
            assignToggle.checked = true;
            window._toggleCrmWorkAssignFields(true);
        }
    }
    var headInp = document.getElementById('crmHeadingInput');
    if (disp && headInp) {
        var curH = headInp.value.trim();
        var cleanDispHeading = String(disp).replace(/^[^\w\s]+\s*/u, '').trim() || disp;
        if (!curH || (window._crmAutoFilledHeading && curH === window._crmAutoFilledHeading)) {
            headInp.value = cleanDispHeading;
            window._crmAutoFilledHeading = cleanDispHeading;
        }
    }
    if (typeof window._syncCrmWaFollowUpInput === 'function') {
        window._syncCrmWaFollowUpInput(false);
    }
};

window.setCRMFollowUpDatePreset = function (preset) {
    var inp = document.getElementById('crmFollowUpDate');
    if (!inp) return;
    var d = new Date();
    if (preset === 'tomorrow') {
        d.setDate(d.getDate() + 1);
    } else if (preset === '3days') {
        d.setDate(d.getDate() + 3);
    } else if (preset === 'nextmonday') {
        var day = d.getDay();
        var diff = (day === 0 ? 1 : (8 - day));
        d.setDate(d.getDate() + diff);
    }
    inp.value = d.toISOString().slice(0, 10);
};

// 4. Voice-to-Text Speech Dictation
window.toggleCRMSpeechDictation = async function () {
    var btn = document.getElementById('crmBtnVoiceDictate');
    var btnText = document.getElementById('crmVoiceBtnText');
    var noteInp = document.getElementById('crmNoteInput');
    var langEl = document.getElementById('crmSpeechLang');
    var selectedLang = (langEl && langEl.value) || 'hi-IN';

    // 1. Native Android Speech Recognizer via NativeSpeech plugin (bypasses WebView limitations)
    if (window.Capacitor && window.Capacitor.isNativePlatform() && window.Capacitor.Plugins && window.Capacitor.Plugins.NativeSpeech) {
        try {
            if (btn) btn.style.background = '#fee2e2';
            if (btnText) btnText.innerHTML = '<span style="color:#dc2626;"><i class="fas fa-circle fa-beat"></i> Listening...</span>';

            var res = await window.Capacitor.Plugins.NativeSpeech.startListening({ lang: selectedLang });
            if (res && res.text && noteInp) {
                window.insertTextAtCursor(noteInp, res.text);
            }
        } catch (speechErr) {
            console.warn("Native speech recognizer error:", speechErr);
        } finally {
            if (btn) btn.style.background = '#f1f5f9';
            if (btnText) btnText.innerText = "Speak Note";
        }
        return;
    }

    // If on native platform but NativeSpeech plugin is missing (running on APK v9 or older)
    if (window.Capacitor && window.Capacitor.isNativePlatform()) {
        alert("Voice dictation requires APK v1.0.7 (Version Code 10). Please install the latest APK update from Play Store.");
        return;
    }

    // 2. Browser SpeechRecognition fallback (for desktop web)
    var SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
        alert("Speech Recognition is not supported on this device/browser. Please type your note.");
        return;
    }

    if (window._isCRMRecognizing && window._activeCRMRecognition) {
        window._activeCRMRecognition.stop();
        window._isCRMRecognizing = false;
        if (btn) btn.style.background = '#f1f5f9';
        if (btnText) btnText.innerText = "Speak Note";
        return;
    }

    try {
        var rec = new SpeechRec();
        rec.lang = selectedLang;
        rec.continuous = true;
        rec.interimResults = false;

        rec.onstart = function () {
            window._isCRMRecognizing = true;
            if (btn) btn.style.background = '#fee2e2';
            if (btnText) btnText.innerHTML = '<span style="color:#dc2626;"><i class="fas fa-circle fa-beat"></i> Listening...</span>';
        };

        rec.onresult = function (event) {
            var transcript = '';
            for (var i = event.resultIndex; i < event.results.length; i++) {
                transcript += event.results[i][0].transcript + ' ';
            }
            if (noteInp) {
                window.insertTextAtCursor(noteInp, transcript);
            }
        };

        rec.onerror = function (e) {
            console.warn("Speech recognition error:", e);
            window._isCRMRecognizing = false;
            if (btn) btn.style.background = '#f1f5f9';
            if (btnText) btnText.innerText = "Speak Note";
        };

        rec.onend = function () {
            window._isCRMRecognizing = false;
            if (btn) btn.style.background = '#f1f5f9';
            if (btnText) btnText.innerText = "Speak Note";
        };

        window._activeCRMRecognition = rec;
        rec.start();
    } catch (err) {
        console.error("Speech dictation initialization failed:", err);
        alert("Could not start microphone: " + err.message);
    }
};

window.toggleCRMReplySpeech = async function () {
    var btn = document.getElementById('crmBtnReplyDictate');
    var btnText = document.getElementById('crmReplyVoiceBtnText');
    var replyInp = document.getElementById('crmPartyReplyInput');
    var langEl = document.getElementById('crmSpeechLang');
    var selectedLang = (langEl && langEl.value) || 'hi-IN';

    if (window.Capacitor && window.Capacitor.isNativePlatform() && window.Capacitor.Plugins && window.Capacitor.Plugins.NativeSpeech) {
        try {
            if (btn) btn.style.background = '#ccfbf1';
            if (btnText) btnText.innerHTML = '<span style="color:#0f766e;"><i class="fas fa-circle fa-beat"></i> Listening...</span>';
            var res = await window.Capacitor.Plugins.NativeSpeech.startListening({ lang: selectedLang });
            if (res && res.text && replyInp) window.insertTextAtCursor(replyInp, res.text);
        } catch (speechErr) {
            console.warn("Native reply speech error:", speechErr);
        } finally {
            if (btn) btn.style.background = '#fff';
            if (btnText) btnText.innerText = "Speak Reply";
        }
        return;
    }

    var SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) { alert("Speech Recognition is not supported on this device/browser."); return; }
    if (window._isCRMReplyRecognizing && window._activeCRMReplyRecognition) {
        window._activeCRMReplyRecognition.stop();
        window._isCRMReplyRecognizing = false;
        if (btn) btn.style.background = '#fff';
        if (btnText) btnText.innerText = "Speak Reply";
        return;
    }
    try {
        var rec = new SpeechRec();
        rec.lang = selectedLang;
        rec.continuous = true;
        rec.interimResults = false;
        rec.onstart = function () {
            window._isCRMReplyRecognizing = true;
            if (btn) btn.style.background = '#ccfbf1';
            if (btnText) btnText.innerHTML = '<span style="color:#0f766e;"><i class="fas fa-circle fa-beat"></i> Listening...</span>';
        };
        rec.onresult = function (event) {
            var transcript = '';
            for (var i = event.resultIndex; i < event.results.length; i++) transcript += event.results[i][0].transcript + ' ';
            if (replyInp) window.insertTextAtCursor(replyInp, transcript);
        };
        rec.onerror = rec.onend = function () {
            window._isCRMReplyRecognizing = false;
            if (btn) btn.style.background = '#fff';
            if (btnText) btnText.innerText = "Speak Reply";
        };
        window._activeCRMReplyRecognition = rec;
        rec.start();
    } catch (err) {
        alert("Could not start microphone: " + err.message);
    }
};

window.pasteAndLookupCaller = async function () {
    var raw = '';
    try {
        if (navigator.clipboard && navigator.clipboard.readText) {
            raw = await navigator.clipboard.readText();
        }
    } catch (e) { }
    if (!raw) {
        raw = prompt("Enter or paste 10-digit phone number to look up:");
    }
    if (!raw) return;
    var p10 = String(raw).replace(/\D/g, '').slice(-10);
    if (p10.length !== 10) {
        alert("Please enter a valid 10-digit mobile number (got: " + raw + ")");
        return;
    }
    var searchInput = document.getElementById('custSearchInput');
    if (searchInput) {
        searchInput.value = p10;
        if (typeof window.renderCustomerDirectoryUI === 'function') {
            window.renderCustomerDirectoryUI();
        }
    }

    // Direct 1-tap open: If exactly 1 customer matches this phone number, open their full Sales & OS reports modal directly!
    var list = window._compiledCustomersList || [];
    var matched = list.filter(function (c) {
        var rawList = Array.isArray(c.cleanPhones) && c.cleanPhones.length ? c.cleanPhones : (Array.isArray(c.phones) && c.phones.length ? c.phones : (c.p || c.phone ? [c.p || c.phone] : []));
        return rawList.some(function (num) { return String(num || '').replace(/\D/g, '').slice(-10) === p10; });
    });

    if (matched.length === 0 && typeof window.findAccountsByPhone === 'function') {
        try {
            var cloudAccts = await window.findAccountsByPhone(p10);
            if (cloudAccts && cloudAccts.length > 0) {
                cloudAccts.forEach(function (first) {
                    var m = list.find(c => (c.c === first.code || c.n === first.name));
                    if (!m) {
                        m = {
                            c: first.code,
                            n: first.name,
                            ct: first.station || '',
                            st: first.state || '',
                            p: p10,
                            cleanPhones: [p10],
                            phones: [p10],
                            ag: first.agent || '',
                            tr: first.transport || '',
                            g: first.gst || '',
                            b: 0,
                            d: '',
                            role: first.role || 'customer'
                        };
                        list.push(m);
                    }
                    matched.push(m);
                });
            }
        } catch (e) { }
    }

    if (matched.length > 1) {
        var myCd = {};
        try { myCd = JSON.parse(localStorage.getItem('dsCustomerDetails') || '{}'); } catch (e) { }
        var isSelf = !window.hasCRMAccess();
        var isAgentUser = isSelf && window.isAgentAccount(myCd);
        var hasAg = matched.some(c => window.isAgentAccount(c));
        if (isAgentUser || (!isSelf && hasAg)) {
            matched = matched.filter(c => window.isAgentAccount(c));
        } else if (isSelf) {
            matched = matched.filter(c => !window.isAgentAccount(c));
        }
    }

    if (matched.length > 1) {
        var lastBillingAcc = matched[0];
        var latestDate = '';
        matched.forEach(function (acc) {
            var accCode = window.sanitizeDocId ? window.sanitizeDocId(acc.c) : String(acc.c).replace(/[\/\.\s]/g, '_');
            var rep = window._accountingReportsCache && window._accountingReportsCache[accCode];
            var bDate = (rep && rep.finishSales && rep.finishSales.length > 0 && rep.finishSales[0][0]) || acc.lastBillDate || '';
            if (bDate && (!latestDate || bDate > latestDate)) {
                latestDate = bDate;
                lastBillingAcc = acc;
            }
        });

        if (typeof window.selectPartyForOrder === 'function') {
            window.selectPartyForOrder(lastBillingAcc);
        }
        if (typeof window.openCustomerReportsModal === 'function') {
            setTimeout(function () {
                window.openCustomerReportsModal(lastBillingAcc.c || lastBillingAcc.code || lastBillingAcc.n, false, matched);
            }, 150);
        }
    } else if (matched.length === 1) {
        if (typeof window.selectPartyForOrder === 'function') {
            window.selectPartyForOrder(matched[0]);
        }
        if (typeof window.openCustomerReportsModal === 'function') {
            setTimeout(function () {
                window.openCustomerReportsModal(matched[0].c || matched[0].code || matched[0].n, false);
            }, 150);
        }
    }
};

// 5. Unified Save (Call Note / Follow-Up + Assign Staff Work) to Firestore
window.savePostCallCRM = async function () {
    if (!window.hasCRMAccess || !window.hasCRMAccess()) return;
    var saveBtn = document.getElementById('crmBtnSave');
    var errEl = document.getElementById('crmErr');
    if (errEl) errEl.innerText = '';

    var rawC = document.getElementById('crmPartyCode').value || '';
    try { rawC = decodeURIComponent(rawC); } catch (e) { }
    var code = rawC.trim();

    var rawN = document.getElementById('crmPartyName').value || '';
    try { rawN = decodeURIComponent(rawN); } catch (e) { }
    var name = rawN.trim();

    var pickedList = [];
    document.querySelectorAll('#crmModalPhonesPickerContainer .crmPhoneChk:checked').forEach(function (c) {
        if (c.value && pickedList.indexOf(c.value) === -1) pickedList.push(c.value);
    });
    var manualPh = ((document.getElementById('crmManualPhoneInput') || {}).value || '').replace(/\D/g, '').slice(-10);
    if (manualPh.length === 10 && pickedList.indexOf(manualPh) === -1) pickedList.unshift(manualPh);
    var hiddenPh = String(document.getElementById('crmPartyPhone').value || '').replace(/\D/g, '').slice(-10);
    if (pickedList.length === 0 && hiddenPh.length === 10) pickedList.push(hiddenPh);

    var phone = pickedList[0] || hiddenPh || '';
    var phonesStr = pickedList.join(',');
    var station = document.getElementById('crmPartyStation').value.trim();
    var agent = document.getElementById('crmPartyAgent').value.trim();
    var partyGroup = document.getElementById('crmPartyGroup').value.trim();
    var taskIdExisting = document.getElementById('crmTaskId').value.trim();
    var refType = document.getElementById('crmRefType').value.trim() || 'general';
    var refId = document.getElementById('crmRefId').value.trim();
    var refSummary = document.getElementById('crmRefSummary').value.trim();
    var thirdPartyCode = ((document.getElementById('crmThirdPartyCode') || {}).value || '').trim();
    var thirdPartyName = ((document.getElementById('crmThirdPartyName') || {}).value || '').trim();
    var thirdPartyPhone = ((document.getElementById('crmThirdPartyPhone') || {}).value || '').replace(/\D/g, '').slice(-10);
    var thirdPartyKind = ((document.getElementById('crmThirdPartyKind') || {}).value || '').trim();
    var linkedPartyDocIdInp = ((document.getElementById('crmLinkedPartyDocId') || {}).value || '').trim();

    var callType = (document.getElementById('crmCallType') || {}).value || 'call';
    var disposition = (document.getElementById('crmDisposition') || {}).value || '';
    var headingText = ((document.getElementById('crmHeadingInput') || {}).value || '').trim();
    var note = ((document.getElementById('crmNoteInput') || {}).value || '').trim();
    var replyText = ((document.getElementById('crmPartyReplyInput') || {}).value || '').trim();
    var fuMsgEl = document.getElementById('crmFollowUpMsgInput');
    var followUpMsg = (fuMsgEl && fuMsgEl._userEdited && !fuMsgEl._autoFilled) ? (fuMsgEl.value || '').trim() : '';
    var promisedAmount = 0;
    var followUpDate = ((document.getElementById('crmFollowUpDate') || {}).value || '').trim();
    var selectedTaskStatus = ((document.getElementById('crmTaskStatusSelect') || {}).value || '').trim() || 'pending';

    var refPartySel = document.getElementById('crmRefPartySelect');
    var refPartyVal = (refPartySel && refPartySel.value) ? refPartySel.value.split('|') : [];
    var refPartyCode = String(refPartyVal[0] || '').trim();
    var refPartyName = String(refPartyVal[1] || refPartyCode || '').trim();

    var assignWorkChecked = Boolean((document.getElementById('crmAssignWorkToggle') || {}).checked);
    var purOrderChecked = Boolean((document.getElementById('crmPurOrderToggle') || {}).checked);
    var purOrderType = ((document.getElementById('crmPurOrderTypeInput') || {}).value || 'grey').toLowerCase();
    var purQuality = ((document.getElementById('crmPurQualityInput') || {}).value || '').trim();
    var purQty = parseFloat((document.getElementById('crmPurQtyInput') || {}).value || '0') || 0;
    var purUnit = ((document.getElementById('crmPurUnitSelect') || {}).value || 'Pcs').trim();
    var purRate = parseFloat((document.getElementById('crmPurRateInput') || {}).value || '0') || 0;
    var purBroker = ((document.getElementById('crmPurBrokerInput') || {}).value || '').trim() || 'DIRECT';
    var purWeaver = ((document.getElementById('crmPurWeaverInput') || {}).value || '').trim() || name || code || '';
    var purOrderDate = ((document.getElementById('crmPurOrderDateInput') || {}).value || '').trim() || new Date().toISOString().slice(0, 10);
    var purRemark = ((document.getElementById('crmPurRemarkInput') || {}).value || '').trim();

    var logHistoryChecked = Boolean(code || name || phone);
    var waScheduleOn = Boolean((document.getElementById('crmWaScheduleToggle') || {}).checked);
    var waScheduleAtStr = ((document.getElementById('crmWaScheduleAt') || {}).value || '').trim();
    var waTemplateName = ((document.getElementById('crmWaTemplateName') || {}).value || '').trim() || 'durga_followup_reminder';

    if (purOrderChecked && !purQuality) {
        if (errEl) errEl.innerText = "Please enter Grey / Finish Quality Name for Purchase Order.";
        var pqEl = document.getElementById('crmPurQualityInput');
        if (pqEl) pqEl.focus();
        return;
    }
    if (purOrderChecked && !headingText) {
        headingText = (purOrderType === 'finish' ? 'Finish Order: ' : 'Grey Order: ') + purQuality;
    }
    if (!disposition && !headingText && !note && !replyText && !followUpMsg && !refSummary && !purOrderChecked) {
        if (errEl) errEl.innerText = "Please enter a Heading, Description, Outcome, Reply, or Purchase Order.";
        return;
    }
    if (waScheduleOn) {
        if (!phone || phone.length !== 10) {
            if (errEl) errEl.innerText = "10-digit WhatsApp number is required to schedule 11za message.";
            return;
        }
        if (!followUpMsg) {
            if (errEl) errEl.innerText = "Please enter or pick a WhatsApp message preset to schedule.";
            return;
        }
        if (!waScheduleAtStr || isNaN(Date.parse(waScheduleAtStr))) {
            if (errEl) errEl.innerText = "Please select a valid Schedule Date & Time.";
            return;
        }
    }

    if (pickedList.length > 0 && (code || name) && typeof window.recordPartyLastUsedPhones === 'function') {
        window.recordPartyLastUsedPhones(code || name, pickedList);
    }

    if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving...';
    }

    try {
        var token = await getCachedAuthToken(true);
        var headers = Object.assign({ 'Content-Type': 'application/json' }, token ? { 'Authorization': 'Bearer ' + token } : {});
        var actor = (typeof window.getStaffActorInfo === 'function') ? window.getStaffActorInfo() : { phone10: '', name: 'Staff' };
        var staffName = actor.name || 'Staff';
        var staffPhone = actor.phone10 || '';
        var nowIso = new Date().toISOString();
        var didCrm = false;
        var didTask = false;
        var assignedLabel = '';
        var editMeta = (taskIdExisting && window._editingCrmTaskMeta && window._editingCrmTaskMeta.taskId === taskIdExisting) ? window._editingCrmTaskMeta : null;
        var primaryKeyForLink = code || name || phone;
        var computedSafeLink = primaryKeyForLink ? (window.sanitizeDocId ? window.sanitizeDocId(primaryKeyForLink) : primaryKeyForLink.replace(/[\/\.#\?\[\]\s]/g, '_')) : '';
        var linkedPartyDocId = linkedPartyDocIdInp || (editMeta && editMeta.linkedPartyDocId) || computedSafeLink;

        // A. Save Call Log / Follow-Up (CRMLogs + PartyCRM) automatically whenever a party is attached
        if (logHistoryChecked) {
            var logId = 'crm_' + Date.now() + '_' + Math.floor(Math.random() * 1000);
            var primaryAddUp = replyText || note || followUpMsg || '';
            var cleanHead = (headingText && headingText.toLowerCase() !== disposition.toLowerCase() && headingText.toLowerCase() !== primaryAddUp.toLowerCase()) ? headingText : '';
            var fullNote = [
                refSummary && refSummary !== primaryAddUp ? ('[' + refSummary + ']') : '',
                cleanHead,
                primaryAddUp
            ].filter(Boolean).join(' — ').trim();
            if (!fullNote) fullNote = disposition || 'Follow-Up Updated';
            var logEntry = {
                id: logId,
                partyCode: code || name || phone,
                partyName: name || code || phone,
                phone: phone,
                station: station,
                agent: agent,
                partyGroup: partyGroup,
                refType: refType,
                refId: refId,
                refSummary: refSummary,
                refPartyCode: refPartyCode,
                refPartyName: refPartyName,
                thirdPartyCode: thirdPartyCode,
                thirdPartyName: thirdPartyName,
                staffName: staffName,
                staffPhone: staffPhone,
                callType: callType,
                disposition: disposition,
                note: fullNote,
                followUpMsg: followUpMsg,
                teamNote: note,
                promisedAmount: promisedAmount,
                followUpDate: followUpDate,
                createdAt: nowIso
            };

            await fetch("https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/CRMLogs/" + logId, {
                method: 'PATCH',
                headers: headers,
                body: JSON.stringify({
                    fields: {
                        partyCode: { stringValue: logEntry.partyCode },
                        partyName: { stringValue: logEntry.partyName },
                        phone: { stringValue: phone },
                        station: { stringValue: station },
                        agent: { stringValue: agent },
                        partyGroup: { stringValue: partyGroup },
                        refType: { stringValue: refType },
                        refId: { stringValue: refId },
                        refSummary: { stringValue: refSummary },
                        refPartyCode: { stringValue: refPartyCode },
                        refPartyName: { stringValue: refPartyName },
                        staffName: { stringValue: staffName },
                        staffPhone: { stringValue: staffPhone },
                        callType: { stringValue: callType },
                        disposition: { stringValue: disposition },
                        note: { stringValue: fullNote },
                        followUpMsg: { stringValue: followUpMsg },
                        teamNote: { stringValue: note },
                        promisedAmount: { doubleValue: promisedAmount },
                        followUpDate: { stringValue: followUpDate },
                        createdAt: { timestampValue: nowIso }
                    }
                })
            });

            var primaryKey = code || name || phone;
            var safeCode = (window.sanitizeDocId ? window.sanitizeDocId(primaryKey) : primaryKey.replace(/[\/\.#\?\[\]\s]/g, '_'));
            var getRes = await fetch("https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/PartyCRM/" + safeCode, { headers: headers });
            var existingLogs = [];
            if (getRes && getRes.ok) {
                try {
                    var docData = await getRes.json();
                    if (docData && docData.fields && docData.fields.recentLogsJson) {
                        existingLogs = JSON.parse(docData.fields.recentLogsJson.stringValue || '[]');
                    }
                } catch (e) { }
            }
            if (existingLogs.length === 0 && typeof window.fetchPartyCRMLogs === 'function') {
                try {
                    var prevCrm = await window.fetchPartyCRMLogs({ c: code, n: name, p: phone });
                    if (prevCrm && prevCrm.allLogs && prevCrm.allLogs.length > 0) existingLogs = prevCrm.allLogs.slice();
                } catch (e) { }
            }
            existingLogs.unshift(logEntry);
            if (existingLogs.length > 30) existingLogs = existingLogs.slice(0, 30);

            var pRes = await fetch("https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/PartyCRM/" + safeCode, {
                method: 'PATCH',
                headers: headers,
                body: JSON.stringify({
                    fields: {
                        partyCode: { stringValue: primaryKey },
                        partyName: { stringValue: name || primaryKey },
                        phone: { stringValue: phone },
                        phones: { stringValue: phonesStr },
                        station: { stringValue: station },
                        agent: { stringValue: agent },
                        partyGroup: { stringValue: partyGroup },
                        refPartyCode: { stringValue: refPartyCode },
                        refPartyName: { stringValue: refPartyName },
                        thirdPartyCode: { stringValue: thirdPartyCode },
                        thirdPartyName: { stringValue: thirdPartyName },
                        thirdPartyPhone: { stringValue: thirdPartyPhone },
                        thirdPartyKind: { stringValue: thirdPartyKind },
                        lastCallAt: { timestampValue: nowIso },
                        lastStaffName: { stringValue: staffName },
                        lastStaffPhone: { stringValue: staffPhone },
                        lastDisposition: { stringValue: disposition },
                        lastNote: { stringValue: fullNote },
                        followUpMsg: { stringValue: followUpMsg },
                        teamNote: { stringValue: (note && note !== fullNote) ? note : '' },
                        nextFollowUpDate: { stringValue: followUpDate },
                        promisedAmount: { doubleValue: promisedAmount },
                        status: { stringValue: selectedTaskStatus === 'done' ? 'done' : 'pending' },
                        recentLogsJson: { stringValue: JSON.stringify(existingLogs) },
                        updatedAt: { timestampValue: nowIso }
                    }
                })
            });
            if (!pRes.ok) {
                var errD = await pRes.json().catch(function () { });
                throw new Error((errD && errD.error && errD.error.message) || ("Save PartyCRM error HTTP " + pRes.status));
            }
            didCrm = true;
        }

        var savedTaskId = taskIdExisting || '';
        // B. Save / Update Work Task (StaffTasks) with Single-Owner / Optional Multi-Assign & Timestamped Audit Log
        if (assignWorkChecked) {
            var assignSt = (typeof window._getSelectedCrmAssignState === 'function')
                ? window._getSelectedCrmAssignState()
                : { assignTarget: 'POOL', assignTargetName: 'Anyone / Team Pool', assignedGroup: '', assignedGroups: '', assignedToPhonesStr: '' };
            var assignTarget = assignSt.assignTarget;
            var assignTargetName = assignSt.assignTargetName;
            var assignedGroup = assignSt.assignedGroup;
            var assignedGroups = assignSt.assignedGroups;
            var assignedToPhonesStr = assignSt.assignedToPhonesStr;
            var prio = (document.getElementById('crmWorkPrioritySelect') || {}).value || 'Normal';
            var taskId = taskIdExisting || ('t_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6));
            savedTaskId = taskId;
            var taskTitle = headingText || note || replyText || [disposition, refSummary].filter(Boolean).join(' — ') || ('Follow up: ' + (name || code || 'Task'));
            var preservedStatus = selectedTaskStatus || (editMeta ? editMeta.status : 'pending') || 'pending';
            var oldStatus = editMeta ? (editMeta.status || 'pending') : '';
            var preservedDelay = editMeta ? (editMeta.delayReason || '') : '';
            var preservedMissed = editMeta ? (parseInt(editMeta.missedCount, 10) || 0) : 0;
            var repliesArr = (editMeta && Array.isArray(editMeta.replies)) ? editMeta.replies.slice() : [];
            if (replyText) {
                repliesArr.push({
                    ts: nowIso,
                    by: staffName,
                    who: thirdPartyName || name || code || 'Party',
                    text: replyText
                });
                if (repliesArr.length > 30) repliesArr = repliesArr.slice(-30);
            }
            var auditArr = (editMeta && Array.isArray(editMeta.activityLog)) ? editMeta.activityLog.slice() : [];
            var actLabel = 'assigned';
            if (taskIdExisting) {
                if (oldStatus && oldStatus !== preservedStatus) {
                    actLabel = 'status -> ' + preservedStatus + (replyText ? ' + reply' : '');
                } else {
                    actLabel = replyText ? 'reply added' : ('updated (' + preservedStatus + ')');
                }
            }
            auditArr.push({
                ts: nowIso,
                by: staffName,
                action: actLabel,
                detail: assignTargetName
            });
            if (auditArr.length > 30) auditArr = auditArr.slice(-30);

            var docFields = {
                id: { stringValue: taskId },
                title: { stringValue: taskTitle },
                description: { stringValue: note },
                status: { stringValue: preservedStatus },
                priority: { stringValue: prio },
                dueDate: { stringValue: followUpDate || new Date().toISOString().slice(0, 10) },
                assignedByPhone: { stringValue: staffPhone },
                assignedByName: { stringValue: staffName },
                assignedToPhone: { stringValue: assignTarget },
                assignedToName: { stringValue: assignTargetName },
                assignedGroup: { stringValue: assignedGroup },
                assignedGroups: { stringValue: assignedGroups },
                assignedToPhones: { stringValue: assignedToPhonesStr },
                lastUpdatedByPhone: { stringValue: staffPhone },
                lastUpdatedByName: { stringValue: staffName },
                refType: { stringValue: refType },
                refId: { stringValue: refId },
                partyCode: { stringValue: code || name || '' },
                partyName: { stringValue: name || '' },
                partyPhone: { stringValue: phone },
                partyPhones: { stringValue: phonesStr },
                partyGroup: { stringValue: partyGroup },
                refPartyCode: { stringValue: refPartyCode },
                refPartyName: { stringValue: refPartyName },
                thirdPartyCode: { stringValue: thirdPartyCode },
                thirdPartyName: { stringValue: thirdPartyName },
                thirdPartyPhone: { stringValue: thirdPartyPhone },
                thirdPartyKind: { stringValue: thirdPartyKind },
                linkedPartyDocId: { stringValue: linkedPartyDocId },
                refSummary: { stringValue: refSummary },
                disposition: { stringValue: disposition },
                followUpMsg: { stringValue: followUpMsg },
                teamNote: { stringValue: note },
                delayReason: { stringValue: preservedDelay },
                missedCount: { integerValue: String(preservedMissed) },
                repliesJson: { stringValue: JSON.stringify(repliesArr) },
                activityLogJson: { stringValue: JSON.stringify(auditArr) },
                updatedAt: { timestampValue: nowIso }
            };
            if (!taskIdExisting) docFields.createdAt = { timestampValue: nowIso };
            else if (editMeta && editMeta.createdAt) docFields.createdAt = { timestampValue: editMeta.createdAt };
            var tUrl = 'https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/StaffTasks/' + encodeURIComponent(taskId);
            if (taskIdExisting) {
                tUrl += '?' + Object.keys(docFields).map(function (k) { return 'updateMask.fieldPaths=' + encodeURIComponent(k); }).join('&');
            }
            var tRes = await fetch(tUrl, {
                method: 'PATCH',
                headers: headers,
                body: JSON.stringify({ fields: docFields })
            });
            if (!tRes.ok) throw new Error('Work save HTTP ' + tRes.status);
            didTask = true;
            assignedLabel = assignTargetName;
        }

        var didSchedWa = false;
        if (waScheduleOn) {
            var sendAtMs = Date.parse(waScheduleAtStr);
            var sendAtIso = new Date(sendAtMs).toISOString();
            var schedId = 'swa_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
            var sRes = await fetch('https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/ScheduledWhatsApp/' + encodeURIComponent(schedId), {
                method: 'PATCH',
                headers: headers,
                body: JSON.stringify({
                    fields: {
                        id: { stringValue: schedId },
                        partyCode: { stringValue: code || name || '' },
                        partyName: { stringValue: name || code || phone },
                        phone10: { stringValue: phone },
                        message: { stringValue: followUpMsg },
                        templateName: { stringValue: waTemplateName },
                        sendAtMs: { integerValue: String(sendAtMs) },
                        sendAtIso: { stringValue: sendAtIso },
                        linkedTaskId: { stringValue: savedTaskId },
                        createdByPhone: { stringValue: staffPhone },
                        createdByName: { stringValue: staffName },
                        status: { stringValue: 'scheduled' },
                        createdAt: { timestampValue: nowIso }
                    }
                })
            });
            if (!sRes.ok) throw new Error('Scheduled WhatsApp save HTTP ' + sRes.status);
            didSchedWa = true;
        }

        var didPurOrder = false;
        if (purOrderChecked && purQuality) {
            var poId = 'po_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
            var poFields = {
                id: { stringValue: poId },
                orderType: { stringValue: purOrderType === 'finish' ? 'finish' : 'grey' },
                qualityName: { stringValue: purQuality },
                qty: { doubleValue: purQty },
                unit: { stringValue: purUnit },
                rate: { doubleValue: purRate },
                brokerName: { stringValue: purBroker },
                weaverName: { stringValue: purWeaver },
                weaverCode: { stringValue: code || purWeaver || '' },
                weaverPhone: { stringValue: phone || '' },
                orderDate: { stringValue: purOrderDate },
                dueDate: { stringValue: followUpDate || '' },
                remark: { stringValue: purRemark || note || '' },
                status: { stringValue: 'pending' },
                ignoredBillsJson: { stringValue: '[]' },
                linkedTaskId: { stringValue: savedTaskId },
                createdByPhone: { stringValue: staffPhone },
                createdByName: { stringValue: staffName },
                createdAt: { timestampValue: nowIso },
                updatedAt: { timestampValue: nowIso }
            };
            var poRes = await fetch('https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/PurchaseOrders/' + encodeURIComponent(poId), {
                method: 'PATCH',
                headers: headers,
                body: JSON.stringify({ fields: poFields })
            });
            if (!poRes.ok) throw new Error('Purchase Order save HTTP ' + poRes.status);
            didPurOrder = true;
        }

        window.closePostCallCRMModal();
        if (typeof window.refreshTeamPendingBadge === 'function') window.refreshTeamPendingBadge();
        var doneMsg = (didCrm && didTask)
            ? ('✓ Call note saved & Work assigned to ' + assignedLabel + '!')
            : (didTask ? ('✓ Work assigned to ' + assignedLabel + '!') : (didPurOrder && !didCrm ? '✓ Purchase Order saved!' : '✓ Call note & follow-up saved!'));
        if (didPurOrder && didCrm) doneMsg += ' (+ 🛒 Purchase Order)';
        if (didSchedWa) doneMsg += ' (+ ⏰ 11za WhatsApp Scheduled)';
        alert(doneMsg);

        var qInp = document.getElementById('custRepQuickNote');
        if (qInp) {
            qInp.value = '';
            qInp._lastSelectionStart = 0;
            qInp._lastSelectionEnd = 0;
        }
        var qMsg = document.getElementById('custRepQuickNoteMsg');
        if (qMsg) {
            qMsg.innerText = doneMsg;
            qMsg.style.display = 'block';
            setTimeout(function () { qMsg.style.display = 'none'; }, 3000);
        }

        window._partyCrmCache = {};
        window._partyCrmInFlight = {};
        if (typeof window.loadCustRepLastTalkBanner === 'function') window.loadCustRepLastTalkBanner(code || name);
        if (typeof window.renderCustomerCRMTab === 'function') window.renderCustomerCRMTab(code || name, name, station, phone, agent);
        if (typeof window.syncCrmFollowUpWidget === 'function') window.syncCrmFollowUpWidget();

        var wsEl = document.getElementById('customerWorkspaceModal');
        var legacyHubEl = document.getElementById('crmHubModal');
        var isWsCrmOpen = Boolean((wsEl && wsEl.style.display === 'flex' && window._wsActiveMode === 'crm') || (legacyHubEl && legacyHubEl.style.display === 'flex'));
        if (isWsCrmOpen) {
            if (typeof window.refreshCRMData === 'function') window.refreshCRMData();
        }
    } catch (e) {
        console.error("Save CRM error:", e);
        if (errEl) errEl.innerText = "Save failed: " + e.message;
    } finally {
        if (saveBtn) {
            saveBtn.disabled = false;
            saveBtn.innerHTML = '<i class="fas fa-save"></i> Save CRM &amp; Work';
        }
    }
};

// 6. CRM Hub Controller (Daily Queue, Team Feed, Scorecard)
window.openCRMHubModal = function () {
    window.openUnifiedCustomerHub('crm');
};

window.closeCRMHubModal = function () {
    var wsModal = document.getElementById('customerWorkspaceModal');
    if (wsModal) wsModal.style.display = 'none';
    var modal = document.getElementById('customerDirectoryModal');
    if (modal) modal.style.display = 'none';
};

window.switchCRMHubTab = function (tab) {
    window._activeCRMHubTab = tab;
    var btns = {
        followups: document.getElementById('crmTabBtnFollowups'),
        feed: document.getElementById('crmTabBtnFeed'),
        scorecard: document.getElementById('crmTabBtnScorecard'),
        tasks: document.getElementById('crmTabBtnTasks'),
        purorders: document.getElementById('wsCrmTop_purorders')
    };
    var topScore = document.getElementById('wsCrmTop_scorecard');
    if (topScore) topScore.style.display = window.isSuperAdmin ? 'inline-block' : 'none';
    var secTitleMap = { followups: "📅 Today's Follow-Ups", feed: '📡 Team Feed', tasks: '✅ Work Tasks', purorders: '🛒 Grey & Finish Orders', scorecard: '🏆 Scorecard' };
    var secTitleEl = document.getElementById('crmActiveSectionTitle');
    if (secTitleEl) secTitleEl.innerText = secTitleMap[tab] || "📅 Today's Follow-Ups";

    for (var k in btns) {
        if (btns[k]) {
            if (k === tab) {
                btns[k].style.color = 'var(--myntra-pink)';
                btns[k].style.borderBottom = '2px solid var(--myntra-pink)';
            } else {
                btns[k].style.color = '#64748b';
                btns[k].style.borderBottom = '2px solid transparent';
            }
        }
        var tBtn = document.getElementById('wsCrmTop_' + k);
        if (tBtn) {
            tBtn.style.background = (k === tab) ? '#fdf2f8' : '#f1f5f9';
            tBtn.style.borderColor = (k === tab) ? '#fbcfe8' : '#cbd5e1';
            tBtn.style.color = (k === tab) ? '#be185d' : '#475569';
        }
    }

    if (tab === 'followups') {
        window.loadCRMHubFollowups();
    } else if (tab === 'feed') {
        window.loadCRMTeamFeed();
    } else if (tab === 'scorecard') {
        window.loadCRMManagementScorecard();
    } else if (tab === 'tasks' && typeof window.loadStaffWorkTasks === 'function') {
        window.loadStaffWorkTasks();
    } else if (tab === 'purorders' && typeof window.loadCRMPurchaseOrders === 'function') {
        window.loadCRMPurchaseOrders();
    }
};

window.refreshCRMData = function () {
    var icon = document.getElementById('crmHubRefreshIcon');
    if (icon) icon.classList.add('fa-spin');
    window.switchCRMHubTab(window._activeCRMHubTab || 'followups');
    setTimeout(function () {
        if (icon) icon.classList.remove('fa-spin');
    }, 1000);
};

window.loadCRMHubFollowups = async function () {
    if (!window.hasCRMAccess || !window.hasCRMAccess()) return;
    var area = document.getElementById('crmHubContentArea');
    if (!area) return;

    var cached = window._cachedFollowupsHtml || '';
    if (!cached) {
        try { cached = localStorage.getItem('ds_cached_followups_html') || ''; } catch (e) { }
    }
    if (cached) {
        area.innerHTML = cached;
    } else {
        area.innerHTML = '<div style="text-align:center; padding:30px; color:#64748b;"><i class="fas fa-spinner fa-spin"></i> Loading follow-up queue...</div>';
    }

    try {
        var token = await getCachedAuthToken(false);
        var headers = Object.assign({}, token ? { 'Authorization': 'Bearer ' + token } : {});

        var docs = await window.fetchAllPartyCRMDocs(headers);
        if (!docs) {
            if (!cached) {
                area.innerHTML = '<div style="text-align:center; padding:30px; color:#dc2626;">Could not load follow-up queue</div>';
            }
            return;
        }
        var _dNow = new Date();
        var todayStr = _dNow.getFullYear() + '-' + String(_dNow.getMonth() + 1).padStart(2, '0') + '-' + String(_dNow.getDate()).padStart(2, '0');

        var list = window._compiledCustomersList || [];
        var rawFollowups = docs.map(function (d) {
            var f = d.fields || {};
            var docId = d.name ? d.name.split('/').pop() : '';
            var rawCode = f.partyCode ? f.partyCode.stringValue : docId;
            var rawName = f.partyName ? f.partyName.stringValue : '';
            var rawPhone = f.phone ? f.phone.stringValue : '';
            var rawStation = f.station ? f.station.stringValue : '';
            var rawAgent = f.agent ? f.agent.stringValue : '';

            var cleanCode = String(rawCode || '').trim();
            while (cleanCode.includes('%')) {
                try { var nc = decodeURIComponent(cleanCode); if (nc === cleanCode) break; cleanCode = nc; } catch (e) { break; }
            }
            var cleanName = String(rawName || '').trim();
            while (cleanName.includes('%')) {
                try { var nn = decodeURIComponent(cleanName); if (nn === cleanName) break; cleanName = nn; } catch (e) { break; }
            }
            var cleanPhone10 = String(rawPhone || '').replace(/\D/g, '').slice(-10);

            // If name is missing or is just a phone number, resolve from customer directory
            var isPhoneName = !cleanName || cleanName === rawPhone || cleanName === cleanPhone10 || /^\+?\d{10,12}$/.test(cleanName.replace(/[\s-]/g, ''));
            if (isPhoneName || !cleanCode || cleanCode === cleanPhone10) {
                var matchedCust = null;
                if (cleanCode && cleanCode !== cleanPhone10) {
                    var cUpper = cleanCode.toUpperCase();
                    matchedCust = list.find(x => String(x.c || '').trim().toUpperCase() === cUpper || String(x.n || '').trim().toUpperCase() === cUpper);
                }
                if (!matchedCust && cleanPhone10.length === 10) {
                    var localLinks = {};
                    try { localLinks = JSON.parse(localStorage.getItem('ds_party_links_backup') || '{}'); } catch (e) { }
                    var linkMatch = localLinks[cleanPhone10] || localLinks['+91' + cleanPhone10];
                    if (linkMatch && (linkMatch.code || linkMatch.partyCode || linkMatch.name || linkMatch.partyName)) {
                        var lTarget = (linkMatch.partyCode || linkMatch.code || linkMatch.partyName || linkMatch.name || '').trim().toUpperCase();
                        matchedCust = list.find(function (c) { return String(c.c || '').trim().toUpperCase() === lTarget || String(c.n || '').trim().toUpperCase() === lTarget; });
                    }
                }
                if (!matchedCust && cleanPhone10.length === 10) {
                    var allMatches = list.filter(function (x) {
                        var rawList = Array.isArray(x.cleanPhones) && x.cleanPhones.length ? x.cleanPhones : (Array.isArray(x.phones) && x.phones.length ? x.phones : (x.p || x.phone ? [x.p || x.phone] : []));
                        return rawList.some(function (num) { return String(num || '').replace(/\D/g, '').slice(-10) === cleanPhone10; });
                    });
                    if (allMatches.length === 0 && window._customerDirectoryMaster && window._customerDirectoryMaster.length > 0) {
                        allMatches = window._customerDirectoryMaster.filter(function (x) {
                            var rawList = Array.isArray(x.cleanPhones) && x.cleanPhones.length ? x.cleanPhones : (Array.isArray(x.phones) && x.phones.length ? x.phones : (x.p || x.phone ? [x.p || x.phone] : []));
                            return rawList.some(function (num) { return String(num || '').replace(/\D/g, '').slice(-10) === cleanPhone10; });
                        });
                    }
                    if (allMatches.length > 0) {
                        matchedCust = allMatches.find(c => c.isLinked) || allMatches.find(c => c.role === 'agent' || c.isAgent || c.atype === '12') || allMatches[0];
                    }
                }
                if (matchedCust) {
                    cleanName = matchedCust.n || matchedCust.name || cleanName;
                    cleanCode = matchedCust.c || matchedCust.code || cleanCode;
                    if (!rawStation) rawStation = matchedCust.ct || matchedCust.station || '';
                    if (!rawAgent) {
                        var isAgC = Boolean(matchedCust.role === 'agent' || matchedCust.isAgent || matchedCust.atype === '12');
                        rawAgent = matchedCust.ag || matchedCust.agent || (isAgC ? (matchedCust.n || matchedCust.name) : '');
                    }
                }
            }

            var recentLogs = [];
            if (f.recentLogsJson && f.recentLogsJson.stringValue) {
                try { recentLogs = JSON.parse(f.recentLogsJson.stringValue); } catch (e) { }
            }
            if (recentLogs.length === 0 && (f.lastNote || f.lastDisp)) {
                recentLogs = [{
                    createdAt: f.lastCallAt ? f.lastCallAt.timestampValue : '',
                    disposition: f.lastDisposition ? f.lastDisposition.stringValue : '',
                    note: f.lastNote ? f.lastNote.stringValue : '',
                    staffName: f.lastStaffName ? f.lastStaffName.stringValue : '',
                    promisedAmount: f.promisedAmount ? (f.promisedAmount.doubleValue || f.promisedAmount.integerValue || 0) : 0
                }];
            }

            var rawFuDate = (f.nextFollowUpDate ? f.nextFollowUpDate.stringValue : '') || (f.followUpDate ? f.followUpDate.stringValue : '') || (recentLogs[0] ? (recentLogs[0].followUpDate || recentLogs[0].nextFollowUpDate || '') : '');
            if (rawFuDate && /^\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4}/.test(rawFuDate.trim())) {
                var pParts = rawFuDate.trim().split(/[\/\-]/);
                rawFuDate = pParts[2] + '-' + pParts[1].padStart(2, '0') + '-' + pParts[0].padStart(2, '0');
            }

            return {
                docId: docId,
                code: cleanCode,
                name: cleanName || cleanCode || rawPhone,
                phone: cleanPhone10 || rawPhone,
                station: rawStation,
                agent: rawAgent,
                lastCallAt: f.lastCallAt ? f.lastCallAt.timestampValue : '',
                lastStaff: f.lastStaffName ? f.lastStaffName.stringValue : '',
                lastDisp: f.lastDisposition ? f.lastDisposition.stringValue : '',
                lastNote: f.lastNote ? f.lastNote.stringValue : '',
                followUpMsg: f.followUpMsg ? f.followUpMsg.stringValue : '',
                teamNote: f.teamNote ? f.teamNote.stringValue : '',
                refPartyName: f.refPartyName ? f.refPartyName.stringValue : '',
                thirdPartyCode: f.thirdPartyCode ? f.thirdPartyCode.stringValue : '',
                thirdPartyName: f.thirdPartyName ? f.thirdPartyName.stringValue : '',
                thirdPartyPhone: f.thirdPartyPhone ? f.thirdPartyPhone.stringValue : '',
                thirdPartyKind: f.thirdPartyKind ? f.thirdPartyKind.stringValue : '',
                partyGroup: f.partyGroup ? f.partyGroup.stringValue : '',
                followUpDate: rawFuDate,
                promisedAmt: f.promisedAmount ? (f.promisedAmount.doubleValue || f.promisedAmount.integerValue || 0) : 0,
                status: f.status ? f.status.stringValue : 'pending',
                completionNote: f.completionNote ? f.completionNote.stringValue : '',
                updatedAt: f.updatedAt ? f.updatedAt.timestampValue : '',
                recentLogs: recentLogs
            };
        });

        var doneFollowups = rawFollowups.filter(function (x) { return x.status === 'done'; })
            .sort(function (a, b) { return String(b.updatedAt || b.lastCallAt || '').localeCompare(String(a.updatedAt || a.lastCallAt || '')); });
        var pendingOnlyRaw = rawFollowups.filter(function (x) { return x.status !== 'done'; });

        // Group & merge documents belonging to same party or phone
        var groupedMap = new Map();
        pendingOnlyRaw.forEach(function (fu) {
            var groupKey = (fu.phone && fu.phone.length === 10) ? ('p_' + fu.phone) : ('c_' + (fu.code || fu.name).toLowerCase());
            if (!groupedMap.has(groupKey)) {
                groupedMap.set(groupKey, Object.assign({}, fu));
            } else {
                var existing = groupedMap.get(groupKey);
                if ((!existing.name || existing.name === existing.phone) && fu.name && fu.name !== fu.phone) {
                    existing.name = fu.name;
                }
                if (!existing.station && fu.station) existing.station = fu.station;
                if (!existing.agent && fu.agent) existing.agent = fu.agent;
                if (!existing.code && fu.code) existing.code = fu.code;
                if (fu.promisedAmt > existing.promisedAmt) {
                    existing.promisedAmt = fu.promisedAmt;
                }
                if (fu.lastCallAt && (!existing.lastCallAt || fu.lastCallAt > existing.lastCallAt)) {
                    existing.lastCallAt = fu.lastCallAt;
                    existing.lastNote = fu.lastNote || existing.lastNote;
                    existing.lastDisp = fu.lastDisp || existing.lastDisp;
                    existing.lastStaff = fu.lastStaff || existing.lastStaff;
                    existing.followUpMsg = fu.followUpMsg || existing.followUpMsg;
                    existing.teamNote = fu.teamNote || existing.teamNote;
                    existing.refPartyName = fu.refPartyName || existing.refPartyName;
                    existing.partyGroup = fu.partyGroup || existing.partyGroup;
                    if (fu.followUpDate) {
                        existing.followUpDate = fu.followUpDate;
                    }
                } else if (!existing.followUpDate && fu.followUpDate) {
                    existing.followUpDate = fu.followUpDate;
                }
                var combinedLogs = (existing.recentLogs || []).concat(fu.recentLogs || []);
                var seenLogKeys = new Set();
                existing.recentLogs = combinedLogs.filter(function (l) {
                    var lk = (l.id || '') + '_' + (l.createdAt || '') + '_' + (l.note || '');
                    if (seenLogKeys.has(lk)) return false;
                    seenLogKeys.add(lk);
                    return true;
                }).sort(function (a, b) {
                    return (b.createdAt || '').localeCompare(a.createdAt || '');
                });
            }
        });
        var allPending = Array.from(groupedMap.values());
        if (typeof window.syncCrmFollowUpWidget === 'function') {
            window.syncCrmFollowUpWidget(allPending);
        }
        var todayFollowups = allPending.filter(function (fu) {
            return !fu.followUpDate || fu.followUpDate <= todayStr;
        });
        var upcomingFollowups = allPending.filter(function (fu) {
            return fu.followUpDate && fu.followUpDate > todayStr;
        });

        if (!window._crmHubFollowupTab) window._crmHubFollowupTab = 'today';
        var followups = window._crmHubFollowupTab === 'upcoming' ? upcomingFollowups : todayFollowups;

        // Sort: overdue first, then promised amount desc
        followups.sort(function (a, b) {
            if (a.followUpDate && b.followUpDate) {
                return a.followUpDate.localeCompare(b.followUpDate);
            }
            return (b.promisedAmt || 0) - (a.promisedAmt || 0);
        });

        var tabsHeaderHtml = `
        <div style="display:flex; gap:6px; margin-bottom:12px; background:#f1f5f9; padding:4px; border-radius:8px;">
          <button type="button" onclick="window.switchCRMHubFollowupTab('today')"
            style="flex:1; padding:7px 6px; border-radius:6px; font-size:11.5px; font-weight:bold; cursor:pointer; border:none; transition:all 0.2s; background:${window._crmHubFollowupTab !== 'upcoming' && window._crmHubFollowupTab !== 'done' ? '#0284c7' : 'transparent'}; color:${window._crmHubFollowupTab !== 'upcoming' && window._crmHubFollowupTab !== 'done' ? '#fff' : '#64748b'}; box-shadow:${window._crmHubFollowupTab !== 'upcoming' && window._crmHubFollowupTab !== 'done' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none'};">
            <i class="fas fa-calendar-day"></i> Due (${todayFollowups.length})
          </button>
          <button type="button" onclick="window.switchCRMHubFollowupTab('upcoming')"
            style="flex:1; padding:7px 6px; border-radius:6px; font-size:11.5px; font-weight:bold; cursor:pointer; border:none; transition:all 0.2s; background:${window._crmHubFollowupTab === 'upcoming' ? '#0284c7' : 'transparent'}; color:${window._crmHubFollowupTab === 'upcoming' ? '#fff' : '#64748b'}; box-shadow:${window._crmHubFollowupTab === 'upcoming' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none'};">
            <i class="fas fa-calendar-alt"></i> Upcoming (${upcomingFollowups.length})
          </button>
          <button type="button" onclick="window.switchCRMHubFollowupTab('done')"
            style="flex:1; padding:7px 6px; border-radius:6px; font-size:11.5px; font-weight:bold; cursor:pointer; border:none; transition:all 0.2s; background:${window._crmHubFollowupTab === 'done' ? '#16a34a' : 'transparent'}; color:${window._crmHubFollowupTab === 'done' ? '#fff' : '#64748b'}; box-shadow:${window._crmHubFollowupTab === 'done' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none'};">
            <i class="fas fa-check-double"></i> Work Done (${doneFollowups.length})
          </button>
        </div>`;

        if (window._crmHubFollowupTab === 'done') {
            if (doneFollowups.length === 0) {
                area.innerHTML = tabsHeaderHtml + `
                <div style="text-align:center; padding:35px 20px; color:#64748b; background:#fff; border-radius:10px; border:1px solid #e2e8f0;">
                  <i class="fas fa-clipboard-check" style="font-size:32px; color:#94a3b8; margin-bottom:8px;"></i>
                  <div style="font-size:14px; font-weight:bold; color:#1e293b;">No completed follow-ups yet</div>
                  <div style="font-size:12px; margin-top:4px;">Items marked Done (here or from the widget) will appear here for checking.</div>
                </div>`;
                return;
            }
            var doneHtml = tabsHeaderHtml + '<div style="display:flex; flex-direction:column; gap:8px;">';
            doneFollowups.slice(0, 100).forEach(function (fu) {
                var safeCode = encodeURIComponent(fu.code).replace(/'/g, "%27");
                var safeDocId = encodeURIComponent(fu.docId || fu.code).replace(/'/g, "%27");
                var doneDateStr = (fu.updatedAt || fu.lastCallAt) ? new Date(fu.updatedAt || fu.lastCallAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
                doneHtml += `
                <div class="crm-followup-card" style="border:1px solid #bbf7d0; border-radius:10px; background:#f0fdf4; padding:10px 12px;">
                  <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
                    <div>
                      <div style="font-weight:bold; font-size:13.5px; color:#0f172a;">✓ ${escHtml(fu.name)}</div>
                      <div style="font-size:11px; color:#475569; margin-top:2px;">
                        ${fu.station ? escHtml(fu.station) + ' | ' : ''}Agent: ${escHtml(fu.agent || 'DIRECT')}
                      </div>
                    </div>
                    <span style="background:#dcfce7; color:#15803d; font-size:10px; font-weight:bold; padding:2px 6px; border-radius:4px; white-space:nowrap;">Done${doneDateStr ? ' • ' + escHtml(doneDateStr) : ''}</span>
                  </div>
                  ${fu.completionNote ? `<div style="font-size:11px; color:#15803d; background:#dcfce7; border-left:3px solid #16a34a; padding:4px 8px; margin-top:6px; border-radius:0 4px 4px 0;"><b>✓ Cleared:</b> ${escHtml(fu.completionNote)}</div>` : ''}
                  ${fu.lastNote ? `<div style="font-size:11.5px; color:#334155; background:#fff; border-left:3px solid #16a34a; padding:5px 8px; margin-top:6px; border-radius:0 4px 4px 0;">${escHtml(fu.lastNote)}</div>` : ''}
                  <div style="display:flex; justify-content:space-between; align-items:center; margin-top:8px; padding-top:6px; border-top:1px dashed #bbf7d0;">
                    <span style="font-size:10.5px; color:#64748b;">${fu.lastStaff ? 'By: <b>' + escHtml(fu.lastStaff) + '</b>' : ''}</span>
                    <div style="display:flex; gap:6px;">
                      <button type="button" onclick="window.openCRMReportForParty('${safeCode}', '${fu.phone}')"
                        style="background:#fff; border:1px solid #cbd5e1; color:#0369a1; padding:4px 8px; border-radius:6px; font-size:11px; font-weight:600; cursor:pointer;">Report</button>
                      <button type="button" onclick="window.markCRMFollowUpStatus('${safeDocId}', 'pending', this)"
                        style="background:#fff; border:1px solid #fdba74; color:#c2410c; padding:4px 8px; border-radius:6px; font-size:11px; font-weight:bold; cursor:pointer;">↺ Reopen</button>
                    </div>
                  </div>
                </div>`;
            });
            doneHtml += '</div>';
            area.innerHTML = doneHtml;
            return;
        }

        if (followups.length === 0) {
            area.innerHTML = tabsHeaderHtml + `
            <div style="text-align:center; padding:35px 20px; color:#64748b; background:#fff; border-radius:10px; border:1px solid #e2e8f0;">
              <i class="fas fa-check-circle" style="font-size:32px; color:#10b981; margin-bottom:8px;"></i>
              <div style="font-size:14px; font-weight:bold; color:#1e293b;">
                ${window._crmHubFollowupTab === 'upcoming' ? 'No Upcoming Follow-ups' : 'All caught up for today!'}
              </div>
              <div style="font-size:12px; margin-top:4px;">
                ${window._crmHubFollowupTab === 'upcoming' ? 'No future follow-ups scheduled after today.' : 'No pending customer follow-ups scheduled for today.'}
              </div>
            </div>`;
            return;
        }

        window._crmLoadedFollowupsById = window._crmLoadedFollowupsById || {};
        var html = tabsHeaderHtml + '<div style="display:flex; flex-direction:column; gap:8px;">';
        followups.forEach(function (fu, idx) {
            window._crmLoadedFollowupsById[fu.docId || fu.code] = fu;
            var isOverdue = fu.followUpDate && fu.followUpDate < todayStr;
            var isToday = fu.followUpDate === todayStr;
            var dateBadge = fu.followUpDate ? (
                isOverdue ? `<span style="background:#fee2e2; color:#dc2626; font-size:10px; font-weight:bold; padding:2px 6px; border-radius:4px;"><i class="fas fa-exclamation-triangle"></i> Overdue: ${fu.followUpDate}</span>` :
                    (isToday ? `<span style="background:#fef3c7; color:#d97706; font-size:10px; font-weight:bold; padding:2px 6px; border-radius:4px;"><i class="fas fa-calendar-day"></i> Today</span>` :
                        `<span style="background:#e0f2fe; color:#0369a1; font-size:10px; font-weight:bold; padding:2px 6px; border-radius:4px;"><i class="fas fa-clock"></i> ${fu.followUpDate}</span>`)
            ) : '';

            var safeCode = encodeURIComponent(fu.code).replace(/'/g, "%27");
            var safeDocId = encodeURIComponent(fu.docId || fu.code).replace(/'/g, "%27");
            var safeName = encodeURIComponent(fu.name).replace(/'/g, "%27");
            var safeStation = encodeURIComponent(fu.station || '').replace(/'/g, "%27");
            var safeAgent = encodeURIComponent(fu.agent || '').replace(/'/g, "%27");
            html += `
            <div class="crm-followup-card" style="border:1px solid #e2e8f0; border-radius:10px; background:#fff; padding:12px; box-shadow:0 1px 3px rgba(0,0,0,0.04);">
              <div onclick="window.toggleCRMFollowupHistory(${idx})" style="cursor:pointer;" title="Click to view all past conversations">
                <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
                  <div>
                    <div style="font-weight:bold; font-size:14px; color:#0f172a;">${escHtml(fu.name)}</div>
                    <div style="font-size:11px; color:#64748b; margin-top:2px;">
                      ${fu.station ? `<i class="fas fa-map-marker-alt" style="color:#ef4444; font-size:10px;"></i> ${escHtml(fu.station)} | ` : ''}
                      Agent: ${escHtml(fu.agent || 'DIRECT')}
                    </div>
                  </div>
                  <div>${dateBadge}</div>
                </div>

                ${(() => {
                    var cleanDisp = String(fu.lastDisp || '').trim();
                    var cleanTopNote = String(fu.lastNote || '').replace(/\s*\[Ref Party:[^\]]+\]/gi, '').replace(/\s*\[3rd Party:[^\]]+\]/gi, '').trim();
                    if (cleanDisp && cleanTopNote.toLowerCase() === cleanDisp.toLowerCase()) cleanTopNote = '';
                    var cleanTeam = String(fu.teamNote || '').trim();
                    var showTeam = cleanTeam && cleanTeam !== cleanTopNote && cleanTopNote.indexOf(cleanTeam) === -1 && cleanTeam.toLowerCase() !== cleanDisp.toLowerCase();
                    var outH = '';
                    if (cleanDisp) {
                        outH += `<div style="margin-top:6px; display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                          <span style="font-size:11px; font-weight:600; color:#0f172a; background:#f1f5f9; padding:2px 6px; border-radius:4px;">${escHtml(cleanDisp)}</span>
                          ${fu.promisedAmt > 0 ? `<span style="font-size:11px; font-weight:bold; color:#16a34a; background:#dcfce7; padding:2px 6px; border-radius:4px;">Promise: ₹ ${fu.promisedAmt.toLocaleString('en-IN')}</span>` : ''}
                          ${fu.lastStaff ? `<span style="font-size:10px; color:#64748b;">by ${escHtml(fu.lastStaff)}</span>` : ''}
                        </div>`;
                    }
                    if (fu.thirdPartyName || fu.refPartyName) {
                        outH += `<div style="font-size:10.5px; color:#92400e; background:#fffbeb; border-left:3px solid #f59e0b; padding:4px 8px; margin-top:5px; border-radius:0 4px 4px 0;"><b>3rd / Ref Party:</b> ${escHtml(fu.thirdPartyName || fu.refPartyName)}</div>`;
                    }
                    if (cleanTopNote) {
                        outH += `<div style="font-size:12px; color:#475569; background:#f8fafc; border-left:3px solid #0284c7; padding:6px 8px; margin-top:6px; border-radius:0 4px 4px 0; line-height:1.3;">${escHtml(cleanTopNote)}</div>`;
                    }
                    if (showTeam) {
                        outH += `<div style="font-size:11px; color:#3730a3; background:#eef2ff; border-left:3px solid #6366f1; padding:5px 8px; margin-top:5px; border-radius:0 4px 4px 0;"><b>👥 Team Note:</b> ${escHtml(cleanTeam)}</div>`;
                    }
                    fu._prevHistoryLogs = (fu.recentLogs || []).filter(function (lg, lIdx) {
                        var ln = String((lg && lg.note) || '').replace(/\s*\[Ref Party:[^\]]+\]/gi, '').replace(/\s*\[3rd Party:[^\]]+\]/gi, '').trim();
                        if (lIdx === 0 && cleanTopNote && ln === cleanTopNote) return false;
                        return Boolean(ln || (lg && lg.disposition));
                    });
                    return outH;
                })()}

                <div style="display:flex; justify-content:space-between; align-items:center; margin-top:8px; font-size:11px; color:#0284c7; font-weight:600;">
                  <span><i class="fas fa-history"></i> ${fu._prevHistoryLogs.length > 0 ? fu._prevHistoryLogs.length + ' Previous Conversation' + (fu._prevHistoryLogs.length > 1 ? 's' : '') + ' (Click to view)' : 'No earlier conversations'}</span>
                  <i class="fas fa-chevron-down" id="fu_icon_${idx}" style="font-size:10px; transition:transform 0.2s;"></i>
                </div>
              </div>

              <div id="fu_history_${idx}" style="display:none; margin-top:8px; padding-top:8px; border-top:1px dashed #cbd5e1; max-height:220px; overflow-y:auto;">
                <div style="font-size:11px; font-weight:bold; color:#334155; margin-bottom:6px;"><i class="fas fa-comments"></i> Previous Conversation History:</div>
                ${fu._prevHistoryLogs.length > 0 ? fu._prevHistoryLogs.map(function (log) {
                var logDate = log.createdAt ? (new Date(log.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: '2-digit' }) + ' ' + new Date(log.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })) : 'Earlier';
                return `
                    <div style="background:#f8fafc; border:1px solid #e2e8f0; border-left:3px solid #0284c7; border-radius:4px; padding:6px 8px; margin-bottom:6px; font-size:11px;">
                      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:2px;">
                        <span style="font-weight:bold; color:#0f172a;">${escHtml(log.disposition || 'Note')}</span>
                        <span style="font-size:9.5px; color:#64748b;">${escHtml(logDate)}</span>
                      </div>
                      ${log.staffName ? `<div style="font-size:9.5px; color:#64748b; margin-bottom:2px;">Staff: <b>${escHtml(log.staffName)}</b></div>` : ''}
                      ${log.note ? `<div style="color:#334155; line-height:1.3; margin-top:2px;">${escHtml(log.note)}</div>` : ''}
                      ${log.promisedAmount ? `<div style="color:#16a34a; font-weight:bold; font-size:10px; margin-top:2px;">Promise: ₹ ${Number(log.promisedAmount).toLocaleString('en-IN')}</div>` : ''}
                    </div>`;
            }).join('') : '<div style="font-size:10.5px; color:#94a3b8; font-style:italic;">No recorded notes found.</div>'}
              </div>

              <div style="display:flex; justify-content:space-between; align-items:center; margin-top:8px; padding-top:8px; border-top:1px dashed #f1f5f9; gap:5px; flex-wrap:wrap;">
                <div style="display:flex; gap:5px; flex-wrap:wrap;">
                  ${fu.phone ? `
                  <button type="button" onclick="window.startCRMCall('${safeCode}', decodeURIComponent('${safeName}'), '${fu.phone}', decodeURIComponent('${safeStation}'), decodeURIComponent('${safeAgent}'), 0, '')"
                    style="background:#0284c7; color:#fff; border:none; padding:4px 8px; border-radius:6px; font-size:11px; font-weight:bold; cursor:pointer; display:inline-flex; align-items:center; gap:4px;">
                    <i class="fas fa-phone-alt"></i> Call
                  </button>
                  <button type="button" onclick="window.openCRMFollowupWa('${safeDocId}')"
                    style="background:#25d366; color:#fff; border:none; padding:4px 8px; border-radius:6px; font-size:11px; font-weight:bold; cursor:pointer; display:inline-flex; align-items:center; gap:4px;">
                    <i class="fab fa-whatsapp"></i> Follow-Up
                  </button>` : ''}
                  <button type="button" onclick="window.openCRMFollowupUpdateModal('${safeDocId}')"
                    style="background:#eff6ff; border:1px solid #bfdbfe; color:#1d4ed8; padding:4px 8px; border-radius:6px; font-size:11px; font-weight:bold; cursor:pointer; display:inline-flex; align-items:center; gap:4px;">
                    <i class="fas fa-edit"></i> Update
                  </button>
                  <button type="button" onclick="window.openCRMReportForParty('${safeCode}', '${fu.phone}')"
                    style="background:#f1f5f9; border:1px solid #cbd5e1; color:#0369a1; padding:4px 8px; border-radius:6px; font-size:11px; font-weight:600; cursor:pointer; display:inline-flex; align-items:center; gap:4px;">
                    <i class="fas fa-layer-group"></i> Report
                  </button>
                  <button type="button" onclick="window.openCRMFollowupWorkModal('${safeDocId}')"
                    style="background:#fff1f2; border:1px solid #fecdd3; color:#be185d; padding:4px 8px; border-radius:6px; font-size:11px; font-weight:bold; cursor:pointer; display:inline-flex; align-items:center; gap:4px;">
                    <i class="fas fa-tasks"></i> + Work
                  </button>
                </div>
                <button type="button" onclick="window.markCRMFollowUpDone('${safeDocId}', this)"
                  style="background:#f0fdf4; border:1px solid #bbf7d0; color:#16a34a; padding:4px 8px; border-radius:6px; font-size:11px; font-weight:bold; cursor:pointer; display:inline-flex; align-items:center; gap:4px;">
                  <i class="fas fa-check"></i> Mark Done
                </button>
              </div>
            </div>`;
        });
        html += '</div>';
        area.innerHTML = html;
        window._cachedFollowupsHtml = html;
        try { localStorage.setItem('ds_cached_followups_html', html); } catch (e) { }

    } catch (e) {
        if (!cached) {
            area.innerHTML = '<div style="text-align:center; padding:30px; color:#dc2626;">Error loading follow-ups: ' + e.message + '</div>';
        }
    }
};

window.switchCRMHubFollowupTab = function (tab) {
    window._crmHubFollowupTab = tab;
    window.loadCRMHubFollowups();
};

window.toggleCRMFollowupHistory = function (idx) {
    var el = document.getElementById('fu_history_' + idx);
    var icon = document.getElementById('fu_icon_' + idx);
    if (!el) return;
    if (el.style.display === 'none') {
        el.style.display = 'block';
        if (icon) icon.style.transform = 'rotate(180deg)';
    } else {
        el.style.display = 'none';
        if (icon) icon.style.transform = 'rotate(0deg)';
    }
};

window.openCRMReportForParty = function (partyCodeSafe, phone10) {
    if (!window.hasCRMAccess || !window.hasCRMAccess()) return;
    var code = decodeURIComponent(partyCodeSafe || '');
    while (code.includes('%')) {
        try { var nextC = decodeURIComponent(code); if (nextC === code) break; code = nextC; } catch (e) { break; }
    }
    var p10 = String(phone10 || code || '').replace(/\D/g, '').slice(-10);
    var list = window._compiledCustomersList || [];
    var targetCust = null;

    var isCodePhone = !code || code === p10 || /^\+?\d{10,12}$/.test(code.replace(/[\s-]/g, ''));
    if (!isCodePhone) {
        var cUpper = code.toUpperCase();
        targetCust = list.find(function (c) { return String(c.c || '').trim().toUpperCase() === cUpper || String(c.n || '').trim().toUpperCase() === cUpper; });
        if (!targetCust && window._customerDirectoryMaster) {
            targetCust = window._customerDirectoryMaster.find(function (c) { return String(c.c || '').trim().toUpperCase() === cUpper || String(c.n || '').trim().toUpperCase() === cUpper; });
        }
    }

    // Check live party links from Firebase / backup first (ground truth)
    if (!targetCust && p10.length === 10) {
        var localLinks = {};
        try { localLinks = JSON.parse(localStorage.getItem('ds_party_links_backup') || '{}'); } catch (e) { }
        var linkMatch = localLinks[p10] || localLinks['+91' + p10];
        if (linkMatch && (linkMatch.code || linkMatch.partyCode || linkMatch.name || linkMatch.partyName)) {
            var lTarget = (linkMatch.partyCode || linkMatch.code || linkMatch.partyName || linkMatch.name || '').trim().toUpperCase();
            targetCust = list.find(function (c) { return String(c.c || '').trim().toUpperCase() === lTarget || String(c.n || '').trim().toUpperCase() === lTarget; });
            if (!targetCust && window._customerDirectoryMaster) {
                targetCust = window._customerDirectoryMaster.find(function (c) { return String(c.c || '').trim().toUpperCase() === lTarget || String(c.n || '').trim().toUpperCase() === lTarget; });
            }
            if (!targetCust) {
                targetCust = {
                    c: linkMatch.partyCode || linkMatch.code || linkMatch.partyName || linkMatch.name,
                    n: linkMatch.partyName || linkMatch.name || linkMatch.code,
                    role: linkMatch.role || 'customer',
                    isAgent: linkMatch.role === 'agent',
                    atype: linkMatch.role === 'agent' ? '12' : '1',
                    cleanPhones: [p10],
                    phones: [p10]
                };
            }
        }
    }

    if (!targetCust && p10.length === 10) {
        var allMatches = list.filter(function (c) {
            var rList = Array.isArray(c.cleanPhones) && c.cleanPhones.length ? c.cleanPhones : (Array.isArray(c.phones) && c.phones.length ? c.phones : (c.p || c.phone ? [c.p || c.phone] : []));
            return rList.some(function (num) { return String(num || '').replace(/\D/g, '').slice(-10) === p10; });
        });
        if (allMatches.length === 0 && window._customerDirectoryMaster) {
            allMatches = window._customerDirectoryMaster.filter(function (c) {
                var rList = Array.isArray(c.cleanPhones) && c.cleanPhones.length ? c.cleanPhones : (Array.isArray(c.phones) && c.phones.length ? c.phones : (c.p || c.phone ? [c.p || c.phone] : []));
                return rList.some(function (num) { return String(num || '').replace(/\D/g, '').slice(-10) === p10; });
            });
        }
        if (allMatches.length > 0) {
            targetCust = allMatches.find(c => c.isLinked) || allMatches.find(c => c.role === 'agent' || c.isAgent || c.atype === '12') || allMatches[0];
        }
    }

    var isTargetAgent = Boolean(targetCust && (targetCust.role === 'agent' || targetCust.isAgent || targetCust.atype === '12' || (targetCust.c && String(targetCust.c).startsWith('AG'))));
    var sisters = [];
    if (p10.length === 10) {
        var sourceList = (list && list.length > 0) ? list : (window._customerDirectoryMaster || []);
        sisters = sourceList.filter(function (x) {
            var isXAgent = Boolean(x.role === 'agent' || x.isAgent || x.atype === '12' || (x.c && String(x.c).startsWith('AG')));
            if (isTargetAgent !== isXAgent) return false;
            var rawList = Array.isArray(x.cleanPhones) && x.cleanPhones.length ? x.cleanPhones : (Array.isArray(x.phones) && x.phones.length ? x.phones : (x.p || x.phone ? [x.p || x.phone] : []));
            return rawList.some(function (num) { return String(num || '').replace(/\D/g, '').slice(-10) === p10; });
        });
    }
    if (targetCust && typeof window.openCustomerReportsModal === 'function') {
        window.openCustomerReportsModal(targetCust.c || targetCust.code || targetCust.n || code, false, sisters.length > 1 ? sisters : null);
        return;
    }
    var supMatch = null;
    if (window._mjData && Array.isArray(window._mjData.suppliers)) {
        var cUp = String(code || '').trim().toUpperCase();
        supMatch = window._mjData.suppliers.find(function (s) {
            if (cUp && (String(s.n || '').trim().toUpperCase() === cUp || String(s.c || '').trim().toUpperCase() === cUp)) return true;
            if (p10.length === 10) {
                var sPhs = Array.isArray(s.ps) && s.ps.length ? s.ps : (s.p ? [s.p] : []);
                return sPhs.some(function (x) { return String(x || '').replace(/\D/g, '').slice(-10) === p10; });
            }
            return false;
        }) || null;
    }
    if (supMatch && typeof window.openSupplierFromDirectory === 'function') {
        window.openSupplierFromDirectory(encodeURIComponent(supMatch.n || code), encodeURIComponent(supMatch.grp || 'ALL'), false);
        return;
    }
    if (typeof window.openCustomerReportsModal === 'function') {
        window.openCustomerReportsModal(code, false, sisters.length > 1 ? sisters : null);
    }
};

window.openCRMFollowupWa = function (docIdSafe) {
    var realDocId = decodeURIComponent(docIdSafe || '');
    var fu = (window._crmLoadedFollowupsById && window._crmLoadedFollowupsById[realDocId]) || null;
    if (!fu || typeof window.openCRMWhatsAppFollowUp !== 'function') return;
    var custBal = Number(fu.balance || 0) || 0;
    var custDrCr = String(fu.drCr || '');
    if (!custBal && Array.isArray(window._compiledCustomersList)) {
        var fCodeUp = String(fu.code || '').trim().toUpperCase();
        var fNameUp = String(fu.name || '').trim().toUpperCase();
        var cMatch = window._compiledCustomersList.find(function (c) {
            return (fCodeUp && String(c.c || '').trim().toUpperCase() === fCodeUp) || (fNameUp && String(c.n || '').trim().toUpperCase() === fNameUp);
        });
        if (cMatch) {
            custBal = Number(cMatch.b) || 0;
            custDrCr = cMatch.d || '';
        }
    }
    window.openCRMWhatsAppFollowUp({
        phone: fu.phone || '',
        partyCode: fu.code || '',
        partyName: fu.name || fu.code || '',
        partyGroup: fu.partyGroup || '',
        disposition: fu.lastDisp || fu.disposition || '',
        promisedAmt: fu.promisedAmt || 0,
        refType: fu.refType || '',
        refId: fu.refId || '',
        refSummary: fu.refSummary || '',
        balance: custBal,
        drCr: custDrCr,
        thirdPartyName: fu.thirdPartyName || fu.refPartyName || '',
        refPartyName: fu.refPartyName || '',
        followUpMsg: fu.followUpMsg || '',
        followUpDate: fu.followUpDate || ''
    });
};

window.openCRMFollowupWorkModal = function (docIdSafe) {
    var realDocId = decodeURIComponent(docIdSafe || '');
    var fu = (window._crmLoadedFollowupsById && window._crmLoadedFollowupsById[realDocId]) || null;
    if (!fu) return;
    window.openPostCallCRMModal({
        isWorkMode: true,
        code: fu.code || '',
        name: fu.name || fu.code || '',
        phone: fu.phone || '',
        station: fu.station || '',
        agent: fu.agent || '',
        partyGroup: fu.partyGroup || '',
        refPartyName: fu.refPartyName || '',
        thirdPartyCode: fu.thirdPartyCode || '',
        thirdPartyName: fu.thirdPartyName || '',
        thirdPartyPhone: fu.thirdPartyPhone || '',
        thirdPartyKind: fu.thirdPartyKind || '',
        followUpMsg: fu.followUpMsg || '',
        teamNote: fu.teamNote || '',
        note: fu.lastNote || '',
        followUpDate: fu.followUpDate || ''
    });
};

window.openCRMFollowupUpdateModal = function (docIdSafe) {
    var realDocId = decodeURIComponent(docIdSafe || '');
    var fu = (window._crmLoadedFollowupsById && window._crmLoadedFollowupsById[realDocId]) || null;
    if (!fu) return;
    window.openPostCallCRMModal({
        isWorkMode: false,
        isSimpleFollowupUpdate: true,
        compactSubtitle: fu.lastNote || fu.lastDisp || 'Add follow-up update below',
        code: fu.code || '',
        name: fu.name || fu.code || '',
        phone: fu.phone || '',
        station: fu.station || '',
        agent: fu.agent || '',
        partyGroup: fu.partyGroup || '',
        refPartyName: fu.refPartyName || '',
        thirdPartyCode: fu.thirdPartyCode || '',
        thirdPartyName: fu.thirdPartyName || '',
        thirdPartyPhone: fu.thirdPartyPhone || '',
        thirdPartyKind: fu.thirdPartyKind || '',
        disposition: fu.lastDisp || '',
        heading: fu.lastDisp || (fu.name || fu.code || ''),
        note: '',
        description: '',
        followUpMsg: fu.followUpMsg || '',
        followUpDate: fu.followUpDate || ''
    });
};

window.openCompleteCrmModal = function (opts) {
    opts = opts || {};
    window._crmPendingCompleteCtx = opts;
    var modal = document.getElementById('dsCrmCompleteModal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'dsCrmCompleteModal';
        modal.style.cssText = 'position:fixed; inset:0; background:rgba(15,23,42,0.58); z-index:10092; display:flex; align-items:center; justify-content:center; padding:14px;';
        document.body.appendChild(modal);
    }
    var presets = [
        'Payment Received',
        'Dispatched / LR Sent',
        'Order Confirmed',
        'Cleared on Call',
        'Party Not Interested',
        'Completed as Planned'
    ];
    modal.innerHTML = `<div style="background:#fff; border-radius:12px; max-width:400px; width:100%; padding:14px; box-shadow:0 18px 40px rgba(0,0,0,0.28); font-family:inherit;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
            <div style="font-weight:800; font-size:14px; color:#15803d;"><i class="fas fa-check-circle"></i> Mark Done — How Was It Cleared?</div>
            <button type="button" onclick="var m=document.getElementById('dsCrmCompleteModal'); if(m) m.style.display='none';" style="background:none; border:none; font-size:18px; color:#64748b; cursor:pointer; padding:0 4px;">&times;</button>
        </div>
        ${opts.label ? `<div style="font-size:11.5px; font-weight:700; color:#0f172a; background:#f0fdf4; border:1px solid #bbf7d0; border-radius:6px; padding:5px 8px; margin-bottom:8px;">${escHtml(opts.label)}</div>` : ''}
        <div style="font-size:11px; font-weight:700; color:#475569; margin-bottom:5px;">Select option(s) or type completion note:</div>
        <div style="display:flex; flex-wrap:wrap; gap:5px; margin-bottom:8px;">
            ${presets.map(function (p) {
                var s = escHtml(p).replace(/'/g, '&#39;');
                return `<label style="display:inline-flex; align-items:center; gap:4px; background:#f8fafc; border:1px solid #cbd5e1; border-radius:14px; padding:4px 9px; font-size:11px; font-weight:600; color:#1e293b; cursor:pointer;">
                    <input type="checkbox" class="ds-complete-chk" value="${escHtml(p)}" onchange="window._syncCompleteChecksNote()" style="accent-color:#16a34a;"> ${escHtml(p)}
                </label>`;
            }).join('')}
        </div>
        <textarea id="dsCrmCompleteNoteInput" rows="2" placeholder="Optional detail (e.g., Payment ₹25,000 received via NEFT / LR#4521 sent)..." style="width:100%; box-sizing:border-box; border:1px solid #cbd5e1; border-radius:7px; padding:7px 9px; font-size:12px; outline:none; resize:vertical;"></textarea>
        <div style="display:flex; gap:7px; margin-top:10px;">
            <button type="button" onclick="window._submitCompleteCrmModal(false)" style="flex:1; background:#16a34a; color:#fff; border:none; border-radius:7px; padding:9px; font-size:12px; font-weight:800; cursor:pointer;"><i class="fas fa-check"></i> Save &amp; Mark Done</button>
            <button type="button" onclick="window._submitCompleteCrmModal(true)" style="background:#f1f5f9; color:#334155; border:1px solid #cbd5e1; border-radius:7px; padding:9px 10px; font-size:11px; font-weight:700; cursor:pointer; white-space:nowrap;">Quick Done</button>
        </div>
    </div>`;
    modal.style.display = 'flex';
};

window._syncCompleteChecksNote = function () {
    var inp = document.getElementById('dsCrmCompleteNoteInput');
    if (!inp) return;
    var checked = [];
    document.querySelectorAll('#dsCrmCompleteModal .ds-complete-chk:checked').forEach(function (c) {
        if (c.value) checked.push(c.value);
    });
    var existingCustom = inp.value.trim();
    var presetSet = new Set(Array.from(document.querySelectorAll('#dsCrmCompleteModal .ds-complete-chk')).map(function (c) { return c.value; }));
    var customParts = existingCustom ? existingCustom.split(' | ').filter(function (part) { return part && !presetSet.has(part.trim()); }) : [];
    inp.value = checked.concat(customParts).join(' | ');
};

window._submitCompleteCrmModal = async function (allowBlank) {
    var ctx = window._crmPendingCompleteCtx;
    if (!ctx) return;
    var inp = document.getElementById('dsCrmCompleteNoteInput');
    var note = inp ? inp.value.trim() : '';
    if (!allowBlank && !note) {
        alert('Please tick an option above or enter how it was cleared (or tap Quick Done).');
        return;
    }
    var m = document.getElementById('dsCrmCompleteModal');
    if (m) m.style.display = 'none';
    if (ctx.kind === 'followup') {
        await window.markCRMFollowUpStatus(ctx.docId, 'done', ctx.btnEl, note);
    } else if (ctx.kind === 'task') {
        await window.updateStaffWorkTask(ctx.taskId, { status: 'done', completionNote: note });
        if (typeof window.loadStaffWorkTasks === 'function') window.loadStaffWorkTasks();
    }
};

window.markCRMFollowUpStatus = async function (docId, newStatus, btnEl, completionNote) {
    if (!window.hasCRMAccess || !window.hasCRMAccess()) return;
    if (!docId) return;
    var realDocId = decodeURIComponent(docId);
    var targetStatus = newStatus || 'done';
    var cleanNote = String(completionNote || '').trim();
    if (btnEl) {
        btnEl.disabled = true;
        btnEl.innerHTML = '<i class="fas fa-spinner fa-spin"></i>';
    }
    try {
        var token = await getCachedAuthToken(true);
        var headers = Object.assign({ 'Content-Type': 'application/json' }, token ? { 'Authorization': 'Bearer ' + token } : {});
        var actor = (typeof window.getStaffActorInfo === 'function') ? window.getStaffActorInfo() : { phone10: '', name: 'Staff' };
        var mask = ['status', 'updatedAt'];
        var fields = {
            status: { stringValue: targetStatus },
            updatedAt: { timestampValue: new Date().toISOString() }
        };
        if (targetStatus === 'done') {
            mask.push('completionNote');
            fields.completionNote = { stringValue: cleanNote };
            if (cleanNote) {
                mask.push('lastNote');
                fields.lastNote = { stringValue: '✓ Cleared: ' + cleanNote };
                mask.push('lastStaffName');
                fields.lastStaffName = { stringValue: actor.name || 'Staff' };
            }
        }
        var qs = mask.map(function (m) { return 'updateMask.fieldPaths=' + encodeURIComponent(m); }).join('&');
        var res = await fetch("https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/PartyCRM/" + realDocId + "?" + qs, {
            method: 'PATCH',
            headers: headers,
            body: JSON.stringify({ fields: fields })
        });
        if (!res.ok) {
            var errD = await res.json().catch(function () { });
            throw new Error((errD && errD.error && errD.error.message) || ("HTTP " + res.status));
        }
        if (targetStatus === 'done' && cleanNote) {
            var fuObj = (window._crmLoadedFollowupsById && window._crmLoadedFollowupsById[realDocId]) || {};
            var logId = 'done_' + Date.now() + '_' + Math.floor(Math.random() * 1000);
            fetch("https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/CRMLogs/" + encodeURIComponent(logId), {
                method: 'PATCH',
                headers: headers,
                body: JSON.stringify({
                    fields: {
                        partyCode: { stringValue: String(fuObj.code || realDocId) },
                        partyName: { stringValue: String(fuObj.name || realDocId) },
                        phone: { stringValue: String(fuObj.phone || '') },
                        disposition: { stringValue: 'Cleared / Done' },
                        note: { stringValue: cleanNote },
                        staffName: { stringValue: String(actor.name || 'Staff') },
                        staffPhone: { stringValue: String(actor.phone10 || '') },
                        createdAt: { timestampValue: new Date().toISOString() }
                    }
                })
            }).catch(function () { });
        }
        if (btnEl) {
            var card = btnEl.closest('.crm-followup-card') || btnEl.parentElement.parentElement;
            if (card) {
                card.style.transition = 'all 0.25s ease';
                card.style.opacity = '0';
                setTimeout(function () { card.remove(); }, 250);
            }
        }
        setTimeout(function () { window.loadCRMHubFollowups(); }, 450);
        if (typeof window.syncCrmFollowUpWidget === 'function') {
            setTimeout(function () { window.syncCrmFollowUpWidget(); }, 400);
        }
    } catch (e) {
        alert("Could not update status: " + e.message);
        if (btnEl) {
            btnEl.disabled = false;
            btnEl.innerHTML = targetStatus === 'done' ? '<i class="fas fa-check"></i> Mark Done' : '↺ Reopen';
        }
    }
};

window.markCRMFollowUpDone = async function (docId, btnEl) {
    var realDocId = decodeURIComponent(docId || '');
    var fu = (window._crmLoadedFollowupsById && window._crmLoadedFollowupsById[realDocId]) || null;
    window.openCompleteCrmModal({
        kind: 'followup',
        docId: docId,
        btnEl: btnEl,
        label: fu ? (fu.name + (fu.followUpDate ? (' • Follow-Up: ' + fu.followUpDate) : '')) : realDocId
    });
};

// 7. CRM Team Feed (Latest 50 calls logged across all staff)
window.loadCRMTeamFeed = async function () {
    if (!window.hasCRMAccess || !window.hasCRMAccess()) return;
    var area = document.getElementById('crmHubContentArea');
    if (!area) return;
    area.innerHTML = '<div style="text-align:center; padding:30px; color:#64748b;"><i class="fas fa-spinner fa-spin"></i> Loading live team call feed...</div>';

    try {
        var token = await getCachedAuthToken(true);
        var headers = Object.assign({ 'Content-Type': 'application/json' }, token ? { 'Authorization': 'Bearer ' + token } : {});

        var query = {
            structuredQuery: {
                from: [{ collectionId: "CRMLogs" }],
                orderBy: [{ field: { fieldPath: "createdAt" }, direction: "DESCENDING" }],
                limit: 50
            }
        };

        var res = await fetch("https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents:runQuery", {
            method: "POST",
            headers: headers,
            body: JSON.stringify(query)
        });

        var results = await res.json();
        var logs = (results || []).map(r => r.document ? r.document.fields : null).filter(Boolean);

        if (logs.length === 0) {
            area.innerHTML = '<div style="text-align:center; padding:40px; color:#64748b;">No call logs recorded yet.</div>';
            return;
        }

        var html = '<div style="display:flex; flex-direction:column; gap:8px;">';
        logs.forEach(function (f) {
            var partyName = f.partyName ? f.partyName.stringValue : '';
            var partyCode = f.partyCode ? f.partyCode.stringValue : '';
            var phone = f.phone ? f.phone.stringValue : '';
            var station = f.station ? f.station.stringValue : '';
            var rawAgent = f.agent ? f.agent.stringValue : '';
            var staffName = f.staffName ? f.staffName.stringValue : 'Staff';
            var disp = f.disposition ? f.disposition.stringValue : '';
            var note = f.note ? f.note.stringValue : '';
            var callType = f.callType ? f.callType.stringValue : 'call';
            var promisedAmt = f.promisedAmount ? (f.promisedAmount.doubleValue || f.promisedAmount.integerValue || 0) : 0;
            var createdDate = f.createdAt ? new Date(f.createdAt.timestampValue).toLocaleString('en-IN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';

            var cleanPhone10 = String(phone || '').replace(/\D/g, '').slice(-10);
            var cleanCode = String(partyCode || '').trim();
            while (cleanCode.includes('%')) {
                try { var nc = decodeURIComponent(cleanCode); if (nc === cleanCode) break; cleanCode = nc; } catch (e) { break; }
            }
            while (partyName.includes('%')) {
                try { var nn = decodeURIComponent(partyName); if (nn === partyName) break; partyName = nn; } catch (e) { break; }
            }

            var isPhoneName = !partyName || partyName === phone || partyName === cleanPhone10 || /^\+?\d{10,12}$/.test(partyName.replace(/[\s-]/g, ''));
            var isCodePhone = !cleanCode || cleanCode === phone || cleanCode === cleanPhone10 || /^\+?\d{10,12}$/.test(cleanCode.replace(/[\s-]/g, ''));

            // Fallback resolution from master list if agent, station, or code missing
            var list = window._compiledCustomersList || [];
            var targetCust = null;
            if (!isCodePhone) {
                var cUpper = cleanCode.toUpperCase();
                targetCust = list.find(x => String(x.c || '').trim().toUpperCase() === cUpper || String(x.n || '').trim().toUpperCase() === cUpper);
            }
            if (!targetCust && cleanPhone10.length === 10) {
                var localLinks = {};
                try { localLinks = JSON.parse(localStorage.getItem('ds_party_links_backup') || '{}'); } catch (e) { }
                var linkMatch = localLinks[cleanPhone10] || localLinks['+91' + cleanPhone10];
                if (linkMatch && (linkMatch.code || linkMatch.partyCode || linkMatch.name || linkMatch.partyName)) {
                    var lTarget = (linkMatch.partyCode || linkMatch.code || linkMatch.partyName || linkMatch.name || '').trim().toUpperCase();
                    targetCust = list.find(function (c) { return String(c.c || '').trim().toUpperCase() === lTarget || String(c.n || '').trim().toUpperCase() === lTarget; });
                    if (!targetCust && window._customerDirectoryMaster) {
                        targetCust = window._customerDirectoryMaster.find(function (c) { return String(c.c || '').trim().toUpperCase() === lTarget || String(c.n || '').trim().toUpperCase() === lTarget; });
                    }
                    if (!targetCust) {
                        targetCust = {
                            c: linkMatch.partyCode || linkMatch.code || linkMatch.partyName || linkMatch.name,
                            n: linkMatch.partyName || linkMatch.name || linkMatch.code,
                            role: linkMatch.role || 'customer',
                            isAgent: linkMatch.role === 'agent',
                            atype: linkMatch.role === 'agent' ? '12' : '1',
                            cleanPhones: [cleanPhone10],
                            phones: [cleanPhone10]
                        };
                    }
                }
            }
            if (!targetCust && cleanPhone10.length === 10) {
                var allMatches = list.filter(function (c) {
                    var rList = Array.isArray(c.cleanPhones) && c.cleanPhones.length ? c.cleanPhones : (Array.isArray(c.phones) && c.phones.length ? c.phones : (c.p || c.phone ? [c.p || c.phone] : []));
                    return rList.some(function (num) { return String(num || '').replace(/\D/g, '').slice(-10) === cleanPhone10; });
                });
                if (allMatches.length === 0 && window._customerDirectoryMaster) {
                    allMatches = window._customerDirectoryMaster.filter(function (c) {
                        var rList = Array.isArray(c.cleanPhones) && c.cleanPhones.length ? c.cleanPhones : (Array.isArray(c.phones) && c.phones.length ? c.phones : (c.p || c.phone ? [c.p || c.phone] : []));
                        return rList.some(function (num) { return String(num || '').replace(/\D/g, '').slice(-10) === cleanPhone10; });
                    });
                }
                if (allMatches.length > 0) {
                    targetCust = allMatches.find(c => c.isLinked) || allMatches.find(c => c.role === 'agent' || c.isAgent || c.atype === '12') || allMatches[0];
                }
            }
            if (!targetCust && partyName && !isPhoneName) {
                var pUpper = partyName.toUpperCase();
                targetCust = list.find(x => String(x.n || '').trim().toUpperCase() === pUpper);
            }

            if (targetCust) {
                if (!partyName || isPhoneName) partyName = targetCust.n || targetCust.name || partyName;
                if (!cleanCode || isCodePhone) cleanCode = targetCust.c || targetCust.code || cleanCode;
                if (!station) station = targetCust.ct || targetCust.station || '';
                if (!rawAgent) {
                    var isAgCust = Boolean(targetCust.role === 'agent' || targetCust.isAgent || targetCust.atype === '12');
                    rawAgent = targetCust.ag || targetCust.agent || (isAgCust ? (targetCust.n || targetCust.name) : '');
                }
            }

            var safeCode = encodeURIComponent(cleanCode || partyName || cleanPhone10).replace(/'/g, "%27");
            var iconClass = callType === 'whatsapp' ? 'fab fa-whatsapp' : (callType === 'incoming' ? 'fas fa-phone-incoming' : 'fas fa-phone-alt');
            var iconColor = callType === 'whatsapp' ? '#25d366' : (callType === 'incoming' ? '#0284c7' : '#be185d');

            html += `
            <div onclick="window.openCRMReportForParty('${safeCode}', '${cleanPhone10}')"
                 style="border:1px solid #e2e8f0; border-radius:8px; background:#fff; padding:10px; cursor:pointer; transition:background 0.15s ease;"
                 onmouseover="this.style.background='#f8fafc'" onmouseout="this.style.background='#fff'"
                 title="Click to open Merged Report for ${escHtml(partyName || cleanCode)}">
              <div style="display:flex; justify-content:space-between; align-items:center;">
                <div style="display:flex; align-items:center; gap:6px;">
                  <i class="${iconClass}" style="color:${iconColor}; font-size:12px;"></i>
                  <span style="font-weight:bold; font-size:13px; color:#1e293b;">${escHtml(partyName || cleanCode || 'Party')}</span>
                  ${station ? `<span style="font-size:11px; color:#64748b;">(${escHtml(station)})</span>` : ''}
                </div>
                <span style="font-size:10px; color:#94a3b8;">${createdDate}</span>
              </div>

              <div style="display:flex; align-items:center; gap:6px; margin-top:4px; flex-wrap:wrap;">
                <span style="font-size:10px; font-weight:600; color:#0f172a; background:#f1f5f9; padding:1px 5px; border-radius:3px;">${escHtml(disp || 'Interaction')}</span>
                <span style="font-size:10px; font-weight:600; color:#4338ca; background:#e0e7ff; padding:1px 5px; border-radius:3px;"><i class="fas fa-user-tie" style="font-size:9px; margin-right:3px;"></i>Agent: <b>${escHtml(rawAgent || 'DIRECT')}</b></span>
                ${promisedAmt > 0 ? `<span style="font-size:10px; font-weight:bold; color:#16a34a; background:#dcfce7; padding:1px 5px; border-radius:3px;">₹ ${promisedAmt.toLocaleString('en-IN')} Promised</span>` : ''}
                <span style="font-size:10px; color:#64748b; margin-left:auto;">Logged by <b>${escHtml(staffName)}</b></span>
              </div>

              ${note ? `<div style="font-size:11px; color:#475569; margin-top:4px; line-height:1.3; background:#f8fafc; padding:4px 6px; border-radius:4px;">${escHtml(note)}</div>` : ''}
            </div>`;
        });
        html += '</div>';
        area.innerHTML = html;

    } catch (e) {
        area.innerHTML = '<div style="text-align:center; padding:30px; color:#dc2626;">Error loading feed: ' + e.message + '</div>';
    }
};

// 8. Management Scorecard & Staff Access (SuperAdmin only)
window.loadCRMManagementScorecard = async function () {
    var area = document.getElementById('crmHubContentArea');
    if (!area) return;
    if (!window.isSuperAdmin) {
        area.innerHTML = '<div style="text-align:center; padding:30px; color:#dc2626;">Access restricted to Super Administrators.</div>';
        return;
    }
    area.innerHTML = '<div style="text-align:center; padding:30px; color:#64748b;"><i class="fas fa-spinner fa-spin"></i> Loading scorecard & staff management...</div>';

    try {
        var token = await getCachedAuthToken(true);
        var headers = Object.assign({ 'Content-Type': 'application/json' }, token ? { 'Authorization': 'Bearer ' + token } : {});

        // Fetch logs for analytics
        var query = {
            structuredQuery: {
                from: [{ collectionId: "CRMLogs" }],
                limit: 300
            }
        };

        var res = await fetch("https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents:runQuery", {
            method: "POST",
            headers: headers,
            body: JSON.stringify(query)
        });

        var results = await res.json();
        var logs = (results || []).map(r => r.document ? r.document.fields : null).filter(Boolean);

        var staffStats = {};
        var totalPromised = 0;

        logs.forEach(function (f) {
            var staff = (f.staffName ? f.staffName.stringValue : 'Other') || 'Other';
            if (!staffStats[staff]) staffStats[staff] = { calls: 0, promises: 0 };
            staffStats[staff].calls++;
            var pAmt = f.promisedAmount ? (f.promisedAmount.doubleValue || f.promisedAmount.integerValue || 0) : 0;
            staffStats[staff].promises += pAmt;
            totalPromised += pAmt;
        });

        var html = `
        <div style="display:flex; flex-direction:column; gap:12px;">
          
          <!-- Summary Cards -->
          <div style="display:flex; gap:8px;">
            <div style="flex:1; background:#f0fdf4; border:1px solid #bbf7d0; border-radius:8px; padding:10px; text-align:center;">
              <div style="font-size:18px; font-weight:bold; color:#16a34a;">₹ ${totalPromised.toLocaleString('en-IN')}</div>
              <div style="font-size:10px; font-weight:bold; color:#15803d; text-transform:uppercase;">Total Promises</div>
            </div>
            <div style="flex:1; background:#e0f2fe; border:1px solid #bae6fd; border-radius:8px; padding:10px; text-align:center;">
              <div style="font-size:18px; font-weight:bold; color:#0284c7;">${logs.length}</div>
              <div style="font-size:10px; font-weight:bold; color:#0369a1; text-transform:uppercase;">Total Calls Logged</div>
            </div>
          </div>

          <!-- Staff Productivity Table -->
          <div style="border:1px solid #e2e8f0; border-radius:8px; background:#fff; overflow:hidden;">
            <div style="background:#f8fafc; padding:8px 12px; font-size:12px; font-weight:bold; color:#334155; border-bottom:1px solid #e2e8f0;">
              Staff Performance Scorecard
            </div>
            <div style="padding:8px;">`;

        for (var staff in staffStats) {
            html += `
              <div style="display:flex; justify-content:space-between; align-items:center; padding:6px 0; border-bottom:1px solid #f1f5f9;">
                <div>
                  <div style="font-weight:bold; font-size:12px; color:#1e293b;">${escHtml(staff)}</div>
                  <div style="font-size:11px; color:#64748b;">${staffStats[staff].calls} Calls / Notes</div>
                </div>
                <div style="font-weight:bold; font-size:12px; color:#16a34a;">
                  ₹ ${staffStats[staff].promises.toLocaleString('en-IN')}
                </div>
              </div>`;
        }

        html += `
            </div>
          </div>

          ${window.isSuperAdmin ? `<div style="border:1px solid #ddd6fe; border-radius:8px; background:#faf5ff; padding:10px 12px; display:flex; align-items:center; justify-content:space-between; gap:8px;">
            <div>
              <div style="font-size:12px; font-weight:bold; color:#5b21b6;"><i class="fas fa-user-shield"></i> App Roles &amp; Team Access</div>
              <div style="font-size:10.5px; color:#6b7280;">Manage Super Admin, Admin, Staff CRM &amp; Customer roles inside Work tab.</div>
            </div>
            <button type="button" onclick="window._crmWorkRolesOpen=true; window.switchCRMHubTab('tasks');" style="background:#5b21b6; color:#fff; border:none; border-radius:6px; padding:6px 10px; font-size:11px; font-weight:bold; cursor:pointer; white-space:nowrap;">Manage Roles</button>
          </div>` : ''}

        </div>`;
        area.innerHTML = html;

    } catch (e) {
        area.innerHTML = '<div style="text-align:center; padding:30px; color:#dc2626;">Error loading scorecard: ' + e.message + '</div>';
    }
};

window.addStaffPhone = async function () {
    if (!window.isSuperAdmin) {
        alert('Access Denied: Only Super Admin can promote users to Staff or Admin.');
        return;
    }
    var inp = document.getElementById('newStaffPhoneInput');
    if (!inp) return;
    var raw = inp.value.trim().replace(/\D/g, '').slice(-10);
    if (raw.length !== 10) {
        alert("Please enter a valid 10-digit mobile number.");
        return;
    }
    if (raw === '9998232380' || raw === '9712277640' || raw === '9328193525') {
        alert('Protected Super Admin owner account cannot be modified.');
        return;
    }
    var roleSel = document.getElementById('newStaffRoleSelect');
    var deptSel = document.getElementById('newStaffDeptSelect');
    var nameInp = document.getElementById('newStaffNameInput');
    var staffName = nameInp ? nameInp.value.trim() : '';
    var rawRole = roleSel ? String(roleSel.value || 'staff') : 'staff';
    var teamGroup = deptSel ? String(deptSel.value || '').trim().toLowerCase() : '';
    var targetRole = (rawRole === 'superadmin' || rawRole === 'admin' || rawRole === 'staff') ? rawRole : 'staff';
    var isSupAdm = (targetRole === 'superadmin');
    var isAdm = (targetRole === 'admin' || targetRole === 'superadmin');
    var isStf = true;
    var fullPhone = '+91' + raw;
    if (typeof window.updateTeamMemberRole === 'function') {
        await window.updateTeamMemberRole(fullPhone, targetRole, null, staffName, teamGroup);
        inp.value = '';
        if (nameInp) nameInp.value = '';
        window._staffTeamRoster = null;
        return;
    }
    try {
        var token = await getCachedAuthToken(false);
        var headers = Object.assign({ 'Content-Type': 'application/json' }, token ? { 'Authorization': 'Bearer ' + token } : {});
        var mask = 'updateMask.fieldPaths=isSuperAdmin&updateMask.fieldPaths=isStaff&updateMask.fieldPaths=isAdmin&updateMask.fieldPaths=phone&updateMask.fieldPaths=role'
            + (staffName ? '&updateMask.fieldPaths=name' : '');
        var userFields = {
            phone: { stringValue: fullPhone },
            isSuperAdmin: { booleanValue: isSupAdm },
            isStaff: { booleanValue: isStf },
            isAdmin: { booleanValue: isAdm },
            role: { stringValue: targetRole }
        };
        if (staffName) userFields.name = { stringValue: staffName };

        await fetch("https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/Users/" + encodeURIComponent(fullPhone) + "?" + mask, {
            method: 'PATCH',
            headers: headers,
            body: JSON.stringify({ fields: userFields })
        });

        // Also sync LiveSessions if present
        var liveMask = 'updateMask.fieldPaths=isSuperAdmin&updateMask.fieldPaths=isStaff&updateMask.fieldPaths=isAdmin&updateMask.fieldPaths=role';
        var liveFields = { isSuperAdmin: { booleanValue: isSupAdm }, isStaff: { booleanValue: isStf }, isAdmin: { booleanValue: isAdm }, role: { stringValue: targetRole } };
        [fullPhone, raw].forEach(async function (lid) {
            try {
                var chk = await fetch("https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/LiveSessions/" + encodeURIComponent(lid), { headers: headers });
                if (chk && chk.ok) {
                    await fetch("https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/LiveSessions/" + encodeURIComponent(lid) + "?" + liveMask, {
                        method: 'PATCH',
                        headers: headers,
                        body: JSON.stringify({ fields: liveFields })
                    });
                }
            } catch (le) { }
        });

        // Also write to Settings/Roles
        var rolesRes = await fetch("https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/Settings/Roles?updateMask.fieldPaths=" + encodeURIComponent('`' + fullPhone + '`') + "&updateMask.fieldPaths=" + encodeURIComponent('`' + raw + '`'), {
            method: 'PATCH',
            headers: headers,
            body: JSON.stringify({
                fields: {
                    [fullPhone]: { stringValue: targetRole },
                    [raw]: { stringValue: targetRole }
                }
            })
        });
        if (!rolesRes.ok) {
            var rolesErrTxt = await rolesRes.text().catch(() => '');
            console.warn("Settings/Roles write error:", rolesRes.status, rolesErrTxt);
            throw new Error("Settings/Roles HTTP " + rolesRes.status);
        }

        var roleLbl = targetRole === 'superadmin' ? 'Super Admin' : (targetRole === 'admin' ? 'Admin' : 'Staff CRM');
        alert("✓ " + roleLbl + " privileges granted to " + fullPhone + "\n(They may close & reopen app once to refresh role.)");
        inp.value = '';
        if (nameInp) nameInp.value = '';
        window._erpTeamCache = null;
        window._staffTeamRoster = null;
        var teamSlot = document.getElementById('crmWorkTeamRolesSection') || document.getElementById('crmScorecardTeamSection');
        if (teamSlot && typeof window.renderErpTeamMembers === 'function') {
            window.renderErpTeamMembers(teamSlot, '', '', false);
        }
    } catch (e) {
        alert("Failed to grant access: " + e.message);
    }
};

// 9. Incoming Caller 1-Tap Lookup Engine
window.openIncomingCallerLookupModal = function () {
    window.openUnifiedCustomerHub('lookup');
};

window.closeIncomingCallerLookupModal = function () {
    var modal = document.getElementById('customerHubModal');
    if (modal) modal.style.display = 'none';
    var wsModal = document.getElementById('customerWorkspaceModal');
    if (wsModal) wsModal.style.display = 'none';
    var dModal = document.getElementById('customerDirectoryModal');
    if (dModal) dModal.style.display = 'none';
    var inModal = document.getElementById('incomingCallerLookupModal');
    if (inModal) inModal.style.display = 'none';
};

window.renderIncomingLookup360Card = async function (matchOrCode) {
    if (!window.hasCRMAccess || !window.hasCRMAccess()) return;
    var card = document.getElementById('incomingCallerDetailsCard');
    if (!card) return;
    var list = window._compiledCustomersList || [];
    var match = null;
    if (typeof matchOrCode === 'string') {
        var dec = decodeURIComponent(matchOrCode);
        match = list.find(c => (c.c === dec || c.n === dec));
        if (!match && window._customerDirectoryMaster) {
            match = window._customerDirectoryMaster.find(c => (c.c === dec || c.n === dec));
        }
    } else {
        match = matchOrCode;
    }
    if (!match) return;

    // Detect sister accounts sharing phone numbers
    var matchPhones = Array.isArray(match.cleanPhones) && match.cleanPhones.length ? match.cleanPhones : (Array.isArray(match.phones) && match.phones.length ? match.phones : (match.p ? [match.p] : []));
    var p10Set = new Set(matchPhones.map(p => String(p).replace(/\D/g, '').slice(-10)).filter(p => p.length === 10));
    var sisterAccounts = [];
    if (p10Set.size > 0) {
        sisterAccounts = list.filter(function (x) {
            var rawList = Array.isArray(x.cleanPhones) && x.cleanPhones.length ? x.cleanPhones : (Array.isArray(x.phones) && x.phones.length ? x.phones : (x.p ? [x.p] : []));
            return rawList.some(function (num) { return p10Set.has(String(num).replace(/\D/g, '').slice(-10)); });
        });
    }
    var hasSisterAccounts = Boolean(sisterAccounts && sisterAccounts.length > 1);
    window._lastLookupSisterAccounts = hasSisterAccounts ? sisterAccounts : null;
    window._currentActivePartySisterAccounts = hasSisterAccounts ? sisterAccounts : null;

    // In main page select any one with last billing
    var partyToSelect = match;
    if (hasSisterAccounts) {
        var latestBillDate = '';
        sisterAccounts.forEach(function (acc) {
            var accCode = window.sanitizeDocId ? window.sanitizeDocId(acc.c) : String(acc.c).replace(/[\/\.\s]/g, '_');
            var rep = window._accountingReportsCache && window._accountingReportsCache[accCode];
            var bDate = (rep && rep.finishSales && rep.finishSales.length > 0 && rep.finishSales[0][0]) || acc.lastBillDate || '';
            if (bDate && (!latestBillDate || bDate > latestBillDate)) {
                latestBillDate = bDate;
                partyToSelect = acc;
            }
        });
    }

    // Auto-select on main page
    if (typeof window.selectPartyForOrder === 'function') {
        window.selectPartyForOrder(partyToSelect);
    }

    var safeCode = encodeURIComponent(match.c || match.code || match.n);
    var balText = (match.b > 0) ? ('₹ ' + Number(match.b).toLocaleString('en-IN') + ' ' + (match.d || '')) : 'Clear';
    var balColor = match.d === 'Dr' ? '#dc2626' : '#16a34a';

    card.innerHTML = '<div style="text-align:center; padding:20px; color:#64748b;"><i class="fas fa-spinner fa-spin"></i> Fetching 360° summary...</div>';

    // Fetch past CRM notes for this party
    var crmNotes = [];
    try {
        if (typeof window.fetchPartyCRMLogs === 'function') {
            var crmRes = await window.fetchPartyCRMLogs(match);
            crmNotes = (crmRes && crmRes.allLogs) ? crmRes.allLogs.slice(0, 5) : [];
        }
    } catch (e) { }

    var html = `
    <div style="border:1px solid #e2e8f0; border-radius:10px; background:#fff; padding:12px; box-shadow:0 4px 12px rgba(0,0,0,0.06);">
      
      <!-- Top info -->
      <div style="display:flex; justify-content:space-between; align-items:flex-start;">
        <div>
          <div style="font-size:15px; font-weight:bold; color:#0f172a;">${escHtml(match.n)}</div>
          <div style="font-size:11px; color:#64748b; margin-top:2px;">
            ${match.ct ? `<i class="fas fa-map-marker-alt" style="color:#ef4444; font-size:10px;"></i> ${escHtml(match.ct)} | ` : ''}
            Phone: +91${match.p || ''}
          </div>
          <div style="display:flex; align-items:center; gap:6px; margin-top:3px; flex-wrap:wrap;">
            <span style="font-size:10px; color:#475569;">Agent: <b>${escHtml(match.ag || 'DIRECT')}</b></span>
            ${hasSisterAccounts ? `<span style="font-size:10px; font-weight:bold; color:#7c3aed; background:#ede9fe; padding:2px 6px; border-radius:4px;"><i class="fas fa-layer-group"></i> ${sisterAccounts.length} Merged Accounts</span>` : ''}
          </div>
        </div>
        <div style="text-align:right;">
          <div style="font-size:13px; font-weight:bold; color:${balColor};">${balText}</div>
          <div style="font-size:10px; color:#64748b;">${match.pb > 0 ? match.pb + ' Pending Bills' : 'No Overdue'}</div>
        </div>
      </div>

      <!-- Action Buttons -->
      <div style="display:flex; gap:6px; margin-top:10px; padding-top:8px; border-top:1px dashed #f1f5f9; flex-wrap:wrap;">
        <button type="button" onclick="window.closeIncomingCallerLookupModal();"
          style="background:#059669; color:#fff; border:none; padding:6px 10px; border-radius:6px; font-size:11px; font-weight:bold; cursor:pointer; display:inline-flex; align-items:center; gap:4px;">
          <i class="fas fa-check-circle"></i> Party Selected
        </button>
        <button type="button" onclick="window.closeIncomingCallerLookupModal(); window.openPostCallCRMModal({ code: '${safeCode}', name: '${escHtml(match.n)}', phone: '${match.p}', station: '${escHtml(match.ct)}', agent: '${escHtml(match.ag)}', balance: ${match.b || 0}, drCr: '${match.d || ''}' })"
          style="flex:1; background:var(--myntra-pink); color:#fff; border:none; padding:6px 10px; border-radius:6px; font-size:11px; font-weight:bold; cursor:pointer; display:inline-flex; align-items:center; justify-content:center; gap:4px;">
          <i class="fas fa-plus"></i> Log Call Note
        </button>
        ${match.p ? `
        <button type="button" onclick="window.startCRMCall('${safeCode}', '${escHtml(match.n)}', '${match.p}', '${escHtml(match.ct)}', '${escHtml(match.ag)}', ${match.b || 0}, '${match.d || ''}')"
          style="background:#0284c7; color:#fff; border:none; padding:6px 10px; border-radius:6px; font-size:11px; font-weight:bold; cursor:pointer;">
          <i class="fas fa-phone-alt"></i> Call
        </button>
        <a href="https://wa.me/91${match.p}" target="_blank"
          style="background:#25d366; color:#fff; text-decoration:none; padding:6px 10px; border-radius:6px; font-size:11px; font-weight:bold; display:inline-flex; align-items:center;">
          <i class="fab fa-whatsapp"></i>
        </a>` : ''}
        <button type="button" onclick="window.closeIncomingCallerLookupModal(); window.openCustomerReportsModal(decodeURIComponent('${safeCode}'), false, window._lastLookupSisterAccounts)"
          style="background:#f1f5f9; border:1px solid #cbd5e1; color:#334155; padding:6px 10px; border-radius:6px; font-size:11px; font-weight:600; cursor:pointer;">
          <i class="fas fa-file-invoice"></i> ${hasSisterAccounts ? 'Merged Reports (' + sisterAccounts.length + ')' : 'View Reports'}
        </button>
      </div>

      <!-- Last 5 Past CRM Notes -->
      <div style="margin-top:10px;">
        <div style="font-size:11px; font-weight:bold; color:#475569; margin-bottom:4px;">Last Conversations:</div>`;

    if (crmNotes.length === 0) {
        html += '<div style="font-size:11px; color:#94a3b8; font-style:italic;">No past call notes recorded for this party.</div>';
    } else {
        crmNotes.forEach(function (cn) {
            html += `
            <div style="border-left:2px solid #0284c7; padding-left:6px; margin-bottom:6px; font-size:11px;">
              <div style="display:flex; justify-content:space-between; color:#64748b;">
                <span><b>${escHtml(cn.staffName || 'Staff')}</b> - ${escHtml(cn.disposition || 'Call')}</span>
                <span style="font-size:10px;">${cn.createdAt ? new Date(cn.createdAt).toLocaleDateString('en-IN') : ''}</span>
              </div>
              ${cn.note ? `<div style="color:#1e293b; margin-top:1px;">${escHtml(cn.note)}</div>` : ''}
              ${cn.promisedAmount > 0 ? `<div style="color:#16a34a; font-weight:bold;">Promised: ₹ ${cn.promisedAmount.toLocaleString('en-IN')}</div>` : ''}
            </div>`;
        });
    }

    html += '</div></div>';
    card.innerHTML = html;
};

window.handleIncomingLookupSearch = async function (val) {
    if (!window.hasCRMAccess || !window.hasCRMAccess()) return;
    var card = document.getElementById('incomingCallerDetailsCard');
    if (!card) return;
    var query = String(val || '').trim().toLowerCase().replace(/\./g, '');
    if (query.length < 2) {
        card.innerHTML = '<div style="text-align:center; padding:30px 10px; color:#94a3b8; font-size:12px;"><i class="fas fa-search" style="font-size:24px; color:#cbd5e1; margin-bottom:6px;"></i><div>Type any 3 to 10 digits to identify incoming party</div></div>';
        return;
    }

    var list = window._compiledCustomersList || [];
    if (list.length === 0 && typeof window.loadAccountingDirectoryData === 'function') {
        card.innerHTML = '<div style="text-align:center; padding:20px; color:#64748b;"><i class="fas fa-spinner fa-spin"></i> Loading customer directory...</div>';
        try {
            await window.loadAccountingDirectoryData(false);
            list = window._compiledCustomersList || [];
        } catch (e) { }
    }

    var digitsOnly = query.replace(/\D/g, '');

    var matches = list.filter(function (c) {
        if (digitsOnly.length >= 3) {
            var nums = Array.isArray(c.cleanPhones) && c.cleanPhones.length ? c.cleanPhones : (c.p ? [c.p] : []);
            if (nums.some(n => n.includes(digitsOnly))) return true;
        }
        var searchStr = [c.n, c.c, c.ct, c.st, c.ag, c.g].join(' ').toLowerCase().replace(/\./g, '');
        return searchStr.includes(query);
    });

    if (matches.length === 0 && digitsOnly.length >= 10 && typeof window.findAccountsByPhone === 'function') {
        try {
            var cloudAccts = await window.findAccountsByPhone(digitsOnly);
            if (cloudAccts && cloudAccts.length > 0) {
                cloudAccts.forEach(function (first) {
                    var m = list.find(c => (c.c === first.code || c.n === first.name));
                    if (!m) {
                        m = {
                            c: first.code,
                            n: first.name,
                            ct: first.station,
                            p: digitsOnly.slice(-10),
                            ag: first.agent,
                            tr: first.transport,
                            g: first.gst,
                            b: 0,
                            d: ''
                        };
                    }
                    matches.push(m);
                });
            }
        } catch (e) { }
    }

    if (matches.length === 0) {
        card.innerHTML = `
        <div style="text-align:center; padding:25px 10px; color:#64748b;">
          <i class="fas fa-user-slash" style="font-size:24px; color:#cbd5e1; margin-bottom:6px;"></i>
          <div style="font-weight:bold; font-size:13px; color:#1e293b;">No party matched for "${escHtml(val)}"</div>
          <button type="button" onclick="window.openAddEditPartyContactModal()"
            style="margin-top:8px; background:var(--myntra-pink); color:#fff; border:none; padding:6px 12px; border-radius:6px; font-size:11px; font-weight:bold; cursor:pointer;">
            + Add New Party Contact
          </button>
        </div>`;
        return;
    }

    if (matches.length === 1) {
        window.renderIncomingLookup360Card(matches[0]);
        return;
    }

    // Multiple matches: prioritize exact matching name first and active-balance parties
    if (typeof window.comparePartySearchMatches === 'function') {
        var cleanQ = query.replace(/\./g, '').trim();
        var qToks = cleanQ ? cleanQ.split(/\s+/).filter(Boolean) : [];
        matches.sort(function (a, b) { return window.comparePartySearchMatches(a, b, cleanQ, qToks); });
    }
    var listHtml = '<div style="margin-bottom:8px; font-size:12px; font-weight:bold; color:#475569;">Found ' + matches.length + ' matching parties (tap to view 360°):</div><div style="display:flex; flex-direction:column; gap:6px; max-height:400px; overflow-y:auto;">';
    matches.slice(0, 30).forEach(function (m) {
        var safeCode = encodeURIComponent(m.c || m.n);
        var bText = (m.b > 0) ? ('₹ ' + Number(m.b).toLocaleString('en-IN') + ' ' + (m.d || '')) : 'Clear';
        var bCol = m.d === 'Dr' ? '#dc2626' : '#16a34a';
        listHtml += `
        <div style="padding:10px; border:1px solid #e2e8f0; border-radius:8px; background:#fff; cursor:pointer; display:flex; justify-content:space-between; align-items:center;"
             onclick="window.renderIncomingLookup360Card('${safeCode}')">
          <div>
            <div style="font-weight:bold; font-size:13px; color:#0f172a;">${escHtml(m.n)}</div>
            <div style="font-size:11px; color:#64748b;">${m.ct ? escHtml(m.ct) + ' | ' : ''}Phone: +91${m.p || ''}</div>
          </div>
          <div style="text-align:right;">
            <div style="font-size:11px; font-weight:bold; color:${bCol};">${bText}</div>
            <span style="font-size:10px; color:var(--myntra-pink); font-weight:bold;">View 360° <i class="fas fa-chevron-right"></i></span>
          </div>
        </div>`;
    });
    listHtml += '</div>';
    card.innerHTML = listHtml;
};

// 10. CRM Tab inside Customer Reports Modal (Timeline & Single Read)
window.renderCustomerCRMTab = async function (partyCode, partyName, station, phone, agent) {
    if (!window.hasCRMAccess || !window.hasCRMAccess()) return;
    var area = document.getElementById('custReportContentArea');
    if (!area) return;
    area.innerHTML = '<div style="text-align:center; padding:30px; color:#64748b;"><i class="fas fa-spinner fa-spin"></i> Loading CRM conversation timeline...</div>';

    var rawCode = partyCode || (window._currentReportingCustomer && window._currentReportingCustomer.c) || '';
    try { rawCode = decodeURIComponent(rawCode); } catch (e) { }
    var rawName = partyName || (window._currentReportingCustomer && window._currentReportingCustomer.n) || rawCode;
    try { rawName = decodeURIComponent(rawName); } catch (e) { }
    var stStr = station || (window._currentReportingCustomer && window._currentReportingCustomer.ct) || '';
    try { stStr = decodeURIComponent(stStr); } catch (e) { }
    var phStr = phone || (window._currentReportingCustomer && window._currentReportingCustomer.p) || '';
    var agStr = agent || (window._currentReportingCustomer && window._currentReportingCustomer.ag) || '';
    try { agStr = decodeURIComponent(agStr); } catch (e) { }

    try {
        var custObj = Object.assign({}, window._currentReportingCustomer || {}, {
            c: rawCode,
            n: rawName,
            ct: stStr,
            p: phStr,
            ag: agStr
        });
        var crmData = await (window.fetchPartyCRMLogs ? window.fetchPartyCRMLogs(custObj) : Promise.resolve({ allLogs: [], latestField: null }));
        var recentLogs = crmData.allLogs || [];
        var partyCrm = crmData.latestField || null;

        var lastCallTimeStr = 'Never';
        if (partyCrm && partyCrm.lastCallAt) {
            var rawTime = partyCrm.lastCallAt.timestampValue || partyCrm.lastCallAt.stringValue;
            if (rawTime) lastCallTimeStr = new Date(rawTime).toLocaleDateString('en-IN');
        } else if (recentLogs.length > 0 && recentLogs[0].createdAt) {
            lastCallTimeStr = new Date(recentLogs[0].createdAt).toLocaleDateString('en-IN');
        }

        var lastDispStr = 'No past call';
        if (partyCrm && partyCrm.lastDisposition && partyCrm.lastDisposition.stringValue) {
            lastDispStr = partyCrm.lastDisposition.stringValue;
        } else if (recentLogs.length > 0 && recentLogs[0].disposition) {
            lastDispStr = recentLogs[0].disposition;
        }

        var html = `
        <div style="display:flex; flex-direction:column; gap:10px;">
          
          <!-- CRM Summary Header -->
          <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; padding:10px; display:flex; justify-content:space-between; align-items:center;">
            <div>
              <div style="font-size:11px; color:#64748b;">
                Last Interaction: ${lastCallTimeStr}
              </div>
              <div style="font-size:12px; font-weight:bold; color:#0f172a; margin-top:2px;">
                Status: ${escHtml(lastDispStr)}
              </div>
            </div>
            <button type="button" onclick="window.openPostCallCRMModal({ code: decodeURIComponent('${encodeURIComponent(rawCode)}'), name: decodeURIComponent('${encodeURIComponent(rawName)}'), phone: '${phStr}', station: decodeURIComponent('${encodeURIComponent(stStr)}'), agent: decodeURIComponent('${encodeURIComponent(agStr)}'), balance: (window._currentReportingCustomer && window._currentReportingCustomer.b) || 0, drCr: (window._currentReportingCustomer && window._currentReportingCustomer.d) || '' })"
              style="background:var(--myntra-pink); color:#fff; border:none; padding:7px 12px; border-radius:6px; font-size:11px; font-weight:bold; cursor:pointer; display:inline-flex; align-items:center; gap:5px; box-shadow:0 2px 4px rgba(255,63,108,0.2);">
              <i class="fas fa-plus"></i> Add Call Note
            </button>
          </div>

          <!-- Timeline -->
          <div style="font-size:12px; font-weight:bold; color:#334155; margin-top:4px;">
            Conversation History (${recentLogs.length} interaction${recentLogs.length === 1 ? '' : 's'} recorded)
          </div>`;

        if (recentLogs.length === 0) {
            html += `
            <div style="text-align:center; padding:35px 20px; color:#94a3b8;">
              <i class="fas fa-comment-slash" style="font-size:28px; color:#cbd5e1; margin-bottom:6px;"></i>
              <div>No past CRM notes recorded for this party.</div>
              <div style="font-size:11px; margin-top:2px;">Tap "+ Add Call Note" above to record your first conversation.</div>
            </div>`;
        } else {
            html += '<div style="display:flex; flex-direction:column; gap:8px;">';
            recentLogs.forEach(function (log) {
                var dStr = log.createdAt ? new Date(log.createdAt).toLocaleString('en-IN', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
                html += `
                <div style="border:1px solid #e2e8f0; border-radius:8px; background:#fff; padding:10px;">
                  <div style="display:flex; justify-content:space-between; align-items:center;">
                    <div style="display:flex; align-items:center; gap:6px;">
                      <span style="font-size:11px; font-weight:bold; color:#0f172a; background:#f1f5f9; padding:2px 6px; border-radius:4px;">${escHtml(log.disposition || 'Call')}</span>
                      ${log.promisedAmount > 0 ? `<span style="font-size:11px; font-weight:bold; color:#16a34a; background:#dcfce7; padding:2px 6px; border-radius:4px;">Promise: ₹ ${log.promisedAmount.toLocaleString('en-IN')}</span>` : ''}
                    </div>
                    <span style="font-size:10px; color:#94a3b8;">${dStr}</span>
                  </div>

                  ${log.note ? `<div style="font-size:12px; color:#334155; margin-top:6px; line-height:1.4; background:#f8fafc; padding:6px 8px; border-radius:4px;">${escHtml(log.note)}</div>` : ''}

                  <div style="display:flex; justify-content:space-between; align-items:center; margin-top:6px; font-size:10px; color:#64748b;">
                    <span>Staff: <b>${escHtml(log.staffName || 'Staff')}</b></span>
                    ${log.followUpDate ? `<span style="color:#0284c7; font-weight:600;"><i class="fas fa-calendar-alt"></i> Follow-up: ${log.followUpDate}</span>` : ''}
                  </div>
                </div>`;
            });
            html += '</div>';
        }

        html += '</div>';
        area.innerHTML = html;

    } catch (e) {
        area.innerHTML = '<div style="text-align:center; padding:30px; color:#dc2626;">Error loading CRM history: ' + e.message + '</div>';
    }
};

window.searchAllCRMContacts = function (val, onBgLoaded) {
    var q = String(val || '').trim().toLowerCase().replace(/\./g, '');
    if (q.length < 2) return [];

    var custList = window._compiledCustomersList || [];
    if (custList.length === 0 && typeof window.loadAccountingDirectoryData === 'function' && !window._crmCustBgLoading) {
        window._crmCustBgLoading = true;
        window.loadAccountingDirectoryData(false).then(function () {
            window._crmCustBgLoading = false;
            if (typeof onBgLoaded === 'function') onBgLoaded();
        }).catch(function () { window._crmCustBgLoading = false; });
    }
    var supList = (window._mjData && Array.isArray(window._mjData.suppliers)) ? window._mjData.suppliers : [];
    if (supList.length === 0 && typeof window.loadMillJobWorkData === 'function' && !window._crmMjBgLoading) {
        window._crmMjBgLoading = true;
        window.loadMillJobWorkData(false).then(function () {
            window._crmMjBgLoading = false;
            if (typeof onBgLoaded === 'function') onBgLoaded();
        }).catch(function () { window._crmMjBgLoading = false; });
    }
    var teamList = Array.isArray(window._staffTeamRoster) ? window._staffTeamRoster : [];
    if (teamList.length === 0 && typeof window.fetchErpStaffTeamRoster === 'function' && !window._crmTeamBgLoading) {
        window._crmTeamBgLoading = true;
        window.fetchErpStaffTeamRoster(false).then(function () {
            window._crmTeamBgLoading = false;
            if (typeof onBgLoaded === 'function') onBgLoaded();
        }).catch(function () { window._crmTeamBgLoading = false; });
    }
    var extList = Array.isArray(window._externalContactsCache) ? window._externalContactsCache : [];
    if (!Array.isArray(window._externalContactsCache) && typeof window.fetchExternalContacts === 'function' && !window._crmExtBgLoading) {
        window._crmExtBgLoading = true;
        window.fetchExternalContacts(false).then(function () {
            window._crmExtBgLoading = false;
            if (typeof onBgLoaded === 'function') onBgLoaded();
        }).catch(function () { window._crmExtBgLoading = false; });
    }

    var actor = (typeof window.getStaffActorInfo === 'function') ? window.getStaffActorInfo() : { phone10: '', name: '' };
    var digitsOnly = q.replace(/\D/g, '');
    var tokens = q.split(/\s+/).filter(Boolean);
    var out = [];
    var seenStaff = new Set();

    function extract10s(arr, single) {
        var s = new Set();
        (Array.isArray(arr) ? arr : []).forEach(function (x) {
            var d = String(x || '').replace(/\D/g, '').slice(-10);
            if (d.length === 10) s.add(d);
        });
        if (single) {
            var d2 = String(single).replace(/\D/g, '').slice(-10);
            if (d2.length === 10) s.add(d2);
        }
        return Array.from(s);
    }

    function matchesTokens(searchStr, phones) {
        if (digitsOnly.length >= 2 && phones.some(function (n) { return n.includes(digitsOnly); })) return true;
        return tokens.every(function (t) { return searchStr.includes(t); });
    }

    function scoreNameMatch(nameStr, baseScore) {
        var nm = String(nameStr || '').toLowerCase().replace(/\./g, '').trim();
        var s = Number(baseScore) || 0;
        if (nm === q) s += 120;
        else if (nm.startsWith(q)) s += 60;
        else if (tokens.length > 0 && nm.indexOf(tokens[0]) !== -1) s += 20;
        return s;
    }

    // 1. Staff / Admin / Myself
    var combinedTeam = teamList.slice();
    if (actor.phone10 && actor.phone10.length === 10 && !combinedTeam.some(function (t) { return t.phone10 === actor.phone10; })) {
        combinedTeam.unshift({ phone10: actor.phone10, name: actor.name || 'Myself', role: 'staff' });
    }
    combinedTeam.forEach(function (m) {
        if (!m || !m.phone10 || seenStaff.has(m.phone10)) return;
        seenStaff.add(m.phone10);
        var isSelf = Boolean(actor.phone10 && m.phone10 === actor.phone10);
        var rLbl = isSelf ? 'MYSELF' : String(m.role || 'staff').toUpperCase();
        var sStr = [m.name || '', m.phone10, rLbl, 'staff team myself'].join(' ').toLowerCase();
        if (!matchesTokens(sStr, [m.phone10])) return;
        out.push({
            kind: 'staff',
            badge: rLbl,
            badgeBg: isSelf ? '#fef3c7' : '#ede9fe',
            badgeClr: isSelf ? '#92400e' : '#5b21b6',
            code: m.phone10,
            name: (m.name || ('+91 ' + m.phone10)) + (isSelf ? ' (Myself)' : ''),
            station: '',
            agent: '',
            group: rLbl,
            phone: m.phone10,
            phones: [m.phone10],
            balance: 0,
            drCr: '',
            _score: scoreNameMatch(m.name || '', isSelf ? 8 : 5)
        });
    });

    // 2. All Suppliers (Mill / Job Work / Finish Pur / Grey Pur)
    var supStockMap = (typeof window.getSupplierStockMap === 'function') ? window.getSupplierStockMap() : {};
    supList.forEach(function (s) {
        if (!s || !s.n) return;
        var phs = extract10s(s.ps, s.p);
        var grp = String(s.grp || 'SUPPLIER').toUpperCase();
        var sStr = [s.n, s.c, s.ct || '', s.br || '', grp, 'supplier mill jobwork job work grey finish purchase', phs.join(' ')].join(' ').toLowerCase().replace(/\./g, '');
        if (!matchesTokens(sStr, phs)) return;
        var st = supStockMap[String(s.n || s.c || '').trim().toUpperCase()];
        var hasAct = Boolean((st && st.hasStock) || Number(s.pend || 0) > 0);
        out.push({
            kind: 'supplier',
            badge: 'SUPPLIER · ' + grp,
            badgeBg: grp === 'MILL' ? '#dbeafe' : (grp === 'FINISH PUR' ? '#dcfce7' : (grp === 'GREY PUR' ? '#fef3c7' : '#fae8ff')),
            badgeClr: grp === 'MILL' ? '#1d4ed8' : (grp === 'FINISH PUR' ? '#15803d' : (grp === 'GREY PUR' ? '#92400e' : '#86198f')),
            code: s.c || s.n,
            name: s.n,
            station: s.ct ? (grp + ' • ' + s.ct) : grp,
            agent: s.br || '',
            group: grp,
            phone: phs[0] || '',
            phones: phs,
            balance: 0,
            drCr: '',
            stock: Number(s.pend || 0),
            _score: scoreNameMatch(s.n, hasAct ? 15 : 2)
        });
    });

    // 3. Customers & Agents
    var custMatches = custList.filter(function (c) {
        var phs = extract10s(c.cleanPhones && c.cleanPhones.length ? c.cleanPhones : c.phones, c.p);
        if (digitsOnly.length >= 2 && phs.some(function (n) { return n.includes(digitsOnly); })) return true;
        var searchStr = [c.n, c.c, c.ct, c.st, c.ag, c.g].join(' ').toLowerCase().replace(/\./g, '');
        return tokens.every(function (t) { return searchStr.includes(t); });
    });
    if (custMatches.length > 1 && typeof window.comparePartySearchMatches === 'function') {
        custMatches.sort(function (a, b) { return window.comparePartySearchMatches(a, b, q, tokens); });
    }
    custMatches.slice(0, 25).forEach(function (m) {
        var phs = extract10s(m.cleanPhones && m.cleanPhones.length ? m.cleanPhones : m.phones, m.p);
        var isAg = Boolean(m.role === 'agent' || m.isAgent || m.atype === '12');
        out.push({
            kind: isAg ? 'agent' : 'customer',
            badge: isAg ? 'AGENT' : 'CUSTOMER',
            badgeBg: isAg ? '#dcfce7' : '#f1f5f9',
            badgeClr: isAg ? '#15803d' : '#475569',
            code: String(m.c || m.n || '').trim(),
            name: String(m.n || m.c || '').trim(),
            station: String(m.ct || '').trim(),
            agent: String(m.ag || '').trim(),
            group: isAg ? 'AGENT' : 'CUSTOMER',
            phone: phs[0] || '',
            phones: phs,
            balance: Number(m.b || 0),
            drCr: String(m.d || ''),
            _score: scoreNameMatch(m.n || m.c || '', Number(m.b || 0) > 0 ? 12 : 2)
        });
    });

    // 4. External Vendors / Electricians / Plumbers / Transporters
    extList.forEach(function (v) {
        if (!v || !v.name) return;
        var phs = v.phone ? [v.phone] : [];
        var trd = String(v.trade || 'Vendor').toUpperCase();
        var sStr = [v.name, v.trade, v.site, v.phone, 'vendor external'].join(' ').toLowerCase().replace(/\./g, '');
        if (!matchesTokens(sStr, phs)) return;
        out.push({
            kind: 'vendor',
            badge: '🔧 VENDOR · ' + trd,
            badgeBg: '#ffedd5',
            badgeClr: '#9a3412',
            code: v.id || v.name,
            name: v.name,
            station: v.site || '',
            agent: '',
            group: trd,
            phone: v.phone || '',
            phones: phs,
            balance: 0,
            drCr: '',
            _score: scoreNameMatch(v.name, 8)
        });
    });

    out.sort(function (a, b) {
        return (b._score - a._score) || String(a.name || '').localeCompare(String(b.name || ''));
    });
    return out.slice(0, 60);
};

window.handleCRMQuickSearch = function (val) {
    if (!window.hasCRMAccess || !window.hasCRMAccess()) return;
    var resDiv = document.getElementById('crmHubSearchResults');
    if (!resDiv) return;
    var q = String(val || '').trim();
    if (q.length < 2) {
        resDiv.innerHTML = '';
        resDiv.style.display = 'none';
        return;
    }

    var matches = window.searchAllCRMContacts(q, function () {
        var curVal = (document.getElementById('crmHubSearchInput') || {}).value || '';
        if (curVal === val) window.handleCRMQuickSearch(val);
    });

    if (matches.length === 0) {
        resDiv.innerHTML = '<div style="padding:10px; font-size:12px; color:#94a3b8; text-align:center;">No matching customer, supplier, or staff found</div>';
        resDiv.style.display = 'block';
        return;
    }

    window._crmLastSearchHits = matches;
    var html = '';
    matches.forEach(function (m, idx) {
        var cleanC = String(m.code || m.name || '').trim();
        while (cleanC.includes('%')) {
            try { var nc = decodeURIComponent(cleanC); if (nc === cleanC) break; cleanC = nc; } catch (e) { break; }
        }
        var safeCode = encodeURIComponent(cleanC).replace(/'/g, "%27");
        var safeName = encodeURIComponent(m.name || cleanC).replace(/'/g, "%27");
        var safeCt = encodeURIComponent(m.station || '').replace(/'/g, "%27");
        var safeAg = encodeURIComponent(m.agent || '').replace(/'/g, "%27");
        var phoneDisp = m.phones.length > 0 ? m.phones.map(function (p) { return '+91' + p; }).join(', ') : 'No phone';
        var workBtn = `<button type="button" onclick="event.stopPropagation(); var h=(window._crmLastSearchHits||[])[${idx}]; document.getElementById('crmHubSearchResults').style.display='none'; if(h && typeof window.openAssignWorkModal==='function'){ window.openAssignWorkModal({ refType: h.kind==='supplier' ? h.group.toLowerCase() : (h.kind==='staff' ? 'general' : 'crm'), partyCode: h.code, partyName: h.name, partyPhone: h.phone, partyPhones: h.phones, partyGroup: h.group, assignToPhone: h.kind==='staff' ? h.phone : '' }); }" style="background:#fff1f2; border:1px solid #fecdd3; color:#be185d; padding:3px 7px; border-radius:5px; font-size:10px; font-weight:bold; cursor:pointer; white-space:nowrap;">+ Work</button>`;
        var repBtn = (m.kind !== 'staff')
            ? `<button type="button" onclick="event.stopPropagation(); document.getElementById('crmHubSearchResults').style.display='none'; window.openCRMReportForParty('${safeCode}', '${m.phone}');" style="background:#eff6ff; border:1px solid #bfdbfe; color:#1d4ed8; padding:3px 7px; border-radius:5px; font-size:10px; font-weight:bold; cursor:pointer; white-space:nowrap;">📊</button>`
            : '';
        var waBtn = m.phone
            ? `<button type="button" onclick="event.stopPropagation(); var h=(window._crmLastSearchHits||[])[${idx}]; if(h) window.openCRMWhatsAppFollowUp({ phone: h.phone, partyCode: h.code, partyName: h.name, partyGroup: h.group, balance: h.balance || 0, drCr: h.drCr || '' });" style="background:#25d366; border:none; color:#fff; padding:3px 7px; border-radius:5px; font-size:10.5px; font-weight:bold; cursor:pointer;"><i class="fab fa-whatsapp"></i></button>`
            : '';
        var callBtn = m.phone
            ? `<a href="tel:+91${escHtml(m.phone)}" onclick="event.stopPropagation();" style="background:#f0fdf4; border:1px solid #86efac; color:#166534; padding:3px 7px; border-radius:5px; font-size:10px; font-weight:bold; text-decoration:none;"><i class="fas fa-phone"></i></a>`
            : '';
        var rowClick = (m.kind === 'staff')
            ? `var h=(window._crmLastSearchHits||[])[${idx}]; document.getElementById('crmHubSearchResults').style.display='none'; if(h && typeof window.openAssignWorkModal==='function'){ window.openAssignWorkModal({ refType:'general', assignToPhone: h.phone, partyGroup:'STAFF' }); }`
            : `var h=(window._crmLastSearchHits||[])[${idx}]; document.getElementById('crmHubSearchResults').style.display='none'; if(h) window.openPostCallCRMModal({ code: h.code, name: h.name, phone: h.phone, phones: h.phones, station: h.station, agent: h.agent, partyGroup: h.group, balance: h.balance || 0, drCr: h.drCr || '' });`;

        html += `
        <div style="padding:8px 10px; border-bottom:1px solid #f1f5f9; cursor:pointer; display:flex; justify-content:space-between; align-items:center; gap:8px;"
             onclick="${rowClick}">
          <div style="min-width:0; flex:1;">
            <div style="display:flex; align-items:center; gap:5px; flex-wrap:wrap;">
              <span style="font-weight:bold; font-size:12px; color:#1e293b;">${escHtml(m.name)}</span>
              <span style="font-size:9px; font-weight:800; padding:1px 5px; border-radius:4px; background:${m.badgeBg}; color:${m.badgeClr};">${escHtml(m.badge)}</span>
            </div>
            <div style="font-size:10px; color:#64748b; margin-top:2px; word-break:break-word;">${m.station ? escHtml(m.station) + ' | ' : ''}${escHtml(phoneDisp)}</div>
          </div>
          <div style="display:flex; align-items:center; gap:4px; flex-shrink:0;">
            ${workBtn}${repBtn}${waBtn}${callBtn}
          </div>
        </div>`;
    });
    resDiv.innerHTML = html;
    resDiv.style.display = 'block';
};

window.fetchAllPartyCRMDocs = async function (headers) {
    var allDocs = [];
    var pageToken = '';
    for (var pg = 0; pg < 5; pg++) {
        var url = "https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/PartyCRM?pageSize=200" + (pageToken ? "&pageToken=" + encodeURIComponent(pageToken) : "");
        var res = await (window.fetchWithRetry ? window.fetchWithRetry(url, { headers: headers }, 1) : fetch(url, { headers: headers }));
        if (!res || !res.ok) return pg === 0 ? null : allDocs;
        var data = await res.json();
        if (Array.isArray(data.documents)) allDocs.push.apply(allDocs, data.documents);
        pageToken = data.nextPageToken || '';
        if (!pageToken) break;
    }
    return allDocs;
};

// ==========================================
// 📌 SUPER ADMIN ANDROID HOME SCREEN CRM WIDGET SYNC & DEEP LINKS
// ==========================================
window.syncCrmFollowUpWidget = async function (items) {
    if (!window.isSuperAdmin) return;
    var cm = (window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform()
        && window.Capacitor.Plugins && window.Capacitor.Plugins.CallMonitor) ? window.Capacitor.Plugins.CallMonitor : null;
    if (!cm || typeof cm.updateCrmFollowUpWidget !== 'function') return;

    try {
        var _dNow = new Date();
        var todayStr = _dNow.getFullYear() + '-' + String(_dNow.getMonth() + 1).padStart(2, '0') + '-' + String(_dNow.getDate()).padStart(2, '0');
        var sourceItems = Array.isArray(items) ? items : null;

        if (!sourceItems) {
            if (window._crmWidgetSyncPromise) return window._crmWidgetSyncPromise;
            window._crmWidgetSyncPromise = (async function () {
                var token = (typeof getCachedAuthToken === 'function') ? await getCachedAuthToken(false) : '';
                var headers = token ? { 'Authorization': 'Bearer ' + token } : {};
                var docs = await window.fetchAllPartyCRMDocs(headers);
                if (!docs) return null;
                var list = window._compiledCustomersList || [];
                var parsed = docs.map(function (d) {
                    var f = d.fields || {};
                    var docId = d.name ? d.name.split('/').pop() : '';
                    var cleanCode = String((f.partyCode ? f.partyCode.stringValue : docId) || '').trim();
                    while (cleanCode.includes('%')) {
                        try { var nc = decodeURIComponent(cleanCode); if (nc === cleanCode) break; cleanCode = nc; } catch (e) { break; }
                    }
                    var cleanName = String((f.partyName ? f.partyName.stringValue : '') || '').trim();
                    while (cleanName.includes('%')) {
                        try { var nn = decodeURIComponent(cleanName); if (nn === cleanName) break; cleanName = nn; } catch (e) { break; }
                    }
                    var rawPhone = f.phone ? f.phone.stringValue : '';
                    var cleanPhone10 = String(rawPhone || '').replace(/\D/g, '').slice(-10);
                    var rawStation = f.station ? f.station.stringValue : '';
                    var isPhoneName = !cleanName || cleanName === rawPhone || cleanName === cleanPhone10 || /^\+?\d{10,12}$/.test(cleanName.replace(/[\s-]/g, ''));
                    if ((isPhoneName || !cleanCode || cleanCode === cleanPhone10) && list.length > 0) {
                        var mc = null;
                        if (cleanCode && cleanCode !== cleanPhone10) {
                            var cu = cleanCode.toUpperCase();
                            mc = list.find(function (x) { return String(x.c || '').trim().toUpperCase() === cu || String(x.n || '').trim().toUpperCase() === cu; });
                        }
                        if (!mc && cleanPhone10.length === 10) {
                            mc = list.find(function (x) {
                                var rl = Array.isArray(x.cleanPhones) && x.cleanPhones.length ? x.cleanPhones : (x.p ? [x.p] : []);
                                return rl.some(function (num) { return String(num || '').replace(/\D/g, '').slice(-10) === cleanPhone10; });
                            });
                        }
                        if (mc) {
                            cleanName = mc.n || mc.name || cleanName;
                            cleanCode = mc.c || mc.code || cleanCode;
                            if (!rawStation) rawStation = mc.ct || mc.station || '';
                        }
                    }
                    var recentLogs = [];
                    if (f.recentLogsJson && f.recentLogsJson.stringValue) {
                        try { recentLogs = JSON.parse(f.recentLogsJson.stringValue); } catch (e) { }
                    }
                    var rawFuDate = (f.nextFollowUpDate ? f.nextFollowUpDate.stringValue : '') || (f.followUpDate ? f.followUpDate.stringValue : '') || (recentLogs[0] ? (recentLogs[0].followUpDate || recentLogs[0].nextFollowUpDate || '') : '');
                    if (rawFuDate && /^\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4}/.test(rawFuDate.trim())) {
                        var pp = rawFuDate.trim().split(/[\/\-]/);
                        rawFuDate = pp[2] + '-' + pp[1].padStart(2, '0') + '-' + pp[0].padStart(2, '0');
                    }
                    return {
                        docId: docId,
                        code: cleanCode,
                        name: cleanName || cleanCode || rawPhone,
                        phone: cleanPhone10 || rawPhone,
                        station: rawStation,
                        lastCallAt: f.lastCallAt ? f.lastCallAt.timestampValue : '',
                        lastDisp: f.lastDisposition ? f.lastDisposition.stringValue : '',
                        lastNote: f.lastNote ? f.lastNote.stringValue : '',
                        followUpDate: rawFuDate,
                        promisedAmt: f.promisedAmount ? (f.promisedAmount.doubleValue || f.promisedAmount.integerValue || 0) : 0,
                        status: f.status ? f.status.stringValue : 'pending'
                    };
                }).filter(function (x) { return x.status !== 'done'; });

                var gMap = new Map();
                parsed.forEach(function (fu) {
                    var gk = (fu.phone && fu.phone.length === 10) ? ('p_' + fu.phone) : ('c_' + (fu.code || fu.name).toLowerCase());
                    if (!gMap.has(gk)) {
                        gMap.set(gk, Object.assign({}, fu));
                    } else {
                        var ex = gMap.get(gk);
                        if ((!ex.name || ex.name === ex.phone) && fu.name && fu.name !== fu.phone) ex.name = fu.name;
                        if (!ex.station && fu.station) ex.station = fu.station;
                        if (!ex.code && fu.code) ex.code = fu.code;
                        if (!ex.docId && fu.docId) ex.docId = fu.docId;
                        if (fu.promisedAmt > ex.promisedAmt) ex.promisedAmt = fu.promisedAmt;
                        if (fu.lastCallAt && (!ex.lastCallAt || fu.lastCallAt > ex.lastCallAt)) {
                            ex.lastCallAt = fu.lastCallAt;
                            ex.lastNote = fu.lastNote || ex.lastNote;
                            ex.lastDisp = fu.lastDisp || ex.lastDisp;
                            if (fu.docId) ex.docId = fu.docId;
                            if (fu.followUpDate) ex.followUpDate = fu.followUpDate;
                        } else if (!ex.followUpDate && fu.followUpDate) {
                            ex.followUpDate = fu.followUpDate;
                        }
                    }
                });
                return Array.from(gMap.values());
            })().finally(function () {
                window._crmWidgetSyncPromise = null;
            });
            sourceItems = await window._crmWidgetSyncPromise;
            if (!Array.isArray(sourceItems)) return;
        }

        var normalized = sourceItems.filter(function (fu) {
            return fu && fu.status !== 'done';
        }).map(function (fu) {
            var fuDate = String(fu.followUpDate || '').trim();
            var isOverdue = Boolean(fuDate && fuDate < todayStr);
            var isToday = Boolean(!fuDate || fuDate === todayStr);
            var pCode = String(fu.code || fu.partyCode || fu.name || fu.partyName || '').trim();
            var pDocId = String(fu.docId || (window.sanitizeDocId ? window.sanitizeDocId(pCode) : '')).trim();
            return {
                docId: pDocId,
                partyCode: pCode,
                partyName: String(fu.name || fu.partyName || fu.code || fu.partyCode || '').trim(),
                station: String(fu.station || '').trim(),
                followUpDate: fuDate,
                promisedAmount: Number(fu.promisedAmt !== undefined ? fu.promisedAmt : (fu.promisedAmount || 0)) || 0,
                note: String(fu.lastNote || fu.note || fu.lastDisp || '').trim(),
                isOverdue: isOverdue,
                isToday: isToday
            };
        });

        normalized.sort(function (a, b) {
            var rankA = a.isOverdue ? 0 : (a.isToday ? 1 : 2);
            var rankB = b.isOverdue ? 0 : (b.isToday ? 1 : 2);
            if (rankA !== rankB) return rankA - rankB;
            if (a.followUpDate && b.followUpDate) {
                var cmp = a.followUpDate.localeCompare(b.followUpDate);
                if (cmp !== 0) return cmp;
            } else if (a.followUpDate) {
                return -1;
            } else if (b.followUpDate) {
                return 1;
            }
            return (b.promisedAmount || 0) - (a.promisedAmount || 0);
        });

        var dueCount = normalized.filter(function (x) { return x.isOverdue || x.isToday; }).length;
        await cm.updateCrmFollowUpWidget({
            items: normalized.slice(0, 250),
            dueCount: dueCount
        });
    } catch (e) {
        console.warn("syncCrmFollowUpWidget error:", e);
    }
};

window.pinCrmFollowUpWidgetFromUI = async function () {
    if (!window.isSuperAdmin) return;
    var cm = (window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform()
        && window.Capacitor.Plugins && window.Capacitor.Plugins.CallMonitor) ? window.Capacitor.Plugins.CallMonitor : null;
    if (!cm || typeof cm.pinCrmFollowUpWidget !== 'function') {
        alert("Home Screen widget pinning is only available in the Android app.");
        return;
    }
    try {
        await window.syncCrmFollowUpWidget();
        var res = await cm.pinCrmFollowUpWidget();
        if (!res || !res.supported) {
            alert("Your launcher does not support 1-tap widget pinning. Long-press your Home Screen -> Widgets -> Durga Sarees -> Next CRM Follow-Up.");
        } else if (!res.requested) {
            alert("Could not open the pin dialog. You can add 'Next CRM Follow-Up' from your Home Screen Widgets menu.");
        }
    } catch (e) {
        alert("Could not pin widget: " + (e && e.message ? e.message : e));
    }
};

window.handleNativeCrmTarget = async function (detail) {
    if (!window.isSuperAdmin || !detail || !detail.openTarget) return;
    var cm = (window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform()
        && window.Capacitor.Plugins && window.Capacitor.Plugins.CallMonitor) ? window.Capacitor.Plugins.CallMonitor : null;
    if (cm && typeof cm.consumePendingCrmTarget === 'function') {
        cm.consumePendingCrmTarget().catch(function () { });
    }
    if (detail.openTarget === 'crm_followups') {
        if (typeof window.openUnifiedCustomerHub === 'function') {
            window.openUnifiedCustomerHub('crm');
        }
        if (typeof window.switchCRMHubTab === 'function') {
            window.switchCRMHubTab('followups');
        }
    } else if (detail.openTarget === 'crm_assign') {
        if (typeof window.openUnifiedCustomerHub === 'function') {
            window.openUnifiedCustomerHub('crm');
        }
        if (typeof window.switchCRMHubTab === 'function') {
            window.switchCRMHubTab('followups');
        }
        setTimeout(function () {
            var inp = document.getElementById('crmHubSearchInput');
            var res = document.getElementById('crmHubSearchResults');
            if (inp) {
                inp.placeholder = "🔍 Search & tap a party to assign follow-up / work...";
                inp.focus();
            }
            if (res && (!inp || !inp.value.trim())) {
                res.innerHTML = '<div style="padding:10px; font-size:12px; color:#0284c7; background:#f0f9ff; text-align:center; font-weight:600;">🔍 Type a party name, city, or phone above to assign a follow-up</div>';
                res.style.display = 'block';
            }
        }, 250);
    } else if (detail.openTarget === 'party_report' && detail.partyCode) {
        if ((!window._compiledCustomersList || !window._compiledCustomersList.length) && typeof window.loadAccountingDirectoryData === 'function') {
            try { await window.loadAccountingDirectoryData(false); } catch (e) { }
        }
        if (typeof window.openCustomerReportsModal === 'function') {
            window.openCustomerReportsModal(detail.partyCode, false);
        }
    }
};

window.checkPendingNativeCrmTarget = async function () {
    if (!window.isSuperAdmin) return;
    var cm = (window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform()
        && window.Capacitor.Plugins && window.Capacitor.Plugins.CallMonitor) ? window.Capacitor.Plugins.CallMonitor : null;
    if (!cm || typeof cm.consumePendingCrmTarget !== 'function') return;
    try {
        var res = await cm.consumePendingCrmTarget();
        if (res && res.openTarget) {
            await window.handleNativeCrmTarget(res);
        }
    } catch (e) { }
};

// =====================================================================
// PHASE 1: STAFF WORK ASSIGNMENT & TRACKING MODULE (StaffTasks)
// =====================================================================
window._staffTaskFilter = window._staffTaskFilter || 'open';

window.fetchErpStaffTeamRoster = async function (forceRefresh) {
    if (!forceRefresh && Array.isArray(window._staffTeamRoster) && window._staffTeamRoster.length > 0) {
        return window._staffTeamRoster;
    }
    var map = {};
    function ensure(p10, name, role, teamGroup, forceName) {
        p10 = String(p10 || '').replace(/\D/g, '').slice(-10);
        if (p10.length !== 10) return;
        if (!map[p10]) map[p10] = { phone10: p10, name: '', role: role || 'staff', teamGroup: '' };
        if (name && (forceName || !map[p10].name || map[p10].name === 'Guest' || map[p10].name.indexOf('Super Admin (') === 0)) map[p10].name = name;
        if (teamGroup) map[p10].teamGroup = String(teamGroup).trim().toLowerCase();
        if (role === 'superadmin') map[p10].role = 'superadmin';
        else if (role === 'admin' && map[p10].role !== 'superadmin') map[p10].role = 'admin';
    }
    ensure('9998232380', 'Super Admin (9998)', 'superadmin', 'management');
    ensure('9712277640', 'Super Admin (9712)', 'superadmin', 'management');
    ensure('9328193525', 'Super Admin (9328)', 'superadmin', 'management');
    var roleKeys = [];
    try {
        var token = (typeof getCachedAuthToken === 'function') ? await getCachedAuthToken(false) : '';
        var hdrs = Object.assign({ 'Content-Type': 'application/json' }, token ? { 'Authorization': 'Bearer ' + token } : {});
        var base = 'https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents';
        var [rolesRes, staffDirRes, usersRes] = await Promise.all([
            fetch(base + '/Settings/Roles', { headers: hdrs }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
            fetch(base + '/Settings/StaffDirectory', { headers: hdrs }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
            fetch(base + ':runQuery', { method: 'POST', headers: hdrs, body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'Users' }], limit: 500 } }) }).then(function (r) { return r.ok ? r.json() : []; }).catch(function () { return []; })
        ]);
        if (rolesRes && rolesRes.fields) {
            Object.keys(rolesRes.fields).forEach(function (k) {
                var rv = rolesRes.fields[k] && rolesRes.fields[k].stringValue;
                if (rv === 'superadmin' || rv === 'admin' || rv === 'staff') {
                    ensure(k, '', rv, '');
                    var k10 = String(k || '').replace(/\D/g, '').slice(-10);
                    if (k10.length === 10 && roleKeys.indexOf(k10) === -1) roleKeys.push(k10);
                }
            });
        }
        if (staffDirRes && staffDirRes.fields) {
            Object.keys(staffDirRes.fields).forEach(function (k) {
                var k10 = String(k || '').replace(/\D/g, '').slice(-10);
                if (k10.length !== 10) return;
                var mv = staffDirRes.fields[k] && staffDirRes.fields[k].mapValue && staffDirRes.fields[k].mapValue.fields;
                var sdName = mv && mv.name && mv.name.stringValue ? mv.name.stringValue.trim() : '';
                var sdRole = mv && mv.role && mv.role.stringValue ? mv.role.stringValue.trim().toLowerCase() : '';
                var sdGroup = mv && mv.teamGroup && mv.teamGroup.stringValue ? mv.teamGroup.stringValue.trim().toLowerCase() : '';
                var isLockedOwner = (k10 === '9998232380' || k10 === '9712277640' || k10 === '9328193525');
                if (map[k10] || sdRole === 'superadmin' || sdRole === 'admin' || sdRole === 'staff') {
                    ensure(k10, sdName, isLockedOwner ? 'superadmin' : (sdRole || (map[k10] && map[k10].role) || 'staff'), sdGroup, true);
                    if (sdGroup !== undefined && mv && mv.teamGroup && map[k10]) map[k10].teamGroup = sdGroup;
                }
            });
        }
        (Array.isArray(usersRes) ? usersRes : []).forEach(function (row) {
            if (!row.document || !row.document.fields) return;
            var f = row.document.fields;
            var docId = row.document.name.split('/').pop();
            var rawP = (f.phone && f.phone.stringValue) || docId;
            var p10 = String(rawP).replace(/\D/g, '').slice(-10);
            var isSA = Boolean((f.isSuperAdmin && f.isSuperAdmin.booleanValue) || (f.role && f.role.stringValue === 'superadmin'));
            var isA = isSA || Boolean((f.isAdmin && f.isAdmin.booleanValue) || (f.role && f.role.stringValue === 'admin'));
            var isS = isA || Boolean((f.isStaff && f.isStaff.booleanValue) || (f.role && f.role.stringValue === 'staff'));
            if (isA || isS || map[p10]) {
                var nm = (f.name && f.name.stringValue) || (f.firm && f.firm.stringValue) || '';
                var tg = (f.teamGroup && f.teamGroup.stringValue) || '';
                ensure(p10, nm, isSA ? 'superadmin' : (isA ? 'admin' : 'staff'), tg);
            }
        });
        // Fetch names & departments for any Settings/Roles team member missed by Users limit
        var missingNames = roleKeys.filter(function (k10) { return map[k10] && (!map[k10].name || !map[k10].teamGroup); });
        if (missingNames.length > 0 && missingNames.length <= 30) {
            await Promise.all(missingNames.map(function (k10) {
                return fetch(base + '/Users/' + encodeURIComponent('+91' + k10), { headers: hdrs })
                    .then(function (r) { return r.ok ? r.json() : null; })
                    .then(function (uDoc) {
                        var uf = uDoc && uDoc.fields;
                        var nm = uf && ((uf.name && uf.name.stringValue) || (uf.firm && uf.firm.stringValue));
                        var tg = uf && uf.teamGroup && uf.teamGroup.stringValue;
                        if (nm && map[k10]) map[k10].name = nm;
                        if (tg && map[k10]) map[k10].teamGroup = tg.toLowerCase();
                    }).catch(function () { });
            }));
        }
    } catch (e) { }
    var selfActor = (typeof window.getStaffActorInfo === 'function') ? window.getStaffActorInfo() : { phone10: '', name: '' };
    if (selfActor && selfActor.phone10 && selfActor.phone10.length === 10) {
        var selfRole = window.isSuperAdmin ? 'superadmin' : (window.isAdmin ? 'admin' : 'staff');
        ensure(selfActor.phone10, selfActor.name && selfActor.name !== selfActor.phone10 ? selfActor.name : '', selfRole, '');
    }
    window._staffTeamRoster = Object.values(map).sort(function (a, b) {
        return (a.name || a.phone10).localeCompare(b.name || b.phone10);
    });
    return window._staffTeamRoster;
};

window.getStaffActorInfo = function () {
    var ownProf = {}, cd = {};
    try { ownProf = JSON.parse(localStorage.getItem('dsAdminOwnProfile') || '{}'); } catch (e) { }
    try { cd = JSON.parse(localStorage.getItem('dsCustomerDetails') || '{}'); } catch (e) { }
    var tokPhone = '';
    try { tokPhone = localStorage.getItem('dsUserToken') || ''; } catch (e) { }
    var fbPhone = (window.firebase && firebase.auth && firebase.auth().currentUser && firebase.auth().currentUser.phoneNumber) || '';
    var p10 = String(
        fbPhone ||
        window.loggedInPhone ||
        (typeof activeUser !== 'undefined' ? activeUser : '') ||
        tokPhone ||
        (ownProf && (ownProf.phone || ownProf.mobile)) ||
        ((cd && !cd.onBehalf) ? (cd.phone || cd.mobile) : '') ||
        ''
    ).replace(/\D/g, '').slice(-10);
    var nm = (ownProf && (ownProf.name || ownProf.firm)) || '';
    if (!nm && p10 && Array.isArray(window._staffTeamRoster)) {
        var foundSelf = window._staffTeamRoster.find(function (m) { return m.phone10 === p10; });
        if (foundSelf && foundSelf.name) nm = foundSelf.name;
    }
    if (!nm && cd && !cd.onBehalf) {
        nm = cd.name || cd.firm || '';
    }
    return { phone10: p10, name: nm || p10 || 'Myself' };
};

window._renderWrkPhonesPicker = function (allPhones, lastUsedTop) {
    var box = document.getElementById('wrkPhonesPickerContainer');
    if (!box) return;
    if (!Array.isArray(allPhones) || allPhones.length === 0) {
        box.innerHTML = '';
        box.style.display = 'none';
        return;
    }
    box.style.display = 'block';
    box.innerHTML = ''
        + '    <div style="border:1px solid #e2e8f0; border-radius:8px; padding:7px 9px; background:#f8fafc;">'
        + '      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:5px;">'
        + '        <span style="font-weight:600; color:#334155; font-size:11.5px;">Supplier / Party Numbers (' + allPhones.length + ')</span>'
        + '        <label style="display:inline-flex; align-items:center; gap:4px; font-size:11px; font-weight:bold; color:#0369a1; cursor:pointer;">'
        + '          <input type="checkbox" id="wrkSelectAllPhonesChk" onchange="document.querySelectorAll(\'.wrkPhoneChk\').forEach(function(c){c.checked=this.checked;}.bind(this))"> Tick All'
        + '        </label>'
        + '      </div>'
        + '      <div style="display:flex; flex-wrap:wrap; gap:5px;">'
        + allPhones.map(function (ph, idx) {
            var isLast = (ph === lastUsedTop);
            var isChecked = isLast || (!lastUsedTop && idx === 0);
            return '<label style="display:inline-flex; align-items:center; gap:4px; padding:3px 7px; border-radius:6px; border:1px solid ' + (isLast ? '#86efac' : '#cbd5e1') + '; background:' + (isLast ? '#f0fdf4' : '#fff') + '; font-size:11px; cursor:pointer;">'
                + '<input type="checkbox" class="wrkPhoneChk" value="' + ph + '" ' + (isChecked ? 'checked' : '') + '>'
                + '<b>' + ph + '</b>'
                + (isLast ? '<span style="font-size:9px; background:#16a34a; color:#fff; padding:0 4px; border-radius:3px;">Last Used</span>' : '')
                + '</label>';
        }).join('')
        + '      </div>'
        + '    </div>';
};

window._handleWrkContactSearch = function (val) {
    var resEl = document.getElementById('wrkContactSearchResults');
    if (!resEl) return;
    var q = String(val || '').trim();
    if (q.length < 2) {
        resEl.innerHTML = '';
        resEl.style.display = 'none';
        return;
    }
    var hits = window.searchAllCRMContacts(q, function () {
        var inp = document.getElementById('wrkContactSearchInput');
        if (inp && inp.value === val) window._handleWrkContactSearch(val);
    });
    window._wrkContactHits = hits;
    if (hits.length === 0) {
        resEl.innerHTML = '<div style="padding:8px; font-size:11px; color:#94a3b8; text-align:center;">No matching contact found</div>';
        resEl.style.display = 'block';
        return;
    }
    resEl.innerHTML = hits.map(function (h, i) {
        var phTxt = h.phones.length > 0 ? h.phones.join(', ') : 'No phone';
        return '<div onclick="window._pickWrkContact(' + i + ')" style="padding:6px 8px; border-bottom:1px solid #f1f5f9; cursor:pointer;">'
            + '<div style="display:flex; align-items:center; gap:5px; flex-wrap:wrap;">'
            + '  <span style="font-weight:700; font-size:11.5px; color:#0f172a;">' + escHtml(h.name) + '</span>'
            + '  <span style="font-size:8.5px; font-weight:800; padding:1px 5px; border-radius:4px; background:' + h.badgeBg + '; color:' + h.badgeClr + ';">' + escHtml(h.badge) + '</span>'
            + '</div>'
            + '<div style="font-size:10px; color:#64748b;">' + (h.station ? escHtml(h.station) + ' • ' : '') + escHtml(phTxt) + '</div>'
            + '</div>';
    }).join('');
    resEl.style.display = 'block';
};

window._pickWrkContact = function (idx) {
    var h = (window._wrkContactHits || [])[idx];
    var resEl = document.getElementById('wrkContactSearchResults');
    if (resEl) resEl.style.display = 'none';
    if (!h) return;
    window._pendingWorkPrefill = Object.assign({}, window._pendingWorkPrefill || {}, {
        partyCode: h.code,
        partyName: h.name,
        partyPhone: h.phone,
        partyPhones: h.phones,
        partyGroup: h.group
    });
    var nameInp = document.getElementById('wrkPartyNameInput');
    if (nameInp) nameInp.value = h.name;
    var srchInp = document.getElementById('wrkContactSearchInput');
    if (srchInp) srchInp.value = h.name;
    if (h.kind === 'staff' && h.phone) {
        var sel = document.getElementById('wrkAssignToSelect');
        if (sel) {
            for (var i = 0; i < sel.options.length; i++) {
                if (sel.options[i].value.indexOf(h.phone + '|') === 0) {
                    sel.selectedIndex = i;
                    break;
                }
            }
        }
    }
    var pKey = String(h.code || h.name || '').trim().toUpperCase();
    var lastList = (typeof window.getPartyLastUsedPhones === 'function' && pKey) ? window.getPartyLastUsedPhones(pKey) : [];
    var phones = (h.phones || []).slice().sort(function (a, b) {
        var ia = lastList.indexOf(a), ib = lastList.indexOf(b);
        if (ia !== -1 && ib !== -1) return ia - ib;
        if (ia !== -1) return -1;
        if (ib !== -1) return 1;
        return 0;
    });
    window._renderWrkPhonesPicker(phones, lastList[0] || '');
};

window.openAssignWorkModal = function (prefill) {
    if (!window.hasCRMAccess || !window.hasCRMAccess()) return;
    return window.openPostCallCRMModal(Object.assign({}, prefill || {}, { isWorkMode: true }));
};

window.clearCompletedStaffTasks = async function () {
    var doneIds = Array.isArray(window._doneStaffTaskIds) ? window._doneStaffTaskIds.slice() : [];
    if (doneIds.length === 0) {
        alert('No completed tasks to clear.');
        return;
    }
    if (!confirm('Clear all ' + doneIds.length + ' completed work task(s) from the Done list?')) return;
    try {
        var token = (typeof getCachedAuthToken === 'function') ? await getCachedAuthToken(false) : '';
        var hdrs = token ? { 'Authorization': 'Bearer ' + token } : {};
        await Promise.all(doneIds.map(function (tid) {
            return fetch('https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/StaffTasks/' + encodeURIComponent(tid), {
                method: 'DELETE',
                headers: hdrs
            }).catch(function () { return null; });
        }));
        await window.loadStaffWorkTasks();
    } catch (e) {
        alert('Failed to clear tasks: ' + e.message);
    }
};

window.updateStaffWorkTask = async function (taskId, patchObj) {
    var nowIso = new Date().toISOString();
    var actor = (typeof window.getStaffActorInfo === 'function') ? window.getStaffActorInfo() : { phone10: '', name: 'Staff' };
    var nextPatch = Object.assign({}, patchObj || {});
    nextPatch.lastUpdatedByPhone = actor.phone10 || '';
    nextPatch.lastUpdatedByName = actor.name || 'Staff';
    var curTask = (window._crmLoadedTasksById && window._crmLoadedTasksById[taskId]) || null;
    if (nextPatch.status === 'done') {
        nextPatch.completedByPhone = actor.phone10 || '';
        nextPatch.completedByName = actor.name || '';
        nextPatch.completedAt = nowIso;
    } else if (nextPatch.status === 'in_progress' && curTask && (!curTask.assignedToPhone || curTask.assignedToPhone === 'POOL' || String(curTask.assignedToPhone).indexOf('GROUP:') === 0)) {
        if (actor.phone10 && actor.phone10.length === 10) {
            nextPatch.assignedToPhone = actor.phone10;
            nextPatch.assignedToPhones = actor.phone10;
            nextPatch.assignedToName = actor.name || actor.phone10;
            nextPatch.assignedGroup = '';
            nextPatch.assignedGroups = '';
        }
    }
    try {
        var curLog = (curTask && Array.isArray(curTask.activityLog)) ? curTask.activityLog.slice() : [];
        var actDesc = nextPatch.status ? ('status -> ' + nextPatch.status) : 'updated';
        if (nextPatch.delayReason) actDesc += ' (' + nextPatch.delayReason + ')';
        if (nextPatch.completionNote) actDesc += ' (' + nextPatch.completionNote + ')';
        if (nextPatch.assignedToName && nextPatch.status === 'in_progress') actDesc = 'claimed & working -> ' + nextPatch.assignedToName;
        else if (nextPatch.assignedToName) actDesc = 'reassigned -> ' + nextPatch.assignedToName;
        curLog.push({ ts: nowIso, by: actor.name || 'Staff', action: actDesc });
        if (curLog.length > 30) curLog = curLog.slice(-30);
        nextPatch.activityLogJson = JSON.stringify(curLog);
    } catch (e) { }

    var fields = { updatedAt: { timestampValue: nowIso } };
    var mask = ['updatedAt'];
    Object.keys(nextPatch).forEach(function (k) {
        if (k === 'missedCount') {
            fields[k] = { integerValue: String(parseInt(nextPatch[k], 10) || 0) };
        } else {
            fields[k] = { stringValue: String(nextPatch[k] !== undefined ? nextPatch[k] : '') };
        }
        mask.push(k);
    });
    var token = (typeof getCachedAuthToken === 'function') ? await getCachedAuthToken(false) : '';
    var qs = mask.map(function (m) { return 'updateMask.fieldPaths=' + encodeURIComponent(m); }).join('&');
    var url = 'https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/StaffTasks/' + encodeURIComponent(taskId) + '?' + qs;
    var res = await fetch(url, {
        method: 'PATCH',
        headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { 'Authorization': 'Bearer ' + token } : {}),
        body: JSON.stringify({ fields: fields })
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);

    var linkDocId = (curTask && (curTask.linkedPartyDocId || ((curTask.partyCode || curTask.partyName) && (window.sanitizeDocId ? window.sanitizeDocId(curTask.partyCode || curTask.partyName) : '')))) || '';
    if (linkDocId && (nextPatch.status === 'done' || nextPatch.dueDate)) {
        var crmFields = { updatedAt: { timestampValue: nowIso } };
        var crmMask = ['updatedAt'];
        if (nextPatch.status === 'done') {
            crmFields.status = { stringValue: 'done' };
            crmMask.push('status');
        }
        if (nextPatch.dueDate) {
            crmFields.nextFollowUpDate = { stringValue: String(nextPatch.dueDate) };
            crmMask.push('nextFollowUpDate');
        }
        var crmQs = 'currentDocument.exists=true&' + crmMask.map(function (m) { return 'updateMask.fieldPaths=' + encodeURIComponent(m); }).join('&');
        fetch('https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/PartyCRM/' + encodeURIComponent(linkDocId) + '?' + crmQs, {
            method: 'PATCH',
            headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { 'Authorization': 'Bearer ' + token } : {}),
            body: JSON.stringify({ fields: crmFields })
        }).catch(function () { });
    }
    await window.loadStaffWorkTasks();
    if (typeof window.refreshTeamPendingBadge === 'function') window.refreshTeamPendingBadge();
};

window.promptDelayStaffTask = async function (taskId, curDue) {
    var reason = prompt('Enter Delay Reason (why incomplete / postponed):', '');
    if (reason === null) return;
    if (!reason.trim()) { alert('Delay reason is required.'); return; }
    var nextDt = prompt('New Target Date (YYYY-MM-DD, leave blank to keep ' + (curDue || 'same') + '):', curDue || '');
    var curTask = (window._crmLoadedTasksById && window._crmLoadedTasksById[taskId]) || null;
    var nextMissed = ((curTask && curTask.missedCount) ? (parseInt(curTask.missedCount, 10) || 0) : 0) + 1;
    var patch = { status: 'delayed', delayReason: reason.trim(), missedCount: nextMissed };
    if (nextDt && /^\d{4}-\d{2}-\d{2}$/.test(nextDt.trim())) patch.dueDate = nextDt.trim();
    await window.updateStaffWorkTask(taskId, patch);
};

window.reassignStaffTask = async function (taskId) {
    var roster = await window.fetchErpStaffTeamRoster();
    var actor = window.getStaffActorInfo();
    var selfOpt = (actor.phone10 && actor.phone10.length === 10) ? ('\nM. ⭐ Myself (' + (actor.name || actor.phone10) + ')') : '';
    var msg = 'Assign to (M=Myself, G1=Accounts, G2=Sales, G3=Dispatch, G4=Management, G5=Maintenance, index, or 10-digit):\n0. POOL (Anyone)' + selfOpt + '\nG1. 🏢 Group: Accounts\nG2. 🏢 Group: Sales\nG3. 🏢 Group: Dispatch\nG4. 🏢 Group: Management\nG5. 🔧 Group: Maintenance\n' + roster.map(function (m, i) { return (i + 1) + '. ' + (m.name || m.phone10) + ' (' + m.phone10 + ')'; }).join('\n');
    var pick = prompt(msg, actor.phone10 ? 'M' : '1');
    if (pick === null) return;
    var trimmed = String(pick).trim().toUpperCase();
    var n = parseInt(trimmed, 10);
    var p = 'POOL', nm = 'Anyone', grp = '', grpPhones = '';
    var gMap = { G1: ['accounts', 'Accounts Team'], G2: ['sales', 'Sales Team'], G3: ['dispatch', 'Dispatch Team'], G4: ['management', 'Management Team'], G5: ['maintenance', 'Maintenance Team'] };
    if (gMap[trimmed]) {
        grp = gMap[trimmed][0];
        p = 'GROUP:' + grp;
        nm = gMap[trimmed][1];
        grpPhones = roster.filter(function (m) { return String(m.teamGroup || '').toLowerCase() === grp; }).map(function (m) { return m.phone10; }).join(',');
    } else if (trimmed === 'M' && actor.phone10 && actor.phone10.length === 10) {
        p = actor.phone10;
        nm = actor.name || actor.phone10;
    } else if (!isNaN(n) && n >= 1 && n <= roster.length) {
        p = roster[n - 1].phone10;
        nm = roster[n - 1].name || p;
    } else if (/^\d{10}$/.test(pick.replace(/\D/g, ''))) {
        p = pick.replace(/\D/g, '').slice(-10);
        var f = roster.find(function (x) { return x.phone10 === p; });
        nm = (f && f.name) ? f.name : p;
    }
    await window.updateStaffWorkTask(taskId, { assignedToPhone: p, assignedToName: nm, assignedGroup: grp, assignedGroups: grp, assignedToPhones: grpPhones, status: 'pending' });
};

window._openTaskWhatsApp = function (taskId, isThird) {
    var t = (window._crmLoadedTasksById || {})[taskId];
    if (!t || typeof window.openCRMWhatsAppFollowUp !== 'function') return;
    if (isThird) {
        var tpPh = String(t.thirdPartyPhone || '').replace(/\D/g, '').slice(-10);
        var isTpV = /vendor|electrician|plumber|maintenance|contractor|transport/i.test(String(t.thirdPartyKind || ''));
        window.openCRMWhatsAppFollowUp({ phone: tpPh, partyCode: t.thirdPartyCode || t.thirdPartyName || '', partyName: t.thirdPartyName || '', partyGroup: t.thirdPartyKind || '', isVendorJob: isTpV, thirdPartyName: t.partyName || '', refPartyName: t.partyName || '', refType: t.refType || '', refId: t.refId || '', refSummary: t.refSummary || '', heading: t.title || '', disposition: t.disposition || '', followUpMsg: t.followUpMsg || '', dueDate: t.dueDate || '' });
        return;
    }
    var phArr = (t.partyPhones || t.partyPhone || '').split(',').map(function (x) { return x.replace(/\D/g, '').slice(-10); }).filter(function (x) { return x.length === 10; });
    var isPriV = /vendor|electrician|plumber|maintenance|contractor|transport/i.test(String(t.partyGroup || ''));
    window.openCRMWhatsAppFollowUp({ phone: phArr[0] || '', partyCode: t.partyCode || t.partyName || '', partyName: t.partyName || '', partyGroup: t.partyGroup || '', isVendorJob: isPriV, thirdPartyName: t.thirdPartyName || t.refPartyName || '', refPartyName: t.refPartyName || t.thirdPartyName || '', refType: t.refType || '', refId: t.refId || '', refSummary: t.refSummary || '', heading: t.title || '', disposition: t.disposition || '', followUpMsg: t.followUpMsg || '', dueDate: t.dueDate || '' });
};

window._callTaskPartyPhone = function (taskId, ph) {
    var t = (window._crmLoadedTasksById || {})[taskId];
    if (t && window.recordPartyLastUsedPhones) {
        window.recordPartyLastUsedPhones(t.partyCode || t.partyName || '', [ph]);
    }
};

window._sendScheduledWaNow = async function (schedId) {
    var item = (window._scheduledWaById || {})[schedId];
    if (!item || !item.phone10) return;
    window.open('https://wa.me/91' + encodeURIComponent(item.phone10) + '?text=' + encodeURIComponent(item.message || ''), '_blank');
    try {
        var token = (typeof getCachedAuthToken === 'function') ? await getCachedAuthToken(false) : '';
        var url = 'https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/ScheduledWhatsApp/' + encodeURIComponent(schedId) + '?updateMask.fieldPaths=status&updateMask.fieldPaths=sentAt';
        await fetch(url, {
            method: 'PATCH',
            headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { 'Authorization': 'Bearer ' + token } : {}),
            body: JSON.stringify({ fields: { status: { stringValue: 'sent' }, sentAt: { timestampValue: new Date().toISOString() } } })
        });
    } catch (e) { }
    if (window.loadStaffWorkTasks) window.loadStaffWorkTasks();
};

window._sendScheduledWaVia11za = async function (schedId) {
    if (!window.isSuperAdmin) return alert('Only Super Admin can send 11za templates.');
    var item = (window._scheduledWaById || {})[schedId];
    if (!item || !item.phone10) return;
    var cfg = (typeof window.get11zaConfig === 'function') ? await window.get11zaConfig() : null;
    if (!cfg || !cfg.authToken) return alert('11za configuration/token not found.');
    var tpl = (item.templateName || cfg.templateName || '').trim();
    if (!tpl) return alert('Template name is required for 11za send.');
    try {
        var payload = {
            authToken: cfg.authToken,
            sendto: '91' + item.phone10,
            originWebsite: cfg.originWebsite,
            templateName: tpl,
            language: 'en',
            data: [String(item.partyName || 'Customer').slice(0, 60), String(item.message || '').slice(0, 900)]
        };
        var res = await fetch('https://api.11za.in/apis/template/sendTemplate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        var txt = await res.text().catch(function () { return ''; });
        if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + txt.slice(0, 120));
        var token = (typeof getCachedAuthToken === 'function') ? await getCachedAuthToken(false) : '';
        var url = 'https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/ScheduledWhatsApp/' + encodeURIComponent(schedId) + '?updateMask.fieldPaths=status&updateMask.fieldPaths=sentAt';
        await fetch(url, {
            method: 'PATCH',
            headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { 'Authorization': 'Bearer ' + token } : {}),
            body: JSON.stringify({ fields: { status: { stringValue: 'sent' }, sentAt: { timestampValue: new Date().toISOString() } } })
        });
        if (window.loadStaffWorkTasks) window.loadStaffWorkTasks();
    } catch (e) {
        alert('11za send failed: ' + e.message);
    }
};

window._cancelScheduledWa = async function (schedId) {
    if (!schedId) return;
    try {
        var token = (typeof getCachedAuthToken === 'function') ? await getCachedAuthToken(false) : '';
        var url = 'https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/ScheduledWhatsApp/' + encodeURIComponent(schedId) + '?updateMask.fieldPaths=status';
        await fetch(url, {
            method: 'PATCH',
            headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { 'Authorization': 'Bearer ' + token } : {}),
            body: JSON.stringify({ fields: { status: { stringValue: 'cancelled' } } })
        });
    } catch (e) { }
    if (window.loadStaffWorkTasks) window.loadStaffWorkTasks();
};

window.loadStaffWorkTasks = async function () {
    var area = document.getElementById('crmHubContentArea');
    if (!area || !window.hasCRMAccess || !window.hasCRMAccess()) return;
    area.innerHTML = '<div style="text-align:center; padding:25px; color:#64748b;"><i class="fas fa-spinner fa-spin"></i> Loading Staff Tasks...</div>';
    try {
        var token = (typeof getCachedAuthToken === 'function') ? await getCachedAuthToken(false) : '';
        var hdrs = Object.assign({ 'Content-Type': 'application/json' }, token ? { 'Authorization': 'Bearer ' + token } : {});
        var url = 'https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents:runQuery';
        var [res, schedRes, roster] = await Promise.all([
            fetch(url, {
                method: 'POST',
                headers: hdrs,
                body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'StaffTasks' }], orderBy: [{ field: { fieldPath: 'updatedAt' }, direction: 'DESCENDING' }], limit: 200 } })
            }),
            fetch(url, {
                method: 'POST',
                headers: hdrs,
                body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'ScheduledWhatsApp' }], limit: 100 } })
            }).catch(function () { return null; }),
            window.fetchErpStaffTeamRoster(false).catch(function () { return []; })
        ]);
        var rows = res.ok ? await res.json() : [];
        var schedRows = (schedRes && schedRes.ok) ? await schedRes.json() : [];
        var list = [];
        function sv(f, k) { return (f && f[k] && f[k].stringValue) ? f[k].stringValue : ''; }
        function iv(f, k) {
            if (!f || !f[k]) return 0;
            if (f[k].integerValue !== undefined) return parseInt(f[k].integerValue, 10) || 0;
            if (f[k].doubleValue !== undefined) return Number(f[k].doubleValue) || 0;
            return parseInt(f[k].stringValue || '0', 10) || 0;
        }
        var schedList = [];
        (Array.isArray(schedRows) ? schedRows : []).forEach(function (sr) {
            if (!sr.document || !sr.document.fields) return;
            var sf = sr.document.fields;
            if (sv(sf, 'status') !== 'scheduled') return;
            schedList.push({
                id: sv(sf, 'id') || sr.document.name.split('/').pop(),
                partyName: sv(sf, 'partyName'),
                phone10: sv(sf, 'phone10'),
                message: sv(sf, 'message'),
                templateName: sv(sf, 'templateName'),
                sendAtIso: sv(sf, 'sendAtIso'),
                sendAtMs: iv(sf, 'sendAtMs')
            });
        });
        schedList.sort(function (a, b) { return (a.sendAtMs || 0) - (b.sendAtMs || 0); });
        window._scheduledWaList = schedList;
        window._scheduledWaById = {};
        schedList.forEach(function (si) { window._scheduledWaById[si.id] = si; });
        (Array.isArray(rows) ? rows : []).forEach(function (r) {
            if (!r.document || !r.document.fields) return;
            var f = r.document.fields;
            var actLog = [];
            try { actLog = JSON.parse(sv(f, 'activityLogJson') || '[]'); } catch (e) { actLog = []; }
            var repArr = [];
            try { repArr = JSON.parse(sv(f, 'repliesJson') || '[]'); } catch (e) { repArr = []; }
            list.push({
                id: sv(f, 'id') || r.document.name.split('/').pop(),
                title: sv(f, 'title'), description: sv(f, 'description'), status: sv(f, 'status') || 'pending', priority: sv(f, 'priority') || 'Normal',
                dueDate: sv(f, 'dueDate'), assignedByPhone: sv(f, 'assignedByPhone'), assignedByName: sv(f, 'assignedByName'),
                assignedToPhone: sv(f, 'assignedToPhone'), assignedToName: sv(f, 'assignedToName'),
                assignedGroup: sv(f, 'assignedGroup').toLowerCase(),
                assignedGroups: sv(f, 'assignedGroups').toLowerCase(),
                assignedToPhones: sv(f, 'assignedToPhones'),
                refType: sv(f, 'refType'), refId: sv(f, 'refId'), partyCode: sv(f, 'partyCode'),
                partyName: sv(f, 'partyName'), partyPhone: sv(f, 'partyPhone'), partyPhones: sv(f, 'partyPhones'), partyGroup: sv(f, 'partyGroup'),
                refPartyCode: sv(f, 'refPartyCode'), refPartyName: sv(f, 'refPartyName'),
                thirdPartyCode: sv(f, 'thirdPartyCode'), thirdPartyName: sv(f, 'thirdPartyName'),
                thirdPartyPhone: sv(f, 'thirdPartyPhone'), thirdPartyKind: sv(f, 'thirdPartyKind'),
                linkedPartyDocId: sv(f, 'linkedPartyDocId'),
                refSummary: sv(f, 'refSummary'), disposition: sv(f, 'disposition'),
                followUpMsg: sv(f, 'followUpMsg'), teamNote: sv(f, 'teamNote'),
                completionNote: sv(f, 'completionNote'),
                completedByName: sv(f, 'completedByName'), completedAt: sv(f, 'completedAt'),
                delayReason: sv(f, 'delayReason'), missedCount: iv(f, 'missedCount'),
                createdAt: (f.createdAt && f.createdAt.timestampValue) ? f.createdAt.timestampValue : '',
                replies: Array.isArray(repArr) ? repArr : [],
                activityLog: Array.isArray(actLog) ? actLog : []
            });
        });

        var actor = window.getStaffActorInfo();
        var actorEntry = (roster || []).find(function (m) { return m.phone10 === actor.phone10; }) || null;
        var actorDept = actorEntry ? String(actorEntry.teamGroup || '').toLowerCase() : '';
        var flt = window._staffTaskFilter || 'open';
        var deptFlt = window._staffTaskDeptFilter || 'all';
        var todayIso = new Date().toISOString().slice(0, 10);

        function isMine(t) {
            if (typeof window._countTaskIsMine === 'function') return window._countTaskIsMine(t, actor.phone10, actorDept);
            if (t.assignedToPhone === actor.phone10 || t.assignedToPhone === 'POOL') return true;
            if (t.assignedGroup && actorDept && t.assignedGroup === actorDept) return true;
            if (t.assignedToPhones && actor.phone10 && t.assignedToPhones.split(',').indexOf(actor.phone10) !== -1) return true;
            return false;
        }

        var shown = list.filter(function (t) {
            if (deptFlt !== 'all') {
                var grpList = [];
                if (t.assignedGroup) grpList.push(t.assignedGroup);
                if (t.assignedGroups) String(t.assignedGroups).split(',').forEach(function (g) { var c = g.trim().toLowerCase(); if (c) grpList.push(c); });
                if (grpList.indexOf(deptFlt) === -1) return false;
            }
            if (flt === 'open') return t.status !== 'done';
            if (flt === 'mine') return t.status !== 'done' && isMine(t);
            if (flt === 'byme') return t.assignedByPhone === actor.phone10;
            if (flt === 'waiting') return t.status === 'waiting_party';
            if (flt === 'delayed') return t.status === 'delayed';
            if (flt === 'done') return t.status === 'done';
            return true;
        });

        var chipBtn = function (k, lbl, cnt) {
            var act = flt === k;
            return '<button type="button" onclick="window._staffTaskFilter=\'' + k + '\'; window.loadStaffWorkTasks()" style="padding:4px 8px; border-radius:12px; font-size:10.5px; font-weight:bold; cursor:pointer; border:1px solid ' + (act ? 'var(--myntra-pink)' : '#cbd5e1') + '; background:' + (act ? '#fff1f2' : '#fff') + '; color:' + (act ? 'var(--myntra-pink)' : '#475569') + ';">' + lbl + ' (' + cnt + ')</button>';
        };
        var deptChip = function (k, lbl) {
            var act = deptFlt === k;
            return '<button type="button" onclick="window._staffTaskDeptFilter=\'' + k + '\'; window.loadStaffWorkTasks()" style="padding:2px 7px; border-radius:10px; font-size:9.5px; font-weight:700; cursor:pointer; border:1px solid ' + (act ? '#1d4ed8' : '#e2e8f0') + '; background:' + (act ? '#dbeafe' : '#f8fafc') + '; color:' + (act ? '#1d4ed8' : '#64748b') + ';">' + lbl + '</button>';
        };
        var openCnt = list.filter(function (t) { return t.status !== 'done'; }).length;
        var mineCnt = list.filter(function (t) { return t.status !== 'done' && isMine(t); }).length;
        if (typeof window._updateFabCrmBadgeCount === 'function') window._updateFabCrmBadgeCount(mineCnt);
        var waitCnt = list.filter(function (t) { return t.status === 'waiting_party'; }).length;
        var delCnt = list.filter(function (t) { return t.status === 'delayed'; }).length;
        var doneTasks = list.filter(function (t) { return t.status === 'done'; });
        var doneCnt = doneTasks.length;
        window._doneStaffTaskIds = doneTasks.map(function (t) { return t.id; });
        window._crmLoadedTasksById = {};
        list.forEach(function (t) { window._crmLoadedTasksById[t.id] = t; });

        var cards = shown.map(function (t) {
            var stColor = t.status === 'done' ? '#16a34a' : (t.status === 'delayed' ? '#dc2626' : (t.status === 'waiting_party' ? '#0d9488' : (t.status === 'in_progress' ? '#0284c7' : '#d97706')));
            var stBg = t.status === 'done' ? '#dcfce7' : (t.status === 'delayed' ? '#fee2e2' : (t.status === 'waiting_party' ? '#ccfbf1' : (t.status === 'in_progress' ? '#e0f2fe' : '#fef3c7')));
            var stLabel = t.status === 'waiting_party' ? 'WAITING PARTY' : t.status.toUpperCase();
            var phArr = (t.partyPhones || t.partyPhone || '').split(',').map(function (x) { return x.replace(/\D/g, '').slice(-10); }).filter(function (x) { return x.length === 10; });
            var firstPh = phArr[0] || '';
            var tpPh10 = String(t.thirdPartyPhone || '').replace(/\D/g, '').slice(-10);
            var slaHtml = '';
            if (t.status !== 'done' && t.dueDate && !(t.status === 'waiting_party' && t.dueDate > todayIso)) {
                if (t.dueDate < todayIso) {
                    var odDays = Math.max(1, Math.floor((new Date(todayIso).getTime() - new Date(t.dueDate).getTime()) / 86400000));
                    slaHtml = '<span style="font-size:9px; font-weight:800; color:#dc2626; background:#fee2e2; padding:1px 5px; border-radius:4px;">OVERDUE ' + odDays + 'd</span>';
                } else if (t.dueDate === todayIso) {
                    slaHtml = '<span style="font-size:9px; font-weight:800; color:#b45309; background:#fef3c7; padding:1px 5px; border-radius:4px;">DUE TODAY</span>';
                }
            }
            var missedBadgeHtml = t.missedCount >= 1
                ? '<span style="font-size:9px; font-weight:800; color:#991b1b; background:#fecaca; padding:1px 5px; border-radius:4px;">Missed ' + t.missedCount + '×</span>'
                : '';
            var cardGroups = [];
            String((t.assignedGroups || '') + ',' + (t.assignedGroup || '')).split(',').forEach(function (g) {
                var cleanG = g.trim().toLowerCase();
                if (cleanG && cardGroups.indexOf(cleanG) === -1) cardGroups.push(cleanG);
            });
            var deptBadgeHtml = cardGroups.map(function (cg) {
                return '<span style="font-size:9px; font-weight:800; color:#1d4ed8; background:#dbeafe; padding:1px 5px; border-radius:4px;">🏢 ' + escHtml(cg.toUpperCase()) + '</span>';
            }).join('');
            var lastReply = (t.replies && t.replies.length > 0) ? t.replies[t.replies.length - 1] : null;
            var isPriVendor = /vendor|electrician|plumber|maintenance|contractor|transport/i.test(String(t.partyGroup || ''));
            var isTpVendor = /vendor|electrician|plumber|maintenance|contractor|transport/i.test(String(t.thirdPartyKind || ''));
            var dualPartyTxt = t.partyName
                ? (t.thirdPartyName ? (t.partyName + ' ↔ ' + t.thirdPartyName + (t.thirdPartyKind ? (' [' + t.thirdPartyKind + ']') : '')) : t.partyName)
                : (t.thirdPartyName ? ('3rd Party: ' + t.thirdPartyName) : '');
            var timelineRows = [];
            (t.replies || []).forEach(function (rp) {
                if (!rp || !rp.text) return;
                timelineRows.push({ ts: String(rp.ts || ''), html: '<span style="color:#0f766e;font-weight:700;">🗣️ ' + escHtml(rp.who || 'Party') + '</span>: ' + escHtml(rp.text) });
            });
            (t.activityLog || []).forEach(function (lg) {
                if (!lg || !lg.action) return;
                timelineRows.push({ ts: String(lg.ts || ''), html: '<span style="color:#475569;font-weight:700;">⏱ ' + escHtml(lg.by || 'Staff') + '</span> ' + escHtml(lg.action + (lg.detail ? (' • ' + lg.detail) : '')) });
            });
            timelineRows.sort(function (a, b) { return a.ts.localeCompare(b.ts); });
            var timelineHtml = timelineRows.length > 0
                ? '<details style="margin-top:4px; font-size:9.5px; color:#475569;"><summary style="cursor:pointer; font-weight:700; color:#64748b;">📜 History &amp; Replies (' + timelineRows.length + ')</summary><div style="margin-top:3px; padding:4px 6px; background:#f8fafc; border:1px solid #e2e8f0; border-radius:5px; max-height:110px; overflow-y:auto;">'
                    + timelineRows.map(function (row) {
                        var tStr = '';
                        try { if (row.ts) tStr = new Date(row.ts).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true }); } catch (e) { }
                        return '<div style="padding:2px 0; border-bottom:1px dashed #e2e8f0;">' + row.html + (tStr ? (' <span style="color:#94a3b8;">(' + escHtml(tStr) + ')</span>') : '') + '</div>';
                    }).join('')
                    + '</div></details>'
                : '';

            return '<div style="border:1px solid #e2e8f0; border-left:4px solid ' + stColor + '; border-radius:8px; padding:9px 10px; background:#fff; margin-bottom:8px;">'
                + '<div style="display:flex; justify-content:space-between; align-items:flex-start; gap:6px;">'
                + '  <div style="font-weight:bold; font-size:12.5px; color:#0f172a;">' + escHtml(t.title) + '</div>'
                + '  <div style="display:flex; gap:4px; align-items:center; flex-wrap:wrap; justify-content:flex-end; flex-shrink:0;">' + deptBadgeHtml + missedBadgeHtml + slaHtml + '<span style="font-size:9.5px; font-weight:bold; color:' + stColor + '; background:' + stBg + '; padding:2px 6px; border-radius:4px; white-space:nowrap;">' + escHtml(stLabel) + '</span></div>'
                + '</div>'
                + (dualPartyTxt || t.refSummary || t.refPartyName ? '<div style="margin-top:4px; font-size:10.5px; color:#1e40af; background:#eff6ff; padding:4px 6px; border-radius:5px;">'
                    + '<b>' + escHtml((t.refType || 'TASK').toUpperCase() + (t.refId ? ' #' + t.refId : '')) + ':</b> '
                    + escHtml([dualPartyTxt, t.refPartyName ? ('Ref Party: ' + t.refPartyName) : '', t.partyPhone, t.thirdPartyPhone ? ('3rd Ph: ' + t.thirdPartyPhone) : '', t.refSummary].filter(Boolean).join(' • '))
                    + '</div>' : '')
                + (lastReply ? '<div style="margin-top:4px; font-size:10.5px; color:#0f766e; background:#f0fdfa; border:1px solid #99f6e4; padding:4px 6px; border-radius:5px;"><b>🗣️ ' + escHtml(lastReply.who || 'Party') + ' said:</b> ' + escHtml(lastReply.text || '') + '</div>' : '')
                + ((t.description || t.teamNote) ? '<div style="margin-top:4px; font-size:10.5px; color:#3730a3; background:#eef2ff; padding:4px 6px; border-radius:5px;"><b>📝 Note:</b> ' + escHtml(t.description || t.teamNote) + '</div>' : '')
                + (t.delayReason ? '<div style="margin-top:4px; font-size:10.5px; color:#991b1b; background:#fff1f2; padding:4px 6px; border-radius:5px;"><b>Delay Reason:</b> ' + escHtml(t.delayReason) + '</div>' : '')
                + (t.completionNote ? '<div style="margin-top:4px; font-size:10.5px; color:#15803d; background:#dcfce7; padding:4px 6px; border-radius:5px;"><b>✓ Cleared:</b> ' + escHtml(t.completionNote) + '</div>' : '')
                + '<div style="margin-top:5px; display:flex; flex-wrap:wrap; gap:8px; font-size:10px; color:#475569;">'
                + '  <span><i class="fas fa-user"></i> To: <b>' + escHtml(t.assignedToName || t.assignedToPhone) + '</b></span>'
                + '  <span>By: ' + escHtml(t.assignedByName || t.assignedByPhone) + '</span>'
                + (t.dueDate ? '<span><i class="fas fa-calendar"></i> Due: <b>' + escHtml(t.dueDate) + '</b></span>' : '')
                + (t.completedByName ? '<span style="color:#15803d;"><i class="fas fa-check-double"></i> Done by: <b>' + escHtml(t.completedByName) + '</b></span>' : '')
                + '  <span>Priority: <b>' + escHtml(t.priority) + '</b></span>'
                + '</div>'
                + timelineHtml
                + '<div style="margin-top:7px; display:flex; flex-wrap:wrap; gap:5px; align-items:center;">'
                + (t.status !== 'done' ? '<button type="button" onclick="var tk=(window._crmLoadedTasksById||{})[\'' + escHtml(t.id) + '\']; window.openCompleteCrmModal({ kind:\'task\', taskId:\'' + escHtml(t.id) + '\', label:(tk?(tk.title + (tk.partyName?\' — \' + tk.partyName:\'\')):\'\') })" style="padding:3px 8px; font-size:10.5px; border:1px solid #86efac; background:#16a34a; color:#fff; border-radius:5px; font-weight:bold; cursor:pointer;">✓ Complete</button>' : '<button type="button" onclick="window.updateStaffWorkTask(\'' + escHtml(t.id) + '\',{status:\'pending\'})" style="padding:3px 7px; font-size:10px; border:1px solid #fdba74; background:#fff7ed; color:#c2410c; border-radius:5px; font-weight:bold; cursor:pointer;">↺ Reopen</button>')
                + (t.status !== 'done' ? '<button type="button" onclick="window.updateStaffWorkTask(\'' + escHtml(t.id) + '\',{status:\'in_progress\'})" style="padding:3px 7px; font-size:10px; border:1px solid #bae6fd; background:#f0f9ff; color:#0369a1; border-radius:5px; font-weight:bold; cursor:pointer;">Working</button>' : '')
                + (t.status !== 'done' ? '<button type="button" onclick="window.promptDelayStaffTask(\'' + escHtml(t.id) + '\',\'' + escHtml(t.dueDate) + '\')" style="padding:3px 7px; font-size:10px; border:1px solid #fecaca; background:#fef2f2; color:#dc2626; border-radius:5px; font-weight:bold; cursor:pointer;">Delay</button>' : '')
                + '<button type="button" onclick="var tk=(window._crmLoadedTasksById||{})[\'' + escHtml(t.id) + '\']; if(tk) window.openPostCallCRMModal({ isWorkMode:true, focusReply:true, taskId:tk.id, partyCode:tk.partyCode, partyName:tk.partyName, partyPhone:tk.partyPhone, partyPhones:(tk.partyPhones||\'\').split(\',\'), partyGroup:tk.partyGroup, refPartyCode:tk.refPartyCode, refPartyName:tk.refPartyName, thirdPartyCode:tk.thirdPartyCode, thirdPartyName:tk.thirdPartyName, thirdPartyPhone:tk.thirdPartyPhone, thirdPartyKind:tk.thirdPartyKind, linkedPartyDocId:tk.linkedPartyDocId, refType:tk.refType, refId:tk.refId, refSummary:tk.refSummary, disposition:tk.disposition, status:tk.status, delayReason:tk.delayReason, missedCount:tk.missedCount, createdAt:tk.createdAt, replies:tk.replies, activityLog:tk.activityLog, heading:tk.title, description:tk.description||tk.teamNote, note:tk.title, followUpMsg:tk.followUpMsg, teamNote:tk.teamNote, dueDate:tk.dueDate, priority:tk.priority, assignToPhone:tk.assignedToPhone, assignedGroups:tk.assignedGroups||tk.assignedGroup, assignedToPhones:tk.assignedToPhones });" style="padding:3px 7px; font-size:10px; border:1px solid #99f6e4; background:#f0fdfa; color:#0f766e; border-radius:5px; font-weight:bold; cursor:pointer;">🗣️ Reply</button>'
                + '<button type="button" onclick="var tk=(window._crmLoadedTasksById||{})[\'' + escHtml(t.id) + '\']; if(tk) window.openPostCallCRMModal({ isWorkMode:true, taskId:tk.id, partyCode:tk.partyCode, partyName:tk.partyName, partyPhone:tk.partyPhone, partyPhones:(tk.partyPhones||\'\').split(\',\'), partyGroup:tk.partyGroup, refPartyCode:tk.refPartyCode, refPartyName:tk.refPartyName, thirdPartyCode:tk.thirdPartyCode, thirdPartyName:tk.thirdPartyName, thirdPartyPhone:tk.thirdPartyPhone, thirdPartyKind:tk.thirdPartyKind, linkedPartyDocId:tk.linkedPartyDocId, refType:tk.refType, refId:tk.refId, refSummary:tk.refSummary, disposition:tk.disposition, status:tk.status, delayReason:tk.delayReason, missedCount:tk.missedCount, createdAt:tk.createdAt, replies:tk.replies, activityLog:tk.activityLog, heading:tk.title, description:tk.description||tk.teamNote, note:tk.title, followUpMsg:tk.followUpMsg, teamNote:tk.teamNote, dueDate:tk.dueDate, priority:tk.priority, assignToPhone:tk.assignedToPhone, assignedGroups:tk.assignedGroups||tk.assignedGroup, assignedToPhones:tk.assignedToPhones });" style="padding:3px 7px; font-size:10px; border:1px solid #cbd5e1; background:#f8fafc; color:#334155; border-radius:5px; font-weight:bold; cursor:pointer;">📝 Edit</button>'
                + '<button type="button" onclick="window.reassignStaffTask(\'' + escHtml(t.id) + '\')" style="padding:3px 7px; font-size:10px; border:1px solid #cbd5e1; background:#f8fafc; color:#334155; border-radius:5px; font-weight:bold; cursor:pointer;">Reassign</button>'
                + (firstPh ? '<button type="button" onclick="window._openTaskWhatsApp(\'' + escHtml(t.id) + '\',false)" style="padding:3px 7px; font-size:10.5px; border:none; background:#25d366; color:#fff; border-radius:5px; font-weight:bold; cursor:pointer;"><i class="fab fa-whatsapp"></i></button>' : '')
                + (tpPh10 && tpPh10 !== firstPh ? '<button type="button" onclick="window._openTaskWhatsApp(\'' + escHtml(t.id) + '\',true)" title="WhatsApp 3rd Party" style="padding:3px 7px; font-size:10px; border:1px solid #16a34a; background:#ecfdf5; color:#15803d; border-radius:5px; font-weight:bold; cursor:pointer;"><i class="fab fa-whatsapp"></i> 3rd</button>' : '')
                + (tpPh10 ? '<a href="tel:+91' + escHtml(tpPh10) + '" title="Call 3rd Party" style="padding:3px 7px; font-size:10px; border:1px solid #fcd34d; background:#fffbeb; color:#92400e; border-radius:5px; font-weight:bold; text-decoration:none;"><i class="fas fa-phone"></i> 3rd</a>' : '')
                + (phArr.length > 0 ? phArr.map(function (ph, pi) {
                    return '<a href="tel:+91' + escHtml(ph) + '" onclick="window._callTaskPartyPhone(\'' + escHtml(t.id) + '\',\'' + escHtml(ph) + '\')" style="padding:3px 7px; font-size:10px; border:1px solid #86efac; background:#f0fdf4; color:#166534; border-radius:5px; font-weight:bold; text-decoration:none;"><i class="fas fa-phone"></i> ' + (pi === 0 ? escHtml(ph) : escHtml(ph.slice(-4))) + '</a>';
                }).join('') : '')
                + '</div></div>';
        }).join('');

        var roleAccessHtml = '';
        if (window.isSuperAdmin) {
            var isOpenRoles = Boolean(window._crmWorkRolesOpen);
            roleAccessHtml = ''
                + '<details id="crmWorkRolesDetails" ' + (isOpenRoles ? 'open ' : '') + 'ontoggle="window._crmWorkRolesOpen=this.open; if(this.open && typeof window.renderErpTeamMembers===\'function\'){ var s=document.getElementById(\'crmWorkTeamRolesSection\'); if(s) window.renderErpTeamMembers(s, \'\', \'\', false); }" style="margin-top:12px; border:1px solid #ddd6fe; border-radius:10px; background:#faf5ff; padding:8px 10px;">'
                + '  <summary style="font-size:12px; font-weight:800; color:#5b21b6; cursor:pointer; outline:none; display:flex; align-items:center; justify-content:space-between; list-style:none;">'
                + '    <span><i class="fas fa-user-shield"></i> App Roles &amp; Team Groups</span>'
                + '    <span style="font-size:10px; font-weight:600; color:#6d28d9; background:#ede9fe; padding:2px 7px; border-radius:10px;">Super Admin</span>'
                + '  </summary>'
                + '  <div style="margin-top:10px; display:flex; flex-direction:column; gap:10px;">'
                + '    <div id="crmWorkTeamRolesSection"></div>'
                + '    <div style="border:1px solid #e2e8f0; border-radius:8px; background:#fff; padding:10px;">'
                + '      <div style="font-size:12px; font-weight:bold; color:#334155; margin-bottom:4px;"><i class="fas fa-user-plus" style="color:#0284c7;"></i> Add Staff / Team Group</div>'
                + '      <div style="font-size:11px; color:#64748b; margin-bottom:8px;">Enter 10-digit mobile number, Role &amp; Department Group.</div>'
                + '      <div style="display:flex; gap:6px; flex-wrap:wrap;">'
                + '        <input type="tel" id="newStaffPhoneInput" placeholder="10-digit mobile number" style="flex:1; min-width:115px; padding:8px 10px; border:1px solid #cbd5e1; border-radius:6px; font-size:12px; outline:none;">'
                + '        <input type="text" id="newStaffNameInput" placeholder="Staff name (optional)" style="flex:1; min-width:105px; padding:8px 10px; border:1px solid #cbd5e1; border-radius:6px; font-size:12px; outline:none;">'
                + '        <select id="newStaffRoleSelect" style="padding:8px 8px; border:1px solid #cbd5e1; border-radius:6px; font-size:12px; font-weight:bold; background:#f8fafc; color:#1e293b; outline:none;">'
                + '          <option value="staff">Staff CRM</option>'
                + '          <option value="admin">Admin</option>'
                + '        </select>'
                + '        <select id="newStaffDeptSelect" style="padding:8px 8px; border:1px solid #cbd5e1; border-radius:6px; font-size:12px; font-weight:bold; background:#eff6ff; color:#1e40af; outline:none;">'
                + '          <option value="">Dept: General</option>'
                + '          <option value="accounts">Accounts</option>'
                + '          <option value="sales">Sales</option>'
                + '          <option value="dispatch">Dispatch</option>'
                + '          <option value="management">Management</option>'
                + '          <option value="maintenance">Maintenance</option>'
                + '        </select>'
                + '        <button type="button" onclick="window.addStaffPhone()" style="background:#0284c7; color:#fff; border:none; padding:8px 14px; border-radius:6px; font-size:12px; font-weight:bold; cursor:pointer;">+ Grant Access</button>'
                + '      </div>'
                + '    </div>'
                + '  </div>'
                + '</details>';
        }

        var addStaffBtnHtml = window.isSuperAdmin
            ? '<button type="button" onclick="var d=document.getElementById(\'crmWorkRolesDetails\'); if(d){ d.open=true; window._crmWorkRolesOpen=true; var s=document.getElementById(\'crmWorkTeamRolesSection\'); if(s && typeof window.renderErpTeamMembers===\'function\') window.renderErpTeamMembers(s,\'\',\'\',false); d.scrollIntoView({behavior:\'smooth\',block:\'nearest\'}); var ni=document.getElementById(\'newStaffPhoneInput\'); if(ni) setTimeout(function(){ni.focus();},120); }" style="background:#6d28d9; color:#fff; border:none; padding:5px 9px; border-radius:6px; font-size:11px; font-weight:bold; cursor:pointer;">+ Add Staff</button>'
            : '';
        var clearDoneBtnHtml = (flt === 'done' && doneCnt > 0)
            ? '<button type="button" onclick="window.clearCompletedStaffTasks()" style="background:#fee2e2; color:#dc2626; border:1px solid #fecaca; padding:5px 9px; border-radius:6px; font-size:11px; font-weight:bold; cursor:pointer;">Clear Done (' + doneCnt + ')</button>'
            : '';

        var pcAlertBtnHtml = (!(window.Capacitor && window.Capacitor.isNativePlatform()) && typeof Notification !== 'undefined' && Notification.permission !== 'granted')
            ? '<button type="button" onclick="window._requestTeamDesktopNotifs()" style="background:#fef3c7; color:#92400e; border:1px solid #fcd34d; padding:5px 8px; border-radius:6px; font-size:10.5px; font-weight:bold; cursor:pointer;">🔔 PC Alerts</button>'
            : '';

        var schedWaBtnHtml = '<button type="button" onclick="var s=document.getElementById(\'crmScheduledWaSection\'); if(s){ s.style.display=s.style.display===\'none\'?\'block\':\'none\'; }" style="background:#f0fdf4; color:#15803d; border:1px solid #86efac; padding:5px 8px; border-radius:6px; font-size:10.5px; font-weight:bold; cursor:pointer;">⏰ Scheduled WA (' + schedList.length + ')</button>';
        var schedWaCardsHtml = schedList.length > 0 ? schedList.map(function (si) {
            var whenStr = '';
            try { whenStr = si.sendAtIso ? new Date(si.sendAtIso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true }) : ''; } catch (e) { }
            return '<div style="border:1px solid #bbf7d0; background:#fff; border-radius:7px; padding:7px 9px; margin-bottom:6px; font-size:11px;">'
                + '  <div style="display:flex; justify-content:space-between; gap:6px; font-weight:bold; color:#14532d;">'
                + '    <span>' + escHtml(si.partyName || si.phone10) + ' (' + escHtml(si.phone10) + ')</span>'
                + '    <span style="font-size:10px; color:#166534;">' + escHtml(whenStr) + '</span>'
                + '  </div>'
                + '  <div style="margin-top:3px; color:#334155; white-space:pre-wrap;">' + escHtml(si.message) + '</div>'
                + (si.templateName ? '<div style="margin-top:2px; font-size:10px; color:#64748b;">Template: <b>' + escHtml(si.templateName) + '</b></div>' : '')
                + '  <div style="margin-top:5px; display:flex; gap:5px; flex-wrap:wrap;">'
                + '    <button type="button" onclick="window._sendScheduledWaNow(\'' + escHtml(si.id) + '\')" style="padding:3px 8px; font-size:10px; border:none; background:#16a34a; color:#fff; border-radius:5px; font-weight:bold; cursor:pointer;"><i class="fab fa-whatsapp"></i> Send Now (WA)</button>'
                + (window.isSuperAdmin ? '<button type="button" onclick="window._sendScheduledWaVia11za(\'' + escHtml(si.id) + '\')" style="padding:3px 8px; font-size:10px; border:1px solid #93c5fd; background:#eff6ff; color:#1d4ed8; border-radius:5px; font-weight:bold; cursor:pointer;">Send via 11za</button>' : '')
                + '    <button type="button" onclick="window._cancelScheduledWa(\'' + escHtml(si.id) + '\')" style="padding:3px 8px; font-size:10px; border:1px solid #fecaca; background:#fef2f2; color:#dc2626; border-radius:5px; font-weight:bold; cursor:pointer;">Cancel</button>'
                + '  </div>'
                + '</div>';
        }).join('') : '<div style="font-size:11px; color:#64748b; padding:4px 0;">No scheduled WhatsApp reminders queued.</div>';
        var schedWaSectionHtml = '<div id="crmScheduledWaSection" style="display:none; margin-bottom:10px; padding:8px 10px; border:1px solid #bbf7d0; border-radius:9px; background:#f0fdf4;">'
            + '<div style="font-size:11.5px; font-weight:800; color:#166534; margin-bottom:6px;">⏰ Scheduled WhatsApp Queue (' + schedList.length + ')</div>'
            + schedWaCardsHtml
            + '</div>';

        area.innerHTML = ''
            + '<div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:6px; flex-wrap:wrap;">'
            + '  <div style="display:flex; flex-wrap:wrap; gap:4px;">'
            + chipBtn('open', 'Open', openCnt) + chipBtn('mine', 'My Work', mineCnt) + chipBtn('waiting', 'Waiting', waitCnt) + chipBtn('delayed', 'Delayed', delCnt) + chipBtn('done', 'Done', doneCnt) + chipBtn('all', 'All', list.length)
            + '  </div>'
            + '  <div style="display:flex; gap:5px; align-items:center; flex-wrap:wrap;">'
            + pcAlertBtnHtml
            + schedWaBtnHtml
            + clearDoneBtnHtml
            + addStaffBtnHtml
            + '    <button type="button" onclick="window.openAssignWorkModal({})" style="background:var(--myntra-pink); color:#fff; border:none; padding:5px 10px; border-radius:6px; font-size:11px; font-weight:bold; cursor:pointer;">+ New Work</button>'
            + '  </div>'
            + '</div>'
            + '<div style="display:flex; flex-wrap:wrap; gap:4px; margin-bottom:8px;">'
            + deptChip('all', 'All Depts') + deptChip('accounts', 'Accounts') + deptChip('sales', 'Sales') + deptChip('dispatch', 'Dispatch') + deptChip('management', 'Management') + deptChip('maintenance', 'Maintenance')
            + '</div>'
            + schedWaSectionHtml
            + (cards || '<div style="text-align:center; padding:30px 10px; color:#94a3b8; font-size:12px;">No tasks in this filter. Tap <b>+ New Work</b> or use <b>+Work</b> inside Mill / JobWork / Customer reports.</div>')
            + roleAccessHtml;

        if (window.isSuperAdmin && window._crmWorkRolesOpen) {
            var workRoleSlot = document.getElementById('crmWorkTeamRolesSection');
            if (workRoleSlot && typeof window.renderErpTeamMembers === 'function') {
                window.renderErpTeamMembers(workRoleSlot, '', '', false);
            }
        }
    } catch (e) {
        area.innerHTML = '<div style="padding:20px; color:#dc2626; font-size:12px;">Failed to load tasks: ' + escHtml(e.message) + '</div>';
    }
};

// ==========================================
// CRM GREY & FINISH PURCHASE ORDERS + SOFTWARE AUTO-TALLY + A4 BROKER/WEAVER PDF
// ==========================================
window._toggleCrmPurOrderFields = function (checked) {
    var wrap = document.getElementById('crmPurOrderFieldsWrap');
    if (wrap) wrap.style.display = checked ? 'flex' : 'none';
    if (checked && typeof window._populateCrmPurQualityDatalist === 'function') {
        window._populateCrmPurQualityDatalist();
    }
};

window._setCrmPurOrderType = function (kind) {
    var norm = (String(kind || 'grey').toLowerCase() === 'finish') ? 'finish' : 'grey';
    var inp = document.getElementById('crmPurOrderTypeInput');
    if (inp) inp.value = norm;
    var gBtn = document.getElementById('crmPurTypeBtn_grey');
    var fBtn = document.getElementById('crmPurTypeBtn_finish');
    if (gBtn) {
        gBtn.style.background = (norm === 'grey') ? '#ea580c' : '#fff';
        gBtn.style.color = (norm === 'grey') ? '#fff' : '#334155';
        gBtn.style.borderColor = (norm === 'grey') ? '#ea580c' : '#cbd5e1';
    }
    if (fBtn) {
        fBtn.style.background = (norm === 'finish') ? '#be185d' : '#fff';
        fBtn.style.color = (norm === 'finish') ? '#fff' : '#334155';
        fBtn.style.borderColor = (norm === 'finish') ? '#be185d' : '#cbd5e1';
    }
};

window._populateCrmPurQualityDatalist = function () {
    var qualSet = new Set();
    var mj = window._mjData || {};
    ['g_pur', 'f_pur', 'm_pend', 'm_rec', 'j_full'].forEach(function (k) {
        (mj[k] || []).forEach(function (r) {
            var q = String((r && (r.qual || r.screen || r.p)) || '').trim();
            if (q && q.length >= 2) qualSet.add(q);
        });
    });
    if (Array.isArray(window.allProducts)) {
        window.allProducts.forEach(function (p) {
            if (p && p.name && p.name.trim()) qualSet.add(p.name.trim());
        });
    }
    var opts = Array.from(qualSet).sort().slice(0, 350).map(function (q) {
        return '<option value="' + escHtml(q) + '">';
    }).join('');
    var partySet = new Set();
    ((mj.suppliers || [])).forEach(function (s) { if (s && s.n) partySet.add(String(s.n).trim()); });
    var partyOpts = Array.from(partySet).sort().slice(0, 450).map(function (n) {
        return '<option value="' + escHtml(n) + '">';
    }).join('');
    var brokSet = new Set(['DIRECT']);
    (window._compiledCustomersList || []).forEach(function (c) {
        if (window.isAgentAccount && window.isAgentAccount(c) && c.n) brokSet.add(String(c.n).trim());
        else if (c && c.ag && String(c.ag).trim()) brokSet.add(String(c.ag).trim());
    });
    ((mj.suppliers || [])).forEach(function (s) { if (s && s.br && String(s.br).trim()) brokSet.add(String(s.br).trim()); });
    var brokOpts = Array.from(brokSet).sort().slice(0, 350).map(function (b) {
        return '<option value="' + escHtml(b) + '">';
    }).join('');
    ['crmPurQualityDatalist', 'crmInlinePoQualList', 'crmPurWeaverDatalist', 'crmInlinePoPartyList', 'crmPurBrokerDatalist', 'crmInlinePoBrokerList'].forEach(function (id) {
        var el = document.getElementById(id);
        if (!el) return;
        if (id === 'crmPurWeaverDatalist' || id === 'crmInlinePoPartyList') el.innerHTML = partyOpts;
        else if (id === 'crmPurBrokerDatalist' || id === 'crmInlinePoBrokerList') el.innerHTML = brokOpts;
        else el.innerHTML = opts;
    });
};

window._poNormDateYmd = function (raw) {
    var s = String(raw || '').trim();
    if (!s) return '';
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    var m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
    if (m) {
        var dd = ('0' + m[1]).slice(-2);
        var mm = ('0' + m[2]).slice(-2);
        var yy = m[3].length === 2 ? ('20' + m[3]) : m[3];
        return yy + '-' + mm + '-' + dd;
    }
    return '';
};

window._findMatchingErpEntriesForOrder = function (po, mj) {
    if (!po || !mj) return [];
    var qNorm = String(po.qualityName || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').trim();
    var qTokens = qNorm.split(/\s+/).filter(function (t) { return t.length >= 2; });
    if (qTokens.length === 0) return [];

    var wNorm = String(po.weaverName || '').toLowerCase().replace(/\b(pvt|ltd|llp|co|mills?|textiles?|fabrics?|sarees?|industries?|ent|enterprise)\b/g, ' ').replace(/[^a-z0-9\s]/g, ' ').trim();
    var wTokens = wNorm.split(/\s+/).filter(function (t) { return t.length >= 3; });
    var bNorm = String(po.brokerName || '').toLowerCase().replace(/\b(direct|self|none)\b/g, '').replace(/[^a-z0-9\s]/g, ' ').trim();
    var bTokens = bNorm.split(/\s+/).filter(function (t) { return t.length >= 3; });

    var ordYmd = window._poNormDateYmd(po.orderDate);
    var minYmd = ordYmd;
    if (ordYmd) {
        try {
            var dObj = new Date(ordYmd + 'T00:00:00Z');
            dObj.setUTCDate(dObj.getUTCDate() - 1);
            minYmd = dObj.toISOString().slice(0, 10);
        } catch (e) { }
    }
    var ignored = new Set(Array.isArray(po.ignoredBills) ? po.ignoredBills : []);
    var buckets = (po.orderType === 'finish')
        ? [['f_pur', 'Finish Pur'], ['m_rec', 'Mill Rec'], ['m_pend', 'Mill Pend'], ['j_full', 'JobWork']]
        : [['g_pur', 'Grey Pur'], ['m_pend', 'Mill Pend'], ['m_rec', 'Mill Rec'], ['j_full', 'JobWork'], ['f_pur', 'Finish Pur']];

    var matches = [];
    var seenKeys = new Set();
    buckets.forEach(function (pair) {
        var key = pair[0], srcLbl = pair[1];
        var arr = Array.isArray(mj[key]) ? mj[key] : [];
        for (var i = 0; i < arr.length; i++) {
            var r = arr[i];
            if (!r) continue;
            var rQual = String(r.qual || r.screen || r.p || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ');
            if (!rQual) continue;
            if (!qTokens.every(function (t) { return rQual.includes(t); })) continue;

            var rDateYmd = window._poNormDateYmd(r.dt || r.date || r.disDt || '');
            if (minYmd && rDateYmd && rDateYmd < minYmd) continue;

            var rParty = String(r.party || r.mill || '').trim();
            var rPartyL = rParty.toLowerCase();
            var rBrokL = String(r.broker || r.ag || '').toLowerCase();
            var partyOk = (wTokens.length > 0 && wTokens.some(function (t) { return rPartyL.includes(t); }));
            var brokOk = (bTokens.length > 0 && bTokens.some(function (t) { return rBrokL.includes(t) || rPartyL.includes(t); }));
            if (wTokens.length > 0 && !partyOk && !brokOk) continue;

            var billId = String(r.bno || r.chno || r.bill || r.lot || '').trim();
            var entryKey = key + '|' + billId + '|' + rDateYmd + '|' + rParty;
            if (ignored.has(entryKey) || seenKeys.has(entryKey)) continue;
            seenKeys.add(entryKey);

            matches.push({
                entryKey: entryKey,
                source: srcLbl,
                billNo: billId || '-',
                date: String(r.dt || r.date || rDateYmd || ''),
                party: rParty || '-',
                broker: String(r.broker || r.ag || ''),
                quality: String(r.qual || r.screen || r.p || ''),
                pcs: Number(r.pcs || r.dpcs || r.bpcs || 0) || 0,
                mts: Number(r.mts || r.dmts || r.bmts || 0) || 0,
                rate: Number(r.rate || 0) || 0
            });
            if (matches.length >= 3) break;
        }
    });
    return matches;
};

window._crmSaveInlinePurchaseOrder = async function () {
    var qEl = document.getElementById('crmInlinePoQual');
    var qVal = (qEl ? qEl.value : '').trim();
    if (!qVal) {
        alert('Please enter Grey / Finish Quality Name.');
        if (qEl) qEl.focus();
        return;
    }
    var typeVal = ((document.getElementById('crmInlinePoType') || {}).value || 'grey').toLowerCase();
    var qtyVal = parseFloat((document.getElementById('crmInlinePoQty') || {}).value || '0') || 0;
    var unitVal = ((document.getElementById('crmInlinePoUnit') || {}).value || 'Pcs').trim();
    var rateVal = parseFloat((document.getElementById('crmInlinePoRate') || {}).value || '0') || 0;
    var brokerVal = ((document.getElementById('crmInlinePoBroker') || {}).value || '').trim() || 'DIRECT';
    var weaverVal = ((document.getElementById('crmInlinePoWeaver') || {}).value || '').trim();
    var dtVal = ((document.getElementById('crmInlinePoDate') || {}).value || '').trim() || new Date().toISOString().slice(0, 10);
    var remVal = ((document.getElementById('crmInlinePoRemark') || {}).value || '').trim();

    try {
        var token = (typeof getCachedAuthToken === 'function') ? await getCachedAuthToken(false) : '';
        var actor = (typeof window.getStaffActorInfo === 'function') ? window.getStaffActorInfo() : { phone10: '', name: 'Staff' };
        var poId = 'po_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
        var nowIso = new Date().toISOString();
        var wPh = '';
        if (weaverVal && window._mjData && Array.isArray(window._mjData.suppliers)) {
            var wUp = weaverVal.toUpperCase();
            var wSup = window._mjData.suppliers.find(function (s) { return String(s.n || '').trim().toUpperCase() === wUp; });
            if (wSup && wSup.p) wPh = String(wSup.p).replace(/\D/g, '').slice(-10);
        }
        var fields = {
            id: { stringValue: poId },
            orderType: { stringValue: typeVal === 'finish' ? 'finish' : 'grey' },
            qualityName: { stringValue: qVal },
            qty: { doubleValue: qtyVal },
            unit: { stringValue: unitVal },
            rate: { doubleValue: rateVal },
            brokerName: { stringValue: brokerVal },
            weaverName: { stringValue: weaverVal },
            weaverCode: { stringValue: weaverVal },
            weaverPhone: { stringValue: wPh },
            orderDate: { stringValue: dtVal },
            dueDate: { stringValue: '' },
            remark: { stringValue: remVal },
            status: { stringValue: 'pending' },
            ignoredBillsJson: { stringValue: '[]' },
            createdByPhone: { stringValue: actor.phone10 || '' },
            createdByName: { stringValue: actor.name || 'Staff' },
            createdAt: { timestampValue: nowIso },
            updatedAt: { timestampValue: nowIso }
        };
        var res = await fetch('https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/PurchaseOrders/' + encodeURIComponent(poId), {
            method: 'PATCH',
            headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}),
            body: JSON.stringify({ fields: fields })
        });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        window._crmPoAddOpen = false;
        window.loadCRMPurchaseOrders();
    } catch (e) {
        alert('Failed to save Purchase Order: ' + e.message);
    }
};

window.tallyAndClearPurOrder = async function (poId, billNo, source, dateStr, partyStr) {
    var po = (window._crmPurchaseOrdersById || {})[poId];
    if (!po) return;
    if (!confirm('Confirm software tally for "' + po.qualityName + '"?\nMatched: ' + source + ' #' + billNo + ' (' + dateStr + ') — ' + partyStr + '\n\nMark this order FULL CLEARED?')) return;
    await window._patchPurOrderFields(poId, {
        status: 'cleared',
        talliedBillNo: String(billNo || ''),
        talliedSource: String(source || ''),
        talliedDate: String(dateStr || ''),
        talliedParty: String(partyStr || ''),
        clearedAt: new Date().toISOString()
    });
    window.loadCRMPurchaseOrders();
};

window.partialReceivePurOrder = async function (poId, billNo, source, dateStr, partyStr, recvQty, entryKey) {
    var po = (window._crmPurchaseOrdersById || {})[poId];
    if (!po) return;
    var rQty = Number(recvQty) || 0;
    var curQty = Number(po.qty) || 0;
    var nextQty = Math.max(0, +(curQty - rQty).toFixed(2));
    var nextStatus = nextQty <= 0 ? 'cleared' : 'pending';
    if (!confirm('Record PARTIAL RECEIVED for "' + po.qualityName + '"?\n• Ordered: ' + curQty + ' ' + po.unit + '\n• Matched Bill #' + billNo + ' (' + dateStr + '): ' + rQty + ' ' + po.unit + '\n• Remaining Balance: ' + nextQty + ' ' + po.unit + (nextStatus === 'cleared' ? ' (Will mark Cleared)' : ' (Stays Pending)'))) return;
    var arr = Array.isArray(po.ignoredBills) ? po.ignoredBills.slice() : [];
    if (entryKey && arr.indexOf(entryKey) === -1) arr.push(entryKey);
    var partNote = 'Part rec ' + rQty + ' ' + po.unit + ' via #' + billNo + ' (' + dateStr + ')';
    var nextRem = [po.remark, partNote].filter(Boolean).join(' | ');
    await window._patchPurOrderFields(poId, {
        qty: { doubleValue: nextQty },
        status: nextStatus,
        remark: nextRem,
        ignoredBillsJson: JSON.stringify(arr),
        clearedAt: (nextStatus === 'cleared') ? new Date().toISOString() : ''
    });
    window.loadCRMPurchaseOrders();
};

window.ignorePurOrderTallyMatch = async function (poId, entryKey) {
    var po = (window._crmPurchaseOrdersById || {})[poId];
    if (!po) return;
    var arr = Array.isArray(po.ignoredBills) ? po.ignoredBills.slice() : [];
    if (arr.indexOf(entryKey) === -1) arr.push(entryKey);
    await window._patchPurOrderFields(poId, { ignoredBillsJson: JSON.stringify(arr) });
    window.loadCRMPurchaseOrders();
};

window.togglePurOrderStatus = async function (poId, nextStatus) {
    await window._patchPurOrderFields(poId, {
        status: nextStatus,
        clearedAt: (nextStatus === 'cleared') ? new Date().toISOString() : ''
    });
    window.loadCRMPurchaseOrders();
};

window.deletePurOrder = async function (poId) {
    if (!confirm('Delete this purchase order permanently?')) return;
    try {
        var token = (typeof getCachedAuthToken === 'function') ? await getCachedAuthToken(false) : '';
        await fetch('https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/PurchaseOrders/' + encodeURIComponent(poId), {
            method: 'DELETE',
            headers: token ? { Authorization: 'Bearer ' + token } : {}
        });
        window.loadCRMPurchaseOrders();
    } catch (e) { alert('Delete failed: ' + e.message); }
};

window._patchPurOrderFields = async function (poId, updates) {
    try {
        var token = (typeof getCachedAuthToken === 'function') ? await getCachedAuthToken(false) : '';
        var actor = (typeof window.getStaffActorInfo === 'function') ? window.getStaffActorInfo() : { name: 'Staff', phone10: '' };
        var fsFields = {
            updatedAt: { timestampValue: new Date().toISOString() },
            updatedByName: { stringValue: actor.name || 'Staff' }
        };
        Object.keys(updates).forEach(function (k) {
            var v = updates[k];
            if (v && typeof v === 'object' && !Array.isArray(v)) fsFields[k] = v;
            else fsFields[k] = { stringValue: String(v || '') };
        });
        var mask = Object.keys(fsFields).map(function (k) { return 'updateMask.fieldPaths=' + encodeURIComponent(k); }).join('&');
        var res = await fetch('https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/PurchaseOrders/' + encodeURIComponent(poId) + '?' + mask, {
            method: 'PATCH',
            headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}),
            body: JSON.stringify({ fields: fsFields })
        });
        if (!res.ok) throw new Error('HTTP ' + res.status);
    } catch (e) {
        alert('Update failed: ' + e.message);
    }
};

window.sharePurOrderWhatsApp = function (poId, roleTarget) {
    var po = (window._crmPurchaseOrdersById || {})[poId];
    if (!po) return;
    var typeLbl = po.orderType === 'finish' ? 'Finish Purchase Order' : 'Grey Purchase Order';
    var qtyTxt = po.qty ? (po.qty + ' ' + (po.unit || 'Pcs')) : '';
    var rateTxt = po.rate ? ('@ ₹' + Math.round(po.rate).toLocaleString('en-IN') + '/-') : '';
    var lines = [
        'Namaste 🙏,',
        '*' + typeLbl + ' — Durga Sarees, Surat*',
        '• Quality: *' + po.qualityName + '*',
        (qtyTxt || rateTxt) ? ('• Qty / Rate: *' + [qtyTxt, rateTxt].filter(Boolean).join(' ') + '*') : '',
        po.weaverName ? ('• Weaver / Mill / Party: *' + po.weaverName + '*') : '',
        (po.brokerName && po.brokerName.toUpperCase() !== 'DIRECT') ? ('• Broker: ' + po.brokerName) : '• Direct Party Order',
        po.orderDate ? ('• Order Date: ' + po.orderDate) : '',
        po.remark ? ('• Note: ' + po.remark) : '',
        '',
        'Kindly confirm dispatch / lot status.',
        '— *Durga Sarees, Surat*'
    ].filter(Boolean);

    var targetPhone = '';
    if (roleTarget === 'weaver' && po.weaverPhone) targetPhone = String(po.weaverPhone).replace(/\D/g, '').slice(-10);
    if (roleTarget === 'broker') {
        var brUp = String(po.brokerName || '').trim().toUpperCase();
        var agRec = (window._compiledCustomersList || []).find(function (c) {
            return window.isAgentAccount && window.isAgentAccount(c) && (String(c.n || '').trim().toUpperCase() === brUp || String(c.c || '').trim().toUpperCase() === brUp);
        });
        if (agRec && agRec.p) targetPhone = String(agRec.p).replace(/\D/g, '').slice(-10);
    }
    var url = targetPhone.length === 10
        ? ('https://wa.me/91' + targetPhone + '?text=' + encodeURIComponent(lines.join('\n')))
        : ('https://wa.me/?text=' + encodeURIComponent(lines.join('\n')));
    window.open(url, '_blank');
};

window.exportPurOrdersPDF = async function (mode) {
    var list = window._crmFilteredPurchaseOrders || [];
    if (list.length === 0) {
        alert('No purchase orders in current filter to export.');
        return;
    }
    var typeFlt = window._crmPoTypeFilter || 'all';
    var stFlt = window._crmPoStatusFilter || 'pending';
    var grpMode = window._crmPoGroupMode || 'broker';

    if (!window.jspdf || !window.jspdf.jsPDF) {
        alert('PDF library still loading. Please try again in 2 seconds.');
        return;
    }
    var { jsPDF } = window.jspdf;
    if (typeof jsPDF.API.autoTable !== 'function' && window.jspdfAutoTable && window.jspdfAutoTable.applyPlugin) {
        window.jspdfAutoTable.applyPlugin(jsPDF);
    }
    var SPEC = window.DS_PDF_REPORT_SPEC;
    var R = SPEC.RGB;
    var TY = SPEC.TYPOGRAPHY;
    var pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
    var M = SPEC.PAGE.margin;
    var pageW = pdf.internal.pageSize.getWidth();
    var pageH = pdf.internal.pageSize.getHeight();
    var totalPagesToken = '{total_pages_count_string}';
    var genDt = SPEC.fmtIstGenDateTime();
    var logoUrl = (typeof window.getDsLogoDataUrl === 'function') ? await window.getDsLogoDataUrl() : '';

    var typeTitle = typeFlt === 'grey' ? 'GREY PURCHASE ORDERS' : (typeFlt === 'finish' ? 'FINISH PURCHASE ORDERS' : 'GREY & FINISH PURCHASE ORDERS');
    var grpTitle = grpMode === 'broker' ? 'BROKER-WISE' : (grpMode === 'weaver' ? 'WEAVER / DIRECT PARTY-WISE' : 'ALL ORDERS');

    pdf.setFillColor(...R.bannerBg);
    pdf.rect(M, 12, pageW - (M * 2), 24, 'F');
    if (logoUrl) {
        try {
            pdf.setFillColor(255, 255, 255);
            pdf.roundedRect(M + 4, 14, 52, 20, 2, 2, 'F');
            pdf.addImage(logoUrl, 'PNG', M + 6, 15, 48, 18);
        } catch (e) { }
    }
    pdf.setTextColor(...R.bannerText);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10.5);
    pdf.text('DURGA SAREES  |  ' + typeTitle + ' (' + grpTitle + ')', logoUrl ? (M + 62 + ((pageW - (M * 2) - 62) / 2)) : (pageW / 2), 27, { align: 'center' });

    pdf.setFillColor(...R.subBoxBg);
    pdf.setDrawColor(...R.subBoxBorder);
    pdf.rect(M, 36, pageW - (M * 2), 18, 'FD');
    pdf.setTextColor(...R.subBoxTitle);
    pdf.setFontSize(8.5);
    pdf.text('Status: ' + stFlt.toUpperCase() + '   |   Orders Count: ' + list.length + '   |   Grouping: ' + grpTitle, M + 6, 48);

    var sorted = list.slice().sort(function (a, b) {
        if (grpMode === 'broker') {
            var ba = String(a.brokerName || 'DIRECT').toUpperCase();
            var bb = String(b.brokerName || 'DIRECT').toUpperCase();
            if (ba !== bb) return ba.localeCompare(bb);
        } else if (grpMode === 'weaver') {
            var wa = String(a.weaverName || 'UNASSIGNED').toUpperCase();
            var wb = String(b.weaverName || 'UNASSIGNED').toUpperCase();
            if (wa !== wb) return wa.localeCompare(wb);
        }
        return String(b.orderDate || '').localeCompare(String(a.orderDate || ''));
    });

    var rows = [];
    var lastGrp = null;
    var totPcs = 0, totMtrs = 0;
    sorted.forEach(function (po, idx) {
        if (grpMode === 'broker' || grpMode === 'weaver') {
            var gk = (grpMode === 'broker')
                ? ('BROKER: ' + (po.brokerName || 'DIRECT').toUpperCase())
                : ('WEAVER / PARTY: ' + (po.weaverName || 'DIRECT / UNSPECIFIED').toUpperCase() + (po.brokerName ? ('  (Broker: ' + po.brokerName + ')') : ''));
            if (gk !== lastGrp) {
                lastGrp = gk;
                rows.push([{ content: gk, colSpan: 7, styles: { fillColor: [254, 242, 242], textColor: [153, 27, 27], fontStyle: 'bold', fontSize: 7.5 } }]);
            }
        }
        if (String(po.unit || '').toLowerCase().includes('mtr')) totMtrs += (po.qty || 0);
        else totPcs += (po.qty || 0);
        var stLabel = po.status === 'cleared'
            ? ('Cleared' + (po.talliedBillNo ? (' #' + po.talliedBillNo) : ''))
            : 'Pending';
        rows.push([
            SPEC.fmtPdfDateShort(po.orderDate || ''),
            po.orderType === 'finish' ? 'Finish' : 'Grey',
            po.qualityName || '-',
            po.weaverName || '-',
            po.brokerName || 'DIRECT',
            (po.qty ? (Math.round(po.qty).toLocaleString('en-IN') + ' ' + (po.unit || 'Pcs')) : '-') + (po.rate ? (' @ Rs.' + Math.round(po.rate).toLocaleString('en-IN')) : ''),
            stLabel + (po.remark ? (' | ' + po.remark) : '')
        ]);
    });

    pdf.autoTable({
        head: [['Date', 'Type', 'Quality Name', 'Weaver / Mill / Party', 'Broker', 'Qty & Rate', 'Status / Remark']],
        body: rows,
        foot: [['TOTAL', '', list.length + ' Orders', '', '', (totPcs ? totPcs.toLocaleString('en-IN') + ' Pcs ' : '') + (totMtrs ? Math.round(totMtrs).toLocaleString('en-IN') + ' Mts' : ''), '']],
        startY: 59,
        tableWidth: pageW - (M * 2),
        margin: { left: M, right: M, top: 16, bottom: 24 },
        theme: 'grid',
        styles: { fontSize: 7.5, cellPadding: 3, font: 'helvetica', textColor: R.tableText, lineColor: R.tableBorder, lineWidth: 0.45, overflow: 'linebreak' },
        headStyles: { fillColor: R.tableHeadBg, textColor: R.tableHeadText, fontStyle: 'bold', fontSize: 7.5 },
        footStyles: { fillColor: R.defaultFootBg, textColor: R.defaultFootText, fontStyle: 'bold', fontSize: 7.5 },
        columnStyles: {
            0: { cellWidth: 46 },
            1: { cellWidth: 36 },
            5: { halign: 'right' }
        },
        didDrawPage: function () {
            pdf.setDrawColor(...R.footerRule);
            pdf.setLineWidth(0.4);
            pdf.line(M, pageH - 16, pageW - M, pageH - 16);
            pdf.setFont('helvetica', 'normal');
            pdf.setFontSize(TY.footerSize);
            pdf.setTextColor(...R.footerText);
            pdf.text('Generated: ' + genDt, M, pageH - 7);
            pdf.text('Page ' + pdf.internal.getNumberOfPages() + ' of ' + totalPagesToken + '  |  Durga Sarees', pageW - M, pageH - 7, { align: 'right' });
        }
    });
    if (typeof pdf.putTotalPages === 'function') pdf.putTotalPages(totalPagesToken);

    var fileName = 'DurgaSarees_' + typeFlt + '_Orders_' + grpMode + '.pdf';
    if (mode === 'print') {
        window.open(URL.createObjectURL(pdf.output('blob')), '_blank');
        return;
    }
    var isNative = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
    var fsPlugin = isNative ? (window.CapacitorFilesystem || (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Filesystem)) : null;
    var sharePlugin = isNative ? (window.CapacitorShare || (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Share)) : null;
    if (isNative && fsPlugin && sharePlugin) {
        try {
            var b64 = pdf.output('datauristring').split(',')[1];
            var wr = await fsPlugin.writeFile({ path: fileName, data: b64, directory: 'CACHE' });
            await (window.safeNativeShare ? window.safeNativeShare(sharePlugin, { title: fileName, files: [wr.uri] }) : sharePlugin.share({ title: fileName, files: [wr.uri] }));
            return;
        } catch (e) { }
    }
    var blob = pdf.output('blob');
    var fObj = new File([blob], fileName, { type: 'application/pdf' });
    if (navigator.canShare && navigator.canShare({ files: [fObj] })) {
        try { await navigator.share({ title: fileName, files: [fObj] }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { document.body.removeChild(a); }, 1000);
};

window.loadCRMPurchaseOrders = async function () {
    if (!window.hasCRMAccess || !window.hasCRMAccess()) return;
    var area = document.getElementById('crmHubContentArea');
    if (!area) return;
    area.innerHTML = '<div style="text-align:center; padding:30px; color:#64748b; font-size:12px;"><i class="fas fa-spinner fa-spin" style="color:var(--myntra-pink);"></i> Loading Grey &amp; Finish Orders &amp; checking Software Tally...</div>';

    if (!window._mjData && typeof window.loadMillJobWorkData === 'function') {
        try { await window.loadMillJobWorkData(false); } catch (e) { }
    }

    try {
        var token = (typeof getCachedAuthToken === 'function') ? await getCachedAuthToken(false) : '';
        var headers = token ? { Authorization: 'Bearer ' + token } : {};
        var res = await fetch('https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/PurchaseOrders?orderBy=createdAt%20desc&pageSize=150', { headers: headers });
        var raw = res.ok ? await res.json() : {};
        var docs = (raw.documents || []).map(function (d) {
            var f = d.fields || {};
            var str = function (k) { return (f[k] && f[k].stringValue) ? f[k].stringValue : ''; };
            var num = function (k) { return (f[k] && (f[k].doubleValue !== undefined || f[k].integerValue !== undefined)) ? Number(f[k].doubleValue ?? f[k].integerValue) : 0; };
            var ignored = [];
            try { ignored = JSON.parse(str('ignoredBillsJson') || '[]'); } catch (e) { }
            return {
                id: str('id') || d.name.split('/').pop(),
                orderType: (str('orderType') || 'grey').toLowerCase(),
                qualityName: str('qualityName'),
                qty: num('qty'),
                unit: str('unit') || 'Pcs',
                rate: num('rate'),
                brokerName: str('brokerName') || 'DIRECT',
                weaverName: str('weaverName'),
                weaverCode: str('weaverCode'),
                weaverPhone: str('weaverPhone'),
                orderDate: str('orderDate'),
                dueDate: str('dueDate'),
                remark: str('remark'),
                status: str('status') || 'pending',
                talliedBillNo: str('talliedBillNo'),
                talliedSource: str('talliedSource'),
                talliedDate: str('talliedDate'),
                talliedParty: str('talliedParty'),
                ignoredBills: Array.isArray(ignored) ? ignored : [],
                createdByName: str('createdByName')
            };
        });

        window._crmPurchaseOrdersById = {};
        docs.forEach(function (po) { window._crmPurchaseOrdersById[po.id] = po; });

        var typeFlt = window._crmPoTypeFilter || 'all';
        var stFlt = window._crmPoStatusFilter || 'pending';
        var grpMode = window._crmPoGroupMode || 'broker';
        var srch = String(window._crmPoSearch || '').trim().toLowerCase();

        var pendCnt = docs.filter(function (x) { return x.status !== 'cleared'; }).length;
        var clearCnt = docs.filter(function (x) { return x.status === 'cleared'; }).length;
        var greyCnt = docs.filter(function (x) { return (stFlt === 'all' || (stFlt === 'cleared' ? x.status === 'cleared' : x.status !== 'cleared')) && x.orderType === 'grey'; }).length;
        var finCnt = docs.filter(function (x) { return (stFlt === 'all' || (stFlt === 'cleared' ? x.status === 'cleared' : x.status !== 'cleared')) && x.orderType === 'finish'; }).length;

        var filtered = docs.filter(function (po) {
            if (stFlt === 'pending' && po.status === 'cleared') return false;
            if (stFlt === 'cleared' && po.status !== 'cleared') return false;
            if (typeFlt !== 'all' && po.orderType !== typeFlt) return false;
            if (srch) {
                var hay = [po.qualityName, po.weaverName, po.brokerName, po.remark, po.talliedBillNo].join(' ').toLowerCase();
                if (!hay.includes(srch)) return false;
            }
            return true;
        });

        // Group sorting
        if (grpMode === 'broker') {
            filtered.sort(function (a, b) {
                var ba = String(a.brokerName || 'DIRECT').toUpperCase();
                var bb = String(b.brokerName || 'DIRECT').toUpperCase();
                if (ba !== bb) return ba.localeCompare(bb);
                return String(b.orderDate || '').localeCompare(String(a.orderDate || ''));
            });
        } else if (grpMode === 'weaver') {
            filtered.sort(function (a, b) {
                var wa = String(a.weaverName || 'DIRECT').toUpperCase();
                var wb = String(b.weaverName || 'DIRECT').toUpperCase();
                if (wa !== wb) return wa.localeCompare(wb);
                return String(b.orderDate || '').localeCompare(String(a.orderDate || ''));
            });
        }
        window._crmFilteredPurchaseOrders = filtered;

        var mj = window._mjData || null;
        var tallyMatchesCount = 0;

        var renderOrderCard = function (po) {
            var isClr = (po.status === 'cleared');
            var matches = (!isClr && mj) ? window._findMatchingErpEntriesForOrder(po, mj) : [];
            if (matches.length > 0) tallyMatchesCount++;

            var tallyBannerHtml = '';
            if (matches.length > 0) {
                var m0 = matches[0];
                var unitIsMtr = /mtr|meter/i.test(String(po.unit || ''));
                var matchedQty = unitIsMtr ? (m0.mts > 0 ? m0.mts : m0.pcs) : (m0.pcs > 0 ? m0.pcs : m0.mts);
                var qtyCmpTxt = (po.qty > 0 || matchedQty > 0)
                    ? (' • Ordered: <b>' + (po.qty ? (Number(po.qty).toLocaleString('en-IN') + ' ' + escHtml(po.unit)) : '-') + '</b> vs Bill Qty: <b>' + (matchedQty ? (Number(matchedQty).toLocaleString('en-IN') + ' ' + escHtml(unitIsMtr && m0.mts > 0 ? 'Mtrs' : (m0.pcs > 0 ? 'Pcs' : 'Mtrs'))) : '-') + '</b>')
                    : '';
                var canPartial = Boolean(po.qty > 0 && matchedQty > 0 && matchedQty < po.qty);
                tallyBannerHtml = '<div style="margin-top:6px; background:#ecfdf5; border:1.5px solid #10b981; border-radius:7px; padding:6px 8px; display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">'
                    + '  <div style="font-size:10.5px; color:#065f46; line-height:1.35;">'
                    + '    <b>🔔 Software Entry Found (' + escHtml(m0.source) + '):</b> Bill/Ch <b>#' + escHtml(m0.billNo) + '</b> (' + escHtml(m0.date) + ') • ' + escHtml(m0.party) + ' • ' + escHtml(m0.quality)
                    + qtyCmpTxt
                    + (m0.rate ? (' @ ₹' + Math.round(m0.rate).toLocaleString('en-IN')) : '')
                    + '  </div>'
                    + '  <div style="display:flex; gap:4px; flex-wrap:wrap;">'
                    + '    <button type="button" onclick="window.tallyAndClearPurOrder(\'' + escHtml(po.id) + '\', \'' + escHtml(m0.billNo) + '\', \'' + escHtml(m0.source) + '\', \'' + escHtml(m0.date) + '\', \'' + escHtml(m0.party) + '\')" style="background:#059669; color:#fff; border:none; padding:4px 8px; border-radius:5px; font-size:10px; font-weight:800; cursor:pointer;">✅ Full Clear</button>'
                    + (canPartial ? ('    <button type="button" onclick="window.partialReceivePurOrder(\'' + escHtml(po.id) + '\', \'' + escHtml(m0.billNo) + '\', \'' + escHtml(m0.source) + '\', \'' + escHtml(m0.date) + '\', \'' + escHtml(m0.party) + '\', ' + Number(matchedQty) + ', \'' + escHtml(m0.entryKey) + '\')" style="background:#d97706; color:#fff; border:none; padding:4px 8px; border-radius:5px; font-size:10px; font-weight:800; cursor:pointer;">📦 Partial Received (-' + Number(matchedQty) + ')</button>') : '')
                    + '    <button type="button" onclick="window.ignorePurOrderTallyMatch(\'' + escHtml(po.id) + '\', \'' + escHtml(m0.entryKey) + '\')" style="background:#fff; color:#64748b; border:1px solid #cbd5e1; padding:4px 6px; border-radius:5px; font-size:10px; font-weight:600; cursor:pointer;">Ignore</button>'
                    + '  </div>'
                    + '</div>';
            }

            var typeBadge = po.orderType === 'finish'
                ? '<span style="background:#fce7f3; color:#be185d; padding:1px 6px; border-radius:4px; font-size:9.5px; font-weight:800;">✨ FINISH</span>'
                : '<span style="background:#ffedd5; color:#c2410c; padding:1px 6px; border-radius:4px; font-size:9.5px; font-weight:800;">🧵 GREY</span>';
            var stBadge = isClr
                ? '<span style="background:#dcfce7; color:#15803d; padding:1px 6px; border-radius:4px; font-size:9.5px; font-weight:800;">✅ Cleared' + (po.talliedBillNo ? (' #' + escHtml(po.talliedBillNo)) : '') + '</span>'
                : '<span style="background:#fef3c7; color:#b45309; padding:1px 6px; border-radius:4px; font-size:9.5px; font-weight:800;">⏳ Pending</span>';

            return '<div style="border:1px solid ' + (matches.length > 0 ? '#10b981' : (isClr ? '#bbf7d0' : '#fed7aa')) + '; background:' + (isClr ? '#f8fafc' : '#fff') + '; border-radius:9px; padding:9px 10px; margin-bottom:7px;">'
                + '  <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:6px; flex-wrap:wrap;">'
                + '    <div style="min-width:0; flex:1;">'
                + '      <div style="display:flex; align-items:center; gap:5px; flex-wrap:wrap;">'
                + typeBadge + ' ' + stBadge
                + '        <span style="font-weight:800; font-size:12.5px; color:#0f172a;">' + escHtml(po.qualityName) + '</span>'
                + '      </div>'
                + '      <div style="font-size:10.5px; color:#475569; margin-top:3px; display:flex; gap:8px; flex-wrap:wrap;">'
                + (po.weaverName ? ('<span>🏭 <b>' + escHtml(po.weaverName) + '</b></span>') : '')
                + '        <span>🤝 Broker: <b>' + escHtml(po.brokerName || 'DIRECT') + '</b></span>'
                + (po.qty ? ('<span>📦 <b>' + Number(po.qty).toLocaleString('en-IN') + ' ' + escHtml(po.unit) + '</b></span>') : '')
                + (po.rate ? ('<span>₹ <b>' + Math.round(po.rate).toLocaleString('en-IN') + '</b></span>') : '')
                + (po.orderDate ? ('<span>📅 ' + escHtml(po.orderDate) + '</span>') : '')
                + '      </div>'
                + (po.remark ? ('<div style="font-size:10.5px; color:#64748b; margin-top:2px;">📝 ' + escHtml(po.remark) + '</div>') : '')
                + '    </div>'
                + '    <div style="display:flex; gap:4px; align-items:center; flex-wrap:wrap;">'
                + '      <button type="button" onclick="window.sharePurOrderWhatsApp(\'' + escHtml(po.id) + '\', \'broker\')" title="Send WhatsApp to Broker" style="background:#25d366; color:#fff; border:none; padding:4px 7px; border-radius:5px; font-size:10px; font-weight:700; cursor:pointer;"><i class="fab fa-whatsapp"></i> Broker</button>'
                + (po.weaverPhone ? ('<button type="button" onclick="window.sharePurOrderWhatsApp(\'' + escHtml(po.id) + '\', \'weaver\')" title="Send WhatsApp to Weaver/Mill" style="background:#15803d; color:#fff; border:none; padding:4px 7px; border-radius:5px; font-size:10px; font-weight:700; cursor:pointer;"><i class="fab fa-whatsapp"></i> Party</button>') : '')
                + (isClr
                    ? '<button type="button" onclick="window.togglePurOrderStatus(\'' + escHtml(po.id) + '\', \'pending\')" style="background:#fef3c7; color:#92400e; border:1px solid #fcd34d; padding:4px 7px; border-radius:5px; font-size:10px; font-weight:700; cursor:pointer;">↺ Reopen</button>'
                    : '<button type="button" onclick="window.togglePurOrderStatus(\'' + escHtml(po.id) + '\', \'cleared\')" style="background:#dcfce7; color:#15803d; border:1px solid #86efac; padding:4px 7px; border-radius:5px; font-size:10px; font-weight:700; cursor:pointer;">✓ Clear</button>')
                + '      <button type="button" onclick="window.deletePurOrder(\'' + escHtml(po.id) + '\')" title="Delete" style="background:#fff; color:#dc2626; border:1px solid #fecaca; padding:4px 6px; border-radius:5px; font-size:10px; cursor:pointer;"><i class="fas fa-trash"></i></button>'
                + '    </div>'
                + '  </div>'
                + tallyBannerHtml
                + '</div>';
        };

        var cardsHtml = '';
        if (filtered.length > 0) {
            if (grpMode === 'broker' || grpMode === 'weaver') {
                var lastG = null;
                filtered.forEach(function (po) {
                    var gLbl = (grpMode === 'broker')
                        ? ('🤝 Broker: ' + (po.brokerName || 'DIRECT'))
                        : ('🏭 Weaver / Party: ' + (po.weaverName || 'DIRECT / UNSPECIFIED'));
                    if (gLbl !== lastG) {
                        lastG = gLbl;
                        cardsHtml += '<div style="font-size:11px; font-weight:800; color:#9a3412; background:#fff7ed; border:1px solid #fed7aa; padding:4px 8px; border-radius:6px; margin:8px 0 5px 0;">' + escHtml(gLbl) + '</div>';
                    }
                    cardsHtml += renderOrderCard(po);
                });
            } else {
                cardsHtml = filtered.map(renderOrderCard).join('');
            }
        } else {
            cardsHtml = '<div style="text-align:center; padding:28px 10px; color:#94a3b8; font-size:12px;">No Grey / Finish purchase orders in this filter. Tap <b>+ New Order</b> above or tick <b>🛒 Order</b> inside <b>+Work</b>!</div>';
        }

        var stBtn = function (val, lbl) {
            var act = stFlt === val;
            return '<button type="button" onclick="window._crmPoStatusFilter=\'' + val + '\'; window.loadCRMPurchaseOrders();" style="padding:3px 8px; border-radius:12px; font-size:10.5px; font-weight:700; cursor:pointer; border:1px solid ' + (act ? 'var(--myntra-pink)' : '#cbd5e1') + '; background:' + (act ? 'var(--myntra-pink)' : '#fff') + '; color:' + (act ? '#fff' : '#475569') + ';">' + lbl + '</button>';
        };
        var tpBtn = function (val, lbl) {
            var act = typeFlt === val;
            return '<button type="button" onclick="window._crmPoTypeFilter=\'' + val + '\'; window.loadCRMPurchaseOrders();" style="padding:3px 8px; border-radius:12px; font-size:10.5px; font-weight:700; cursor:pointer; border:1px solid ' + (act ? '#c2410c' : '#cbd5e1') + '; background:' + (act ? '#fff7ed' : '#fff') + '; color:' + (act ? '#c2410c' : '#475569') + ';">' + lbl + '</button>';
        };

        var isAddOpen = Boolean(window._crmPoAddOpen);
        var todayIso = new Date().toISOString().slice(0, 10);
        var addFormHtml = ''
            + '<div id="crmInlinePoFormBox" style="display:' + (isAddOpen ? 'flex' : 'none') + '; flex-direction:column; gap:6px; border:1.5px solid #fb923c; background:#fff7ed; border-radius:9px; padding:9px 10px; margin-bottom:8px;">'
            + '  <div style="font-size:11.5px; font-weight:800; color:#9a3412;">+ New Grey / Finish Purchase Order</div>'
            + '  <div style="display:grid; grid-template-columns:0.8fr 1.2fr; gap:6px;">'
            + '    <select id="crmInlinePoType" style="padding:6px; border:1px solid #fdba74; border-radius:6px; font-size:11.5px; font-weight:700; background:#fff;">'
            + '      <option value="grey">🧵 Grey Order</option>'
            + '      <option value="finish">✨ Finish Order</option>'
            + '    </select>'
            + '    <input type="text" id="crmInlinePoQual" list="crmInlinePoQualList" placeholder="Quality Name *" style="padding:6px 8px; border:1px solid #fdba74; border-radius:6px; font-size:11.5px; font-weight:600; background:#fff;">'
            + '    <datalist id="crmInlinePoQualList"></datalist>'
            + '  </div>'
            + '  <div style="display:grid; grid-template-columns:1fr 0.7fr 1fr; gap:6px;">'
            + '    <input type="number" id="crmInlinePoQty" placeholder="Qty" style="padding:6px 8px; border:1px solid #fdba74; border-radius:6px; font-size:11.5px; background:#fff;">'
            + '    <select id="crmInlinePoUnit" style="padding:6px; border:1px solid #fdba74; border-radius:6px; font-size:11px; background:#fff;"><option value="Pcs">Pcs</option><option value="Mtrs">Mtrs</option><option value="Taka">Taka</option></select>'
            + '    <input type="number" id="crmInlinePoRate" placeholder="Rate ₹" style="padding:6px 8px; border:1px solid #fdba74; border-radius:6px; font-size:11.5px; background:#fff;">'
            + '  </div>'
            + '  <div style="display:grid; grid-template-columns:1fr 1fr; gap:6px;">'
            + '    <input type="text" id="crmInlinePoBroker" list="crmInlinePoBrokerList" placeholder="Broker / DIRECT" value="DIRECT" style="padding:6px 8px; border:1px solid #fdba74; border-radius:6px; font-size:11.5px; background:#fff;">'
            + '    <datalist id="crmInlinePoBrokerList"></datalist>'
            + '    <input type="text" id="crmInlinePoWeaver" list="crmInlinePoPartyList" placeholder="Weaver / Mill / Supplier" style="padding:6px 8px; border:1px solid #fdba74; border-radius:6px; font-size:11.5px; background:#fff;">'
            + '    <datalist id="crmInlinePoPartyList"></datalist>'
            + '  </div>'
            + '  <div style="display:grid; grid-template-columns:0.85fr 1.15fr; gap:6px;">'
            + '    <input type="date" id="crmInlinePoDate" value="' + todayIso + '" style="padding:5px 6px; border:1px solid #fdba74; border-radius:6px; font-size:11px; background:#fff;">'
            + '    <input type="text" id="crmInlinePoRemark" placeholder="Cut / Shade / Delivery note" style="padding:6px 8px; border:1px solid #fdba74; border-radius:6px; font-size:11.5px; background:#fff;">'
            + '  </div>'
            + '  <div style="display:flex; gap:6px; justify-content:flex-end;">'
            + '    <button type="button" onclick="window._crmPoAddOpen=false; document.getElementById(\'crmInlinePoFormBox\').style.display=\'none\';" style="padding:5px 10px; border:1px solid #cbd5e1; background:#fff; color:#475569; border-radius:6px; font-size:11px; font-weight:700; cursor:pointer;">Cancel</button>'
            + '    <button type="button" onclick="window._crmSaveInlinePurchaseOrder()" style="padding:5px 14px; border:none; background:#ea580c; color:#fff; border-radius:6px; font-size:11px; font-weight:800; cursor:pointer;">Save Order</button>'
            + '  </div>'
            + '</div>';

        area.innerHTML = ''
            + '<div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap; margin-bottom:6px;">'
            + '  <div style="display:flex; gap:4px; flex-wrap:wrap;">'
            + stBtn('pending', '⏳ Pending (' + pendCnt + ')')
            + stBtn('cleared', '✅ Cleared (' + clearCnt + ')')
            + stBtn('all', 'All (' + docs.length + ')')
            + '  </div>'
            + '  <div style="display:flex; gap:4px; align-items:center; flex-wrap:wrap;">'
            + '    <button type="button" onclick="window.exportPurOrdersPDF(\'share\')" style="background:#be185d; color:#fff; border:none; padding:4px 8px; border-radius:6px; font-size:10.5px; font-weight:700; cursor:pointer;"><i class="fas fa-file-pdf"></i> A4 PDF</button>'
            + '    <button type="button" onclick="window.exportPurOrdersPDF(\'print\')" style="background:#f1f5f9; color:#334155; border:1px solid #cbd5e1; padding:4px 8px; border-radius:6px; font-size:10.5px; font-weight:700; cursor:pointer;"><i class="fas fa-print"></i></button>'
            + '    <button type="button" onclick="window._crmPoAddOpen=!window._crmPoAddOpen; var f=document.getElementById(\'crmInlinePoFormBox\'); if(f) f.style.display=window._crmPoAddOpen?\'flex\':\'none\'; if(window._crmPoAddOpen && typeof window._populateCrmPurQualityDatalist===\'function\') window._populateCrmPurQualityDatalist();" style="background:#ea580c; color:#fff; border:none; padding:4px 10px; border-radius:6px; font-size:10.5px; font-weight:800; cursor:pointer;">+ New Order</button>'
            + '  </div>'
            + '</div>'
            + '<div style="display:flex; justify-content:space-between; align-items:center; gap:5px; flex-wrap:wrap; margin-bottom:7px;">'
            + '  <div style="display:flex; gap:4px; flex-wrap:wrap;">'
            + tpBtn('all', 'All') + tpBtn('grey', '🧵 Grey (' + greyCnt + ')') + tpBtn('finish', '✨ Finish (' + finCnt + ')')
            + '  </div>'
            + '  <div style="display:flex; gap:4px; align-items:center;">'
            + '    <select onchange="window._crmPoGroupMode=this.value; window.loadCRMPurchaseOrders();" style="padding:3px 6px; border:1px solid #cbd5e1; border-radius:6px; font-size:10.5px; font-weight:700; background:#fff; color:#334155;">'
            + '      <option value="broker"' + (grpMode === 'broker' ? ' selected' : '') + '>🤝 Broker-Wise</option>'
            + '      <option value="weaver"' + (grpMode === 'weaver' ? ' selected' : '') + '>🏭 Weaver / Party-Wise</option>'
            + '      <option value="flat"' + (grpMode === 'flat' ? ' selected' : '') + '>📋 Latest First</option>'
            + '    </select>'
            + '    <input type="text" value="' + escHtml(window._crmPoSearch || '') + '" placeholder="🔍 Quality / Party..." oninput="window._crmPoSearch=this.value; clearTimeout(window._poSrchTmr); window._poSrchTmr=setTimeout(window.loadCRMPurchaseOrders, 220);" style="width:120px; padding:3px 7px; border:1px solid #cbd5e1; border-radius:6px; font-size:10.5px; outline:none;">'
            + '  </div>'
            + '</div>'
            + (tallyMatchesCount > 0 ? '<div style="background:#ecfdf5; border:1px solid #6ee7b7; color:#065f46; padding:5px 8px; border-radius:7px; font-size:11px; font-weight:700; margin-bottom:7px;">🔔 ' + tallyMatchesCount + ' Pending Order(s) matched recent Software Purchase entries — review &amp; tap <b>✅ Tally &amp; Clear</b> below!</div>' : '')
            + addFormHtml
            + cardsHtml;

        if (isAddOpen && typeof window._populateCrmPurQualityDatalist === 'function') {
            window._populateCrmPurQualityDatalist();
        }
    } catch (e) {
        area.innerHTML = '<div style="padding:20px; color:#dc2626; font-size:12px;">Failed to load Purchase Orders: ' + escHtml(e.message) + '</div>';
    }
};
