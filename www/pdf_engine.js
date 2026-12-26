// ==========================================
// 🌸 DURGA SAREES: PDF ENGINE (V7 - CART PDF + WIX LINKS)
// ==========================================

function checkStock(p, fname) {
    if (typeof window !== 'undefined' && typeof window.isDesignInStock === 'function') {
        return window.isDesignInStock(p, fname);
    }
    return true;
}

async function getActualDesignsForProduct(p, shareType, action) {
    if (shareType === 'cover') return []; // Force caller to use cover fallback block
    if (shareType !== 'full' && shareType !== 'ready') return [];

    var isCurrentProductPage = (typeof curProduct !== 'undefined' && curProduct && (curProduct.id === p.id || curProduct.docId === p.docId));
    var deck = isCurrentProductPage ? (document.getElementById('dtDesigns') || document.getElementById('detailDeck')) : null;
    var rawFiles = [];

    // 1. FASTEST: If on Product Page and swipe deck already has cards, use them immediately!
    if (deck) {
        var cards = deck.querySelectorAll('.swipe-card');
        if (cards && cards.length > 0) {
            cards.forEach(card => {
                if (card.querySelector('video')) return; // Skip videos for image/PDF share
                var dName = card.getAttribute('data-design');
                var cleanDName = (dName || '').replace(/\.[^/.]+$/, '').trim();
                var isCoverCard = (!cleanDName || cleanDName.toUpperCase() === 'DIRECT' || cleanDName.toLowerCase().startsWith('cover'));
                if (isCoverCard) {
                    if (cards.length === 1) {
                        var dsFallbackMap = {};
                        try { dsFallbackMap = JSON.parse(localStorage.getItem("dsFallbackMap") || "{}"); } catch(e){}
                        var cFile = p.coverDesignId || dsFallbackMap[p.gridUrl] || dsFallbackMap[p.zoomUrl] || 'cover.webp';
                        rawFiles.push(cFile.includes('.') ? cFile : cFile + '.webp');
                    }
                    return;
                }
                var fileName = dName.includes('.') ? dName : dName + '.webp';
                if (!rawFiles.includes(fileName)) rawFiles.push(fileName);
            });
        }
    }

    // 2. CACHE & NETWORK DISCOVERY (Used when DOM cards not available or incomplete)
    if (rawFiles.length === 0) {
        var bucket = "durga-sarees.firebasestorage.app";
        var cleanGrid = p.gridUrl ? String(p.gridUrl).trim().replace(/\\/g, '/').split('/').filter(Boolean).map(s => encodeURIComponent(s.trim())).join('/') + '/' : '';
        var gridListUrl = cleanGrid ? ("https://firebasestorage.googleapis.com/v0/b/" + bucket + "/o?prefix=" + cleanGrid + "&delimiter=/") : '';
        
        var cleanZoom = (p.zoomUrl && p.zoomUrl !== "None") ? String(p.zoomUrl).trim().replace(/\\/g, '/').split('/').filter(Boolean).map(s => encodeURIComponent(s.trim())).join('/') + '/' : cleanGrid;
        var zoomListUrl = cleanZoom ? ("https://firebasestorage.googleapis.com/v0/b/" + bucket + "/o?prefix=" + cleanZoom + "&delimiter=/") : '';

        var items = [];
        if (!window.dsFolderCache) {
            try { window.dsFolderCache = JSON.parse(localStorage.getItem("dsFolderCache")) || {}; } catch(e) { window.dsFolderCache = {}; }
        }

        // Check cache with gridListUrl (standard) or zoomListUrl
        if (gridListUrl && window.dsFolderCache && window.dsFolderCache[gridListUrl]) {
            items = window.dsFolderCache[gridListUrl];
        } else if (zoomListUrl && window.dsFolderCache && window.dsFolderCache[zoomListUrl]) {
            items = window.dsFolderCache[zoomListUrl];
        } else {
            // Fetch from Firebase Storage (grid first, then zoom)
            try {
                var targetListUrl = gridListUrl || zoomListUrl;
                if (targetListUrl) {
                    var res = await (window.fetchWithRetry ? window.fetchWithRetry(targetListUrl, {}, 1) : fetch(targetListUrl));
                    if (res.ok) {
                        var data = await res.json();
                        items = data.items || [];
                        if (!window.dsFolderCache) window.dsFolderCache = {};
                        window.dsFolderCache[targetListUrl] = items;
                    }
                }
            } catch (e) { }
        }

        // Check master cache
        if ((!items || items.length === 0) && window.dsMasterCache) {
            var rawGridPath = p.gridUrl ? String(p.gridUrl).trim().replace(/\\/g, '/').split('/').filter(Boolean).map(s => s.trim()).join('/') : '';
            var mStr = window.dsMasterCache[rawGridPath] || window.dsMasterCache[p.gridUrl];
            if (mStr) {
                var mDesigns = String(mStr).split(',').map(s => s.trim()).filter(Boolean);
                items = mDesigns.map(d => ({ name: (cleanGrid || cleanZoom) + (d.includes('.') ? d : d + '.webp') }));
            }
        }

        // Offline Fallback: Synthesize from stock & ready keys
        if (!items || items.length === 0) {
            var knownKeys = [];
            if (p.stock) {
                Object.keys(p.stock).forEach(k => {
                    if (k !== 'DIRECT' && k !== 'FULLY_PACKED' && !k.toLowerCase().startsWith('cover')) knownKeys.push(k);
                });
            }
            if (p.ready) {
                var rList = window.getProductReadyDesigns ? window.getProductReadyDesigns(p.ready) : String(p.ready).split(',');
                rList.forEach(k => knownKeys.push(k.trim()));
            }
            var uniqueKeys = Array.from(new Set(knownKeys)).filter(Boolean);
            
            if (uniqueKeys.length > 0) {
                items = uniqueKeys.map(k => {
                    var fName = k.includes('.') ? k : k + ".webp";
                    return { name: (cleanGrid || cleanZoom) + fName };
                });
            } else {
                for (var i = 1; i <= 5; i++) {
                    var n = String(i).padStart(2, '0');
                    items.push({ name: (cleanGrid || cleanZoom) + n + ".webp" });
                }
            }
        }

        if (items && items.length > 0) {
            var validFiles = items
                .map(it => it.name.substring(it.name.lastIndexOf('/') + 1))
                .filter(f => /\.(webp|jpg|jpeg|png)$/i.test(f));
            
            // Exclude explicit cover / cover1 images unless it's the only image
            var nonCoverFiles = validFiles.filter(f => !/^(cover|cover1)\.(webp|jpg|jpeg|png)$/i.test(f));
            rawFiles = (nonCoverFiles.length > 0) ? nonCoverFiles : validFiles;
        }
    }

    // 3. FILTER BY STOCK (Ready Designs)
    var filesToReturn = [...rawFiles];
    if (shareType === 'ready') {
        filesToReturn = filesToReturn.filter(f => checkStock(p, f));
        if (filesToReturn.length === 0 && (checkStock(p, 'Cover') || checkStock(p, 'DIRECT') || (p.totalStock && p.totalStock > 0))) {
            var dsFallbackMap = {};
            try { dsFallbackMap = JSON.parse(localStorage.getItem("dsFallbackMap") || "{}"); } catch(e){}
            var coverFile = p.coverDesignId || dsFallbackMap[p.gridUrl] || dsFallbackMap[p.zoomUrl] || "cover.webp";
            filesToReturn = [coverFile.includes('.') ? coverFile : coverFile + ".webp"];
        }
    }

    // 4. ORDER WITH CHOSEN COVER FIRST, THEN NUMERICAL
    var dsFallbackMap = {};
    try { dsFallbackMap = JSON.parse(localStorage.getItem("dsFallbackMap") || "{}"); } catch(e){}
    var chosenCover = p.coverDesignId || dsFallbackMap[p.gridUrl] || dsFallbackMap[p.zoomUrl];
    if (chosenCover) {
        var cleanCoverName = String(chosenCover).replace(/\.[^/.]+$/, "").trim().toLowerCase();
        filesToReturn.sort((a, b) => {
            var aClean = a.replace(/\.[^/.]+$/, "").trim().toLowerCase();
            var bClean = b.replace(/\.[^/.]+$/, "").trim().toLowerCase();
            if (aClean === cleanCoverName) return -1;
            if (bClean === cleanCoverName) return 1;
            return (parseInt(a.replace(/\D/g, '')) || 999) - (parseInt(b.replace(/\D/g, '')) || 999);
        });
    } else {
        filesToReturn.sort((a, b) => (parseInt(a.replace(/\D/g, '')) || 999) - (parseInt(b.replace(/\D/g, '')) || 999));
    }

    return filesToReturn;
}

const APP_BASE_URL = "https://durga-sarees.web.app";
const WEBSITE_BASE = "https://durga-sarees.web.app";
const WEBSITE_PRODUCT_BASE = "https://durga-sarees.web.app/?pid=";

// Build App product URL with optional design parameter
function buildAppProductUrl(product, designId) {
    if (!product) return APP_BASE_URL;
    var pid = product.docId || product.id || product.sku || product.name || '';
    var url = APP_BASE_URL + "/?pid=" + encodeURIComponent(pid);
    if (designId && designId !== 'DIRECT' && designId !== 'Cover') {
        url += "&d=" + encodeURIComponent(designId);
    }
    return url;
}

// Backward-compatible alias
function buildWixProductUrl(product, designId) {
    return buildAppProductUrl(product, designId);
}

// ==========================================
// 🧠 IMAGE HELPER: Blob → base64 via FileReader
// ZERO canvas, ZERO compression — images are already small (10-20kb)
// Works with any format: WebP, JPEG, PNG
// ==========================================
/**
 * ENGINE 1: ZERO-CANVAS BLOB STREAMER (blobToBase64Direct)
 * Dedicated pipeline for multi-file native sharing (e.g., WhatsApp bundles).
 * Near 0MB memory overhead.
 */
function blobToBase64Direct(blob) {
    return new Promise(function(resolve) {
        if (!blob) { resolve(null); return; }
        if (blob.size === 0) {
            if (typeof window.logAppError === 'function') window.logAppError('Zero Byte Corrupt Image', 'PDF Engine Blob | Unknown');
            resolve(null);
            return;
        }
        var fr = new FileReader();
        fr.onload = function() { resolve(fr.result); };
        fr.onerror = function() { resolve(null); };
        fr.readAsDataURL(blob);
    });
}

/**
 * ENGINE 2: CANVAS-BASED JPEG CONVERTER
 * Safely converts WebP/PNG into JPEG to fix WhatsApp attachment bugs.
 */
function blobToJpegForPDF(blob) {
    return new Promise(function(resolve) {
        if (!blob) { resolve(null); return; }
        if (blob.size === 0) { resolve(null); return; }
        var url = URL.createObjectURL(blob);
        var img = new Image();
        img.onload = function() {
            var canvas = document.createElement('canvas');
            canvas.width = img.naturalWidth || img.width;
            canvas.height = img.naturalHeight || img.height;
            var ctx = canvas.getContext('2d');
            ctx.fillStyle = "#FFFFFF";
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(img, 0, 0);
            URL.revokeObjectURL(url);
            resolve(canvas.toDataURL('image/jpeg', 0.9));
        };
        img.onerror = function() {
            URL.revokeObjectURL(url);
            resolve(null);
        };
        img.src = url;
    });
}

/**
 * ROUTING & DOWNGRADE INTERCEPTOR
 * forceJpeg = false -> Engine 1 (Sharing)
 * forceJpeg = true  -> Engine 2 (PDF / Native Share)
 */
