// ====================================
// PRODUCT DETAILS MODAL (VIEW / EDIT)
// ====================================
window.openProductDetailsModal = function (pid, event) {
    if (event) event.stopPropagation();

    var p = allProducts.find(x => x.id === pid);
    if (!p) return;

    var cv = document.getElementById('pdCustomerView');
    var av = document.getElementById('pdAdminView');

    if (window.isAdminMode) {
        cv.style.display = 'none';
        av.style.display = 'flex';

        var secSelect = document.getElementById('editProdSection');
        if (secSelect) {
            var secHtml = '';
            (window.appSections || window.DEFAULT_SECTIONS).forEach(s => {
                var isSel = (s.id === (p.section || 'sarees')) ? 'selected' : '';
                secHtml += `<option value="${s.id}" ${isSel}>${esc(s.name)}</option>`;
            });
            secSelect.innerHTML = secHtml;
        }

        document.getElementById('editProdId').value = p.id;
        document.getElementById('editProdCat').value = p.cat || '';
        document.getElementById('editProdName').value = p.name || '';
        document.getElementById('editProdPrice').value = p.price || '';
        var dispB2b = Number(p.b2bPrice) || 0;
        var dispSb2b = Number(p.superB2bPrice) || 0;
        var isStaleModalB2b = (p.price > 0 && dispB2b > 0 && (dispB2b < p.price * 0.45 || dispB2b > p.price));
        var isStaleModalSb2b = (p.price > 0 && dispSb2b > 0 && (dispSb2b < p.price * 0.40 || dispSb2b > p.price));
        if ((isStaleModalB2b || isStaleModalSb2b) && typeof window.calcCategoryTierPrices === 'function') {
            var estModalTiers = window.calcCategoryTierPrices(p.cat, p.price, p.id);
            if (isStaleModalB2b && estModalTiers.b2bPrice > 0) dispB2b = estModalTiers.b2bPrice;
            if (isStaleModalSb2b && estModalTiers.superB2bPrice > 0) dispSb2b = estModalTiers.superB2bPrice;
        }
        var b2bInp = document.getElementById('editProdB2bPrice');
        if (b2bInp) b2bInp.value = dispB2b || '';
        var sb2bInp = document.getElementById('editProdSuperB2bPrice');
        if (sb2bInp) sb2bInp.value = dispSb2b || '';
        document.getElementById('editProdSku').value = p.sku || '';
        document.getElementById('editProdPacking').value = p.packing || '';
        document.getElementById('editProdMult').value = p.mult || 1;
        document.getElementById('editProdFabric').value = p.fabric || '';
        document.getElementById('editProdWork').value = p.work || '';
        document.getElementById('editProdJari').value = p.jari || '';
        document.getElementById('editProdPallu').value = p.pallu || '';
        document.getElementById('editProdBorder').value = p.border || '';
        document.getElementById('editProdBlouse').value = p.blouse || '';
        document.getElementById('editProdCut').value = p.cut || '';

    } else {
        av.style.display = 'none';
        cv.style.display = 'flex';

        var fields = [
            { label: 'Category', val: p.cat },
            { label: 'Fabric', val: p.fabric },
            { label: 'Work', val: p.work },
            { label: 'Cut', val: p.cut },
            { label: 'Jari', val: p.jari },
            { label: 'Pallu', val: p.pallu },
            { label: 'Border', val: p.border },
            { label: 'Blouse', val: p.blouse },
            { label: 'Packing', val: p.packing },
            { label: 'Colours Matching', val: p.mult ? (p.mult + (p.mult > 1 ? ' Colours Set' : ' Colour')) : '' },
            { label: 'SKU', val: p.sku }
        ];
        if (window.hasCRMAccess && window.hasCRMAccess()) {
            if (window.activePricingTier === 'super_b2b' && (p.superB2bPrice > 0 || p.b2bPrice > 0)) {
                fields.unshift({ label: 'Super B2B Rate (Col AC)', val: '₹' + (p.superB2bPrice || p.b2bPrice) });
            } else if (window.activePricingTier === 'b2b' && p.b2bPrice > 0) {
                fields.unshift({ label: 'B2B Rate (Col AB)', val: '₹' + p.b2bPrice });
            }
        }

        var html = '';
        fields.forEach(f => {
            if (f.val && String(f.val).trim() !== "") {
                html += `
                <div style="display:flex; justify-content:space-between; padding-bottom:8px; border-bottom:1px solid #f0f0f0;">
                    <span style="color:#666;">${f.label}</span>
                    <span style="font-weight:600; color:#333; text-align:right;">${esc(f.val)}</span>
                </div>`;
            }
        });
        if (html === '') html = '<div style="text-align:center; color:#999;">No detailed specifications available.</div>';

        cv.innerHTML = html;
    }

    openModal('productDetailsModal');
};