function getBase64FromCache(cacheKey, forceJpeg = false) {
    if (!cacheKey) return Promise.resolve(null);
    var isCoverOrGarbage = false;
    var lowerKey = cacheKey.toLowerCase();
    if (lowerKey.includes('cover.webp') || lowerKey.includes('01.webp') || lowerKey.includes('cover1.webp') || lowerKey.includes('1.webp') || lowerKey.includes('direct.webp') || lowerKey.includes('direct')) {
        isCoverOrGarbage = true;
    }

    var isZoomRequest = cacheKey.includes('/Zoom%2F') || cacheKey.includes('/Zoom/');
    var matchingProd = null;
    if (typeof allProducts !== 'undefined' && Array.isArray(allProducts)) {
        var decodedKey = decodeURIComponent(cacheKey).toLowerCase();
        matchingProd = allProducts.find(p => {
            if (p.zoomUrl && p.zoomUrl !== 'None') {
                var normZ = p.zoomUrl.trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
                if (normZ && (cacheKey.includes(encodeURIComponent(normZ)) || decodedKey.includes(normZ))) return true;
            }
            if (p.gridUrl && p.gridUrl !== 'None') {
                var normG = p.gridUrl.trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
                if (normG && (cacheKey.includes(encodeURIComponent(normG)) || decodedKey.includes(normG))) return true;
            }
            return false;
        });
    }
    if (!matchingProd && typeof curProduct !== 'undefined' && curProduct) {
        var isDetailOpen = document.getElementById('detailPanel') && document.getElementById('detailPanel').classList.contains('open');
        if (isDetailOpen) matchingProd = curProduct;
    }

    if (!isZoomRequest && matchingProd && matchingProd.zoomUrl && matchingProd.zoomUrl !== "None") {
        var encZoom = encodeURIComponent(matchingProd.zoomUrl.trim().replace(/\\/g, '/'));
        if (cacheKey.includes(encZoom) || cacheKey.includes(matchingProd.zoomUrl)) {
            isZoomRequest = true;
        }
    }

    var zoomBaseKey = null;
    var gridBaseKey = null;

    if (isZoomRequest) {
        zoomBaseKey = cacheKey;
        gridBaseKey = cacheKey.replace(/\/Zoom(%2F|\/)/i, '/Grid$1');
        if (matchingProd && matchingProd.zoomUrl && matchingProd.gridUrl) {
            var encZoomStr = encodeURIComponent(matchingProd.zoomUrl.trim().replace(/\\/g, '/'));
            var encGridStr = encodeURIComponent(matchingProd.gridUrl.trim().replace(/\\/g, '/'));
            if (gridBaseKey.includes(encZoomStr)) {
                gridBaseKey = gridBaseKey.replace(encZoomStr, encGridStr);
            }
        }
    } else if (cacheKey.includes('/Grid%2F') || cacheKey.includes('/Grid/')) {
        gridBaseKey = cacheKey;
        zoomBaseKey = cacheKey.replace(/\/Grid(%2F|\/)/i, '/Zoom$1');
        if (matchingProd && matchingProd.zoomUrl && matchingProd.gridUrl) {
            var encZoomStr = encodeURIComponent(matchingProd.zoomUrl.trim().replace(/\\/g, '/'));
            var encGridStr = encodeURIComponent(matchingProd.gridUrl.trim().replace(/\\/g, '/'));
            if (zoomBaseKey.includes(encGridStr)) {
                zoomBaseKey = zoomBaseKey.replace(encGridStr, encZoomStr);
            }
        }
    } else {
        gridBaseKey = cacheKey;
    }

    function buildVariants(baseKey) {
        if (!baseKey) return [];
        var list = [baseKey];
        var lk = baseKey.toLowerCase();
        if (lk.includes('.webp?alt=media')) {
            list.push(baseKey.replace(/\.webp\?alt=media/i, '.jpg?alt=media'));
            list.push(baseKey.replace(/\.webp\?alt=media/i, '.jpeg?alt=media'));
            list.push(baseKey.replace(/\.webp\?alt=media/i, '.png?alt=media'));
        } else if (lk.includes('.jpg?alt=media')) {
            list.push(baseKey.replace(/\.jpg\?alt=media/i, '.webp?alt=media'));
            list.push(baseKey.replace(/\.jpg\?alt=media/i, '.jpeg?alt=media'));
            list.push(baseKey.replace(/\.jpg\?alt=media/i, '.png?alt=media'));
        }

        try {
            var decoded = decodeURIComponent(baseKey);
            if (decoded.includes('/o/')) {
                var afterO = decoded.split('/o/')[1].split('?')[0];
                var lastSlashPos = afterO.lastIndexOf('/');
                if (lastSlashPos > -1) {
                    var folderWithSlash = afterO.substring(0, lastSlashPos + 1);
                    var folderNoSlash = afterO.substring(0, lastSlashPos);
                    [folderWithSlash, folderNoSlash].forEach(function(f) {
                        if (f && !list.includes(f)) list.push(f);
                    });
                }
            }
        } catch(e){}

        if (isCoverOrGarbage) {
            var baseList = [...list];
            baseList.forEach(function(u) {
                if (typeof u === 'string' && u.includes('?alt=media')) {
                    var extIndex = u.indexOf('.webp?alt=media');
                    if (extIndex > -1) {
                        var lastSlash = Math.max(u.lastIndexOf('%2F'), u.lastIndexOf('/'));
                        if (lastSlash > -1 && lastSlash < extIndex) {
                            var folderUrl = u.substring(0, lastSlash + (u.charAt(lastSlash) === '%' ? 3 : 1));
                            ['cover.webp', 'cover1.webp', '01.webp', '1.webp'].forEach(function(cName) {
                                var tryUrl = folderUrl + cName + '?alt=media';
                                if (!list.includes(tryUrl)) list.push(tryUrl);
                            });
                        }
                    }
                }
            });
        }
        return list;
    }

    var zoomUrlsToTry = zoomBaseKey ? buildVariants(zoomBaseKey) : [];
    var gridUrlsToTry = gridBaseKey ? buildVariants(gridBaseKey) : [];
    if (matchingProd) {
        if (matchingProd.gridUrl && !gridUrlsToTry.includes(matchingProd.gridUrl)) gridUrlsToTry.push(matchingProd.gridUrl);
        if (typeof window.resolveImageUrlSync === 'function') {
            try {
                var sUrl = window.resolveImageUrlSync(matchingProd);
                if (sUrl && !sUrl.startsWith('data:') && !gridUrlsToTry.includes(sUrl)) gridUrlsToTry.push(sUrl);
            } catch(e){}
        }
        if (matchingProd.zoomUrl && matchingProd.zoomUrl !== "None" && !zoomUrlsToTry.includes(matchingProd.zoomUrl)) zoomUrlsToTry.push(matchingProd.zoomUrl);
    }

    // Helper: convert blob to base64 or JPEG
    function processBlob(blob) {
        if (!blob || blob.size === 0) return Promise.resolve(null);
        return (forceJpeg ? blobToJpegForPDF(blob) : blobToBase64Direct(blob));
    }

    // Helper: Try IDB for a list of keys
    function tryIDBList(keys, index) {
        if (index >= keys.length) return Promise.resolve(null);
        return getImageFromDB(keys[index]).then(function(blob) {
            if (blob && blob.size > 0) {
                return processBlob(blob).then(function(res) {
                    if (res) return res;
                    return tryIDBList(keys, index + 1);
                });
            }
            return tryIDBList(keys, index + 1);
        }).catch(function() {
            return tryIDBList(keys, index + 1);
        });
    }

    // Helper: Try DOM extraction for Zoom (high-res swipe card only)
    function tryZoomDOM() {
        var isDetailOpen = document.getElementById('detailPanel') && document.getElementById('detailPanel').classList.contains('open');
        if (!isDetailOpen || (matchingProd && typeof curProduct !== 'undefined' && curProduct && matchingProd.id !== curProduct.id && matchingProd.docId !== curProduct.docId)) {
            return Promise.resolve(null);
        }
        try {
            var decoded = decodeURIComponent(zoomBaseKey || cacheKey);
            var filename = decoded.substring(decoded.lastIndexOf('/') + 1).split('?')[0].toLowerCase();
            var designNum = parseInt(filename.replace(/\D/g, ''), 10);

            var cards = document.querySelectorAll('.swipe-card');
            for (var i = 0; i < cards.length; i++) {
                var c = cards[i];
                var d = (c.getAttribute('data-design') || '').toLowerCase();
                var dNum = parseInt(d.replace(/\D/g, ''), 10);
                if (d === filename || d === filename.replace(/\.[^.]+$/, '') || (!isNaN(designNum) && !isNaN(dNum) && designNum === dNum)) {
                    var img = c.querySelector('img');
                    // ONLY extract from DOM if Zoom is CONFIRMED loaded and >= 600px!
                    if (img && img.getAttribute('data-loaded-zoom') === 'true' && img.naturalWidth >= 600) {
                        var canvas = document.createElement('canvas');
                        canvas.width = img.naturalWidth;
                        canvas.height = img.naturalHeight;
                        var ctx = canvas.getContext('2d');
                        ctx.drawImage(img, 0, 0);
                        var dataUrl = canvas.toDataURL(forceJpeg ? 'image/jpeg' : 'image/webp', 0.92);
                        if (dataUrl && dataUrl.length > 100) return Promise.resolve(dataUrl);
                    }
                }
            }
        } catch(e){}
        return Promise.resolve(null);
    }

    // Helper: Try Network for a list of URLs
    function tryNetworkList(keys, index) {
        if (index >= keys.length) return Promise.resolve(null);
        var fetchUrl = keys[index];
        if (!fetchUrl || !fetchUrl.startsWith('http') || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
            return tryNetworkList(keys, index + 1);
        }

        var ctrlC = new AbortController();
        var tidC = setTimeout(function() { ctrlC.abort(); }, 12000);
        return (window.fetchWithRetry ? window.fetchWithRetry(fetchUrl, { signal: ctrlC.signal }, 0) : fetch(fetchUrl, { signal: ctrlC.signal }))
            .then(function(res) { 
                clearTimeout(tidC);
                if (res.ok) return res.blob();
                throw new Error("HTTP " + res.status);
            })
            .then(function(netBlob) { 
                if (netBlob.size === 0) throw new Error("Zero byte file");
                if (typeof saveImageToDB === 'function') {
                    saveImageToDB(fetchUrl, netBlob).catch(() => {});
                }
                if (window.sessionImageCache) {
                    try { window.sessionImageCache.set(fetchUrl, netBlob); } catch(e){}
                }
                return processBlob(netBlob); 
            })
            .then(function(res) {
                if (res) return res;
                return tryNetworkList(keys, index + 1);
            })
            .catch(function() {
                clearTimeout(tidC);
                return tryNetworkList(keys, index + 1); 
            });
    }

    // Emergency Fallback: Try Grid from IDB, DOM, Network, and Directory Scan
    function tryGridFallback() {
        if (gridUrlsToTry.length === 0) return Promise.resolve(null);

        // 1. Check IDB for Grid
        return tryIDBList(gridUrlsToTry, 0).then(function(idbRes) {
            if (idbRes) return idbRes;

            // 2. Check DOM for Grid
            try {
                var decoded = decodeURIComponent(gridBaseKey || cacheKey);
                var filename = decoded.substring(decoded.lastIndexOf('/') + 1).split('?')[0].toLowerCase();
                var designNum = parseInt(filename.replace(/\D/g, ''), 10);

                var isDetailOpen = document.getElementById('detailPanel') && document.getElementById('detailPanel').classList.contains('open');
                if (isDetailOpen && (!matchingProd || !curProduct || matchingProd.id === curProduct.id || (matchingProd.docId && matchingProd.docId === curProduct.docId))) {
                    var cards = document.querySelectorAll('.swipe-card');
                    for (var i = 0; i < cards.length; i++) {
                        var c = cards[i];
                        var d = (c.getAttribute('data-design') || '').toLowerCase();
                        var dNum = parseInt(d.replace(/\D/g, ''), 10);
                        if (d === filename || d === filename.replace(/\.[^.]+$/, '') || (!isNaN(designNum) && !isNaN(dNum) && designNum === dNum)) {
                            var img = c.querySelector('img');
                            if (img && img.naturalWidth > 0) {
                                var canvas = document.createElement('canvas');
                                canvas.width = img.naturalWidth;
                                canvas.height = img.naturalHeight;
                                var ctx = canvas.getContext('2d');
                                ctx.drawImage(img, 0, 0);
                                var dataUrl = canvas.toDataURL(forceJpeg ? 'image/jpeg' : 'image/webp', 0.92);
                                if (dataUrl && dataUrl.length > 100) return dataUrl;
                            }
                        }
                    }
                }
            } catch(e){}

            // 3. Check Network for Grid
            return tryNetworkList(gridUrlsToTry, 0).then(function(netRes) {
                if (netRes) return netRes;

                // 4. Directory Scan for Covers
                if (isCoverOrGarbage) {
                    try {
                        var bucket = "durga-sarees.firebasestorage.app";
                        var urlObj = new URL(cacheKey);
                        var pathName = decodeURIComponent(urlObj.pathname.split('/o/')[1]); 
                        var fwdPath = pathName.substring(0, pathName.lastIndexOf('/'));
                        var listPrefix = fwdPath.split('/').map(function(s) { return encodeURIComponent(s); }).join('/') + '/';
                        var listUrl = "https://firebasestorage.googleapis.com/v0/b/" + bucket + "/o?prefix=" + listPrefix + "&delimiter=/";
                        
                        return (window.fetchWithRetry ? window.fetchWithRetry(listUrl, {}, 0) : fetch(listUrl))
                            .then(function(r) { return r.json(); })
                            .then(function(data) {
                                var files = (data.items || [])
                                    .map(function(item) { return item.name.substring(item.name.lastIndexOf('/') + 1); })
                                    .filter(function(f) { return /\.(webp|jpg|jpeg|png)$/i.test(f); });
                                if (files.length > 0) {
                                    files.sort(function(a, b) { return (parseInt(a.replace(/\D/g, '')) || 999) - (parseInt(b.replace(/\D/g, '')) || 999); });
                                    var finalUrl = "https://firebasestorage.googleapis.com/v0/b/" + bucket + "/o/" + fwdPath.split('/').map(function(s) { return encodeURIComponent(s); }).join('%2F') + "%2F" + encodeURIComponent(files[0]) + "?alt=media";
                                    return (window.fetchWithRetry ? window.fetchWithRetry(finalUrl, {}, 0) : fetch(finalUrl)).then(function(r) { return r.ok ? r.blob() : null; }).then(function(b) { return b ? processBlob(b) : null; });
                                }
                                return null;
                            }).catch(function() { return null; });
                    } catch (e) { return null; }
                }
                return null;
            });
        });
    }

    // Pipeline:
    // If zoom requested:
    // 1. Try Zoom in IDB (only Zoom URLs)
    // 2. Try Zoom in DOM (only if data-loaded-zoom === 'true' and naturalWidth >= 600)
    // 3. Try Zoom from Network (full HD)
    // 4. Emergency fallback: Grid IDB -> Grid DOM -> Grid Network -> List Scan
    if (zoomUrlsToTry.length > 0) {
        return tryIDBList(zoomUrlsToTry, 0).then(function(idbRes) {
            if (idbRes) return idbRes;
            return tryZoomDOM().then(function(domRes) {
                if (domRes) return domRes;
                return tryNetworkList(zoomUrlsToTry, 0).then(function(netRes) {
                    if (netRes) return netRes;
                    return tryGridFallback();
                });
            });
        });
    }

    // If not a Zoom request (Grid URL requested explicitly):
    return tryGridFallback();
}
window.getBase64FromCache = getBase64FromCache;




// ==========================================
// Helper: Get Firebase URL for a design
// ==========================================

async function resolveCorrectUrl(p, dId, overrideFolder) {
    if (!p) return null;
    
    // 1. Check if the cover is explicitly remapped via dsFallbackMap
    var cleanDId = (dId || '').replace(/\.[^/.]+$/, '').trim();
    var isCover = (!cleanDId || cleanDId.toUpperCase() === 'DIRECT' || cleanDId.toLowerCase() === 'cover' || cleanDId.toLowerCase() === 'cover1');
    var dsFallbackMap = {};
    try { dsFallbackMap = JSON.parse(localStorage.getItem("dsFallbackMap") || "{}"); } catch(e){}
    var fallbackFileName = p.coverDesignId || dsFallbackMap[p.gridUrl] || dsFallbackMap[p.zoomUrl];

    if (isCover && fallbackFileName) {
        dId = fallbackFileName;
        isCover = false; // treat as named design now
    }

    var bucket = "durga-sarees.firebasestorage.app";
    var fbBase = "https://firebasestorage.googleapis.com/v0/b/" + bucket + "/o/";
    
    // Always default to high-res zoomUrl for high-res sharing & PDF.
    // overrideFolder is only used if explicitly provided (e.g. PDF multi-item thumbnail grid)
    var folderPath = overrideFolder || ((p.zoomUrl && p.zoomUrl !== "None") ? p.zoomUrl : p.gridUrl);
    if (!folderPath) folderPath = p.zoomUrl || p.gridUrl || "";
    var encPath = folderPath.trim().replace(/\\/g, '/').split('/').filter(Boolean).map(s => encodeURIComponent(s.trim())).join('%2F');
    
    var fileName;
    if (isCover) {
        fileName = "cover.webp";
    } else if (dId && /\.(webp|jpg|jpeg|png)$/i.test(dId)) {
        fileName = dId;
    } else if (dId) {
        fileName = String(dId).trim() + ".webp";
    } else {
        fileName = "cover.webp";
    }

    return fbBase + encPath + "%2F" + encodeURIComponent(fileName) + "?alt=media";
}
window.resolveCorrectUrl = resolveCorrectUrl;



// ==========================================
// LOGO LOADER — Loads logo.png from assets as base64 for PDF embedding
// ==========================================
var _cachedLogoBase64 = null;
function getLogoBase64() {
    if (_cachedLogoBase64) return Promise.resolve(_cachedLogoBase64);
    return new Promise(function(resolve) {
        var img = new Image();
        img.crossOrigin = "Anonymous";
        img.onload = function() {
            try {
                var canvas = document.createElement('canvas');
                canvas.width = img.naturalWidth || img.width;
                canvas.height = img.naturalHeight || img.height;
                canvas.getContext('2d').drawImage(img, 0, 0);
                _cachedLogoBase64 = canvas.toDataURL('image/png');
                resolve(_cachedLogoBase64);
            } catch(e) { resolve(null); }
        };
        img.onerror = function() { resolve(null); };
        img.src = './logo.png';
    });
}

// ==========================================
// CART ORDER PDF — LIGHTNING FAST FROM GRID CACHE
// Provisional Order Request / Indent Layout
// ==========================================
function blobToCompactPdfJpeg(blob, maxDim, quality) {
    if (!blob || blob.size === 0) return Promise.resolve(null);
    if (blob.type === 'image/jpeg' && blob.size <= 25000) {
        return blobToBase64Direct(blob);
    }
    var limit = maxDim || 280;
    var q = quality || 0.72;
    function encodeSource(srcObj, w, h, cleanup) {
        try {
            var scale = (w > limit || h > limit) ? (limit / Math.max(w, h)) : 1;
            var cw = Math.max(1, Math.round(w * scale));
            var ch = Math.max(1, Math.round(h * scale));
            var canvas = document.createElement('canvas');
            canvas.width = cw;
            canvas.height = ch;
            var ctx = canvas.getContext('2d');
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(0, 0, cw, ch);
            ctx.drawImage(srcObj, 0, 0, cw, ch);
            if (cleanup) cleanup();
            return canvas.toDataURL('image/jpeg', q);
        } catch (e) {
            if (cleanup) cleanup();
            return null;
        }
    }
    if (typeof createImageBitmap === 'function') {
        return createImageBitmap(blob).then(function (bmp) {
            var out = encodeSource(bmp, bmp.width, bmp.height, function () { try { bmp.close(); } catch (e) {} });
            return out || blobToBase64Direct(blob);
        }).catch(function () {
            return blobToJpegForPDF(blob);
        });
    }
    return new Promise(function (resolve) {
        var url = URL.createObjectURL(blob);
        var img = new Image();
        img.onload = function () {
            var out = encodeSource(img, img.naturalWidth || img.width, img.naturalHeight || img.height, function () { URL.revokeObjectURL(url); });
            resolve(out || null);
        };
        img.onerror = function () {
            URL.revokeObjectURL(url);
            resolve(null);
        };
        img.src = url;
    });
}

async function generateCartOrderPDF(actionType) {
    var bootScreen = document.getElementById('boot');
    var bootMsg = document.getElementById('bootMsg');
    if (bootScreen) { bootScreen.style.display = 'flex'; }
    if (bootMsg) bootMsg.innerText = "Generating Order Request PDF...";

    window._ignoreCustomerMarkup = true;
    try {
        const { jsPDF } = window.jspdf;

        // ── Collect cart data ──────────────────────────────
        var cartKeys = Object.keys(cart);
        if (cartKeys.length === 0) {
            if (bootScreen) bootScreen.style.display = 'none';
            alert("Your cart is empty!");
            return;
        }

        // Group by product (same as cart UI)
        var groups = {};
        for (var k in cart) {
            var item = cart[k];
            if (!item || !item.p || !item.p.id) continue;
            if (!groups[item.p.id]) groups[item.p.id] = { p: item.p, items: [] };
            groups[item.p.id].items.push(item);
        }

        var groupArr = Object.values(groups);
        if (groupArr.length === 0) {
            if (bootScreen) bootScreen.style.display = 'none';
            alert("Cart is empty!");
            return;
        }

        // ── Fetch all needed images from Grid cache in parallel ─────────────
        var totalQtyAll = 0;
        var flatTasks = [];
        for (var g of groupArr) {
            for (var item of g.items) {
                totalQtyAll += parseInt(item.qty) || 0;
                flatTasks.push({ p: g.p, item: item });
            }
        }

        if (bootMsg) bootMsg.innerText = "Preparing Grid Thumbnails...";

        var dsFallbackMap = {};
        try { dsFallbackMap = JSON.parse(localStorage.getItem("dsFallbackMap") || "{}"); } catch (e) {}
        var resolvedMemo = {};

        async function loadCompactGridThumb(prod, itemObj) {
            var dId = itemObj.design || 'DIRECT';
            var memoKey = (prod.id || prod.docId || prod.name || '') + '::' + dId;
            if (Object.prototype.hasOwnProperty.call(resolvedMemo, memoKey)) {
                itemObj._pdfImgSrc = resolvedMemo[memoKey].src;
                itemObj._pdfFailReason = resolvedMemo[memoKey].reason;
                return;
            }
            var cleanDId = String(dId).replace(/\.[^/.]+$/, '').trim().toUpperCase();
            var isCoverReq = (!cleanDId || cleanDId === 'DIRECT' || cleanDId === 'COVER' || cleanDId === 'COVER1');
            var blob = null;

            // 1. Direct Grid cover key fast-path (Phase 1 saves cover under p.gridUrl)
            if (isCoverReq && prod.gridUrl && prod.gridUrl !== 'None') {
                blob = await getImageFromDB(prod.gridUrl);
            }

            // 2. Strictly Grid IDB lookup first for tiny PDF size & instant load
            var lookupIds = [];
            if (isCoverReq) {
                var fbCover = prod.coverDesignId || dsFallbackMap[prod.gridUrl] || dsFallbackMap[prod.zoomUrl];
                if (fbCover) lookupIds.push(fbCover);
                lookupIds.push('cover', 'cover1', '01', '1');
            } else {
                lookupIds.push(dId);
            }

            if (!blob && prod.gridUrl && prod.gridUrl !== 'None') {
                for (var li = 0; li < lookupIds.length && !blob; li++) {
                    var gk = await window.findDesignKeyInCache(prod.gridUrl, lookupIds[li]);
                    if (gk) blob = await getImageFromDB(gk);
                }
            }

            // 3. Fallback to Zoom IDB only if absent from Grid IDB (will still be downscaled to 280px JPEG)
            if (!blob && prod.zoomUrl && prod.zoomUrl !== 'None' && prod.zoomUrl !== prod.gridUrl) {
                for (var zi = 0; zi < lookupIds.length && !blob; zi++) {
                    var zk = await window.findDesignKeyInCache(prod.zoomUrl, lookupIds[zi]);
                    if (zk) blob = await getImageFromDB(zk);
                }
            }

            // 4. Online Grid network fallback (400px Grid file, bounded timeout)
            if (!blob && typeof navigator !== 'undefined' && navigator.onLine !== false) {
                var resolvedUrl = await resolveCorrectUrl(prod, dId, prod.gridUrl);
                if (resolvedUrl) {
                    var tryUrls = [resolvedUrl];
                    if (/\.webp(\?|$)/i.test(resolvedUrl)) {
                        tryUrls.push(resolvedUrl.replace(/\.webp(\?|$)/i, '.jpg$1'));
                        tryUrls.push(resolvedUrl.replace(/\.webp(\?|$)/i, '.png$1'));
                    }
                    if (isCoverReq) {
                        var u1 = await resolveCorrectUrl(prod, '01', prod.gridUrl);
                        if (u1 && tryUrls.indexOf(u1) === -1) tryUrls.push(u1);
                    }
                    for (var ti = 0; ti < tryUrls.length && !blob; ti++) {
                        try {
                            var ctrl = new AbortController();
                            var tid = setTimeout(function () { ctrl.abort(); }, 5000);
                            var res = await fetch(tryUrls[ti], { signal: ctrl.signal });
                            clearTimeout(tid);
                            if (res && res.ok) {
                                var netB = await res.blob();
                                if (netB && netB.size > 0) {
                                    blob = netB;
                                    if (typeof saveImageToDB === 'function') {
                                        saveImageToDB(tryUrls[ti], netB).catch(function () {});
                                    }
                                }
                            }
                        } catch (e) {}
                    }
                }
            }

            if (blob) {
                var compactSrc = await blobToCompactPdfJpeg(blob, 280, 0.72);
                itemObj._pdfImgSrc = compactSrc;
                itemObj._pdfFailReason = compactSrc ? null : 'Decode error';
            } else {
                itemObj._pdfImgSrc = null;
                itemObj._pdfFailReason = isCoverReq ? 'Cover not synced' : 'Design not synced';
            }
            resolvedMemo[memoKey] = { src: itemObj._pdfImgSrc, reason: itemObj._pdfFailReason };
        }

        // Process up to 8 thumbnails concurrently for lightning-fast generation
        for (var fi = 0; fi < flatTasks.length; fi += 8) {
            var batch = flatTasks.slice(fi, fi + 8);
            await Promise.all(batch.map(function (t) { return loadCompactGridThumb(t.p, t.item); }));
        }

        if (bootMsg) bootMsg.innerText = "Building PDF...";

        // ── PDF Setup ──────────────────────────────────────
        var doc = new jsPDF('p', 'pt', 'a4');
        var PW = 595, PH = 842;
        var margin = 24;
        var y = margin;

        // ── Load logo ──────────────────────────────────────
        var logoBase64 = await getLogoBase64();

        // ── PAGE HEADER ────────────────────────────────────
        var LOGO_H = 38;
        if (logoBase64) {
            try {
                var logoProp = doc.getImageProperties(logoBase64);
                var logoW = LOGO_H * (logoProp.width / logoProp.height);
                logoW = Math.min(logoW, 140); // cap width
                // Clickable logo image → website
                doc.link(margin, y, logoW, LOGO_H, { url: WEBSITE_BASE });
                doc.addImage(logoBase64, 'PNG', margin, y, logoW, LOGO_H, undefined, 'FAST');
            } catch(e) {
                // Fallback text logo
                doc.setFillColor(139, 0, 0);
                doc.rect(margin, y, 110, LOGO_H, 'F');
                doc.setFontSize(13); doc.setFont("helvetica", "bold"); doc.setTextColor(255,255,255);
                doc.textWithLink("DURGA SAREES", margin + 8, y + 24, { url: WEBSITE_BASE });
            }
        } else {
            doc.setFillColor(139, 0, 0);
            doc.rect(margin, y, 110, LOGO_H, 'F');
            doc.setFontSize(13); doc.setFont("helvetica", "bold"); doc.setTextColor(255,255,255);
            doc.textWithLink("DURGA SAREES", margin + 8, y + 24, { url: WEBSITE_BASE });
        }

        // Title, Ref No and Date/Time
        var today = new Date();
        var dateStr = ("0" + today.getDate()).slice(-2) + "/" + ("0" + (today.getMonth() + 1)).slice(-2) + "/" + today.getFullYear();
        var timeStr = ("0" + today.getHours()).slice(-2) + ":" + ("0" + today.getMinutes()).slice(-2);
        var refNo = "REQ-" + String(today.getFullYear()).slice(-2) + ("0" + (today.getMonth() + 1)).slice(-2) + ("0" + today.getDate()).slice(-2) + "-" + ("0" + today.getHours()).slice(-2) + ("0" + today.getMinutes()).slice(-2);

        // Date & Ref right aligned
        doc.setFontSize(8.5);
        doc.setFont("helvetica", "bold");
        doc.setTextColor(40, 40, 40);
        doc.text("Request Date: " + dateStr + "  " + timeStr, PW - margin, y + 12, { align: "right" });
        doc.setFontSize(8);
        doc.setFont("helvetica", "normal");
        doc.setTextColor(90, 90, 90);
        doc.text("Ref: " + refNo, PW - margin, y + 24, { align: "right" });

        // Corporate Title + Pending Approval Pill centered
        doc.setFontSize(13.5);
        doc.setFont("helvetica", "bold");
        doc.setTextColor(139, 0, 0);
        doc.text("ORDER REQUEST FORM", PW / 2, y + 15, { align: "center" });

        var badgeText = "PROVISIONAL INDENT  •  PENDING APPROVAL";
        doc.setFontSize(7.5);
        doc.setFont("helvetica", "bold");
        var badgeW = doc.getTextWidth(badgeText) + 16;
        doc.setFillColor(254, 243, 199);
        doc.setDrawColor(217, 119, 6);
        doc.setLineWidth(0.6);
        doc.roundedRect((PW - badgeW) / 2, y + 21, badgeW, 14, 3, 3, 'FD');
        doc.setTextColor(146, 64, 14);
        doc.text(badgeText, PW / 2, y + 30.5, { align: "center" });

        y += Math.max(LOGO_H, 38) + 3;

        // Divider
        doc.setDrawColor(139, 0, 0);
        doc.setLineWidth(1.2);
        doc.line(margin, y, PW - margin, y);
        y += 9;

        // ── PARTY / CUSTOMER DETAILS ───────────────────────
        var dsCustomer = null;
        try {
            dsCustomer = (typeof window.getEffectiveOrderCustomerDetails === 'function')
                ? window.getEffectiveOrderCustomerDetails()
                : JSON.parse(localStorage.getItem("dsCustomerDetails") || "null");
            if (dsCustomer && (dsCustomer.name || dsCustomer.firm)) {
                    var displayParty = dsCustomer.name || dsCustomer.firm || "Customer";
                    doc.setFontSize(9.5);
                    doc.setFont("helvetica", "bold");
                    doc.setTextColor(139, 0, 0);
                    doc.text("Party Details:", margin, y);
                    y += 11;

                    doc.setFontSize(9);
                    doc.setTextColor(40, 40, 40);

                    // Left Column: Party -> Station (below Party) -> Agent (below Station). State removed.
                    var leftCol = [];
                    leftCol.push({ label: "Party: ", val: displayParty, bold: true });
                    leftCol.push({ label: "Station: ", val: dsCustomer.station ? String(dsCustomer.station) : "-" });
                    leftCol.push({ label: "Agent: ", val: dsCustomer.agent ? String(dsCustomer.agent) : "Direct" });

                    // Right Column: Firm (if different), Phone, Transport, GST, Address
                    var rightCol = [];
                    if (dsCustomer.firm && dsCustomer.firm !== displayParty) {
                        rightCol.push({ label: "Firm: ", val: dsCustomer.firm });
                    }
                    if (dsCustomer.phone) rightCol.push({ label: "Phone: ", val: dsCustomer.phone });
                    var tVal = dsCustomer.transport || localStorage.getItem('ds_preferred_transport') || '';
                    if (tVal) rightCol.push({ label: "Transport: ", val: tVal });
                    if (dsCustomer.gst) rightCol.push({ label: "GST: ", val: dsCustomer.gst });
                    if (dsCustomer.address) rightCol.push({ label: "Address: ", val: dsCustomer.address });

                    var rightColX = PW / 2 + 18;
                    var leftMaxW = rightColX - margin - 12;
                    var rightMaxW = PW - margin - rightColX;
                    var lineY = y;
                    var maxRows = Math.max(leftCol.length, rightCol.length);
                    for (var i = 0; i < maxRows; i++) {
                        var rowLines = 1;
                        if (leftCol[i]) {
                            doc.setFont("helvetica", "bold");
                            var lLblW = doc.getTextWidth(leftCol[i].label);
                            doc.text(leftCol[i].label, margin, lineY);
                            doc.setFont("helvetica", leftCol[i].bold ? "bold" : "normal");
                            var lWrapped = doc.splitTextToSize(String(leftCol[i].val || ""), Math.max(60, leftMaxW - lLblW));
                            doc.text(lWrapped, margin + lLblW, lineY);
                            if (lWrapped.length > rowLines) rowLines = lWrapped.length;
                        }
                        if (rightCol[i]) {
                            doc.setFont("helvetica", "bold");
                            var rLblW = doc.getTextWidth(rightCol[i].label);
                            doc.text(rightCol[i].label, rightColX, lineY);
                            doc.setFont("helvetica", "normal");
                            var rWrapped = doc.splitTextToSize(String(rightCol[i].val || ""), Math.max(60, rightMaxW - rLblW));
                            doc.text(rWrapped, rightColX + rLblW, lineY);
                            if (rWrapped.length > rowLines) rowLines = rWrapped.length;
                        }
                        lineY += rowLines * 10;
                    }

                    y = lineY + 3;

                    doc.setDrawColor(200, 200, 200);
                    doc.setLineWidth(0.5);
                    doc.line(margin, y, PW - margin, y);
                    y += 9;
            }
        } catch(e) {}

        // ── PRODUCT BLOCKS ─────────────────────────────────
        var THUMB_SIZE = 80;
        var DESIGN_COLS = 5;
        var THUMB_GAP = 3;
        var CELL_W = (PW - (margin * 2)) / DESIGN_COLS;

        for (var gi = 0; gi < groupArr.length; gi++) {
            var g = groupArr[gi];
            var p = g.p;
            var pTotalQty = g.items.reduce((s, i) => s + (parseInt(i.qty) || 0), 0);

            // ── Check if enough space for header AND first row of images ──
            var blockHeaderH = 24;
            var firstRowH = THUMB_SIZE + 14;
            if (y + blockHeaderH + firstRowH > PH - margin) {
                doc.addPage();
                y = margin;
            }

            // ── Product Header (Single-line compact professional bar) ──
            var wixUrl = buildWixProductUrl(p);
            doc.setFillColor(248, 250, 252);
            doc.roundedRect(margin, y, PW - margin * 2, blockHeaderH, 3, 3, 'F');
            doc.setDrawColor(203, 213, 225);
            doc.setLineWidth(0.5);
            doc.roundedRect(margin, y, PW - margin * 2, blockHeaderH, 3, 3, 'D');
            doc.setFillColor(139, 0, 0);
            doc.rect(margin, y, 3, blockHeaderH, 'F');

            // Product name + Category + Qty + Packing + Price on ONE single line (no SKU)
            var secBadge = (p.section && p.section.trim()) ? "[" + p.section.toUpperCase() + "] " : "";
            var nameText = secBadge + (p.name || "Unknown");
            var effPdfPrice = (window.getProductEffectivePrice ? window.getProductEffectivePrice(p) : p.price);
            var infoParts = [];
            var catLabel = String(p.cat || p.category || '').trim();
            if (catLabel) infoParts.push("Cat: " + catLabel);
            infoParts.push("Qty: " + pTotalQty + " pcs");
            if (p.packing) infoParts.push("Pack: " + p.packing);
            if (effPdfPrice) infoParts.push("Price: Rs." + effPdfPrice);
            var infoText = "  |  " + infoParts.join("  •  ");

            doc.setFontSize(8.5);
            doc.setFont("helvetica", "normal");
            var infoW = doc.getTextWidth(infoText);
            var maxBarW = (PW - margin * 2) - 18;
            doc.setFont("helvetica", "bold");
            doc.setFontSize(11);
            if (doc.getTextWidth(nameText) + infoW > maxBarW) {
                doc.setFontSize(9.5);
                while (nameText.length > 10 && doc.getTextWidth(nameText + "...") + infoW > maxBarW) {
                    nameText = nameText.slice(0, -1);
                }
                if (doc.getTextWidth(nameText) + infoW > maxBarW) nameText = nameText.trim() + "...";
            }

            doc.setTextColor(139, 0, 0);
            doc.textWithLink(nameText, margin + 8, y + 15.5, { url: wixUrl });
            var nameW = doc.getTextWidth(nameText);
            doc.setDrawColor(139, 0, 0);
            doc.setLineWidth(0.45);
            doc.line(margin + 8, y + 17.5, margin + 8 + nameW, y + 17.5);

            doc.setFontSize(8.5);
            doc.setFont("helvetica", "bold");
            doc.setTextColor(51, 65, 85);
            doc.text(infoText, margin + 8 + nameW + 2, y + 15.5);

            y += blockHeaderH + 4;

            // ── Design Thumbnails Row ──────────────────────
            // Split items into rows of DESIGN_COLS
            var items = g.items;
            for (var row = 0; row < Math.ceil(items.length / DESIGN_COLS); row++) {
                var rowItems = items.slice(row * DESIGN_COLS, (row + 1) * DESIGN_COLS);
                var rowH = THUMB_SIZE + 14;

                if (y + rowH > PH - margin) {
                    doc.addPage();
                    y = margin;
                }

                for (var ci = 0; ci < rowItems.length; ci++) {
                    var item = rowItems[ci];
                    var cellX = margin + ci * CELL_W;
                    var dId = item.design || 'DIRECT';
                    var dLabel = (dId === 'DIRECT') ? 'Cover' : dId;

                    // Thumbnail image — clickable link to Wix product page
                    if (item._pdfImgSrc) {
                        try {
                            var imgProps = doc.getImageProperties(item._pdfImgSrc);
                            var iW = CELL_W - THUMB_GAP;
                            var iH = THUMB_SIZE;
                            var imgRatio = imgProps.width / imgProps.height;
                            var drawW = iH * imgRatio;
                            var drawH = iH;
                            if (drawW > iW) { drawW = iW; drawH = iW / imgRatio; }
                            var imgX = cellX + ((CELL_W - THUMB_GAP - drawW) / 2);
                            var imgY = y;
                            doc.addImage(item._pdfImgSrc, 'JPEG', imgX, imgY, drawW, drawH, undefined, 'FAST');
                            // Make the thumbnail image a clickable link to specific design
                            var designAppUrl = buildAppProductUrl(p, dId);
                            doc.link(imgX, imgY, drawW, drawH, { url: designAppUrl });
                        } catch(e) {
                            // Render error placeholder with reason
                            var errMsg = item._pdfFailReason || 'Render error';
                            doc.setFillColor(240, 240, 240);
                            doc.rect(cellX + 3, y, CELL_W - THUMB_GAP - 6, THUMB_SIZE, 'F');
                            doc.setFontSize(6);
                            doc.setTextColor(150, 150, 150);
                            doc.text(errMsg, cellX + (CELL_W - THUMB_GAP) / 2, y + THUMB_SIZE / 2, { align: 'center', maxWidth: CELL_W - THUMB_GAP - 6 });
                        }
                    } else {
                        // No image in cache — draw grey block + short reason
                        var reason = item._pdfFailReason || 'Not synced';
                        doc.setFillColor(240, 240, 240);
                        doc.rect(cellX + 3, y, CELL_W - THUMB_GAP - 6, THUMB_SIZE, 'F');
                        doc.setFontSize(6);
                        doc.setTextColor(150, 150, 150);
                        doc.text(reason, cellX + (CELL_W - THUMB_GAP) / 2, y + THUMB_SIZE / 2, { align: 'center', maxWidth: CELL_W - THUMB_GAP - 6 });
                    }

                    // Single row Design Label + Qty
                    doc.setFontSize(8.5);
                    doc.setFont("helvetica", "bold");
                    var labelX = cellX + (CELL_W - THUMB_GAP) / 2;
                    var dLabelText = dLabel + " * ";
                    var qtyText = (item.qty || 0) + " pcs";
                    
                    var dLabelW = doc.getTextWidth(dLabelText);
                    var qtyW = doc.getTextWidth(qtyText);
                    var totalW = dLabelW + qtyW;
                    var startX = labelX - (totalW / 2);
                    
                    doc.setTextColor(40, 40, 40);
                    var designUrl = buildAppProductUrl(p, dId);
                    doc.textWithLink(dLabelText, startX, y + THUMB_SIZE + 10, { url: designUrl });
                    doc.setTextColor(255, 63, 108);
                    doc.text(qtyText, startX + dLabelW, y + THUMB_SIZE + 10);
                }

                y += rowH + 2;
            }

            y += 4; // Space between product blocks
        }

        // ── DISCLAIMER & FOOTER ─────────────────────────────
        if (y + 110 > PH - margin) {
            doc.addPage();
            y = margin;
        }

        // Corporate Provisional Request Disclaimer Box
        doc.setFillColor(255, 251, 235);
        doc.setDrawColor(245, 158, 11);
        doc.setLineWidth(0.6);
        doc.roundedRect(margin, y, PW - margin * 2, 40, 4, 4, 'FD');
        doc.setFontSize(8);
        doc.setFont("helvetica", "bold");
        doc.setTextColor(146, 64, 14);
        doc.text("IMPORTANT: PROVISIONAL ORDER REQUEST (APPROVAL PENDING)", margin + 10, y + 13);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(7.5);
        doc.setTextColor(100, 70, 20);
        var disclaimerLines = doc.splitTextToSize(
            "This form is only a customer selection / purchase request and NOT a confirmed Sales Order or Tax Invoice. Stock availability, rates, credit terms, and dispatch are subject to verification and formal approval by Durga Sarees.",
            PW - margin * 2 - 20
        );
        doc.text(disclaimerLines, margin + 10, y + 24);
        y += 50;

        doc.setDrawColor(200, 200, 200);
        doc.setLineWidth(0.5);
        doc.line(margin, y, PW - margin, y);
        y += 18;

        // "Thank you"
        doc.setFontSize(12);
        doc.setFont("helvetica", "italic");
        doc.setTextColor(139, 0, 0);
        doc.text("Thank you for your enquiry with Durga Sarees!", PW / 2, y, { align: "center" });
        y += 18;

        doc.setFontSize(8);
        doc.setFont("helvetica", "normal");
        doc.setTextColor(100, 100, 100);
        
        var t1 = "Total Items: " + totalQtyAll + " pcs  |  Products: " + groupArr.length + "  |  ";
        var t2 = "WhatsApp: +91 99982 32380";
        var w1 = doc.getTextWidth(t1);
        var w2 = doc.getTextWidth(t2);
        var tTotalW = w1 + w2;
        var tStartX = (PW - tTotalW) / 2;

        doc.text(t1, tStartX, y);
        doc.setTextColor(37, 211, 102); // WhatsApp green
        doc.textWithLink(t2, tStartX + w1, y, { url: "https://wa.me/919998232380" });
        y += 14;

        doc.setFontSize(8);
        doc.setTextColor(0, 100, 200);
        doc.textWithLink("www.durgasarees.com", PW / 2, y, { url: WEBSITE_BASE, align: "center" });

        // Brand logo below text
        if (logoBase64) {
            try {
                var logoProp = doc.getImageProperties(logoBase64);
                var fLogoH = 34;
                var fLogoW = fLogoH * (logoProp.width / logoProp.height);
                fLogoW = Math.min(fLogoW, 120);
                var fLogoX = (PW - fLogoW) / 2;
                var fLogoY = y + 10;
                doc.link(fLogoX, fLogoY, fLogoW, fLogoH, { url: WEBSITE_BASE });
                doc.addImage(logoBase64, 'PNG', fLogoX, fLogoY, fLogoW, fLogoH, undefined, 'FAST');
            } catch(e) {}
        }

        // ── OUTPUT (Party + Order visible in PDF name) ──────
        var rawPartyName = (dsCustomer && (dsCustomer.name || dsCustomer.firm)) ? String(dsCustomer.name || dsCustomer.firm).trim() : "Customer";
        var safePartyFile = rawPartyName.replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 32) || "Customer";
        var shortDate = ("0" + today.getDate()).slice(-2) + "-" + ("0" + (today.getMonth() + 1)).slice(-2) + "-" + String(today.getFullYear()).slice(-2);
        var fileName = "Order_" + safePartyFile + "_" + shortDate + ".pdf";
        var pdfDocTitle = "Order Request - " + rawPartyName + " (" + shortDate + ")";
        try {
            doc.setProperties({
                title: pdfDocTitle,
                subject: "Provisional Order Request (Pending Approval)",
                creator: "Durga Sarees"
            });
        } catch (propErr) {}

        // Build plain-text provisional request caption for WhatsApp
        var waText = "*Provisional Order Request (Pending Approval)* — Durga Sarees\nRef: " + refNo + "\n\n";
        if (dsCustomer && (dsCustomer.name || dsCustomer.firm)) {
            waText += "*Party Details:*\n";
            waText += "Party: " + (dsCustomer.name || dsCustomer.firm) + "\n";
            waText += "Station: " + (dsCustomer.station || "-") + "\n";
            waText += "Agent: " + (dsCustomer.agent || "Direct") + "\n";
            if (dsCustomer.phone) waText += "Phone: " + dsCustomer.phone + "\n";
            waText += "\n";
        }
        for (var gi2 = 0; gi2 < groupArr.length; gi2++) {
            var gg = groupArr[gi2];
            var secTag = (gg.p.section && gg.p.section.trim()) ? "[" + gg.p.section.toUpperCase() + "] " : "";
            waText += "*" + secTag + gg.p.name + "*";
            if (gg.p.sku) waText += " (SKU: " + gg.p.sku + ")";
            waText += "\n";
            gg.items.forEach(function(item) {
                var dName = (item.design === 'DIRECT') ? 'Cover' : item.design;
                waText += "  - " + dName + ": " + item.qty + " pcs\n";
            });
            waText += "\n";
        }
        waText += "*Total Requested: " + totalQtyAll + " pcs*\n";
        waText += "_Note: Subject to stock availability & final confirmation._\n";
        waText += "www.durgasarees.com";

        if (bootScreen) bootScreen.style.display = 'none';

        var isNative = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
        var fsPlugin = isNative ? (window.CapacitorFilesystem || (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Filesystem)) : null;
        var sharePlugin = isNative ? (window.CapacitorShare || (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Share)) : null;
        var isCapacitor = !!(isNative && fsPlugin);

        if (actionType === 'print') {
            if (isCapacitor && window.CapacitorPrinter) {
                // Use native printer plugin
                var base64Data = doc.output('datauristring');
                window.CapacitorPrinter.print({ content: "base64:" + base64Data, name: pdfDocTitle }).catch(e => {
                    if (typeof window.logAppError === 'function') window.logAppError('Order PDF Print Error', (e && e.message) ? e.message : String(e));
                    alert("Print error: " + e);
                });
            } else {
                // Fallback for Web
                doc.autoPrint();
                var blobUrl = URL.createObjectURL(doc.output('blob'));
                window.open(blobUrl, '_blank');
            }
            if (bootScreen) bootScreen.style.display = 'none';
            return;
        }

        if (isCapacitor) {
            // 1. Save PDF directly to CACHE (fast, zero storage permission errors, auto-pruned)
            var pureBase64 = doc.output('datauristring').split(',')[1];
            var writeResult = null;
            try {
                writeResult = await fsPlugin.writeFile({
                    path: fileName,
                    data: pureBase64,
                    directory: "CACHE"
                });
            } catch(e2) {
                console.warn("PDF save failed", e2);
                if (typeof window.logAppError === 'function') window.logAppError('Order PDF Save Error', (e2 && e2.message) ? e2.message : String(e2));
            }

            if (writeResult && sharePlugin) {
                // 2. Open Share picker so PDF is attached with Party + Order filename
                await (window.safeNativeShare ? window.safeNativeShare(sharePlugin, {
                    title: pdfDocTitle,
                    files: [writeResult.uri]
                }) : sharePlugin.share({
                    title: pdfDocTitle,
                    files: [writeResult.uri]
                }));
            } else if (!writeResult) {
                if (typeof window.logAppError === 'function') window.logAppError('Order PDF Save Failed', fileName + ' could not be saved to device.');
                alert("Could not save PDF to device storage.");
            }

        } else {
            // Web fallback: download the PDF
            doc.save(fileName);
            // Also try to open WhatsApp web
            var encodedMsg = encodeURIComponent(waText);
            window.open("https://web.whatsapp.com/send?phone=919998232380&text=" + encodedMsg, '_blank');
        }

    } catch (error) {
        if (typeof window.logAppError === 'function') window.logAppError('AUDITOR: generateOrderPDF', error.message);
        if (bootScreen) bootScreen.style.display = 'none';
        alert("Order PDF Error: " + error.message);
    } finally {
        window._ignoreCustomerMarkup = false;
    }
}