window.saveProductDetails = async function () {
    if (!(window.isSuperAdmin || window.isAdmin)) return alert("Access Denied");
    var pid = document.getElementById('editProdId').value;
    var p = allProducts.find(x => x.id === pid);
    if (!p) return;

    var btn = document.getElementById('pdSaveBtn');
    btn.innerText = "Saving...";
    btn.disabled = true;

    var secSelect = document.getElementById('editProdSection');
    var sectionVal = secSelect ? secSelect.value : (p.section || 'sarees');
    var catInput = document.getElementById('editProdCat');
    var catVal = catInput ? catInput.value.trim() : (p.cat || '');

    var price = document.getElementById('editProdPrice').value.trim();
    var b2bVal = parseFloat(document.getElementById('editProdB2bPrice') ? document.getElementById('editProdB2bPrice').value : 0) || 0;
    var superB2bVal = parseFloat(document.getElementById('editProdSuperB2bPrice') ? document.getElementById('editProdSuperB2bPrice').value : 0) || 0;
    if ((b2bVal <= 0 || superB2bVal <= 0) && price) {
        var autoTiers = window.calcCategoryTierPrices ? window.calcCategoryTierPrices(catVal, price, p.id) : { b2bPrice: 0, superB2bPrice: 0 };
        if (b2bVal <= 0) b2bVal = autoTiers.b2bPrice;
        if (superB2bVal <= 0) superB2bVal = autoTiers.superB2bPrice;
    }
    var sku = document.getElementById('editProdSku').value.trim();
    var packing = document.getElementById('editProdPacking').value.trim();
    var mult = document.getElementById('editProdMult').value.trim();
    var fabric = document.getElementById('editProdFabric').value.trim();
    var work = document.getElementById('editProdWork').value.trim();
    var jari = document.getElementById('editProdJari').value.trim();
    var pallu = document.getElementById('editProdPallu').value.trim();
    var border = document.getElementById('editProdBorder').value.trim();
    var blouse = document.getElementById('editProdBlouse').value.trim();
    var cut = document.getElementById('editProdCut').value.trim();

    var safeNum = function (v, def) {
        var n = Number(v);
        return isFinite(n) ? n : def;
    };
    var patchPayload = {
        fields: {
            section: { stringValue: sectionVal },
            cat: { stringValue: catVal },
            price: { doubleValue: safeNum(price || 0, 0) },
            b2bPrice: { doubleValue: safeNum(b2bVal, 0) },
            superB2bPrice: { doubleValue: safeNum(superB2bVal, 0) },
            sku: { stringValue: sku },
            packing: { stringValue: packing },
            mult: { doubleValue: safeNum(mult || 1, 1) },
            fabric: { stringValue: fabric },
            work: { stringValue: work },
            jari: { stringValue: jari },
            pallu: { stringValue: pallu },
            border: { stringValue: border },
            blouse: { stringValue: blouse },
            cut: { stringValue: cut },
            updateTime: { timestampValue: new Date().toISOString() }
        }
    };

    var updateMask = "?updateMask.fieldPaths=section&updateMask.fieldPaths=cat&updateMask.fieldPaths=price&updateMask.fieldPaths=b2bPrice&updateMask.fieldPaths=superB2bPrice&updateMask.fieldPaths=sku&updateMask.fieldPaths=packing&updateMask.fieldPaths=mult&updateMask.fieldPaths=fabric&updateMask.fieldPaths=work&updateMask.fieldPaths=jari&updateMask.fieldPaths=pallu&updateMask.fieldPaths=border&updateMask.fieldPaths=blouse&updateMask.fieldPaths=cut&updateMask.fieldPaths=updateTime";
    var projId = (typeof firebaseConfig !== 'undefined' && firebaseConfig.projectId) ? firebaseConfig.projectId : 'durga-sarees';
    var baseDocsUrl = "https://firestore.googleapis.com/v1/projects/" + projId + "/databases/(default)/documents";

    var lastLookupErr = '';
    async function findLiveDocIdByName(prodName) {
        if (!prodName) return '';
        var qUrl = baseDocsUrl + ":runQuery";
        var qRes = await window.fetchWithRetry(qUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                structuredQuery: {
                    from: [{ collectionId: 'Products' }],
                    where: { fieldFilter: { field: { fieldPath: 'name' }, op: 'EQUAL', value: { stringValue: String(prodName) } } },
                    limit: 1
                }
            })
        }, 1);
        if (!qRes || !qRes.ok) {
            var qErrTxt = qRes ? await qRes.text().catch(function () { return ''; }) : 'No response';
            lastLookupErr = (qRes ? ('HTTP ' + qRes.status) : 'Network') + ': ' + qErrTxt.slice(0, 140);
            if (typeof window.logAppError === 'function') {
                window.logAppError('Product Details Lookup Error', prodName + ' | ' + lastLookupErr);
            }
            return '';
        }
        var rows = await qRes.json().catch(function () { return []; });
        if (Array.isArray(rows) && rows[0] && rows[0].document && rows[0].document.name) {
            return decodeURIComponent(rows[0].document.name.split('/').pop());
        }
        return '';
    }

    var loggedDetailsErr = false;
    try {
        var targetDocId = String(p.docId || '').trim();
        if (!targetDocId || targetDocId === 'undefined' || targetDocId === 'null') {
            if (typeof window.logAppError === 'function') {
                window.logAppError('Product Details Fallback', 'Missing local docId for ' + p.name + ' -> querying Firestore by name');
            }
            targetDocId = await findLiveDocIdByName(p.name);
            if (targetDocId) p.docId = targetDocId;
        }
        if (!targetDocId) {
            throw new Error(lastLookupErr || ("Missing Firestore document ID for " + p.name));
        }

        var url = baseDocsUrl + "/Products/" + encodeURIComponent(targetDocId) + updateMask;
        var resp = await window.fetchWithRetry(url, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(patchPayload)
        }, 1);

        if (resp && resp.status === 404 && p.name) {
            if (typeof window.logAppError === 'function') {
                window.logAppError('Product Details Fallback', 'HTTP 404 on docId ' + targetDocId + ' for ' + p.name + ' -> re-resolving docId');
            }
            var resolvedId = await findLiveDocIdByName(p.name);
            if (resolvedId && resolvedId !== targetDocId) {
                targetDocId = resolvedId;
                p.docId = resolvedId;
                url = baseDocsUrl + "/Products/" + encodeURIComponent(targetDocId) + updateMask;
                resp = await window.fetchWithRetry(url, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(patchPayload)
                }, 1);
            }
        }

        if (!resp || !resp.ok) {
            var rawErr = resp ? await resp.text().catch(function () { return ''; }) : 'No response';
            var cleanErr = rawErr;
            try {
                var ej = JSON.parse(rawErr);
                if (ej && ej.error && ej.error.message) cleanErr = ej.error.message;
            } catch (pe) { }
            var statusTag = resp ? ('HTTP ' + resp.status) : 'Network';
            var diagObj = window._lastAuthTokenDiag || {};
            var diagMsg = (resp && (resp.status === 401 || resp.status === 403)) ? (' | auth:' + JSON.stringify(diagObj)) : '';
            if (typeof window.logAppError === 'function') {
                window.logAppError('Product Details Save Error', statusTag + ' | ' + p.name + ' (docId:' + targetDocId + ') | super:' + Boolean(window.isSuperAdmin) + ' admin:' + Boolean(window.isAdmin) + ' | ' + String(cleanErr).slice(0, 180) + diagMsg);
                loggedDetailsErr = true;
            }
            if (resp && resp.status === 401) {
                throw new Error('HTTP 401 UNAUTHENTICATED: Firebase session is not active on this device. Please tap Menu (⋮) → Logout and login once with OTP. (' + String(cleanErr).slice(0, 100) + ')');
            }
            throw new Error(statusTag + ': ' + cleanErr);
        }

        // 1. Update Local Memory
        p.section = sectionVal;
        p.cat = catVal;
        p.price = parseFloat(price) || 0;
        p.b2bPrice = b2bVal;
        p.superB2bPrice = superB2bVal;
        p.sku = sku;
        p.packing = packing;
        p.mult = parseFloat(mult) || 1;
        p.fabric = fabric;
        p.work = work;
        p.jari = jari;
        p.pallu = pallu;
        p.border = border;
        p.blouse = blouse;
        p.cut = cut;

        try { localStorage.setItem("dsOfflineProducts", JSON.stringify(window.allProducts)); } catch (e) { }

        // 2. Refresh UI
        refreshCardUI(p.id);
        if (typeof applyFilter === 'function') applyFilter();

        // 3. Sync to Google Apps Script (Webhook) — fallback to createProduct if missing in sheet
        if (window.DS_APP_SCRIPT_URL) {
            fetch(window.DS_APP_SCRIPT_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                body: JSON.stringify({
                    action: 'updateProductDetailsFull',
                    productName: p.name,
                    section: p.section,
                    category: p.cat,
                    price: p.price,
                    b2bPrice: p.b2bPrice,
                    superB2bPrice: p.superB2bPrice,
                    sku: p.sku,
                    packing: p.packing,
                    mult: p.mult,
                    fabric: p.fabric,
                    work: p.work,
                    jari: p.jari,
                    pallu: p.pallu,
                    border: p.border,
                    blouse: p.blouse,
                    cut: p.cut
                })
            }).then(r => r.json()).then(data => {
                if (data && data.success === false) {
                    if (typeof window.logAppError === 'function') {
                        window.logAppError('Product Details Sheet Error', (data.msg || 'Unknown error') + ' | ' + p.name);
                    }
                    if (/not found/i.test(data.msg || '')) {
                        if (typeof window.logAppError === 'function') {
                            window.logAppError('Product Details Sheet Fallback', 'createProduct triggered for ' + p.name);
                        }
                        return fetch(window.DS_APP_SCRIPT_URL, {
                            method: 'POST',
                            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                            body: JSON.stringify({
                                action: 'createProduct',
                                docId: p.docId || '',
                                section: p.section || 'sarees',
                                category: p.cat || '',
                                name: p.name,
                                price: p.price,
                                b2bPrice: p.b2bPrice,
                                superB2bPrice: p.superB2bPrice,
                                packing: p.packing,
                                mult: p.mult,
                                fabric: p.fabric,
                                work: p.work,
                                jari: p.jari,
                                pallu: p.pallu,
                                border: p.border,
                                blouse: p.blouse,
                                cut: p.cut,
                                sku: p.sku,
                                gridUrl: p.gridUrl || '',
                                zoomUrl: p.zoomUrl || ''
                            })
                        }).then(function (cr) { return cr.text(); }).then(function (ct) {
                            try {
                                var cj = JSON.parse(ct || '{}');
                                if (cj && cj.success === false && typeof window.logAppError === 'function') {
                                    window.logAppError('Product Details Sheet Fallback Error', (cj.msg || ct.slice(0, 140)) + ' | ' + p.name);
                                }
                            } catch (ce) { }
                        }).catch(function (ce) {
                            if (typeof window.logAppError === 'function') {
                                window.logAppError('Product Details Sheet Fallback Error', (ce && ce.message ? ce.message : String(ce)) + ' | ' + p.name);
                            }
                        });
                    }
                }
            }).catch(e => {
                console.error("Apps Script Sync Failed", e);
                if (typeof window.logAppError === 'function') {
                    window.logAppError('Product Details Sheet Net Error', (e && e.message ? e.message : String(e)) + ' | ' + p.name);
                }
            });
        }

        closeModals();
        alert("Product Details Updated Successfully!");

    } catch (error) {
        if (!loggedDetailsErr && typeof window.logAppError === 'function') {
            window.logAppError('Product Details Save Error', (error && error.message ? error.message : String(error)) + ' | ' + (p ? p.name : pid));
        }
        alert("Failed to update product: " + error.message);
    } finally {
        btn.innerText = "Save Changes";
        btn.disabled = false;
    }
};
window.isSkuManuallyEdited = false;

window.generateSkuForProduct = function (name, cat, sec) {
    var secVal = (sec || 'sarees').toLowerCase();
    var prefix = "S";
    if (secVal === 'blouse') prefix = "B";
    else if (secVal === 'sarees') prefix = "S";
    else if (secVal) prefix = secVal.substring(0, 2).toUpperCase();

    var subCat = "GN";
    var num = String(name || '').replace(/[^0-9]/g, '');
    if (num === "") {
        var hash = 0;
        for (var i = 0; i < (name || '').length; i++) {
            hash = (name || '').charCodeAt(i) + ((hash << 5) - hash);
        }
        num = Math.abs(hash).toString().substring(0, 3);
        if (num.length < 3) num = Math.floor(100 + Math.random() * 900);
    }

    if (cat) {
        var cleanCat = cat.toUpperCase().trim();
        if (cleanCat.indexOf("TOPDYED") > -1 || cleanCat.indexOf("TOP DYED") > -1) subCat = "TD";
        else if (cleanCat.indexOf("PRINT") > -1) subCat = "PR";
        else if (cleanCat.indexOf("DYED") > -1 || cleanCat.indexOf("DYEING") > -1) subCat = "DY";
        else if (cleanCat.indexOf("DIGITAL") > -1) subCat = "DP";
        else if (cleanCat.indexOf("HANDLOOM") > -1) subCat = "HL";
        else if (cleanCat.indexOf("SILK") > -1) subCat = "SK";
        else subCat = cleanCat.substring(0, 2).replace(/[^A-Z]/g, '');
    }

    return (prefix + subCat + num).toUpperCase();
};

window.autoGenerateSku = function () {
    if (window.isSkuManuallyEdited) return;

    var secEl = document.getElementById('addProdSection');
    var secVal = secEl ? secEl.value : (window.activeSection || 'sarees');

    var catSelect = document.getElementById('addProdCat');
    var catVal = catSelect ? catSelect.value : "";
    var newCatInput = document.getElementById('addProdNewCatInput');
    var cat = (catVal === '__NEW__' && newCatInput) ? newCatInput.value : catVal;

    var name = document.getElementById('addProdName').value || "";
    if (!name) {
        document.getElementById('addProdSku').value = "";
        return;
    }

    document.getElementById('addProdSku').value = window.generateSkuForProduct(name, cat, secVal);
};

window.openAddProductModal = function () {
    window.isSkuManuallyEdited = false;

    // Populate sections in #addProdSection
    var secSelect = document.getElementById('addProdSection');
    if (secSelect) {
        var secHtml = '';
        (window.appSections || window.DEFAULT_SECTIONS).forEach(s => {
            var sel = (s.id === (window.activeSection || 'sarees')) ? 'selected' : '';
            secHtml += `<option value="${s.id}" ${sel}>${esc(s.name)}</option>`;
        });
        secSelect.innerHTML = secHtml;
    }

    window.updateAddProdCatDropdown();

    // Reset other fields
    document.getElementById('addProdClone').innerHTML = '<option value="">Select a product to clone details...</option>';
    document.getElementById('addProdName').value = '';
    document.getElementById('addProdPrice').value = '';
    var addB2b = document.getElementById('addProdB2bPrice');
    if (addB2b) { addB2b.value = ''; }
    var addSb2b = document.getElementById('addProdSuperB2bPrice');
    if (addSb2b) { addSb2b.value = ''; }
    document.getElementById('addProdPacking').value = '';
    document.getElementById('addProdMult').value = '1';
    document.getElementById('addProdFabric').value = '';
    document.getElementById('addProdWork').value = '';
    document.getElementById('addProdJari').value = '';
    document.getElementById('addProdPallu').value = '';
    document.getElementById('addProdBorder').value = '';
    document.getElementById('addProdBlouse').value = '';
    document.getElementById('addProdCut').value = '';
    document.getElementById('addProdSku').value = '';

    openModal('addProductModal');
};

window.updateAddProdCatDropdown = function () {
    var secSelect = document.getElementById('addProdSection');
    var selectedSec = secSelect ? secSelect.value : (window.activeSection || 'sarees');
    var catSelect = document.getElementById('addProdCat');
    if (!catSelect) return;

    var catSet = new Set();
    window.allProducts.forEach(p => {
        if ((p.section || 'sarees') === selectedSec && p.cat) catSet.add(p.cat);
    });

    var secDef = (window.appSections || []).find(s => s.id === selectedSec);
    if (secDef && Array.isArray(secDef.categories)) {
        secDef.categories.forEach(c => { if (c) catSet.add(c); });
    }

    var cats = Array.from(catSet).sort();
    var catHtml = '<option value="">Select a Category...</option>';
    cats.forEach(c => {
        catHtml += `<option value="${esc(c)}">${esc(c)}</option>`;
    });
    catHtml += '<option value="__NEW__" style="color:var(--myntra-pink); font-weight:bold;">+ Add New Category...</option>';
    catSelect.innerHTML = catHtml;

    var newCatInput = document.getElementById('addProdNewCatInput');
    if (newCatInput) {
        newCatInput.value = '';
        newCatInput.style.display = 'none';
    }
};

window.onAddProdCatChange = function () {
    var catSelect = document.getElementById('addProdCat');
    var cat = catSelect ? catSelect.value : '';
    var newCatInput = document.getElementById('addProdNewCatInput');
    if (cat === '__NEW__') {
        if (newCatInput) {
            newCatInput.style.display = 'block';
            newCatInput.focus();
        }
    } else {
        if (newCatInput) newCatInput.style.display = 'none';
    }

    var cloneSelect = document.getElementById('addProdClone');
    if (!cloneSelect) return;
    if (!cat || cat === '__NEW__') {
        cloneSelect.innerHTML = '<option value="">Select a product to clone details...</option>';
        return;
    }

    var secSelect = document.getElementById('addProdSection');
    var selectedSec = secSelect ? secSelect.value : (window.activeSection || 'sarees');
    var matches = window.allProducts.filter(p => (p.section || 'sarees') === selectedSec && p.cat === cat).sort((a, b) => a.name.localeCompare(b.name));
    var html = '<option value="">(None - Blank Product)</option>';
    matches.forEach(p => {
        html += `<option value="${p.id}">${p.name}</option>`;
    });
    cloneSelect.innerHTML = html;
    if (window.autoCalcAddProdTierPrices) window.autoCalcAddProdTierPrices();
};

window.calcCategoryTierPrices = function (category, retailPrice, excludeId) {
    var pPrice = parseFloat(retailPrice) || 0;
    if (pPrice <= 0) return { b2bPrice: 0, superB2bPrice: 0 };

    var cleanCat = String(category || '').trim().toLowerCase();
    var b2bSamples = [];
    var superSamples = [];

    function collectSamples(filterFn) {
        if (!Array.isArray(window.allProducts)) return;
        for (var i = 0; i < window.allProducts.length; i++) {
            var item = window.allProducts[i];
            if (!item || !item.price || !filterFn(item)) continue;
            if (excludeId && (item.id === excludeId || item.docId === excludeId)) continue;
            var ip = parseFloat(item.price) || 0;
            var ib = parseFloat(item.b2bPrice) || 0;
            var is_ = parseFloat(item.superB2bPrice) || 0;
            if (ip > 0) {
                if (ib > 0 && ib <= ip && (ip - ib) <= ip * 0.5) b2bSamples.push({ price: ip, tier: ib, ratio: ib / ip, diff: ip - ib });
                if (is_ > 0 && is_ <= ip && (ip - is_) <= ip * 0.55) superSamples.push({ price: ip, tier: is_, ratio: is_ / ip, diff: ip - is_ });
            }
        }
    }

    if (cleanCat) {
        collectSamples(p => p.cat && String(p.cat).trim().toLowerCase() === cleanCat);
    }

    // Fallback: if category has no samples, check all products
    if (b2bSamples.length === 0 || superSamples.length === 0) {
        collectSamples(p => true);
    }

    function estimateTier(samples) {
        if (!samples || samples.length === 0) return 0;
        var diffCounts = {};
        var bestDiff = 0, bestCount = 0;
        samples.forEach(s => {
            if (s.diff > 0) {
                var k = Math.round(s.diff);
                diffCounts[k] = (diffCounts[k] || 0) + 1;
                if (diffCounts[k] > bestCount) { bestCount = diffCounts[k]; bestDiff = k; }
            }
        });
        if (bestDiff > 0 && bestCount >= samples.length * 0.6 && pPrice > bestDiff) {
            return Math.round(pPrice - bestDiff);
        }
        var avgRatio = samples.reduce((sum, s) => sum + s.ratio, 0) / samples.length;
        return Math.round(pPrice * avgRatio);
    }

    return {
        b2bPrice: estimateTier(b2bSamples),
        superB2bPrice: estimateTier(superSamples)
    };
};

window.autoCalcAddProdTierPrices = function () {
    var catSelect = document.getElementById('addProdCat');
    var catSelectVal = catSelect ? catSelect.value.trim() : '';
    var newCatInput = document.getElementById('addProdNewCatInput');
    var cat = (catSelectVal === '__NEW__' && newCatInput) ? newCatInput.value.trim() : catSelectVal;
    var priceInput = document.getElementById('addProdPrice');
    var price = priceInput ? parseFloat(priceInput.value) : 0;

    if (!price || price <= 0) return;

    var tiers = window.calcCategoryTierPrices(cat, price);
    var b2bInput = document.getElementById('addProdB2bPrice');
    var superB2bInput = document.getElementById('addProdSuperB2bPrice');
    if (b2bInput) b2bInput.value = tiers.b2bPrice || '';
    if (superB2bInput) superB2bInput.value = tiers.superB2bPrice || '';
};

window.autoCalcEditProdTierPrices = function () {
    var catInput = document.getElementById('editProdCat');
    var cat = catInput ? catInput.value.trim() : '';
    var priceInput = document.getElementById('editProdPrice');
    var price = priceInput ? parseFloat(priceInput.value) : 0;

    if (!price || price <= 0) return;

    var editPid = document.getElementById('editProdId') ? document.getElementById('editProdId').value : undefined;
    var tiers = window.calcCategoryTierPrices(cat, price, editPid);
    var b2bInput = document.getElementById('editProdB2bPrice');
    var superB2bInput = document.getElementById('editProdSuperB2bPrice');
    if (b2bInput && tiers.b2bPrice > 0) b2bInput.value = tiers.b2bPrice;
    if (superB2bInput && tiers.superB2bPrice > 0) superB2bInput.value = tiers.superB2bPrice;
};

window.onAddProdCloneChange = function () {
    var pid = document.getElementById('addProdClone').value;
    if (!pid) return;

    var p = window.allProducts.find(x => x.id === pid);
    if (p) {
        document.getElementById('addProdPrice').value = p.price || '';
        var b2bEl = document.getElementById('addProdB2bPrice');
        var sb2bEl = document.getElementById('addProdSuperB2bPrice');
        if (b2bEl) b2bEl.value = p.b2bPrice || '';
        if (sb2bEl) sb2bEl.value = p.superB2bPrice || '';
        if (window.autoCalcAddProdTierPrices && (!p.b2bPrice || !p.superB2bPrice)) {
            window.autoCalcAddProdTierPrices();
        }
        document.getElementById('addProdPacking').value = p.packing || '';
        document.getElementById('addProdMult').value = p.mult || '1';
        document.getElementById('addProdFabric').value = p.fabric || '';
        document.getElementById('addProdWork').value = p.work || '';
        document.getElementById('addProdJari').value = p.jari || '';
        document.getElementById('addProdPallu').value = p.pallu || '';
        document.getElementById('addProdBorder').value = p.border || '';
        document.getElementById('addProdBlouse').value = p.blouse || '';
        document.getElementById('addProdCut').value = p.cut || '';
        document.getElementById('addProdSku').value = p.sku ? (p.sku + '-NEW') : '';
    }
};