// ==========================================
// SHARED PDF PAGE RENDERERS
// ==========================================
function renderPdfUnderline(doc, text, x, y, align) {
    var textWidth = doc.getTextWidth(text);
    var startX = x;
    if (align === "center") startX = x - textWidth / 2;
    else if (align === "right") startX = x - textWidth;
    doc.setDrawColor(255, 140, 0);
    doc.setLineWidth(0.75);
    doc.line(startX, y + 2, startX + textWidth, y + 2);
}

function renderProductCoverPage(doc, product, base64Img, wixUrl, pageWidth, imgYStart = 260) {
    // Category — trim text so highlight box fits exactly
    var catText = (product.cat ? String(product.cat) : "Uncategorized").trim();
    doc.setFont("helvetica", "bold");
    doc.setFontSize(18);
    var catWidth = doc.getTextWidth(catText);
    doc.setFillColor(139, 0, 0);
    doc.rect(40, 40, catWidth + 20, 26, 'F');
    doc.setTextColor(255, 255, 255);
    doc.text(catText, 50, 58);

    // Date
    var today = new Date();
    var dateStr = ("0" + today.getDate()).slice(-2) + "/" + ("0" + (today.getMonth() + 1)).slice(-2) + "/" + today.getFullYear();
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.setTextColor(51, 51, 51);
    doc.text("Date: " + dateStr, pageWidth - 40, 58, { align: "right" });

    // Product Title — trim text so highlight box fits exactly, no gap from category
    var titleText = (product.name ? String(product.name) : "").trim();
    doc.setFont("helvetica", "bold");
    doc.setFontSize(24);
    var titleWidth = doc.getTextWidth(titleText);
    var boxW = titleWidth + 30;
    var boxX = (pageWidth - boxW) / 2;
    doc.setFillColor(139, 0, 0);
    doc.rect(boxX, 76, boxW, 34, 'F');
    doc.setTextColor(255, 255, 255);
    doc.textWithLink(titleText, pageWidth / 2, 100, { url: wixUrl, align: "center" });

    // "Click for Ready Designs" link — right below title, no extra gap
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(255, 140, 0);
    doc.textWithLink("(Click for Ready Designs)", pageWidth / 2, 122, { url: wixUrl, align: "center" });
    renderPdfUnderline(doc, "(Click for Ready Designs)", pageWidth / 2, 122, "center");

    // 3-column specifications grid — tighter to the links above
    var startY = 148;
    var rowH = 22;
    var col1X = 40, col2X = 220, col3X = 400;
    doc.setFontSize(10);

    function drawSpec(label, value, colX, rowY) {
        if (!value || String(value).trim() === '-' || String(value).trim() === '') return;
        doc.setFont("helvetica", "bold");
        doc.setTextColor(51, 136, 204);
        doc.text(label, colX, rowY);
        doc.setFont("helvetica", "bold");
        doc.setTextColor(51, 51, 51);
        doc.text(":  " + String(value), colX + 55, rowY);
    }

    var coverEffPrice = (window.getProductEffectivePrice ? window.getProductEffectivePrice(product) : product.price);
    drawSpec("Quality", product.fabric, col1X, startY);
    drawSpec("Code", product.sku, col2X, startY);
    drawSpec("D No", coverEffPrice, col3X, startY);

    drawSpec("Jari", product.jari, col1X, startY + rowH);
    drawSpec("Border", product.border, col2X, startY + rowH);
    drawSpec("Cut", product.cut, col3X, startY + rowH);

    drawSpec("Pallu", product.pallu, col1X, startY + rowH * 2);
    drawSpec("Blouse", product.blouse, col2X, startY + rowH * 2);
    drawSpec("Packing", product.packing, col3X, startY + rowH * 2);

    // Product image
    if (base64Img) {
        var targetW = 515, targetH = 500; // max safe height between table and footer
        var imgProps = doc.getImageProperties(base64Img);
        var imgRatio = imgProps.width / imgProps.height;
        
        var finalW = targetW;
        var finalH = targetW / imgRatio;
        if (finalH > targetH) {
            finalH = targetH;
            finalW = targetH * imgRatio;
        }
        
        var imgX = (pageWidth - finalW) / 2;
        var imgY = imgYStart + ((targetH - finalH) / 2); // Center vertically in remaining space
        doc.setDrawColor(221, 221, 221);
        doc.setLineWidth(1);
        doc.rect(imgX, imgY, finalW, finalH, 'D');
        // Image links to product Wix page
        doc.link(imgX, imgY, finalW, finalH, { url: wixUrl });
        doc.addImage(base64Img, 'JPEG', imgX, imgY, finalW, finalH, undefined, 'FAST');
    }

    // Footer
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(0, 100, 200);
    var footerText = "Click On image to view all Ready Designs of this product";
    doc.textWithLink(footerText, pageWidth / 2, 805, { url: wixUrl, align: "center" });
}