window.submitNewProduct = async function () {
    if (!(window.isSuperAdmin || window.isAdmin)) return alert("Access Denied");

    var btn = event.currentTarget;

    var catSelect = document.getElementById('addProdCat');
    var catSelectVal = catSelect ? catSelect.value.trim() : '';
    var newCatInput = document.getElementById('addProdNewCatInput');
    var cat = (catSelectVal === '__NEW__' && newCatInput) ? newCatInput.value.trim() : catSelectVal;
    var secSelect = document.getElementById('addProdSection');
    var secVal = secSelect ? secSelect.value : (window.activeSection || 'sarees');

    var name = document.getElementById('addProdName').value.trim();
    var price = document.getElementById('addProdPrice').value.trim();
    var b2bInput = document.getElementById('addProdB2bPrice');
    var superB2bInput = document.getElementById('addProdSuperB2bPrice');
    var b2bVal = parseFloat(b2bInput ? b2bInput.value : 0) || 0;
    var superB2bVal = parseFloat(superB2bInput ? superB2bInput.value : 0) || 0;
    if (b2bVal <= 0 || superB2bVal <= 0) {
        var autoTiers = window.calcCategoryTierPrices ? window.calcCategoryTierPrices(cat, price) : { b2bPrice: 0, superB2bPrice: 0 };
        if (b2bVal <= 0) b2bVal = autoTiers.b2bPrice;
        if (superB2bVal <= 0) superB2bVal = autoTiers.superB2bPrice;
    }
    var packing = document.getElementById('addProdPacking').value.trim();
    var mult = document.getElementById('addProdMult').value.trim();
    var fabric = document.getElementById('addProdFabric').value.trim();
    var work = document.getElementById('addProdWork').value.trim();
    var jari = document.getElementById('addProdJari').value.trim();
    var pallu = document.getElementById('addProdPallu').value.trim();
    var border = document.getElementById('addProdBorder').value.trim();
    var blouse = document.getElementById('addProdBlouse').value.trim();
    var cut = document.getElementById('addProdCut').value.trim();
    var sku = document.getElementById('addProdSku').value.trim();

    if (!cat || !name || !price) {
        return alert("Category, Name, and Price are required.");
    }

    var gridUrl = "Grid/" + cat + "/" + name + "/";
    var zoomUrl = gridUrl;

    var payload = {
        fields: {
            name: { stringValue: name },
            cat: { stringValue: cat },
            section: { stringValue: secVal },
            price: { doubleValue: Number(price || 0) },
            b2bPrice: { doubleValue: Number(b2bVal) },
            superB2bPrice: { doubleValue: Number(superB2bVal) },
            packing: { stringValue: packing },
            mult: { doubleValue: Number(mult || 1) },
            fabric: { stringValue: fabric },
            work: { stringValue: work },
            jari: { stringValue: jari },
            pallu: { stringValue: pallu },
            border: { stringValue: border },
            blouse: { stringValue: blouse },
            cut: { stringValue: cut },
            sku: { stringValue: sku },
            gridUrl: { stringValue: gridUrl },
            zoomUrl: { stringValue: zoomUrl },
            stock: { mapValue: { fields: { DIRECT: { integerValue: "999" } } } }
        }
    };

    try {
        btn.innerText = "Creating...";
        btn.disabled = true;

        // 1. Create in Firestore
        var fbRes = await window.fetchWithRetry("https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/Products", {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        }, 2);

        if (!fbRes.ok) {
            var fbErr = await fbRes.json().catch(function () { return {}; });
            var fbErrMsg = fbErr.error ? fbErr.error.message : "Permission Denied. Check Rules.";
            if (typeof window.logAppError === 'function') {
                window.logAppError('Create Product Error', 'HTTP ' + fbRes.status + ' | ' + name + ' | ' + fbErrMsg);
            }
            if (fbRes.status === 401) {
                throw new Error('HTTP 401 UNAUTHENTICATED: Firebase session not active. Tap Menu (⋮) → Logout and re-login with OTP.');
            }
            throw new Error("Firestore " + fbRes.status + ": " + fbErrMsg);
        }
        var fbData = await fbRes.json();

        var newDocId = fbData.name.split('/').pop();
        var localPid = "p_" + Date.now();

        // Process pending shared images
        if (window.pendingSharedImages && window.pendingSharedImages.length > 0) {
            window.tempCamDocId = newDocId;
            window.tempCamPid = localPid;
            window.tempCamProductName = name;
            window.tempCamIsNewProduct = true; // This is a NEW product
            window.lastRenderedDesignNames = ""; // Clear out previous product's cache!
            window.sharedImagePasteIndex = 0;

            // Allow modal to close and state to settle before popping open the camera preview
            setTimeout(window.showNextSharedImagePreview, 500);
        }

        // 2. Transaction Safe: Notify Apps Script Webhook
        if (window.DS_APP_SCRIPT_URL) {
            try {
                await fetch(window.DS_APP_SCRIPT_URL, {
                    method: 'POST',
                    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                    body: JSON.stringify({
                        action: 'createProduct',
                        docId: newDocId,
                        section: secVal,
                        category: cat,
                        name: name,
                        price: parseFloat(price),
                        b2bPrice: b2bVal,
                        superB2bPrice: superB2bVal,
                        packing: packing,
                        mult: parseFloat(mult || "1"),
                        fabric: fabric,
                        work: work,
                        jari: jari,
                        pallu: pallu,
                        border: border,
                        blouse: blouse,
                        cut: cut,
                        sku: sku,
                        gridUrl: gridUrl,
                        zoomUrl: zoomUrl
                    })
                });
            } catch (sheetErr) {
                console.error("Sheet sync error (soft fail)", sheetErr);
                if (typeof window.logAppError === 'function') {
                    window.logAppError('Create Product Sheet Fallback Error', (sheetErr && sheetErr.message ? sheetErr.message : String(sheetErr)) + ' | ' + name);
                }
            }
        }

        // 3. Instant Local UI Update
        var newP = {
            docId: newDocId,
            id: localPid,
            name: name,
            cat: cat,
            section: secVal,
            price: parseFloat(price),
            b2bPrice: b2bVal,
            superB2bPrice: superB2bVal,
            mrp: 0,
            packing: packing,
            mult: parseFloat(mult || "1"),
            fabric: fabric,
            work: work,
            jari: jari,
            pallu: pallu,
            border: border,
            blouse: blouse,
            cut: cut,
            sku: sku,
            gridUrl: gridUrl,
            zoomUrl: zoomUrl,
            stock: { DIRECT: 999 },
            totalStock: 999,
            updateTime: new Date().toISOString()
        };

        window.allProducts.push(newP);
        window.displayList = [...window.allProducts];

        try { localStorage.setItem("dsOfflineProducts", JSON.stringify(window.allProducts)); } catch (e) { console.error("Failed to update offline storage", e); }

        closeModals();
        alert("Product Created Successfully!");
        if (typeof applyFilter === 'function') applyFilter();

    } catch (e) {
        if (typeof window.logAppError === 'function') {
            window.logAppError('Create Product Crash', (e && e.message ? e.message : String(e)) + ' | ' + name);
        }
        alert("Failed to create product: " + e.message);
    } finally {
        btn.innerHTML = '<i class="fas fa-save" style="margin-right: 6px;"></i> Create Product';
        btn.disabled = false;
    }
};

// ==========================================
// 📂 ADMIN BULK FOLDER PRODUCT IMPORTER & WEBP ENGINE
// ==========================================

window.clearProductFolderCache = function (gridPath) {
    if (!gridPath) return;
    var cleanGrid = String(gridPath).trim().replace(/\\/g, '/').replace(/^[\/]+|[\/]+$/g, '');
    var encPrefix = cleanGrid.split('/').filter(Boolean).map(s => encodeURIComponent(s.trim())).join('/') + '/';
    if (window.dsFolderCache) {
        Object.keys(window.dsFolderCache).forEach(k => {
            if (k.includes(encPrefix) || k.includes(cleanGrid)) {
                delete window.dsFolderCache[k];
            }
        });
        try { localStorage.setItem("dsFolderCache", JSON.stringify(window.dsFolderCache)); } catch (e) { }
    }
};

window.convertAndUploadGridAndZoom = async function (fileOrBlob, gridFolder, zoomFolder, designId) {
    if (!fileOrBlob || !gridFolder || !designId) return false;
    var cleanGridFolder = String(gridFolder || '').replace(/\\/g, '/').replace(/^[\/]+|[\/]+$/g, '').trim();
    var cleanZoomFolder = String(zoomFolder || '').replace(/\\/g, '/').replace(/^[\/]+|[\/]+$/g, '').trim();
    if (!cleanZoomFolder || cleanZoomFolder.toLowerCase() === 'none') {
        cleanZoomFolder = cleanGridFolder;
    }

    function resizeToWebpBlob(sourceImg, maxDim, quality) {
        var w = sourceImg.naturalWidth || sourceImg.width || 400;
        var h = sourceImg.naturalHeight || sourceImg.height || 400;
        var scale = Math.min(1, maxDim / Math.max(w, h));
        var tw = Math.max(1, Math.round(w * scale));
        var th = Math.max(1, Math.round(h * scale));

        var canvas = document.createElement('canvas');
        canvas.width = tw;
        canvas.height = th;
        var ctx = canvas.getContext('2d');
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(sourceImg, 0, 0, tw, th);

        return new Promise(function (resolve) {
            canvas.toBlob(function (blob) {
                resolve(blob);
            }, 'image/webp', quality);
        });
    }

    var imgUrl = null;
    try {
        var sourceImg;
        if (typeof HTMLImageElement !== 'undefined' && fileOrBlob instanceof HTMLImageElement) {
            sourceImg = fileOrBlob;
        } else {
            imgUrl = URL.createObjectURL(fileOrBlob);
            sourceImg = await new Promise(function (resolve, reject) {
                var img = new Image();
                img.onload = function () { resolve(img); };
                img.onerror = function (e) { reject(new Error("Image load failed")); };
                img.src = imgUrl;
            });
        }

        var isSingleFolder = (cleanZoomFolder === cleanGridFolder);
        var zoomBlob = await resizeToWebpBlob(sourceImg, isSingleFolder ? 1080 : 1300, isSingleFolder ? 0.80 : 0.88);
        var zoomPath = cleanZoomFolder + '/' + designId + '.webp';
        var zoomUploadUrl = "https://firebasestorage.googleapis.com/v0/b/durga-sarees.firebasestorage.app/o?name=" + encodeURIComponent(zoomPath);

        if (isSingleFolder) {
            await window.fetchWithRetry(zoomUploadUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'image/webp' },
                body: zoomBlob
            }, 2).then(async function (r) {
                if (r && !r.ok && typeof window.logAppError === 'function') {
                    var t = await r.text().catch(function () { return ''; });
                    window.logAppError('Image Upload Error', 'Single WebP HTTP ' + r.status + ' | ' + zoomPath + ' | ' + t.slice(0, 120));
                }
            }).catch(function (e) {
                console.warn("Single WebP upload fail:", e);
                if (typeof window.logAppError === 'function') window.logAppError('Image Upload Error', 'Single WebP: ' + e.message + ' | ' + zoomPath);
            });
        } else {
            var gridBlob = await resizeToWebpBlob(sourceImg, 400, 0.80);
            var gridPath = cleanGridFolder + '/' + designId + '.webp';
            var gridUploadUrl = "https://firebasestorage.googleapis.com/v0/b/durga-sarees.firebasestorage.app/o?name=" + encodeURIComponent(gridPath);

            var gridPromise = window.fetchWithRetry(gridUploadUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'image/webp' },
                body: gridBlob
            }, 2).then(async function (r) {
                if (r && !r.ok && typeof window.logAppError === 'function') {
                    var t = await r.text().catch(function () { return ''; });
                    window.logAppError('Image Upload Error', 'Grid WebP HTTP ' + r.status + ' | ' + gridPath + ' | ' + t.slice(0, 120));
                }
            }).catch(function (e) {
                console.warn("Grid WebP upload fail:", e);
                if (typeof window.logAppError === 'function') window.logAppError('Image Upload Error', 'Grid WebP: ' + e.message + ' | ' + gridPath);
            });

            var zoomPromise = window.fetchWithRetry(zoomUploadUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'image/webp' },
                body: zoomBlob
            }, 2).then(async function (r) {
                if (r && !r.ok && typeof window.logAppError === 'function') {
                    var t = await r.text().catch(function () { return ''; });
                    window.logAppError('Image Upload Error', 'Zoom WebP HTTP ' + r.status + ' | ' + zoomPath + ' | ' + t.slice(0, 120));
                }
            }).catch(function (e) {
                console.warn("Zoom WebP upload fail:", e);
                if (typeof window.logAppError === 'function') window.logAppError('Image Upload Error', 'Zoom WebP: ' + e.message + ' | ' + zoomPath);
            });

            await Promise.all([gridPromise, zoomPromise]);
        }

        if (typeof saveImageToDB === 'function') {
            try {
                var encGridName = cleanGridFolder.split('/').map(encodeURIComponent).join('%2F') + "%2F" + encodeURIComponent(designId + ".webp");
                var gridFullUrl = "https://firebasestorage.googleapis.com/v0/b/durga-sarees.firebasestorage.app/o/" + encGridName + "?alt=media";
                var savedGridBlob = isSingleFolder ? zoomBlob : gridBlob;
                if (savedGridBlob) {
                    saveImageToDB(gridFullUrl, savedGridBlob);
                    saveImageToDB(cleanGridFolder + '/' + designId + '.webp', savedGridBlob);
                }
                var encZoomName = cleanZoomFolder.split('/').map(encodeURIComponent).join('%2F') + "%2F" + encodeURIComponent(designId + ".webp");
                var zoomFullUrl = "https://firebasestorage.googleapis.com/v0/b/durga-sarees.firebasestorage.app/o/" + encZoomName + "?alt=media";
                if (zoomBlob) {
                    saveImageToDB(zoomFullUrl, zoomBlob);
                }
            } catch (ce) { }
        }

        return true;
    } finally {
        if (imgUrl) {
            try { URL.revokeObjectURL(imgUrl); } catch (e) { }
        }
    }
};

window.handleBulkFolderSelection = async function (files) {
    if (!(window.isSuperAdmin || window.isAdmin)) return alert("Access Denied: Admin only");
    if (!files || files.length === 0) return;

    var catSelect = document.getElementById('addProdCat');
    var catSelectVal = catSelect ? catSelect.value.trim() : '';
    var newCatInput = document.getElementById('addProdNewCatInput');
    var selectedCat = (catSelectVal === '__NEW__' && newCatInput) ? newCatInput.value.trim() : catSelectVal;
    var secSelect = document.getElementById('addProdSection');
    var secVal = secSelect ? secSelect.value : (window.activeSection || 'sarees');

    var isBypass = !!(document.getElementById('bulkBypassCloudinary') && document.getElementById('bulkBypassCloudinary').checked);
    var statusEl = document.getElementById('bulkImportStatus');
    if (statusEl) {
        statusEl.style.display = 'block';
        statusEl.innerText = "Analyzing selected files...";
    }

    // Filter valid images
    var validFiles = [];
    for (var i = 0; i < files.length; i++) {
        var file = files[i];
        if (/\.(jpe?g|png|webp)$/i.test(file.name)) validFiles.push(file);
    }

    if (validFiles.length === 0) {
        if (statusEl) statusEl.innerText = "No valid image files (.jpg, .jpeg, .png, .webp) found.";
        alert("No valid image files (.jpg, .jpeg, .png, .webp) found.");
        var inputEl = document.getElementById('bulkFolderInput');
        if (inputEl) inputEl.value = '';
        var mInput = document.getElementById('bulkMobileFileInput');
        if (mInput) mInput.value = '';
        return;
    }

    // Check if files have parent directory paths (PC folder upload)
    var hasDirectoryPath = validFiles.some(f => f.webkitRelativePath && f.webkitRelativePath.split('/').filter(Boolean).length >= 2);
    var folders = {}; // key: groupKey -> { cat: ..., name: ..., files: [] }

    if (hasDirectoryPath) {
        for (var i = 0; i < validFiles.length; i++) {
            var file = validFiles[i];
            var parts = (file.webkitRelativePath || '').split('/').filter(Boolean);
            var pName = "";
            var pCat = selectedCat;

            if (parts.length >= 3) {
                // Support 3-level or deeper: [Master/Section, Category, Product, image.jpg]
                if (!pCat) {
                    pCat = parts[parts.length - 3].trim();
                }
                pName = parts[parts.length - 2].trim();
            } else if (parts.length === 2) {
                // 2-level: [Product, image.jpg]
                pName = parts[0].trim();
            } else if (parts.length === 1) {
                pName = parts[0].replace(/\.[^/.]+$/, '').trim();
            }

            if (!pName) continue;
            if (!pCat) {
                alert("Please select or enter a Category before uploading product folders.");
                if (statusEl) statusEl.style.display = 'none';
                var inputEl = document.getElementById('bulkFolderInput');
                if (inputEl) inputEl.value = '';
                var mInput = document.getElementById('bulkMobileFileInput');
                if (mInput) mInput.value = '';
                return;
            }

            var groupKey = pCat + "___" + pName;
            if (!folders[groupKey]) {
                folders[groupKey] = { cat: pCat, name: pName, files: [] };
            }
            folders[groupKey].files.push(file);
        }
    } else {
        // Mobile selection or flat files: all belong to one product
        var pCat = selectedCat;
        if (!pCat) {
            alert("Please select or enter a Category before choosing images.");
            if (statusEl) statusEl.style.display = 'none';
            var inputEl = document.getElementById('bulkFolderInput');
            if (inputEl) inputEl.value = '';
            var mInput = document.getElementById('bulkMobileFileInput');
            if (mInput) mInput.value = '';
            return;
        }

        if (statusEl) statusEl.style.display = 'none';
        window.queueSelectedImagesForProduct(validFiles, secVal, pCat, isBypass);
        return;
    }

    var groupKeys = Object.keys(folders);
    var totalImages = 0;
    groupKeys.forEach(k => totalImages += folders[k].files.length);

    if (groupKeys.length === 0) {
        if (statusEl) statusEl.innerText = "No valid product folders with image files found.";
        alert("No valid product folders with image files found.");
        var inputEl = document.getElementById('bulkFolderInput');
        if (inputEl) inputEl.value = '';
        var mInput = document.getElementById('bulkMobileFileInput');
        if (mInput) mInput.value = '';
        return;
    }

    var confirmMsg = `Found ${groupKeys.length} product(s) with ${totalImages} total images for Section [${secVal.toUpperCase()}].\n\nStart upload & creation?`;
    if (!confirm(confirmMsg)) {
        if (statusEl) statusEl.style.display = 'none';
        var inputEl = document.getElementById('bulkFolderInput');
        if (inputEl) inputEl.value = '';
        var mInput = document.getElementById('bulkMobileFileInput');
        if (mInput) mInput.value = '';
        return;
    }

    function getCleanDesignId(fileName, index) {
        var raw = String(fileName || '').replace(/\.[^/.]+$/, '').trim();
        var isCameraOrWA = /^(IMG|DSC|PXL|WA|WhatsApp|Screenshot)[_\-\s0-9]/i.test(raw) || /^IMG$/i.test(raw);
        var isClean = raw.length > 0 && raw.length <= 20 && !isCameraOrWA && !/[\/\\?%*:|"<>#]/.test(raw);
        if (isClean) {
            return raw;
        }
        return String(index + 1).padStart(2, '0');
    }

    var createdProductsCount = 0;
    var uploadedImagesCount = 0;

    for (var fIdx = 0; fIdx < groupKeys.length; fIdx++) {
        var gKey = groupKeys[fIdx];
        var group = folders[gKey];
        var productName = group.name;
        var productCat = group.cat;
        var imgFiles = group.files;

        if (statusEl) {
            statusEl.innerText = `Processing product ${fIdx + 1} of ${groupKeys.length}: [${productName}]...`;
        }

        // Natural sort images
        imgFiles.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));

        // Extract clean design IDs
        var fileDesignIds = [];
        var usedDids = {};
        imgFiles.forEach((file, idx) => {
            var did = getCleanDesignId(file.name, idx);
            if (usedDids[did]) {
                var seq = String(idx + 1).padStart(2, '0');
                if (usedDids[seq]) seq = seq + "_" + (idx + 1);
                did = seq;
            }
            usedDids[did] = true;
            fileDesignIds.push(did);
        });

        var coverDesignId = fileDesignIds[0] || "01";
        var readyStr = fileDesignIds.join(",");
        var nowIso = new Date().toISOString();

        // Check if product already exists
        var existingProd = (window.allProducts || []).find(p =>
            ((p.section || 'sarees').toLowerCase() === secVal.toLowerCase()) &&
            p.cat && p.cat.trim().toLowerCase() === productCat.toLowerCase() &&
            p.name && p.name.trim().toLowerCase() === productName.toLowerCase()
        );
        if (!existingProd) {
            existingProd = (window.allProducts || []).find(p =>
                ((p.section || 'sarees').toLowerCase() === secVal.toLowerCase()) &&
                p.name && p.name.trim().toLowerCase() === productName.toLowerCase()
            );
        }

        var docId = "";
        var gridUrl = "";
        var zoomUrl = "";

        if (existingProd) {
            docId = existingProd.docId || existingProd.id;
            gridUrl = existingProd.gridUrl || ("Grid/" + productCat + "/" + productName + "/");
            zoomUrl = (existingProd.zoomUrl && existingProd.zoomUrl !== "None") ? existingProd.zoomUrl : ("Zoom/" + productCat + "/" + productName + "/");

            var stockMap = Object.assign({}, existingProd.stock || {});
            fileDesignIds.forEach(did => {
                stockMap[did] = 999;
            });
            if (stockMap.DIRECT === undefined) stockMap.DIRECT = 999;
            if (stockMap.FULLY_PACKED === undefined) stockMap.FULLY_PACKED = 0;

            var stockFields = {};
            Object.keys(stockMap).forEach(k => {
                stockFields[k] = { integerValue: String(stockMap[k]) };
            });

            var existingReadyList = existingProd.ready ? String(existingProd.ready).split(',').map(s => s.trim()).filter(Boolean) : [];
            var mergedReady = Array.from(new Set(existingReadyList.concat(fileDesignIds))).join(',');
            var finalCover = (existingProd.coverDesignId && existingProd.coverDesignId !== 'None') ? existingProd.coverDesignId : coverDesignId;

            try {
                var patchUrl = "https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/Products/" + docId + "?updateMask.fieldPaths=stock&updateMask.fieldPaths=coverDesignId&updateMask.fieldPaths=ready&updateMask.fieldPaths=updateTime";
                await window.fetchWithRetry(patchUrl, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        fields: {
                            stock: { mapValue: { fields: stockFields } },
                            coverDesignId: { stringValue: finalCover },
                            ready: { stringValue: mergedReady },
                            updateTime: { timestampValue: nowIso }
                        }
                    })
                }, 2);

                existingProd.stock = stockMap;
                existingProd.coverDesignId = finalCover;
                existingProd.ready = mergedReady;
                existingProd.updateTime = nowIso;
            } catch (patchErr) {
                console.error("Failed to patch existing product stock:", patchErr);
                if (typeof window.logAppError === 'function') {
                    window.logAppError('Bulk Sync Patch Error', (patchErr && patchErr.message ? patchErr.message : String(patchErr)) + ' | ' + productName);
                }
            }
        } else {
            // Create new product (single optimized HD folder)
            var sku = window.generateSkuForProduct ? window.generateSkuForProduct(productName, productCat, secVal) : "";
            gridUrl = "Grid/" + productCat + "/" + productName + "/";
            zoomUrl = gridUrl;

            var stockMap = { DIRECT: 999, FULLY_PACKED: 0 };
            var stockFields = {
                DIRECT: { integerValue: "999" },
                FULLY_PACKED: { integerValue: "0" }
            };
            fileDesignIds.forEach(did => {
                stockMap[did] = 999;
                stockFields[did] = { integerValue: "999" };
            });

            var payload = {
                fields: {
                    name: { stringValue: productName },
                    cat: { stringValue: productCat },
                    section: { stringValue: secVal },
                    price: { doubleValue: 0 },
                    packing: { stringValue: "1" },
                    mult: { doubleValue: 1 },
                    fabric: { stringValue: "" },
                    work: { stringValue: "" },
                    jari: { stringValue: "" },
                    pallu: { stringValue: "" },
                    border: { stringValue: "" },
                    blouse: { stringValue: "" },
                    cut: { stringValue: "" },
                    sku: { stringValue: sku },
                    gridUrl: { stringValue: gridUrl },
                    zoomUrl: { stringValue: zoomUrl },
                    coverDesignId: { stringValue: coverDesignId },
                    ready: { stringValue: readyStr },
                    updateTime: { timestampValue: nowIso },
                    stock: { mapValue: { fields: stockFields } }
                }
            };

            try {
                var fbRes = await window.fetchWithRetry("https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/Products", {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                }, 2);

                if (!fbRes.ok) {
                    var bulkCreateErr = await fbRes.text().catch(function () { return ''; });
                    console.error("Failed to create product in Firestore:", productName);
                    if (typeof window.logAppError === 'function') {
                        window.logAppError('Bulk Sync Create Error', 'HTTP ' + fbRes.status + ' | ' + productName + ' | ' + bulkCreateErr.slice(0, 140));
                    }
                    continue;
                }

                var fbData = await fbRes.json();
                docId = fbData.name.split('/').pop();
                var localPid = "p_" + Date.now() + "_" + fIdx;

                if (window.DS_APP_SCRIPT_URL) {
                    try {
                        await fetch(window.DS_APP_SCRIPT_URL, {
                            method: 'POST',
                            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                            body: JSON.stringify({
                                action: 'createProduct',
                                docId: docId,
                                section: secVal,
                                category: productCat,
                                name: productName,
                                price: 0,
                                packing: "1",
                                mult: 1,
                                fabric: "",
                                work: "",
                                jari: "",
                                pallu: "",
                                border: "",
                                blouse: "",
                                cut: "",
                                sku: sku,
                                gridUrl: gridUrl,
                                zoomUrl: zoomUrl
                            })
                        });
                    } catch (sheetErr) {
                        console.error("Sheet sync error (soft fail)", sheetErr);
                    }
                }

                var newP = {
                    docId: docId,
                    id: localPid,
                    name: productName,
                    cat: productCat,
                    section: secVal,
                    price: 0,
                    mrp: 0,
                    packing: "1",
                    mult: 1,
                    fabric: "",
                    work: "",
                    jari: "",
                    pallu: "",
                    border: "",
                    blouse: "",
                    cut: "",
                    sku: sku,
                    gridUrl: gridUrl,
                    zoomUrl: zoomUrl,
                    coverDesignId: coverDesignId,
                    ready: readyStr,
                    stock: stockMap,
                    totalStock: 999,
                    updateTime: nowIso
                };
                window.allProducts.push(newP);
                createdProductsCount++;
            } catch (e) {
                console.error("Error creating product:", productName, e);
                continue;
            }
        }

        // Clear folder cache so newly uploaded designs display immediately
        if (window.clearProductFolderCache) {
            window.clearProductFolderCache(gridUrl);
        }

        // Upload images
        var uploadTasks = imgFiles.map((imgFile, imgIdx) => {
            return async function () {
                var designId = fileDesignIds[imgIdx];

                // 1. Direct immediate Grid & Zoom WebP generation & upload
                try {
                    await window.convertAndUploadGridAndZoom(imgFile, gridUrl, zoomUrl, designId);
                } catch (gzErr) {
                    console.error("Direct Grid/Zoom upload failed:", productName, designId, gzErr);
                }

                // 2. If logo processing is not bypassed, also upload raw JPEG to Uploads/Raw/
                if (!isBypass) {
                    var safeName = encodeURIComponent(productName);
                    var rawFilename = `${docId}___${designId}___${safeName}___${Date.now()}.jpg`;
                    var rawUploadUrl = "https://firebasestorage.googleapis.com/v0/b/durga-sarees.firebasestorage.app/o?name=Uploads%2FRaw%2F" + encodeURIComponent(rawFilename);

                    try {
                        await window.fetchWithRetry(rawUploadUrl, {
                            method: 'POST',
                            headers: { 'Content-Type': 'image/jpeg' },
                            body: imgFile
                        }, 2);
                    } catch (rawErr) {
                        console.error("Failed to upload raw image:", rawFilename, rawErr);
                    }
                }
                uploadedImagesCount++;
            };
        });

        var poolLimit = 2;
        var taskCursor = 0;
        var workers = [];
        for (var w = 0; w < Math.min(poolLimit, uploadTasks.length); w++) {
            workers.push((async function worker() {
                while (taskCursor < uploadTasks.length) {
                    var curr = taskCursor++;
                    if (statusEl) {
                        statusEl.innerText = `Product ${fIdx + 1}/${groupKeys.length} [${productName}]: Uploading image ${curr + 1}/${uploadTasks.length}...`;
                    }
                    await uploadTasks[curr]();
                }
            })());
        }
        await Promise.all(workers);
    }

    try {
        localStorage.setItem("dsOfflineProducts", JSON.stringify(window.allProducts));
    } catch (e) { }
    window.displayList = [...window.allProducts];
    if (typeof applyFilter === 'function') applyFilter();

    var inputEl = document.getElementById('bulkFolderInput');
    if (inputEl) inputEl.value = '';
    var mInput = document.getElementById('bulkMobileFileInput');
    if (mInput) mInput.value = '';

    if (statusEl) {
        statusEl.innerText = `✅ Bulk import complete! ${groupKeys.length} products processed, ${uploadedImagesCount} images uploaded.`;
    }
    alert(`Bulk Import Finished!\n\n• ${groupKeys.length} product(s) processed (${createdProductsCount} newly created)\n• ${uploadedImagesCount} images converted & saved directly to Grid/Zoom`);
};