function renderDesignPageContent(doc, titleText, base64Img, wixUrl, pageWidth) {
    doc.setFontSize(13);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(139, 0, 0);
    doc.textWithLink(titleText, pageWidth / 2, 35, { url: wixUrl, align: "center" });

    if (base64Img) {
        var targetW = 500, targetH = 710;
        var imgProps = doc.getImageProperties(base64Img);
        var imgRatio = imgProps.width / imgProps.height;
        
        var finalW = targetW;
        var finalH = targetW / imgRatio;
        if (finalH > targetH) {
            finalH = targetH;
            finalW = targetH * imgRatio;
        }
        
        var xPos = (pageWidth - finalW) / 2;
        var yPos = 65 + ((targetH - finalH) / 2);
        doc.link(xPos, yPos, finalW, finalH, { url: wixUrl });
        doc.addImage(base64Img, 'JPEG', xPos, yPos, finalW, finalH, undefined, 'FAST');
    }

    // Footer
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(0, 100, 200);
    var footerText = "Click On image to view all Ready Designs of this product";
    doc.textWithLink(footerText, pageWidth / 2, 805, { url: wixUrl, align: "center" });
}

function renderFooterLogo(doc, logoBase64, pageWidth) {
    if (!logoBase64) return;
    try {
        var logoProp = doc.getImageProperties(logoBase64);
        var logoH = 26;
        var logoW = logoH * (logoProp.width / logoProp.height);
        logoW = Math.min(logoW, 100);
        var logoX = pageWidth - 40 - logoW;
        var logoY = 810 - logoH + 6;
        doc.link(logoX, logoY, logoW, logoH, { url: WEBSITE_BASE });
        doc.addImage(logoBase64, 'PNG', logoX, logoY, logoW, logoH);
    } catch (e) { }
}

// ==========================================
// 🌸 DURGA SAREES: NATIVE PDF ENGINE (A4 CATALOG LAYOUT)
// ==========================================

window.generateNativePDF = async function (product, imageUrlsArray, actionType) {
    // Filter out video files to prevent blank PDF pages
    imageUrlsArray = imageUrlsArray.filter(url => !/\.(mp4|mov|avi|wmv|webm)(\?|$)/i.test(url));

    var bootScreen = document.getElementById('boot');
    if (bootScreen) {
        bootScreen.style.display = 'flex';
        document.getElementById('bootMsg').innerText = "Generating Catalog PDF...";
    }

    try {
        const { jsPDF } = window.jspdf;
        var doc = new jsPDF('p', 'pt', 'a4');
        var pageWidth = 595;
        var pageHeight = 842;
        var wixUrl = buildWixProductUrl(product);

        for (var i = 0; i < imageUrlsArray.length; i++) {
            if (i > 0) doc.addPage();

            // Try cache first for speed, then network
            var base64Img = await getBase64FromCache(imageUrlsArray[i]);

            if (i === 0) {
                renderProductCoverPage(doc, product, base64Img, wixUrl, pageWidth, 260);
            } else {
                renderDesignPageContent(doc, product.name + " — Design " + i, base64Img, wixUrl, pageWidth);
            }
            
            // Add Logo to bottom right of all pages
            var logoBase64 = await getLogoBase64();
            renderFooterLogo(doc, logoBase64, pageWidth);
        }

        var fileName = product.name.replace(/[^a-zA-Z0-9]/g, "_") + "_Catalog.pdf";

        if (actionType === '11za') {
            if (typeof window.sendCatalogPdfVia11za === 'function') {
                await window.sendCatalogPdfVia11za({
                    blob: doc.output('blob'),
                    fileName: fileName,
                    title: product.name,
                    itemCount: Math.max(1, imageUrlsArray.length)
                });
            } else {
                if (typeof window.logAppError === 'function') window.logAppError('11za WhatsApp Error', '11za sender not loaded for product PDF: ' + (product.name || ''));
                alert('11za sender not loaded.');
            }
        } else if (actionType === 'preview') {
            doc.output('dataurlnewwindow');
        } else if (actionType === 'wa' || actionType === 'print') {
            var isNative = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
            var fsPlugin = isNative ? (window.CapacitorFilesystem || (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Filesystem)) : null;
            var sharePlugin = isNative ? (window.CapacitorShare || (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Share)) : null;
            var isCapacitor = !!(isNative && fsPlugin && sharePlugin);

            if (isCapacitor) {
                var pureBase64 = doc.output('datauristring').split(',')[1];
                var writeResult = await fsPlugin.writeFile({
                    path: fileName,
                    data: pureBase64,
                    directory: "CACHE"
                });
                
                var copyText = null;
                if (typeof window.generateShareMessage === 'function') {
                    copyText = window.generateShareMessage(product);
                    try {
                        if (navigator.clipboard && navigator.clipboard.writeText) {
                            navigator.clipboard.writeText(copyText).catch(function () {
                                try {
                                    var ta = document.createElement("textarea"); ta.value = copyText; document.body.appendChild(ta);
                                    ta.focus(); ta.select(); document.execCommand('copy'); document.body.removeChild(ta);
                                } catch (e) { }
                            });
                        } else {
                            var ta = document.createElement("textarea"); ta.value = copyText; document.body.appendChild(ta);
                            ta.focus(); ta.select(); document.execCommand('copy'); document.body.removeChild(ta);
                        }
                        var toastId = 'copyToast_' + Date.now();
                        var toastHtml = `<div id="${toastId}" style="position:fixed; top:40%; left:50%; transform:translate(-50%, -50%); background:rgba(0,0,0,0.9); color:#fff; padding:16px 24px; border-radius:8px; font-size:16px; font-weight:bold; text-align:center; box-shadow:0 10px 25px rgba(0,0,0,0.5); z-index:10000; display:flex; flex-direction:column; gap:8px; pointer-events:none;">
                            <i class="fas fa-check-circle" style="font-size:28px; color:#4caf50;"></i>
                            <span>Text Copied!</span>
                            <span style="font-size:13px; font-weight:normal; color:#ddd;">Please paste it into WhatsApp<br>along with the PDF.</span>
                        </div>`;
                        document.body.insertAdjacentHTML('beforeend', toastHtml);
                        setTimeout(() => { var t = document.getElementById(toastId); if(t) t.remove(); }, 5000);
                    } catch(e) {}
                }
                
                await (window.safeNativeShare ? window.safeNativeShare(sharePlugin, {
                    title: product.name + ' Catalog',
                    text: copyText,
                    files: [writeResult.uri]
                }) : sharePlugin.share({
                    title: product.name + ' Catalog',
                    text: copyText,
                    files: [writeResult.uri]
                }));
            } else {
                var pdfBlob = doc.output('blob');
                var file = new File([pdfBlob], fileName, { type: 'application/pdf' });
                if (typeof navigator.share === 'function') {
                    try { await navigator.share({ title: product.name + ' Catalog', files: [file] }); }
                    catch (e) {
                        var eMsg = String(e && e.message ? e.message : e || '');
                        if (typeof window.logAppError === 'function' && (!e || e.name !== 'AbortError') && !/cancel|abort/i.test(eMsg)) {
                            window.logAppError('PDF Share Fallback', (product.name || '') + ' | ' + eMsg + ' -> download');
                        }
                        doc.save(fileName);
                    }
                } else {
                    doc.save(fileName);
                }
            }
        } else {
            doc.save(fileName);
        }

    } catch (error) {
        if (typeof window.logAppError === 'function') window.logAppError('AUDITOR: generateProductPDF', error.message);
        alert("PDF Generation Error: " + error.message);
    }

    if (bootScreen) bootScreen.style.display = 'none';
}

window.generateFavoritesPDF = async function (favProducts, shareType, actionType) {
    var bootScreen = document.getElementById('boot');
    if (bootScreen) {
        bootScreen.style.display = 'flex';
        document.getElementById('bootMsg').innerText = "Building Catalog...";
    }
    
    try {
        var { jsPDF } = window.jspdf;
        var doc = new jsPDF('p', 'pt', 'a4');
        var pageWidth = 595, pageHeight = 842;
        var logoBase64 = await getLogoBase64();
        var isFirstPage = true;

        for (var pIdx = 0; pIdx < favProducts.length; pIdx++) {
            var product = favProducts[pIdx];
            var wixUrl = buildWixProductUrl(product);
            
            var folderPath = (product.zoomUrl && product.zoomUrl !== "None") ? product.zoomUrl : product.gridUrl;
            var dArr = await getActualDesignsForProduct(product, shareType, actionType);
            
            var coverUrl;
            if (dArr.length > 0) {
                var dsFallbackMap = JSON.parse(localStorage.getItem("dsFallbackMap") || "{}");
                var fallbackFile = product.coverDesignId || dsFallbackMap[product.gridUrl] || dsFallbackMap[product.zoomUrl];
                if (fallbackFile) {
                    coverUrl = await resolveCorrectUrl(product, fallbackFile);
                } else if (dArr.length > 0) {
                    coverUrl = await resolveCorrectUrl(product, dArr[0]);
                } else {
                    coverUrl = await resolveCorrectUrl(product, 'DIRECT');
                }
            } else {
                if (shareType === 'ready') {
                    continue; // Skip products with 0 ready stock in favorites PDF
                }
                var dsFallbackMap = JSON.parse(localStorage.getItem("dsFallbackMap") || "{}");
                var fallbackFile = product.coverDesignId || dsFallbackMap[product.gridUrl] || dsFallbackMap[product.zoomUrl];
                var readyFallback = (product.ready) ? (window.getProductReadyDesigns ? window.getProductReadyDesigns(product.ready) : String(product.ready).split(',')).map(d => d.trim()).filter(d => d && checkStock(product, d)) : [];
                var coverDesignId = 'DIRECT';
                
                if (fallbackFile) {
                    coverDesignId = fallbackFile;
                } else if (readyFallback.length > 0) {
                    coverDesignId = readyFallback[0];
                }
                
                coverUrl = await resolveCorrectUrl(product, coverDesignId);
            }
            
            var coverBase64 = await getBase64FromCache(coverUrl, true);
            
            if (!isFirstPage) doc.addPage();
            isFirstPage = false;
            
            // --- DRAW COVER PAGE FOR THIS PRODUCT ---
            renderProductCoverPage(doc, product, coverBase64, wixUrl, pageWidth, 280);

            // Logo
            if (logoBase64) {
                renderFooterLogo(doc, logoBase64, pageWidth);
            }
            
            // --- DRAW DESIGN PAGES IF REQUIRED ---
            if (dArr.length > 0 && shareType !== 'cover') {
                for (var j = 1; j < dArr.length; j++) {
                    var dId = dArr[j];
                    var dUrl = await resolveCorrectUrl(product, dId);
                    var dBase64 = await getBase64FromCache(dUrl, true);
                    
                    doc.addPage();
                    renderDesignPageContent(doc, product.name + " — " + dId, dBase64, wixUrl, pageWidth);

                    if (logoBase64) {
                        renderFooterLogo(doc, logoBase64, pageWidth);
                    }
                }
            }
        } // End loop over products

        if (isFirstPage) {
            if (bootScreen) bootScreen.style.display = 'none';
            if (typeof window.logAppError === 'function') window.logAppError('Favorites PDF Empty', 'No ready designs in stock for ' + favProducts.length + ' favorite(s) (' + shareType + ')');
            alert("No ready designs currently in stock for the selected favorite items.");
            return;
        }
        
        var fileName = "Favorite_Items_Catalog.pdf";
        if (actionType === '11za') {
            if (typeof window.sendCatalogPdfVia11za === 'function') {
                var firstTitle = (favProducts.length === 1 && favProducts[0].name) ? favProducts[0].name : ("Selected " + favProducts.length + " Items");
                await window.sendCatalogPdfVia11za({
                    blob: doc.output('blob'),
                    fileName: fileName,
                    title: firstTitle,
                    itemCount: favProducts.length
                });
            } else {
                if (typeof window.logAppError === 'function') window.logAppError('11za WhatsApp Error', '11za sender not loaded for favorites PDF.');
                alert('11za sender not loaded.');
            }
        } else if (actionType === 'preview') {
            doc.output('dataurlnewwindow');
        } else if (actionType === 'wa' || actionType === 'print') {
            var isNative = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
            var fsPlugin = isNative ? (window.CapacitorFilesystem || (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Filesystem)) : null;
            var sharePlugin = isNative ? (window.CapacitorShare || (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Share)) : null;
            var isCapacitor = !!(isNative && fsPlugin && sharePlugin);
            if (isCapacitor) {
                var pureBase64 = doc.output('datauristring').split(',')[1];
                var writeResult = await fsPlugin.writeFile({
                    path: fileName, data: pureBase64, directory: "CACHE"
                });
                await (window.safeNativeShare ? window.safeNativeShare(sharePlugin, {
                    title: 'Favorite Items Catalog', files: [writeResult.uri]
                }) : sharePlugin.share({
                    title: 'Favorite Items Catalog', files: [writeResult.uri]
                }));
            } else {
                var pdfBlob = doc.output('blob');
                var file = new File([pdfBlob], fileName, { type: 'application/pdf' });
                if (typeof navigator.share === 'function') {
                    try { await navigator.share({ title: 'Favorite Items Catalog', files: [file] }); }
                    catch (e) {
                        var feMsg = String(e && e.message ? e.message : e || '');
                        if (typeof window.logAppError === 'function' && (!e || e.name !== 'AbortError') && !/cancel|abort/i.test(feMsg)) {
                            window.logAppError('Favorites PDF Share Fallback', feMsg + ' -> download');
                        }
                        doc.save(fileName);
                    }
                } else {
                    doc.save(fileName);
                }
            }
        } else {
            doc.save(fileName);
        }
        
    } catch (err) {
        if (typeof window.logAppError === 'function') window.logAppError('AUDITOR: generateFavoritesPDF', err.message);
        alert("Favorites PDF Error: " + err.message);
    }
    if (bootScreen) bootScreen.style.display = 'none';
}

// ==========================================
// 📦 MULTI-IMAGE NATIVE SHARE ENGINE
// ==========================================
window.safeNativeShare = async function (sharePlugin, shareOptions) {
    if (!sharePlugin || typeof sharePlugin.share !== 'function') return { ok: false, reason: 'missing_plugin' };
    if (window._nativeShareActive || window.isSharing) {
        return { ok: true, skipped: true };
    }
    window._nativeShareActive = true;
    window.isSharing = true;
    var guardTimer = setTimeout(function () {
        window._nativeShareActive = false;
        window.isSharing = false;
    }, 30000);
    try {
        await sharePlugin.share(shareOptions);
        return { ok: true };
    } catch (e) {
        var msg = String(e && e.message ? e.message : e).toLowerCase();
        if (msg.includes('cancel') || msg.includes('dismiss') || msg.includes('in progress') || msg.includes('already')) {
            return { ok: true, skipped: true };
        }
        throw e;
    } finally {
        clearTimeout(guardTimer);
        window._nativeShareActive = false;
        window.isSharing = false;
    }
};

function base64ToFile(base64Data, filename) {
    var arr = base64Data.split(',');
    var mime = arr[0].match(/:(.*?);/)[1];
    var bstr = atob(arr[1]);
    var n = bstr.length;
    var u8arr = new Uint8Array(n);
    while (n--) { u8arr[n] = bstr.charCodeAt(n); }
    return new File([u8arr], filename, { type: mime });
}

async function shareNativeImages(productName, productPrice, imageUrlsArray, deepLink) {
    if (window.isSharing || window._nativeShareActive) {
        return;
    }
    var bootScreen = document.getElementById('boot');
    if (bootScreen) {
        bootScreen.style.display = 'flex';
        document.getElementById('bootMsg').innerText = "Preparing Images...";
    }
    
    window.isSharing = true;

    try {
        var isNative = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
        var fsPlugin = isNative ? (window.CapacitorFilesystem || (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Filesystem)) : null;
        var sharePlugin = isNative ? (window.CapacitorShare || (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Share)) : null;
        var isCapacitor = !!(isNative && fsPlugin && sharePlugin);
        var nativeSuccess = false;

        if (isCapacitor) {
            try {
                // Fetch all base64 images concurrently for instant performance (Force JPEG for WhatsApp compatibility)
                var base64Results = await Promise.all(imageUrlsArray.map(url => getBase64FromCache(url, true)));
                
                var failedUrls = [];
                var writePromises = [];
                for (var i = 0; i < base64Results.length; i++) {
                    var base64Img = base64Results[i];
                    if (base64Img) {
                        var pureBase64 = base64Img.includes(',') ? base64Img.split(',')[1] : base64Img;
                        var ext = 'jpg';
                        var fileName = productName.replace(/[^a-zA-Z0-9]/g, "_") + "_Design_" + i + "_" + Date.now() + "." + ext;
                        writePromises.push(
                            fsPlugin.writeFile({
                                path: fileName,
                                data: pureBase64,
                                directory: "CACHE"
                            }).then(r => r.uri).catch(err => {
                                console.warn("Failed writing image to cache:", err);
                                if (typeof window.logAppError === 'function') window.logAppError('Share Image Cache Error', fileName + ' | ' + (err && err.message ? err.message : String(err)));
                                return null;
                            })
                        );
                    } else {
                        failedUrls.push(imageUrlsArray[i]);
                    }
                }
                var uriArray = (await Promise.all(writePromises)).filter(Boolean);

                if (failedUrls.length > 0) {
                    var errMsg = "Failed to fetch " + failedUrls.length + " images. URLs: " + failedUrls.join(', ');
                    console.error("Share Images Error:", errMsg);
                    if (typeof window.logAppError === 'function') window.logAppError("Share Images", errMsg);
                    
                    if (uriArray.length > 0) {
                        var confirmMsg = "⚠️ " + failedUrls.length + " image(s) could not be downloaded and will be skipped.\n\nContinue sharing the rest (" + uriArray.length + " images)?";
                        if (!confirm(confirmMsg)) {
                            if (bootScreen) bootScreen.style.display = 'none';
                            return;
                        }
                    }
                }

                if (uriArray.length === 0) {
                    if (bootScreen) bootScreen.style.display = 'none';
                    if (typeof window.logAppError === 'function') window.logAppError('Share Images Failed', productName + ' | 0/' + imageUrlsArray.length + ' ready in CACHE');
                    alert("Could not prepare images for sharing. Please check your internet connection.");
                    return 'failed';
                }

                let shareTitle = productName;
                if (productPrice) {
                    var isB2bOrSuper = (window.activePricingTier === 'b2b' || window.activePricingTier === 'super_b2b');
                    shareTitle += isB2bOrSuper ? (" — Rate: ₹" + productPrice) : (" — ₹" + productPrice);
                }
                
                let shareOptions = {
                    title: shareTitle,
                    files: uriArray
                };
                
                if (deepLink) {
                    var copyText = "Check out this design at Durga Sarees:\n\n" + deepLink;
                    if (typeof window.generateShareMessage === 'function' && window.curProduct) {
                        copyText = window.generateShareMessage(window.curProduct);
                    }
                    if (uriArray.length > 1) {
                        try {
                            if (navigator.clipboard && navigator.clipboard.writeText) {
                                navigator.clipboard.writeText(copyText).catch(function () {
                                    try {
                                        var ta = document.createElement("textarea"); ta.value = copyText; document.body.appendChild(ta);
                                        ta.focus(); ta.select(); document.execCommand('copy'); document.body.removeChild(ta);
                                    } catch (e) { }
                                });
                            } else {
                                var ta = document.createElement("textarea"); ta.value = copyText; document.body.appendChild(ta);
                                ta.focus(); ta.select(); document.execCommand('copy'); document.body.removeChild(ta);
                            }
                            
                            var toastId = 'copyToast_' + Date.now();
                            var toastHtml = `<div id="${toastId}" style="position:fixed; top:40%; left:50%; transform:translate(-50%, -50%); background:rgba(0,0,0,0.9); color:#fff; padding:16px 24px; border-radius:8px; font-size:16px; font-weight:bold; text-align:center; box-shadow:0 10px 25px rgba(0,0,0,0.5); z-index:10000; display:flex; flex-direction:column; gap:8px; pointer-events:none;">
                                <i class="fas fa-check-circle" style="font-size:28px; color:#4caf50;"></i>
                                <span>Link Copied!</span>
                                <span style="font-size:13px; font-weight:normal; color:#ddd;">Please paste it into WhatsApp<br>after images appear.</span>
                            </div>`;
                            document.body.insertAdjacentHTML('beforeend', toastHtml);
                            setTimeout(() => { var t = document.getElementById(toastId); if(t) t.remove(); }, 5000);
                        } catch(e) {}
                    } else {
                        shareOptions.text = copyText;
                    }
                }

                if (window._nativeShareActive) {
                    nativeSuccess = true;
                } else {
                    window._nativeShareActive = true;
                    try {
                        await sharePlugin.share(shareOptions);
                        nativeSuccess = true;
                    } finally {
                        window._nativeShareActive = false;
                    }
                }
            } catch (nativeErr) {
                var errStr = String(nativeErr && nativeErr.message ? nativeErr.message : nativeErr).toLowerCase();
                if (errStr.includes("cancel") || errStr.includes("dismiss") || errStr.includes("in progress") || errStr.includes("already")) {
                    return 'cancelled';
                } else {
                    console.warn("Native share failed, attempting web fallback:", nativeErr);
                    if (typeof window.logAppError === 'function') window.logAppError("Native Share", errStr);
                }
            }
        }
        if (nativeSuccess) return 'ok';

        if (!nativeSuccess) {
            // Fetch all base64 images concurrently for web fallback
            var base64Results = await Promise.all(imageUrlsArray.map(url => getBase64FromCache(url)));
            var failedUrls = [];
            var filesArray = [];
            for (var i = 0; i < base64Results.length; i++) {
                var base64Img = base64Results[i];
                if (base64Img) {
                    var ext = base64Img.split(';')[0].split('/')[1];
                    if (ext === 'jpeg') ext = 'jpg';
                    if (ext === 'octet-stream' || !ext) ext = 'webp';
                    var fileName = productName.replace(/[^a-zA-Z0-9]/g, "_") + "_Design_" + i + "." + ext;
                    filesArray.push(base64ToFile(base64Img, fileName));
                } else {
                    failedUrls.push(imageUrlsArray[i]);
                }
            }

            if (failedUrls.length > 0) {
                var errMsg = "Failed to fetch " + failedUrls.length + " images. URLs: " + failedUrls.join(', ');
                console.error("Share Images Error:", errMsg);
                if (typeof window.logAppError === 'function') window.logAppError("Share Images Web", errMsg);
                
                var confirmMsg = "⚠️ " + failedUrls.length + " image(s) could not be downloaded and will be skipped.\n\nContinue sharing the rest?";
                if (!confirm(confirmMsg)) {
                    if (bootScreen) bootScreen.style.display = 'none';
                    return;
                }
            }

            if (filesArray.length === 0) {
                if (bootScreen) bootScreen.style.display = 'none';
                if (typeof window.logAppError === 'function') window.logAppError('Share Images Web Failed', productName + ' | 0/' + imageUrlsArray.length + ' downloaded');
                alert("Could not load images to share. Please check your internet connection.");
                return 'failed';
            }

            var webShareSupported = (typeof navigator.share === 'function');
            var canShareFiles = webShareSupported && (typeof navigator.canShare === 'function' ? navigator.canShare({ files: filesArray }) : true);

            if (webShareSupported && canShareFiles) {
                if (deepLink) {
                    var copyText = "Check out this design at Durga Sarees:\n\n" + deepLink;
                    if (typeof window.generateShareMessage === 'function' && window.curProduct) {
                        copyText = window.generateShareMessage(window.curProduct);
                    }
                    try {
                        if (navigator.clipboard && navigator.clipboard.writeText) {
                            navigator.clipboard.writeText(copyText).catch(function () {
                                try {
                                    var ta = document.createElement("textarea"); ta.value = copyText; document.body.appendChild(ta);
                                    ta.focus(); ta.select(); document.execCommand('copy'); document.body.removeChild(ta);
                                } catch (e) { }
                            });
                        } else {
                            var ta = document.createElement("textarea"); ta.value = copyText; document.body.appendChild(ta);
                            ta.focus(); ta.select(); document.execCommand('copy'); document.body.removeChild(ta);
                        }
                        
                        var toastId = 'copyToast_' + Date.now();
                        var toastHtml = `<div id="${toastId}" style="position:fixed; top:40%; left:50%; transform:translate(-50%, -50%); background:rgba(0,0,0,0.9); color:#fff; padding:16px 24px; border-radius:8px; font-size:16px; font-weight:bold; text-align:center; box-shadow:0 10px 25px rgba(0,0,0,0.5); z-index:10000; display:flex; flex-direction:column; gap:8px; pointer-events:none;">
                            <i class="fas fa-check-circle" style="font-size:28px; color:#4caf50;"></i>
                            <span>Link Copied!</span>
                            <span style="font-size:13px; font-weight:normal; color:#ddd;">Please paste it into WhatsApp<br>after images appear.</span>
                        </div>`;
                        document.body.insertAdjacentHTML('beforeend', toastHtml);
                        setTimeout(() => { var t = document.getElementById(toastId); if(t) t.remove(); }, 5000);
                    } catch(e) {}
                }

                try {
                    await navigator.share({
                        title: "🛍️ " + productName + " — ₹" + productPrice,
                        files: filesArray
                    });
                    return 'ok';
                } catch (shareErr) {
                    if (shareErr.name === 'AbortError' || (shareErr.message && shareErr.message.toLowerCase().includes('cancel'))) {
                        if (bootScreen) bootScreen.style.display = 'none';
                        return 'cancelled'; // User cancelled
                    }
                    console.error("Web Share API failed:", shareErr);
                    if (typeof window.logAppError === 'function') window.logAppError('Web Share Error', productName + ' | ' + (shareErr && shareErr.message ? shareErr.message : String(shareErr)));
                    return 'failed';
                }
            } else {
                var waText = "Check out this design at Durga Sarees:\n\n" + (deepLink || WEBSITE_BASE);
                if (typeof window.generateShareMessage === 'function' && window.curProduct) {
                    waText = window.generateShareMessage(window.curProduct);
                }

                if (confirm("Direct multi-image sharing is only supported in the Mobile App.\n\nWould you like to download the images and open WhatsApp?")) {
                    for (var j = 0; j < filesArray.length; j++) {
                        var fileObj = filesArray[j];
                        var objectUrl = URL.createObjectURL(fileObj);
                        var a = document.createElement('a');
                        a.href = objectUrl;
                        a.download = fileObj.name;
                        document.body.appendChild(a);
                        a.click();
                        document.body.removeChild(a);
                        await new Promise(resolve => setTimeout(resolve, 300));
                        URL.revokeObjectURL(objectUrl);
                    }
                    window.open("https://wa.me/?text=" + encodeURIComponent(waText), '_blank');
                }
            }
        }
    } catch (error) {
        if (typeof window.logAppError === 'function') window.logAppError('AUDITOR: shareImages', error.message);
        alert("Image Sharing Error: " + error.message);
    } finally {
        window.isSharing = false;
        window._nativeShareActive = false;
        if (bootScreen) bootScreen.style.display = 'none';
    }
}
window.shareNativeImages = shareNativeImages;