window.openPcFolderPicker = function () {
    var isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    if (isMobile) {
        alert("ℹ️ Note for Mobile Phones:\n\nAndroid & iOS do not support selecting folders.\n\nTo add products from mobile, please tap 'Select Images (Mobile)' to pick photos directly from your Gallery, or use 'Auto-Scan Cloud'!");
    }
    var input = document.getElementById('bulkFolderInput');
    if (input) input.click();
};

window.queueSelectedImagesForProduct = async function (items, secVal, catVal, isBypass) {
    if (!items || items.length === 0) return;
    var nameInput = document.getElementById('addProdName');
    var prodName = nameInput ? nameInput.value.trim() : '';
    if (!prodName) {
        prodName = prompt(`You selected ${items.length} image(s).\n\nEnter Product Name for Section [${secVal.toUpperCase()}], Category [${catVal}]:`, "");
        if (!prodName || !prodName.trim()) {
            var inputEl = document.getElementById('bulkFolderInput');
            if (inputEl) inputEl.value = '';
            var mInput = document.getElementById('bulkMobileFileInput');
            if (mInput) mInput.value = '';
            return;
        }
        prodName = prodName.trim();
        if (nameInput) nameInput.value = prodName;
    }

    var existingProd = (window.allProducts || []).find(p =>
        ((p.section || 'sarees').toLowerCase() === secVal.toLowerCase()) &&
        p.cat && p.cat.trim().toLowerCase() === catVal.toLowerCase() &&
        p.name && p.name.trim().toLowerCase() === prodName.toLowerCase()
    );
    if (!existingProd) {
        existingProd = (window.allProducts || []).find(p =>
            ((p.section || 'sarees').toLowerCase() === secVal.toLowerCase()) &&
            p.name && p.name.trim().toLowerCase() === prodName.toLowerCase()
        );
    }

    var docId = "";
    var pid = "";
    if (existingProd) {
        docId = existingProd.docId || existingProd.id;
        pid = existingProd.id || docId;
    } else {
        var sku = window.generateSkuForProduct ? window.generateSkuForProduct(prodName, catVal, secVal) : "";
        var gridUrl = "Grid/" + catVal + "/" + prodName + "/";
        var zoomUrl = gridUrl;
        var nowIso = new Date().toISOString();
        var payload = {
            fields: {
                name: { stringValue: prodName },
                cat: { stringValue: catVal },
                section: { stringValue: secVal },
                price: { doubleValue: 0 },
                packing: { stringValue: "1" },
                mult: { doubleValue: 1 },
                fabric: { stringValue: "" },
                work: { stringValue: "" },
                jari: { stringValue: "" },
                pallu: { stringValue: "" },
                border: { stringValue: "" },
                blouse: { stringValue: "" },
                cut: { stringValue: "" },
                sku: { stringValue: sku },
                gridUrl: { stringValue: gridUrl },
                zoomUrl: { stringValue: zoomUrl },
                coverDesignId: { stringValue: "01" },
                ready: { stringValue: "" },
                updateTime: { timestampValue: nowIso },
                stock: { mapValue: { fields: { DIRECT: { integerValue: "999" }, FULLY_PACKED: { integerValue: "0" } } } }
            }
        };
        try {
            var fbRes = await window.fetchWithRetry("https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/Products", {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            }, 2);
            if (!fbRes.ok) return alert("Failed to create product in Firestore");
            var fbData = await fbRes.json();
            docId = fbData.name.split('/').pop();
            pid = "p_" + Date.now();

            if (window.DS_APP_SCRIPT_URL) {
                try {
                    await fetch(window.DS_APP_SCRIPT_URL, {
                        method: 'POST',
                        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                        body: JSON.stringify({
                            action: 'createProduct',
                            docId: docId,
                            section: secVal,
                            category: catVal,
                            name: prodName,
                            price: 0,
                            b2bPrice: 0,
                            superB2bPrice: 0,
                            packing: "1",
                            mult: 1,
                            sku: sku,
                            gridUrl: gridUrl,
                            zoomUrl: zoomUrl
                        })
                    }).catch(e => { });
                } catch (e) { }
            }

            var newP = {
                docId: docId,
                id: pid,
                name: prodName,
                cat: catVal,
                section: secVal,
                price: 0,
                mrp: 0,
                packing: "1",
                mult: 1,
                fabric: "",
                work: "",
                jari: "",
                pallu: "",
                border: "",
                blouse: "",
                cut: "",
                sku: sku,
                gridUrl: gridUrl,
                zoomUrl: zoomUrl,
                coverDesignId: "01",
                ready: "",
                stock: { DIRECT: 999, FULLY_PACKED: 0 },
                totalStock: 999,
                updateTime: nowIso
            };
            window.allProducts.push(newP);
            existingProd = newP;
        } catch (e) {
            console.error("Error creating product:", e);
            return alert("Failed to create product: " + e.message);
        }
    }

    // Queue images into pendingSharedImages
    window.pendingSharedImages = [];
    for (var i = 0; i < items.length; i++) {
        var it = items[i];
        var isFile = (typeof File !== 'undefined' && it instanceof File) || (typeof Blob !== 'undefined' && it instanceof Blob);
        var rawName = (it.name || '').replace(/\.[^/.]+$/, '').trim();
        var isRaw = /^(IMG|DSC|PXL|WA|WhatsApp|Screenshot|photo_)/i.test(rawName) || !rawName;
        var cleanName = (!isRaw && rawName.length <= 20) ? rawName : '';

        window.pendingSharedImages.push({
            uri: it.path || it.webPath || (isFile ? URL.createObjectURL(it) : ''),
            webPath: it.webPath || (isFile ? URL.createObjectURL(it) : ''),
            file: isFile ? it : null,
            cleanName: cleanName,
            docId: docId,
            pid: pid,
            productName: prodName,
            category: catVal,
            section: secVal,
            isBypass: isBypass,
            isBulk: true
        });
    }

    window.tempCamDocId = docId;
    window.tempCamPid = pid;
    window.tempCamSection = secVal;
    window.tempCamCat = catVal;
    window.tempCamProductName = prodName;
    window.tempCamIsNewProduct = false;
    window.tempCamIsBulk = true;
    window.sharedImagePasteIndex = 0;

    var bypassCb = document.getElementById('adminBypassCloudinary');
    if (bypassCb) bypassCb.checked = !!isBypass;

    if (typeof closeModals === 'function') closeModals();

    window.showNextSharedImagePreview();
};

window.handleMobileFileSelection = function (files) {
    if (!files || files.length === 0) return;
    var catSelect = document.getElementById('addProdCat');
    var catSelectVal = catSelect ? catSelect.value.trim() : '';
    var newCatInput = document.getElementById('addProdNewCatInput');
    var cat = (catSelectVal === '__NEW__' && newCatInput) ? newCatInput.value.trim() : catSelectVal;
    var secSelect = document.getElementById('addProdSection');
    var secVal = secSelect ? secSelect.value : (window.activeSection || 'sarees');
    if (!cat) return alert("Please select or enter a Category first.");
    var isBypass = !!(document.getElementById('bulkBypassCloudinary') && document.getElementById('bulkBypassCloudinary').checked);

    var validFiles = [];
    for (var i = 0; i < files.length; i++) {
        if (/\.(jpe?g|png|webp)$/i.test(files[i].name)) validFiles.push(files[i]);
    }
    if (validFiles.length === 0) return alert("No valid image files selected.");

    window.queueSelectedImagesForProduct(validFiles, secVal, cat, isBypass);
};

window.pickMobileImages = async function () {
    var catSelect = document.getElementById('addProdCat');
    var catSelectVal = catSelect ? catSelect.value.trim() : '';
    var newCatInput = document.getElementById('addProdNewCatInput');
    var cat = (catSelectVal === '__NEW__' && newCatInput) ? newCatInput.value.trim() : catSelectVal;
    var secSelect = document.getElementById('addProdSection');
    var secVal = secSelect ? secSelect.value : (window.activeSection || 'sarees');
    if (!cat) return alert("Please select or enter a Category first.");

    var isBypass = !!(document.getElementById('bulkBypassCloudinary') && document.getElementById('bulkBypassCloudinary').checked);

    if (window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform() && window.Capacitor.Plugins && window.Capacitor.Plugins.Camera) {
        try {
            var res = await window.Capacitor.Plugins.Camera.pickImages({
                quality: 100,
                limit: 0
            });
            if (res && res.photos && res.photos.length > 0) {
                window.queueSelectedImagesForProduct(res.photos, secVal, cat, isBypass);
                return;
            }
        } catch (e) {
            console.warn("Native camera pick failed, using file input", e);
        }
    }
    var mInput = document.getElementById('bulkMobileFileInput');
    if (mInput) mInput.click();
};