function askShareTypeAsync(isMainPage, defaultVia11za, defaultMediaMode, ctxProducts) {
    return new Promise((resolve) => {
        var overlay = document.createElement('div');
        overlay.style.cssText = 'position:fixed; inset:0; background:rgba(0,0,0,0.55); z-index:10000; display:flex; align-items:center; justify-content:center; padding:14px;';

        var box = document.createElement('div');
        box.style.cssText = 'background:#fff; padding:18px; border-radius:14px; width:100%; max-width:340px; text-align:left; box-shadow:0 12px 32px rgba(0,0,0,0.28); max-height:90vh; overflow-y:auto;';

        var savedFmt = 'images';
        try {
            var sp = localStorage.getItem('ds_share_format_pref');
            if (sp === 'pdf' || sp === 'images') savedFmt = sp;
        } catch (e) { }
        var via11za = Boolean(window.isSuperAdmin && defaultVia11za);
        var mediaMode = (defaultMediaMode === 'images' || defaultMediaMode === 'pdf') ? defaultMediaMode : savedFmt;

        var hdrRow = document.createElement('div');
        hdrRow.style.cssText = 'display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:10px;';

        var title = document.createElement('h3');
        title.innerText = 'Select Share Type';
        title.style.cssText = 'margin:0; color:#0f172a; font-size:15.5px; font-weight:800;';
        hdrRow.appendChild(title);

        var recInfo = (window.isSuperAdmin && typeof window.get11zaTargetRecipient === 'function') ? window.get11zaTargetRecipient() : { label: '9998232380' };
        var recSubLine = null;
        var btn11zaToggle = null;
        if (window.isSuperAdmin) {
            btn11zaToggle = document.createElement('button');
            btn11zaToggle.type = 'button';
            btn11zaToggle.style.cssText = 'padding:4px 9px; border-radius:14px; font-size:11px; font-weight:800; cursor:pointer; display:inline-flex; align-items:center; gap:5px; white-space:nowrap; flex-shrink:0;';
            hdrRow.appendChild(btn11zaToggle);

            recSubLine = document.createElement('div');
            recSubLine.style.cssText = 'font-size:11px; color:#0f766e; font-weight:700; margin:-6px 0 8px; display:none;';
            recSubLine.innerText = '11za Target → ' + String(recInfo.label || '9998232380');
        }

        // Single-selection Images vs PDF checkboxes inside Select Share Type
        var fmtRow = document.createElement('div');
        fmtRow.style.cssText = 'display:flex; gap:8px; margin-bottom:10px;';
        var fmtImgBox = document.createElement('div');
        fmtImgBox.style.cssText = 'flex:1; display:flex; align-items:center; justify-content:center; gap:6px; padding:9px 6px; border-radius:8px; font-size:12.5px; font-weight:bold; cursor:pointer;';
        var chkImgIcon = document.createElement('i');
        var lblImgTxt = document.createElement('span');
        lblImgTxt.innerText = 'Images';
        fmtImgBox.appendChild(chkImgIcon);
        fmtImgBox.appendChild(lblImgTxt);

        var fmtPdfBox = document.createElement('div');
        fmtPdfBox.style.cssText = 'flex:1; display:flex; align-items:center; justify-content:center; gap:6px; padding:9px 6px; border-radius:8px; font-size:12.5px; font-weight:bold; cursor:pointer;';
        var chkPdfIcon = document.createElement('i');
        var lblPdfTxt = document.createElement('span');
        lblPdfTxt.innerText = 'PDF';
        fmtPdfBox.appendChild(chkPdfIcon);
        fmtPdfBox.appendChild(lblPdfTxt);

        fmtRow.appendChild(fmtImgBox);
        fmtRow.appendChild(fmtPdfBox);

        var limitBanner = document.createElement('div');
        limitBanner.style.cssText = 'display:none; background:#fffbeb; border:1.5px solid #f59e0b; color:#92400e; padding:8px 10px; border-radius:8px; font-size:11.5px; line-height:1.35; margin-bottom:10px; font-weight:600; cursor:pointer;';
        limitBanner.onclick = function () { fmtPdfBox.click(); };

        var countsState = { cover: isMainPage ? ((Array.isArray(ctxProducts) && ctxProducts.length) || 1) : 1, ready: null, full: null };

        function formatCountText(mode, n) {
            if (n === null || n === undefined) return 'Counting...';
            var unit = (mediaMode === 'pdf') ? (n === 1 ? 'design' : 'designs') : (n === 1 ? 'image' : 'images');
            if (mediaMode === 'images' && n > 100) {
                return n + ' ' + unit + ' (1st 100)';
            }
            return n + ' ' + unit;
        }

        function updateCountUI() {
            var badgeCover = document.getElementById('dsShareBadgeCover');
            var badgeReady = document.getElementById('dsShareBadgeReady');
            var badgeFull = document.getElementById('dsShareBadgeFull');
            if (badgeCover) badgeCover.innerText = formatCountText('cover', countsState.cover);
            if (badgeReady) {
                badgeReady.innerText = formatCountText('ready', countsState.ready);
                if (countsState.ready === 0) {
                    badgeReady.style.background = '#fee2e2';
                    badgeReady.style.color = '#b91c1c';
                } else {
                    badgeReady.style.background = 'rgba(255,255,255,0.22)';
                    badgeReady.style.color = '#ffffff';
                }
            }
            if (badgeFull) badgeFull.innerText = formatCountText('full', countsState.full);

            var maxCnt = Math.max(countsState.cover || 0, countsState.ready || 0, countsState.full || 0);
            if (mediaMode === 'images' && !via11za && maxCnt > 100) {
                limitBanner.style.display = 'block';
                limitBanner.innerHTML = '<i class="fas fa-exclamation-triangle"></i> <b>' + maxCnt + ' images</b> exceed WhatsApp\'s 100-image limit (1st 100 sent, then remaining). <span style="color:#be123c; text-decoration:underline;">Tap here to select PDF</span> for all ' + maxCnt + ' designs.';
            } else {
                limitBanner.style.display = 'none';
            }
        }

        var syncFmtBoxes = function () {
            var isImgM = (mediaMode === 'images');
            fmtImgBox.style.border = isImgM ? '1.5px solid #25D366' : '1.5px solid #cbd5e1';
            fmtImgBox.style.background = isImgM ? '#f0fdf4' : '#f8fafc';
            fmtImgBox.style.color = isImgM ? '#15803d' : '#475569';
            chkImgIcon.className = isImgM ? 'fas fa-check-square' : 'far fa-square';
            chkImgIcon.style.fontSize = '15px';

            fmtPdfBox.style.border = !isImgM ? '1.5px solid var(--myntra-pink)' : '1.5px solid #cbd5e1';
            fmtPdfBox.style.background = !isImgM ? '#fff1f2' : '#f8fafc';
            fmtPdfBox.style.color = !isImgM ? '#be123c' : '#475569';
            chkPdfIcon.className = !isImgM ? 'fas fa-check-square' : 'far fa-square';
            chkPdfIcon.style.fontSize = '15px';
            updateCountUI();
        };

        fmtImgBox.onclick = function () {
            mediaMode = 'images';
            try { localStorage.setItem('ds_share_format_pref', 'images'); } catch (e) { }
            syncFmtBoxes();
            if (typeof window.syncShareModalUI === 'function') window.syncShareModalUI();
        };
        fmtPdfBox.onclick = function () {
            mediaMode = 'pdf';
            try { localStorage.setItem('ds_share_format_pref', 'pdf'); } catch (e) { }
            syncFmtBoxes();
            if (typeof window.syncShareModalUI === 'function') window.syncShareModalUI();
        };

        var resolved = false;
        var onPopState = function () {
            if (!resolved) {
                resolved = true;
                if (document.body.contains(overlay)) document.body.removeChild(overlay);
                window.removeEventListener('popstate', onPopState);
                resolve(null);
            }
        };
        window.addEventListener('popstate', onPopState);

        var close = function (val) {
            if (!resolved) {
                resolved = true;
                if (document.body.contains(overlay)) document.body.removeChild(overlay);
                window.removeEventListener('popstate', onPopState);
                history.back();
                resolve(val ? { shareType: val, via11za: via11za, mediaMode: mediaMode } : null);
            }
        };

        function makeVisualCard(iconClass, titleText, subText, badgeId, bgCss, initBadgeText, onClickFn) {
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.style.cssText = 'width:100%; padding:10px 12px; margin-bottom:9px; border:none; border-radius:10px; background:' + bgCss + '; color:#fff; cursor:pointer; display:flex; align-items:center; justify-content:space-between; gap:10px; text-align:left; box-shadow:0 2px 6px rgba(0,0,0,0.12);';

            var left = document.createElement('div');
            left.style.cssText = 'display:flex; align-items:center; gap:10px; min-width:0; flex:1;';

            var icWrap = document.createElement('div');
            icWrap.style.cssText = 'width:34px; height:34px; border-radius:8px; background:rgba(255,255,255,0.2); display:flex; align-items:center; justify-content:center; flex-shrink:0; font-size:15px;';
            var ic = document.createElement('i');
            ic.className = iconClass;
            icWrap.appendChild(ic);

            var txtWrap = document.createElement('div');
            txtWrap.style.cssText = 'min-width:0;';
            var tEl = document.createElement('div');
            tEl.innerText = titleText;
            tEl.style.cssText = 'font-size:13.5px; font-weight:800; line-height:1.2;';
            var sEl = document.createElement('div');
            sEl.innerText = subText;
            sEl.style.cssText = 'font-size:11px; opacity:0.9; line-height:1.25; margin-top:2px;';
            txtWrap.appendChild(tEl);
            txtWrap.appendChild(sEl);

            left.appendChild(icWrap);
            left.appendChild(txtWrap);

            var badge = document.createElement('span');
            badge.id = badgeId;
            badge.innerText = initBadgeText;
            badge.style.cssText = 'background:rgba(255,255,255,0.22); color:#fff; padding:4px 8px; border-radius:12px; font-size:11px; font-weight:800; white-space:nowrap; flex-shrink:0;';

            btn.appendChild(left);
            btn.appendChild(badge);
            btn.onclick = onClickFn;
            return btn;
        }

        var btnCover = makeVisualCard(
            'fas fa-image',
            isMainPage ? 'Single Cover (Per Item)' : 'Single Photo (Cover)',
            isMainPage ? 'Only 1 cover photo for each selected item' : 'Send only 1 main cover photo of this item',
            'dsShareBadgeCover',
            '#334155',
            formatCountText('cover', countsState.cover),
            function () { close('cover'); }
        );

        var btnReady = makeVisualCard(
            'fas fa-check-double',
            'Ready Designs (In Stock)',
            isMainPage ? 'Only ready in-stock design photos' : 'Send only available ready design photos',
            'dsShareBadgeReady',
            'var(--myntra-pink)',
            'Counting...',
            function () { close('ready'); }
        );

        var btnAll = makeVisualCard(
            'fas fa-layer-group',
            'All Designs (Full Catalog)',
            isMainPage ? 'Every design photo from selected items' : 'Send all designs in this catalog (ready + others)',
            'dsShareBadgeFull',
            '#0284c7',
            'Counting...',
            function () { close('full'); }
        );

        if (window.isSuperAdmin && btn11zaToggle) {
            var sync11zaBtn = function () {
                if (via11za) {
                    btn11zaToggle.style.backgroundColor = '#0f766e';
                    btn11zaToggle.style.color = '#fff';
                    btn11zaToggle.style.border = '1px solid #0f766e';
                    btn11zaToggle.innerHTML = '<i class="fas fa-paper-plane"></i> 11za: ON';
                    if (recSubLine) recSubLine.style.display = 'block';
                } else {
                    btn11zaToggle.style.backgroundColor = '#f1f5f9';
                    btn11zaToggle.style.color = '#475569';
                    btn11zaToggle.style.border = '1px solid #cbd5e1';
                    btn11zaToggle.innerHTML = '<i class="fas fa-paper-plane"></i> 11za: OFF';
                    if (recSubLine) recSubLine.style.display = 'none';
                }
                updateCountUI();
            };
            sync11zaBtn();
            btn11zaToggle.onclick = function () {
                via11za = !via11za;
                window._use11zaShare = via11za;
                sync11zaBtn();
                if (typeof window.syncShareModalUI === 'function') window.syncShareModalUI();
            };
        }

        var btnCancel = document.createElement('button');
        btnCancel.innerText = 'Cancel';
        btnCancel.style.cssText = 'width:100%; padding:11px; margin-top:2px; background:#e2e8f0; color:#334155; border:none; border-radius:8px; font-size:13.5px; font-weight:700; cursor:pointer;';
        btnCancel.onclick = function () { close(null); };

        box.appendChild(hdrRow);
        if (recSubLine) box.appendChild(recSubLine);
        box.appendChild(fmtRow);
        box.appendChild(limitBanner);
        box.appendChild(btnCover);
        box.appendChild(btnReady);
        box.appendChild(btnAll);
        box.appendChild(btnCancel);
        syncFmtBoxes();

        // Populate live exact counts for Single / Ready / All asynchronously
        (async function () {
            try {
                var pList = Array.isArray(ctxProducts) ? ctxProducts.filter(Boolean) : [];
                if (!pList.length) return;
                countsState.cover = pList.length;
                var readyTot = 0;
                var fullTot = 0;
                await Promise.all(pList.map(async function (prod) {
                    try {
                        var fullArr = await getActualDesignsForProduct(prod, 'full', 'images');
                        var readyArr = await getActualDesignsForProduct(prod, 'ready', 'images');
                        readyTot += readyArr.length;
                        fullTot += (fullArr.length > 0 ? fullArr.length : 1);
                    } catch (ce) {
                        fullTot += 1;
                    }
                }));
                if (resolved) return;
                countsState.ready = readyTot;
                countsState.full = fullTot;
                updateCountUI();
            } catch (e) { }
        })();
        overlay.appendChild(box);
        document.body.appendChild(overlay);

        // Replace shareModal state with askShareType so back button works perfectly
        history.replaceState({ modal: 'askShareType' }, '');
        if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.AndroidBackBridge) {
            window.Capacitor.Plugins.AndroidBackBridge.setCanGoBack({ canGoBack: true });
        }
    });
}

async function waitForAppReturnAfterShare() {
    await new Promise(function (r) { setTimeout(r, 450); });
    if (!document.hidden) return;
    await new Promise(function (resolve) {
        var done = false;
        function finish() {
            if (done) return;
            done = true;
            document.removeEventListener('visibilitychange', onVis);
            window.removeEventListener('focus', finish);
            setTimeout(resolve, 250);
        }
        function onVis() {
            if (!document.hidden) finish();
        }
        document.addEventListener('visibilitychange', onVis);
        window.addEventListener('focus', finish);
    });
}

function askBatchShareModal(titleText, bodyText, primaryLabel, pdfLabel, cancelLabel) {
    return new Promise(function (resolve) {
        var ov = document.createElement('div');
        ov.style.cssText = 'position:fixed; inset:0; background:rgba(0,0,0,0.6); z-index:10050; display:flex; align-items:center; justify-content:center; padding:16px;';
        var bx = document.createElement('div');
        bx.style.cssText = 'background:#fff; border-radius:14px; padding:18px; width:100%; max-width:320px; box-shadow:0 12px 32px rgba(0,0,0,0.3); text-align:left;';
        var h = document.createElement('div');
        h.innerText = titleText;
        h.style.cssText = 'font-size:15px; font-weight:800; color:#0f172a; margin-bottom:8px;';
        var p = document.createElement('div');
        p.innerText = bodyText;
        p.style.cssText = 'font-size:12.5px; color:#334155; line-height:1.45; margin-bottom:14px; white-space:pre-line;';
        var b1 = document.createElement('button');
        b1.type = 'button';
        b1.innerText = primaryLabel;
        b1.style.cssText = 'width:100%; padding:11px; border:none; border-radius:8px; background:#16a34a; color:#fff; font-size:13px; font-weight:800; cursor:pointer; margin-bottom:8px;';
        b1.onclick = function () { ov.remove(); resolve('images'); };

        var b2 = null;
        if (pdfLabel) {
            b2 = document.createElement('button');
            b2.type = 'button';
            b2.innerText = pdfLabel;
            b2.style.cssText = 'width:100%; padding:11px; border:none; border-radius:8px; background:var(--myntra-pink); color:#fff; font-size:13px; font-weight:800; cursor:pointer; margin-bottom:8px;';
            b2.onclick = function () { ov.remove(); resolve('pdf'); };
        }
        var b3 = document.createElement('button');
        b3.type = 'button';
        b3.innerText = cancelLabel || 'Done / Cancel';
        b3.style.cssText = 'width:100%; padding:10px; border:none; border-radius:8px; background:#e2e8f0; color:#334155; font-size:12.5px; font-weight:700; cursor:pointer;';
        b3.onclick = function () { ov.remove(); resolve('cancel'); };

        bx.appendChild(h); bx.appendChild(p); bx.appendChild(b1);
        if (b2) bx.appendChild(b2);
        bx.appendChild(b3);
        ov.appendChild(bx);
        document.body.appendChild(ov);
    });
}

async function shareImagesInBatches(baseTitle, productPrice, urlsArray, deepLink, onSwitchToPdf) {
    if (!Array.isArray(urlsArray) || urlsArray.length === 0) return;
    var total = urlsArray.length;
    if (total <= 100) {
        await shareNativeImages(baseTitle, productPrice, urlsArray, deepLink);
        return;
    }

    var firstChoice = await askBatchShareModal(
        '⚠️ ' + total + ' Images Selected',
        'WhatsApp allows maximum 100 images at once.\nFirst 100 images (1–100) are selected.\n\nSelect PDF to send all ' + total + ' designs in 1 file, or continue sending 1–100 first.',
        'Send First 100 Images (1–100)',
        'Select PDF (All ' + total + ' Designs)',
        'Cancel'
    );
    if (firstChoice === 'cancel') return;
    if (firstChoice === 'pdf') {
        try { localStorage.setItem('ds_share_format_pref', 'pdf'); } catch (e) { }
        if (typeof onSwitchToPdf === 'function') await onSwitchToPdf();
        return;
    }

    var offset = 0;
    while (offset < total) {
        var endIdx = Math.min(offset + 100, total);
        var chunk = urlsArray.slice(offset, endIdx);
        var chunkTitle = baseTitle + ' (' + (offset + 1) + '-' + endIdx + ' of ' + total + ')';
        var outcome = await shareNativeImages(chunkTitle, productPrice, chunk, offset === 0 ? deepLink : '');
        if (outcome === 'failed') break;
        offset = endIdx;
        if (offset >= total) break;

        await waitForAppReturnAfterShare();
        var remaining = total - offset;
        var nextEnd = Math.min(offset + 100, total);
        var nextBatchCount = nextEnd - offset;
        var nextChoice = await askBatchShareModal(
            '📤 Send Remaining Photos?',
            'Sent ' + offset + ' of ' + total + ' images.\n' + remaining + ' photo' + (remaining === 1 ? '' : 's') + ' remaining (' + (offset + 1) + '–' + nextEnd + ').',
            'Send Next ' + nextBatchCount + ' Photos (' + (offset + 1) + '–' + nextEnd + ')',
            'Send All ' + total + ' as PDF Instead',
            'Done'
        );
        if (nextChoice === 'cancel') break;
        if (nextChoice === 'pdf') {
            try { localStorage.setItem('ds_share_format_pref', 'pdf'); } catch (e) { }
            if (typeof onSwitchToPdf === 'function') await onSwitchToPdf();
            break;
        }
    }
}

window.triggerShare = async function (action, preOpts) {
    if (action === 'copy') {
        alert("Web links are coming in the next update!");
        return;
    }

    var opts = (preOpts && typeof preOpts === 'object') ? preOpts : {};
    var preMode = (opts.mediaMode === 'images' || opts.mediaMode === 'pdf') ? opts.mediaMode : (action === 'images' ? 'images' : ((typeof window.getShareFormatPref === 'function') ? window.getShareFormatPref() : 'images'));
    var preVia11za = Boolean(window.isSuperAdmin && (opts.via11za !== undefined ? opts.via11za : (action === '11za')));
    var lockedFromModal = Boolean(opts.fromShareModal);

    // Visually hide shareModal but DO NOT closeModals() since we will replace its history state
    document.querySelectorAll('.action-modal').forEach(m => m.style.display = 'none');

    var isDetailOpen = document.getElementById('detailPanel') && document.getElementById('detailPanel').classList.contains('open');
    if (action === '11za' && typeof window.logAppError === 'function') {
        var rDbg = (typeof window.get11zaTargetRecipient === 'function') ? window.get11zaTargetRecipient() : { label: '9998232380' };
        window.logAppError('11za Audit: Trace', 'Tapped Get WhatsApp on ' + (isDetailOpen ? ('Product: ' + (curProduct ? curProduct.name : 'none')) : 'Main Page') + ' | Target: ' + rDbg.label);
    }

    if (!isDetailOpen) {
        // --- MAIN PAGE SHARE (Favorites) ---
        var rawFavs = (typeof showOnlyFavs !== 'undefined' && showOnlyFavs && typeof displayList !== 'undefined' && Array.isArray(displayList) && displayList.length > 0)
            ? displayList.filter(p => favorites[p.id] || (p.docId && favorites[p.docId]))
            : allProducts.filter(p => favorites[p.id] || (p.docId && favorites[p.docId]));
        if (rawFavs.length === 0) {
            if (action === '11za' && typeof window.logAppError === 'function') {
                window.logAppError('11za Audit: Trace', 'Main page stopped: 0 favorite items marked.');
            }
            history.back(); // Pop the shareModal state we were hiding
            return alert("No favorite items to share. Please mark some products as favorites first.");
        }

        // Deduplicate favorite products by normalized name so duplicates never share multiple cards
        var favProducts = [];
        var seenFavNames = {};
        rawFavs.forEach(fp => {
            var nKey = (fp.name || '').trim().toLowerCase();
            if (!nKey || !seenFavNames[nKey]) {
                if (nKey) seenFavNames[nKey] = true;
                favProducts.push(fp);
            }
        });

        var shareChoice = await askShareTypeAsync(true, preVia11za, preMode, favProducts);
        if (!shareChoice || !shareChoice.shareType) return;
        var shareType = shareChoice.shareType;
        var effectiveAction = shareChoice.via11za ? '11za' : (shareChoice.mediaMode === 'images' ? 'images' : 'wa');
        var use11zaImages = (effectiveAction === '11za' && shareChoice.mediaMode === 'images');

        if (effectiveAction === '11za' && !use11zaImages) {
            if (typeof window.get11zaConfig === 'function') {
                var preCfg1 = await window.get11zaConfig();
                if (!preCfg1 || !preCfg1.authToken) return;
            }
            if (typeof window.generateFavoritesPDF === 'function') {
                await window.generateFavoritesPDF(favProducts, shareType, '11za');
            }
            return;
        }

        var allHighResUrls = [];
        var allMultiItems = [];
        var dsFallbackMap = JSON.parse(localStorage.getItem("dsFallbackMap") || "{}");

        if (shareType === 'cover') {
            // GUARANTEED: Exactly 1 cover image per unique favorite product
            for (var i = 0; i < favProducts.length; i++) {
                var fp = favProducts[i];
                var fallbackFile = fp.coverDesignId || dsFallbackMap[fp.gridUrl] || dsFallbackMap[fp.zoomUrl];
                var readyDesigns = (fp.ready) ? (window.getProductReadyDesigns ? window.getProductReadyDesigns(fp.ready) : String(fp.ready).split(',')).map(d => d.trim()).filter(d => d && checkStock(fp, d)) : [];
                var coverDesignId = 'DIRECT';

                if (fallbackFile) {
                    coverDesignId = fallbackFile;
                } else if (readyDesigns.length > 0) {
                    coverDesignId = readyDesigns[0];
                }

                var cUrl = await resolveCorrectUrl(fp, coverDesignId);
                if (cUrl) {
                    cUrl = cUrl.replace(/%2F%2F/g, '%2F');
                    if (!allHighResUrls.includes(cUrl)) {
                        allHighResUrls.push(cUrl);
                        allMultiItems.push({ url: cUrl, title: fp.name, designLabel: String(coverDesignId || 'Cover') });
                    }
                }
            }
        } else {
            // 'ready' or 'full' designs
            for (var i = 0; i < favProducts.length; i++) {
                var fp = favProducts[i];
                var dArr = await getActualDesignsForProduct(fp, shareType, effectiveAction);
                if (dArr.length > 0) {
                    for (var j = 0; j < dArr.length; j++) {
                        var dUrl = await resolveCorrectUrl(fp, dArr[j]);
                        if (dUrl) {
                            dUrl = dUrl.replace(/%2F%2F/g, '%2F');
                            if (!allHighResUrls.includes(dUrl)) {
                                allHighResUrls.push(dUrl);
                                allMultiItems.push({ url: dUrl, title: fp.name, designLabel: String(dArr[j] || ('Design ' + (j + 1))) });
                            }
                        }
                    }
                } else if (shareType !== 'ready') {
                    var fallbackFile = fp.coverDesignId || dsFallbackMap[fp.gridUrl] || dsFallbackMap[fp.zoomUrl];
                    var readyDesigns = (fp.ready) ? (window.getProductReadyDesigns ? window.getProductReadyDesigns(fp.ready) : String(fp.ready).split(',')).map(d => d.trim()).filter(d => d && checkStock(fp, d)) : [];
                    var coverDesignId = fallbackFile || (readyDesigns.length > 0 ? readyDesigns[0] : 'DIRECT');
                    var cUrl = await resolveCorrectUrl(fp, coverDesignId);
                    if (cUrl) {
                        cUrl = cUrl.replace(/%2F%2F/g, '%2F');
                        if (!allHighResUrls.includes(cUrl)) {
                            allHighResUrls.push(cUrl);
                            allMultiItems.push({ url: cUrl, title: fp.name, designLabel: String(coverDesignId || 'Cover') });
                        }
                    }
                }
            }
        }

        if (use11zaImages) {
            if (allMultiItems.length === 0) {
                if (typeof window.logAppError === 'function') window.logAppError('WhatsApp Share Blocked', 'Favorites 11za Images empty (' + shareType + ')');
                alert(shareType === 'ready' ? "No ready designs currently in stock for the selected favorite items." : "No images found to send via 11za.");
                return;
            }
            if (typeof window.sendCatalogImagesVia11za === 'function') {
                await window.sendCatalogImagesVia11za({ title: "Favorite Items", items: allMultiItems });
            }
        } else if (effectiveAction === 'images') {
            if (allHighResUrls.length === 0) {
                if (typeof window.logAppError === 'function') window.logAppError('WhatsApp Share Blocked', 'Favorites Share Images empty (' + shareType + ')');
                if (shareType === 'ready') {
                    alert("No ready designs currently in stock for the selected favorite items.");
                } else {
                    alert("No images found to share for the selected items.");
                }
                return;
            }
            await shareImagesInBatches("Favorite Items", "", allHighResUrls, "", async function () {
                if (typeof window.generateFavoritesPDF === 'function') {
                    await window.generateFavoritesPDF(favProducts, shareType, 'wa');
                }
            });
        } else if (effectiveAction === 'wa') {
            if (typeof window.generateFavoritesPDF === 'function') {
                await window.generateFavoritesPDF(favProducts, shareType, effectiveAction);
            }
        }
        return;
    }

    // --- EXISTING SINGLE PRODUCT SHARE ---
    if (!curProduct) {
        history.back();
        return;
    }

    var shareChoice = await askShareTypeAsync(false, preVia11za, preMode, [curProduct]);
    if (!shareChoice || !shareChoice.shareType) return;
    var shareType = shareChoice.shareType;
    var effectiveAction = shareChoice.via11za ? '11za' : (shareChoice.mediaMode === 'images' ? 'images' : 'wa');
    var use11zaSingleImages = (effectiveAction === '11za' && shareChoice.mediaMode === 'images');

    if (effectiveAction === '11za' && !use11zaSingleImages && typeof window.get11zaConfig === 'function') {
        var preCfg2 = await window.get11zaConfig();
        if (!preCfg2 || !preCfg2.authToken) return;
    }

    var highResUrls = [];
    var singleMultiItems = [];
    var folderPath = (curProduct.zoomUrl && curProduct.zoomUrl !== "None") ? curProduct.zoomUrl : curProduct.gridUrl;
    var dArr = await getActualDesignsForProduct(curProduct, shareType, effectiveAction);

    if (dArr.length > 0) {
        for (var j = 0; j < dArr.length; j++) {
            var dUrl = await resolveCorrectUrl(curProduct, dArr[j]);
            if (dUrl && !highResUrls.includes(dUrl)) {
                highResUrls.push(dUrl);
                singleMultiItems.push({ url: dUrl, title: curProduct.name, designLabel: String(dArr[j] || ('Design ' + (j + 1))) });
            }
        }
    } else {
        if (shareType === 'ready') {
            if (typeof window.logAppError === 'function') window.logAppError('WhatsApp Share Blocked', (curProduct.name || '') + ' | No ready designs in stock');
            alert("No ready designs currently in stock for this product.");
            return;
        }
        // Cover mode: Use curProduct.coverDesignId first, then dsFallbackMap, then ready designs, then DIRECT
        var dsFallbackMap = JSON.parse(localStorage.getItem("dsFallbackMap") || "{}");
        var fallbackFile = curProduct.coverDesignId || dsFallbackMap[curProduct.gridUrl] || dsFallbackMap[curProduct.zoomUrl];
        var readyDesigns = (curProduct.ready) ? (window.getProductReadyDesigns ? window.getProductReadyDesigns(curProduct.ready) : String(curProduct.ready).split(',')).map(d => d.trim()).filter(d => d && checkStock(curProduct, d)) : [];
        var coverDesignId = 'DIRECT';

        if (fallbackFile) {
            coverDesignId = fallbackFile;
        } else if (readyDesigns.length > 0) {
            coverDesignId = readyDesigns[0];
        }

        var singleCoverUrl = await resolveCorrectUrl(curProduct, coverDesignId);
        if (singleCoverUrl) {
            highResUrls.push(singleCoverUrl);
            singleMultiItems.push({ url: singleCoverUrl, title: curProduct.name, designLabel: String(coverDesignId || 'Cover') });
        }
    }

    if (highResUrls.length === 0) {
        if (typeof window.logAppError === 'function') window.logAppError('WhatsApp Share Blocked', (curProduct.name || '') + ' | highResUrls empty (Images still loading, mode: ' + shareType + ')');
        alert("Images are still loading. Please wait a second.");
        return;
    }

    if (use11zaSingleImages) {
        if (typeof window.sendCatalogImagesVia11za === 'function') {
            await window.sendCatalogImagesVia11za({ title: curProduct.name, items: singleMultiItems });
        }
    } else if (effectiveAction === 'images') {
        var pLink = "https://durga-sarees.web.app/?pid=" + encodeURIComponent(curProduct.docId || curProduct.id);
        var effP = (window.getProductEffectivePrice ? window.getProductEffectivePrice(curProduct) : curProduct.price);
        await shareImagesInBatches(curProduct.name, effP, highResUrls, pLink, async function () {
            if (typeof generateNativePDF === 'function') {
                await generateNativePDF(curProduct, highResUrls, 'wa');
            }
        });
    } else {
        if (typeof generateNativePDF === 'function') {
            await generateNativePDF(curProduct, highResUrls, effectiveAction);
        }
    }
}