window.scanStorageCategoryForProducts = async function () {
    if (!(window.isSuperAdmin || window.isAdmin)) return alert("Access Denied: Admin only");

    var catSelect = document.getElementById('addProdCat');
    var catSelectVal = catSelect ? catSelect.value.trim() : '';
    var newCatInput = document.getElementById('addProdNewCatInput');
    var cat = (catSelectVal === '__NEW__' && newCatInput) ? newCatInput.value.trim() : catSelectVal;
    var secSelect = document.getElementById('addProdSection');
    var secVal = secSelect ? secSelect.value : (window.activeSection || 'sarees');

    if (!cat) {
        return alert("Please select or enter a Category first.");
    }

    var statusEl = document.getElementById('bulkImportStatus');
    if (statusEl) {
        statusEl.style.display = 'block';
        statusEl.innerText = `Scanning Cloud Storage for Grid/${cat}/...`;
    }

    try {
        var cleanPrefix = "Grid/" + encodeURIComponent(cat) + "/";
        var listUrl = "https://firebasestorage.googleapis.com/v0/b/durga-sarees.firebasestorage.app/o?prefix=" + cleanPrefix + "&delimiter=/";
        var res = await window.fetchWithRetry(listUrl, {}, 2);
        if (!res.ok) throw new Error("Storage list failed with status " + res.status);
        var data = await res.json();
        var prefixes = data.prefixes || [];

        if (prefixes.length === 0) {
            if (statusEl) statusEl.innerText = `No product folders found in Cloud Storage for Category "${cat}".`;
            alert(`No folders found under Grid/${cat}/ in Cloud Storage.`);
            return;
        }

        var discoveredNames = [];
        for (var i = 0; i < prefixes.length; i++) {
            var raw = prefixes[i].replace(/\/+$/, '');
            var pParts = raw.split('/');
            var pName = decodeURIComponent(pParts[pParts.length - 1]).trim();
            if (pName && !discoveredNames.includes(pName)) discoveredNames.push(pName);
        }

        var newNames = discoveredNames.filter(name => {
            return !window.allProducts.some(x =>
                (x.section || 'sarees').toLowerCase() === secVal.toLowerCase() &&
                x.name && x.name.trim().toLowerCase() === name.toLowerCase()
            );
        });

        // Also check if any existing products in this category need their stock designs restored
        var existingNeedingFix = discoveredNames.filter(name => {
            var ex = window.allProducts.find(x =>
                (x.section || 'sarees').toLowerCase() === secVal.toLowerCase() &&
                x.name && x.name.trim().toLowerCase() === name.toLowerCase()
            );
            if (!ex) return false;
            var keys = ex.stock ? Object.keys(ex.stock).filter(k => k !== 'DIRECT' && k !== 'FULLY_PACKED' && !k.toLowerCase().startsWith('cover')) : [];
            return keys.length === 0;
        });

        if (newNames.length === 0 && existingNeedingFix.length === 0) {
            if (statusEl) statusEl.innerText = `All ${discoveredNames.length} folders in Cloud Storage are already up-to-date in section [${secVal.toUpperCase()}].`;
            alert(`All ${discoveredNames.length} product folders in Cloud Storage already exist and have active stock in section [${secVal.toUpperCase()}].`);
            return;
        }

        var confirmMsg = `Found ${discoveredNames.length} product folders in Cloud Storage under Grid/${cat}/.\n\n• New Products to Create: ${newNames.length}\n• Existing Products to Sync Stock: ${existingNeedingFix.length}\n\nProceed?`;
        if (!confirm(confirmMsg)) {
            if (statusEl) statusEl.style.display = 'none';
            return;
        }

        var createdCount = 0;
        var updatedCount = 0;

        // Process new products
        for (var j = 0; j < newNames.length; j++) {
            var prodName = newNames[j];
            if (statusEl) statusEl.innerText = `Creating product ${j + 1} of ${newNames.length}: ${prodName}...`;

            var sku = window.generateSkuForProduct ? window.generateSkuForProduct(prodName, cat, secVal) : "";
            var gridUrl = "Grid/" + cat + "/" + prodName + "/";
            var zoomUrl = "Zoom/" + cat + "/" + prodName + "/";

            // Query storage folder for actual designs
            var prodFolderPrefix = "Grid/" + encodeURIComponent(cat) + "/" + encodeURIComponent(prodName) + "/";
            var prodListUrl = "https://firebasestorage.googleapis.com/v0/b/durga-sarees.firebasestorage.app/o?prefix=" + prodFolderPrefix + "&delimiter=/";
            var designIds = [];
            try {
                var pRes = await window.fetchWithRetry(prodListUrl, {}, 2);
                if (pRes && pRes.ok) {
                    var pData = await pRes.json();
                    var pItems = pData.items || [];
                    for (var k = 0; k < pItems.length; k++) {
                        var fPath = pItems[k].name || '';
                        var fName = fPath.substring(fPath.lastIndexOf('/') + 1);
                        if (/\.(jpe?g|png|webp)$/i.test(fName)) {
                            var did = fName.replace(/\.[^/.]+$/, '').trim();
                            if (did && !designIds.includes(did)) designIds.push(did);
                        }
                    }
                }
            } catch (pErr) { }

            if (designIds.length === 0) designIds = ["01"];

            var coverDesignId = designIds[0] || "01";
            var readyStr = designIds.join(",");
            var nowIso = new Date().toISOString();

            var stockMap = { DIRECT: 999, FULLY_PACKED: 0 };
            var stockFields = {
                DIRECT: { integerValue: "999" },
                FULLY_PACKED: { integerValue: "0" }
            };
            designIds.forEach(function (did) {
                stockMap[did] = 999;
                stockFields[did] = { integerValue: "999" };
            });

            var payload = {
                fields: {
                    name: { stringValue: prodName },
                    cat: { stringValue: cat },
                    section: { stringValue: secVal },
                    price: { doubleValue: 0 },
                    packing: { stringValue: "1" },
                    mult: { doubleValue: 1 },
                    fabric: { stringValue: "" },
                    work: { stringValue: "" },
                    jari: { stringValue: "" },
                    pallu: { stringValue: "" },
                    border: { stringValue: "" },
                    blouse: { stringValue: "" },
                    cut: { stringValue: "" },
                    sku: { stringValue: sku },
                    gridUrl: { stringValue: gridUrl },
                    zoomUrl: { stringValue: zoomUrl },
                    coverDesignId: { stringValue: coverDesignId },
                    ready: { stringValue: readyStr },
                    updateTime: { timestampValue: nowIso },
                    stock: { mapValue: { fields: stockFields } }
                }
            };

            var fbRes = await window.fetchWithRetry("https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/Products", {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            }, 2);

            if (!fbRes.ok) continue;
            var fbData = await fbRes.json();
            var newDocId = fbData.name.split('/').pop();

            if (window.DS_APP_SCRIPT_URL) {
                try {
                    await fetch(window.DS_APP_SCRIPT_URL, {
                        method: 'POST',
                        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                        body: JSON.stringify({
                            action: 'createProduct',
                            docId: newDocId,
                            section: secVal,
                            category: cat,
                            name: prodName,
                            price: 0,
                            packing: "1",
                            mult: 1,
                            fabric: "",
                            work: "",
                            jari: "",
                            pallu: "",
                            border: "",
                            blouse: "",
                            cut: "",
                            sku: sku,
                            gridUrl: gridUrl,
                            zoomUrl: zoomUrl
                        })
                    });
                } catch (sheetErr) { }
            }

            var newP = {
                docId: newDocId,
                id: "p_" + Date.now() + "_" + j,
                name: prodName,
                cat: cat,
                section: secVal,
                price: 0,
                mrp: 0,
                packing: "1",
                mult: 1,
                fabric: "",
                work: "",
                jari: "",
                pallu: "",
                border: "",
                blouse: "",
                cut: "",
                sku: sku,
                gridUrl: gridUrl,
                zoomUrl: zoomUrl,
                coverDesignId: coverDesignId,
                ready: readyStr,
                stock: stockMap,
                totalStock: 999,
                updateTime: nowIso
            };
            window.allProducts.push(newP);
            createdCount++;

            if (window.clearProductFolderCache) {
                window.clearProductFolderCache(gridUrl);
            }
        }

        // Process existing products that need stock repair
        for (var eIdx = 0; eIdx < existingNeedingFix.length; eIdx++) {
            var fixName = existingNeedingFix[eIdx];
            var exProd = window.allProducts.find(x =>
                (x.section || 'sarees').toLowerCase() === secVal.toLowerCase() &&
                x.name && x.name.trim().toLowerCase() === fixName.toLowerCase()
            );
            if (!exProd) continue;

            if (statusEl) statusEl.innerText = `Syncing stock for existing product ${eIdx + 1} of ${existingNeedingFix.length}: ${fixName}...`;

            var fixPrefix = "Grid/" + encodeURIComponent(cat) + "/" + encodeURIComponent(fixName) + "/";
            var fixListUrl = "https://firebasestorage.googleapis.com/v0/b/durga-sarees.firebasestorage.app/o?prefix=" + fixPrefix + "&delimiter=/";
            var exDesignIds = [];
            try {
                var pRes = await window.fetchWithRetry(fixListUrl, {}, 2);
                if (pRes && pRes.ok) {
                    var pData = await pRes.json();
                    var pItems = pData.items || [];
                    for (var k = 0; k < pItems.length; k++) {
                        var fPath = pItems[k].name || '';
                        var fName = fPath.substring(fPath.lastIndexOf('/') + 1);
                        if (/\.(jpe?g|png|webp)$/i.test(fName)) {
                            var did = fName.replace(/\.[^/.]+$/, '').trim();
                            if (did && !exDesignIds.includes(did)) exDesignIds.push(did);
                        }
                    }
                }
            } catch (pErr) { }

            if (exDesignIds.length === 0) exDesignIds = ["01"];

            var fixCover = exDesignIds[0] || "01";
            var fixReady = exDesignIds.join(",");
            var fixIso = new Date().toISOString();

            var exStock = Object.assign({}, exProd.stock || {});
            var exStockFields = {};
            exDesignIds.forEach(function (did) {
                exStock[did] = 999;
            });
            if (exStock.DIRECT === undefined) exStock.DIRECT = 999;
            if (exStock.FULLY_PACKED === undefined) exStock.FULLY_PACKED = 0;

            Object.keys(exStock).forEach(function (k) {
                exStockFields[k] = { integerValue: String(exStock[k]) };
            });

            var patchDocId = exProd.docId || exProd.id;
            var patchUrl = "https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/Products/" + patchDocId + "?updateMask.fieldPaths=stock&updateMask.fieldPaths=coverDesignId&updateMask.fieldPaths=ready&updateMask.fieldPaths=updateTime";
            try {
                await window.fetchWithRetry(patchUrl, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        fields: {
                            stock: { mapValue: { fields: exStockFields } },
                            coverDesignId: { stringValue: (exProd.coverDesignId && exProd.coverDesignId !== 'None') ? exProd.coverDesignId : fixCover },
                            ready: { stringValue: fixReady },
                            updateTime: { timestampValue: fixIso }
                        }
                    })
                }, 2);

                exProd.stock = exStock;
                if (!exProd.coverDesignId || exProd.coverDesignId === 'None') exProd.coverDesignId = fixCover;
                exProd.ready = fixReady;
                exProd.updateTime = fixIso;
                updatedCount++;
            } catch (patchErr) {
                console.error("Failed to patch existing product stock:", fixName, patchErr);
            }

            if (window.clearProductFolderCache) {
                window.clearProductFolderCache(exProd.gridUrl || ("Grid/" + cat + "/" + fixName + "/"));
            }
        }

        try { localStorage.setItem("dsOfflineProducts", JSON.stringify(window.allProducts)); } catch (e) { }
        window.displayList = [...window.allProducts];
        if (typeof applyFilter === 'function') applyFilter();

        if (statusEl) statusEl.innerText = `✅ Completed Cloud Scan: ${createdCount} created, ${updatedCount} synced!`;
        alert(`Cloud Storage Scan Complete!\n\n• ${createdCount} new product(s) created\n• ${updatedCount} existing product(s) synced with active design stock`);
    } catch (err) {
        if (statusEl) statusEl.innerText = `Scan failed: ${err.message}`;
        alert("Cloud storage scan failed: " + err.message);
    }
};
