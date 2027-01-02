// ==========================================
// 🌸 DURGA SAREES - FIXED APP.JS v3 (RESTORED UI)
// ==========================================

const FIRESTORE_PRODUCTS_URL = "https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/Products?pageSize=1000";
const FIRESTORE_USERS_URL = "https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/Users?pageSize=100";

window.fetchAllProductsFromFirestore = async function () {
    var allDocs = [];
    var pageToken = "";
    do {
        var url = FIRESTORE_PRODUCTS_URL + (pageToken ? "&pageToken=" + encodeURIComponent(pageToken) : "");
        var res = await window.fetchWithRetry(url, {}, 2);
        if (!res || !res.ok) {
            if (allDocs.length === 0) throw new Error("Firestore fetch failed: " + (res ? res.status : "network error"));
            break;
        }
        var data = await res.json();
        if (data && data.documents && data.documents.length > 0) {
            allDocs = allDocs.concat(data.documents);
        }
        pageToken = (data && data.nextPageToken) ? data.nextPageToken : "";
    } while (pageToken);
    return allDocs;
};

window.isLegacyCoverName = function (name) {
    var b = String(name || '').replace(/\.[^/.]+$/, '').trim().toLowerCase();
    return /^cover(\d*|[-_].*)?$/.test(b);
};

window.isSameDesign = function (d1, d2) {
    if (!d1 || !d2) return false;
    var c1 = String(d1).replace(/\.[^/.]+$/, '').trim().toLowerCase();
    var c2 = String(d2).replace(/\.[^/.]+$/, '').trim().toLowerCase();
    if (c1 === c2) return true;
    var n1 = parseInt(c1.replace(/\D/g, ''), 10);
    var n2 = parseInt(c2.replace(/\D/g, ''), 10);
    if (!isNaN(n1) && !isNaN(n2) && n1 === n2) return true;
    return false;
};

window.getProductReadyDesigns = function (readyStr) {
    if (!readyStr || typeof readyStr !== 'string') return [];
    var str = readyStr.trim();
    if (!str) return [];

    // Auto-heal dates created by Excel/Sheets converting ranges like 1-2, 1-2-3 into Date objects
    if (str.includes("GMT") || str.includes("India Standard Time")) {
        var d = new Date(str);
        if (!isNaN(d.getTime())) {
            var day = d.getDate();
            var month = d.getMonth() + 1;
            var yr = d.getFullYear();
            var shortYear = yr % 100;
            var isOldYear = yr < 2020 && shortYear > 0 && shortYear < 50;

            var nums = [day, month];
            if (isOldYear) nums.push(shortYear);
            nums.sort((a, b) => a - b);
            nums = Array.from(new Set(nums));
            return nums.map(n => String(n).padStart(2, '0'));
        }
    }

    return str.split(',').map(s => s.trim().replace(/\.[^/.]+$/, '')).filter(Boolean);
};

window.getProductFormatFolders = function (p) {
    if (!p) return { grid: '', zoom: '', jpg: '', jpgLegacy: '', input: '', inputLegacy: '', jpgAll: [], inputAll: [] };
    function normPath(raw) {
        if (!raw || String(raw).trim().toLowerCase() === 'none') return '';
        return decodeURIComponent(String(raw)).trim().replace(/\\/g, '/').split('/').filter(Boolean).map(function (s) { return s.trim(); }).join('/');
    }
    var grid = normPath(p.gridUrl);
    var zoom = normPath(p.zoomUrl);
    if (!zoom && grid) {
        zoom = /^Grid\//i.test(grid) ? grid.replace(/^Grid\//i, 'Zoom/') : grid;
    }
    var jpg = '';
    var jpgLegacy = '';
    var jpgReadyNested = '';
    var input = '';
    var inputLegacy = '';
    var inputReadyNested = '';
    var basePath = grid || zoom;
    if (basePath) {
        if (/^Images\//i.test(basePath)) {
            jpg = basePath.replace(/^Images\//i, 'Jpg/Ready Designs/').replace(/\/(Grid|Zoom)$/i, '');
            jpgReadyNested = basePath.replace(/^Images\//i, 'Jpg/Ready Designs/Ready Designs/').replace(/\/(Grid|Zoom)$/i, '');
            input = basePath.replace(/^Images\//i, 'Input/Ready Designs/').replace(/\/(Grid|Zoom)$/i, '');
            inputReadyNested = basePath.replace(/^Images\//i, 'Input/Ready Designs/Ready Designs/').replace(/\/(Grid|Zoom)$/i, '');
        } else {
            jpg = basePath.replace(/^(Grid|Zoom)\//i, 'Jpg/Ready Designs/');
            jpgLegacy = basePath.replace(/^(Grid|Zoom)\//i, 'Jpg/');
            jpgReadyNested = basePath.replace(/^(Grid|Zoom)\//i, 'Jpg/Ready Designs/Ready Designs/');
            input = basePath.replace(/^(Grid|Zoom)\//i, 'Input/Ready Designs/');
            inputLegacy = basePath.replace(/^(Grid|Zoom)\//i, 'Input/');
            inputReadyNested = basePath.replace(/^(Grid|Zoom)\//i, 'Input/Ready Designs/Ready Designs/');
        }
    }
    var jpgAll = [jpg, jpgLegacy, jpgReadyNested].filter(function (v, idx, arr) { return v && arr.indexOf(v) === idx; });
    var inputAll = [input, inputLegacy, inputReadyNested].filter(function (v, idx, arr) { return v && arr.indexOf(v) === idx; });
    return {
        grid: grid,
        zoom: zoom,
        jpg: jpg,
        jpgLegacy: jpgLegacy,
        input: input,
        inputLegacy: inputLegacy,
        jpgAll: jpgAll,
        inputAll: inputAll
    };
};

window.findMissingDesignPhotos = function (p, items) {
    if (!p || !Array.isArray(items)) return [];
    var isPacked = (p.totalStock === 0) || (p.stock && p.stock['FULLY_PACKED'] === 1);
    if (isPacked) return [];
    var mediaNames = items.map(function (it) {
        var n = typeof it === 'string' ? it : (it && it.name ? it.name : '');
        return n.substring(n.lastIndexOf('/') + 1);
    }).filter(function (f) { return /\.(webp|jpg|jpeg|png)$/i.test(f) && !/^(cover|cover1)\./i.test(f); });
    if (mediaNames.length === 0) return [];
    var expectedDesigns = [];
    if (p.stock) {
        Object.keys(p.stock).forEach(function (k) {
            if (k !== 'DIRECT' && k !== 'FULLY_PACKED' && !/^cover\d*$/i.test(k) && Number(p.stock[k]) > 0) expectedDesigns.push(k);
        });
    }
    if (expectedDesigns.length === 0 && p.ready && typeof window.getProductReadyDesigns === 'function') {
        expectedDesigns = window.getProductReadyDesigns(p.ready).filter(function (k) { return k !== 'DIRECT' && k !== 'FULLY_PACKED' && !window.isLegacyCoverName(k); });
    }
    return expectedDesigns.filter(function (d) {
        return !mediaNames.some(function (f) { return window.isSameDesign(f, d); });
    });
};

if (window._dsAppBootSeq === undefined) {
    try {
        var _bSeq = parseInt(localStorage.getItem('dsAppBootSeq') || '0', 10) || 0;
        window._dsAppBootSeq = (_bSeq + 1) % 1000000;
        localStorage.setItem('dsAppBootSeq', String(window._dsAppBootSeq));
    } catch (e) { window._dsAppBootSeq = 0; }
}

window._parseCoverDesignsList = function (rawArr, legacySingle) {
    var out = [];
    var seen = {};
    function pushStem(val) {
        var s = String(val || '').replace(/\.[^/.]+$/, '').trim();
        if (!s || (window.isLegacyCoverName && window.isLegacyCoverName(s))) return;
        var key = s.toLowerCase();
        if (seen[key]) return;
        seen[key] = true;
        out.push(s);
    }
    if (Array.isArray(rawArr)) {
        rawArr.forEach(function (v) {
            if (v && typeof v === 'object' && v.stringValue !== undefined) pushStem(v.stringValue);
            else pushStem(v);
        });
    }
    if (legacySingle) pushStem(legacySingle);
    return out;
};

window.pickMainProductDesignFile = function (p, folderFiles) {
    if (!p) return null;
    var candidates = [];
    if (Array.isArray(folderFiles) && folderFiles.length > 0) {
        candidates = folderFiles.filter(function (f) {
            return f && /\.(webp|jpg|jpeg|png)$/i.test(f) && !window.isLegacyCoverName(f);
        });
    } else {
        var gridPath = p.gridUrl ? String(p.gridUrl).trim().replace(/\\/g, '/').split('/').filter(Boolean).map(function (s) { return s.trim(); }).join('/') : '';
        if (gridPath) {
            var encGrid = gridPath.split('/').map(encodeURIComponent).join('%2F');
            var listUrl = "https://firebasestorage.googleapis.com/v0/b/durga-sarees.firebasestorage.app/o?prefix=" + encGrid + "%2F&delimiter=/";
            var listUrlSlash = "https://firebasestorage.googleapis.com/v0/b/durga-sarees.firebasestorage.app/o?prefix=" + gridPath.split('/').map(encodeURIComponent).join('/') + "/&delimiter=/";
            var cachedItems = (window.dsFolderCache && (window.dsFolderCache[listUrl] || window.dsFolderCache[listUrlSlash])) || null;
            if (Array.isArray(cachedItems) && cachedItems.length > 0) {
                candidates = cachedItems.map(function (it) {
                    return it && it.name ? it.name.substring(it.name.lastIndexOf('/') + 1) : '';
                }).filter(function (f) {
                    return f && /\.(webp|jpg|jpeg|png)$/i.test(f) && !window.isLegacyCoverName(f);
                });
            }
            if (candidates.length === 0 && window.dsMasterCache && window.dsMasterCache[gridPath]) {
                candidates = String(window.dsMasterCache[gridPath]).split(',').map(function (s) { return s.trim(); }).filter(function (s) {
                    return s && !window.isLegacyCoverName(s);
                });
            }
        }
        if (candidates.length === 0 && Array.isArray(p.storageDesigns) && p.storageDesigns.length > 0) {
            candidates = p.storageDesigns.filter(function (s) { return s && !window.isLegacyCoverName(s); });
        }
        if (candidates.length === 0 && p.ready) {
            candidates = (typeof window.getProductReadyDesigns === 'function' ? window.getProductReadyDesigns(p.ready) : String(p.ready).split(','))
                .map(function (s) { return s.trim(); })
                .filter(function (s) { return s && s !== 'DIRECT' && s !== 'FULLY_PACKED' && !window.isLegacyCoverName(s); });
        }
        if (candidates.length === 0 && p.stock) {
            candidates = Object.keys(p.stock).filter(function (k) {
                return k && k !== 'DIRECT' && k !== 'FULLY_PACKED' && !window.isLegacyCoverName(k) && Number(p.stock[k]) > 0;
            });
        }
    }
    candidates = candidates.filter(Boolean);
    if (candidates.length === 0) return null;

    var inStock = candidates.filter(function (f) {
        return typeof window.isDesignInStock === 'function' ? window.isDesignInStock(p, f) : true;
    });
    var pool = inStock.length > 0 ? inStock : candidates;

    // 1. Strict priority: saved p.coverDesigns / p.coverDesign (rotates across multi-cover picks on each app restart)
    var savedCovers = window._parseCoverDesignsList ? window._parseCoverDesignsList(p.coverDesigns, p.coverDesign) : [];
    if (savedCovers.length > 0) {
        var matchedCovers = [];
        savedCovers.forEach(function (covStem) {
            var m = pool.find(function (f) {
                return (typeof window.isSameDesign === 'function' && window.isSameDesign(f, covStem))
                    || String(f).replace(/\.[^/.]+$/, '').trim().toLowerCase() === covStem.toLowerCase();
            }) || candidates.find(function (f) {
                return (typeof window.isSameDesign === 'function' && window.isSameDesign(f, covStem))
                    || String(f).replace(/\.[^/.]+$/, '').trim().toLowerCase() === covStem.toLowerCase();
            });
            if (m && matchedCovers.indexOf(m) === -1) matchedCovers.push(m);
        });
        if (matchedCovers.length > 0) {
            var chosenCov = null;
            if (p._sessionPinnedCover) {
                chosenCov = matchedCovers.find(function (m) {
                    return (typeof window.isSameDesign === 'function' && window.isSameDesign(m, p._sessionPinnedCover))
                        || String(m).replace(/\.[^/.]+$/, '').trim().toLowerCase() === String(p._sessionPinnedCover).toLowerCase();
                }) || null;
            }
            if (!chosenCov) {
                var rotIdx = (matchedCovers.length > 1) ? ((window._dsAppBootSeq || 0) % matchedCovers.length) : 0;
                chosenCov = matchedCovers[rotIdx];
            }
            p._chosenMainFile = /\.(webp|jpg|jpeg|png)$/i.test(chosenCov) ? chosenCov : (chosenCov + '.webp');
            return p._chosenMainFile;
        }
    }

    if (p._chosenMainFile && !window.isLegacyCoverName(p._chosenMainFile)) {
        var existingHit = pool.find(function (f) {
            return (typeof window.isSameDesign === 'function' && window.isSameDesign(f, p._chosenMainFile))
                || String(f).toLowerCase() === String(p._chosenMainFile).toLowerCase();
        });
        if (existingHit) {
            p._chosenMainFile = /\.(webp|jpg|jpeg|png)$/i.test(existingHit) ? existingHit : (existingHit + '.webp');
            return p._chosenMainFile;
        }
    }

    // 2. Fallback: first ready/in-stock design deterministically
    var readyList = p.ready ? (typeof window.getProductReadyDesigns === 'function' ? window.getProductReadyDesigns(p.ready) : String(p.ready).split(','))
        .map(function (s) { return s.trim(); })
        .filter(function (s) { return s && s !== 'DIRECT' && s !== 'FULLY_PACKED' && !window.isLegacyCoverName(s); }) : [];
    var pick = null;
    if (readyList.length > 0) {
        pick = pool.find(function (f) {
            return (typeof window.isSameDesign === 'function' && window.isSameDesign(f, readyList[0]))
                || String(f).replace(/\.[^/.]+$/, '').trim().toLowerCase() === readyList[0].toLowerCase();
        }) || null;
    }
    if (!pick) {
        var sortedPool = pool.slice().sort(function (a, b) {
            var nA = parseInt(String(a).replace(/\D/g, ''), 10);
            var nB = parseInt(String(b).replace(/\D/g, ''), 10);
            if (!isNaN(nA) && !isNaN(nB) && nA !== nB) return nA - nB;
            return String(a).localeCompare(String(b));
        });
        pick = sortedPool[0];
    }
    p._chosenMainFile = /\.(webp|jpg|jpeg|png)$/i.test(pick) ? pick : (pick + '.webp');
    return p._chosenMainFile;
};

window.setProductCoverDesign = async function (docId, pId, designName) {
    if (!window.isSuperAdmin && !window.isAdmin) {
        alert("🔒 Only Admin / Super Admin can set cover designs.");
        return;
    }
    var stem = String(designName || '').replace(/\.[^/.]+$/, '').trim();
    if (!stem || window.isLegacyCoverName(stem)) return;
    var p = (window.allProducts || []).find(function (x) {
        return (docId && x.docId === docId) || (pId && x.id === pId);
    });
    if (!p && !docId) return;
    var targetDocId = docId || (p && p.docId);
    if (!targetDocId) return;
    var existingList = window._parseCoverDesignsList
        ? window._parseCoverDesignsList(p && p.coverDesigns, p && p.coverDesign)
        : (p && p.coverDesign ? [p.coverDesign] : []);
    var alreadyIdx = existingList.findIndex(function (c) {
        return (typeof window.isSameDesign === 'function' ? window.isSameDesign(c, stem) : String(c).toLowerCase() === stem.toLowerCase());
    });
    var nextList = existingList.slice();
    var wasRemoved = false;
    if (alreadyIdx !== -1) {
        nextList.splice(alreadyIdx, 1);
        wasRemoved = true;
    } else {
        nextList.push(stem);
    }
    var primaryCover = nextList[0] || '';
    try {
        var tok = (typeof window.getCachedAuthToken === 'function' ? await window.getCachedAuthToken(false) : null)
            || (typeof window.getAdminAccessToken === 'function' ? await window.getAdminAccessToken() : null);
        if (!tok && typeof window.getCachedAuthToken === 'function') {
            tok = await window.getCachedAuthToken(true);
        }
        if (!tok) { alert("Admin session expired. Please re-login."); return; }
        var nowIso = new Date().toISOString();
        var fsUrl = "https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/Products/" + encodeURIComponent(targetDocId) + "?updateMask.fieldPaths=coverDesigns&updateMask.fieldPaths=coverDesign&updateMask.fieldPaths=updateTime";
        var res = await window.fetchWithRetry(fsUrl, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + tok },
            body: JSON.stringify({
                fields: {
                    coverDesigns: { arrayValue: { values: nextList.map(function (s) { return { stringValue: s }; }) } },
                    coverDesign: { stringValue: primaryCover },
                    updateTime: { timestampValue: nowIso }
                }
            })
        }, 2);
        if (!res || !res.ok) throw new Error("HTTP " + (res ? res.status : 0));

        if (p) {
            p.coverDesigns = nextList;
            p.coverDesign = primaryCover;
            p._sessionPinnedCover = wasRemoved ? (primaryCover || '') : stem;
            p._chosenMainFile = null;
            p.updateTime = nowIso;
            if (window._mainSlideMemCache) delete window._mainSlideMemCache[p.id];
            if (p.gridUrl && window.dsCoverTimeCache && window.dsCoverTimeCache[p.gridUrl]) {
                delete window.dsCoverTimeCache[p.gridUrl];
                try { localStorage.setItem("dsCoverTimeCache", JSON.stringify(window.dsCoverTimeCache)); } catch (e) { }
            }
            if (p.gridUrl && typeof deleteImageFromDB === 'function') {
                try { await deleteImageFromDB(p.gridUrl); } catch (e) { }
            }
            var previewFile = (!wasRemoved ? (stem + '.webp') : ((typeof window.pickMainProductDesignFile === 'function' ? window.pickMainProductDesignFile(p) : null) || ''));
            var cardEl = document.getElementById('card-' + p.id);
            if (cardEl) {
                if (cardEl.dataset) {
                    cardEl.dataset.slideDesign = previewFile ? previewFile.replace(/\.[^/.]+$/, '') : '';
                    cardEl.dataset.slideIdx = '0';
                }
                cardEl._zoomLoadedSlideKey = '';
            }
            var mainImgEl = document.getElementById('img_' + p.id);
            if (mainImgEl) {
                mainImgEl.dataset.slideIdx = '0';
                if (typeof window.renderWebpFromFolder === 'function') {
                    window.renderWebpFromFolder(mainImgEl, p.gridUrl, p.zoomUrl, previewFile || null);
                }
            }
            if (typeof window.refreshCardUI === 'function') window.refreshCardUI(p.id);
        }
        try { localStorage.setItem("dsOfflineProducts", JSON.stringify(window.allProducts)); } catch (e) { }
        document.querySelectorAll('#dtDesigns .btn-set-cover-star').forEach(function (btn) {
            var d = btn.getAttribute('data-cover-stem') || '';
            var isAct = nextList.some(function (c) { return window.isSameDesign(d, c); });
            btn.style.color = isAct ? '#f59e0b' : '#64748b';
            btn.style.borderColor = isAct ? '#f59e0b' : 'rgba(203,213,225,0.9)';
            btn.style.background = isAct ? '#fffbeb' : 'rgba(255,255,255,0.92)';
            btn.title = isAct ? 'Starred Cover (' + nextList.length + ' selected) - Tap to remove' : 'Add to Cover Images';
        });
        var msg = wasRemoved
            ? ('Removed Design ' + stem + ' from covers (' + nextList.length + ' active)')
            : ('⭐ Added Design ' + stem + ' to covers (' + nextList.length + ' selected)');
        if (typeof window.showToast === 'function') window.showToast(msg);
        else alert(msg);
    } catch (e) {
        alert("Failed to update cover: " + (e && e.message ? e.message : e));
    }
};

window.getMainPageViewedFile = function (p, folderFiles) {
    if (!p) return null;
    if (typeof document !== 'undefined' && p.id) {
        var cardEl = document.getElementById('card-' + p.id);
        if (cardEl && cardEl.dataset && cardEl.dataset.slideDesign) {
            var sd = String(cardEl.dataset.slideDesign).trim();
            if (sd && !window.isLegacyCoverName(sd)) {
                return /\.(webp|jpg|jpeg|png)$/i.test(sd) ? sd : (sd + '.webp');
            }
        }
    }
    return window.pickMainProductDesignFile(p, folderFiles);
};

window.getRobustStock = function (p, fname) {
    if (!p || !p.stock) return 999;
    if (p.stock['FULLY_PACKED'] === 1 || p.totalStock === 0) return 0;
    if (p.stock[fname] !== undefined) return p.stock[fname];
    if (p.stock['DIRECT'] !== undefined && !Object.keys(p.stock).some(function (k) { return k !== 'DIRECT' && k !== 'FULLY_PACKED'; })) return p.stock['DIRECT'];
    var nameWithoutExt = String(fname || '').replace(/\.[^/.]+$/, "").trim();
    if (p.stock[nameWithoutExt] !== undefined) return p.stock[nameWithoutExt];
    var num = parseInt(nameWithoutExt.replace(/\D/g, ''), 10);
    if (!isNaN(num)) {
        var numStr = String(num);
        if (p.stock[numStr] !== undefined) return p.stock[numStr];
        var pad2 = String(num).padStart(2, '0');
        if (p.stock[pad2] !== undefined) return p.stock[pad2];
    }
    var lower = nameWithoutExt.toLowerCase();
    for (var sk in p.stock) {
        if (sk.toLowerCase() === lower) return p.stock[sk];
    }
    return 999;
};

window.isDesignInStock = function (p, fname) {
    if (!p) return false;
    if (p.totalStock === 0 || (p.stock && p.stock['FULLY_PACKED'] === 1)) return false;

    var cleanName = String(fname || '').replace(/\.[^/.]+$/, "").trim();
    var num = parseInt(cleanName.replace(/\D/g, ''), 10);
    var numStr = !isNaN(num) ? String(num) : "";
    var pad2 = !isNaN(num) ? String(num).padStart(2, '0') : "";

    if (p.stock) {
        var candidates = [fname, cleanName];
        if (numStr) candidates.push(numStr);
        if (pad2) candidates.push(pad2);

        var matchedVal = undefined;
        for (var i = 0; i < candidates.length; i++) {
            var k = candidates[i];
            if (p.stock[k] !== undefined) {
                matchedVal = p.stock[k];
                break;
            }
        }

        if (matchedVal === undefined) {
            var lowerCandidates = candidates.map(c => String(c).toLowerCase());
            for (var sk in p.stock) {
                if (lowerCandidates.includes(sk.toLowerCase())) {
                    matchedVal = p.stock[sk];
                    break;
                }
            }
        }

        if (matchedVal !== undefined) {
            return matchedVal > 0;
        }

        var specificKeys = Object.keys(p.stock).filter(k => k !== 'DIRECT' && k !== 'FULLY_PACKED' && !k.toLowerCase().startsWith('cover'));
        if (specificKeys.length > 0) {
            return false;
        }

        if (p.stock['FULLY_PACKED'] === 1) return false;
    }

    if (p.ready && String(p.ready).trim().length > 0) {
        var rArr = window.getProductReadyDesigns(p.ready).map(s => s.toLowerCase());
        if (rArr.length > 0) {
            return rArr.includes(cleanName.toLowerCase()) ||
                (numStr && rArr.includes(numStr.toLowerCase())) ||
                (pad2 && rArr.includes(pad2.toLowerCase()));
        }
    }

    return true;
};
history.replaceState({ modal: 'main' }, '');

// --- ADMIN MODE GLOBALS ---
window.isAdminMode = false;
window.adminTapCount = 0;
window.isSuperAdmin = false;
window.isAdmin = false;
window.isStaff = false;
try {
    var _savedToken = String(localStorage.getItem('dsUserToken') || localStorage.getItem('dsAdminPhone') || localStorage.getItem('dsUserPhone') || '');
    var _savedP10 = _savedToken.replace(/\D/g, '').slice(-10);
    if (_savedP10 === '9998232380' || _savedP10 === '9712277640' || _savedP10 === '9328193525') {
        window.isSuperAdmin = true;
        window.isAdmin = true;
        localStorage.setItem('dsIsSuperAdmin', 'true');
        localStorage.setItem('dsIsAdmin', 'true');
    } else {
        window.isSuperAdmin = localStorage.getItem('dsIsSuperAdmin') === 'true';
        window.isAdmin = window.isSuperAdmin || (localStorage.getItem('dsIsAdmin') === 'true');
    }
    window.isStaff = localStorage.getItem('dsIsStaff') === 'true';
} catch (e) {
    window.isSuperAdmin = false;
    window.isAdmin = false;
    window.isStaff = false;
}
if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.CapacitorUpdater) {
    try { window.Capacitor.Plugins.CapacitorUpdater.notifyAppReady(); } catch (e) { }
}
if (typeof window.escHtml !== 'function') {
    window.escHtml = function (str) {
        if (str == null) return '';
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    };
}
window.DS_APP_SCRIPT_URL = "https://script.google.com/macros/s/AKfycbx89H5yDUi-60Q2Rk12PH1TH34Nt-BncrMRhYSewu1LdLOj_GCWGKKz1Qmx2OmeGwlL/exec";

window.dsMissingImage = "data:image/svg+xml;utf8," + encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800" viewBox="0 0 600 800">
    <rect width="100%" height="100%" fill="#f5f5f6"/>
    <text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" font-family="sans-serif" font-size="24" font-weight="bold" fill="#bbbbbb">Loading...</text>
</svg>
`);

window.dsMasterCache = {};
try {
    var storedMaster = localStorage.getItem("dsMasterCache");
    if (storedMaster) window.dsMasterCache = JSON.parse(storedMaster);
} catch (e) { }

window._idbReadyGridKeys = window._idbReadyGridKeys || new Set();
window._idbKeysLoaded = Boolean(window._idbKeysLoaded);
window._markIdbGridReady = function (k) {
    if (!k || typeof k !== 'string' || k.startsWith('http')) return;
    window._idbReadyGridKeys.add(k);
    var norm = k.replace(/\\/g, '/').split('/').filter(Boolean).map(function (s) { return s.trim(); }).join('/');
    if (norm) window._idbReadyGridKeys.add(norm);
};

// --- ERROR LOGGING ---
window.globalErrorLog = JSON.parse(localStorage.getItem('dsGlobalErrors') || '[]');
window._recentLogDedupeMap = window._recentLogDedupeMap || {};
window._postErrorLogToCloud = function (entry) {
    try {
        if (!entry || entry._uploaded) return Promise.resolve(false);
        if (String(entry.src || '').indexOf('Sync Audit:') === 0) return Promise.resolve(false);
        if (typeof window.getCachedAuthToken !== 'function') return Promise.resolve(false);
        return window.getCachedAuthToken(false).then(function (tok) {
            if (!tok) return false;
            return fetch('https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/SystemLogs', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + tok },
                body: JSON.stringify({
                    fields: {
                        ts: { integerValue: String(entry.ts || Date.now()) },
                        src: { stringValue: String(entry.src || 'LOG').slice(0, 110) },
                        msg: { stringValue: String(entry.msg || '').slice(0, 1450) },
                        phone: { stringValue: String(entry.phone || '') },
                        ver: { stringValue: String(entry.ver || 'builtin') },
                        role: { stringValue: String(entry.role || 'guest') },
                        name: { stringValue: String(entry.name || '').slice(0, 80) },
                        plat: { stringValue: String(entry.plat || 'web') }
                    }
                })
            }).then(function (r) {
                if (r && r.ok) {
                    entry._uploaded = true;
                    setTimeout(function () { try { localStorage.setItem('dsGlobalErrors', JSON.stringify(window.globalErrorLog)); } catch (e) { } }, 0);
                    return true;
                }
                return false;
            }).catch(function () { return false; });
        }).catch(function () { return false; });
    } catch (e) { return Promise.resolve(false); }
};
window.flushPendingErrorLogs = async function () {
    try {
        if (window._flushingErrorLogs || typeof window.getCachedAuthToken !== 'function') return;
        window._flushingErrorLogs = true;
        var tok = await window.getCachedAuthToken(false).catch(function () { return ''; });
        if (!tok) return;
        var list = (window.globalErrorLog || []).filter(function (e) {
            return e && !e._uploaded && String(e.src || '').indexOf('Sync Audit:') !== 0;
        }).slice(-15);
        for (var i = 0; i < list.length; i++) {
            await window._postErrorLogToCloud(list[i]);
        }
    } catch (e) { } finally {
        window._flushingErrorLogs = false;
    }
};
window.logAppError = function (context, message) {
    var srcStr = String(context || 'LOG').slice(0, 110);
    var msgStr = String(message || '').slice(0, 1450);
    var isDevOffline = (typeof navigator !== 'undefined' && navigator.onLine === false);
    var isNetCtx = /^(syncImages List|MasterCache Fallback|Database Boot Fallback|Zoom Image Error|Firebase Net Error|Auth Token Missing|Auth Header Missing|Auth Refresh Error|Outbox Uploader|ERP Report Load Error|Open Product List Fallback|Open Product Sync Error|Image Fallback|Image Crack Error|Image Load Failed)$/i.test(srcStr);
    var isOfflineText = /Device is offline|Failed to fetch|NetworkError|ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|ERR_NETWORK_CHANGED|Load failed|Boot timeout|network error|status:\s*network|Software caused connection abort|internal error has occurred/i.test(msgStr);
    if (isDevOffline && (isNetCtx || isOfflineText)) return;
    if (isNetCtx && /Device is offline|Failed to fetch|NetworkError|ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|Load failed|status:\s*network/i.test(msgStr)) return;
    var nowMs = new Date().getTime();
    var dedupeKey = srcStr + '|' + msgStr.slice(0, 180);
    var lastTs = window._recentLogDedupeMap[dedupeKey] || 0;
    if (nowMs - lastTs < 15000) return;
    window._recentLogDedupeMap[dedupeKey] = nowMs;

    var uProf = window.currentUserProfile || {};
    var cdLocal = {};
    try { cdLocal = JSON.parse(localStorage.getItem('dsCustomerDetails') || '{}') || {}; } catch (e) { }
    var ownLocal = {};
    try { ownLocal = JSON.parse(localStorage.getItem('dsAdminOwnProfile') || '{}') || {}; } catch (e) { }
    var roleStr = window.isSuperAdmin ? 'superadmin' : (window.isAdmin ? 'admin' : (window.isStaff ? 'staff' : (window.isGuestMode ? 'guest' : ((cdLocal.role === 'agent' || uProf.role === 'agent' || uProf.isAgent) ? 'agent' : ((typeof activeUser !== 'undefined' && activeUser) ? 'customer' : 'guest')))));
    var logPhone = (typeof activeUser !== 'undefined' && activeUser) || localStorage.getItem('dsUserToken') || window.currentUserPhone || uProf.phone || '';
    var logName = (ownLocal.name || cdLocal.linkedAccountName || cdLocal.name || uProf.name || '').trim();
    var logVer = localStorage.getItem('dsOtaVersion') || 'builtin';
    var isNativePlat = !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
    var entry = {
        ts: nowMs,
        src: srcStr,
        msg: msgStr,
        phone: String(logPhone),
        ver: String(logVer),
        role: roleStr,
        name: logName,
        plat: isNativePlat ? 'android' : 'web',
        _uploaded: false
    };
    window.globalErrorLog.push(entry);
    if (window.globalErrorLog.length > 200) window.globalErrorLog.shift();
    setTimeout(() => localStorage.setItem('dsGlobalErrors', JSON.stringify(window.globalErrorLog)), 0);
    if (srcStr.indexOf('Sync Audit:') !== 0) {
        window._postErrorLogToCloud(entry);
    }
    if (window.isSuperAdmin && typeof window.autoPushLogsToGit === 'function') {
        clearTimeout(window._autoGitLogTimer);
        window._autoGitLogTimer = setTimeout(function () { window.autoPushLogsToGit(false); }, 12000);
    }

    if (window.syncReportResults && window.syncReportResults.length > 0) {
        var parts = message.split(' | ');
        if (parts.length > 1) {
            var pName = parts[parts.length - 1].trim();
            var target = window.syncReportResults.find(r => r.name === pName);
            if (target) {
                target.status = 'error';
                target.error = (target.error ? target.error + ', ' : '') + context;
                if (typeof renderSyncReportPartial === 'function') {
                    renderSyncReportPartial();
                    var btnResync = document.getElementById('btnResyncErrors');
                    if (btnResync) btnResync.style.display = 'inline-block';
                }
            }
        }
    }
};
if (!window._globalErrListenersWired) {
    window._globalErrListenersWired = true;
    window.addEventListener('error', function (ev) {
        try {
            var msg = (ev && ev.message) || '';
            if (!msg || msg === 'Script error.') return;
            var loc = (ev && ev.filename ? String(ev.filename).split('/').pop().split('?')[0] : '') + (ev && ev.lineno ? (':' + ev.lineno) : '');
            window.logAppError('Unhandled JS Error', (loc ? '[' + loc + '] ' : '') + msg);
        } catch (e) { }
    });
    window.addEventListener('unhandledrejection', function (ev) {
        try {
            var reason = ev && ev.reason;
            var msg = (reason && reason.message) ? reason.message : String(reason || '');
            if (!msg || /AbortError|cancel|dismiss/i.test(msg)) return;
            var stLine = '';
            if (reason && reason.stack) {
                var m = String(reason.stack).match(/([A-Za-z0-9_.-]+\.js(?:\?[^:\s)]+)?:\d+(?::\d+)?)/);
                if (m) stLine = ' [' + m[1].replace(/\?[^:]+/, '') + ']';
            }
            window.logAppError('Unhandled Promise', msg + stLine);
        } catch (e) { }
    });
}

// Initialize Web Firebase Fallback Config
const firebaseConfig = {
    apiKey: "AIzaSyA3Za-dZ8OWWF7ZJdneKGd7A2t8xm_7IZQ",
    authDomain: window.location.hostname.includes("durga-sarees") ? window.location.hostname : "durga-sarees.firebaseapp.com",
    databaseURL: "https://durga-sarees-default-rtdb.asia-southeast1.firebasedatabase.app",
    projectId: "durga-sarees"
};
var webConfirmationResult = null;

function initFirebaseGlobally() {
    if (typeof firebase !== 'undefined' && firebase.apps.length === 0) {
        firebase.initializeApp(firebaseConfig);
        try {
            window.recaptchaVerifier = new firebase.auth.RecaptchaVerifier('recaptcha-container', {
                'size': 'invisible'
            });
        } catch (e) { console.error("Recaptcha error:", e); }
    }
}

var allProducts = [];
var displayList = [];
var cart = {};
var favorites = {};
var activeUser = null;
window.livePresenceHistory = [];

window._buildCompactCart = function (cartObj) {
    var out = {};
    if (!cartObj || typeof cartObj !== 'object') return out;
    Object.keys(cartObj).forEach(function (k) {
        var c = cartObj[k];
        if (!c || !c.p || !c.p.id) return;
        var qtyNum = Number(c.qty) || 0;
        if (qtyNum <= 0) return;
        var p = c.p;
        out[k] = {
            design: c.design || 'DIRECT',
            qty: qtyNum,
            p: {
                id: p.id,
                docId: p.docId || '',
                name: p.name || '',
                cat: p.cat || '',
                section: p.section || 'sarees',
                sku: p.sku || '',
                price: Number(p.price) || 0,
                b2bPrice: Number(p.b2bPrice) || 0,
                superB2bPrice: Number(p.superB2bPrice) || 0,
                packing: p.packing || '',
                mult: Number(p.mult) || 1,
                gridUrl: p.gridUrl || '',
                zoomUrl: p.zoomUrl || ''
            }
        };
    });
    return out;
};

window.saveCartToStorage = function (isIntentionalClear) {
    var compact = window._buildCompactCart(cart);
    var jsonStr = JSON.stringify(compact);
    var hasItems = Object.keys(compact).length > 0;
    try {
        localStorage.setItem("dsCart", jsonStr);
    } catch (e) {
        if (typeof window.logAppError === 'function') {
            window.logAppError('Cart Storage Quota', (e && e.message ? e.message : String(e)) + ' | items:' + Object.keys(compact).length);
        }
    }
    var partyName = '';
    try {
        var ob = JSON.parse(localStorage.getItem('ds_active_on_behalf') || localStorage.getItem('dsCustomerDetails') || 'null');
        if (ob) partyName = ob.name || ob.firm || '';
    } catch (pe) { }
    if (hasItems) {
        try { localStorage.removeItem('ds_cart_intentionally_cleared'); } catch (ce) { }
        var snapObj = { ts: Date.now(), partyName: partyName, cart: compact };
        try { localStorage.setItem('dsCartLastNonEmpty', JSON.stringify(snapObj)); } catch (se) { }
        try {
            if (typeof getDB === 'function' && typeof storeName !== 'undefined') {
                getDB().then(function (db) {
                    var tx = db.transaction(storeName, 'readwrite');
                    var st = tx.objectStore(storeName);
                    st.put(snapObj, 'ds_cart_backup_v1');
                    st.put(snapObj, 'ds_cart_last_nonempty_v1');
                }).catch(function () { });
            }
        } catch (idbErr) { }
    } else if (isIntentionalClear) {
        try { localStorage.setItem('ds_cart_intentionally_cleared', '1'); } catch (ce) { }
        try {
            if (typeof getDB === 'function' && typeof storeName !== 'undefined') {
                getDB().then(function (db) {
                    var tx = db.transaction(storeName, 'readwrite');
                    tx.objectStore(storeName).delete('ds_cart_backup_v1');
                }).catch(function () { });
            }
        } catch (idbErr2) { }
    }
};

window.getLastSavedCartBackup = async function () {
    var best = null;
    try {
        var lsSnap = JSON.parse(localStorage.getItem('dsCartLastNonEmpty') || 'null');
        if (lsSnap && lsSnap.cart && Object.keys(lsSnap.cart).length > 0) best = lsSnap;
    } catch (e) { }
    try {
        if (typeof getDB === 'function' && typeof storeName !== 'undefined') {
            var db = await getDB();
            var idbSnap = await new Promise(function (resolve) {
                try {
                    var tx = db.transaction(storeName, 'readonly');
                    var req = tx.objectStore(storeName).get('ds_cart_last_nonempty_v1');
                    req.onsuccess = function () { resolve(req.result || null); };
                    req.onerror = function () { resolve(null); };
                } catch (te) { resolve(null); }
            });
            if (idbSnap && idbSnap.cart && Object.keys(idbSnap.cart).length > 0) {
                if (!best || (idbSnap.ts || 0) >= (best.ts || 0)) best = idbSnap;
            }
        }
    } catch (e2) { }
    return best;
};

window.restoreLastCartSnapshot = async function () {
    var snap = await window.getLastSavedCartBackup();
    if (!snap || !snap.cart || Object.keys(snap.cart).length === 0) {
        alert("No saved backup cart found.");
        return;
    }
    var restored = {};
    Object.keys(snap.cart).forEach(function (k) {
        var item = snap.cart[k];
        if (!item || !item.p) return;
        var match = (Array.isArray(allProducts) && allProducts.length > 0)
            ? allProducts.find(function (x) { return (x.id === item.p.id) || (item.p.docId && x.docId === item.p.docId) || (((x.section || 'sarees') === (item.p.section || 'sarees')) && ((item.p.sku && x.sku === item.p.sku) || (x.name === item.p.name))); })
            : null;
        var prodObj = match || item.p;
        var newKey = prodObj.id + '_' + (item.design || 'DIRECT');
        restored[newKey] = { p: prodObj, design: item.design || 'DIRECT', qty: Number(item.qty) || 0 };
    });
    cart = restored;
    window.saveCartToStorage(false);
    if (typeof updateCartHeader === 'function') updateCartHeader();
    if (typeof renderProductGrid === 'function' && Array.isArray(displayList)) renderProductGrid(displayList);
    openCart(true);
};

// ==========================================
// 🏷️ B2B & SUPER B2B PRICING ENGINE (COL AB & AC)
// ==========================================
window.activePricingTier = 'retail';

window.getProductEffectivePrice = function (p, explicitTier) {
    if (!p) return 0;
    var tier = explicitTier || window.activePricingTier || 'retail';
    var custMarkupFactor = 1;
    var useOwnAssignedTier = (!window.hasCRMAccess || !window.hasCRMAccess());
    if (useOwnAssignedTier) {
        var myCd = {};
        try { myCd = JSON.parse(localStorage.getItem('dsCustomerDetails') || '{}'); } catch (e) { }
        var isApproved = Boolean(myCd.isApproved === true || myCd.approvalStatus === 'approved');
        var rawAssigned = myCd.pricingTier || (isApproved ? 'b2b' : 'retail');
        var assignedTier = (rawAssigned === 'super_b2b' || rawAssigned === 'b2b') ? rawAssigned : 'retail';
        if (assignedTier === 'b2b' || assignedTier === 'super_b2b') {
            var custMode = localStorage.getItem('ds_customer_price_mode') || 'wholesale';
            tier = (custMode === 'retail') ? 'retail' : (explicitTier || assignedTier);
            if (!explicitTier && !window._ignoreCustomerMarkup && !window.isStaff && localStorage.getItem('ds_customer_markup_on') === '1') {
                var mPct = parseFloat(localStorage.getItem('ds_customer_markup_pct') || '0') || 0;
                if (mPct > 0 && mPct <= 500) custMarkupFactor = 1 + (mPct / 100);
            }
        } else {
            tier = 'retail';
        }
    }
    var regularPrice = Number(p.price) || 0;
    var b2b = Number(p.b2bPrice) || 0;
    var superB2b = Number(p.superB2bPrice) || 0;
    var staleB2b = (regularPrice > 0 && b2b > 0 && (b2b < regularPrice * 0.45 || b2b > regularPrice));
    var staleSuperB2b = (regularPrice > 0 && superB2b > 0 && (superB2b < regularPrice * 0.40 || superB2b > regularPrice));

    if ((tier === 'super_b2b' || tier === 'b2b') && regularPrice > 0 && (b2b <= 0 || superB2b <= 0 || staleB2b || staleSuperB2b) && typeof window.calcCategoryTierPrices === 'function') {
        var est = window.calcCategoryTierPrices(p.cat, regularPrice, p.id);
        if ((b2b <= 0 || staleB2b) && est.b2bPrice > 0) { b2b = est.b2bPrice; p.b2bPrice = b2b; }
        if ((superB2b <= 0 || staleSuperB2b) && est.superB2bPrice > 0) { superB2b = est.superB2bPrice; p.superB2bPrice = superB2b; }
    }

    var basePrice = regularPrice;
    if (tier === 'super_b2b') {
        if (superB2b > 0) basePrice = superB2b;
        else if (b2b > 0) basePrice = b2b;
    } else if (tier === 'b2b') {
        if (b2b > 0) basePrice = b2b;
    }
    return custMarkupFactor > 1 ? Math.round(basePrice * custMarkupFactor) : basePrice;
};

window.setPricingTier = function (tier, fromCustomerLink) {
    var validTier = (tier === 'super_b2b' || tier === 'b2b') ? tier : 'retail';
    window.activePricingTier = validTier;

    var sel = document.getElementById('superAdminPricingSelect');
    if (sel && sel.value !== validTier) sel.value = validTier;

    var lbl = validTier === 'super_b2b' ? 'Special Price (Col AC)' : (validTier === 'b2b' ? 'B2B (Col AB)' : 'Retail (Col J)');

    var obBadge = document.getElementById('orderOnBehalfPricingBadge');
    if (obBadge) {
        obBadge.innerText = lbl;
        obBadge.style.background = validTier === 'super_b2b' ? '#fef3c7' : (validTier === 'b2b' ? '#dbeafe' : '#f1f5f9');
        obBadge.style.color = validTier === 'super_b2b' ? '#92400e' : (validTier === 'b2b' ? '#1e40af' : '#be185d');
    }
    var barText = document.getElementById('adminPricingTierText');
    if (barText) {
        barText.innerText = lbl;
        barText.style.background = validTier === 'super_b2b' ? '#fef3c7' : (validTier === 'b2b' ? '#dbeafe' : '#f1f5f9');
        barText.style.color = validTier === 'super_b2b' ? '#92400e' : (validTier === 'b2b' ? '#1e40af' : '#334155');
    }

    if (typeof applyFilter === 'function') {
        applyFilter();
    } else if (typeof renderProductGrid === 'function' && typeof displayList !== 'undefined' && Array.isArray(displayList)) {
        renderProductGrid(displayList);
    }
    if (typeof updateCartHeader === 'function') updateCartHeader();

    if (typeof curProduct !== 'undefined' && curProduct) {
        var effP = window.getProductEffectivePrice ? window.getProductEffectivePrice(curProduct) : curProduct.price;
        var dtPriceBot = document.getElementById('dtPriceBot');
        if (dtPriceBot) dtPriceBot.innerText = effP;
        var dtPriceTop = document.getElementById('dtPrice');
        if (dtPriceTop) dtPriceTop.innerText = '₹' + effP;
    }
};

window.cycleAdminPricingTier = function () {
    window._manualAdminTierOverride = true;
    var next = window.activePricingTier === 'retail' ? 'b2b' : (window.activePricingTier === 'b2b' ? 'super_b2b' : 'retail');
    window.setPricingTier(next, true);
};

window.toggleCustomerPricingMode = function (forceMode) {
    var myCd = {};
    try { myCd = JSON.parse(localStorage.getItem('dsCustomerDetails') || '{}'); } catch (e) { }
    var isApproved = Boolean(myCd.isApproved === true || myCd.approvalStatus === 'approved');
    var rawAssigned = myCd.pricingTier || (isApproved ? 'b2b' : 'retail');
    var assignedTier = (rawAssigned === 'super_b2b' || rawAssigned === 'b2b') ? rawAssigned : 'retail';
    var hasWholesaleTier = (assignedTier === 'b2b' || assignedTier === 'super_b2b');
    if (!hasWholesaleTier && (!window.hasCRMAccess || !window.hasCRMAccess())) return;

    var currentMode = localStorage.getItem('ds_customer_price_mode') || 'wholesale';
    var newMode = forceMode || (currentMode === 'wholesale' ? 'retail' : 'wholesale');
    try { localStorage.setItem('ds_customer_price_mode', newMode); } catch (e) { }

    var effectiveTier = (newMode === 'retail') ? 'retail' : assignedTier;
    window.activePricingTier = effectiveTier;

    if (typeof window.updateCustomerPricingUI === 'function') {
        window.updateCustomerPricingUI();
    }

    if (typeof applyFilter === 'function') {
        applyFilter();
    } else if (typeof renderProductGrid === 'function' && typeof displayList !== 'undefined' && Array.isArray(displayList)) {
        renderProductGrid(displayList);
    }
    if (typeof updateCartHeader === 'function') updateCartHeader();

    if (typeof curProduct !== 'undefined' && curProduct) {
        var effP = window.getProductEffectivePrice ? window.getProductEffectivePrice(curProduct) : curProduct.price;
        var dtPriceBot = document.getElementById('dtPriceBot');
        if (dtPriceBot) dtPriceBot.innerText = effP;
        var dtPriceTop = document.getElementById('dtPrice');
        if (dtPriceTop) dtPriceTop.innerText = '₹' + effP;
    }

    var labelName = (newMode === 'retail') ? 'Retail Price' : (assignedTier === 'super_b2b' ? 'Special Price' : 'Wholesale Rate');
    var toastId = 'pToast_' + Date.now();
    var tHtml = `<div id="${toastId}" style="position:fixed; bottom:70px; left:50%; transform:translateX(-50%); background:#0f172a; color:#fff; padding:8px 16px; border-radius:20px; font-size:12px; font-weight:bold; box-shadow:0 4px 15px rgba(0,0,0,0.3); z-index:999999; text-align:center; display:flex; align-items:center; gap:6px; pointer-events:none; transition:opacity 0.4s;">
        <i class="fas fa-tags" style="color:#38bdf8;"></i>
        <span>Price Display: ${labelName}</span>
    </div>`;
    document.body.insertAdjacentHTML('beforeend', tHtml);
    setTimeout(() => {
        var el = document.getElementById(toastId);
        if (el) { el.style.opacity = '0'; setTimeout(() => el.remove(), 400); }
    }, 2000);
};

window.updateCustomerPricingUI = function () {
    var myCd = {};
    try { myCd = JSON.parse(localStorage.getItem('dsCustomerDetails') || '{}'); } catch (e) { }
    var isApproved = Boolean(myCd.isApproved === true || myCd.approvalStatus === 'approved');
    var rawAssigned = myCd.pricingTier || (isApproved ? 'b2b' : 'retail');
    var assignedTier = (rawAssigned === 'super_b2b' || rawAssigned === 'b2b') ? rawAssigned : 'retail';
    var isCustomerEligible = (assignedTier === 'b2b' || assignedTier === 'super_b2b');

    var toggleContainer = document.getElementById('customerPricingToggleContainer');
    var cdToggleRow = document.getElementById('cdCustomerPricingToggleRow');

    var isStaffOrAdmin = Boolean(window.hasCRMAccess && window.hasCRMAccess());
    var showToggle = isCustomerEligible && !isStaffOrAdmin;

    if (toggleContainer) toggleContainer.style.display = showToggle ? 'block' : 'none';
    if (cdToggleRow) cdToggleRow.style.display = showToggle ? 'flex' : 'none';

    if (!showToggle) return;

    var custMode = localStorage.getItem('ds_customer_price_mode') || 'wholesale';
    var isWholesale = custMode !== 'retail';
    var wholesaleLabel = (assignedTier === 'super_b2b') ? 'Special Price' : 'Wholesale';

    // 1. Header Menu toggle
    var btnW = document.getElementById('btnCustPriceWholesale');
    var btnR = document.getElementById('btnCustPriceRetail');
    var badge = document.getElementById('custPricingBadge');
    var hint = document.getElementById('custPricingHint');

    if (btnW) {
        btnW.innerText = wholesaleLabel;
        btnW.style.background = isWholesale ? (assignedTier === 'super_b2b' ? '#d97706' : '#2563eb') : 'transparent';
        btnW.style.color = isWholesale ? '#fff' : '#64748b';
    }
    if (btnR) {
        btnR.style.background = !isWholesale ? '#be185d' : 'transparent';
        btnR.style.color = !isWholesale ? '#fff' : '#64748b';
    }
    if (badge) {
        badge.innerText = isWholesale ? wholesaleLabel : 'Retail';
        badge.style.background = isWholesale ? (assignedTier === 'super_b2b' ? '#fef3c7' : '#dbeafe') : '#fdf2f8';
        badge.style.color = isWholesale ? (assignedTier === 'super_b2b' ? '#92400e' : '#1e40af') : '#be185d';
    }
    if (hint) {
        hint.innerText = isWholesale ? ('Showing your ' + wholesaleLabel + ' rates. Switch to Retail when showing designs to clients.') : 'Showing retail prices. Your clients will not see wholesale rates.';
    }

    // 2. CustomerDetailsModal toggle
    var cdW = document.getElementById('cdBtnWholesale');
    var cdR = document.getElementById('cdBtnRetail');
    var cdSub = document.getElementById('cdPricingSubText');
    if (cdW) {
        cdW.innerText = wholesaleLabel;
        cdW.style.background = isWholesale ? (assignedTier === 'super_b2b' ? '#d97706' : '#2563eb') : 'transparent';
        cdW.style.color = isWholesale ? '#fff' : '#475569';
    }
    if (cdR) {
        cdR.style.background = !isWholesale ? '#be185d' : 'transparent';
        cdR.style.color = !isWholesale ? '#fff' : '#475569';
    }
    if (cdSub) {
        cdSub.innerText = isWholesale ? ('Active: ' + wholesaleLabel) : 'Active: Retail Price';
    }

    // 3. Markup % + 1-Click ON/OFF controls
    var mPct = parseFloat(localStorage.getItem('ds_customer_markup_pct') || '0') || 0;
    var mOn = localStorage.getItem('ds_customer_markup_on') === '1' && mPct > 0;
    var mInp = document.getElementById('custMarkupPctInput');
    var mBtn = document.getElementById('btnCustMarkupToggle');
    var mHint = document.getElementById('custMarkupHint');
    if (mInp && document.activeElement !== mInp) mInp.value = mPct > 0 ? mPct : '';
    if (mBtn) {
        mBtn.innerText = mOn ? ('ON (+' + mPct + '%)') : 'OFF';
        mBtn.style.background = mOn ? '#16a34a' : '#e2e8f0';
        mBtn.style.color = mOn ? '#fff' : '#475569';
    }
    if (mHint) {
        mHint.innerText = mOn ? ('Active: +' + mPct + '% added to shown prices. Tap to turn OFF.') : 'Save % once & tap ON/OFF anytime for client rates.';
        mHint.style.color = mOn ? '#15803d' : '#64748b';
    }
};

window.saveCustomerMarkupPct = function (val) {
    var pct = Math.max(0, Math.min(500, Math.round((parseFloat(val) || 0) * 10) / 10));
    localStorage.setItem('ds_customer_markup_pct', String(pct));
    if (pct <= 0) localStorage.setItem('ds_customer_markup_on', '0');
    window.updateCustomerPricingUI();
    if (typeof window.applyFilter === 'function') window.applyFilter();
    if (typeof curProduct !== 'undefined' && curProduct && document.getElementById('detailPanel') && document.getElementById('detailPanel').classList.contains('open')) {
        var effP = window.getProductEffectivePrice(curProduct);
        var dtP = document.getElementById('dtPrice'); if (dtP) dtP.innerText = effP;
        var dtPB = document.getElementById('dtPriceBot'); if (dtPB) dtPB.innerText = effP;
    }
    if (typeof openCart === 'function' && document.getElementById('cartPanel') && document.getElementById('cartPanel').classList.contains('open')) {
        openCart(true);
    }
};

window.toggleCustomerMarkup = function () {
    var mInp = document.getElementById('custMarkupPctInput');
    var pct = mInp ? (parseFloat(mInp.value) || parseFloat(localStorage.getItem('ds_customer_markup_pct') || '0') || 0) : (parseFloat(localStorage.getItem('ds_customer_markup_pct') || '0') || 0);
    if (pct <= 0) {
        alert('Please enter a Margin % first (e.g. 15 or 20), then tap ON.');
        if (mInp) mInp.focus();
        return;
    }
    pct = Math.max(0, Math.min(500, Math.round(pct * 10) / 10));
    localStorage.setItem('ds_customer_markup_pct', String(pct));
    var nextOn = localStorage.getItem('ds_customer_markup_on') === '1' ? '0' : '1';
    localStorage.setItem('ds_customer_markup_on', nextOn);
    window.updateCustomerPricingUI();
    if (typeof window.applyFilter === 'function') window.applyFilter();
    if (typeof curProduct !== 'undefined' && curProduct && document.getElementById('detailPanel') && document.getElementById('detailPanel').classList.contains('open')) {
        var effP = window.getProductEffectivePrice(curProduct);
        var dtP = document.getElementById('dtPrice'); if (dtP) dtP.innerText = effP;
        var dtPB = document.getElementById('dtPriceBot'); if (dtPB) dtPB.innerText = effP;
    }
    if (typeof openCart === 'function' && document.getElementById('cartPanel') && document.getElementById('cartPanel').classList.contains('open')) {
        openCart(true);
    }
};

// ==========================================
// 🚀 MYNTRA-STYLE MULTI-SECTION REGISTRY
// ==========================================
window.DEFAULT_SECTIONS = [
    { id: "sarees", name: "Sarees", order: 1, themeColor: "#ff3f6c", lightColor: "#fff0f3", gradient: "linear-gradient(to bottom, #ffe4e6 0%, #ffffff 250px)", isDefault: true, enabled: true },
    { id: "blouse", name: "Blouse", order: 2, themeColor: "#8b5cf6", lightColor: "#f5f3ff", gradient: "linear-gradient(to bottom, #ede9fe 0%, #ffffff 250px)", isDefault: false, enabled: true }
];
var _cachedSecs = null;
try { _cachedSecs = JSON.parse(localStorage.getItem('ds_sections')); } catch (e) { }
window.appSections = (Array.isArray(_cachedSecs) && _cachedSecs.length > 0) ? _cachedSecs : window.DEFAULT_SECTIONS;
window.activeSection = "sarees";

window.applySectionTheme = function (secId) {
    var root = document.documentElement;
    var gridWrapper = document.getElementById('gridWrapper');

    if (secId === 'all') {
        root.style.setProperty('--myntra-pink', '#ff3f6c');
        root.style.setProperty('--section-theme', '#ff3f6c');
        root.style.setProperty('--section-light', '#fff0f3');
        if (gridWrapper) gridWrapper.style.backgroundImage = 'linear-gradient(to bottom, #ffe4e6 0%, #ffffff 250px)';
        return;
    }

    var sec = (window.appSections || window.DEFAULT_SECTIONS).find(s => s.id === secId) || window.DEFAULT_SECTIONS[0];
    if (!sec) return;
    var themeColor = sec.themeColor || "#ff3f6c";
    var lightColor = sec.lightColor || "#fff0f3";
    root.style.setProperty('--myntra-pink', themeColor);
    root.style.setProperty('--section-theme', themeColor);
    root.style.setProperty('--section-light', lightColor);

    if (gridWrapper && sec.gradient) {
        gridWrapper.style.backgroundImage = sec.gradient;
    }
};

window.renderSectionTabBar = function () {
    var bar = document.getElementById('sectionTabBar');
    if (!bar) return;

    var sections = window.appSections || window.DEFAULT_SECTIONS;
    var isAllActive = (window.activeSection === 'all');
    var html = `<button class="section-tab ${isAllActive ? 'active' : ''}" onclick="window.switchSection('all')" data-section="all">
        <span>ALL</span>
    </button>`;

    sections.filter(s => s.enabled !== false).sort((a, b) => (a.order || 0) - (b.order || 0)).forEach(sec => {
        var isActive = (sec.id === window.activeSection);
        var activeClass = isActive ? 'active' : '';
        html += `<button class="section-tab ${activeClass}" onclick="window.switchSection('${sec.id}')" data-section="${sec.id}">
            <span>${esc(sec.name)}</span>
        </button>`;
    });

    if (window.isAdminMode) {
        html += `<button class="section-tab-add" onclick="window.openManageSectionsModal()" title="Manage Sections">
            <i class="fas fa-plus"></i>
        </button>`;
    }

    bar.innerHTML = html;
};

window.switchSection = function (secId) {
    window.activeSection = secId;
    window.activeCategories = [];
    window.applySectionTheme(secId);
    window.renderSectionTabBar();

    var secName = secId === 'all' ? 'All Products' : (((window.appSections || window.DEFAULT_SECTIONS).find(s => s.id === secId) || {}).name || secId);
    var placeholderText = "Search " + secName + " Name or SKU...";
    ['srchMainInput', 'srch', 'dtSearchInput'].forEach(id => {
        var el = document.getElementById(id);
        if (el) el.placeholder = placeholderText;
    });

    if (typeof window.renderHorizontalCategories === 'function') window.renderHorizontalCategories();
    if (typeof window.populateCategories === 'function') window.populateCategories();
    if (typeof applyFilter === 'function') applyFilter();
};

window.loadSectionsFromFirestore = async function () {
    try {
        if (!firebaseConfig || !firebaseConfig.projectId) return;
        var url = "https://firestore.googleapis.com/v1/projects/" + firebaseConfig.projectId + "/databases/(default)/documents/AppConfig/sections";
        var res = await (window.fetchWithRetry ? window.fetchWithRetry(url, {}, 1) : fetch(url));
        if (res.ok) {
            var data = await res.json();
            var rawJson = data.fields && data.fields.data ? data.fields.data.stringValue : null;
            if (rawJson) {
                var parsed = JSON.parse(rawJson);
                if (Array.isArray(parsed) && parsed.length > 0) {
                    window.appSections = parsed;
                    try { localStorage.setItem('ds_sections', JSON.stringify(parsed)); } catch (e) { }
                    if (window.renderSectionTabBar) window.renderSectionTabBar();
                    if (window.applySectionTheme) window.applySectionTheme(window.activeSection);
                    if (window.renderHorizontalCategories) window.renderHorizontalCategories();
                    if (window.populateCategories) window.populateCategories();
                }
            }
        }
    } catch (e) {
        console.warn("Could not load sections from Firestore:", e);
    }
};

window.saveSectionsToFirestore = async function () {
    try {
        if (!firebaseConfig || !firebaseConfig.projectId) return false;
        var url = "https://firestore.googleapis.com/v1/projects/" + firebaseConfig.projectId + "/databases/(default)/documents/AppConfig/sections?updateMask.fieldPaths=data";
        var payload = {
            fields: {
                data: { stringValue: JSON.stringify(window.appSections) }
            }
        };
        var res = await (window.fetchWithRetry ? window.fetchWithRetry(url, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        }, 1) : fetch(url, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        }));
        if (!res || !res.ok) {
            var secErrBody = res ? await res.text().catch(function () { return ''; }) : 'No response';
            if (typeof window.logAppError === 'function') {
                window.logAppError('Save Sections Error', 'HTTP ' + (res ? res.status : 'NET') + ' | ' + secErrBody.slice(0, 160));
            }
            return false;
        }
        try { localStorage.setItem('ds_sections', JSON.stringify(window.appSections)); } catch (e) { }
        return true;
    } catch (e) {
        console.error("Save sections error:", e);
        if (typeof window.logAppError === 'function') {
            window.logAppError('Save Sections Error', e && e.message ? e.message : String(e));
        }
        return false;
    }
};

window.openManageSectionsModal = function () {
    var listEl = document.getElementById('sectionsListContainer');
    if (!listEl) return;

    var sections = (window.appSections || window.DEFAULT_SECTIONS).slice().sort((a, b) => (a.order || 0) - (b.order || 0));
    var html = '';

    sections.forEach((sec, idx) => {
        var col = sec.themeColor || '#ff3f6c';
        var canMoveUp = idx > 0;
        var canMoveDown = idx < sections.length - 1;

        html += `
        <div style="display: flex; align-items: center; justify-content: space-between; padding: 10px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px;">
            <div style="display: flex; align-items: center; gap: 8px;">
                <input type="color" value="${col}" onchange="window.adminUpdateSectionColor('${sec.id}', this.value)" style="width: 26px; height: 26px; border: 1px solid #ccc; border-radius: 50%; cursor: pointer; padding: 0; background: none;" title="Change Theme Color">
                <span style="font-weight: bold; font-size: 14px; color: var(--text-main);">${esc(sec.name)}</span>
                ${sec.isDefault ? '<span style="font-size: 10px; background: #e2e8f0; color: #64748b; padding: 2px 6px; border-radius: 10px; font-weight: bold;">Default</span>' : ''}
            </div>
            <div style="display: flex; align-items: center; gap: 6px;">
                <button type="button" onclick="window.adminMoveSection('${sec.id}', -1)" style="border: 1px solid #cbd5e1; background: #fff; border-radius: 4px; padding: 4px 7px; cursor: pointer; ${canMoveUp ? '' : 'opacity: 0.3; pointer-events: none;'}" title="Move Up"><i class="fas fa-arrow-up" style="font-size: 11px; color: #475569;"></i></button>
                <button type="button" onclick="window.adminMoveSection('${sec.id}', 1)" style="border: 1px solid #cbd5e1; background: #fff; border-radius: 4px; padding: 4px 7px; cursor: pointer; ${canMoveDown ? '' : 'opacity: 0.3; pointer-events: none;'}" title="Move Down"><i class="fas fa-arrow-down" style="font-size: 11px; color: #475569;"></i></button>
                <i class="fas fa-pencil-alt" style="color: #64748b; cursor: pointer; padding: 6px;" onclick="window.adminRenameSection('${sec.id}')" title="Rename Section"></i>
            </div>
        </div>`;
    });

    listEl.innerHTML = html;
    openModal('manageSectionsModal');
};

window.adminUpdateSectionColor = async function (secId, newColor) {
    var sec = (window.appSections || []).find(s => s.id === secId);
    if (!sec) return;
    sec.themeColor = newColor;
    sec.lightColor = newColor + '18';
    sec.gradient = `linear-gradient(to bottom, ${newColor}22 0%, #ffffff 250px)`;

    await window.saveSectionsToFirestore();
    if (window.activeSection === secId || (window.activeSection === 'all' && secId === 'sarees')) {
        window.applySectionTheme(window.activeSection);
    }
    window.renderSectionTabBar();
};

window.adminRenameSection = async function (secId) {
    var sec = (window.appSections || []).find(s => s.id === secId);
    if (!sec) return;
    var newName = prompt("Enter new name for section:", sec.name);
    if (!newName || !newName.trim()) return;
    sec.name = newName.trim();

    await window.saveSectionsToFirestore();
    window.renderSectionTabBar();
    window.openManageSectionsModal();
};

window.adminMoveSection = async function (secId, dir) {
    var sections = (window.appSections || []).slice().sort((a, b) => (a.order || 0) - (b.order || 0));
    var idx = sections.findIndex(s => s.id === secId);
    if (idx === -1) return;
    var targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= sections.length) return;

    var temp = sections[idx].order;
    sections[idx].order = sections[targetIdx].order;
    sections[targetIdx].order = temp;

    sections.sort((a, b) => (a.order || 0) - (b.order || 0));
    sections.forEach((s, i) => s.order = i + 1);
    window.appSections = sections;

    await window.saveSectionsToFirestore();
    window.renderSectionTabBar();
    window.openManageSectionsModal();
};

window.adminAddNewSection = async function () {
    var nameInput = document.getElementById('newSectionName');
    var colorInput = document.getElementById('newSectionColor');
    var name = nameInput ? nameInput.value.trim() : '';
    var color = colorInput ? colorInput.value : '#8b5cf6';

    if (!name) return alert("Please enter a section name.");

    var id = name.toLowerCase().replace(/[^a-z0-9]/g, '_');
    if (window.appSections.some(s => s.id === id)) {
        return alert("A section with this name already exists.");
    }

    var newSec = {
        id: id,
        name: name,
        order: window.appSections.length + 1,
        themeColor: color,
        lightColor: color + '18',
        gradient: `linear-gradient(to bottom, ${color}22 0%, #ffffff 250px)`,
        isDefault: false,
        enabled: true,
        categories: []
    };

    window.appSections.push(newSec);
    nameInput.value = '';

    // Auto-create corresponding Tracker Sheet in Google Sheets asynchronously
    if (window.DS_APP_SCRIPT_URL) {
        fetch(window.DS_APP_SCRIPT_URL, {
            method: 'POST',
            mode: 'no-cors',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'createSectionSheet', section: id, sectionName: name })
        }).catch(function (err) { console.warn("Auto-create sheet background error:", err); });
    }

    await window.saveSectionsToFirestore();
    window.renderSectionTabBar();
    window.openManageSectionsModal();
    alert("Section '" + name + "' added successfully!");
};

window.adminDeleteSection = function (secId) {
    alert("Deleting sections is disabled to protect catalog products. You can rename the section instead.");
};

function getActiveUserId() {
    if (activeUser && activeUser !== "null" && activeUser !== "undefined") return activeUser;
    let uid = localStorage.getItem('app_session_uid');
    if (!uid) {
        uid = 'guest_' + Math.random().toString(36).substring(2, 11);
        localStorage.setItem('app_session_uid', uid);
    }
    return uid;
}

function fetchGuestLocation() {
    if (typeof localStorage === 'undefined') return;
    if (localStorage.getItem('ds_guest_location')) return; // Already fetched
    fetch('https://ipwho.is/')
        .then(res => res.json())
        .then(data => {
            if (data.success) {
                let locStr = (data.city ? data.city + ", " : "") + (data.region || "") + " (IP: " + data.ip + ")";
                localStorage.setItem('ds_guest_location', locStr);
            }
        }).catch(e => console.log('IP fetch failed', e));
}
fetchGuestLocation();

let presenceTimeout = null;
let lastPresencePush = 0;
window.recordProductSurf = function (p, designNo, source) {
    if (!p || !p.name) return;
    var srcType = (source === 'main') ? 'main' : 'detail';
    var cleanDes = String(designNo || '').replace(/\.[^/.]+$/, '').trim();
    if (/^(cover|cover1|direct)$/i.test(cleanDes)) cleanDes = '';
    try {
        var surfList = JSON.parse(localStorage.getItem('dsRecentSurfing') || '[]');
        if (!Array.isArray(surfList)) surfList = [];
        var baseName = String(p.name).trim();
        var baseLow = baseName.toLowerCase();
        var existing = null;
        var kept = [];
        surfList.forEach(function (item) {
            if (!item) return;
            var itemName = String(item.baseName || item.name || item || '').trim();
            var mParen = itemName.match(/^(.*?)\s*\(([^()]+)\)$/);
            var itemBase = (item.baseName ? String(item.baseName) : (mParen ? mParen[1] : itemName)).trim();
            var itemSrc = item.src || (mParen ? 'main' : 'detail');
            var sameProd = (item.id && p.id && item.id === p.id) || (itemBase.toLowerCase() === baseLow);
            if (sameProd && itemSrc === srcType) {
                if (!existing) {
                    var initDes = [];
                    var rawDes = item.designs || (mParen ? mParen[2] : '');
                    String(rawDes || '').split(',').forEach(function (d) {
                        var dt = d.trim();
                        if (dt && initDes.indexOf(dt) === -1) initDes.push(dt);
                    });
                    existing = { id: p.id || item.id || '', baseName: baseName, designsArr: initDes, src: srcType, time: Number(item.time) || 0 };
                } else {
                    var rawDes2 = item.designs || (mParen ? mParen[2] : '');
                    String(rawDes2 || '').split(',').forEach(function (d) {
                        var dt = d.trim();
                        if (dt && existing.designsArr.indexOf(dt) === -1) existing.designsArr.push(dt);
                    });
                }
            } else {
                kept.push(item);
            }
        });
        var desArr = existing ? existing.designsArr : [];
        if (cleanDes && desArr.indexOf(cleanDes) === -1) desArr.push(cleanDes);
        var desStr = desArr.join(', ');
        var label = desStr ? (baseName + ' (' + desStr + ')') : baseName;
        kept.unshift({
            id: p.id || (existing && existing.id) || '',
            baseName: baseName,
            designs: desStr,
            name: label,
            src: srcType,
            time: Date.now()
        });
        if (kept.length > 30) kept = kept.slice(0, 30);
        localStorage.setItem('dsRecentSurfing', JSON.stringify(kept));
    } catch (e) { }
};
window.updateLivePresence = function (productId, force = false, activityDesc = null) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    // Allow Customers, Staff, and Admins to report their OWN live surfing (never impersonating selected Order-on-Behalf party)
    var isTeamUser = Boolean(window.isSuperAdmin || window.isAdmin || window.isStaff || localStorage.getItem('dsIsAdmin') === 'true' || localStorage.getItem('dsIsStaff') === 'true');

    let now = Date.now();
    let isNewProduct = Boolean(productId && productId !== window._lastPresenceProductId);
    if (!force && !isNewProduct && now - lastPresencePush < 15000) return;
    lastPresencePush = now;
    if (productId) window._lastPresenceProductId = productId;

    try {
        if (typeof firebase === 'undefined' || !firebase.firestore) return;
        const uid = getActiveUserId();
        if (!uid) return;

        let totalQty = 0;
        let totalVal = 0;
        let cartSummary = [];
        for (let k in cart) {
            if (cart[k] && cart[k].qty > 0) {
                totalQty += Number(cart[k].qty);
                let rate = (cart[k].p && cart[k].p.price) ? Number(window.getProductEffectivePrice ? window.getProductEffectivePrice(cart[k].p) : cart[k].p.price) : 0;
                totalVal += Number(cart[k].qty) * rate;
                cartSummary.push(`${cart[k].p ? cart[k].p.name : 'Saree'} (${cart[k].design}): ${cart[k].qty} pcs`);
            }
        }
        let cd = {};
        try { cd = JSON.parse(localStorage.getItem('dsCustomerDetails') || "{}"); } catch (e) { }
        let own = {};
        try { own = JSON.parse(localStorage.getItem('dsAdminOwnProfile') || "{}"); } catch (e) { }
        let useOwnIdentity = Boolean(isTeamUser || localStorage.getItem('ds_active_on_behalf'));
        let srcProf = useOwnIdentity ? own : cd;
        let customerName = srcProf.name || srcProf.firm || srcProf.linkedAccountName || activeUser || "Guest";
        let customerStation = srcProf.station || (isTeamUser ? "HQ" : "Unknown");

        let guestLoc = localStorage.getItem('ds_guest_location');
        if (guestLoc && customerStation === "Unknown") {
            customerStation = guestLoc;
        }

        let historyMap = {};
        try { historyMap = JSON.parse(localStorage.getItem('dsLiveHistory') || "{}"); } catch (e) { }
        let recentSurfing = [];
        try { recentSurfing = JSON.parse(localStorage.getItem('dsRecentSurfing') || "[]"); } catch (e) { }

        let activity = activityDesc;
        if (!activity) {
            if (productId && productId !== 'catalog' && productId !== 'reports' && productId !== 'cart') {
                let p = (typeof allProducts !== 'undefined' && Array.isArray(allProducts)) ? allProducts.find(x => x.id === productId || x.docId === productId) : null;
                activity = 'Viewing: ' + (p ? p.name : productId);
            } else if (productId === 'reports') {
                activity = 'Viewing Reports';
            } else if (productId === 'cart') {
                activity = 'Viewing Cart';
            } else {
                activity = 'Browsing Catalog';
            }
        }

        let selfIsAdmin = Boolean(window.isSuperAdmin || window.isAdmin);
        let selfIsStaff = Boolean(window.isStaff);
        let selfRole = window.isSuperAdmin ? 'superadmin' : (window.isAdmin ? 'admin' : (selfIsStaff ? 'staff' : (srcProf.role || (srcProf.isAgent ? 'agent' : 'customer'))));

        const payload = {
            user: uid,
            currentProduct: (productId && productId !== 'catalog' && productId !== 'reports' && productId !== 'cart') ? productId : null,
            currentActivity: activity,
            customerName: customerName,
            customerStation: customerStation,
            historyMap: historyMap,
            recentSurfing: recentSurfing.slice(0, 25),
            cartCount: totalQty,
            cartValue: totalVal,
            cartSummary: cartSummary,
            matchedAccounts: useOwnIdentity ? null : (cd.matchedAccounts || null),
            lastActive: firebase.firestore.FieldValue.serverTimestamp()
        };
        if (useOwnIdentity && window.isSuperAdmin) {
            payload.approvalStatus = own.approvalStatus || 'approved';
            payload.isApproved = true;
            payload.isSuperAdmin = true;
            payload.linkedAccount = own.linkedAccount || null;
            payload.linkedAccountName = own.linkedAccountName || own.name || null;
            payload.approvedByAdmin = srcProf.approvedByAdmin || null;
            payload.approvedAt = srcProf.approvedAt || null;
            payload.role = selfRole;
        }

        async function sendLivePresenceRest() {
            try {
                var hMapFields = {};
                Object.keys(historyMap || {}).slice(-7).forEach(function (dk) {
                    var dayObj = historyMap[dk];
                    if (dayObj && typeof dayObj === 'object') {
                        var pFields = {};
                        Object.keys(dayObj).forEach(function (pk) {
                            var cnt = Number(dayObj[pk]) || 0;
                            if (cnt > 0) pFields[pk] = { doubleValue: cnt };
                        });
                        if (Object.keys(pFields).length > 0) hMapFields[dk] = { mapValue: { fields: pFields } };
                    }
                });
                var rSurfVals = (Array.isArray(recentSurfing) ? recentSurfing : []).slice(0, 25).map(function (s) {
                    if (s && typeof s === 'object') {
                        var sf = {};
                        Object.keys(s).forEach(function (sk) {
                            if (s[sk] != null) sf[sk] = { stringValue: String(s[sk]) };
                        });
                        return { mapValue: { fields: sf } };
                    }
                    return { stringValue: String(s || '') };
                });
                var restFields = {
                    user: { stringValue: String(uid || '') },
                    currentActivity: { stringValue: String(activity || 'Browsing Catalog') },
                    customerName: { stringValue: String(customerName || 'Guest') },
                    customerStation: { stringValue: String(customerStation || 'Unknown') },
                    cartCount: { integerValue: String(parseInt(totalQty, 10) || 0) },
                    cartValue: { doubleValue: Number(totalVal) || 0 },
                    cartSummary: { arrayValue: { values: (Array.isArray(cartSummary) ? cartSummary : []).map(function (s) { return { stringValue: String(s || '') }; }) } },
                    recentSurfing: { arrayValue: { values: rSurfVals } },
                    historyMap: { mapValue: { fields: hMapFields } },
                    lastActive: { timestampValue: new Date().toISOString() }
                };
                if (useOwnIdentity && window.isSuperAdmin) {
                    restFields.approvalStatus = { stringValue: String(payload.approvalStatus) };
                    restFields.isApproved = { booleanValue: Boolean(payload.isApproved) };
                    restFields.isSuperAdmin = { booleanValue: true };
                    restFields.role = { stringValue: String(selfRole) };
                    if (payload.linkedAccount) restFields.linkedAccount = { stringValue: String(payload.linkedAccount) };
                    if (payload.linkedAccountName) restFields.linkedAccountName = { stringValue: String(payload.linkedAccountName) };
                    if (payload.approvedByAdmin) restFields.approvedByAdmin = { stringValue: String(payload.approvedByAdmin) };
                    if (payload.approvedAt) restFields.approvedAt = { stringValue: String(payload.approvedAt) };
                }
                if (payload.currentProduct) restFields.currentProduct = { stringValue: String(payload.currentProduct) };
                var fieldPaths = Object.keys(restFields).map(function (k) { return 'updateMask.fieldPaths=' + encodeURIComponent(k); }).join('&');
                var isGuestUid = String(uid || '').startsWith('guest_');
                var tok = (!isGuestUid && typeof getCachedAuthToken === 'function') ? await getCachedAuthToken(false) : '';
                if (!isGuestUid && !tok) return;
                var hdrs = Object.assign({ 'Content-Type': 'application/json' }, tok ? { 'Authorization': 'Bearer ' + tok } : {});
                var restUrl = "https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/LiveSessions/" + encodeURIComponent(uid) + "?" + fieldPaths;
                var restOpts = { method: "PATCH", headers: hdrs, body: JSON.stringify({ fields: restFields }) };
                var restRes = await (window.fetchWithRetry ? window.fetchWithRetry(restUrl, restOpts, 1) : fetch(restUrl, restOpts));
                if (restRes && !restRes.ok && typeof window.logAppError === 'function') {
                    window.logAppError('LivePresence REST Error', 'HTTP ' + restRes.status + ' on ' + uid);
                }
            } catch (e2) {
                var e2Msg = (e2 && e2.message ? e2.message : String(e2));
                if (typeof window.logAppError === 'function' && !/offline|network|failed to fetch/i.test(e2Msg)) {
                    window.logAppError('LivePresence REST Error', e2Msg);
                }
            }
        }

        var isNativeCapPlat = Boolean(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
        var hasWebSdkAuth = Boolean(typeof firebase !== 'undefined' && firebase.firestore && firebase.auth && firebase.auth().currentUser);
        if ((isNativeCapPlat || !hasWebSdkAuth) && !String(uid).startsWith('guest_')) {
            sendLivePresenceRest();
            return;
        }
        if (!isNativeCapPlat && String(uid).startsWith('guest_')) {
            sendLivePresenceRest();
            return;
        }

        firebase.firestore().collection('LiveSessions').doc(uid).set(payload, { merge: true })
            .catch(async function (err) {
                console.warn("Live presence SDK sync failed, using REST:", err);
                var sdkErrMsg = String(err && err.message ? err.message : err || '');
                if (typeof window.logAppError === 'function' && sdkErrMsg && !/offline|network|failed to fetch|unavailable/i.test(sdkErrMsg)) {
                    window.logAppError('LivePresence SDK Fallback', sdkErrMsg);
                }
                await sendLivePresenceRest();
            });
    } catch (e) { }
};
var activeCategories = [];
var activePriceFilters = [];
var currentSort = 'new';
var curProduct = null;
var cameFromDetail = false;
var searchingTransition = false;

// Escapes text safely
function esc(s) { return (!s) ? '' : String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

try {
    localStorage.removeItem("dsCoverExists");
    localStorage.removeItem("dsFallbackMap");
} catch (e) { }

window.sessionImageCache = new Map();
window.dsFolderCache = {};
try {
    var _cacheVer = localStorage.getItem("dsFolderCacheVer");
    if (_cacheVer === "v4") {
        window.dsFolderCache = JSON.parse(localStorage.getItem("dsFolderCache")) || {};
    } else {
        // Clear stale folder cache (cover-free migration v4)
        localStorage.removeItem("dsFolderCache");
        localStorage.setItem("dsFolderCacheVer", "v4");
        console.log("Cleared stale folder cache (format upgrade to v4)");
    }
} catch (e) {
    console.error("Error reading dsFolderCache", e);
}

window.addEventListener('DOMContentLoaded', function () {
    if (typeof getDB === 'function') getDB().catch(function () { });



    // Header scroll effect
    var gridWrap = document.getElementById('gridWrapper');
    if (gridWrap) {
        gridWrap.addEventListener('scroll', function () {
            var hdr = document.querySelector('.hdr');
            var metaTheme = document.querySelector('meta[name="theme-color"]');
            if (!hdr) return;

            if (this.scrollTop > 20) {
                hdr.style.backgroundColor = '#ffffff';
                hdr.style.borderBottom = '1px solid #eee';
                if (metaTheme) metaTheme.setAttribute('content', '#ffffff');
            } else {
                hdr.style.backgroundColor = 'transparent';
                hdr.style.borderBottom = 'none';
                if (metaTheme) metaTheme.setAttribute('content', '#ffffff');
            }
        });
    }
    try { activeUser = localStorage.getItem("dsUserToken"); } catch (e) { }
    try { cart = JSON.parse(localStorage.getItem("dsCart")) || {}; } catch (e) { cart = {}; }
    if (Object.keys(cart).length === 0 && !localStorage.getItem('ds_cart_intentionally_cleared')) {
        try {
            var lsBak = JSON.parse(localStorage.getItem('dsCartLastNonEmpty') || 'null');
            if (lsBak && lsBak.cart && Object.keys(lsBak.cart).length > 0) {
                cart = lsBak.cart;
                if (typeof window.logAppError === 'function') window.logAppError('Cart Auto-Recovered', 'Restored ' + Object.keys(cart).length + ' items from localStorage backup');
            } else if (typeof getDB === 'function' && typeof storeName !== 'undefined') {
                getDB().then(function (db) {
                    var tx = db.transaction(storeName, 'readonly');
                    var req = tx.objectStore(storeName).get('ds_cart_backup_v1');
                    req.onsuccess = function () {
                        var idbBak = req.result;
                        if (Object.keys(cart).length === 0 && !localStorage.getItem('ds_cart_intentionally_cleared') && idbBak && idbBak.cart && Object.keys(idbBak.cart).length > 0) {
                            cart = idbBak.cart;
                            if (typeof window.saveCartToStorage === 'function') window.saveCartToStorage(false);
                            if (typeof updateCartHeader === 'function') updateCartHeader();
                            if (typeof renderProductGrid === 'function' && Array.isArray(displayList) && displayList.length > 0) renderProductGrid(displayList);
                            if (typeof window.logAppError === 'function') window.logAppError('Cart Auto-Recovered', 'Restored ' + Object.keys(cart).length + ' items from IndexedDB backup');
                        }
                    };
                }).catch(function () { });
            }
        } catch (bakErr) { }
    }
    try { favorites = JSON.parse(localStorage.getItem("dsFavs")) || {}; } catch (e) { }
    if (typeof window.initFavLists === 'function') window.initFavLists();

    var loginScreen = document.getElementById('loginScreen');
    var appBody = document.getElementById('appBody');

    var logoImg = document.getElementById('appLogoImg');
    if (logoImg) {
        var tapTimeout = null;
        logoImg.addEventListener('click', function () {
            window.adminTapCount++;
            clearTimeout(tapTimeout);
            tapTimeout = setTimeout(() => { window.adminTapCount = 0; }, 1500);
            if (window.adminTapCount === 3) {
                window.adminTapCount = 0;
                if (window.isSuperAdmin || window.isAdmin) {
                    window.isAdminMode = !window.isAdminMode;
                    if (typeof window.syncAdminUI === 'function') window.syncAdminUI();
                    document.getElementById('appLogoImg').style.border = window.isAdminMode ? '2px solid red' : 'none';
                    document.getElementById('appLogoImg').style.borderRadius = '4px';
                    var fabAdd = document.getElementById('fabAddProduct');
                    if (fabAdd) fabAdd.style.display = window.isAdminMode ? 'flex' : 'none';
                    var menuManageSec = document.getElementById('menuManageSections');
                    if (menuManageSec) menuManageSec.style.display = window.isAdminMode ? 'flex' : 'none';
                    var menuCustDir = document.getElementById('menuCustomerDirectory');
                    if (menuCustDir) menuCustDir.style.display = (window.isSuperAdmin || window.isAdmin || window.isAdminMode) ? 'flex' : 'none';
                    var menuLiveAdmin = document.getElementById('menuLiveAdmin');
                    if (menuLiveAdmin) menuLiveAdmin.style.display = (window.isSuperAdmin || window.isAdmin || window.isAdminMode) ? 'flex' : 'none';
                    var btnTopLive = document.getElementById('btnTopLiveAdmin');
                    if (btnTopLive) btnTopLive.style.display = (window.isSuperAdmin || window.isAdmin || window.isAdminMode) ? 'block' : 'none';
                    var prSelect = document.getElementById('superAdminPricingSelect');
                    if (prSelect) {
                        prSelect.style.display = (window.isSuperAdmin || window.isAdmin || window.isAdminMode) ? 'inline-block' : 'none';
                        prSelect.value = window.activePricingTier || 'retail';
                    }
                    if (typeof window.renderSectionTabBar === 'function') window.renderSectionTabBar();
                    alert("Admin Mode: " + (window.isAdminMode ? "ON" : "OFF"));
                    if (typeof window.updateOrderOnBehalfBanner === 'function') window.updateOrderOnBehalfBanner();
                    if (typeof applyFilter === 'function') applyFilter();
                } else {
                    alert("Access Denied: Not an Administrator.");
                }
            }
        });
    }

    // ALWAYS initialize Firebase Web SDK for Firestore support on Native
    initFirebaseGlobally();

    window._triggerWaLinkClick = function (pid, wak) {
        if (!pid || !wak) return;
        var dedupeKey = 'ds_wak_' + pid;
        try {
            var prev = sessionStorage.getItem(dedupeKey);
            if (prev && (Date.now() - Number(prev)) < 600000) return;
            sessionStorage.setItem(dedupeKey, String(Date.now()));
        } catch (e) { }
        fetch('https://asia-south1-durga-sarees.cloudfunctions.net/whatsappWebhook', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'wa_link_click', pid: pid, wak: wak }),
            keepalive: true
        }).catch(function () { });
    };

    window.extractDeepLinkParams = function (rawUrl) {
        var out = { pid: '', list: '', favids: '', wak: '', design: '' };
        try {
            var uStr = String(rawUrl || window.location.href || '');
            if (!uStr) return out;
            var u = new URL(uStr, window.location.origin);
            out.pid = (u.searchParams.get('pid') || '').trim();
            out.list = (u.searchParams.get('list') || '').trim();
            out.favids = (u.searchParams.get('favids') || '').trim();
            out.wak = (u.searchParams.get('wak') || '').trim();
            out.design = (u.searchParams.get('d') || u.searchParams.get('design') || '').trim();
            var path = (u.pathname || '').replace(/\/+$/, '');
            var pMatch = path.match(/^\/p\/([^/?#]+)$/i);
            if (!out.pid && pMatch && pMatch[1]) {
                out.pid = decodeURIComponent(pMatch[1]).trim();
            }
            var lMatch = path.match(/^\/l\/([^/?#]+)$/i);
            if (!out.list && lMatch && lMatch[1]) {
                out.list = decodeURIComponent(lMatch[1]).trim();
            }
        } catch (e) { }
        return out;
    };

    var startDeep = window.extractDeepLinkParams(window.location.href);
    var guestPid = startDeep.pid;
    var wakParam = startDeep.wak;
    if (guestPid && wakParam) {
        window._triggerWaLinkClick(guestPid, wakParam);
        try {
            var cleanU = new URL(window.location.href);
            cleanU.searchParams.delete('wak');
            history.replaceState(null, '', cleanU.pathname + cleanU.search);
        } catch (e) { }
    }
    if (startDeep.design) {
        window._pendingDeepLinkDesign = startDeep.design;
    }
    var guestListParam = startDeep.list || startDeep.favids;
    if (guestListParam) {
        var resolvedListUrl = window.location.href;
        if (!new URLSearchParams(window.location.search).get('list') && !new URLSearchParams(window.location.search).get('favids') && startDeep.list) {
            resolvedListUrl = window.location.origin + '/?list=' + encodeURIComponent(startDeep.list);
        }
        window.pendingSharedListUrl = resolvedListUrl;
        try { localStorage.setItem('ds_pending_shared_list_url', JSON.stringify({ url: resolvedListUrl, ts: Date.now() })); } catch (e) { }
    }

    if (activeUser && activeUser !== "null" && activeUser !== "undefined") {
        if (loginScreen && appBody) {
            loginScreen.style.display = 'none';
            appBody.style.display = 'flex';
            checkAdminStatus(activeUser);
            setTimeout(initApp, 100);
        }
    } else if (guestPid || guestListParam) {
        window.isGuestMode = true;
        if (guestListParam && !guestPid) {
            window.isGuestListMode = true;
        }
        if (loginScreen && appBody) {
            loginScreen.style.display = 'none';
            appBody.style.display = 'flex';
            setTimeout(initApp, 100);
        }
    } else {
        if (loginScreen && appBody) {
            loginScreen.style.display = 'flex';
            appBody.style.display = 'none';
        }
    }

    if (window.Capacitor && window.Capacitor.isNativePlatform()) {
        if (window.CapacitorFirebaseAuthentication) {
            window.CapacitorFirebaseAuthentication.addListener('authStateChange', (user) => {
                if (user && user.phoneNumber) {
                    var otpBox = document.getElementById('loginBoxOtp');
                    var regBox = document.getElementById('loginBoxRegister');
                    var inOtpFlow = Boolean(
                        window._otpFlowActive ||
                        (otpBox && otpBox.style.display !== 'none') ||
                        (regBox && regBox.style.display !== 'none')
                    );
                    if (inOtpFlow) return;
                    try { localStorage.setItem("dsUserToken", user.phoneNumber); } catch (e) { }
                    activeUser = user.phoneNumber;
                    if (loginScreen && appBody && loginScreen.style.display !== 'none') {
                        loginScreen.style.display = 'none';
                        appBody.style.display = 'flex';
                        initApp();
                    }
                }
            });

            window.CapacitorFirebaseAuthentication.addListener('phoneCodeSent', (event) => {
                var btn = document.getElementById('btnSendOtp');
                if (btn) btn.innerText = "SEND OTP";
                dsVerificationId = event.verificationId;
                if (window._otpAutoCompleted) return;
                document.getElementById('loginBoxPhone').style.display = 'none';
                document.getElementById('loginBoxOtp').style.display = 'block';
            });

            window.CapacitorFirebaseAuthentication.addListener('phoneVerificationCompleted', (result) => {
                const user = result && result.user;
                if (user) {
                    window._otpAutoCompleted = true;
                    window._otpFlowActive = true;

                    var btnSend = document.getElementById('btnSendOtp');
                    if (btnSend) btnSend.innerText = "SEND OTP";

                    var cleanInput = (document.getElementById('lPhone') ? document.getElementById('lPhone').value : '').trim().replace(/[\s\-\(\)]/g, '');
                    var countryCode = document.getElementById('lCountry') ? document.getElementById('lCountry').value.trim() : "+91";
                    var phoneStr = user.phoneNumber || (cleanInput.startsWith('+') ? cleanInput : countryCode + cleanInput.replace(/^0+/, ''));

                    var phoneBox = document.getElementById('loginBoxPhone');
                    var otpBox = document.getElementById('loginBoxOtp');
                    if (phoneBox) phoneBox.style.display = 'none';
                    if (otpBox) otpBox.style.display = 'block';

                    var otpEl = document.getElementById('lOtp');
                    if (otpEl) {
                        if (result.verificationCode) {
                            otpEl.type = 'number';
                            otpEl.value = result.verificationCode;
                        } else {
                            otpEl.type = 'text';
                            otpEl.value = '••••••';
                        }
                    }
                    var btnVerify = document.getElementById('btnVerifyOtp');
                    if (btnVerify) {
                        btnVerify.disabled = true;
                        btnVerify.innerText = "Verified ✓";
                    }
                    var errOtpEl = document.getElementById('lErrOtp');
                    if (errOtpEl) {
                        errOtpEl.style.color = '#15803d';
                        errOtpEl.innerText = "✅ OTP auto-filled! Proceeding...";
                    }

                    setTimeout(async function () {
                        try {
                            await handlePostOtpSuccess(phoneStr);
                        } catch (e) {
                            if (btnVerify) { btnVerify.disabled = false; btnVerify.innerText = "VERIFY"; }
                            if (errOtpEl) {
                                errOtpEl.style.color = 'red';
                                errOtpEl.innerText = "❌ " + (e && e.message ? e.message : "Verification error");
                            }
                        }
                    }, 1000);
                }
            });

            window.CapacitorFirebaseAuthentication.addListener('phoneVerificationFailed', (event) => {
                window._otpFlowActive = false;
                window._otpAutoCompleted = false;
                var errEl = document.getElementById('lErr');
                if (errEl) errEl.innerText = "❌ Verification Failed: " + event.message;
                var errElOtp = document.getElementById('lErrOtp');
                if (errElOtp) {
                    errElOtp.style.color = 'red';
                    errElOtp.innerText = "❌ " + event.message;
                }
                var btn = document.getElementById('btnSendOtp');
                if (btn) btn.innerText = "SEND OTP";
            });
        }
    }

    setupEditableFields();
    setupFsGestures();

    // 🚀 Initialize Capgo OTA Updater
    if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.CapacitorUpdater) {
        try { window.Capacitor.Plugins.CapacitorUpdater.notifyAppReady(); } catch (e) { }
        try { localStorage.removeItem("dsPendingOta"); } catch (e) { }
    }

    // Check for updates on ALL platforms (Native & Web) FIRST immediately on launch & throttled on resume
    window.checkForOTAUpdates = checkForOTAUpdates;
    window._otaCheckPromise = checkForOTAUpdates();
    window._lastOtaResumeCheck = Date.now();
    window.addEventListener('dsNativeAppResumed', function () {
        var now = Date.now();
        if (now - (window._lastOtaResumeCheck || 0) >= 120000) {
            window._lastOtaResumeCheck = now;
            if (typeof window.checkForOTAUpdates === 'function') window.checkForOTAUpdates(false);
        }
    });

    // Set Version Display
    setTimeout(async () => {
        let displayStr = "Web";
        if (window.Capacitor && window.Capacitor.Plugins.App) {
            try {
                let info = await window.Capacitor.Plugins.App.getInfo();
                displayStr = "App v" + info.version;
            } catch (e) { }
        }
        let otaVer = localStorage.getItem("dsOtaVersion") || "builtin";
        let verEl = document.getElementById("appVersionDisplay");
        if (verEl) verEl.innerText = displayStr + " (OTA: " + otaVer + ")";
    }, 1000);
});

async function checkForOTAUpdates(isManual) {
    if (typeof isManual !== 'boolean') isManual = false;
    try {
        var response = await fetch("https://durga-sarees.web.app/version.json?t=" + new Date().getTime());
        if (!response.ok) {
            if (isManual) alert("Update server unreachable or offline.");
            return;
        }
        var data = await response.json();
        var latestVersion = data.version;
        var updateUrl = data.url;

        // Controllable Play Store Update Prompt for existing/older APKs
        try {
            if (window.Capacitor && window.Capacitor.isNativePlatform() && window.Capacitor.Plugins && window.Capacitor.Plugins.App) {
                var playInfo = await window.Capacitor.Plugins.App.getInfo();
                var nativeBuild = parseInt(playInfo && playInfo.build, 10) || 0;
                if (nativeBuild > 0) {
                    try {
                        if (localStorage.getItem('dsLastNativeBuild') !== String(nativeBuild)) {
                            localStorage.removeItem('dsOtaVersion');
                            localStorage.setItem('dsLastNativeBuild', String(nativeBuild));
                        }
                    } catch (nbErr) { }
                }
                var targetBuild = parseInt(data.latestPlayVersionCode, 10) || 0;
                var isForced = Boolean(data.forcePlayUpdate === true);
                if (targetBuild > 0 && nativeBuild > 0 && nativeBuild < targetBuild && (nativeBuild < 17 || isForced)) {
                    var dismissedAt = 0;
                    var skippedBuild = 0;
                    try {
                        dismissedAt = parseInt(localStorage.getItem('ds_play_prompt_dismissed_at') || '0', 10) || 0;
                        skippedBuild = parseInt(localStorage.getItem('ds_play_prompt_skipped_build') || '0', 10) || 0;
                    } catch (e) { }
                    var cooldownElapsed = (Date.now() - dismissedAt) >= (7 * 24 * 60 * 60 * 1000);
                    if (isForced || (skippedBuild < targetBuild && cooldownElapsed)) {
                        var existingPlayM = document.getElementById('dsPlayUpdateModal');
                        if (!existingPlayM) {
                            var safeMsg = (typeof esc === 'function') ? esc(data.playUpdateMessage || "A new version of Durga Sarees is available on Google Play with faster performance and important fixes.") : "A new version of Durga Sarees is available on Google Play.";
                            var playModalHtml = `
                              <div id="dsPlayUpdateModal" style="position:fixed; inset:0; background:rgba(15,23,42,0.72); z-index:9999999; display:flex; align-items:center; justify-content:center; padding:18px;">
                                <div style="background:#fff; border-radius:14px; max-width:340px; width:100%; padding:18px; box-shadow:0 16px 40px rgba(0,0,0,0.3); text-align:center;">
                                  <div style="width:46px; height:46px; border-radius:12px; background:#fff1f2; color:#be185d; display:flex; align-items:center; justify-content:center; margin:0 auto 10px; font-size:20px;">
                                    <i class="fab fa-google-play"></i>
                                  </div>
                                  <div style="font-size:16px; font-weight:800; color:#0f172a; margin-bottom:6px;">App Update Available</div>
                                  <div style="font-size:12.5px; color:#475569; line-height:1.45; margin-bottom:16px;">${safeMsg}</div>
                                  <button type="button" onclick="(function(){ try{ window.open('https://play.google.com/store/apps/details?id=com.durgasarees.catalog','_blank'); }catch(e){ window.location.href='market://details?id=com.durgasarees.catalog'; } })()"
                                    style="width:100%; background:#be185d; color:#fff; border:none; padding:10px 14px; border-radius:8px; font-size:13px; font-weight:bold; cursor:pointer; margin-bottom:${isForced ? '0' : '8px'};">
                                    Update on Play Store
                                  </button>
                                  ${isForced ? '' : `<button type="button" onclick="(function(){ try{ localStorage.setItem('ds_play_prompt_dismissed_at', String(Date.now())); }catch(e){} var m=document.getElementById('dsPlayUpdateModal'); if(m) m.remove(); })()"
                                    style="width:100%; background:#f1f5f9; color:#475569; border:none; padding:9px 14px; border-radius:8px; font-size:12px; font-weight:600; cursor:pointer; margin-bottom:6px;">
                                    Later
                                  </button>
                                  <button type="button" onclick="(function(){ try{ localStorage.setItem('ds_play_prompt_skipped_build', '${targetBuild}'); }catch(e){} var m=document.getElementById('dsPlayUpdateModal'); if(m) m.remove(); })()"
                                    style="width:100%; background:transparent; color:#94a3b8; border:none; padding:6px 10px; font-size:11px; font-weight:600; cursor:pointer; text-decoration:underline;">
                                    Skip this version
                                  </button>`}
                                </div>
                              </div>`;
                            document.body.insertAdjacentHTML('beforeend', playModalHtml);
                        }
                    }
                }
            }
        } catch (playErr) { }

        var savedOtaVer = localStorage.getItem("dsOtaVersion");
        if (!savedOtaVer && !isManual) {
            var builtInVer = "";
            try {
                var localRes = await fetch("./version.json");
                if (localRes && localRes.ok) {
                    var localData = await localRes.json();
                    builtInVer = (localData && localData.version) ? String(localData.version) : "";
                }
            } catch (bvErr) { }
            if (builtInVer && latestVersion && String(builtInVer) === String(latestVersion)) {
                localStorage.setItem("dsOtaVersion", String(latestVersion));
                return;
            }
        }

        var currentVersion = savedOtaVer || "builtin";

        if (latestVersion && latestVersion !== currentVersion) {
            console.log("OTA update available:", latestVersion);
            var updaterPlugin = (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.CapacitorUpdater) || window.CapacitorUpdater;

            var toast = null;
            if (isManual) {
                // Show non-intrusive live updating pill ONLY for manual check
                toast = document.getElementById('dsOtaProgressToast');
                if (!toast) {
                    toast = document.createElement('div');
                    toast.id = 'dsOtaProgressToast';
                    toast.style.cssText = 'position:fixed; bottom:24px; left:50%; transform:translateX(-50%); background:#0f172a; color:#fff; padding:10px 18px; border-radius:30px; font-size:12px; font-weight:bold; z-index:999999; box-shadow:0 8px 24px rgba(0,0,0,0.4); display:flex; align-items:center; gap:8px;';
                    document.body.appendChild(toast);
                }
                toast.innerHTML = '<i class="fas fa-sync-alt fa-spin" style="color:#38bdf8;"></i> Updating app to ' + latestVersion + '...';
                toast.style.display = 'flex';
            }

            if (updaterPlugin && updateUrl && typeof updaterPlugin.download === 'function') {
                var versionData = await updaterPlugin.download({
                    url: updateUrl,
                    version: latestVersion
                });

                if (isManual) {
                    localStorage.setItem("dsOtaVersion", latestVersion);
                    localStorage.removeItem("dsPendingOta");
                    // Manual click: Live seamless in-place reload
                    if (versionData && typeof updaterPlugin.set === 'function') {
                        if (toast) toast.innerHTML = '<i class="fas fa-check-circle" style="color:#22c55e;"></i> Update installed! Reloading...';
                        setTimeout(async function () {
                            try {
                                await updaterPlugin.set(versionData);
                            } catch (setErr) {
                                window.location.reload();
                            }
                        }, 500);
                    } else {
                        window.location.reload();
                    }
                } else {
                    // Background silent check: stage for next startup, and show one-tap apply banner
                    if (versionData && typeof updaterPlugin.next === 'function') {
                        await updaterPlugin.next(versionData);
                    }
                    localStorage.setItem("dsOtaVersion", latestVersion);
                    localStorage.removeItem("dsPendingOta");
                    window._pendingOtaBundle = versionData;
                    var existingBanner = document.getElementById('dsOtaReadyBanner');
                    if (!existingBanner && document.body) {
                        var bDiv = document.createElement('div');
                        bDiv.id = 'dsOtaReadyBanner';
                        bDiv.style.cssText = 'position:fixed; bottom:56px; left:50%; transform:translateX(-50%); background:#0f172a; color:#fff; padding:8px 14px; border-radius:22px; font-size:11.5px; font-weight:700; z-index:99999; box-shadow:0 6px 20px rgba(0,0,0,0.3); display:flex; align-items:center; gap:8px; cursor:pointer; white-space:nowrap;';
                        bDiv.innerHTML = '<i class="fas fa-rocket" style="color:#38bdf8;"></i><span>App update ready — Tap to apply</span>';
                        bDiv.onclick = async function () {
                            bDiv.innerHTML = '<i class="fas fa-sync-alt fa-spin" style="color:#38bdf8;"></i><span>Applying update...</span>';
                            try {
                                if (window._pendingOtaBundle && typeof updaterPlugin.set === 'function') {
                                    await updaterPlugin.set(window._pendingOtaBundle);
                                } else {
                                    window.location.reload();
                                }
                            } catch (re) { window.location.reload(); }
                        };
                        document.body.appendChild(bDiv);
                    }
                }
            } else if (isManual) {
                localStorage.setItem("dsOtaVersion", latestVersion);
                window.location.reload();
            }
        } else {
            if (isManual) alert("✅ App is already up to date!\n\nVersion: " + currentVersion);
        }
    } catch (e) {
        console.log("OTA check skipped:", e.message);
        if (isManual) alert("Update check failed: " + (e.message || e));
    }
}
window.checkForOTAUpdates = checkForOTAUpdates;

var dsVerificationId = null;

async function sendOtp() {
    var phoneEl = document.getElementById('lPhone');
    var errEl = document.getElementById('lErr');
    if (!phoneEl) return;

    var phone = phoneEl.value.trim().replace(/[\s\-\(\)]/g, '');
    var countryCode = document.getElementById('lCountry') ? document.getElementById('lCountry').value.trim() : "+91";
    if (!phone) { if (errEl) errEl.innerText = "Enter phone number"; return; }

    if (!phone.startsWith('+')) {
        phone = countryCode + phone.replace(/^0+/, '');
    }

    var btn = document.getElementById('btnSendOtp');
    if (btn) btn.innerText = "Sending...";
    if (errEl) errEl.innerText = "";

    window._otpFlowActive = true;
    window._otpAutoCompleted = false;
    var otpEl = document.getElementById('lOtp');
    if (otpEl) { otpEl.type = 'number'; otpEl.value = ''; }
    var btnVerify = document.getElementById('btnVerifyOtp');
    if (btnVerify) { btnVerify.disabled = false; btnVerify.innerText = "VERIFY"; }
    var errOtpEl = document.getElementById('lErrOtp');
    if (errOtpEl) { errOtpEl.style.color = 'red'; errOtpEl.innerText = ""; }

    async function attemptSignIn(retriesLeft) {
        try {
            if (window.Capacitor && window.Capacitor.isNativePlatform()) {
                if (!window.CapacitorFirebaseAuthentication) throw new Error("Firebase Auth Plugin missing");
                await window.CapacitorFirebaseAuthentication.signInWithPhoneNumber({
                    phoneNumber: phone
                });
                // Note: The UI will transition to the OTP screen when the 'phoneCodeSent' event fires
            } else {
                // Web fallback
                if (typeof firebase === 'undefined') throw new Error("Firebase Web SDK missing");
                webConfirmationResult = await firebase.auth().signInWithPhoneNumber(phone, window.recaptchaVerifier);
                document.getElementById('loginBoxPhone').style.display = 'none';
                document.getElementById('loginBoxOtp').style.display = 'block';
                if (btn) btn.innerText = "SEND OTP";
            }
        } catch (err) {
            let errMsg = (err.message || "").toLowerCase();
            let isPlayError = errMsg.includes("google play") || errMsg.includes("internal error") || errMsg.includes("reinstalling");

            if (isPlayError && retriesLeft > 0) {
                console.log("Caught Play Integrity error. Retrying in 2.5s...", err);
                if (errEl) errEl.innerText = "Initializing secure connection... Please wait.";
                await new Promise(resolve => setTimeout(resolve, 2500));
                return attemptSignIn(retriesLeft - 1);
            } else {
                throw err;
            }
        }
    }

    try {
        await attemptSignIn(2); // Allow up to 2 retries (total ~5 seconds) for Play Services to initialize
    } catch (err) {
        if (errEl) errEl.innerText = "❌ " + (err.message || "Failed to send OTP");
        if (btn) btn.innerText = "SEND OTP";
    }
}

async function handlePostOtpSuccess(phoneStr) {
    // Invalidate cached token so we get fresh token for newly verified user
    _cachedIdToken = null;
    _cachedIdTokenExp = 0;

    window.pendingUserPhone = phoneStr;
    try { localStorage.setItem("dsUserPhone", phoneStr); } catch (e) { }

    var userDoc = await checkUserInFirestore(phoneStr);
    if (userDoc && userDoc.fields) {
        var f = userDoc.fields;
        var existingProfile = {
            name: f.name ? f.name.stringValue : "",
            firm: f.firm ? f.firm.stringValue : "",
            station: f.station ? f.station.stringValue : "",
            state: f.state ? f.state.stringValue : "",
            phone: phoneStr,
            role: f.role ? f.role.stringValue : "customer",
            linkedAccount: f.linkedAccount ? f.linkedAccount.stringValue : "",
            linkedAccountName: f.linkedAccountName ? f.linkedAccountName.stringValue : "",
            pricingTier: f.pricingTier ? f.pricingTier.stringValue : "retail",
            approvalStatus: f.approvalStatus ? f.approvalStatus.stringValue : "pending",
            isApproved: Boolean(f.isApproved && f.isApproved.booleanValue === true),
            approvedByAdmin: f.approvedByAdmin ? f.approvedByAdmin.stringValue : "",
            approvedAt: f.approvedAt ? f.approvedAt.timestampValue : ""
        };
        if (f.matchedAccountsJson && f.matchedAccountsJson.stringValue) {
            try { existingProfile.matchedAccounts = JSON.parse(f.matchedAccountsJson.stringValue); } catch (e) { }
        }
        localStorage.setItem("dsCustomerDetails", JSON.stringify(existingProfile));
        completeLogin(phoneStr);
    } else {
        // Not in Firestore yet: Search our ERP database for Customer or Agent accounts!
        var matches = await window.findAccountsByPhone(phoneStr);
        if (matches && matches.length > 0) {
            // Number recognized! Skip registration form and auto-link
            await window.autoLinkUserAccount(phoneStr, matches);
            completeLogin(phoneStr);
        } else {
            // New unknown visitor: show registration form
            var phoneBox = document.getElementById('loginBoxPhone');
            var otpBox = document.getElementById('loginBoxOtp');
            var regBox = document.getElementById('loginBoxRegister');
            if (phoneBox) phoneBox.style.display = 'none';
            if (otpBox) otpBox.style.display = 'none';
            if (regBox) regBox.style.display = 'block';
        }
    }
}

async function verifyOtp() {
    var otpEl = document.getElementById('lOtp');
    var errEl = document.getElementById('lErrOtp');
    if (!otpEl) return;

    var code = otpEl.value.trim();
    if (!code) {
        if (errEl) { errEl.style.color = 'red'; errEl.innerText = "Enter OTP code"; }
        return;
    }

    var btn = document.getElementById('btnVerifyOtp');
    if (btn) btn.innerText = "Verifying...";
    if (errEl) { errEl.style.color = 'red'; errEl.innerText = ""; }

    try {
        window._otpFlowActive = true;
        let phoneStr = "";
        if (window.Capacitor && window.Capacitor.isNativePlatform()) {
            await window.CapacitorFirebaseAuthentication.confirmVerificationCode({
                verificationId: dsVerificationId,
                verificationCode: code
            });
        } else {
            // Web fallback
            if (!webConfirmationResult) throw new Error("No OTP requested");
            await webConfirmationResult.confirm(code);
        }

        var inputPhone = document.getElementById('lPhone').value.trim();
        var countryCode = document.getElementById('lCountry') ? document.getElementById('lCountry').value.trim() : "+91";

        if (typeof firebase !== 'undefined' && firebase.auth && firebase.auth().currentUser && firebase.auth().currentUser.phoneNumber) {
            phoneStr = firebase.auth().currentUser.phoneNumber;
        } else {
            var cleanInput = inputPhone.replace(/[\s\-\(\)]/g, '');
            phoneStr = cleanInput.startsWith('+') ? cleanInput : countryCode + cleanInput.replace(/^0+/, '');
        }

        await handlePostOtpSuccess(phoneStr);
    } catch (err) {
        if (errEl) { errEl.style.color = 'red'; errEl.innerText = "❌ Invalid OTP or Error: " + (err.message || ""); }
        if (btn) { btn.disabled = false; btn.innerText = "VERIFY"; }
    }
}

async function checkUserInFirestore(phone) {
    try {
        var token = await getCachedAuthToken(true);
        var headers = {};
        if (token) headers['Authorization'] = 'Bearer ' + token;

        var baseUsersUrl = "https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/Users/";
        var cleanPhone = (phone || '').trim().replace(/[\s\-\(\)]/g, '');
        var p10 = cleanPhone.replace(/\D/g, '').slice(-10);
        var variants = [];
        [cleanPhone, p10.length === 10 ? ('+91' + p10) : '', p10.length === 10 ? p10 : ''].forEach(function (v) {
            if (v && variants.indexOf(v) === -1) variants.push(v);
        });

        for (var vi = 0; vi < variants.length; vi++) {
            try {
                var getRes = await fetch(baseUsersUrl + encodeURIComponent(variants[vi]), { headers: headers });
                if (getRes && getRes.ok) {
                    var docObj = await getRes.json();
                    if (docObj && docObj.fields) return docObj;
                }
            } catch (e) { }
        }

        async function doQuery(p) {
            var query = {
                structuredQuery: {
                    from: [{ collectionId: "Users" }],
                    where: {
                        fieldFilter: { field: { fieldPath: "phone" }, op: "EQUAL", value: { stringValue: p } }
                    },
                    limit: 1
                }
            };
            var res = await fetch("https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents:runQuery", {
                method: "POST", headers: headers, body: JSON.stringify(query)
            });
            var data = res && res.ok ? await res.json() : null;
            if (data && data.length > 0 && data[0].document) return data[0].document;
            return null;
        }

        if (window.isSuperAdmin || window.isAdmin || window.isStaff) {
            for (var qi = 0; qi < variants.length; qi++) {
                var foundDoc = await doQuery(variants[qi]);
                if (foundDoc) return foundDoc;
            }
        }
        return null;
    } catch (e) {
        console.error(e);
        return null;
    }
}

// 🛡️ Standard Account Role Identifier: strictly determines if an account is an Agent
window.isAgentAccount = function (acc) {
    if (!acc) return false;
    if (acc.role === 'agent' || acc.isAgent === true || acc.atype === '12') return true;
    var c = String(acc.c || acc.code || acc.accountCode || acc.linkedAccount || '').trim().toUpperCase();
    if (c.startsWith('AG')) return true;
    return false;
};

// 🔍 Find matching customer or agent accounts by phone from Cloud PhoneDirectory
window.findAccountsByPhone = async function (phoneStr) {
    if (!phoneStr) return [];
    var clean10 = String(phoneStr).replace(/\D/g, '');
    if (clean10.length >= 10) clean10 = clean10.slice(-10);
    if (!clean10) return [];

    try {
        var token = await getCachedAuthToken(false);
        var headers = { 'Content-Type': 'application/json' };
        if (token) headers['Authorization'] = 'Bearer ' + token;

        var url = "https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/PhoneDirectory/" + clean10;
        var res = await (window.fetchWithRetry ? window.fetchWithRetry(url, { headers: headers }, 1) : fetch(url, { headers: headers }));
        if (res && res.ok) {
            var doc = await res.json();
            if (doc && doc.fields && doc.fields.matchedAccounts && doc.fields.matchedAccounts.arrayValue && doc.fields.matchedAccounts.arrayValue.values) {
                var rawMatches = doc.fields.matchedAccounts.arrayValue.values;
                var matches = rawMatches.map(m => {
                    var f = (m.mapValue && m.mapValue.fields) ? m.mapValue.fields : {};
                    var aRole = (f.role && f.role.stringValue) ? f.role.stringValue : 'customer';
                    return {
                        code: f.code ? f.code.stringValue : '',
                        name: f.name ? f.name.stringValue : '',
                        station: f.station ? f.station.stringValue : '',
                        state: f.state ? f.state.stringValue : '',
                        agent: f.agent ? f.agent.stringValue : '',
                        transport: f.transport ? f.transport.stringValue : '',
                        gst: f.gst ? f.gst.stringValue : '',
                        totalDebit: f.totalDebit ? Number(f.totalDebit.integerValue || f.totalDebit.doubleValue || 0) : (f.totDr ? Number(f.totDr.integerValue || f.totDr.doubleValue || 0) : 0),
                        totalSales: f.totalSales ? Number(f.totalSales.integerValue || f.totalSales.doubleValue || 0) : (f.totalDebit ? Number(f.totalDebit.integerValue || f.totalDebit.doubleValue || 0) : 0),
                        role: aRole,
                        isAgent: aRole === 'agent' || (f.code && f.code.stringValue && f.code.stringValue.startsWith('AG'))
                    };
                });
                // If there are multiple accounts with same number in agent and customer, treat it strictly as an agent account
                var hasAgent = matches.some(m => window.isAgentAccount(m));
                if (hasAgent) {
                    matches = matches.filter(m => window.isAgentAccount(m));
                }
                return matches;
            }
        }
    } catch (err) {
        console.warn("Cloud PhoneDirectory lookup error:", err);
    }

    return [];
};

// 🔗 Auto-link user to matched ERP account & create Firestore record with pending approval
window.autoLinkUserAccount = async function (phoneStr, matchedAccounts) {
    if (!phoneStr || !matchedAccounts || matchedAccounts.length === 0) return;
    var hasAgent = matchedAccounts.some(m => window.isAgentAccount(m));
    if (hasAgent) {
        matchedAccounts = matchedAccounts.filter(m => window.isAgentAccount(m));
    }
    var primary = matchedAccounts[0];
    var isAgent = hasAgent || primary.role === 'agent' || !!primary.isAgent;

    var userProfile = {
        name: primary.name,
        firm: primary.code || primary.name,
        station: primary.station || '',
        state: primary.state || '',
        agent: primary.agent || '',
        transport: primary.transport || '',
        gst: primary.gst || '',
        address: primary.address || '',
        phone: phoneStr,
        accountCode: primary.code,
        linkedAccount: primary.code,
        linkedAccountName: primary.name,
        role: isAgent ? 'agent' : 'customer',
        approvalStatus: 'pending',
        isApproved: false,
        autoLinkedFromERP: true,
        matchedAccounts: matchedAccounts
    };

    try { localStorage.setItem("dsCustomerDetails", JSON.stringify(userProfile)); } catch (e) { }

    try {
        var token = await getCachedAuthToken(true);
        var headers = { 'Content-Type': 'application/json' };
        if (token) headers['Authorization'] = 'Bearer ' + token;

        var cleanDocId = phoneStr.replace(/[\s\-\(\)]/g, '');
        var doc = {
            fields: {
                name: { stringValue: userProfile.name },
                firm: { stringValue: userProfile.firm },
                station: { stringValue: userProfile.station },
                state: { stringValue: userProfile.state },
                phone: { stringValue: phoneStr },
                role: { stringValue: userProfile.role },
                accountCode: { stringValue: userProfile.accountCode },
                linkedAccount: { stringValue: userProfile.linkedAccount },
                linkedAccountName: { stringValue: userProfile.linkedAccountName },
                approvalStatus: { stringValue: 'pending' },
                isApproved: { booleanValue: false },
                autoLinkedFromERP: { booleanValue: true },
                matchedAccountsJson: { stringValue: JSON.stringify(matchedAccounts) },
                createdAt: { timestampValue: new Date().toISOString() }
            }
        };
        if (userProfile.agent) doc.fields.agent = { stringValue: userProfile.agent };
        if (userProfile.transport) doc.fields.transport = { stringValue: userProfile.transport };
        if (userProfile.gst) doc.fields.gst = { stringValue: userProfile.gst };

        await fetch("https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/Users?documentId=" + encodeURIComponent(cleanDocId), {
            method: "POST",
            headers: headers,
            body: JSON.stringify(doc)
        });
    } catch (err) {
        console.warn("Firestore auto-link user write skipped:", err);
    }
};

window.initStateAutocomplete = function () {
    var inp = document.getElementById('rState');
    var box = document.getElementById('rStateSuggestions');
    if (!inp || !box || inp.dataset.acWired) return;
    inp.dataset.acWired = '1';

    var dl = document.getElementById('stateList');
    var states = dl ? Array.from(dl.querySelectorAll('option')).map(function (o) { return o.value; }).filter(Boolean) : [];
    var aliases = {
        ap: 'Andhra Pradesh', ar: 'Arunachal Pradesh', as: 'Assam', br: 'Bihar', cg: 'Chhattisgarh',
        ga: 'Goa', gj: 'Gujarat', guj: 'Gujarat', hr: 'Haryana', hp: 'Himachal Pradesh',
        jh: 'Jharkhand', jk: 'Jammu and Kashmir', ka: 'Karnataka', kl: 'Kerala',
        mp: 'Madhya Pradesh', mh: 'Maharashtra', mn: 'Manipur', ml: 'Meghalaya', mz: 'Mizoram',
        nl: 'Nagaland', od: 'Odisha', or: 'Odisha', pb: 'Punjab', rj: 'Rajasthan',
        sk: 'Sikkim', tn: 'Tamil Nadu', tg: 'Telangana', ts: 'Telangana', tr: 'Tripura',
        up: 'Uttar Pradesh', uk: 'Uttarakhand', wb: 'West Bengal', dl: 'Delhi', py: 'Puducherry', ch: 'Chandigarh'
    };

    function findMatches(raw) {
        var q = String(raw || '').trim().toLowerCase();
        if (!q) return states.slice();
        if (aliases[q]) return [aliases[q]];
        var starts = [];
        var contains = [];
        states.forEach(function (st) {
            var sl = st.toLowerCase();
            if (sl.indexOf(q) === 0) starts.push(st);
            else if (sl.indexOf(q) !== -1) contains.push(st);
        });
        return starts.concat(contains);
    }

    function pickState(val) {
        inp.value = val;
        inp.classList.remove('error');
        inp.placeholder = 'State *';
        box.style.display = 'none';
    }

    function renderSuggestions(list) {
        if (!list.length) { box.style.display = 'none'; return; }
        box.innerHTML = '';
        list.forEach(function (st) {
            var row = document.createElement('div');
            row.textContent = st;
            row.style.cssText = 'padding:9px 12px; font-size:13px; color:#1e293b; cursor:pointer; border-bottom:1px solid #f1f5f9;';
            row.onmousedown = function (ev) { ev.preventDefault(); pickState(st); };
            row.onclick = function () { pickState(st); };
            box.appendChild(row);
        });
        box.style.display = 'block';
    }

    inp.addEventListener('input', function (ev) {
        var raw = inp.value;
        var q = String(raw || '').trim().toLowerCase();
        var isDeleting = ev && ev.inputType && ev.inputType.indexOf('delete') === 0;
        var matches = findMatches(raw);
        if (!isDeleting && q.length >= 2) {
            if (aliases[q]) { pickState(aliases[q]); return; }
            if (matches.length === 1) { pickState(matches[0]); return; }
            var exact = states.find(function (s) { return s.toLowerCase() === q; });
            if (exact) { pickState(exact); return; }
        }
        renderSuggestions(matches);
    });

    inp.addEventListener('focus', function () {
        renderSuggestions(findMatches(inp.value));
    });

    inp.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter' && box.style.display !== 'none') {
            var matches = findMatches(inp.value);
            if (matches.length > 0) {
                ev.preventDefault();
                pickState(matches[0]);
            }
        }
    });

    inp.addEventListener('blur', function () {
        setTimeout(function () {
            var matches = findMatches(inp.value);
            var q = String(inp.value || '').trim().toLowerCase();
            if (aliases[q]) pickState(aliases[q]);
            else if (matches.length === 1 && q.length >= 2) pickState(matches[0]);
            else {
                var exact = states.find(function (s) { return s.toLowerCase() === q; });
                if (exact) pickState(exact);
            }
            box.style.display = 'none';
        }, 160);
    });
};
window.initStateAutocomplete();

async function saveProfile() {
    var nameEl = document.getElementById('rName');
    var stationEl = document.getElementById('rStation');
    var stateEl = document.getElementById('rState');
    var firm = document.getElementById('rFirm') ? document.getElementById('rFirm').value.trim() : "";
    var err = document.getElementById('rErr');

    var name = nameEl ? nameEl.value.trim() : "";
    var station = stationEl ? stationEl.value.trim() : "";
    var state = stateEl ? stateEl.value.trim() : "";
    var stateListDl = document.getElementById('stateList');
    if (state && stateListDl) {
        var matchedStateOpt = Array.from(stateListDl.querySelectorAll('option')).find(function (o) {
            return o.value && o.value.toLowerCase() === state.toLowerCase();
        });
        if (matchedStateOpt) state = matchedStateOpt.value;
    }

    var hasErr = false;

    if (!name) {
        if (nameEl) {
            nameEl.classList.add("error");
            nameEl.placeholder = "Name is Required *";
        }
        hasErr = true;
    } else if (nameEl) {
        nameEl.classList.remove("error");
        nameEl.placeholder = "Name *";
    }

    if (!station) {
        if (stationEl) {
            stationEl.classList.add("error");
            stationEl.placeholder = "Station is Required *";
        }
        hasErr = true;
    } else if (stationEl) {
        stationEl.classList.remove("error");
        stationEl.placeholder = "Station *";
    }

    if (!state) {
        if (stateEl) {
            stateEl.classList.add("error");
            stateEl.placeholder = "State is Required *";
        }
        hasErr = true;
    } else if (stateEl) {
        stateEl.classList.remove("error");
        stateEl.placeholder = "State *";
    }

    if (hasErr) {
        if (err) err.innerText = "";
        return;
    }

    // Determine the exact phone number matching Firebase Auth token
    var phone = "";
    if (typeof firebase !== 'undefined' && firebase.auth && firebase.auth().currentUser && firebase.auth().currentUser.phoneNumber) {
        phone = firebase.auth().currentUser.phoneNumber;
    }
    if (!phone && window.pendingUserPhone) {
        phone = window.pendingUserPhone;
    }
    if (!phone && window.dsCustomerDetails && window.dsCustomerDetails.phone) {
        phone = window.dsCustomerDetails.phone;
    }
    if (!phone) {
        phone = localStorage.getItem("dsUserPhone") || localStorage.getItem("dsUserToken") || "";
    }

    // Clean and normalize phone to strict E.164 (+91XXXXXXXXXX)
    phone = (phone || "").trim().replace(/[\s\-\(\)]/g, "");
    if (phone && !phone.startsWith('+')) {
        var countryCode = document.getElementById('lCountry') ? document.getElementById('lCountry').value.trim() : "+91";
        phone = countryCode + phone.replace(/^0+/, '');
    }

    if (!phone) {
        if (err) err.innerText = "Error: Phone number is missing. Please login again.";
        return;
    }

    var doc = {
        fields: {
            name: { stringValue: name },
            firm: { stringValue: firm },
            station: { stringValue: station },
            state: { stringValue: state },
            phone: { stringValue: phone },
            createdAt: { timestampValue: new Date().toISOString() }
        }
    };

    var btnSave = document.getElementById('btnSaveProfile');
    if (btnSave) btnSave.innerText = "Saving...";
    if (err) err.innerText = "";

    try {
        var token = await getCachedAuthToken(true);
        var headers = { 'Content-Type': 'application/json' };
        if (token) {
            headers['Authorization'] = 'Bearer ' + token;
        }

        var res = await window.fetchWithRetry("https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/Users/" + encodeURIComponent(phone) + "?updateMask.fieldPaths=name&updateMask.fieldPaths=firm&updateMask.fieldPaths=station&updateMask.fieldPaths=state&updateMask.fieldPaths=phone&updateMask.fieldPaths=createdAt", {
            method: "PATCH",
            headers: headers,
            body: JSON.stringify(doc)
        });

        if (res.ok) {
            var data = await res.json();
            var userProfile = {
                name: name,
                firm: firm,
                station: station,
                state: state,
                phone: phone,
                docId: data.name ? decodeURIComponent(data.name.split('/').pop()) : phone
            };
            try { localStorage.setItem("dsCustomerDetails", JSON.stringify(userProfile)); } catch (e) { }
            completeLogin(phone);
        } else {
            var errData = await res.json();
            console.error("Profile Save Error:", errData);

            // Try Firebase Web SDK fallback
            if (typeof firebase !== 'undefined' && firebase.firestore && firebase.auth && firebase.auth().currentUser) {
                try {
                    await firebase.firestore().collection('Users').doc(phone).set({
                        name: name,
                        firm: firm,
                        station: station,
                        state: state,
                        phone: phone,
                        createdAt: firebase.firestore.FieldValue.serverTimestamp()
                    }, { merge: true });
                    var userProfile = {
                        name: name,
                        firm: firm,
                        station: station,
                        state: state,
                        phone: phone,
                        docId: phone
                    };
                    try { localStorage.setItem("dsCustomerDetails", JSON.stringify(userProfile)); } catch (e) { }
                    completeLogin(phone);
                    return;
                } catch (fsErr) {
                    console.error("Firebase SDK fallback error:", fsErr);
                }
            }

            var errMsg = (errData && errData.error && errData.error.message) ? errData.error.message : "Permission denied or failed to save";
            if (err) err.innerText = "Error saving profile: " + errMsg;
            if (btnSave) btnSave.innerText = "SAVE & CONTINUE";
        }
    } catch (e) {
        // Try Firebase Web SDK fallback on network / fetch error
        if (typeof firebase !== 'undefined' && firebase.firestore && firebase.auth && firebase.auth().currentUser) {
            try {
                await firebase.firestore().collection('Users').doc(phone).set({
                    name: name,
                    firm: firm,
                    station: station,
                    state: state,
                    phone: phone,
                    createdAt: firebase.firestore.FieldValue.serverTimestamp()
                }, { merge: true });
                var userProfile = {
                    name: name,
                    firm: firm,
                    station: station,
                    state: state,
                    phone: phone,
                    docId: phone
                };
                try { localStorage.setItem("dsCustomerDetails", JSON.stringify(userProfile)); } catch (e) { }
                completeLogin(phone);
                return;
            } catch (fsErr) {
                console.error("Firebase SDK fallback error:", fsErr);
            }
        }
        if (err) err.innerText = "Network error: " + e.message;
        if (btnSave) btnSave.innerText = "SAVE & CONTINUE";
    }
}

window.hasCRMAccess = function () {
    return Boolean(window.isSuperAdmin || window.isAdmin || window.isStaff || (typeof isAdmin !== 'undefined' && isAdmin));
};

window.syncAdminEditableFields = function () {
    var canEdit = Boolean(window.isSuperAdmin && window.isAdminMode);
    var priceBot = document.getElementById('dtPriceBot');
    var packBot = document.getElementById('dtPackBot');
    if (priceBot) {
        priceBot.setAttribute('contenteditable', canEdit ? 'true' : 'false');
        priceBot.style.pointerEvents = canEdit ? 'auto' : 'none';
    }
    if (packBot) {
        packBot.setAttribute('contenteditable', canEdit ? 'true' : 'false');
        packBot.style.pointerEvents = canEdit ? 'auto' : 'none';
    }
};

window.syncAdminUI = function () {
    try {
        var hasCRM = window.hasCRMAccess();
        var showAdminUI = Boolean((window.isSuperAdmin || window.isAdmin) && window.isAdminMode);

        if (document.getElementById('btnTopCustomerHub')) {
            document.getElementById('btnTopCustomerHub').style.display = 'none';
        }
        if (document.getElementById('fabTeamCrm')) {
            document.getElementById('fabTeamCrm').style.display = hasCRM ? 'flex' : 'none';
        }
        if (document.getElementById('fabTeamErp')) {
            document.getElementById('fabTeamErp').style.display = hasCRM ? 'flex' : 'none';
        }
        if (hasCRM && typeof window.initTeamRealtimeBridge === 'function') {
            window.initTeamRealtimeBridge();
        } else if (!hasCRM && typeof window.teardownTeamRealtimeBridge === 'function') {
            window.teardownTeamRealtimeBridge();
        }
        if (document.getElementById('menuCustomerHub')) {
            document.getElementById('menuCustomerHub').style.display = hasCRM ? 'flex' : 'none';
        }
        if (document.getElementById('menuCustomerDirectory')) {
            document.getElementById('menuCustomerDirectory').style.display = hasCRM ? 'flex' : 'none';
        }
        if (document.getElementById('menuCRMHub')) {
            document.getElementById('menuCRMHub').style.display = hasCRM ? 'flex' : 'none';
        }
        if (document.getElementById('btnTopCRMHub')) {
            document.getElementById('btnTopCRMHub').style.display = hasCRM ? 'inline-block' : 'none';
        }
        if (document.getElementById('menuIncomingLookup')) {
            document.getElementById('menuIncomingLookup').style.display = hasCRM ? 'flex' : 'none';
        }
        if (document.getElementById('btnTopIncomingLookup')) {
            document.getElementById('btnTopIncomingLookup').style.display = hasCRM ? 'inline-block' : 'none';
        }
        var canSeeLiveCust = Boolean(window.isSuperAdmin || window.isAdmin);
        if (document.getElementById('menuLiveAdmin')) {
            document.getElementById('menuLiveAdmin').style.display = canSeeLiveCust ? 'flex' : 'none';
        }
        if (document.getElementById('btnTopLiveAdmin')) {
            document.getElementById('btnTopLiveAdmin').style.display = canSeeLiveCust ? 'inline-block' : 'none';
        }
        if (document.getElementById('liveCustomersBtn')) {
            document.getElementById('liveCustomersBtn').style.display = canSeeLiveCust ? 'inline-block' : 'none';
        }
        if (document.getElementById('menuPricingTier')) {
            document.getElementById('menuPricingTier').style.display = hasCRM ? 'flex' : 'none';
        }
        if (document.getElementById('superAdminPricingSelect')) {
            document.getElementById('superAdminPricingSelect').value = window.activePricingTier || 'retail';
        }
        if (document.getElementById('menuSyncReport')) {
            document.getElementById('menuSyncReport').style.display = hasCRM ? 'flex' : 'none';
        }
        if (document.getElementById('menuManageSections')) {
            document.getElementById('menuManageSections').style.display = showAdminUI ? 'flex' : 'none';
        }
        var printStickerBtn = document.getElementById('adminPrintStickerBtn');
        if (printStickerBtn) {
            printStickerBtn.style.display = (window.isSuperAdmin || window.isAdmin) ? 'block' : 'none';
        }
        var row11zaToggle = document.getElementById('superAdmin11zaToggleRow');
        if (row11zaToggle) {
            row11zaToggle.style.display = window.isSuperAdmin ? 'block' : 'none';
            if (!window.isSuperAdmin) window._use11zaShare = false;
        }
        if (typeof window.syncShareModalUI === 'function') window.syncShareModalUI();
        var fabAdd = document.getElementById('fabAddProduct');
        if (fabAdd) {
            fabAdd.style.display = showAdminUI ? 'flex' : 'none';
        }
        var scorecardTabBtn = document.getElementById('crmTabBtnScorecard');
        if (scorecardTabBtn) {
            scorecardTabBtn.style.display = window.isSuperAdmin ? 'inline-block' : 'none';
        }
        if (document.getElementById('btnCheckLiveUpdate')) {
            document.getElementById('btnCheckLiveUpdate').style.display = window.isSuperAdmin ? 'inline-flex' : 'none';
        }
        if (document.getElementById('btnToggleCallPopup')) {
            if (typeof window.updateCallPopupToggleUI === 'function') window.updateCallPopupToggleUI();
        }

        // Customer / Agent Self-Service: "📊 My Reports"
        var myCd = {};
        try { myCd = JSON.parse(localStorage.getItem('dsCustomerDetails') || '{}'); } catch (e) { }
        var hasApprovedLinkedAcc = Boolean((myCd.linkedAccount || (myCd.matchedAccounts && myCd.matchedAccounts.length > 0)) && (myCd.isApproved === true || myCd.approvalStatus === 'approved'));
        var isSelfServiceUser = !window.isAdminMode && !window.isSuperAdmin && !window.isAdmin && !window.isStaff;

        if (document.getElementById('btnTopMyReports')) {
            document.getElementById('btnTopMyReports').style.display = (isSelfServiceUser && hasApprovedLinkedAcc) ? 'inline-block' : 'none';
        }
        if (document.getElementById('menuMyReports')) {
            document.getElementById('menuMyReports').style.display = (isSelfServiceUser && hasApprovedLinkedAcc) ? 'flex' : 'none';
        }
        if (typeof window.updateOrderOnBehalfBanner === 'function') {
            window.updateOrderOnBehalfBanner();
        }
        if (typeof window.updateCustomerPricingUI === 'function') {
            window.updateCustomerPricingUI();
        }
        if ((window.isSuperAdmin || window.isAdmin) && window.pendingSharedImages && window.pendingSharedImages.length > 0 && typeof window.openShareTargetRouterModal === 'function') {
            var custShareEl = document.getElementById('customerShareModal');
            if (custShareEl && custShareEl.style.display === 'flex') {
                custShareEl.style.display = 'none';
                window.openShareTargetRouterModal(window.pendingSharedImages);
            }
        }
        window.syncAdminEditableFields();
    } catch (e) {
        console.warn("syncAdminUI error:", e);
    }
};

window.loadTeamModulesIfAuthorized = function () {
    if (!window.isSuperAdmin && !window.isAdmin && !window.isStaff) return Promise.resolve(false);
    if (window._teamModulesLoaded) return Promise.resolve(true);
    if (window._teamModulesPromise) return window._teamModulesPromise;
    var urls = [
        './live_admin.js?v=51',
        './admin_catalog.js?v=45',
        './crm_contacts.js?v=119',
        './whatsapp_inbox.js?v=17',
        './sticker_editor.js?v=12'
    ];
    window._teamModulesPromise = Promise.all(urls.map(function (src) {
        return new Promise(function (resolve) {
            var existing = document.querySelector('script[data-team-src="' + src + '"]');
            if (existing) {
                if (existing.dataset.loaded === '1') { resolve(true); return; }
                existing.parentNode && existing.parentNode.removeChild(existing);
            }
            var s = document.createElement('script');
            s.src = src;
            s.async = false;
            s.setAttribute('data-team-src', src);
            s.onload = function () { s.dataset.loaded = '1'; resolve(true); };
            s.onerror = function () { if (s.parentNode) s.parentNode.removeChild(s); resolve(false); };
            document.head.appendChild(s);
        });
    })).then(function (results) {
        var allOk = Array.isArray(results) && results.length > 0 && results.every(function (ok) { return ok === true; });
        if (!allOk) {
            window._teamModulesLoaded = false;
            window._teamModulesPromise = null;
            return false;
        }
        window._teamModulesLoaded = true;
        try {
            if ((window.isSuperAdmin || window.isAdmin) && typeof window.initSuperAdminLiveSurfingMonitor === 'function') {
                window.initSuperAdminLiveSurfingMonitor();
            }
            if (window.hasCRMAccess && window.hasCRMAccess()) {
                if (typeof window.initTeamRealtimeBridge === 'function') window.initTeamRealtimeBridge();
                if (typeof window.refreshTeamPendingBadge === 'function') window.refreshTeamPendingBadge();
                if (typeof window.syncAdminUI === 'function') window.syncAdminUI();
            }
            if ((window.isSuperAdmin || (window.hasCRMAccess && window.hasCRMAccess())) && window.Capacitor && window.Capacitor.isNativePlatform()) {
                if (typeof window.syncCallerDirectoryToNative === 'function') window.syncCallerDirectoryToNative();
                if (window.isSuperAdmin && typeof window.syncCrmFollowUpWidget === 'function') setTimeout(function () { window.syncCrmFollowUpWidget(); }, 1000);
                if (window.isSuperAdmin && typeof window.checkPendingNativeCrmTarget === 'function') setTimeout(function () { window.checkPendingNativeCrmTarget(); }, 400);
                if (typeof window.checkLiveCallOnResume === 'function') setTimeout(function () { window.checkLiveCallOnResume(); }, 500);
                if (window.isSuperAdmin && typeof window.checkSuperAdminContactsStartup === 'function' && !window._contactsBadgeCheckedThisSession) {
                    window._contactsBadgeCheckedThisSession = true;
                    setTimeout(function () { window.checkSuperAdminContactsStartup(true); }, 1500);
                }
                if (window.Capacitor.Plugins && window.Capacitor.Plugins.CallMonitor && typeof window.Capacitor.Plugins.CallMonitor.checkCallerIdRole === 'function') {
                    window.Capacitor.Plugins.CallMonitor.checkCallerIdRole().then(function (st) {
                        if (st) window._callPopupRoleStatus = st;
                        var permsOk = (typeof window.areCallPopupPermissionsReady === 'function') ? window.areCallPopupPermissionsReady(st) : Boolean(st && st.held && st.notificationListenerEnabled && st.notificationsGranted !== false);
                        var banner = document.getElementById('enableCallPopupBanner');
                        if (banner) banner.style.display = !permsOk ? 'flex' : 'none';
                        if (typeof window.updateCallPopupToggleUI === 'function') window.updateCallPopupToggleUI(true);
                    }).catch(function () { });
                }
            }
        } catch (e) { }
        return true;
    }).catch(function () {
        window._teamModulesPromise = null;
        return false;
    });
    return window._teamModulesPromise;
};

// Lightweight customer-only product spec viewer (overridden when admin_catalog.js lazy-loads for verified team)
if (typeof window.openProductDetailsModal !== 'function') {
    window.openProductDetailsModal = function (pid, event) {
        if (event) event.stopPropagation();
        var p = (window.allProducts || []).find(function (x) { return x.id === pid; });
        if (!p) return;
        var cv = document.getElementById('pdCustomerView');
        var av = document.getElementById('pdAdminView');
        if (av) av.style.display = 'none';
        if (cv) {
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
            var html = '';
            fields.forEach(function (fld) {
                if (fld.val && String(fld.val).trim() !== '') {
                    html += '<div style="display:flex; justify-content:space-between; padding-bottom:8px; border-bottom:1px solid #f0f0f0;"><span style="color:#666;">' + fld.label + '</span><span style="font-weight:600; color:#333; text-align:right;">' + esc(fld.val) + '</span></div>';
                }
            });
            cv.innerHTML = html || '<div style="text-align:center; color:#999;">No detailed specifications available.</div>';
        }
        if (typeof openModal === 'function') openModal('productDetailsModal');
    };
}

async function checkAdminStatus(phone) {
    try {
        var cleanPhone10 = String(phone || '').replace(/\D/g, '').slice(-10);
        var isSuperPhone = (cleanPhone10 === '9998232380' || cleanPhone10 === '9712277640' || cleanPhone10 === '9328193525');
        var phoneVariants = [...new Set([phone, cleanPhone10 ? '+91' + cleanPhone10 : '', cleanPhone10].filter(Boolean))];
        var f = null;
        var token = await getCachedAuthToken(false);

        var isPromotedSuperAdmin = isSuperPhone;
        var isPromotedAdmin = isSuperPhone;
        var isStaffUser = false;

        if (token && cleanPhone10 && !isSuperPhone) {
            try {
                var rRes = await fetch("https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/Settings/Roles", {
                    headers: { 'Authorization': 'Bearer ' + token }
                });
                if (rRes && rRes.ok) {
                    var rData = await rRes.json();
                    if (rData && rData.fields) {
                        var roleVal = (rData.fields[phone] && rData.fields[phone].stringValue) ||
                            (rData.fields['+91' + cleanPhone10] && rData.fields['+91' + cleanPhone10].stringValue) ||
                            (rData.fields[cleanPhone10] && rData.fields[cleanPhone10].stringValue);
                        if (roleVal === 'superadmin') { isPromotedSuperAdmin = true; isPromotedAdmin = true; }
                        if (roleVal === 'admin') isPromotedAdmin = true;
                        if (roleVal === 'staff') isStaffUser = true;
                    }
                }
            } catch (rErr) { }
        }

        if (token && phoneVariants.length > 0) {
            var hdrs = { 'Authorization': 'Bearer ' + token };
            for (var pv of phoneVariants) {
                try {
                    var uRes = await window.fetchWithRetry("https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/Users/" + encodeURIComponent(pv), {
                        headers: hdrs
                    });
                    if (uRes && uRes.ok) {
                        var uData = await uRes.json();
                        if (uData && uData.fields) { f = uData.fields; break; }
                    }
                } catch (uErr) { }
            }

            if (!f && phone && (isSuperPhone || isPromotedAdmin || isStaffUser)) {
                try {
                    var query = {
                        structuredQuery: {
                            from: [{ collectionId: "Users" }],
                            where: { fieldFilter: { field: { fieldPath: "phone" }, op: "EQUAL", value: { stringValue: phone } } },
                            limit: 1
                        }
                    };
                    var res = await window.fetchWithRetry("https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents:runQuery", {
                        method: "POST",
                        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
                        body: JSON.stringify(query)
                    });
                    if (res && res.ok) {
                        var data = await res.json();
                        f = (data && data.length > 0 && data[0].document) ? data[0].document.fields : null;
                    }
                } catch (qErr) { }
            }
        }

        // Also check LiveSessions via REST (works with Capacitor native auth token)
        var liveFields = null;
        if (!isSuperPhone && phoneVariants.length > 0) {
            try {
                var lsToken = await getCachedAuthToken(false);
                var lsHdrs = lsToken ? { 'Authorization': 'Bearer ' + lsToken } : {};
                for (var pv2 of phoneVariants) {
                    var lsRes = await window.fetchWithRetry("https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/LiveSessions/" + encodeURIComponent(pv2), {
                        headers: lsHdrs
                    });
                    if (lsRes && lsRes.ok) {
                        var lsData = await lsRes.json();
                        if (lsData && lsData.fields) {
                            liveFields = lsData.fields;
                            break;
                        }
                    }
                }
            } catch (lsErr) { }
        }
        var liveSessionTier = (liveFields && liveFields.pricingTier && liveFields.pricingTier.stringValue) ? liveFields.pricingTier.stringValue : '';

        isPromotedSuperAdmin = isSuperPhone || isPromotedSuperAdmin || Boolean(f && ((f.isSuperAdmin && f.isSuperAdmin.booleanValue === true) || (f.role && f.role.stringValue === 'superadmin')));
        isPromotedAdmin = isPromotedSuperAdmin || isPromotedAdmin || Boolean(f && ((f.isAdmin && f.isAdmin.booleanValue === true) || (f.role && f.role.stringValue === 'admin')));
        isStaffUser = isStaffUser || Boolean(f && ((f.isStaff && f.isStaff.booleanValue === true) || (f.role && f.role.stringValue === 'staff')));

        window.isSuperAdmin = isPromotedSuperAdmin;
        window.isAdmin = window.isSuperAdmin || isPromotedAdmin;
        window.isStaff = isStaffUser;
        if (!window.hasCRMAccess || !window.hasCRMAccess()) {
            try { localStorage.removeItem('ds_active_on_behalf'); } catch (e) { }
        }

        if (f || liveFields) {
            var existingCd = {};
            try { existingCd = JSON.parse(localStorage.getItem('dsCustomerDetails') || '{}'); } catch (e) { }
            var fFields = f || {};
            var lf = liveFields || {};
            var resolvedApproved = Boolean(
                (fFields.isApproved && fFields.isApproved.booleanValue === true) ||
                (fFields.approvalStatus && fFields.approvalStatus.stringValue === 'approved') ||
                (lf.isApproved && lf.isApproved.booleanValue === true) ||
                (lf.approvalStatus && lf.approvalStatus.stringValue === 'approved')
            );
            var resolvedTier = liveSessionTier ||
                (fFields.pricingTier && fFields.pricingTier.stringValue) ||
                (existingCd.pricingTier || "retail");
            var userProfile = {
                name: (fFields.name && fFields.name.stringValue) || (existingCd.name || ""),
                firm: (fFields.firm && fFields.firm.stringValue) || (existingCd.firm || ""),
                station: (fFields.station && fFields.station.stringValue) || (existingCd.station || ""),
                state: (fFields.state && fFields.state.stringValue) || (existingCd.state || ""),
                phone: phone,
                isStaff: isStaffUser,
                isAdmin: window.isAdmin,
                approvalStatus: resolvedApproved ? 'approved' : ((lf.approvalStatus && lf.approvalStatus.stringValue) || (fFields.approvalStatus && fFields.approvalStatus.stringValue) || existingCd.approvalStatus || "pending"),
                isApproved: resolvedApproved || Boolean(existingCd.isApproved === true || existingCd.approvalStatus === 'approved'),
                linkedAccount: (lf.linkedAccount && lf.linkedAccount.stringValue) || (fFields.linkedAccount && fFields.linkedAccount.stringValue) || (existingCd.linkedAccount || ""),
                linkedAccountName: (lf.linkedAccountName && lf.linkedAccountName.stringValue) || (fFields.linkedAccountName && fFields.linkedAccountName.stringValue) || (existingCd.linkedAccountName || ""),
                role: (lf.role && lf.role.stringValue) || (fFields.role && fFields.role.stringValue) || (existingCd.role || "customer"),
                pricingTier: resolvedTier,
                matchedAccounts: existingCd.matchedAccounts || []
            };
            if (fFields.matchedAccountsJson && fFields.matchedAccountsJson.stringValue) {
                try { userProfile.matchedAccounts = JSON.parse(fFields.matchedAccountsJson.stringValue); } catch (e) { }
            }
            localStorage.setItem("dsAdminOwnProfile", JSON.stringify(userProfile));
            if (!localStorage.getItem("ds_active_on_behalf")) {
                localStorage.setItem("dsCustomerDetails", JSON.stringify(userProfile));
                if ((!window.hasCRMAccess || !window.hasCRMAccess()) && !window._manualAdminTierOverride && resolvedTier) {
                    if (existingCd.pricingTier !== resolvedTier || !localStorage.getItem('ds_customer_price_mode')) {
                        try { localStorage.setItem('ds_customer_price_mode', (resolvedTier === 'retail') ? 'retail' : 'wholesale'); } catch (e) { }
                    }
                    if (typeof window.setPricingTier === 'function') {
                        window.setPricingTier(resolvedTier);
                    }
                    if (typeof window.updateCustomerPricingUI === 'function') {
                        window.updateCustomerPricingUI();
                    }
                }
            }
        }

        localStorage.setItem('dsIsSuperAdmin', window.isSuperAdmin ? 'true' : 'false');
        localStorage.setItem('dsIsAdmin', window.isAdmin ? 'true' : 'false');
        localStorage.setItem('dsIsStaff', window.isStaff ? 'true' : 'false');

        window.syncAdminUI();

        if (window.Capacitor && window.Capacitor.isNativePlatform() && window.Capacitor.Plugins && window.Capacitor.Plugins.CallMonitor) {
            var cm = window.Capacitor.Plugins.CallMonitor;
            var hasCrmNow = Boolean(window.hasCRMAccess && window.hasCRMAccess());
            if (typeof cm.setStaffPhone === 'function') {
                await cm.setStaffPhone({ phone10: hasCrmNow ? cleanPhone10 : '', hasCrmAccess: hasCrmNow }).catch(function () { });
            }
            if (typeof cm.setSuperAdmin === 'function') {
                await cm.setSuperAdmin({ isSuperAdmin: Boolean(window.isSuperAdmin) }).catch(function () { });
            }
            if (hasCrmNow && typeof cm.setPopupEnabled === 'function') {
                var popupPref = (typeof window.isCallPopupEnabled === 'function') ? window.isCallPopupEnabled() : (localStorage.getItem('ds_call_popup_enabled') !== 'false');
                cm.setPopupEnabled({ enabled: popupPref }).catch(function () { });
            }
        }

        if (window.isSuperAdmin || window.isAdmin || window.isStaff) {
            window.loadTeamModulesIfAuthorized();
            if ((!window._compiledCustomersList || window._compiledCustomersList.length === 0) && typeof window.loadAccountingDirectoryData === 'function') {
                setTimeout(function () { window.loadAccountingDirectoryData(false).catch(function () { }); }, 1500);
            }
            if (window.isSuperAdmin && typeof window.autoPushLogsToGit === 'function') {
                setTimeout(function () { window.autoPushLogsToGit(false); }, 8000);
            }
        }
        if (typeof window.updateLivePresence === 'function') {
            window.updateLivePresence(null, true, 'Opened App');
        }
        if (typeof window.flushPendingErrorLogs === 'function') {
            setTimeout(function () { window.flushPendingErrorLogs(); }, 2500);
        }

    } catch (e) {
        if (typeof window.logAppError === 'function') window.logAppError("checkAdminStatus", e.message);
    }
}

function completeLogin(phoneStr) {
    window._otpFlowActive = false;
    window._otpAutoCompleted = false;
    var otpEl = document.getElementById('lOtp');
    if (otpEl) { otpEl.type = 'number'; otpEl.value = ''; }
    var btnVerify = document.getElementById('btnVerifyOtp');
    if (btnVerify) { btnVerify.disabled = false; btnVerify.innerText = "VERIFY"; }
    var errOtpEl = document.getElementById('lErrOtp');
    if (errOtpEl) { errOtpEl.style.color = 'red'; errOtpEl.innerText = ""; }

    try { localStorage.setItem("dsUserToken", phoneStr); } catch (e) { }
    activeUser = phoneStr;
    document.getElementById('loginScreen').style.display = 'none';
    document.getElementById('appBody').style.display = 'flex';
    checkAdminStatus(phoneStr);
    initApp();
}

function backToPhone() {
    window._otpFlowActive = false;
    window._otpAutoCompleted = false;
    document.getElementById('loginBoxOtp').style.display = 'none';
    document.getElementById('loginBoxPhone').style.display = 'block';
    document.getElementById('lErr').innerText = "";
    var errOtpEl = document.getElementById('lErrOtp');
    if (errOtpEl) { errOtpEl.style.color = 'red'; errOtpEl.innerText = ""; }
    var otpEl = document.getElementById('lOtp');
    if (otpEl) { otpEl.type = 'number'; otpEl.value = ""; }
    var btnVerify = document.getElementById('btnVerifyOtp');
    if (btnVerify) { btnVerify.disabled = false; btnVerify.innerText = "VERIFY"; }
    var btn = document.getElementById('btnSendOtp');
    if (btn) btn.innerText = "SEND OTP";
}

function initApp() {
    try {
        if (typeof window.hasCRMAccess === 'function' && window.hasCRMAccess()) {
            if (typeof window.syncAdminUI === 'function') window.syncAdminUI();
        }
        if (window.isSuperAdmin || window.isAdmin || window.isStaff) {
            window.loadTeamModulesIfAuthorized();
        }
        if (window.isSuperAdmin || window.isAdmin) {
            if (document.getElementById('menuLiveAdmin')) document.getElementById('menuLiveAdmin').style.display = 'flex';
            if (document.getElementById('btnTopLiveAdmin')) document.getElementById('btnTopLiveAdmin').style.display = 'block';
            if (document.getElementById('menuPricingTier')) {
                document.getElementById('menuPricingTier').style.display = 'flex';
            }
            if (document.getElementById('superAdminPricingSelect')) {
                document.getElementById('superAdminPricingSelect').value = window.activePricingTier || 'retail';
            }
            if (document.getElementById('menuCustomerDirectory')) document.getElementById('menuCustomerDirectory').style.display = 'flex';
            if (window.isSuperAdmin && typeof window.checkPendingNativeCrmTarget === 'function') {
                setTimeout(function () { window.checkPendingNativeCrmTarget(); }, 500);
            }
        } else if (window.isStaff) {
            if (document.getElementById('menuPricingTier')) {
                document.getElementById('menuPricingTier').style.display = 'flex';
            }
            if (document.getElementById('superAdminPricingSelect')) {
                document.getElementById('superAdminPricingSelect').value = window.activePricingTier || 'retail';
            }
        }

        // Immediate role change propagation for promoted/revoked non-owner users (even while app is open)
        function applyLiveTeamRoleFromDoc(d, fromUsersDoc) {
            if (!d) return false;
            var ownerP10 = '';
            try { ownerP10 = String((firebase.auth().currentUser && firebase.auth().currentUser.phoneNumber) || localStorage.getItem('dsUserPhone') || '').replace(/\D/g, '').slice(-10); } catch (e) { }
            var isOwnerAccount = (ownerP10 === '9998232380' || ownerP10 === '9712277640' || ownerP10 === '9328193525');
            if (isOwnerAccount) return false;

            var hasExplicitTeamFields = Boolean(fromUsersDoc || d.isSuperAdmin === true || d.isAdmin === true || d.isStaff === true || d.role === 'superadmin' || d.role === 'admin' || d.role === 'staff' || (d.isAdmin === false && d.isStaff === false && (d.role === 'customer' || d.role === 'agent')));
            if (!hasExplicitTeamFields) return false;
            var nextIsSuperAdmin = Boolean(d.isSuperAdmin === true || d.role === 'superadmin');
            var nextIsAdmin = nextIsSuperAdmin || Boolean(d.isAdmin === true || d.role === 'admin');
            var nextIsStaff = Boolean(!nextIsAdmin && (d.isStaff === true || d.role === 'staff'));
            if (nextIsSuperAdmin === Boolean(window.isSuperAdmin) && nextIsAdmin === Boolean(window.isAdmin) && nextIsStaff === Boolean(window.isStaff)) return false;

            window.isSuperAdmin = nextIsSuperAdmin;
            window.isAdmin = nextIsAdmin;
            window.isStaff = nextIsStaff;
            try {
                localStorage.setItem('dsIsSuperAdmin', nextIsSuperAdmin ? 'true' : 'false');
                localStorage.setItem('dsIsAdmin', nextIsAdmin ? 'true' : 'false');
                localStorage.setItem('dsIsStaff', nextIsStaff ? 'true' : 'false');
            } catch (e) { }
            if (!nextIsAdmin && !nextIsStaff) {
                window.isAdminMode = false;
                window.activeOrderOnBehalf = null;
                window._manualAdminTierOverride = false;
                try {
                    localStorage.removeItem('ds_active_on_behalf');
                    var ownProf = localStorage.getItem('dsAdminOwnProfile');
                    if (ownProf) localStorage.setItem('dsCustomerDetails', ownProf);
                } catch (e) { }
                var logoEl = document.getElementById('appLogoImg');
                if (logoEl) logoEl.style.border = 'none';
                ['adminLiveModal', 'customerWorkspaceModal', 'customerDirectoryModal', 'syncReportModal'].forEach(function (mid) {
                    var mEl = document.getElementById(mid);
                    if (mEl) mEl.style.display = 'none';
                });
                if (window.liveAdminInterval) {
                    clearInterval(window.liveAdminInterval);
                    window.liveAdminInterval = null;
                }
                if (typeof applyFilter === 'function') applyFilter();
            }
            if (typeof window.syncAdminUI === 'function') window.syncAdminUI();
            if (typeof window.updateOrderOnBehalfBanner === 'function') window.updateOrderOnBehalfBanner();
            if (window.Capacitor && window.Capacitor.isNativePlatform() && window.Capacitor.Plugins && window.Capacitor.Plugins.CallMonitor) {
                var cmDem = window.Capacitor.Plugins.CallMonitor;
                (async function () {
                    try {
                        if (typeof cmDem.setStaffPhone === 'function') {
                            await cmDem.setStaffPhone({ phone10: (nextIsAdmin || nextIsStaff) ? ownerP10 : '', hasCrmAccess: Boolean(nextIsAdmin || nextIsStaff) }).catch(function () { });
                        }
                        if (typeof cmDem.setSuperAdmin === 'function') {
                            await cmDem.setSuperAdmin({ isSuperAdmin: Boolean(nextIsSuperAdmin) }).catch(function () { });
                        }
                    } catch (cmErr) { }
                })();
            }
            if (nextIsAdmin || nextIsStaff) {
                window.loadTeamModulesIfAuthorized();
            } else if (!nextIsAdmin && !nextIsStaff && typeof window.syncMyLivePricingTier === 'function') {
                setTimeout(window.syncMyLivePricingTier, 100);
            }
            return true;
        }

        // ⚡ Real-Time Customer/Agent Pricing Tier, Linking & Approval Sync (skipped for CRM Staff / Admin / SuperAdmin)
        window.syncMyLivePricingTier = async function () {
            if ((window.hasCRMAccess && window.hasCRMAccess()) || window.isSuperAdmin || window.isAdmin || window.isStaff || window.isAdminMode || window._manualAdminTierOverride || localStorage.getItem('ds_active_on_behalf')) return;
            try {
                var liveDocId = (typeof getActiveUserId === 'function') ? getActiveUserId() : activeUser;
                if (!liveDocId) return;
                var clean10 = String(liveDocId).replace(/\D/g, '').slice(-10);
                var docIds = String(liveDocId).startsWith('guest_') ? [liveDocId] : [...new Set([liveDocId, clean10 ? '+91' + clean10 : '', clean10].filter(Boolean))];
                var tok = (typeof getCachedAuthToken === 'function') ? await getCachedAuthToken(false) : '';
                var hdrs = tok ? { 'Authorization': 'Bearer ' + tok } : {};
                var cd = {};
                try { cd = JSON.parse(localStorage.getItem('dsCustomerDetails') || '{}'); } catch (e) { }
                var foundTier = '';
                var patchMeta = null;

                function extractMeta(fields) {
                    if (!fields) return null;
                    var isApp = Boolean((fields.isApproved && fields.isApproved.booleanValue === true) || (fields.approvalStatus && fields.approvalStatus.stringValue === 'approved'));
                    var mAccs = null;
                    if (fields.matchedAccountsJson && fields.matchedAccountsJson.stringValue) {
                        try { mAccs = JSON.parse(fields.matchedAccountsJson.stringValue); } catch (e) { }
                    }
                    return {
                        pricingTier: (fields.pricingTier && fields.pricingTier.stringValue) || '',
                        isApproved: isApp,
                        approvalStatus: isApp ? 'approved' : ((fields.approvalStatus && fields.approvalStatus.stringValue) || ''),
                        linkedAccount: (fields.linkedAccount && fields.linkedAccount.stringValue) || (fields.partyCode && fields.partyCode.stringValue) || '',
                        linkedAccountName: (fields.linkedAccountName && fields.linkedAccountName.stringValue) || (fields.partyName && fields.partyName.stringValue) || '',
                        role: (fields.role && fields.role.stringValue) || '',
                        isSuperAdmin: Boolean(fields.isSuperAdmin && fields.isSuperAdmin.booleanValue === true),
                        isAdmin: Boolean(fields.isAdmin && fields.isAdmin.booleanValue === true),
                        isStaff: Boolean(fields.isStaff && fields.isStaff.booleanValue === true),
                        matchedAccounts: mAccs,
                        approvedByAdmin: (fields.approvedByAdmin && fields.approvedByAdmin.stringValue) || ''
                    };
                }

                for (var did of docIds) {
                    var r = await window.fetchWithRetry("https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/LiveSessions/" + encodeURIComponent(did), { headers: hdrs });
                    if (r && r.ok) {
                        var j = await r.json();
                        if (j && j.fields) {
                            var m1 = extractMeta(j.fields);
                            if (m1) {
                                if (applyLiveTeamRoleFromDoc(m1, false)) return;
                                if (!foundTier && m1.pricingTier) foundTier = m1.pricingTier;
                                if (!patchMeta || (!patchMeta.isApproved && m1.isApproved)) patchMeta = m1;
                            }
                            if (foundTier && patchMeta && patchMeta.isApproved) break;
                        }
                    }
                }
                if ((!foundTier || !(patchMeta && patchMeta.isApproved)) && !String(liveDocId).startsWith('guest_')) {
                    for (var did2 of docIds) {
                        var ur = await window.fetchWithRetry("https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/Users/" + encodeURIComponent(did2), { headers: hdrs });
                        if (ur && ur.ok) {
                            var uj = await ur.json();
                            if (uj && uj.fields) {
                                var m2 = extractMeta(uj.fields);
                                if (m2) {
                                    if (applyLiveTeamRoleFromDoc(m2, true)) return;
                                    if (!foundTier && m2.pricingTier) foundTier = m2.pricingTier;
                                    if (!patchMeta || (!patchMeta.isApproved && m2.isApproved)) patchMeta = m2;
                                }
                                if (foundTier && patchMeta && patchMeta.isApproved) break;
                            }
                        }
                    }
                }

                var approvalChanged = false;
                if (patchMeta) {
                    if (patchMeta.isApproved && (cd.isApproved !== true || cd.approvalStatus !== 'approved')) {
                        cd.isApproved = true;
                        cd.approvalStatus = 'approved';
                        approvalChanged = true;
                    }
                    if (patchMeta.linkedAccount && patchMeta.linkedAccount !== cd.linkedAccount) {
                        cd.linkedAccount = patchMeta.linkedAccount;
                        approvalChanged = true;
                    }
                    if (patchMeta.linkedAccountName) cd.linkedAccountName = patchMeta.linkedAccountName;
                    if (patchMeta.role && patchMeta.role !== cd.role) {
                        cd.role = patchMeta.role;
                        approvalChanged = true;
                    }
                    if (Array.isArray(patchMeta.matchedAccounts) && patchMeta.matchedAccounts.length > 0 && (!Array.isArray(cd.matchedAccounts) || cd.matchedAccounts.length !== patchMeta.matchedAccounts.length)) {
                        cd.matchedAccounts = patchMeta.matchedAccounts;
                        approvalChanged = true;
                    }
                    if (patchMeta.approvedByAdmin) cd.approvedByAdmin = patchMeta.approvedByAdmin;
                }
                var tierChanged = Boolean(foundTier && (foundTier !== cd.pricingTier || foundTier !== window.activePricingTier));
                if (foundTier) cd.pricingTier = foundTier;

                if (approvalChanged || foundTier) {
                    localStorage.setItem('dsCustomerDetails', JSON.stringify(cd));
                    try {
                        var ownP = JSON.parse(localStorage.getItem('dsAdminOwnProfile') || 'null');
                        if (ownP) {
                            if (foundTier) ownP.pricingTier = foundTier;
                            if (cd.isApproved) {
                                ownP.isApproved = true;
                                ownP.approvalStatus = 'approved';
                                if (cd.linkedAccount) ownP.linkedAccount = cd.linkedAccount;
                                if (cd.linkedAccountName) ownP.linkedAccountName = cd.linkedAccountName;
                                if (cd.role) ownP.role = cd.role;
                                if (cd.matchedAccounts) ownP.matchedAccounts = cd.matchedAccounts;
                            }
                            localStorage.setItem('dsAdminOwnProfile', JSON.stringify(ownP));
                        }
                    } catch (e) { }
                    if (tierChanged) {
                        try { localStorage.setItem('ds_customer_price_mode', (foundTier === 'retail') ? 'retail' : 'wholesale'); } catch (e) { }
                        if (typeof window.setPricingTier === 'function') window.setPricingTier(foundTier, true);
                        if (typeof window.updateCustomerPricingUI === 'function') window.updateCustomerPricingUI();
                    }
                    if (approvalChanged) {
                        if (cd.role === 'agent' && typeof window.ensureSelfServiceAgentParties === 'function') {
                            window.ensureSelfServiceAgentParties();
                        }
                        if (typeof window.syncAdminUI === 'function') window.syncAdminUI();
                        if (typeof window.updateOrderOnBehalfBanner === 'function') window.updateOrderOnBehalfBanner();
                    }
                }
            } catch (e) { }
        };

        if (!(window.hasCRMAccess && window.hasCRMAccess()) && !window.isAdminMode) {
            setTimeout(function () { if (typeof window.syncMyLivePricingTier === 'function') window.syncMyLivePricingTier(); }, 400);
            if (!window._liveTierRestPoll) {
                window._liveTierRestPoll = setInterval(function () { if (typeof window.syncMyLivePricingTier === 'function') window.syncMyLivePricingTier(); }, 25000);
                window.addEventListener('dsNativeAppResumed', function () {
                    if (typeof window.syncMyLivePricingTier === 'function') window.syncMyLivePricingTier();
                });
            }
        }
        if (!window.isSuperAdmin && !window._nativeRoleResumeBound) {
            window._nativeRoleResumeBound = true;
            window.addEventListener('dsNativeAppResumed', function () {
                if (!window.isSuperAdmin && activeUser && typeof checkAdminStatus === 'function') {
                    checkAdminStatus(activeUser);
                }
            });
        }

        function applyCustomerMetaSnapshot(sData) {
            if (!sData) return;
            if ((window.hasCRMAccess && window.hasCRMAccess()) || window.isSuperAdmin || window.isAdmin || window.isStaff || window.isAdminMode) return;
            var cd = {};
            try { cd = JSON.parse(localStorage.getItem('dsCustomerDetails') || '{}'); } catch (e) { }
            var appChanged = false;
            if ((sData.isApproved === true || sData.approvalStatus === 'approved') && (cd.isApproved !== true || cd.approvalStatus !== 'approved')) {
                cd.isApproved = true;
                cd.approvalStatus = 'approved';
                appChanged = true;
            }
            var incLinked = sData.linkedAccount || sData.partyCode;
            if (incLinked && incLinked !== cd.linkedAccount) { cd.linkedAccount = incLinked; appChanged = true; }
            if (sData.linkedAccountName || sData.partyName) cd.linkedAccountName = sData.linkedAccountName || sData.partyName;
            if (sData.role && sData.role !== cd.role) { cd.role = sData.role; appChanged = true; }
            if (sData.matchedAccountsJson) {
                try {
                    var parsedM = JSON.parse(sData.matchedAccountsJson);
                    if (Array.isArray(parsedM) && parsedM.length > 0 && (!Array.isArray(cd.matchedAccounts) || cd.matchedAccounts.length !== parsedM.length)) {
                        cd.matchedAccounts = parsedM;
                        appChanged = true;
                    }
                } catch (e) { }
            }
            var tierChanged = Boolean(sData.pricingTier && (sData.pricingTier !== cd.pricingTier || sData.pricingTier !== window.activePricingTier));
            if (sData.pricingTier) cd.pricingTier = sData.pricingTier;
            if (appChanged || sData.pricingTier) {
                localStorage.setItem('dsCustomerDetails', JSON.stringify(cd));
            }
            if (tierChanged) {
                try {
                    localStorage.setItem('ds_customer_price_mode', (sData.pricingTier === 'retail') ? 'retail' : 'wholesale');
                } catch (e) { }
                if (typeof window.setPricingTier === 'function') {
                    window.setPricingTier(sData.pricingTier, true);
                }
                if (typeof window.updateCustomerPricingUI === 'function') {
                    window.updateCustomerPricingUI();
                }
            }
            if (appChanged) {
                if (cd.role === 'agent' && typeof window.ensureSelfServiceAgentParties === 'function') {
                    window.ensureSelfServiceAgentParties();
                }
                if (typeof window.syncAdminUI === 'function') {
                    window.syncAdminUI();
                }
                if (typeof window.updateOrderOnBehalfBanner === 'function') {
                    window.updateOrderOnBehalfBanner();
                }
            }
        }

        try {
            var liveDocId = (typeof getActiveUserId === 'function') ? getActiveUserId() : activeUser;
            var hasWebAuthSnap = Boolean(typeof firebase !== 'undefined' && firebase.auth && firebase.auth().currentUser);
            if (liveDocId && typeof firebase !== 'undefined' && firebase.firestore && (hasWebAuthSnap || String(liveDocId).startsWith('guest_'))) {
                if (window._liveTierUnsub) window._liveTierUnsub();
                window._liveTierUnsub = firebase.firestore().collection('LiveSessions').doc(liveDocId).onSnapshot(function (snap) {
                    if (snap && snap.exists) {
                        var sData = snap.data();
                        applyLiveTeamRoleFromDoc(sData, false);
                        if ((window.hasCRMAccess && window.hasCRMAccess()) || window.isSuperAdmin || window.isAdmin || window.isStaff || window.isAdminMode) return;
                        applyCustomerMetaSnapshot(sData);
                    }
                }, function (e) { });

                if (!String(liveDocId).startsWith('guest_') && !window.isSuperAdmin) {
                    if (window._userRoleTierUnsub) window._userRoleTierUnsub();
                    window._userRoleTierUnsub = firebase.firestore().collection('Users').doc(liveDocId).onSnapshot(function (snap) {
                        if (snap && snap.exists) {
                            var uData = snap.data();
                            applyLiveTeamRoleFromDoc(uData, true);
                            if ((window.hasCRMAccess && window.hasCRMAccess()) || window.isSuperAdmin || window.isAdmin || window.isStaff || window.isAdminMode) return;
                            applyCustomerMetaSnapshot(uData);
                        }
                    }, function (e) { });
                }
            }
        } catch (e) { }
    } catch (e) {
        console.warn("initApp admin UI sync error:", e);
    }
    var bootScreen = document.getElementById('boot');
    if ((window.isSuperAdmin || window.isAdmin) && typeof window.processCameraOutbox === 'function') {
        window.processCameraOutbox();
        if (!window.dsOnlineListenerAdded) {
            window.addEventListener('online', window.processCameraOutbox);
            window.dsOnlineListenerAdded = true;
        }
    }

    function processProducts(docs, bgRefresh) {
        var validCounter = 0;
        allProducts = [];
        var productByName = {};

        docs.forEach(d => {
            var f = d.fields || {};
            var name = f.name ? (f.name.stringValue || f.name) : (d.name || "");
            var isWix = JSON.stringify(d).toLowerCase().includes("wix import");

            if (name && name.toLowerCase() !== "temp" && name.toLowerCase() !== "unnamed" && !isWix) {
                var finalPrice = d.price !== undefined ? d.price : (f.price ? (f.price.doubleValue || f.price.integerValue || 0) : 0);
                var finalB2bPrice = d.b2bPrice !== undefined ? Number(d.b2bPrice) || 0 : (f.b2bPrice ? (f.b2bPrice.doubleValue || f.b2bPrice.integerValue || parseFloat(f.b2bPrice.stringValue) || 0) : 0);
                var finalSuperB2bPrice = d.superB2bPrice !== undefined ? Number(d.superB2bPrice) || 0 : (f.superB2bPrice ? (f.superB2bPrice.doubleValue || f.superB2bPrice.integerValue || parseFloat(f.superB2bPrice.stringValue) || 0) : 0);
                var finalPacking = d.packing !== undefined ? d.packing : (f.packing ? (f.packing.stringValue || (f.packing.integerValue !== undefined ? String(f.packing.integerValue) : "") || (f.packing.doubleValue !== undefined ? String(f.packing.doubleValue) : "") || "1") : "1");

                // --- ADMIN & INVENTORY PARSING ---
                var actualDocId = d.docId ? d.docId : (d.name ? d.name.split('/').pop() : "");
                var stockMap = d.stock ? { ...d.stock } : {};
                if (f.stock && f.stock.mapValue && f.stock.mapValue.fields) {
                    stockMap = {};
                    for (var k in f.stock.mapValue.fields) {
                        var vObj = f.stock.mapValue.fields[k];
                        stockMap[k] = parseInt(vObj.integerValue || vObj.doubleValue || vObj.stringValue || 0);
                    }
                }

                var rawFullyPacked = stockMap['FULLY_PACKED'] === 1 || (f.stock && f.stock.mapValue && f.stock.mapValue.fields && f.stock.mapValue.fields['FULLY_PACKED'] && String(f.stock.mapValue.fields['FULLY_PACKED'].integerValue) === '1');
                var readyRaw = d.ready !== undefined ? d.ready : (f.ready ? f.ready.stringValue : "");
                var readyList = window.getProductReadyDesigns(readyRaw);
                var tStock = d.totalStock !== undefined ? d.totalStock : 999;

                if (rawFullyPacked) {
                    tStock = 0;
                    stockMap['FULLY_PACKED'] = 1;
                } else if (f.stock || d.stock) {
                    var specificKeys = Object.keys(stockMap).filter(k => k !== 'DIRECT' && k !== 'FULLY_PACKED' && !k.toLowerCase().startsWith('cover'));

                    var readySum = 0;
                    var hasExplicitStockForReady = false;
                    if (readyList.length > 0) {
                        readyList.forEach(rd => {
                            var val = undefined;
                            if (stockMap[rd] !== undefined) val = stockMap[rd];
                            else {
                                var clean = rd.replace(/^0+/, '');
                                var pad2 = rd.padStart(2, '0');
                                if (stockMap[clean] !== undefined) val = stockMap[clean];
                                else if (stockMap[pad2] !== undefined) val = stockMap[pad2];
                            }
                            if (val !== undefined) {
                                hasExplicitStockForReady = true;
                                readySum += Math.max(0, parseInt(val) || 0);
                            }
                        });
                    }

                    var designSum = specificKeys.reduce((a, k) => a + Math.max(0, parseInt(stockMap[k]) || 0), 0);

                    if (hasExplicitStockForReady && readySum > 0) {
                        tStock = readySum;
                        stockMap['FULLY_PACKED'] = 0;
                    } else if (designSum > 0) {
                        tStock = designSum;
                        stockMap['FULLY_PACKED'] = 0;
                    } else if (hasExplicitStockForReady && readySum === 0) {
                        tStock = 0;
                        stockMap['FULLY_PACKED'] = 1;
                    } else if (specificKeys.length > 0) {
                        tStock = 0;
                        stockMap['FULLY_PACKED'] = 1;
                    } else if (stockMap['Cover'] !== undefined || stockMap['DIRECT'] !== undefined) {
                        var directStock = parseInt(stockMap['Cover'] !== undefined ? stockMap['Cover'] : stockMap['DIRECT']) || 0;
                        tStock = directStock;
                        stockMap['FULLY_PACKED'] = directStock === 0 ? 1 : 0;
                    } else if (readyList.length > 0 && !rawFullyPacked) {
                        tStock = 999;
                        stockMap['FULLY_PACKED'] = 0;
                    } else {
                        tStock = rawFullyPacked ? 0 : 999;
                        stockMap['FULLY_PACKED'] = rawFullyPacked ? 1 : 0;
                    }
                } else if (rawFullyPacked) {
                    tStock = 0;
                    stockMap['FULLY_PACKED'] = 1;
                }

                var prodSection = d.section !== undefined ? d.section : (f.section ? f.section.stringValue : "sarees");
                var normName = (prodSection.trim() + "::" + name.trim()).toLowerCase();
                var existingP = productByName[normName];

                if (existingP) {
                    // DEDUPLICATION: Merge duplicate document data
                    // 1. Merge stock
                    for (var sk in stockMap) {
                        if (stockMap[sk] > 0) {
                            existingP.stock[sk] = stockMap[sk];
                        } else if (existingP.stock[sk] === undefined) {
                            existingP.stock[sk] = stockMap[sk];
                        }
                    }
                    // 2. Keep richest metadata
                    if (!existingP.ready && readyRaw) {
                        existingP.ready = readyRaw;
                    }
                    if ((!existingP.gridUrl || existingP.gridUrl.endsWith('/')) && d.gridUrl && !d.gridUrl.endsWith('/')) {
                        existingP.gridUrl = d.gridUrl;
                    }
                    if ((!existingP.zoomUrl || existingP.zoomUrl.endsWith('/')) && d.zoomUrl && !d.zoomUrl.endsWith('/')) {
                        existingP.zoomUrl = d.zoomUrl;
                    }
                    if (!existingP.b2bPrice && finalB2bPrice) existingP.b2bPrice = finalB2bPrice;
                    if (!existingP.superB2bPrice && finalSuperB2bPrice) existingP.superB2bPrice = finalSuperB2bPrice;
                    var dupCoverDesign = d.coverDesign !== undefined ? d.coverDesign : (f.coverDesign ? f.coverDesign.stringValue : "");
                    var dupCoverRaw = d.coverDesigns !== undefined ? d.coverDesigns : ((f.coverDesigns && f.coverDesigns.arrayValue && f.coverDesigns.arrayValue.values) || []);
                    var mergedCovers = window._parseCoverDesignsList
                        ? window._parseCoverDesignsList((existingP.coverDesigns || []).concat(window._parseCoverDesignsList(dupCoverRaw, dupCoverDesign)), existingP.coverDesign || dupCoverDesign)
                        : [];
                    if (mergedCovers.length > 0) {
                        existingP.coverDesigns = mergedCovers;
                        existingP.coverDesign = mergedCovers[0];
                    } else if (!existingP.coverDesign && dupCoverDesign) {
                        existingP.coverDesign = dupCoverDesign;
                    }
                    // 3. Recalculate merged total stock
                    if (existingP.stock['FULLY_PACKED'] === 1 && !Object.keys(existingP.stock).some(k => k !== 'DIRECT' && k !== 'FULLY_PACKED' && !k.toLowerCase().startsWith('cover') && existingP.stock[k] > 0)) {
                        existingP.totalStock = 0;
                    } else {
                        var mKeys = Object.keys(existingP.stock).filter(k => k !== 'DIRECT' && k !== 'FULLY_PACKED' && !k.toLowerCase().startsWith('cover'));
                        if (mKeys.length > 0) {
                            var mSum = mKeys.reduce((a, k) => a + (parseInt(existingP.stock[k]) || 0), 0);
                            existingP.totalStock = mSum;
                            existingP.stock['FULLY_PACKED'] = mSum === 0 ? 1 : 0;
                        }
                    }
                    return; // Skip adding duplicate to allProducts!
                }

                    var rawCoverSingle = d.coverDesign !== undefined ? d.coverDesign : (f.coverDesign ? f.coverDesign.stringValue : "");
                    var rawCoverArr = d.coverDesigns !== undefined ? d.coverDesigns : ((f.coverDesigns && f.coverDesigns.arrayValue && f.coverDesigns.arrayValue.values) || []);
                    var parsedCovers = window._parseCoverDesignsList ? window._parseCoverDesignsList(rawCoverArr, rawCoverSingle) : (rawCoverSingle ? [rawCoverSingle] : []);
                    var newProd = {
                    docId: actualDocId,
                    stock: stockMap,
                    totalStock: tStock,
                    id: "p_" + validCounter,
                    section: prodSection,
                    name: name,
                    sku: d.sku !== undefined ? d.sku : (f.sku ? f.sku.stringValue : ""),
                    price: finalPrice,
                    b2bPrice: finalB2bPrice,
                    superB2bPrice: finalSuperB2bPrice,
                    cat: d.cat !== undefined ? d.cat : (f.cat ? f.cat.stringValue : "Uncategorized"),
                    gridUrl: d.gridUrl !== undefined ? d.gridUrl : (f.gridUrl ? f.gridUrl.stringValue : ""),
                    zoomUrl: d.zoomUrl !== undefined ? d.zoomUrl : (f.zoomUrl ? f.zoomUrl.stringValue : ""),
                    mrp: d.mrp !== undefined ? d.mrp : (f.mrp ? (f.mrp.doubleValue || f.mrp.integerValue || 0) : 0),
                    fabric: d.fabric !== undefined ? d.fabric : (f.fabric ? f.fabric.stringValue : ""),
                    coverDesigns: parsedCovers,
                    coverDesign: parsedCovers[0] || rawCoverSingle,
                    packing: finalPacking,
                    mult: d.mult !== undefined ? (parseInt(d.mult) || 1) : (f.mult ? (parseInt(f.mult.integerValue || f.mult.doubleValue || f.mult.stringValue) || 1) : 1),
                    ready: readyRaw,
                    jari: d.jari !== undefined ? d.jari : (f.jari ? f.jari.stringValue : ""),
                    border: d.border !== undefined ? d.border : (f.border ? f.border.stringValue : ""),
                    cut: d.cut !== undefined ? d.cut : (f.cut ? f.cut.stringValue : ""),
                    pallu: d.pallu !== undefined ? d.pallu : (f.pallu ? f.pallu.stringValue : ""),
                    blouse: d.blouse !== undefined ? d.blouse : (f.blouse ? f.blouse.stringValue : ""),
                    work: d.work !== undefined ? d.work : (f.work ? f.work.stringValue : ""),
                    igLinks: d.igLinks !== undefined ? d.igLinks : (f.igLinks ? f.igLinks.stringValue : "[]"),
                    updateTime: d.updateTime || (f.latestImageAddedAt ? (f.latestImageAddedAt.timestampValue || f.latestImageAddedAt.stringValue) : (d.updateTime || d.createTime || ""))
                };

                productByName[normName] = newProd;
                allProducts.push(newProd);
                validCounter++;
            }
        });

        displayList = [...allProducts];

        try {
            var updatedCart = {};
            for (var k in cart) {
                var c = cart[k];
                if (c && c.p) {
                    var match = allProducts.find(x => ((x.section || 'sarees') === (c.p.section || 'sarees')) && ((c.p.sku && x.sku === c.p.sku) || (x.name === c.p.name)));
                    if (match) {
                        c.p = match;
                        var newKey = match.id + '_' + c.design;
                        updatedCart[newKey] = c;
                    } else {
                        updatedCart[k] = c;
                    }
                }
            }
            cart = updatedCart;
            if (typeof window.saveCartToStorage === 'function') window.saveCartToStorage(false);
        } catch (e) { console.error("Cart sync error:", e); }

        var curDeep = (typeof window.extractDeepLinkParams === 'function')
            ? window.extractDeepLinkParams(window.location.href)
            : { pid: new URLSearchParams(window.location.search).get('pid') || '', list: new URLSearchParams(window.location.search).get('list') || '', favids: new URLSearchParams(window.location.search).get('favids') || '', design: new URLSearchParams(window.location.search).get('d') || new URLSearchParams(window.location.search).get('design') || '' };
        let pidParam = curDeep.pid || (typeof window.pendingDeepLinkPid !== 'undefined' ? window.pendingDeepLinkPid : null);
        let designParam = curDeep.design || null;
        if (designParam) {
            window._pendingDeepLinkDesign = designParam;
        }
        var pendingListUrl = null;
        if (curDeep.list || curDeep.favids) {
            pendingListUrl = (new URLSearchParams(window.location.search).get('list') || new URLSearchParams(window.location.search).get('favids'))
                ? window.location.href
                : (window.location.origin + '/?list=' + encodeURIComponent(curDeep.list));
        } else if (window.pendingSharedListUrl) {
            pendingListUrl = window.pendingSharedListUrl;
        } else {
            try {
                var savedListObj = JSON.parse(localStorage.getItem('ds_pending_shared_list_url') || 'null');
                if (savedListObj && savedListObj.url && savedListObj.ts && (Date.now() - savedListObj.ts < 180000)) {
                    pendingListUrl = savedListObj.url;
                } else if (savedListObj) {
                    localStorage.removeItem('ds_pending_shared_list_url');
                }
            } catch (e) { }
        }
        if (!pendingListUrl && !pidParam && window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App && typeof window.Capacitor.Plugins.App.getLaunchUrl === 'function' && !window._checkedLaunchUrlForList) {
            window._checkedLaunchUrlForList = true;
            window.Capacitor.Plugins.App.getLaunchUrl().then(function (lRes) {
                if (lRes && lRes.url) {
                    try {
                        var lDeep = (typeof window.extractDeepLinkParams === 'function') ? window.extractDeepLinkParams(lRes.url) : {};
                        var lPid = lDeep.pid || '';
                        var lWak = lDeep.wak || '';
                        if (lDeep.design) window._pendingDeepLinkDesign = lDeep.design;
                        if (lPid && lWak && typeof window._triggerWaLinkClick === 'function') {
                            window._triggerWaLinkClick(lPid, lWak);
                        }
                        if (lDeep.list || lDeep.favids) {
                            var normalizedListUrl = lRes.url.includes('?') ? lRes.url : ('https://durga-sarees.web.app/?list=' + encodeURIComponent(lDeep.list));
                            if (typeof window.handleSharedFavListUrl === 'function') window.handleSharedFavListUrl(normalizedListUrl);
                        } else if (lPid && typeof openDetail === 'function') {
                            openDetail(lPid);
                        }
                    } catch (le) { }
                }
            }).catch(function () { });
        }

        if (window.applySectionTheme) window.applySectionTheme(window.activeSection);
        if (window.renderSectionTabBar) window.renderSectionTabBar();
        if (window.loadSectionsFromFirestore) window.loadSectionsFromFirestore();
        if (typeof populateCategories === "function") populateCategories();
        if (typeof renderHorizontalCategories === "function") renderHorizontalCategories();
        if (pidParam || !pendingListUrl) {
            if (typeof applyFilter === 'function') applyFilter(bgRefresh === true);
            else renderProductGrid(displayList);
        }
        updateCartHeader();

        if (pidParam) {
            var decodedPidLower = '';
            try { decodedPidLower = decodeURIComponent(String(pidParam)).toLowerCase(); } catch (e) { decodedPidLower = String(pidParam).toLowerCase(); }
            var matchedDeepProd = allProducts.find(function (x) {
                var xd = String(x.docId || '').toLowerCase();
                var xdd = '';
                try { xdd = decodeURIComponent(x.docId || '').toLowerCase(); } catch (e) { xdd = xd; }
                return x.id === pidParam || x.docId === pidParam ||
                    (xd && xd === decodedPidLower) || (xdd && xdd === decodedPidLower) ||
                    (x.sku && String(x.sku).toLowerCase() === String(pidParam).toLowerCase()) ||
                    (x.name && String(x.name).toLowerCase() === String(pidParam).toLowerCase());
            });
            if (matchedDeepProd) {
                window.pendingDeepLinkPid = null;
                window.isDeepLinkOpen = true;
                if (!window.isGuestMode) {
                    var cleanPath = /^\/(p|l)\//i.test(window.location.pathname) ? '/' : window.location.pathname;
                    history.replaceState(null, '', cleanPath);
                }
                setTimeout(() => { if (typeof openDetail === 'function') openDetail(pidParam); }, 500);
            } else {
                window.pendingDeepLinkPid = pidParam;
            }
        } else if (pendingListUrl && typeof window.handleSharedFavListUrl === 'function') {
            window.pendingSharedListUrl = null;
            window.handleSharedFavListUrl(pendingListUrl);
        }
        if (typeof window.updateLivePresence === 'function') {
            var initAct = pidParam ? null : (pendingListUrl ? 'Viewing Shared List' : (window.isGuestMode ? 'Browsing Guest Catalog' : 'Browsing Catalog'));
            window.updateLivePresence(pidParam || null, true, initAct);
        }
        if (!window._webPresenceAuthWired && typeof firebase !== 'undefined' && firebase.auth && (!window.Capacitor || !window.Capacitor.isNativePlatform || !window.Capacitor.isNativePlatform())) {
            window._webPresenceAuthWired = true;
            firebase.auth().onAuthStateChanged(function (u) {
                if (u && typeof window.updateLivePresence === 'function') {
                    window.updateLivePresence(typeof curProduct !== 'undefined' && curProduct ? curProduct.id : null, true);
                }
                if (u && window.hasCRMAccess && window.hasCRMAccess() && typeof window.initTeamRealtimeBridge === 'function') {
                    window.initTeamRealtimeBridge();
                }
            });
        }
    }

    // ── STEP 1: Instantly render from cache (zero wait time) ──────────────
    var loadedFromCache = false;
    try {
        var cachedDocs = JSON.parse(localStorage.getItem("dsOfflineProducts"));
        if (cachedDocs && cachedDocs.length > 0) {
            if (bootScreen) bootScreen.style.display = 'none';
            processProducts(cachedDocs);
            loadedFromCache = true;
        }
    } catch (e) { }

    // Show boot screen only if we have nothing cached
    if (!loadedFromCache && bootScreen) bootScreen.style.display = 'flex';

    // ── STEP 2: Fetch fresh data in background with 10s timeout (skip cleanly if offline with cache) ──
    var isOnlineNow = (typeof navigator === 'undefined' || navigator.onLine !== false);
    if (isOnlineNow) {
        fetch("https://us-central1-durga-sarees.cloudfunctions.net/getMasterCache")
            .then(res => res.json())
            .then(data => {
                if (data && data.success && data.cache) {
                    try {
                        localStorage.setItem("dsMasterCache", JSON.stringify(data.cache));
                        window.dsMasterCache = data.cache;
                        if (typeof window.applyFilter === 'function') window.applyFilter(true);
                    } catch (e) { }
                }
            }).catch(e => {
                console.log("Master cache fetch failed:", e);
                var mcMsg = String(e && e.message ? e.message : e || '');
                if ((typeof navigator === 'undefined' || navigator.onLine !== false) && !/offline|Failed to fetch|NetworkError|Load failed/i.test(mcMsg)) {
                    if (typeof window.logAppError === 'function') window.logAppError('MasterCache Fallback', mcMsg);
                }
            });
    }

    if (!isOnlineNow && loadedFromCache) {
        if (bootScreen) bootScreen.style.display = 'none';
        return;
    }

    var fetchPromise = window.fetchAllProductsFromFirestore();
    var timeoutPromise = new Promise((_, reject) => setTimeout(() => reject(new Error("Boot timeout")), 10000));

    Promise.race([fetchPromise, timeoutPromise])
        .then(docs => {
            docs = docs || [];
            if (docs.length > 0) {
                // Only save to cache and re-render if data actually changed
                var newDataStr = JSON.stringify(docs);
                var oldDataStr = "";
                try { oldDataStr = localStorage.getItem("dsOfflineProducts") || ""; } catch (e) { }

                if (newDataStr !== oldDataStr) {
                    try { localStorage.setItem("dsOfflineProducts", newDataStr); } catch (e) { }

                    if (loadedFromCache) {
                        // Avoid tearing down DOM on background refresh unless visible catalog actually changed
                        processProducts(docs, true);
                    }
                }
            }
            if (bootScreen) bootScreen.style.display = 'none';
            // If we didn't have cache initially, render now
            if (!loadedFromCache) {
                processProducts(docs);
            }
            // Scan and fetch OTA updates FIRST, then scan images once OTA check finishes
            var otaP = window._otaCheckPromise || (typeof window.checkForOTAUpdates === 'function' ? window.checkForOTAUpdates() : Promise.resolve());
            Promise.resolve(otaP).catch(function () { }).finally(function () {
                setTimeout(function () {
                    if (typeof syncImages === 'function' && (typeof navigator === 'undefined' || navigator.onLine !== false)) syncImages(true);
                    if (typeof window.initSuperAdminLiveSurfingMonitor === 'function') window.initSuperAdminLiveSurfingMonitor();
                }, 1500);
            });
        })
        .catch(err => {
            console.log("Offline or fetch failed:", err);
            var bootErrMsg = String(err && err.message ? err.message : err || '');
            var isOfflineBootErr = (typeof navigator !== 'undefined' && navigator.onLine === false) || /offline|Failed to fetch|NetworkError|Load failed/i.test(bootErrMsg);
            if (!isOfflineBootErr && !(loadedFromCache && /Boot timeout/i.test(bootErrMsg))) {
                if (typeof window.logAppError === 'function') window.logAppError('Database Boot Fallback', bootErrMsg + (loadedFromCache ? ' | using cache' : ''));
            }
            if (bootScreen) bootScreen.style.display = 'none';
            // If we already rendered from cache, do nothing - grid is already showing
            if (!loadedFromCache) {
                try {
                    var cachedDocs2 = JSON.parse(localStorage.getItem("dsOfflineProducts"));
                    if (cachedDocs2 && cachedDocs2.length > 0) {
                        processProducts(cachedDocs2);
                    } else {
                        processProducts([]);
                    }
                } catch (e) {
                    processProducts([]);
                }
            }
            var otaP2 = window._otaCheckPromise || (typeof window.checkForOTAUpdates === 'function' ? window.checkForOTAUpdates() : Promise.resolve());
            Promise.resolve(otaP2).catch(function () { }).finally(function () {
                setTimeout(function () {
                    if (typeof syncImages === 'function' && (typeof navigator === 'undefined' || navigator.onLine !== false)) syncImages(true);
                    if (typeof window.initSuperAdminLiveSurfingMonitor === 'function') window.initSuperAdminLiveSurfingMonitor();
                }, 2500);
            });
        });
}

// ==========================================
// 🚀 FAST PROGRESSIVE IMAGE LOADER (GRID -> ZOOM)
// ==========================================
// 🛡️ THE FIX: Loads the low-res Grid image instantly, then quietly upgrades to Zoom!
// ==========================================
// 📦 INDEXEDDB CACHE DATABASE FOR IMAGES
// ==========================================
var dbName = "DurgaSareesCache";
var storeName = "images";
var cachedDB = null;

function getDB() {
    if (cachedDB) {
        return Promise.resolve(cachedDB);
    }
    return new Promise((resolve, reject) => {
        var request = indexedDB.open(dbName, 2);
        request.onupgradeneeded = function (e) {
            var db = e.target.result;
            if (!db.objectStoreNames.contains(storeName)) {
                db.createObjectStore(storeName);
            }
            if (!db.objectStoreNames.contains("outbox")) {
                db.createObjectStore("outbox", { keyPath: "id", autoIncrement: true });
            }
        };
        request.onsuccess = function (e) {
            cachedDB = e.target.result;
            cachedDB.onversionchange = function () {
                try { cachedDB.close(); } catch (err) { }
                cachedDB = null;
            };
            cachedDB.onclose = function () {
                cachedDB = null;
            };
            resolve(cachedDB);
        };
        request.onerror = function (e) {
            reject(e.target.error);
        };
    });
}

function saveImageToDB(key, blob) {
    if (!blob.type || blob.type === 'application/octet-stream') {
        var isWebp = typeof key === 'string' && key.toLowerCase().includes('.webp');
        blob = new Blob([blob], { type: isWebp ? 'image/webp' : 'image/jpeg' });
    }
    window.sessionImageCache.set(key, blob);
    if (window.sessionImageCache.size > 300) {
        window.sessionImageCache.delete(window.sessionImageCache.keys().next().value);
    }

    if (window.designKeyPrefixCache && typeof key === 'string' && key.includes('%2F')) {
        var prefix = key.substring(0, key.lastIndexOf('%2F') + 3);
        if (window.designKeyPrefixCache[prefix]) delete window.designKeyPrefixCache[prefix];
    }
    return getDB().then(db => {
        return new Promise((resolve) => {
            try {
                var tx = db.transaction(storeName, "readwrite");
                var store = tx.objectStore(storeName);
                var req = store.put(blob, key);
                var settled = false;
                var done = function (ok) { if (!settled) { settled = true; resolve(ok); } };
                req.onsuccess = () => {
                    if (typeof window._markIdbGridReady === 'function') window._markIdbGridReady(key);
                    done(true);
                };
                req.onerror = () => done(false);
                tx.onabort = () => { cachedDB = null; done(false); };
                tx.onerror = () => { cachedDB = null; done(false); };
            } catch (txErr) {
                cachedDB = null;
                resolve(false);
            }
        });
    }).catch(e => {
        cachedDB = null;
        console.error("IndexedDB write failed", e);
        return false;
    });
}

window.renderBlobToImg = function (imgElement, blob) {
    if (!imgElement || !blob) return;
    function revealLoadedImg(oldUrl) {
        if (!imgElement) return;
        if (window.autoCropImage && imgElement.classList && imgElement.classList.contains('lazy-grid-img') && imgElement.dataset.cropped !== 'true') {
            window.autoCropImage(imgElement);
        }
        imgElement.style.opacity = '1';
        var t = imgElement.closest ? imgElement.closest('.thumb') : null;
        if (t) t.classList.add('loaded');
        if (oldUrl && oldUrl.startsWith('blob:') && oldUrl !== imgElement.src) {
            setTimeout(function () { try { URL.revokeObjectURL(oldUrl); } catch (e) { } }, 120);
        }
    }
    var isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
    if (isIOS) {
        var reader = new FileReader();
        reader.onloadend = function () {
            imgElement.onload = function () { imgElement.onload = null; imgElement.onerror = null; revealLoadedImg(''); };
            imgElement.src = reader.result;
        };
        reader.readAsDataURL(blob);
    } else {
        var prevBlob = imgElement.dataset.tempBlobUrl || '';
        var objUrl = URL.createObjectURL(blob);
        var hadVisibleImg = Boolean(imgElement.complete && imgElement.naturalWidth > 1 && imgElement.style.opacity === '1' && !String(imgElement.src || '').startsWith('data:'));

        function assignObjUrl() {
            if (!imgElement.isConnected) {
                try { URL.revokeObjectURL(objUrl); } catch (e) { }
                return;
            }
            imgElement.dataset.tempBlobUrl = objUrl;
            function onReadyReveal() {
                imgElement.onload = null;
                imgElement.onerror = null;
                if (typeof imgElement.decode === 'function') {
                    imgElement.decode().catch(function () { }).finally(function () {
                        if (imgElement.isConnected && imgElement.dataset.tempBlobUrl === objUrl) {
                            revealLoadedImg(prevBlob);
                        }
                    });
                } else {
                    revealLoadedImg(prevBlob);
                }
            }
            imgElement.onload = onReadyReveal;
            imgElement.onerror = function () {
                imgElement.onload = null;
                imgElement.onerror = null;
                if (objUrl && objUrl.startsWith('blob:')) {
                    try { URL.revokeObjectURL(objUrl); } catch (e) { }
                }
                if (imgElement.dataset.tempBlobUrl === objUrl) delete imgElement.dataset.tempBlobUrl;
                imgElement.style.opacity = '0';
                var t = imgElement.closest ? imgElement.closest('.thumb') : null;
                if (t) t.classList.remove('loaded');
                if (typeof window.logAppError === 'function') {
                    window.logAppError('Image Crack Error', 'Blob decode failed | ' + (imgElement.getAttribute('data-grid-url') || imgElement.alt || imgElement.id || 'img'));
                }
            };
            imgElement.src = objUrl;
            if (imgElement.complete && imgElement.naturalWidth > 1) {
                onReadyReveal();
            }
        }

        if (hadVisibleImg && typeof Image !== 'undefined') {
            var dec = new Image();
            dec.src = objUrl;
            var decProm = (typeof dec.decode === 'function') ? dec.decode() : new Promise(function (res, rej) { dec.onload = res; dec.onerror = rej; });
            decProm.then(assignObjUrl).catch(assignObjUrl);
        } else {
            assignObjUrl();
        }
    }
};

function deleteImageFromDB(key) {
    window.sessionImageCache.delete(key);

    if (window.designKeyPrefixCache && typeof key === 'string' && key.includes('%2F')) {
        var prefix = key.substring(0, key.lastIndexOf('%2F') + 3);
        if (window.designKeyPrefixCache[prefix]) delete window.designKeyPrefixCache[prefix];
    }
    return getDB().then(db => {
        return new Promise((resolve) => {
            try {
                var tx = db.transaction(storeName, "readwrite");
                var store = tx.objectStore(storeName);
                var req = store.delete(key);
                var done = false;
                req.onsuccess = () => { if (!done) { done = true; resolve(true); } };
                req.onerror = () => { if (!done) { done = true; resolve(false); } };
                tx.onabort = () => { cachedDB = null; if (!done) { done = true; resolve(false); } };
                tx.onerror = () => { cachedDB = null; if (!done) { done = true; resolve(false); } };
            } catch (txErr) { cachedDB = null; resolve(false); }
        });
    }).catch(() => { cachedDB = null; return false; });
}

// List all IndexedDB keys that start with a given prefix string (with in-flight dedup)
function listDBKeysForPrefix(prefix) {
    if (!prefix || typeof prefix !== 'string') return Promise.resolve([]);
    window._idbPrefixInFlight = window._idbPrefixInFlight || {};
    if (window._idbPrefixInFlight[prefix]) return window._idbPrefixInFlight[prefix];
    var prom = getDB().then(db => {
        return new Promise((resolve) => {
            try {
                var tx = db.transaction(storeName, "readonly");
                var store = tx.objectStore(storeName);
                var keys = [];
                var done = false;
                var finish = () => { if (!done) { done = true; resolve(keys); } };
                try {
                    var range = IDBKeyRange.bound(prefix, prefix + '\uffff');
                    var req = store.openKeyCursor(range);
                    req.onsuccess = function (e) {
                        var cursor = e.target.result;
                        if (cursor) {
                            keys.push(cursor.key);
                            cursor.continue();
                        } else {
                            finish();
                        }
                    };
                    req.onerror = () => { cachedDB = null; finish(); };
                } catch (rangeErr) {
                    try {
                        var allReq = store.getAllKeys();
                        allReq.onsuccess = function () {
                            var allK = Array.isArray(allReq.result) ? allReq.result : [];
                            keys = allK.filter(function (k) { return typeof k === 'string' && k.indexOf(prefix) === 0; });
                            finish();
                        };
                        allReq.onerror = () => { finish(); };
                    } catch (e2) { finish(); }
                }
                tx.onabort = () => { cachedDB = null; finish(); };
                tx.onerror = () => { cachedDB = null; finish(); };
            } catch (txErr) { cachedDB = null; resolve([]); }
        });
    }).catch(() => { cachedDB = null; return []; }).finally(() => {
        try { delete window._idbPrefixInFlight[prefix]; } catch (e) { }
    });
    window._idbPrefixInFlight[prefix] = prom;
    return prom;
}

function listAllDBKeys() {
    return getDB().then(db => {
        return new Promise((resolve) => {
            try {
                var tx = db.transaction(storeName, "readonly");
                var store = tx.objectStore(storeName);
                var req = store.getAllKeys();
                var done = false;
                var finish = (res) => { if (!done) { done = true; resolve(res); } };
                req.onsuccess = () => finish(req.result || []);
                req.onerror = () => { cachedDB = null; finish([]); };
                tx.onabort = () => { cachedDB = null; finish([]); };
                tx.onerror = () => { cachedDB = null; finish([]); };
            } catch (txErr) { cachedDB = null; resolve([]); }
        });
    }).catch(() => { cachedDB = null; return []; });
}

window.refreshIdbReadyGridKeys = async function () {
    try {
        var keys = await listAllDBKeys();
        if (Array.isArray(keys)) {
            keys.forEach(function (k) {
                if (typeof k === 'string' && !k.startsWith('http') && typeof window._markIdbGridReady === 'function') {
                    window._markIdbGridReady(k);
                }
            });
            window._idbKeysLoaded = true;
            if (Array.isArray(allProducts) && allProducts.length > 0 && typeof window.applyFilter === 'function') {
                window.applyFilter(true);
            }
        }
    } catch (e) { }
};
setTimeout(function () { if (typeof window.refreshIdbReadyGridKeys === 'function') window.refreshIdbReadyGridKeys(); }, 0);

async function manageProductHDCache(product, action) {
    if (!product) return;
    var zoomUrl = (product.zoomUrl && product.zoomUrl.toLowerCase() !== "none") ? product.zoomUrl : product.gridUrl;

    if (action === 'CACHE') {
        try {
            var bucket = "durga-sarees.firebasestorage.app";
            var fbBase = "https://firebasestorage.googleapis.com/v0/b/" + bucket + "/o/";
            var encPath = decodeURIComponent(zoomUrl).trim().replace(/\\/g, '/').split('/').filter(Boolean).map(s => encodeURIComponent(s.trim())).join('/');
            var listUrl = fbBase + "?prefix=" + encPath + "/&delimiter=/";

            window.fetchWithRetry(listUrl).then(res => res.json()).then(data => {
                if (data && data.items) {
                    async function processCache() {
                        for (const item of data.items) {
                            var fullUrl = fbBase + encodeURIComponent(item.name) + "?alt=media";
                            var blob = await getImageFromDB(fullUrl);
                            if (!blob) {
                                try {
                                    var r = await fetch(fullUrl);
                                    if (r.ok) {
                                        var newBlob = await r.blob();
                                        await saveImageToDB(fullUrl, newBlob);

                                        // 🟢 LIVE UI INJECTION: Update swipe deck instantly
                                        var liveImgs = document.querySelectorAll('img[data-zoom-url="' + fullUrl + '"]');
                                        if (liveImgs.length > 0) {
                                            liveImgs.forEach(img => {
                                                window.renderBlobToImg(img, newBlob);
                                                img.dataset.loadedZoom = 'true';
                                            });
                                        }

                                        // 🟢 LIVE FULLSCREEN INJECTION: Update if user is currently zoomed in
                                        var fsImg = document.getElementById('fsImg');
                                        var fsModal = document.getElementById('fsModal');
                                        if (fsImg && fsModal && fsModal.style.display === 'flex') {
                                            var filename = decodeURIComponent(fullUrl.split('%2F').pop().split('?')[0]);
                                            var dName = filename.substring(0, filename.lastIndexOf('.'));
                                            if (typeof fsDesignId !== 'undefined') {
                                                var isCoverMatch = (fsDesignId === 'DIRECT' || fsDesignId === 'Cover') && /^(01|1|cover)$/i.test(dName);
                                                if (fsDesignId === dName || isCoverMatch) {
                                                    window.renderBlobToImg(fsImg, newBlob);
                                                }
                                            }
                                        }
                                    }
                                } catch (e) { console.warn("Background fetch skipped:", e); }
                            }
                        }
                    }
                    processCache();
                }
            }).catch(e => { console.warn("HD Cache Fetch aborted (Offline/Network Error):", e); return; });
        } catch (e) { console.warn("HD Cache Fetch aborted (Offline/Network Error):", e); return; }
    } else if (action === 'DELETE') {
        if (favorites[product.id] === true) return;
        var totalQty = 0;
        for (var k in cart) {
            if (k.startsWith(product.id + '_')) totalQty += cart[k].qty;
        }
        if (totalQty > 0) return;

        if (!product.zoomUrl || product.zoomUrl === product.gridUrl || product.zoomUrl.toLowerCase() === "none") return;

        var cleanZoom = decodeURIComponent(zoomUrl).trim().replace(/\\/g, '/').split('/').filter(Boolean).map(s => s.trim()).join('/');
        var encZoomPath = cleanZoom.split('/').map(s => encodeURIComponent(s)).join('%2F');
        var bucket = "durga-sarees.firebasestorage.app";
        var fbBase = "https://firebasestorage.googleapis.com/v0/b/" + bucket + "/o/";
        var prefix = fbBase + encZoomPath + "%2F";

        var keys = await listDBKeysForPrefix(prefix);
        for (var i = 0; i < keys.length; i++) {
            await deleteImageFromDB(keys[i]);
        }
    }
}

// 🧠 CORE FIX: Resolves the exact IndexedDB cache key for a given design label
// It ignores file extensions (.jpg vs .webp) and padding (2 vs 02) to guarantee a match
window.findDesignKeyInCache = async function (gridUrl, designLabel) {
    if (!gridUrl || gridUrl.startsWith('http')) return null;

    var cleanGrid = gridUrl.trim().replace(/\\/g, '/').split('/').filter(Boolean).map(s => s.trim()).join('/');
    var encGridPath = cleanGrid.split('/').map(s => encodeURIComponent(s)).join('%2F');
    var bucket = "durga-sarees.firebasestorage.app";
    var fbBase = "https://firebasestorage.googleapis.com/v0/b/" + bucket + "/o/";
    var prefix = fbBase + encGridPath + "%2F";

    if (!window.designKeyPrefixCache) window.designKeyPrefixCache = {};
    if (!window.designKeyPrefixCache[prefix]) {
        window.designKeyPrefixCache[prefix] = await listDBKeysForPrefix(prefix);
    }
    var keys = window.designKeyPrefixCache[prefix];
    if (!keys || keys.length === 0) return null;

    var targetNum = parseInt(String(designLabel).replace(/\D/g, ''));
    var bestKey = null;

    for (var k of keys) {
        var filenameEnc = k.replace(prefix, '').split('?')[0];
        var filename = decodeURIComponent(filenameEnc).toLowerCase();
        var nameWithoutExt = filename.substring(0, filename.lastIndexOf('.'));
        if (!nameWithoutExt) nameWithoutExt = filename;

        // 1. Exact Name Match (e.g. "Red")
        if (nameWithoutExt === String(designLabel).toLowerCase()) return k;

        // 2. Numeric Match (e.g. "2" == "02")
        if (!isNaN(targetNum)) {
            var fileNum = parseInt(nameWithoutExt.replace(/\D/g, ''));
            if (fileNum === targetNum) {
                bestKey = k; // Store it, but keep searching just in case there's an exact match
            }
        }
    }

    return bestKey;
};

function getImageFromDB(key) {
    if (window.sessionImageCache.has(key)) return Promise.resolve(window.sessionImageCache.get(key));
    return getDB().then(db => {
        return new Promise((resolve) => {
            try {
                var tx = db.transaction(storeName, "readonly");
                var store = tx.objectStore(storeName);
                var req = store.get(key);
                var done = false;
                var finish = (val) => { if (!done) { done = true; resolve(val); } };
                req.onsuccess = () => {
                    var blob = req.result;
                    if (blob) {
                        if (!blob.type || blob.type === 'application/octet-stream') {
                            var isWebp = typeof key === 'string' && key.toLowerCase().includes('.webp');
                            blob = new Blob([blob], { type: isWebp ? 'image/webp' : 'image/jpeg' });
                        }
                        if (blob.size === 0) {
                            finish(null);
                            return;
                        }
                        window.sessionImageCache.set(key, blob);
                        if (window.sessionImageCache.size > 300) {
                            window.sessionImageCache.delete(window.sessionImageCache.keys().next().value);
                        }
                    }
                    finish(blob || null);
                };
                req.onerror = () => { cachedDB = null; finish(null); };
                tx.onabort = () => { cachedDB = null; finish(null); };
                tx.onerror = () => { cachedDB = null; finish(null); };
            } catch (txErr) { cachedDB = null; resolve(null); }
        });
    }).catch(e => {
        cachedDB = null;
        console.error("IndexedDB read failed", e);
        return null;
    });
}

function checkImageInDB(key) {
    if (window.sessionImageCache.has(key)) return Promise.resolve(true);
    return getDB().then(db => {
        return new Promise((resolve) => {
            var tx = db.transaction(storeName, "readonly");
            var store = tx.objectStore(storeName);
            var req = store.get(key);
            req.onsuccess = () => {
                var blob = req.result;
                if (blob && blob.size > 0) {
                    resolve(true);
                } else {
                    resolve(false);
                }
            };
            req.onerror = () => resolve(false);
        });
    }).catch(e => {
        return false;
    });
}

function getImagesBatchFromDB(keys) {
    var result = {};
    if (!Array.isArray(keys) || keys.length === 0) return Promise.resolve(result);
    var missingKeys = [];
    keys.forEach(function (k) {
        if (!k) return;
        if (window.sessionImageCache && window.sessionImageCache.has(k)) {
            result[k] = window.sessionImageCache.get(k);
        } else if (missingKeys.indexOf(k) === -1) {
            missingKeys.push(k);
        }
    });
    if (missingKeys.length === 0) return Promise.resolve(result);
    return getDB().then(function (db) {
        return new Promise(function (resolve) {
            try {
                var tx = db.transaction(storeName, "readonly");
                var store = tx.objectStore(storeName);
                var remaining = missingKeys.length;
                var finish = function () { if (--remaining <= 0) resolve(result); };
                missingKeys.forEach(function (k) {
                    var req = store.get(k);
                    req.onsuccess = function () {
                        var blob = req.result;
                        if (blob && blob.size > 0) {
                            if (!blob.type || blob.type === 'application/octet-stream') {
                                var isWebp = typeof k === 'string' && k.toLowerCase().includes('.webp');
                                blob = new Blob([blob], { type: isWebp ? 'image/webp' : 'image/jpeg' });
                            }
                            result[k] = blob;
                            if (window.sessionImageCache) {
                                window.sessionImageCache.set(k, blob);
                                if (window.sessionImageCache.size > 300) {
                                    window.sessionImageCache.delete(window.sessionImageCache.keys().next().value);
                                }
                            }
                        }
                        finish();
                    };
                    req.onerror = finish;
                });
            } catch (txErr) { resolve(result); }
        });
    }).catch(function () { return result; });
}

function getCachedImageBlob(url) {
    return getImageFromDB(url).then(blob => {
        if (blob) return blob;
        if (url.includes('%2F0')) {
            var fallbackUrl = url.replace('%2F0', '%2F');
            return getImageFromDB(fallbackUrl);
        }
        return null;
    });
}



// 🚀 FAST PROGRESSIVE IMAGE LOADER (GRID -> ZOOM)
// ==========================================
// 🛡️ THE FIX: Loads the low-res Grid image instantly, then quietly upgrades to Zoom!
window.renderWebpFromFolder = function (imgElement, gridPath, zoomPath, targetFile) {
    if (!gridPath || gridPath.trim() === "" || gridPath.toLowerCase() === "none") {
        imgElement.src = window.dsMissingImage;
        imgElement.style.opacity = '1';
        var thEmpty = imgElement.closest ? imgElement.closest('.thumb') : null;
        if (thEmpty) thEmpty.classList.add('loaded');
        return;
    }

    var bucket = "durga-sarees.firebasestorage.app";
    var fbBase = "https://firebasestorage.googleapis.com/v0/b/" + bucket + "/o/";
    var encGridPath = gridPath.trim().replace(/\\/g, '/').split('/').filter(Boolean).map(s => encodeURIComponent(s.trim())).join('%2F');
    var encZoomPath = (zoomPath && zoomPath !== "None") ? decodeURIComponent(String(zoomPath)).trim().replace(/\\/g, '/').split('/').filter(Boolean).map(s => encodeURIComponent(s.trim())).join('%2F') : encGridPath;

    var cleanGridKey = gridPath.trim().replace(/\\/g, '/').split('/').filter(Boolean).map(s => s.trim()).join('/');
    var matchedProd = Array.isArray(allProducts) ? allProducts.find(function (ap) {
        return ap && ap.gridUrl && String(ap.gridUrl).trim().replace(/\\/g, '/').split('/').filter(Boolean).map(s => s.trim()).join('/') === cleanGridKey;
    }) : null;
    var fileToFetch = targetFile ? targetFile : (matchedProd ? (window.getMainPageViewedFile ? window.getMainPageViewedFile(matchedProd) : (window.pickMainProductDesignFile ? window.pickMainProductDesignFile(matchedProd) : null)) : null);

    if (!fileToFetch) {
        tryFolderListFallback();
        return;
    }

    var actualUrl = fbBase + encGridPath + "%2F" + encodeURIComponent(fileToFetch) + "?alt=media";
    var lowResUrl = actualUrl;

    var isNativeLoading = (imgElement.getAttribute('src') === actualUrl || imgElement.src === actualUrl);
    var isExplicitDesign = Boolean(targetFile);
    var cacheKey = isExplicitDesign ? lowResUrl : gridPath;

    function isPlaceholder() {
        if (!imgElement.src) return true;
        if (imgElement.src.startsWith('data:')) return true;
        if (imgElement.src.includes('dsMissingImage')) return true;
        if (imgElement.complete && imgElement.naturalWidth <= 1) return true;
        return false;
    }

    // Check IndexedDB FIRST (0ms local blob) — check Zoom in IDB first so already-cached items match Product Page sharpness immediately
    var idbLookupPromise = (async function () {
        if (zoomPath && String(zoomPath).toLowerCase() !== "none" && encZoomPath !== encGridPath) {
            var zBase = fbBase + encZoomPath + "%2F" + encodeURIComponent(fileToFetch) + "?alt=media";
            var zAlt = /\.webp\?alt=media/i.test(zBase) ? zBase.replace(/\.webp\?alt=media/i, '.jpg?alt=media') : zBase.replace(/\.(jpg|jpeg|png)\?alt=media/i, '.webp?alt=media');
            var zPad = (/^\d+\./.test(fileToFetch) && fileToFetch.replace(/\D/g, '').length === 1) ? (fbBase + encZoomPath + "%2F0" + encodeURIComponent(fileToFetch) + "?alt=media") : null;
            var zb = await getImageFromDB(zBase);
            if (!zb && zAlt) zb = await getImageFromDB(zAlt);
            if (!zb && zPad) zb = await getImageFromDB(zPad);
            if (zb) return { blob: zb, isZoom: true };
        }
        var cInfo0 = window.dsCoverTimeCache ? (window.dsCoverTimeCache[gridPath] || window.dsCoverTimeCache[cleanGridKey]) : null;
        var cFile0 = (typeof cInfo0 === 'object' && cInfo0) ? cInfo0.file : null;
        var covMatchesRequested = Boolean(cFile0 && window.isSameDesign && window.isSameDesign(cFile0, fileToFetch));
        var eb0 = await getImageFromDB(cacheKey);
        if (!eb0 && lowResUrl !== cacheKey) eb0 = await getImageFromDB(lowResUrl);
        if (eb0 && (isExplicitDesign || covMatchesRequested || !cFile0)) {
            return { blob: eb0, isZoom: false };
        }
        if (covMatchesRequested || (!cFile0 && !isExplicitDesign)) {
            var gb0 = await getImageFromDB(gridPath);
            if (!gb0 && cleanGridKey !== gridPath) gb0 = await getImageFromDB(cleanGridKey);
            if (gb0) return { blob: gb0, isZoom: false };
        }
        return null;
    })();

    idbLookupPromise.then(function (hit) {
        if (imgElement.dataset.slideIdx && imgElement.dataset.slideIdx !== '0') return;
        if (hit && hit.blob && hit.isZoom) {
            imgElement.dataset.zoomActive = '1';
            imgElement.dataset.cropped = 'true';
            var cNode = imgElement.closest ? imgElement.closest('.card') : null;
            if (cNode) cNode._zoomLoadedSlideKey = '0|' + fileToFetch;
            window.renderBlobToImg(imgElement, hit.blob);
            return;
        }
        var cleanGridDisp = decodeURIComponent(encGridPath.replace(/%2F/g, '/'));
        var cleanZoomDisp = decodeURIComponent(encZoomPath.replace(/%2F/g, '/'));
        var hasDistinctZoom = Boolean(zoomPath && String(zoomPath).toLowerCase() !== 'none' && cleanZoomDisp.toLowerCase() !== cleanGridDisp.toLowerCase() && !/^grid\//i.test(cleanZoomDisp));
        var zoomMissKey = cleanZoomDisp + '|' + fileToFetch;
        window._zoomMissCache = window._zoomMissCache || {};
        window._loggedZoomFallbacks = window._loggedZoomFallbacks || {};
        window._gridZoomNetInFlight = window._gridZoomNetInFlight || 0;
        if (hasDistinctZoom && !window._zoomMissCache[zoomMissKey] && (typeof navigator === 'undefined' || navigator.onLine !== false) && (!(hit && hit.blob) || window._gridZoomNetInFlight < 4)) {
            var zFetchUrl = fbBase + encZoomPath + "%2F" + encodeURIComponent(fileToFetch) + "?alt=media";
            var zFetchAlt = /\.webp\?alt=media/i.test(zFetchUrl) ? zFetchUrl.replace(/\.webp\?alt=media/i, '.jpg?alt=media') : zFetchUrl.replace(/\.(jpg|jpeg|png)\?alt=media/i, '.webp?alt=media');
            var zRendered = false;
            var gridFallbackShown = false;
            function showGridHitOrNet() {
                if (zRendered || gridFallbackShown) return;
                gridFallbackShown = true;
                if (hit && hit.blob) {
                    window.renderBlobToImg(imgElement, hit.blob);
                } else {
                    loadFromNetwork();
                }
            }
            var earlyTimer = (hit && hit.blob) ? setTimeout(showGridHitOrNet, 180) : null;
            (async function () {
                window._gridZoomNetInFlight++;
                try {
                    var zTries = [zFetchUrl];
                    if (zFetchAlt && zTries.indexOf(zFetchAlt) === -1) zTries.push(zFetchAlt);
                    var zBlob = null;
                    var saw404 = false;
                    var sawNetErr = false;
                    for (var zi = 0; zi < zTries.length; zi++) {
                        if (imgElement.dataset.slideIdx && imgElement.dataset.slideIdx !== '0') return;
                        var zr = await fetch(zTries[zi]).catch(function () { sawNetErr = true; return null; });
                        if (zr && zr.ok) {
                            var zb = await zr.blob().catch(function () { return null; });
                            if (zb && zb.size > 0) { zBlob = zb; break; }
                        } else if (zr && zr.status === 404) {
                            saw404 = true;
                        } else {
                            sawNetErr = true;
                        }
                    }
                    if (earlyTimer) clearTimeout(earlyTimer);
                    if (zBlob && imgElement.isConnected && (!imgElement.dataset.slideIdx || imgElement.dataset.slideIdx === '0')) {
                        zRendered = true;
                        imgElement.dataset.zoomActive = '1';
                        imgElement.dataset.cropped = 'true';
                        var cZ = imgElement.closest ? imgElement.closest('.card') : null;
                        if (cZ) cZ._zoomLoadedSlideKey = '0|' + fileToFetch;
                        window.renderBlobToImg(imgElement, zBlob);
                        return;
                    }
                    if (saw404 && !sawNetErr) {
                        window._zoomMissCache[zoomMissKey] = true;
                    }
                } catch (ze) {
                    if (earlyTimer) clearTimeout(earlyTimer);
                } finally {
                    window._gridZoomNetInFlight = Math.max(0, (window._gridZoomNetInFlight || 1) - 1);
                }
                showGridHitOrNet();
            })();
            return;
        }
        if (hit && hit.blob) {
            window.renderBlobToImg(imgElement, hit.blob);
        } else {
            loadFromNetwork();
        }
    }).catch(function () { loadFromNetwork(); });

    function cacheNativeImageToDB(url, key) {
        fetch(url, { cache: 'force-cache' }).then(res => res.blob()).then(blob => {
            if (blob.size > 0 && typeof saveImageToDB === 'function') {
                saveImageToDB(key, blob);
                if (key !== gridPath) saveImageToDB(gridPath, blob);
                if (!window.dsCoverTimeCache) window.dsCoverTimeCache = {};
                window.dsCoverTimeCache[gridPath] = { file: fileToFetch, time: Date.now() };
                try { localStorage.setItem("dsCoverTimeCache", JSON.stringify(window.dsCoverTimeCache)); } catch (e) { }
            }
        }).catch(err => { });
    }

    function showPlaceholder(err) {
        imgElement.onerror = null;
        window.brokenImagesMap = window.brokenImagesMap || {};
        window.brokenImagesMap[gridPath] = true;
        var reason = (err && err.message) ? err.message : 'Unknown HTTP/Network Error';
        var isConfirmedEmpty = reason.includes('Folder list empty');
        if (isConfirmedEmpty) {
            window.emptyFolderMap = window.emptyFolderMap || {};
            window.emptyFolderMap[gridPath] = true;
        }
        var cardEl = imgElement && imgElement.closest ? imgElement.closest('.card') : null;
        if ((window.isSuperAdmin || window.isAdmin || window.isStaff) || !cardEl) {
            imgElement.src = window.dsMissingImage;
            imgElement.style.opacity = '1';
            var thFail = imgElement.closest ? imgElement.closest('.thumb') : null;
            if (thFail) thFail.classList.add('loaded');
        } else if (isConfirmedEmpty && !targetFile) {
            cardEl.style.display = 'none';
        }
        window._loggedEmptyFolders = window._loggedEmptyFolders || {};
        var logKey = gridPath + '|' + reason;
        if (!window._loggedEmptyFolders[logKey]) {
            window._loggedEmptyFolders[logKey] = true;
            if (typeof window.logAppError === 'function' && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
                window.logAppError('Image Load Failed', 'Grid: ' + gridPath + ' | Reason: ' + reason);
            }
        }
    }

    // Strip Excel 'ready' logic - always discover files from Firebase folder listing
    function tryToLoadLatestReadyDesign() {
        tryFolderListFallback();
    }

    // 🔄 LAST RESORT: Call Firebase list API to discover actual filenames (Grid -> Zoom -> Jpg fallback)
    function tryFolderListFallback() {
        var fmtFolders = window.getProductFormatFolders ? window.getProductFormatFolders({ gridUrl: gridPath, zoomUrl: zoomPath }) : { grid: gridPath, zoom: zoomPath, jpgAll: [] };
        var cleanPrimaryGrid = (fmtFolders.grid || gridPath).trim().replace(/\\/g, '/').split('/').filter(Boolean).join('/');
        var candidateFolders = [cleanPrimaryGrid];
        if (fmtFolders.zoom && candidateFolders.indexOf(fmtFolders.zoom) === -1) candidateFolders.push(fmtFolders.zoom);
        if (Array.isArray(fmtFolders.jpgAll)) {
            fmtFolders.jpgAll.forEach(function (jf) {
                if (jf && candidateFolders.indexOf(jf) === -1) candidateFolders.push(jf);
            });
        }

        function listFolderItems(folderPath) {
            var lp = folderPath.split('/').filter(Boolean).map(function (s) { return encodeURIComponent(s.trim()); }).join('/') + '/';
            var lu = "https://firebasestorage.googleapis.com/v0/b/" + bucket + "/o?prefix=" + lp + "&delimiter=/";
            if (window.dsFolderCache && Array.isArray(window.dsFolderCache[lu]) && window.dsFolderCache[lu].length > 0) {
                return Promise.resolve({ folder: folderPath, listUrl: lu, items: window.dsFolderCache[lu], fromCache: true });
            }
            return window.fetchWithRetry(lu).then(function (res) {
                if (!res || !res.ok) return { folder: folderPath, listUrl: lu, items: [], failed: true };
                return res.json().then(function (data) {
                    var items = data.items || [];
                    if (folderPath === cleanPrimaryGrid || items.length > 0) {
                        if (!window.dsFolderCache) window.dsFolderCache = {};
                        window.dsFolderCache[lu] = items;
                        try { localStorage.setItem("dsFolderCache", JSON.stringify(window.dsFolderCache)); } catch (e) { }
                    }
                    return { folder: folderPath, listUrl: lu, items: items };
                });
            }).catch(function () { return { folder: folderPath, listUrl: lu, items: [], failed: true }; });
        }

        function pickAndRender(resObj) {
            var items = (resObj && resObj.items) || [];
            var files = items
                .map(function (item) { return item.name.substring(item.name.lastIndexOf('/') + 1); })
                .filter(function (f) { return /\.(webp|jpg|jpeg|png)$/i.test(f) && !(window.isLegacyCoverName ? window.isLegacyCoverName(f) : /^(cover|cover1)\./i.test(f)); });

            if (files.length === 0) return false;

            var chosenFile = matchedProd && typeof window.pickMainProductDesignFile === 'function'
                ? window.pickMainProductDesignFile(matchedProd, files)
                : files[0];
            if (!chosenFile) chosenFile = files[0];
            var cardNode = imgElement && imgElement.closest ? imgElement.closest('.card') : null;
            if (cardNode && chosenFile) {
                cardNode.dataset.slideDesign = chosenFile.replace(/\.[^/.]+$/, '');
            }
            if (imgElement && chosenFile) {
                imgElement.setAttribute('data-cover-file', chosenFile);
            }

            var foundFolderEnc = resObj.folder.split('/').filter(Boolean).map(function (s) { return encodeURIComponent(s.trim()); }).join('%2F');
            var firstUrl = fbBase + foundFolderEnc + "%2F" + encodeURIComponent(chosenFile) + "?alt=media";
            getImageFromDB(firstUrl).then(function (blob) {
                if (blob) {
                    window.renderBlobToImg(imgElement, blob);
                } else if (typeof navigator === 'undefined' || navigator.onLine !== false) {
                    fetch(firstUrl).then(function (r) { return (r && r.ok) ? r.blob() : null; }).then(function (b) {
                        if (b && b.size > 0) {
                            if (resObj.folder === cleanPrimaryGrid && typeof saveImageToDB === 'function') {
                                saveImageToDB(firstUrl, b);
                                saveImageToDB(gridPath, b);
                            }
                            window.renderBlobToImg(imgElement, b);
                        } else {
                            showPlaceholder(new Error("Fallback fetch empty/404: " + firstUrl));
                        }
                    }).catch(function () {
                        showPlaceholder(new Error("Image element onload onerror triggered"));
                    });
                }
            });
            return true;
        }

        (async function () {
            var hadFetchFailure = false;
            for (var fi = 0; fi < candidateFolders.length; fi++) {
                var resObj = await listFolderItems(candidateFolders[fi]);
                if (resObj && resObj.failed) hadFetchFailure = true;
                if (pickAndRender(resObj)) return;
            }
            showPlaceholder(new Error(hadFetchFailure ? "Network list failed" : "Folder list empty"));
        })();
    }

    function loadFromNetwork() {
        var fallbackQueue = [fileToFetch];
        var queueIndex = 0;

        async function fetchImageSecurely(targetUrl) {
            try {
                var res = await window.fetchWithRetry(targetUrl);
                if (res.ok) {
                    var blob = await res.blob();
                    if (blob.size === 0) throw new Error("Empty image blob");
                    await saveImageToDB(cacheKey, blob);
                    await saveImageToDB(gridPath, blob);
                    if (!window.dsCoverTimeCache) window.dsCoverTimeCache = {};
                    window.dsCoverTimeCache[gridPath] = { file: fileToFetch, time: Date.now() };
                    try { localStorage.setItem("dsCoverTimeCache", JSON.stringify(window.dsCoverTimeCache)); } catch (e) { }
                    window.renderBlobToImg(imgElement, blob);
                } else {
                    throw new Error("HTTP Status " + res.status);
                }
            } catch (err) {
                queueIndex++;
                if (queueIndex < fallbackQueue.length) {
                    var nextUrl = fbBase + encGridPath + "%2F" + encodeURIComponent(fallbackQueue[queueIndex]) + "?alt=media";
                    fetchImageSecurely(nextUrl);
                } else {
                    tryFolderListFallback();
                }
            }
        }
        fetchImageSecurely(lowResUrl);
    }
};

// ====================================
// EXACT UI RESTORATION (MRP, PACKING, ADD BTN)
// ====================================
function buildCardDetails(p) {
    var totalQty = 0;
    for (var k in cart) { if (cart[k].p.id === p.id) totalQty += parseInt(cart[k].qty) || 0; }

    var coverKey = p.id + '_DIRECT';
    var coverQty = cart[coverKey] ? parseInt(cart[coverKey].qty) || 0 : 0;

    var effPrice = window.getProductEffectivePrice ? window.getProductEffectivePrice(p) : (parseInt(p.price) || 0);
    var parsedPrice = parseInt(effPrice) || 0;
    var displayMrp = parseInt(p.mrp) || Math.round(parsedPrice / 0.70);
    var offPercent = displayMrp > parsedPrice ? Math.round(((displayMrp - parsedPrice) / displayMrp) * 100) : 30;
    var favClass = (favorites[p.id] || (p.docId && favorites[p.docId])) ? "fas fa-heart fav-active" : "far fa-heart fav-inactive";

    var tierBadge = '';
    var myCd = {};
    try { myCd = JSON.parse(localStorage.getItem('dsCustomerDetails') || '{}'); } catch (e) { }
    var isApprovedCust = Boolean(myCd.isApproved === true || myCd.approvalStatus === 'approved');
    var hasCustomTier = Boolean(myCd.pricingTier === 'b2b' || myCd.pricingTier === 'super_b2b');
    var showBadge = Boolean((window.hasCRMAccess && window.hasCRMAccess()) || isApprovedCust || hasCustomTier);

    var currentEffectiveTier = window.activePricingTier || 'retail';
    if (!window.hasCRMAccess || !window.hasCRMAccess()) {
        var rawAssignedB = myCd.pricingTier || (isApprovedCust ? 'b2b' : 'retail');
        var assignedTier = (rawAssignedB === 'super_b2b' || rawAssignedB === 'b2b') ? rawAssignedB : 'retail';
        var custMode = localStorage.getItem('ds_customer_price_mode') || 'wholesale';
        currentEffectiveTier = (custMode === 'retail') ? 'retail' : assignedTier;
    }
    var isWholesaleTier = (currentEffectiveTier === 'b2b' || currentEffectiveTier === 'super_b2b');

    if (showBadge) {
        if (currentEffectiveTier === 'super_b2b' && (p.superB2bPrice > 0 || p.b2bPrice > 0)) {
            tierBadge = '<span style="font-size:9px; background:#fef3c7; color:#92400e; font-weight:800; padding:1px 4px; border-radius:3px; margin-left:3px;">SPECIAL</span>';
        } else if (currentEffectiveTier === 'b2b' && p.b2bPrice > 0) {
            tierBadge = '<span style="font-size:9px; background:#dbeafe; color:#1e40af; font-weight:800; padding:1px 4px; border-radius:3px; margin-left:3px;">B2B</span>';
        }
    }

    var h = [];
    h.push('<div style="display:flex; align-items:center; width:100%; gap:4px; overflow:hidden;">');
    h.push('<div class="ci-brand" onclick="' + (window.isGuestListMode ? 'window.promptGuestAppDownload(\'' + esc(p.name).replace(/'/g, "\\'") + '\', event)' : 'window.openProductDetailsModal(\'' + p.id + '\', event)') + '" style="flex:1 1 0; min-width:0; white-space:nowrap; overflow:hidden; text-overflow:clip; margin:0; cursor:pointer;">' + esc(p.name) + '</div>');

    if (window.isGuestListMode) {
        h.push('</div>');
        if (p.fabric) h.push('<div class="ci-fabric" style="margin-top:0;">' + esc(p.fabric) + '</div>');
        return h.join('');
    }

    var packLen = String(p.packing || "1").length;
    var displayLen = Math.min(packLen, 8);
    h.push('<input type="text" class="pack-input-inline" value="' + esc(p.packing) + '" readonly onclick="event.stopPropagation()" style="flex-shrink:0; text-align:right; width:' + (displayLen + 0.5) + 'ch !important; min-width:1ch !important; max-width:7.5ch !important; font-size:11px !important; padding:0; margin:0;">');
    h.push('<div class="fav-btn-inline" style="flex-shrink:0; padding-left:0;" onclick="toggleFav(\'' + p.id + '\', event)"><i class="' + favClass + '"></i></div>');
    h.push('</div>');

    h.push('<div class="ci-fabric" style="margin-top:0;">' + esc(p.fabric) + '</div>');
    h.push('<div style="display:flex; justify-content:space-between; align-items:center; margin-top:0; width:100%; gap:2px;">');

    // Left side: Price, MRP, OFF (hide MRP & % OFF when B2B or Special tier is active)
    h.push('<div style="display:flex; align-items:center; gap:4px; flex:1; min-width:0; overflow:hidden; white-space:nowrap;">');
    h.push('<span style="font-weight:700; font-size:14px; color:#282c3f;">₹' + parsedPrice + tierBadge + '</span>');
    if (!isWholesaleTier && displayMrp > 0) h.push('<span style="font-size:10px; color:#94969f; text-decoration:line-through; flex-shrink:1; text-overflow:ellipsis; overflow:hidden;">₹' + displayMrp + '</span>');
    if (!isWholesaleTier && offPercent > 0) h.push('<span style="font-size:10px; color:#ff905a; font-weight:700; flex-shrink:0;">' + offPercent + '% OFF</span>');
    h.push('</div>');

    // Right side: ADD / QTY
    h.push('<div style="flex-shrink:0;">');
    var isItemPacked = (p.totalStock === 0) || (p.stock && p.stock['FULLY_PACKED'] === 1);
    if (isItemPacked) {
        h.push('<div style="background: red; color: white; padding: 4px 8px; border-radius: 4px; font-weight: bold; font-size: 11px;">PACKED</div>');
    } else if (coverQty === 0 || isNaN(coverQty)) {
        h.push('<div class="add-btn-clean" onclick="chgMainRow(\'' + p.id + '\', 1); event.stopPropagation();">ADD</div>');
    } else {
        h.push('<div class="qty-clean" onclick="event.stopPropagation()">');
        h.push('<button onclick="chgMainRow(\'' + p.id + '\', -1)">−</button>');
        h.push('<input type="number" id="mqty-' + p.id + '" value="' + coverQty + '" readonly>');
        h.push('<button onclick="chgMainRow(\'' + p.id + '\', 1)">+</button>');
        h.push('</div>');
    }
    h.push('</div>');
    h.push('</div>');
    return h.join('');
}

function refreshCardUI(pid) {
    var p = allProducts.find(x => x.id === pid);
    if (!p) return;
    var wrap = document.getElementById('detail-wrap-' + pid);
    if (wrap) wrap.innerHTML = buildCardDetails(p);

    var totalQty = 0;
    for (var k in cart) { if (cart[k].p.id === pid) totalQty += parseInt(cart[k].qty) || 0; }
    var badge = document.getElementById('badge-' + pid);
    if (badge) {
        if (totalQty > 0) { badge.innerText = totalQty + ' in cart'; badge.style.display = 'block'; }
        else { badge.style.display = 'none'; }
    }
    updateCartHeader();
}

window.resolveImageUrlSync = function (p) {
    var gridPath = p.gridUrl;
    if (!gridPath || gridPath.trim() === "" || gridPath.toLowerCase() === "none") {
        return window.dsMissingImage || "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
    }
    var bucket = "durga-sarees.firebasestorage.app";
    var fbBase = "https://firebasestorage.googleapis.com/v0/b/" + bucket + "/o/";
    var encGridPath = gridPath.trim().replace(/\\/g, '/').split('/').filter(Boolean).map(s => encodeURIComponent(s.trim())).join('%2F');
    var fileToFetch = (window.getMainPageViewedFile ? window.getMainPageViewedFile(p) : null) || (window.pickMainProductDesignFile ? window.pickMainProductDesignFile(p) : null) || "01.webp";
    return fbBase + encGridPath + "%2F" + encodeURIComponent(fileToFetch) + "?alt=media";
};

function renderProductGrid(products) {
    const gridEl = document.getElementById("grid");
    if (!gridEl) return;

    if (!products || products.length === 0) {
        if (typeof showOnlyFavs !== 'undefined' && showOnlyFavs) {
            var activeLName = (window.getActiveFavListName ? window.getActiveFavListName() : 'Favorites');
            gridEl.innerHTML = '<div style="grid-column: 1/-1; padding: 40px 20px; text-align:center; width:100%; color:#64748b;"><i class="far fa-heart" style="font-size:28px; color:#f43f5e; margin-bottom:8px;"></i><div style="font-weight:bold; color:#0f172a; margin-bottom:4px;">"' + esc(activeLName) + '" is empty</div><div style="font-size:12px; margin-bottom:12px;">Browse catalog &amp; tap ♥ on items to add them to this list.</div><button type="button" onclick="toggleFavView()" style="background:var(--myntra-pink); color:#fff; border:none; padding:8px 16px; border-radius:20px; font-weight:bold; font-size:12px; cursor:pointer;">Browse Catalog</button></div>';
        } else {
            gridEl.innerHTML = '<div style="grid-column: 1/-1; padding: 40px; text-align:center; width:100%;">No items available.</div>';
        }
        return;
    }

    // Sort products primarily by category (alphabetically), and secondarily by the active sort rule
    var sorted = [...products].sort((a, b) => {
        var timeA = new Date(a.updateTime || 0).getTime();
        var timeB = new Date(b.updateTime || 0).getTime();
        var isARecent = (Date.now() - timeA) < 15 * 60 * 1000;
        var isBRecent = (Date.now() - timeB) < 15 * 60 * 1000;

        // --- ADMIN & INVENTORY: OUT OF STOCK & FULLY PACKED ALWAYS TO BOTTOM ---
        var aOutOfStock = (a.totalStock === 0 || (a.stock && a.stock['FULLY_PACKED'] === 1));
        var bOutOfStock = (b.totalStock === 0 || (b.stock && b.stock['FULLY_PACKED'] === 1));
        if (aOutOfStock && !bOutOfStock) return 1;
        if (!aOutOfStock && bOutOfStock) return -1;

        // --- NO DESIGNS (NO IMAGES OR ONLY COVER) TO BOTTOM (Before Out of Stock) ---
        var aHasDesigns = (a.stock && Object.keys(a.stock).filter(k => k !== 'DIRECT' && k !== 'FULLY_PACKED' && !k.toLowerCase().startsWith('cover')).length > 0);
        var bHasDesigns = (b.stock && Object.keys(b.stock).filter(k => k !== 'DIRECT' && k !== 'FULLY_PACKED' && !k.toLowerCase().startsWith('cover')).length > 0);

        if (!aHasDesigns && bHasDesigns) return 1;
        if (aHasDesigns && !bHasDesigns) return -1;

        // --- BROKEN IMAGES: JUST ABOVE OUT OF STOCK ---
        window.brokenImagesMap = window.brokenImagesMap || {};
        var aBroken = !isARecent && (window.brokenImagesMap[a.gridUrl] === true || (!a.gridUrl || String(a.gridUrl).trim() === "" || String(a.gridUrl).toLowerCase() === "none"));
        var bBroken = !isBRecent && (window.brokenImagesMap[b.gridUrl] === true || (!b.gridUrl || String(b.gridUrl).trim() === "" || String(b.gridUrl).toLowerCase() === "none"));
        if (aBroken && !bBroken) return 1;
        if (!aBroken && bBroken) return -1;

        // Secondary sort: Selected sorting rule
        if (currentSort === 'priceAsc') {
            var pa = window.getProductEffectivePrice ? window.getProductEffectivePrice(a) : a.price;
            var pb = window.getProductEffectivePrice ? window.getProductEffectivePrice(b) : b.price;
            return pa - pb;
        } else if (currentSort === 'priceDesc') {
            var pa2 = window.getProductEffectivePrice ? window.getProductEffectivePrice(a) : a.price;
            var pb2 = window.getProductEffectivePrice ? window.getProductEffectivePrice(b) : b.price;
            return pb2 - pa2;
        } else if (currentSort === 'new') {
            var timeA = new Date(a.updateTime || 0).getTime();
            var timeB = new Date(b.updateTime || 0).getTime();
            return timeB - timeA;
        } else {
            return 0;
        }
    });

    window._skipGridAutoCrop = sorted.length > 40;

    // Advanced Auto-Cropper: Scans downscaled image pixels to remove white borders without jank
    window.autoCropImage = function (img) {
        if (!img || img.dataset.cropped === "true") return;
        if (!img.complete || img.naturalWidth === 0) return;
        if (img.src && img.src.includes('data:image')) return;
        if (window._skipGridAutoCrop && img.classList && img.classList.contains('lazy-grid-img')) {
            img.dataset.cropped = "true";
            return;
        }

        var h = Math.min(img.naturalHeight, 64);
        var w = Math.max(1, Math.round(img.naturalWidth * (h / img.naturalHeight)));
        var canvas = document.createElement('canvas');
        var ctx = canvas.getContext('2d');
        canvas.width = w;
        canvas.height = h;

        try {
            ctx.drawImage(img, 0, 0, w, h);
            var imgData = ctx.getImageData(0, 0, w, h).data;
        } catch (e) { return; } // Silently fail on CORS

        var top = 0, bottom = h;

        // Scan for top content (ignore rows that are >60% white)
        for (var y = 0; y < h; y++) {
            var bg = 0, chk = 0;
            for (var x = 0; x < w; x += 2) {
                var i = (y * w + x) * 4;
                if (imgData[i] > 230 && imgData[i + 1] > 230 && imgData[i + 2] > 230) bg++;
                chk++;
            }
            if (chk > 0 && bg / chk < 0.6) { top = y; break; }
        }
        // Scan for bottom content
        for (var y = h - 1; y >= 0; y--) {
            var bg = 0, chk = 0;
            for (var x = 0; x < w; x += 2) {
                var i = (y * w + x) * 4;
                if (imgData[i] > 230 && imgData[i + 1] > 230 && imgData[i + 2] > 230) bg++;
                chk++;
            }
            if (chk > 0 && bg / chk < 0.6) { bottom = y; break; }
        }

        var contentH = bottom - top;
        if (contentH > 0 && contentH < h) {
            var scale = Math.min(h / contentH, 1.35); // Max 35% zoom
            if (scale > 1.02) {
                var contentCenterY = top + (contentH / 2);
                var imgCenterY = h / 2;
                var yOffset = ((imgCenterY - contentCenterY) / h) * 100;
                img.style.transform = 'scale(' + scale + ') translateY(' + yOffset + '%)';
                img.style.transformOrigin = 'center center';
            }
        }
        img.dataset.cropped = "true";
    };

    // Main-page card slides + 300ms dwell Zoom helpers (read-only internal storage + bounded transient RAM, 0 new storage usage)
    window._mainSlideMemCache = {};
    window._mainZoomLru = [];
    window._mainZoomFetchingCount = 0;

    function _normGridFolder(g) {
        return String(g || '').trim().replace(/\\/g, '/').split('/').filter(Boolean).map(function (s) { return s.trim(); }).join('/');
    }

    function _getRawImageFromIDB(key) {
        if (!key) return Promise.resolve(null);
        if (window.sessionImageCache && window.sessionImageCache.has(key)) {
            return Promise.resolve(window.sessionImageCache.get(key));
        }
        return getDB().then(function (db) {
            return new Promise(function (resolve) {
                try {
                    var tx = db.transaction(storeName, "readonly");
                    var store = tx.objectStore(storeName);
                    var req = store.get(key);
                    var done = false;
                    var finish = function (val) { if (!done) { done = true; resolve(val); } };
                    req.onsuccess = function () { finish(req.result || null); };
                    req.onerror = function () { cachedDB = null; finish(null); };
                    tx.onabort = function () { cachedDB = null; finish(null); };
                    tx.onerror = function () { cachedDB = null; finish(null); };
                } catch (txErr) { cachedDB = null; resolve(null); }
            });
        }).catch(function () { cachedDB = null; return null; });
    }

    function _renderIgDotsHtml(total, activeIdx) {
        if (!total || total <= 1) return '';
        var maxVisible = 6;
        var start = 0;
        if (total > maxVisible) {
            start = Math.max(0, Math.min(total - maxVisible, activeIdx - Math.floor(maxVisible / 2)));
        }
        var end = Math.min(total, start + maxVisible);
        var dots = [];
        for (var i = start; i < end; i++) {
            var isAct = (i === activeIdx);
            var isEdgeSmall = (total > maxVisible) && ((i === start && start > 0) || (i === end - 1 && end < total));
            dots.push('<span class="ds-ig-dot' + (isAct ? ' active' : '') + (isEdgeSmall ? ' small' : '') + '"></span>');
        }
        return dots.join('');
    }

    function _buildSlidesFromNames(p, rawFileNames) {
        var isPackedProduct = (p.totalStock === 0 || (p.stock && p.stock['FULLY_PACKED'] === 1));
        var validItems = [];
        var seen = new Set();

        (rawFileNames || []).forEach(function (fn) {
            if (!fn) return;
            var clean = String(fn).trim();
            if (!clean) return;
            if (!/\.(webp|jpg|jpeg|png)$/i.test(clean)) clean = clean + '.webp';
            var stem = clean.replace(/\.[^/.]+$/, '').trim();
            var low = stem.toLowerCase();
            if (!stem || low === 'direct' || low === 'fully_packed' || (window.isLegacyCoverName ? window.isLegacyCoverName(low) : /^cover1?$/i.test(low))) return;
            if (seen.has(low)) return;
            if (!isPackedProduct && typeof window.getRobustStock === 'function' && window.getRobustStock(p, stem) <= 0) {
                return;
            }
            seen.add(low);
            validItems.push({ fileName: clean, designName: stem });
        });

        validItems.sort(function (a, b) {
            var covStem = p.coverDesign ? String(p.coverDesign).replace(/\.[^/.]+$/, '').trim().toLowerCase() : '';
            if (covStem) {
                var aCov = (typeof window.isSameDesign === 'function') ? window.isSameDesign(a.designName, covStem) : (a.designName.toLowerCase() === covStem);
                var bCov = (typeof window.isSameDesign === 'function') ? window.isSameDesign(b.designName, covStem) : (b.designName.toLowerCase() === covStem);
                if (aCov && !bCov) return -1;
                if (!aCov && bCov) return 1;
            }
            var nA = parseInt(a.designName.replace(/\D/g, ''), 10);
            var nB = parseInt(b.designName.replace(/\D/g, ''), 10);
            if (!isNaN(nA) && !isNaN(nB) && nA !== nB) return nA - nB;
            return a.designName.localeCompare(b.designName);
        });

        if (validItems.length === 0) {
            var fbFile = (window.pickMainProductDesignFile ? window.pickMainProductDesignFile(p) : null) || '01.webp';
            return [{ fileName: fbFile, designName: fbFile.replace(/\.[^/.]+$/, '') }];
        }

        var chosenMain = (window.pickMainProductDesignFile ? window.pickMainProductDesignFile(p, validItems.map(function (it) { return it.fileName; })) : null) || validItems[0].fileName;
        var chosenIdx = validItems.findIndex(function (it) {
            return (typeof window.isSameDesign === 'function' && window.isSameDesign(it.fileName, chosenMain))
                || it.fileName.toLowerCase() === String(chosenMain || '').toLowerCase();
        });
        if (chosenIdx > 0) {
            var headSlide = validItems.splice(chosenIdx, 1)[0];
            validItems.unshift(headSlide);
        }
        return isPackedProduct ? [validItems[0]] : validItems;
    }

    function _getMainCardSlidesSync(p) {
        if (!p || !p.gridUrl || String(p.gridUrl).toLowerCase() === 'none') return [];
        if (window._mainSlideMemCache[p.id]) return window._mainSlideMemCache[p.id];

        var cleanGrid = _normGridFolder(p.gridUrl);
        if (!cleanGrid) return [];
        var bucket = "durga-sarees.firebasestorage.app";
        var encGrid = cleanGrid.split('/').map(encodeURIComponent).join('%2F');
        var listUrl = "https://firebasestorage.googleapis.com/v0/b/" + bucket + "/o?prefix=" + encGrid + "/&delimiter=/";

        var names = [];
        if (window.dsFolderCache && Array.isArray(window.dsFolderCache[listUrl])) {
            names = window.dsFolderCache[listUrl].map(function (it) {
                return it && it.name ? it.name.substring(it.name.lastIndexOf('/') + 1) : '';
            }).filter(Boolean);
        } else if (window.dsMasterCache && window.dsMasterCache[cleanGrid]) {
            names = String(window.dsMasterCache[cleanGrid]).split(',').map(function (s) { return s.trim(); }).filter(Boolean);
        } else if (Array.isArray(p.storageDesigns) && p.storageDesigns.length > 0) {
            names = p.storageDesigns.slice();
        } else if (p.ready && String(p.ready).trim()) {
            names = String(p.ready).split(',').map(function (s) { return s.trim(); }).filter(Boolean);
        } else if (p.stock) {
            names = Object.keys(p.stock);
        }

        var slides = _buildSlidesFromNames(p, names);
        if (slides.length > 1) window._mainSlideMemCache[p.id] = slides;
        return slides;
    }

    async function _getMainCardSlidesAsync(p) {
        var syncSlides = _getMainCardSlidesSync(p);
        if (syncSlides.length > 1) return syncSlides;
        if (!p || !p.gridUrl || String(p.gridUrl).toLowerCase() === 'none') return syncSlides;

        var cleanGrid = _normGridFolder(p.gridUrl);
        var bucket = "durga-sarees.firebasestorage.app";
        var fbBase = "https://firebasestorage.googleapis.com/v0/b/" + bucket + "/o/";
        var encGrid = cleanGrid.split('/').map(encodeURIComponent).join('%2F');
        var names = [];

        // Check existing IndexedDB keys first (read-only internal storage)
        try {
            var idbKeys = await listDBKeysForPrefix(fbBase + encGrid + "%2F");
            if (Array.isArray(idbKeys) && idbKeys.length > 0) {
                idbKeys.forEach(function (k) {
                    var fnEnc = String(k).split('%2F').pop().split('?')[0];
                    var fn = decodeURIComponent(fnEnc || '');
                    if (fn && /\.(webp|jpg|jpeg|png)$/i.test(fn)) names.push(fn);
                });
            }
        } catch (e) { }

        // Transient RAM-only listing fallback if online & not in internal storage yet (no localStorage/IDB write)
        if (names.length === 0 && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
            try {
                var lu = fbBase + "?prefix=" + encodeURIComponent(cleanGrid + '/') + "&delimiter=/";
                var lr = await fetch(lu);
                if (lr && lr.ok) {
                    var ld = await lr.json();
                    names = (ld.items || []).map(function (it) { return it && it.name ? it.name.substring(it.name.lastIndexOf('/') + 1) : ''; }).filter(Boolean);
                }
            } catch (le) { }
        }

        var slides = _buildSlidesFromNames(p, names);
        if (slides.length > 1) window._mainSlideMemCache[p.id] = slides;
        return slides;
    }

    function _clearCardRamSlideCache(card) {
        if (!card || !card._ramSlideCache) return;
        card._ramSlideCache = null;
    }

    async function _resolveSlideSrcTransient(card, p, slide, slideIdx) {
        if (!card || !p || !p.gridUrl || !slide) return null;
        card._ramSlideCache = card._ramSlideCache || {};
        var cacheSlot = slideIdx + '|' + slide.fileName;
        if (card._ramSlideCache[cacheSlot] && (card._ramSlideCache[cacheSlot].blob || card._ramSlideCache[cacheSlot].src)) {
            return card._ramSlideCache[cacheSlot];
        }

        var cleanGrid = _normGridFolder(p.gridUrl);
        var bucket = "durga-sarees.firebasestorage.app";
        var fbBase = "https://firebasestorage.googleapis.com/v0/b/" + bucket + "/o/";
        var encGrid = cleanGrid.split('/').map(encodeURIComponent).join('%2F');
        var gridFileUrl = fbBase + encGrid + "%2F" + encodeURIComponent(slide.fileName) + "?alt=media";
        var altUrl = /\.webp\?alt=media/i.test(gridFileUrl) ? gridFileUrl.replace(/\.webp\?alt=media/i, '.jpg?alt=media') : gridFileUrl.replace(/\.(jpg|jpeg|png)\?alt=media/i, '.webp?alt=media');

        // Read-only lookup from existing internal storage (Zoom first just like product page, then Grid; 0 new storage writes)
        var fmtSlide = window.getProductFormatFolders ? window.getProductFormatFolders(p) : { zoom: _normGridFolder(p.zoomUrl) };
        var cleanZoomSlide = _normGridFolder(fmtSlide.zoom || p.zoomUrl);
        var blob = null;
        var hitIsZoom = false;
        if (cleanZoomSlide && cleanZoomSlide.toLowerCase() !== 'none' && cleanZoomSlide !== cleanGrid) {
            var encZoomSlide = cleanZoomSlide.split('/').map(encodeURIComponent).join('%2F');
            var zSlideUrl = fbBase + encZoomSlide + "%2F" + encodeURIComponent(slide.fileName) + "?alt=media";
            var zSlideAlt = /\.webp\?alt=media/i.test(zSlideUrl) ? zSlideUrl.replace(/\.webp\?alt=media/i, '.jpg?alt=media') : zSlideUrl.replace(/\.(jpg|jpeg|png)\?alt=media/i, '.webp?alt=media');
            blob = await _getRawImageFromIDB(zSlideUrl);
            if (!blob && zSlideAlt) blob = await _getRawImageFromIDB(zSlideAlt);
            if (blob) hitIsZoom = true;
        }
        if (!blob) blob = await _getRawImageFromIDB(gridFileUrl);
        if (!blob && altUrl) blob = await _getRawImageFromIDB(altUrl);
        if (!blob && slideIdx === 0) {
            var covSlideInfo = window.dsCoverTimeCache ? (window.dsCoverTimeCache[p.gridUrl] || window.dsCoverTimeCache[cleanGrid]) : null;
            var covSlideFile = (typeof covSlideInfo === 'object' && covSlideInfo) ? covSlideInfo.file : null;
            if (!covSlideFile || (window.isSameDesign && window.isSameDesign(covSlideFile, slide.fileName))) {
                blob = await _getRawImageFromIDB(p.gridUrl);
            }
        }
        if (!blob && typeof window.findDesignKeyInCache === 'function') {
            var matchedKey = await window.findDesignKeyInCache(p.gridUrl, slide.designName);
            if (matchedKey) blob = await _getRawImageFromIDB(matchedKey);
        }

        if (!card.isConnected) return null;
        if (blob) {
            var bEntry = { blob: blob, isZoom: hitIsZoom };
            card._ramSlideCache[cacheSlot] = bEntry;
            return bEntry;
        }
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            return { src: window.dsMissingImage, isMissing: true };
        }
        var useDirectZoomOnline = Boolean(cleanZoomSlide && cleanZoomSlide.toLowerCase() !== 'none' && cleanZoomSlide.toLowerCase() !== cleanGrid.toLowerCase() && !/^grid\//i.test(cleanZoomSlide) && !(window._zoomMissCache && window._zoomMissCache[cleanZoomSlide + '|' + slide.fileName]));
        if (useDirectZoomOnline) {
            var encZSlide = cleanZoomSlide.split('/').map(encodeURIComponent).join('%2F');
            var zDirectU = fbBase + encZSlide + "%2F" + encodeURIComponent(slide.fileName) + "?alt=media";
            var zDirectAlt = /\.webp\?alt=media/i.test(zDirectU) ? zDirectU.replace(/\.webp\?alt=media/i, '.jpg?alt=media') : zDirectU.replace(/\.(jpg|jpeg|png)\?alt=media/i, '.webp?alt=media');
            var zEntry = { src: zDirectU, altSrc: zDirectAlt, gridFallback: gridFileUrl, gridAlt: altUrl, isZoom: true };
            card._ramSlideCache[cacheSlot] = zEntry;
            return zEntry;
        }
        var uEntry = { src: gridFileUrl, altSrc: altUrl };
        card._ramSlideCache[cacheSlot] = uEntry;
        return uEntry;
    }

    function _warmAdjacentSlides(card, p, sIdx) {
        if (!card || !card.isConnected || !p) return;
        var slides = _getMainCardSlidesSync(p);
        if (!slides || slides.length <= 1) return;
        var nextIdx = (sIdx + 1) % slides.length;
        var prevIdx = (sIdx - 1 + slides.length) % slides.length;
        [nextIdx, prevIdx].forEach(function (idxToWarm) {
            _resolveSlideSrcTransient(card, p, slides[idxToWarm], idxToWarm).then(function (entry) {
                if (entry && entry.src && !entry.blob && !entry.isMissing && typeof Image !== 'undefined') {
                    var pre = new Image();
                    pre.crossOrigin = 'anonymous';
                    pre.src = entry.src;
                }
            }).catch(function () { });
        });
    }

    function _applyResolvedSrcToImg(imgEl, slotOrSrc, altUrl) {
        if (!imgEl || !slotOrSrc) return;
        imgEl.onload = null;
        imgEl.onerror = null;
        imgEl.style.transform = '';
        imgEl.dataset.cropped = '';
        imgEl.dataset.zoomActive = '0';

        if (typeof slotOrSrc === 'object' && slotOrSrc.blob) {
            if (slotOrSrc.isZoom) {
                imgEl.dataset.zoomActive = '1';
                imgEl.dataset.cropped = 'true';
            }
            window.renderBlobToImg(imgEl, slotOrSrc.blob);
            return;
        }
        var targetSrc = (typeof slotOrSrc === 'object') ? (slotOrSrc.src || '') : String(slotOrSrc);
        var altFallback = (typeof slotOrSrc === 'object' && slotOrSrc.altSrc) ? slotOrSrc.altSrc : altUrl;
        var gridFallback = (typeof slotOrSrc === 'object' && slotOrSrc.gridFallback) ? slotOrSrc.gridFallback : null;
        var gridAlt = (typeof slotOrSrc === 'object' && slotOrSrc.gridAlt) ? slotOrSrc.gridAlt : null;
        if (!targetSrc) return;

        var th = imgEl.closest('.thumb');
        var hadVisible = Boolean(imgEl.complete && imgEl.naturalWidth > 1 && imgEl.style.opacity === '1' && !String(imgEl.src || '').startsWith('data:'));

        function commitDecodedSrc(finalUrl, isGridFb) {
            if (!imgEl.isConnected) return;
            if (!isGridFb && typeof slotOrSrc === 'object' && slotOrSrc.isZoom) {
                imgEl.dataset.zoomActive = '1';
                imgEl.dataset.cropped = 'true';
            }
            imgEl.onload = null;
            imgEl.onerror = null;
            imgEl.src = finalUrl;
            if (window.autoCropImage && imgEl.classList && imgEl.classList.contains('lazy-grid-img') && imgEl.dataset.cropped !== 'true') {
                window.autoCropImage(imgEl);
            }
            imgEl.style.opacity = '1';
            if (th) th.classList.add('loaded');
        }

        if (typeof Image !== 'undefined' && !targetSrc.startsWith('data:')) {
            var queue = [targetSrc];
            if (altFallback && queue.indexOf(altFallback) === -1) queue.push(altFallback);
            if (gridFallback && queue.indexOf(gridFallback) === -1) queue.push(gridFallback);
            if (gridAlt && queue.indexOf(gridAlt) === -1) queue.push(gridAlt);

            function tryLoadIdx(qi) {
                if (!imgEl.isConnected) return;
                if (qi >= queue.length) {
                    if (typeof window.logAppError === 'function') {
                        window.logAppError('Image Crack Error', 'Slide load failed: ' + targetSrc);
                    }
                    imgEl.src = window.dsMissingImage;
                    imgEl.style.opacity = '1';
                    if (th) th.classList.add('loaded');
                    return;
                }
                var cand = queue[qi];
                var dec = new Image();
                dec.crossOrigin = 'anonymous';
                dec.onload = function () {
                    var reveal = function () {
                        if (qi > 0 && cand === gridFallback && typeof window.logAppError === 'function') {
                            window.logAppError('Image Fallback', 'Slide zoom fallback to Grid: ' + targetSrc);
                        }
                        commitDecodedSrc(cand, cand === gridFallback || cand === gridAlt);
                    };
                    if (typeof dec.decode === 'function') dec.decode().then(reveal).catch(reveal);
                    else reveal();
                };
                dec.onerror = function () { tryLoadIdx(qi + 1); };
                dec.src = cand;
            }
            if (!hadVisible) {
                imgEl.style.opacity = '0';
                if (th) th.classList.remove('loaded');
            }
            tryLoadIdx(0);
            return;
        }

        imgEl.onload = function () { commitDecodedSrc(imgEl.src, false); };
        imgEl.src = targetSrc;
    }

    function _removeZoomOverlay(card) {
        if (!card) return;
        var existingOv = card.querySelector('.ds-zoom-overlay');
        if (existingOv) {
            var oldU = existingOv.dataset.ovBlobUrl || '';
            if (existingOv.parentNode) existingOv.parentNode.removeChild(existingOv);
            if (oldU && oldU.startsWith('blob:')) {
                setTimeout(function () { try { URL.revokeObjectURL(oldU); } catch (e) { } }, 100);
            }
        }
    }

    function _applyZoomOverlay(card, blob, isNetwork) {
        if (!card || !blob || !card.isConnected) return;
        var baseImg = card.querySelector('.lazy-grid-img');
        if (!baseImg) return;
        _removeZoomOverlay(card);
        baseImg.dataset.zoomActive = '1';
        baseImg.dataset.cropped = 'true';
        window.renderBlobToImg(baseImg, blob);
    }

    function _renderSlideImgFromGrid(card, p, slide, slideIdx) {
        _removeZoomOverlay(card);
        var imgEl = card ? card.querySelector('.lazy-grid-img') : null;
        if (!imgEl || !p || !p.gridUrl) return;
        var seq = String((Number(card.dataset.slideSeq) || 0) + 1);
        card.dataset.slideSeq = seq;

        _resolveSlideSrcTransient(card, p, slide, slideIdx).then(function (entry) {
            if (!card.isConnected || card.dataset.slideSeq !== seq || !entry) return;
            _applyResolvedSrcToImg(imgEl, entry, entry.altSrc);
            if (entry.isZoom) {
                imgEl.dataset.zoomActive = '1';
                imgEl.dataset.cropped = 'true';
                card._zoomLoadedSlideKey = slideIdx + '|' + slide.fileName;
            }
        });
    }

    function _releaseOldMainZoomBitmap() {
        // Atomic single-img architecture: keep loaded bitmaps clean without tearing down offscreen overlays
    }

    async function _upgradeMainCardToZoom(card) {
        if (!card || !card.isConnected || !card._isVisibleInMainGrid) return;
        var detailEl = document.getElementById('detailPanel');
        var fsEl = document.getElementById('fsModal');
        if ((detailEl && detailEl.classList.contains('open')) || (fsEl && fsEl.style.display === 'flex')) return;

        var pid = card.getAttribute('data-pid');
        var p = pid ? allProducts.find(function (x) { return x.id === pid; }) : null;
        if (!p || !p.gridUrl) return;

        var slides = _getMainCardSlidesSync(p);
        var sIdx = parseInt(card.dataset.slideIdx || '0', 10) || 0;
        var fallbackSlideFile = (window.getMainPageViewedFile ? window.getMainPageViewedFile(p) : null) || '01.webp';
        var slide = slides[sIdx] || { fileName: fallbackSlideFile, designName: fallbackSlideFile.replace(/\.[^/.]+$/, '') };
        var slideKey = sIdx + '|' + slide.fileName;
        if (card._zoomLoadedSlideKey === slideKey) return;

        var fmt = window.getProductFormatFolders ? window.getProductFormatFolders(p) : { grid: _normGridFolder(p.gridUrl), zoom: _normGridFolder(p.zoomUrl) };
        var cleanZoom = _normGridFolder(fmt.zoom || p.zoomUrl);
        var cleanGrid = _normGridFolder(fmt.grid || p.gridUrl);
        if (!cleanZoom || cleanZoom.toLowerCase() === 'none' || cleanZoom === cleanGrid) {
            card._zoomLoadedSlideKey = slideKey;
            return;
        }

        var bucket = "durga-sarees.firebasestorage.app";
        var fbBase = "https://firebasestorage.googleapis.com/v0/b/" + bucket + "/o/";
        var encZoom = cleanZoom.split('/').map(encodeURIComponent).join('%2F');

        var candidates = [];
        function addZoomCandidate(fn) {
            if (!fn) return;
            var u = fbBase + encZoom + "%2F" + encodeURIComponent(fn) + "?alt=media";
            if (candidates.indexOf(u) === -1) candidates.push(u);
            var uAlt = /\.webp\?alt=media/i.test(u) ? u.replace(/\.webp\?alt=media/i, '.jpg?alt=media') : u.replace(/\.(jpg|jpeg|png)\?alt=media/i, '.webp?alt=media');
            if (candidates.indexOf(uAlt) === -1) candidates.push(uAlt);
        }
        addZoomCandidate(slide.fileName);

        // 1. Check existing internal storage first (READ-ONLY, 0 new storage usage)
        var cachedZoomBlob = null;
        for (var ci = 0; ci < candidates.length; ci++) {
            cachedZoomBlob = await _getRawImageFromIDB(candidates[ci]);
            if (cachedZoomBlob) break;
        }
        if (!card.isConnected || !card._isVisibleInMainGrid || (parseInt(card.dataset.slideIdx || '0', 10) || 0) !== sIdx) return;

        var imgEl = card.querySelector('.lazy-grid-img');
        if (!imgEl) return;

        if (cachedZoomBlob) {
            card._zoomLoadedSlideKey = slideKey;
            imgEl.dataset.zoomActive = '1';
            _applyZoomOverlay(card, cachedZoomBlob, false);
            return;
        }

        // 2. Online transient RAM fetch only (NEVER call saveImageToDB -> 0 new storage usage)
        if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
        if (window._mainZoomFetchingCount >= 2) return;

        if (card._zoomAbortCtrl) {
            try { card._zoomAbortCtrl.abort(); } catch (ae) { }
        }
        var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
        card._zoomAbortCtrl = ctrl;
        window._mainZoomFetchingCount++;
        try {
            var zoomListUrl = fbBase + "?prefix=" + encodeURIComponent(cleanZoom + '/') + "&delimiter=/";
            var cachedZItems = window.dsFolderCache && Array.isArray(window.dsFolderCache[zoomListUrl]) ? window.dsFolderCache[zoomListUrl] : null;
            if (cachedZItems && cachedZItems.length > 0) {
                var targetLow = slide.designName.toLowerCase();
                var matchedItem = cachedZItems.find(function (it) {
                    var fn = it && it.name ? it.name.substring(it.name.lastIndexOf('/') + 1) : '';
                    return fn.replace(/\.[^/.]+$/, '').toLowerCase() === targetLow;
                });
                if (matchedItem && matchedItem.name) {
                    var exactU = fbBase + matchedItem.name.split('/').filter(Boolean).map(encodeURIComponent).join('%2F') + "?alt=media";
                    candidates = [exactU];
                }
            }

            var fetchedBlob = null;
            var missPathKey = cleanZoom + '|' + slide.fileName;
            window._zoomMissCache = window._zoomMissCache || {};
            window._loggedZoomFallbacks = window._loggedZoomFallbacks || {};
            if (!window._zoomMissCache[missPathKey]) {
                var sawDwell404 = false;
                var sawDwellNetErr = false;
                for (var fi = 0; fi < Math.min(candidates.length, 2); fi++) {
                    if (!card.isConnected || !card._isVisibleInMainGrid || (parseInt(card.dataset.slideIdx || '0', 10) || 0) !== sIdx) break;
                    var resp = await fetch(candidates[fi], ctrl ? { signal: ctrl.signal } : {}).catch(function () { sawDwellNetErr = true; return null; });
                    if (resp && resp.ok) {
                        var b = await resp.blob().catch(function () { return null; });
                        if (b && b.size > 0) { fetchedBlob = b; break; }
                    } else if (resp && resp.status === 404) {
                        sawDwell404 = true;
                    } else {
                        sawDwellNetErr = true;
                    }
                }
                if (!fetchedBlob && sawDwell404 && !sawDwellNetErr && !(ctrl && ctrl.signal && ctrl.signal.aborted)) {
                    window._zoomMissCache[missPathKey] = true;
                    card._zoomLoadedSlideKey = slideKey;
                    if (!window._loggedZoomFallbacks[missPathKey] && typeof window.logAppError === 'function') {
                        window._loggedZoomFallbacks[missPathKey] = true;
                        window.logAppError('Image Fallback', 'Zoom missing (using Grid): ' + cleanZoom + '/' + slide.fileName);
                    }
                }
            } else {
                card._zoomLoadedSlideKey = slideKey;
            }
            if (fetchedBlob && card.isConnected && card._isVisibleInMainGrid && (parseInt(card.dataset.slideIdx || '0', 10) || 0) === sIdx) {
                card._zoomLoadedSlideKey = slideKey;
                imgEl.dataset.zoomActive = '1';
                _applyZoomOverlay(card, fetchedBlob, true);
                window._mainZoomLru = window._mainZoomLru.filter(function (c) { return c !== card; });
                window._mainZoomLru.push(card);
                _releaseOldMainZoomBitmap();
            }
        } catch (fe) {
        } finally {
            window._mainZoomFetchingCount = Math.max(0, window._mainZoomFetchingCount - 1);
            if (card._zoomAbortCtrl === ctrl) card._zoomAbortCtrl = null;
        }
    }

    function _updateCardIgDots(card, total, activeIdx) {
        var dotsEl = card ? card.querySelector('.ds-ig-dots') : null;
        if (dotsEl) dotsEl.innerHTML = _renderIgDotsHtml(total, activeIdx);
    }

    function _animateCardSlideSwap(card, p, slides, nextIdx, dir, preGhostImg, preSlotEntry) {
        var th = card ? card.querySelector('.thumb') : null;
        var imgEl = card ? card.querySelector('.lazy-grid-img') : null;
        if (!th || !imgEl) return;

        _removeZoomOverlay(card);
        th.classList.remove('ds-snapping', 'ds-dragging');
        if (!preGhostImg) imgEl.style.transform = '';
        else void th.offsetWidth;
        if (preGhostImg) {
            th.querySelectorAll('.ds-slide-ghost').forEach(function (og) {
                if (og !== preGhostImg && og.parentNode) og.parentNode.removeChild(og);
            });
        } else {
            th.querySelectorAll('.ds-slide-ghost').forEach(function (og) {
                if (og.parentNode) og.parentNode.removeChild(og);
            });
        }
        var nextSlide = slides[nextIdx];
        card.dataset.slideIdx = String(nextIdx);
        var slideDesign = (nextSlide && nextSlide.designName) ? String(nextSlide.designName).trim() : '';
        if (slideDesign) card.dataset.slideDesign = slideDesign;
        card._zoomLoadedSlideKey = '';
        imgEl.dataset.slideIdx = String(nextIdx);
        _updateCardIgDots(card, slides.length, nextIdx);
        if (p && p.id && slideDesign) {
            if (typeof window.recordProductSurf === 'function') {
                window.recordProductSurf(p, slideDesign, 'main');
            }
            if (typeof window.updateLivePresence === 'function') {
                clearTimeout(window._swipePresenceTimer);
                window._swipePresenceTimer = setTimeout(function () {
                    window.updateLivePresence(p.id, true, 'Swiped: ' + p.name + ' (' + slideDesign + ')');
                }, 400);
            }
        }

        var width = th.clientWidth || 180;
        var ghost = preGhostImg;
        var slotInfo = preSlotEntry || (card._ramSlideCache && card._ramSlideCache[nextIdx + '|' + nextSlide.fileName]);
        function attachGhostFromEntry(entry) {
            var g = document.createElement('img');
            g.className = 'ds-slide-ghost';
            g.crossOrigin = 'anonymous';
            g.style.transform = 'translate3d(' + (dir > 0 ? width : -width) + 'px, 0, 0)';
            function markGhostReady() {
                if (typeof g.decode === 'function') {
                    g.decode().catch(function () { }).finally(function () { if (g.isConnected) g.classList.add('ready'); });
                } else {
                    g.classList.add('ready');
                }
            }
            g.onload = markGhostReady;
            if (entry && entry.blob) {
                var gu = URL.createObjectURL(entry.blob);
                g.dataset.ghostBlobUrl = gu;
                g.src = gu;
            } else if (entry && entry.src) {
                g.onerror = function () {
                    if (entry.altSrc && g.src !== entry.altSrc) {
                        g.src = entry.altSrc;
                    } else if (entry.gridFallback && g.src !== entry.gridFallback) {
                        if (typeof window.logAppError === 'function') window.logAppError('Image Fallback', 'Slide ghost grid fallback: ' + entry.src);
                        g.src = entry.gridFallback;
                    } else if (entry.gridAlt && g.src !== entry.gridAlt) {
                        g.src = entry.gridAlt;
                    } else {
                        g.onerror = null;
                        if (typeof window.logAppError === 'function') window.logAppError('Image Crack Error', 'Slide ghost failed: ' + (g.src || entry.src));
                        g.src = window.dsMissingImage;
                        g.classList.add('ready');
                    }
                };
                g.src = entry.src;
            }
            th.appendChild(g);
            void g.offsetWidth;
            return g;
        }
        if (!ghost && slotInfo) {
            ghost = attachGhostFromEntry(slotInfo);
        }

        if (ghost) {
            th.classList.remove('ds-dragging');
            th.classList.add('ds-snapping');
            imgEl.style.transform = 'translate3d(' + (dir > 0 ? -width : width) + 'px, 0, 0)';
            ghost.style.transform = 'translate3d(0px, 0, 0)';

            var promotedDone = false;
            function promoteGhostAtomic() {
                if (promotedDone) return;
                if (!card.isConnected || !ghost || !ghost.isConnected || parseInt(card.dataset.slideIdx || '0', 10) !== nextIdx) {
                    if (ghost && ghost.parentNode) ghost.parentNode.removeChild(ghost);
                    return;
                }
                if (!(ghost.complete && ghost.naturalWidth > 1)) return;
                promotedDone = true;
                th.classList.remove('ds-snapping');

                // Promote decoded ghost directly to main card img in the exact same tick (0 re-decode, 0 blink!)
                ghost.id = imgEl.id;
                ghost.setAttribute('data-grid-url', imgEl.getAttribute('data-grid-url') || '');
                ghost.setAttribute('data-zoom-url', imgEl.getAttribute('data-zoom-url') || '');
                ghost.setAttribute('data-cover-file', imgEl.getAttribute('data-cover-file') || '');
                ghost.dataset.slideIdx = String(nextIdx);
                ghost.alt = imgEl.alt || '';
                if (slotInfo && slotInfo.isZoom) {
                    ghost.dataset.zoomActive = '1';
                    card._zoomLoadedSlideKey = nextIdx + '|' + nextSlide.fileName;
                } else {
                    ghost.dataset.zoomActive = '0';
                }
                ghost.dataset.cropped = 'true';
                if (ghost.dataset.ghostBlobUrl) {
                    ghost.dataset.tempBlobUrl = ghost.dataset.ghostBlobUrl;
                    delete ghost.dataset.ghostBlobUrl;
                }
                ghost.style.transform = '';
                ghost.style.opacity = '1';
                ghost.className = 'lazy-grid-img';
                th.classList.add('loaded');

                var oldTemp = imgEl.dataset.tempBlobUrl || '';
                if (imgEl.parentNode) imgEl.parentNode.removeChild(imgEl);
                if (oldTemp && oldTemp.startsWith('blob:') && oldTemp !== ghost.dataset.tempBlobUrl) {
                    setTimeout(function () { try { URL.revokeObjectURL(oldTemp); } catch (e) { } }, 150);
                }
            }

            setTimeout(function () {
                if (ghost && ghost.complete && ghost.naturalWidth > 1) {
                    promoteGhostAtomic();
                } else if (ghost) {
                    var prevOnLoad = ghost.onload;
                    ghost.onload = function () {
                        if (prevOnLoad) try { prevOnLoad(); } catch (pe) { }
                        promoteGhostAtomic();
                    };
                }
            }, 205);
        } else {
            _renderSlideImgFromGrid(card, p, nextSlide, nextIdx);
        }

        _warmAdjacentSlides(card, p, nextIdx);
        if (card._isVisibleInMainGrid) {
            card._zoomDwellTimer = setTimeout(function () {
                _upgradeMainCardToZoom(card);
            }, 80);
        }
    }

    window.slideMainProductCard = async function (pid, dir, evt) {
        if (evt) {
            evt.stopPropagation();
            evt.preventDefault();
        }
        var card = document.getElementById('card-' + pid);
        var p = allProducts.find(function (x) { return x.id === pid; });
        if (!card || !p) return;

        if (card._zoomDwellTimer) {
            clearTimeout(card._zoomDwellTimer);
            card._zoomDwellTimer = null;
        }
        if (card._zoomAbortCtrl) {
            try { card._zoomAbortCtrl.abort(); } catch (ae) { }
            card._zoomAbortCtrl = null;
        }

        var slides = await _getMainCardSlidesAsync(p);
        if (!slides || slides.length <= 1) return;

        var curIdx = parseInt(card.dataset.slideIdx || '0', 10) || 0;
        var nextIdx = (curIdx + dir + slides.length) % slides.length;
        var resolvedEntry = await _resolveSlideSrcTransient(card, p, slides[nextIdx], nextIdx);
        _animateCardSlideSwap(card, p, slides, nextIdx, dir, null, resolvedEntry);
    };

    function _wireMainGridSwipeDelegation(gridEl) {
        if (!gridEl || gridEl._dsSwipeWired) return;
        gridEl._dsSwipeWired = true;
        gridEl.addEventListener('error', function (ev) {
            var tgt = ev && ev.target;
            if (!tgt || tgt.tagName !== 'IMG') return;
            var curSrc = String(tgt.getAttribute('src') || tgt.src || '');
            if (!curSrc || curSrc.startsWith('data:')) return;
            tgt.style.opacity = '0';
            var th = tgt.closest ? tgt.closest('.thumb') : null;
            if (th && !tgt.classList.contains('ds-slide-ghost')) th.classList.remove('loaded');
            if (typeof window.logAppError === 'function') {
                window.logAppError('Image Crack Error', 'Main grid img failed: ' + curSrc.slice(0, 180) + ' | ' + (tgt.getAttribute('data-grid-url') || tgt.alt || ''));
            }
        }, true);
        var stX = 0, stY = 0, trackingCard = null, trackingTh = null, trackingImg = null;
        var trackingProd = null, trackingSlides = null, didHorizSwipe = false, lastDx = 0;
        var activeGhost = null, ghostDir = 0, ghostNextIdx = 0;

        function cleanupDrag(snapBack) {
            if (trackingTh) {
                trackingTh.classList.remove('ds-dragging');
                if (snapBack && trackingImg) {
                    var w = trackingTh.clientWidth || 180;
                    trackingTh.classList.add('ds-snapping');
                    trackingImg.style.transform = 'translate3d(0px, 0, 0)';
                    if (activeGhost) activeGhost.style.transform = 'translate3d(' + (ghostDir > 0 ? w : -w) + 'px, 0, 0)';
                    var gRef = activeGhost, thRef = trackingTh, imgRef = trackingImg;
                    setTimeout(function () {
                        thRef.classList.remove('ds-snapping');
                        imgRef.style.transform = '';
                        if (gRef) {
                            if (gRef.dataset.ghostBlobUrl) { try { URL.revokeObjectURL(gRef.dataset.ghostBlobUrl); } catch (e) { } }
                            if (gRef.parentNode) gRef.parentNode.removeChild(gRef);
                        }
                    }, 180);
                } else {
                    if (trackingImg) trackingImg.style.transform = '';
                    if (activeGhost) {
                        if (activeGhost.dataset.ghostBlobUrl) { try { URL.revokeObjectURL(activeGhost.dataset.ghostBlobUrl); } catch (e) { } }
                        if (activeGhost.parentNode) activeGhost.parentNode.removeChild(activeGhost);
                    }
                }
            }
            trackingCard = null;
            trackingTh = null;
            trackingImg = null;
            trackingProd = null;
            trackingSlides = null;
            activeGhost = null;
            didHorizSwipe = false;
            lastDx = 0;
            ghostDir = 0;
        }

        function ensureDragGhost(dir) {
            if (!trackingCard || !trackingTh || !trackingSlides || trackingSlides.length <= 1) return;
            if (activeGhost && ghostDir === dir) return;
            if (activeGhost) {
                if (activeGhost.dataset.ghostBlobUrl) { try { URL.revokeObjectURL(activeGhost.dataset.ghostBlobUrl); } catch (e) { } }
                if (activeGhost.parentNode) activeGhost.parentNode.removeChild(activeGhost);
            }
            ghostDir = dir;
            var curIdx = parseInt(trackingCard.dataset.slideIdx || '0', 10) || 0;
            ghostNextIdx = (curIdx + dir + trackingSlides.length) % trackingSlides.length;
            var targetSlide = trackingSlides[ghostNextIdx];
            var gImg = document.createElement('img');
            gImg.className = 'ds-slide-ghost';
            gImg.crossOrigin = 'anonymous';
            function markGhostDecoded() {
                if (typeof gImg.decode === 'function') {
                    gImg.decode().catch(function () { }).finally(function () { if (gImg.isConnected) gImg.classList.add('ready'); });
                } else {
                    gImg.classList.add('ready');
                }
            }
            gImg.onload = markGhostDecoded;
            var w = trackingTh.clientWidth || 180;
            gImg.style.transform = 'translate3d(' + (dir > 0 ? w : -w) + 'px, 0, 0)';
            function applyGhostEntry(entry) {
                if (!entry) return;
                if (entry.blob) {
                    var gu = URL.createObjectURL(entry.blob);
                    gImg.dataset.ghostBlobUrl = gu;
                    gImg.src = gu;
                } else if (entry.src) {
                    gImg.onerror = function () {
                        if (entry.altSrc && gImg.src !== entry.altSrc) {
                            gImg.src = entry.altSrc;
                        } else if (entry.gridFallback && gImg.src !== entry.gridFallback) {
                            if (typeof window.logAppError === 'function') window.logAppError('Image Fallback', 'Drag ghost grid fallback: ' + entry.src);
                            gImg.src = entry.gridFallback;
                        } else if (entry.gridAlt && gImg.src !== entry.gridAlt) {
                            gImg.src = entry.gridAlt;
                        } else {
                            gImg.onerror = null;
                            if (typeof window.logAppError === 'function') window.logAppError('Image Crack Error', 'Drag ghost failed: ' + (gImg.src || entry.src));
                            gImg.src = window.dsMissingImage;
                            gImg.classList.add('ready');
                        }
                    };
                    gImg.src = entry.src;
                }
            }
            var slot = trackingCard._ramSlideCache && trackingCard._ramSlideCache[ghostNextIdx + '|' + targetSlide.fileName];
            if (slot) {
                applyGhostEntry(slot);
            } else {
                var cardRef = trackingCard, dirRef = dir;
                _resolveSlideSrcTransient(cardRef, trackingProd, targetSlide, ghostNextIdx).then(function (entry) {
                    if (entry && activeGhost === gImg && ghostDir === dirRef) applyGhostEntry(entry);
                });
            }
            trackingTh.appendChild(gImg);
            activeGhost = gImg;
        }

        gridEl.addEventListener('touchstart', function (e) {
            if (!e.touches || e.touches.length !== 1) return;
            if (e.target && e.target.closest && e.target.closest('.ds-slide-btn')) return;
            var th = e.target && e.target.closest ? e.target.closest('.thumb') : null;
            if (!th) return;
            var card = th.closest('.card');
            if (!card) return;
            var pid = card.getAttribute('data-pid');
            var p = pid ? allProducts.find(function (x) { return x.id === pid; }) : null;
            var slides = p ? _getMainCardSlidesSync(p) : [];
            if (!slides || slides.length <= 1) return;

            trackingCard = card;
            trackingTh = th;
            trackingImg = th.querySelector('.lazy-grid-img');
            trackingProd = p;
            trackingSlides = slides;
            stX = e.touches[0].clientX;
            stY = e.touches[0].clientY;
            didHorizSwipe = false;
            lastDx = 0;
            _warmAdjacentSlides(card, p, parseInt(card.dataset.slideIdx || '0', 10) || 0);
        }, { passive: true });

        gridEl.addEventListener('touchmove', function (e) {
            if (!trackingCard || !trackingImg || !e.touches || e.touches.length !== 1) return;
            var dx = e.touches[0].clientX - stX;
            var dy = e.touches[0].clientY - stY;
            if (!didHorizSwipe) {
                if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.15) {
                    didHorizSwipe = true;
                    trackingTh.classList.add('ds-dragging');
                    if (trackingCard._zoomDwellTimer) {
                        clearTimeout(trackingCard._zoomDwellTimer);
                        trackingCard._zoomDwellTimer = null;
                    }
                    if (trackingCard._zoomAbortCtrl) {
                        try { trackingCard._zoomAbortCtrl.abort(); } catch (ae) { }
                        trackingCard._zoomAbortCtrl = null;
                    }
                    _removeZoomOverlay(trackingCard);
                } else if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) {
                    cleanupDrag(false);
                    return;
                } else {
                    return;
                }
            }
            lastDx = dx;
            var w = trackingTh.clientWidth || 180;
            var dir = dx < 0 ? 1 : -1;
            ensureDragGhost(dir);
            trackingImg.style.transform = 'translate3d(' + dx + 'px, 0, 0)';
            if (activeGhost) {
                var offset = (dir > 0 ? w : -w) + dx;
                activeGhost.style.transform = 'translate3d(' + offset + 'px, 0, 0)';
            }
        }, { passive: true });

        gridEl.addEventListener('touchend', function () {
            if (!trackingCard) return;
            if (!didHorizSwipe) {
                cleanupDrag(false);
                return;
            }
            window._suppressThumbClickUntil = Date.now() + 400;
            if (Math.abs(lastDx) >= 24 && trackingSlides && trackingSlides.length > 1) {
                var curCard = trackingCard, curProd = trackingProd, curSlides = trackingSlides;
                var dir = lastDx < 0 ? 1 : -1;
                var curIdx = parseInt(curCard.dataset.slideIdx || '0', 10) || 0;
                var nextIdx = (curIdx + dir + curSlides.length) % curSlides.length;
                var ghostEl = activeGhost;
                activeGhost = null;
                if (trackingTh) trackingTh.classList.remove('ds-dragging');
                trackingCard = null;
                trackingTh = null;
                trackingImg = null;
                trackingProd = null;
                trackingSlides = null;
                didHorizSwipe = false;
                lastDx = 0;
                ghostDir = 0;
                var preEntry = curCard._ramSlideCache && curCard._ramSlideCache[nextIdx + '|' + curSlides[nextIdx].fileName];
                _animateCardSlideSwap(curCard, curProd, curSlides, nextIdx, dir, ghostEl, preEntry);
            } else {
                cleanupDrag(true);
            }
        }, { passive: true });

        gridEl.addEventListener('touchcancel', function () {
            cleanupDrag(true);
        }, { passive: true });
    }

    let htmlBuffer = [];
    sorted.forEach((p) => {
        let imgElementId = "img_" + p.id;
        var totalQty = 0;
        for (var k in cart) { if (cart[k].p.id === p.id) totalQty += parseInt(cart[k].qty) || 0; }
        var bHtml = totalQty > 0 ? `<div class="item-qty-badge" id="badge-${p.id}">${totalQty} in cart</div>` : `<div class="item-qty-badge" id="badge-${p.id}" style="display:none;"></div>`;

        var blankPx = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
        var slides = _getMainCardSlidesSync(p);
        var mainFileName = (slides[0] && slides[0].fileName) || (window.pickMainProductDesignFile ? window.pickMainProductDesignFile(p) : '') || '';
        var mainDesignStem = mainFileName ? mainFileName.replace(/\.[^/.]+$/, '') : '';
        var slideControlsHtml = (slides.length > 1)
            ? `<div class="ds-ig-dots">${_renderIgDotsHtml(slides.length, 0)}</div><button type="button" class="ds-slide-btn ds-slide-prev" aria-label="Previous design" onclick="window.slideMainProductCard('${p.id}', -1, event)">‹</button><button type="button" class="ds-slide-btn ds-slide-next" aria-label="Next design" onclick="window.slideMainProductCard('${p.id}', 1, event)">›</button>`
            : '';

        var cardThumbClick = window.isGuestListMode
            ? `if(window._suppressThumbClickUntil&&Date.now()<window._suppressThumbClickUntil)return;if(typeof window.updateLivePresence==='function')window.updateLivePresence('${p.id}',true,'Clicked (Guest): ${esc(p.name).replace(/'/g, "\\'")}');window.promptGuestAppDownload('${esc(p.name).replace(/'/g, "\\'")}', event)`
            : `if(window._suppressThumbClickUntil&&Date.now()<window._suppressThumbClickUntil)return;var _c=this.closest('.card');window._pendingMainCardDesign=(_c&&_c.dataset&&_c.dataset.slideDesign)||'';openDetail('${p.id}')`;

        htmlBuffer.push(`
        <div class="card" id="card-${p.id}" data-pid="${p.id}" data-slide-idx="0"${mainDesignStem ? ` data-slide-design="${esc(mainDesignStem)}"` : ''}>
            <div class="thumb" onclick="${cardThumbClick}">
                ${bHtml}
                ${slideControlsHtml}
                <img id="${imgElementId}" class="lazy-grid-img" data-grid-url="${esc(p.gridUrl || '')}" data-zoom-url="${esc(p.zoomUrl || '')}" data-cover-file="${esc(mainFileName)}" data-slide-idx="0" crossorigin="anonymous" onload="if(this.naturalWidth>1&&this.src.indexOf('data:image/gif')===-1){if(window.autoCropImage)window.autoCropImage(this);this.style.opacity='1';var th=this.closest('.thumb');if(th)th.classList.add('loaded');}" src="${blankPx}" alt="${esc(p.name)}">
            </div>
            <div class="ci" id="detail-wrap-${p.id}">
                ${buildCardDetails(p)}
            </div>
        </div>
        `);
    });

    window._refreshMainGridDotsInPlace = function () {
        window._mainSlideMemCache = {};
        gridEl.querySelectorAll('.card').forEach(function (card) {
            var pid = card.getAttribute('data-pid');
            var p = pid ? allProducts.find(function (x) { return x.id === pid; }) : null;
            if (!p) return;
            var slides = _getMainCardSlidesSync(p);
            var th = card.querySelector('.thumb');
            if (!th || slides.length <= 1) return;
            var curIdx = parseInt(card.dataset.slideIdx || '0', 10) || 0;
            var dotsEl = th.querySelector('.ds-ig-dots');
            if (!dotsEl) {
                th.insertAdjacentHTML('beforeend', `<div class="ds-ig-dots">${_renderIgDotsHtml(slides.length, curIdx)}</div><button type="button" class="ds-slide-btn ds-slide-prev" aria-label="Previous design" onclick="window.slideMainProductCard('${p.id}', -1, event)">‹</button><button type="button" class="ds-slide-btn ds-slide-next" aria-label="Next design" onclick="window.slideMainProductCard('${p.id}', 1, event)">›</button>`);
            } else {
                dotsEl.innerHTML = _renderIgDotsHtml(slides.length, curIdx);
            }
        });
    };

    gridEl.innerHTML = htmlBuffer.join('');
    _wireMainGridSwipeDelegation(gridEl);

    var gridWrapEl = document.getElementById('gridWrapper') || null;
    if (typeof IntersectionObserver !== 'undefined') {
        if (window._gridImageObserver) {
            try { window._gridImageObserver.disconnect(); } catch (ie) { }
        }
        window._gridImageObserver = new IntersectionObserver((entries, observer) => {
            entries.forEach(entry => {
                if (entry.isIntersecting) {
                    var img = entry.target;
                    observer.unobserve(img);
                    if (img.dataset.slideIdx && img.dataset.slideIdx !== '0') return;
                    var gUrl = img.getAttribute('data-grid-url');
                    var zUrl = img.getAttribute('data-zoom-url') || null;
                    var cFile = img.getAttribute('data-cover-file') || null;
                    if (window.renderWebpFromFolder) {
                        window.renderWebpFromFolder(img, gUrl || '', zUrl, cFile || null);
                    }
                }
            });
        }, { root: gridWrapEl, rootMargin: '600px 0px' });
    }

    if (window._gridImageObserver) {
        gridEl.querySelectorAll('.lazy-grid-img').forEach(img => {
            window._gridImageObserver.observe(img);
        });
    } else {
        gridEl.querySelectorAll('.lazy-grid-img').forEach(img => {
            var gUrl = img.getAttribute('data-grid-url');
            var zUrl = img.getAttribute('data-zoom-url') || null;
            var cFile = img.getAttribute('data-cover-file') || null;
            if (window.renderWebpFromFolder) {
                window.renderWebpFromFolder(img, gUrl || '', zUrl, cFile || null);
            }
        });
    }

    if (typeof IntersectionObserver !== 'undefined') {
        if (window._gridZoomDwellObserver) {
            try { window._gridZoomDwellObserver.disconnect(); } catch (de) { }
        }
        window._gridZoomDwellObserver = new IntersectionObserver(function (entries) {
            entries.forEach(function (entry) {
                var card = entry.target;
                if (entry.isIntersecting) {
                    card._isVisibleInMainGrid = true;
                    if (card._zoomDwellTimer) clearTimeout(card._zoomDwellTimer);
                    card._zoomDwellTimer = setTimeout(function () {
                        var pid = card.getAttribute('data-pid');
                        var p = pid ? allProducts.find(function (x) { return x.id === pid; }) : null;
                        if (p) _warmAdjacentSlides(card, p, parseInt(card.dataset.slideIdx || '0', 10) || 0);
                        _upgradeMainCardToZoom(card);
                    }, 60);
                } else {
                    card._isVisibleInMainGrid = false;
                    if (card._zoomDwellTimer) {
                        clearTimeout(card._zoomDwellTimer);
                        card._zoomDwellTimer = null;
                    }
                    if (card._zoomAbortCtrl) {
                        try { card._zoomAbortCtrl.abort(); } catch (ae) { }
                        card._zoomAbortCtrl = null;
                    }
                }
            });
        }, { root: gridWrapEl, rootMargin: '500px 0px', threshold: 0.01 });
        gridEl.querySelectorAll('.card').forEach(function (c) {
            window._gridZoomDwellObserver.observe(c);
        });
    }
}

// ====================================
// CORE FUNCTIONS
// ====================================
function chgMainRow(pid, dir) {
    var p = allProducts.find(x => x.id === pid); if (!p) return;
    if (!window.isAdminMode && (p.totalStock === 0 || (p.stock && p.stock['FULLY_PACKED'] === 1))) return; // Cart Protection
    var key = p.id + '_DIRECT';
    var curQ = cart[key] ? cart[key].qty : 0;
    var newQ = Math.max(0, curQ + (dir * (p.mult || 1)));

    if (newQ === 0 || isNaN(newQ)) delete cart[key];
    else cart[key] = { p: p, design: 'DIRECT', qty: newQ };

    if (typeof window.saveCartToStorage === 'function') window.saveCartToStorage(false);
    refreshCardUI(pid);

    var totalQty = 0;
    for (var k in cart) { if (k.startsWith(pid + '_')) totalQty += cart[k].qty; }
    manageProductHDCache(p, totalQty > 0 ? 'CACHE' : 'DELETE');
}

window.FAV_LISTS_STORAGE_KEY = 'dsFavLists_v1';

window.initFavLists = function () {
    var data = null;
    try { data = JSON.parse(localStorage.getItem(window.FAV_LISTS_STORAGE_KEY) || 'null'); } catch (e) { }
    if (!data || !data.lists || typeof data.lists !== 'object') {
        var initialItems = {};
        try { initialItems = JSON.parse(localStorage.getItem('dsFavs') || '{}') || {}; } catch (e) { }
        data = {
            activeListId: 'default',
            lists: {
                default: { id: 'default', name: 'Favorites', items: initialItems, updatedAt: Date.now() }
            }
        };
    }
    if (!data.lists.default) {
        data.lists.default = { id: 'default', name: 'Favorites', items: {}, updatedAt: Date.now() };
    }
    // Merge any existing duplicate-named favorite lists cleanly on boot
    var byNormName = {};
    Object.keys(data.lists).forEach(function (lid) {
        var lst = data.lists[lid];
        if (!lst || typeof lst !== 'object') { delete data.lists[lid]; return; }
        var nmKey = String(lst.name || (lid === 'default' ? 'Favorites' : lid)).trim().toLowerCase();
        if (!byNormName[nmKey]) {
            byNormName[nmKey] = lid;
        } else {
            var keepId = (lid === 'default') ? lid : byNormName[nmKey];
            var dropId = (keepId === lid) ? byNormName[nmKey] : lid;
            byNormName[nmKey] = keepId;
            var keepObj = data.lists[keepId];
            var dropObj = data.lists[dropId];
            if (keepObj && dropObj) {
                keepObj.items = Object.assign({}, dropObj.items || {}, keepObj.items || {});
                keepObj.updatedAt = Math.max(Number(keepObj.updatedAt) || 0, Number(dropObj.updatedAt) || 0);
            }
            if (data.activeListId === dropId) data.activeListId = keepId;
            delete data.lists[dropId];
        }
    });
    if (!data.activeListId || !data.lists[data.activeListId]) {
        data.activeListId = 'default';
    }
    window.favListsData = data;
    favorites = data.lists[data.activeListId].items || {};
    window.saveFavLists();
};

window.saveFavLists = function () {
    try {
        if (!window.favListsData || !window.favListsData.lists) return;
        var activeId = window.favListsData.activeListId || 'default';
        if (window.favListsData.lists[activeId]) {
            window.favListsData.lists[activeId].items = favorites || {};
            window.favListsData.lists[activeId].updatedAt = Date.now();
        }
        localStorage.setItem(window.FAV_LISTS_STORAGE_KEY, JSON.stringify(window.favListsData));
        localStorage.setItem('dsFavs', JSON.stringify(favorites || {}));
    } catch (e) { }
};

window.getFavListProducts = function (listId) {
    if (!window.favListsData || !window.favListsData.lists) return [];
    var targetId = listId || window.favListsData.activeListId || 'default';
    var listObj = window.favListsData.lists[targetId];
    var items = (listObj && listObj.items) ? listObj.items : {};
    if (typeof allProducts === 'undefined' || !Array.isArray(allProducts)) return [];
    return allProducts.filter(function (p) { return Boolean(items[p.id] || (p.docId && items[p.docId])); });
};

window.getActiveFavListName = function () {
    if (!window.favListsData || !window.favListsData.lists) return 'Favorites';
    var l = window.favListsData.lists[window.favListsData.activeListId || 'default'];
    return (l && l.name) ? l.name : 'Favorites';
};

window.selectFavList = function (listId) {
    if (!window.favListsData || !window.favListsData.lists || !window.favListsData.lists[listId]) return;
    window.favListsData.activeListId = listId;
    favorites = window.favListsData.lists[listId].items || {};
    window.saveFavLists();
    window.renderFavListsBar();
    if (typeof applyFilter === 'function') applyFilter();
};

window.findFavListByName = function (nameStr, excludeId) {
    if (!window.favListsData || !window.favListsData.lists) return null;
    var q = String(nameStr || '').trim().toLowerCase();
    if (!q) return null;
    return Object.values(window.favListsData.lists).find(function (l) {
        if (!l || (excludeId && l.id === excludeId)) return false;
        return String(l.name || '').trim().toLowerCase() === q;
    }) || null;
};

window.openFavListNameDialog = function (titleText, initialValue, onConfirm) {
    var existingDlg = document.getElementById('dsFavNameDialogOverlay');
    if (existingDlg) existingDlg.remove();

    var overlay = document.createElement('div');
    overlay.id = 'dsFavNameDialogOverlay';
    overlay.style.cssText = 'position:fixed; inset:0; background:rgba(0,0,0,0.5); z-index:10050; display:flex; align-items:center; justify-content:center; padding:16px;';

    var box = document.createElement('div');
    box.style.cssText = 'background:#fff; border-radius:12px; padding:18px; width:100%; max-width:320px; box-shadow:0 10px 28px rgba(0,0,0,0.25);';

    var h = document.createElement('div');
    h.textContent = titleText;
    h.style.cssText = 'font-size:15px; font-weight:800; color:#0f172a; margin-bottom:10px;';

    var inp = document.createElement('input');
    inp.type = 'text';
    inp.maxLength = 40;
    inp.value = String(initialValue || '');
    inp.placeholder = 'e.g. Bridal Silk, Customer A';
    inp.style.cssText = 'width:100%; box-sizing:border-box; padding:10px 12px; border:1.5px solid #cbd5e1; border-radius:8px; font-size:14px; color:#0f172a; outline:none; margin-bottom:12px;';

    var errEl = document.createElement('div');
    errEl.style.cssText = 'color:#dc2626; font-size:11.5px; font-weight:600; margin:-6px 0 10px; display:none;';

    var btnRow = document.createElement('div');
    btnRow.style.cssText = 'display:flex; gap:8px; justify-content:flex-end;';

    var btnCancel = document.createElement('button');
    btnCancel.type = 'button';
    btnCancel.textContent = 'Cancel';
    btnCancel.style.cssText = 'padding:8px 14px; border-radius:7px; border:1px solid #cbd5e1; background:#f8fafc; color:#334155; font-size:13px; font-weight:700; cursor:pointer;';
    btnCancel.onclick = function () { overlay.remove(); };

    var btnOk = document.createElement('button');
    btnOk.type = 'button';
    btnOk.textContent = 'Save';
    btnOk.style.cssText = 'padding:8px 16px; border-radius:7px; border:none; background:var(--myntra-pink); color:#fff; font-size:13px; font-weight:700; cursor:pointer;';

    function submit() {
        var val = String(inp.value || '').trim().slice(0, 40);
        if (!val) {
            errEl.textContent = 'Please enter a list name.';
            errEl.style.display = 'block';
            inp.focus();
            return;
        }
        var res = onConfirm(val);
        if (res === true) {
            overlay.remove();
        } else if (typeof res === 'string') {
            errEl.textContent = res;
            errEl.style.display = 'block';
            inp.focus();
        }
    }

    btnOk.onclick = submit;
    inp.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') { ev.preventDefault(); submit(); }
    });
    overlay.onclick = function (ev) { if (ev.target === overlay) overlay.remove(); };

    btnRow.appendChild(btnCancel);
    btnRow.appendChild(btnOk);
    box.appendChild(h);
    box.appendChild(inp);
    box.appendChild(errEl);
    box.appendChild(btnRow);
    overlay.appendChild(box);
    document.body.appendChild(overlay);
    setTimeout(function () {
        inp.focus();
        try { inp.setSelectionRange(0, inp.value.length); } catch (e) { inp.select(); }
    }, 50);
};

window.createNewFavList = function () {
    if (typeof window.initFavLists === 'function' && !window.favListsData) window.initFavLists();
    window.openFavListNameDialog('New Favorite List', '', function (cleanName) {
        var dup = window.findFavListByName(cleanName, null);
        if (dup) {
            window.selectFavList(dup.id);
            return true;
        }
        var newId = 'fav_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 5);
        window.favListsData.lists[newId] = { id: newId, name: cleanName, items: {}, updatedAt: Date.now() };
        window.selectFavList(newId);
        return true;
    });
};

window.renameFavList = function (listId) {
    if (!window.favListsData || !window.favListsData.lists || !window.favListsData.lists[listId] || listId === 'default') return;
    var curName = window.favListsData.lists[listId].name || '';
    window.openFavListNameDialog('Rename Favorite List', curName, function (cleanName) {
        var dup = window.findFavListByName(cleanName, listId);
        if (dup) {
            return 'List "' + dup.name + '" already exists.';
        }
        window.favListsData.lists[listId].name = cleanName;
        window.saveFavLists();
        window.renderFavListsBar();
        return true;
    });
};

window.deleteFavList = function (listId) {
    if (!window.favListsData || !window.favListsData.lists || !window.favListsData.lists[listId] || listId === 'default') return;
    var lName = window.favListsData.lists[listId].name || 'this list';
    if (!confirm('Delete favorite list "' + lName + '"?')) return;
    delete window.favListsData.lists[listId];
    if (window.favListsData.activeListId === listId) {
        window.selectFavList('default');
    } else {
        window.saveFavLists();
        window.renderFavListsBar();
    }
};

window.renderFavListsBar = function () {
    var bar = document.getElementById('favListsBar');
    if (!bar) return;
    if (window.isGuestListMode || window.isGuestMode) {
        bar.style.display = 'none';
        return;
    }
    if (!window.favListsData) window.initFavLists();
    var activeId = window.favListsData.activeListId || 'default';
    var isFavView = Boolean(typeof showOnlyFavs !== 'undefined' && showOnlyFavs);

    if (!isFavView) {
        if (activeId === 'default') {
            bar.style.display = 'none';
            return;
        }
        var curList = window.favListsData.lists[activeId];
        var cnt = window.getFavListProducts(activeId).length;
        bar.style.display = 'flex';
        bar.innerHTML = '<div style="display:flex; align-items:center; justify-content:space-between; width:100%; gap:8px; font-size:11.5px;">' +
            '<span style="color:#9f1239; font-weight:700; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;"><i class="fas fa-heart" style="color:#ff3f6c;"></i> Adding ♥ to: <b>' + esc(curList.name) + '</b> (' + cnt + ')</span>' +
            '<div style="display:flex; gap:6px; flex-shrink:0;">' +
            '<button type="button" onclick="toggleFavView()" style="background:#ff3f6c; color:#fff; border:none; border-radius:12px; padding:3px 9px; font-size:10.5px; font-weight:bold; cursor:pointer;">Open List</button>' +
            '<button type="button" onclick="window.selectFavList(\'default\')" style="background:#fff; color:#475569; border:1px solid #cbd5e1; border-radius:12px; padding:3px 8px; font-size:10.5px; font-weight:600; cursor:pointer;">Default</button>' +
            '</div></div>';
        return;
    }

    bar.style.display = 'flex';
    var listsArr = Object.values(window.favListsData.lists);
    var pillsHtml = listsArr.map(function (l) {
        var isAct = (l.id === activeId);
        var count = window.getFavListProducts(l.id).length;
        var safeId = esc(l.id).replace(/'/g, "\\'");
        var bg = isAct ? '#ff3f6c' : '#ffffff';
        var col = isAct ? '#ffffff' : '#334155';
        var bdr = isAct ? '#ff3f6c' : '#fecdd3';
        var actions = (isAct && l.id !== 'default')
            ? '<i class="fas fa-pen" onclick="event.stopPropagation(); window.renameFavList(\'' + safeId + '\')" style="margin-left:6px; font-size:10px; opacity:0.9;" title="Rename"></i>' +
              '<i class="fas fa-trash" onclick="event.stopPropagation(); window.deleteFavList(\'' + safeId + '\')" style="margin-left:5px; font-size:10px; opacity:0.9;" title="Delete"></i>'
            : '';
        return '<div onclick="window.selectFavList(\'' + safeId + '\')" style="display:inline-flex; align-items:center; gap:4px; padding:5px 10px; border-radius:16px; background:' + bg + '; color:' + col + '; border:1px solid ' + bdr + '; font-size:11.5px; font-weight:700; cursor:pointer; white-space:nowrap;">' +
            '<span>' + esc(l.name) + ' (' + count + ')</span>' + actions + '</div>';
    }).join('');

    var activeCount = window.getFavListProducts(activeId).length;
    bar.innerHTML = '<div style="display:flex; align-items:center; gap:6px; overflow-x:auto; flex:1; min-width:0; padding-bottom:2px;">' +
        pillsHtml +
        '<button type="button" onclick="window.createNewFavList()" style="background:#fff; color:#ff3f6c; border:1px dashed #ff3f6c; border-radius:16px; padding:5px 10px; font-size:11.5px; font-weight:700; cursor:pointer; white-space:nowrap; flex-shrink:0;">+ New List</button>' +
        '</div>' +
        (activeCount > 0 ? '<button type="button" onclick="window.shareActiveFavList()" style="background:#25D366; color:#fff; border:none; border-radius:16px; padding:5px 11px; font-size:11.5px; font-weight:bold; cursor:pointer; display:inline-flex; align-items:center; gap:5px; flex-shrink:0; box-shadow:0 1px 4px rgba(37,211,102,0.3);"><i class="fab fa-whatsapp"></i> Share List</button>' : '');
};

window.buildSharedFavListLink = async function (prodList, listTitle) {
    var listToShare = Array.isArray(prodList) && prodList.length ? prodList : window.getFavListProducts();
    var docIds = [];
    var seen = new Set();
    listToShare.forEach(function (p) {
        if (!p) return;
        var key = String(p.docId || p.id || '').trim();
        if (key && !seen.has(key)) {
            seen.add(key);
            docIds.push(key);
        }
    });
    if (docIds.length === 0) return 'https://durga-sarees.web.app';
    var title = String(listTitle || window.getActiveFavListName() || 'Selected Collection').trim().slice(0, 50);

    try {
        var token = (typeof getCachedAuthToken === 'function') ? await getCachedAuthToken(false) : null;
        if (token) {
            var shortId = 'L_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
            var fsUrl = 'https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/SharedLists/' + encodeURIComponent(shortId);
            var body = {
                fields: {
                    title: { stringValue: title },
                    productIds: { arrayValue: { values: docIds.map(function (id) { return { stringValue: id }; }) } },
                    createdBy: { stringValue: String(typeof getActiveUserId === 'function' ? getActiveUserId() : (activeUser || '')) },
                    createdAt: { timestampValue: new Date().toISOString() }
                }
            };
            var res = await window.fetchWithRetry(fsUrl, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
                body: JSON.stringify(body)
            }, 1);
            if (res && res.ok) {
                return 'https://durga-sarees.web.app/l/' + encodeURIComponent(shortId);
            }
        }
    } catch (e) { }

    return 'https://durga-sarees.web.app/?favids=' + encodeURIComponent(docIds.slice(0, 60).join(',')) + '&favtitle=' + encodeURIComponent(title);
};

window.shareActiveFavList = async function () {
    var favProducts = window.getFavListProducts();
    if (!favProducts.length) {
        alert('No products in this favorite list to share.');
        return;
    }
    var listName = window.getActiveFavListName();
    var shareUrl = await window.buildSharedFavListLink(favProducts, listName);
    var msg = '*Durga Sarees, Surat - ' + listName + '*\n\nView ' + favProducts.length + ' selected items in one link:\n' + shareUrl + '\n\nThank You,\n*Durga Sarees, Surat*';

    var isNative = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
    var sharePlugin = isNative ? (window.CapacitorShare || (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Share)) : null;
    if (sharePlugin) {
        try {
            await sharePlugin.share({ title: listName + ' - Durga Sarees', text: msg });
            return;
        } catch (err) {
            if (err && err.message && err.message.toLowerCase().includes('cancel')) return;
        }
    }
    if (typeof navigator !== 'undefined' && navigator.share) {
        try {
            await navigator.share({ title: listName + ' - Durga Sarees', text: msg });
            return;
        } catch (err2) {
            if (err2 && (err2.name === 'AbortError' || (err2.message && err2.message.toLowerCase().includes('cancel')))) return;
        }
    }
    window.open('https://wa.me/?text=' + encodeURIComponent(msg), '_blank');
};

window.isMobileWebGuestEnv = function () {
    if (window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform()) {
        return { isMobileWeb: false, isAndroid: false, isIos: false };
    }
    var ua = (typeof navigator !== 'undefined' && navigator.userAgent) ? navigator.userAgent : '';
    var isIos = /iPhone|iPad|iPod/i.test(ua);
    var isAndroid = !isIos && /Android/i.test(ua);
    var isMobile = isIos || isAndroid || /Mobile|webOS|BlackBerry|IEMobile|Opera Mini/i.test(ua);
    return { isMobileWeb: isMobile, isAndroid: isAndroid, isIos: isIos };
};

window.buildMobileAppInstallHtml = function (compact) {
    var env = window.isMobileWebGuestEnv();
    var playUrl = 'https://play.google.com/store/apps/details?id=com.durgasarees.catalog';
    if (env.isMobileWeb && env.isIos) {
        return '<div style="background:#f8fafc; border:1px solid #cbd5e1; border-radius:8px; padding:' + (compact ? '6px 10px' : '10px 12px') + '; font-size:11.5px; color:#334155; text-align:center;">' +
            '<i class="fas fa-mobile-alt" style="color:#be185d;"></i> <b>iPhone / Safari:</b> Continue on Web or tap <b>Share &rarr; Add to Home Screen</b>.' +
            '</div>';
    }
    var btnPad = compact ? '9px 12px' : '12px 14px';
    var fSize = compact ? '12.5px' : '13.5px';
    return '<a href="' + playUrl + '" target="_blank" rel="noopener" style="display:flex; background:#ff3f6c; color:#fff; text-decoration:none; padding:' + btnPad + '; border-radius:8px; font-weight:800; font-size:' + fSize + '; align-items:center; justify-content:center; gap:6px; text-align:center;">' +
        '<span>&#9654;</span><span>Install on Google Play</span></a>';
};

window.initLoginMobileInstallCard = function () {
    var slot = document.getElementById('loginMobileInstallCard');
    if (!slot) return;
    var env = window.isMobileWebGuestEnv();
    if (!env.isMobileWeb) {
        slot.style.display = 'none';
        return;
    }
    var inner = window.buildMobileAppInstallHtml(true);
    if (!inner) { slot.style.display = 'none'; return; }
    slot.innerHTML = '<div style="font-size:11.5px; font-weight:800; color:#334155; margin-bottom:6px; text-align:center;">Get Durga Sarees App</div>' + inner;
    slot.style.display = 'block';
};

window.maybeShowMobilePlayStorePopup = function () {
    var env = window.isMobileWebGuestEnv();
    if (!env.isMobileWeb || !env.isAndroid) return;
    try {
        if (sessionStorage.getItem('ds_play_popup_shown') === '1') return;
        sessionStorage.setItem('ds_play_popup_shown', '1');
    } catch (e) { }
    var existing = document.getElementById('guestDownloadPromptModal');
    if (existing && existing.style.display === 'flex') return;
    window.promptGuestAppDownload('', null, true);
};

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
        window.initLoginMobileInstallCard();
        setTimeout(window.maybeShowMobilePlayStorePopup, 900);
    });
} else {
    setTimeout(function () {
        window.initLoginMobileInstallCard();
        setTimeout(window.maybeShowMobilePlayStorePopup, 900);
    }, 0);
}

window.promptGuestAppDownload = function (prodName, event, isAutoWelcome) {
    if (event) event.stopPropagation();
    var modal = document.getElementById('guestDownloadPromptModal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'guestDownloadPromptModal';
        modal.style.cssText = 'position:fixed; inset:0; background:rgba(15,23,42,0.72); z-index:1000000; display:flex; align-items:center; justify-content:center; padding:18px;';
        modal.onclick = function () { modal.style.display = 'none'; };
        modal.innerHTML = '<div onclick="event.stopPropagation()" style="background:#fff; border-radius:14px; padding:22px 18px; width:100%; max-width:360px; text-align:center; box-shadow:0 12px 30px rgba(0,0,0,0.3);">' +
            '<div style="width:52px; height:52px; border-radius:26px; background:#fff1f2; color:#ff3f6c; display:flex; align-items:center; justify-content:center; margin:0 auto 12px; font-size:22px;"><i class="fab fa-google-play"></i></div>' +
            '<div id="guestPromptTitle" style="font-size:17px; font-weight:800; color:#0f172a; margin-bottom:6px;">Install Durga Sarees App</div>' +
            '<div style="font-size:13px; color:#475569; line-height:1.45; margin-bottom:16px;">Open the official <b>Durga Sarees</b> app from Google Play to view all designs, wholesale prices, live stock &amp; place orders easily.</div>' +
            '<div id="guestPromptButtonsSlot" style="margin-bottom:10px;"></div>' +
            '<button id="guestPromptDismissBtn" type="button" onclick="document.getElementById(\'guestDownloadPromptModal\').style.display=\'none\'" style="background:#f1f5f9; color:#334155; border:none; padding:9px 14px; border-radius:8px; font-size:12px; font-weight:700; width:100%; cursor:pointer;">Continue on Web</button>' +
            '</div>';
        document.body.appendChild(modal);
    }
    var tEl = document.getElementById('guestPromptTitle');
    if (tEl) tEl.innerText = prodName ? ('Open "' + prodName + '" in App') : 'Install Durga Sarees App';
    var disBtn = document.getElementById('guestPromptDismissBtn');
    if (disBtn) disBtn.innerText = isAutoWelcome ? 'Continue on Web' : 'Back to Shared Images';
    var slot = document.getElementById('guestPromptButtonsSlot');
    if (slot) slot.innerHTML = window.buildMobileAppInstallHtml(false);
    modal.style.display = 'flex';
};

window.renderGuestStickyDownloadBar = function (hostEl, isFixed) {
    if (!hostEl) return;
    var bar = document.getElementById('guestDownloadBtn');
    if (!bar) {
        bar = document.createElement('div');
        bar.id = 'guestDownloadBtn';
        bar.style.cssText = (isFixed ? 'position:fixed;' : 'position:absolute;') +
            ' bottom:0; left:0; width:100%; padding:10px 12px calc(10px + env(safe-area-inset-bottom)); background:#fff; border-top:1px solid #e2e8f0; z-index:999999; box-shadow:0 -4px 15px rgba(0,0,0,0.18); box-sizing:border-box;';
        hostEl.appendChild(bar);
    }
    var env = window.isMobileWebGuestEnv();
    if (env.isMobileWeb) {
        bar.innerHTML = '<div style="font-size:11px; font-weight:700; color:#334155; text-align:center; margin-bottom:6px;">To view Wholesale Prices &amp; Order — Install Durga Sarees App</div>' +
            window.buildMobileAppInstallHtml(true);
    } else {
        bar.innerHTML = '<a href="https://play.google.com/store/apps/details?id=com.durgasarees.catalog" target="_blank" rel="noopener" style="display:block; background:#ff3f6c; color:#fff; padding:12px 14px; border-radius:8px; text-align:center; text-decoration:none; font-size:14px; font-weight:800;">Install Durga Sarees App — View Wholesale Prices &amp; Order</a>';
    }
};

window.applyGuestListUI = function (listTitle) {
    var hdr = document.querySelector('.hdr');
    if (hdr) {
        hdr.innerHTML = '<div style="display:flex; align-items:center; justify-content:space-between; width:100%; gap:10px;">' +
            '<img src="logo.png" style="height:32px; width:auto;">' +
            '<span style="font-size:13px; font-weight:800; color:#be185d; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">' + esc(listTitle || 'Shared Collection') + '</span>' +
            '<a href="https://play.google.com/store/apps/details?id=com.durgasarees.catalog" style="background:#ff3f6c; color:#fff; text-decoration:none; padding:5px 10px; border-radius:14px; font-size:11px; font-weight:800; flex-shrink:0;">Get App</a>' +
            '</div>';
    }
    ['searchContainer', 'sectionTabBar', 'horizontalCategoryStrip', 'orderOnBehalfBanner', 'favListsBar'].forEach(function (id) {
        var el = document.getElementById(id);
        if (el) el.style.display = 'none';
    });
    var bNav = document.querySelector('.myntra-bottom-nav');
    if (bNav) bNav.style.display = 'none';
    var appBody = document.getElementById('appBody');
    if (appBody) window.renderGuestStickyDownloadBar(appBody, true);
};

window.handleSharedFavListUrl = async function (rawUrl) {
    try {
        var urlObj = new URL(rawUrl || window.location.href, window.location.origin);
        var listId = urlObj.searchParams.get('list');
        var favIdsParam = urlObj.searchParams.get('favids');
        var favTitle = urlObj.searchParams.get('favtitle') || 'Shared Collection';
        if (!listId && !favIdsParam) return;

        var productIds = [];
        if (listId) {
            var fsUrl = 'https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/SharedLists/' + encodeURIComponent(listId);
            // Public-read SharedLists: fetch WITHOUT Authorization header so stale/expired user tokens never cause a 401
            var res = await fetch(fsUrl, { method: 'GET', cache: 'no-store' }).catch(function () { return null; });
            if (!res || !res.ok) {
                await new Promise(function (r) { setTimeout(r, 600); });
                res = await fetch(fsUrl, { method: 'GET', cache: 'no-store' }).catch(function () { return null; });
            }
            if (res && res.ok) {
                var doc = await res.json();
                var f = (doc && doc.fields) ? doc.fields : {};
                if (f.title && f.title.stringValue) favTitle = f.title.stringValue;
                if (f.productIds && f.productIds.arrayValue && Array.isArray(f.productIds.arrayValue.values)) {
                    productIds = f.productIds.arrayValue.values.map(function (v) { return String(v.stringValue || '').trim(); }).filter(Boolean);
                }
            }
        }
        if (productIds.length === 0 && favIdsParam) {
            productIds = favIdsParam.split(',').map(function (s) { return decodeURIComponent(s).trim(); }).filter(Boolean);
        }
        if (productIds.length === 0) {
            try { localStorage.removeItem('ds_pending_shared_list_url'); } catch (ce) { }
            if (typeof applyFilter === 'function') applyFilter();
            alert('Could not load the shared list. Please check your internet connection and tap the link again.');
            return;
        }

        try { localStorage.removeItem('ds_pending_shared_list_url'); } catch (ce2) { }
        window.pendingSharedListUrl = null;

        var idSet = new Set(productIds);
        if (window.isGuestMode || !activeUser || activeUser === 'null' || activeUser === 'undefined') {
            window.isGuestMode = true;
            window.isGuestListMode = true;
            window._guestSharedListIds = idSet;
            window._guestSharedListTitle = favTitle;
            window.applyGuestListUI(favTitle);
            if (typeof applyFilter === 'function') applyFilter();
            return;
        }

        // Active customer: create/update named fav list and add all shared items to favorites (avoiding duplicate list names)
        if (!window.favListsData) window.initFavLists();
        var targetListId = listId ? ('shared_' + listId) : ('shared_' + Date.now().toString(36));
        if (!window.favListsData.lists[targetListId]) {
            var sameNameExisting = (typeof window.findFavListByName === 'function') ? window.findFavListByName(favTitle, 'default') : null;
            if (sameNameExisting) targetListId = sameNameExisting.id;
        }
        var existingItems = (window.favListsData.lists[targetListId] && window.favListsData.lists[targetListId].items) ? window.favListsData.lists[targetListId].items : {};
        var matchedCount = 0;
        productIds.forEach(function (rawId) {
            existingItems[rawId] = true;
            var p = (allProducts || []).find(function (x) { return x.docId === rawId || x.id === rawId; });
            if (p) {
                existingItems[p.id] = true;
                if (p.docId) existingItems[p.docId] = true;
                matchedCount++;
            }
        });
        if (matchedCount === 0) matchedCount = productIds.length;
        window.favListsData.lists[targetListId] = {
            id: targetListId,
            name: favTitle,
            items: existingItems,
            updatedAt: Date.now()
        };
        window.favListsData.activeListId = targetListId;
        favorites = existingItems;
        window.saveFavLists();

        showOnlyFavs = true;
        var favIcon = document.getElementById('favTopIcon');
        if (favIcon) {
            favIcon.classList.remove('far');
            favIcon.classList.add('fas');
            favIcon.style.color = 'var(--myntra-pink)';
        }
        if (window.location.search && (window.location.search.includes('list=') || window.location.search.includes('favids='))) {
            try { history.replaceState(null, '', window.location.pathname); } catch (he) { }
        }
        if (typeof updateCartHeader === 'function') updateCartHeader();
        if (typeof window.renderFavListsBar === 'function') window.renderFavListsBar();
        if (typeof applyFilter === 'function') applyFilter();

        var toast = document.createElement('div');
        toast.style.cssText = 'position:fixed; bottom:80px; left:50%; transform:translateX(-50%); background:#0f172a; color:#fff; padding:9px 16px; border-radius:20px; font-size:12px; font-weight:bold; z-index:999999; box-shadow:0 4px 12px rgba(0,0,0,0.3);';
        toast.innerText = 'Added ' + matchedCount + ' items to "' + favTitle + '"';
        document.body.appendChild(toast);
        setTimeout(function () { toast.remove(); }, 3000);
    } catch (e) {
        console.warn('handleSharedFavListUrl error:', e);
    }
};

function toggleFav(pid, event) {
    if (event) event.stopPropagation();
    if (window.isGuestListMode || window.isGuestMode) {
        window.promptGuestAppDownload('', event);
        return;
    }
    if (!window.favListsData) window.initFavLists();
    var p = allProducts.find(x => x.id === pid);
    var isFav = !favorites[pid] && (!p || !p.docId || !favorites[p.docId]);
    if (isFav) {
        favorites[pid] = true;
        if (p && p.docId) favorites[p.docId] = true;
    } else {
        delete favorites[pid];
        if (p && p.docId) delete favorites[p.docId];
    }
    window.saveFavLists();
    refreshCardUI(pid);
    if (typeof window.renderFavListsBar === 'function') window.renderFavListsBar();
    if (typeof showOnlyFavs !== 'undefined' && showOnlyFavs && typeof applyFilter === 'function') applyFilter();

    if (p) manageProductHDCache(p, isFav ? 'CACHE' : 'DELETE');
}

function updateCartHeader() {
    var count = 0;
    for (var k in cart) {
        if (cart[k] && cart[k].qty) {
            count += parseInt(cart[k].qty) || 0;
        }
    }
    var els = document.querySelectorAll('.cart-badge-top, #cartCountHeader, #cartPanelCountHeader, #floatCartCount');
    els.forEach(e => e.innerText = count);
    var floatBtn = document.getElementById('placeOrderFloat');
    if (floatBtn) {
        if (typeof showOnlyFavs !== 'undefined' && showOnlyFavs) {
            floatBtn.style.display = 'flex';
            floatBtn.innerHTML = '<i class="fas fa-heart-broken"></i> <span>Clear Fav</span>';
            floatBtn.onclick = function () { window.clearFavorites(); };
        } else {
            floatBtn.style.display = count > 0 ? 'flex' : 'none';
            floatBtn.innerHTML = '<i class="fas fa-shopping-bag"></i> <span>Place Order</span>';
            floatBtn.onclick = function () { openCart(); };
        }
    }
}

window.clearFavorites = function () {
    var lName = window.getActiveFavListName ? window.getActiveFavListName() : 'favorites';
    if (confirm("Are you sure you want to clear all items in \"" + lName + "\"?")) {
        favorites = {};
        if (typeof window.saveFavLists === 'function') window.saveFavLists();
        else { try { localStorage.setItem("dsFavs", JSON.stringify(favorites)); } catch (e) { } }
        if (typeof window.renderFavListsBar === 'function') window.renderFavListsBar();
        if (typeof applyFilter === 'function') applyFilter();
    }
};


// ====================================
// 4. PRODUCT DETAIL (SWIPE DECK)
// ====================================
var missingDesignSvg = "data:image/svg+xml;utf8," + encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800" viewBox="0 0 600 800">
    <rect width="100%" height="100%" fill="#f5f5f6"/>
    <text x="50%" y="45%" dominant-baseline="middle" text-anchor="middle" font-family="sans-serif" font-size="24" font-weight="bold" fill="#6c757d">Design Image</text>
    <text x="50%" y="52%" dominant-baseline="middle" text-anchor="middle" font-family="sans-serif" font-size="20" fill="#adb5bd">Not Found on Server</text>
</svg>
`);

function loadAndCacheDesignImage(imgEl, url, designGridUrl, productId, fileName, folderPath, isCover, zoomFolderPath, isInStock) {
    if (imgEl.getAttribute('data-loaded-zoom') === 'true') return;
    // Run immediately (no setTimeout) so IDB lookup starts in the same microtask queue
    (async function () {
        try {
            // Helper to check IDB by URL, extension swap, or design-key scan
            async function findGridBlobInDb() {
                var gb = null;
                if (designGridUrl) {
                    gb = await getImageFromDB(designGridUrl);
                    if (!gb) {
                        var lg0 = designGridUrl.toLowerCase(), fg0 = null;
                        if (lg0.includes('.webp?alt=media')) fg0 = designGridUrl.replace(/\.webp\?alt=media/i, '.jpg?alt=media');
                        else if (lg0.includes('.jpg?alt=media')) fg0 = designGridUrl.replace(/\.jpg\?alt=media/i, '.webp?alt=media');
                        else if (lg0.includes('.jpeg?alt=media')) fg0 = designGridUrl.replace(/\.jpeg\?alt=media/i, '.jpg?alt=media');
                        else if (lg0.includes('.png?alt=media')) fg0 = designGridUrl.replace(/\.png\?alt=media/i, '.webp?alt=media');
                        if (fg0) gb = await getImageFromDB(fg0);
                    }
                }
                if (!gb && folderPath && typeof window.findDesignKeyInCache === 'function') {
                    try {
                        var matchKey = await window.findDesignKeyInCache(folderPath, fileName);
                        if (matchKey) gb = await getImageFromDB(matchKey);
                    } catch (ke) { }
                }
                if (!gb && folderPath) {
                    try {
                        var covEntry = window.dsCoverTimeCache && window.dsCoverTimeCache[folderPath];
                        var covFile = (covEntry && typeof covEntry === 'object') ? covEntry.file : null;
                        if (covFile && typeof window.isSameDesign === 'function' && window.isSameDesign(covFile, fileName)) {
                            gb = await getImageFromDB(folderPath);
                        }
                    } catch (ce) { }
                }
                return gb;
            }

            // Packed designs: show Grid thumbnail ONLY on product page (never auto-fetch/cache Zoom unless tapped in openFs)
            if (!isInStock) {
                if (imgEl.dataset.loadedGrid !== 'true') {
                    var packedGridBlob = await findGridBlobInDb();
                    if (packedGridBlob) {
                        window.renderBlobToImg(imgEl, packedGridBlob);
                        imgEl.dataset.loadedGrid = 'true';
                        return;
                    }
                    if (imgEl.complete && imgEl.naturalWidth > 1 && imgEl.src && !imgEl.src.startsWith('data:')) {
                        imgEl.dataset.loadedGrid = 'true';
                        return;
                    }
                    if (designGridUrl && navigator.onLine) {
                        try {
                            var pr = await window.fetchWithRetry(designGridUrl, {}, 1);
                            if (!pr || pr.status === 404) {
                                var lgAlt = designGridUrl.toLowerCase(), fgAlt = null;
                                if (lgAlt.includes('.webp?alt=media')) fgAlt = designGridUrl.replace(/\.webp\?alt=media/i, '.jpg?alt=media');
                                else if (lgAlt.includes('.jpg?alt=media')) fgAlt = designGridUrl.replace(/\.jpg\?alt=media/i, '.webp?alt=media');
                                else if (lgAlt.includes('.jpeg?alt=media')) fgAlt = designGridUrl.replace(/\.jpeg\?alt=media/i, '.jpg?alt=media');
                                else if (lgAlt.includes('.png?alt=media')) fgAlt = designGridUrl.replace(/\.png\?alt=media/i, '.webp?alt=media');
                                if (fgAlt) pr = await window.fetchWithRetry(fgAlt, {}, 1);
                            }
                            if (pr && pr.ok) {
                                var pb = await pr.blob();
                                if (pb && pb.size > 0) {
                                    saveImageToDB(designGridUrl, pb);
                                    window.renderBlobToImg(imgEl, pb);
                                    imgEl.dataset.loadedGrid = 'true';
                                }
                            }
                        } catch (pe) { }
                    }
                }
                return;
            }

            // STEP 1: IDB direct hit for zoom (Fastest — check both url and .webp/.jpg variant before Grid placeholder)
            var zoomBlob = await getImageFromDB(url);
            if (!zoomBlob && url) {
                var lu0 = url.toLowerCase(), fb0 = null;
                if (lu0.includes('.webp?alt=media')) fb0 = url.replace(/\.webp\?alt=media/i, '.jpg?alt=media');
                else if (lu0.includes('.jpg?alt=media')) fb0 = url.replace(/\.jpg\?alt=media/i, '.webp?alt=media');
                else if (lu0.includes('.jpeg?alt=media')) fb0 = url.replace(/\.jpeg\?alt=media/i, '.jpg?alt=media');
                else if (lu0.includes('.png?alt=media')) fb0 = url.replace(/\.png\?alt=media/i, '.webp?alt=media');
                if (fb0) zoomBlob = await getImageFromDB(fb0);
            }
            if (zoomBlob) {
                console.log('[ZOOM] IDB HIT:', fileName);
                window.renderBlobToImg(imgEl, zoomBlob);
                imgEl.dataset.loadedZoom = 'true';
                return;
            }

            // STEP 2: Show THIS ready design's own Grid image from IDB if not already pre-rendered
            if (imgEl.dataset.loadedGrid !== 'true') {
                var gridBlob = await findGridBlobInDb();
                if (gridBlob && imgEl.dataset.loadedZoom !== 'true') {
                    window.renderBlobToImg(imgEl, gridBlob);
                    imgEl.dataset.loadedGrid = 'true';
                }
            }

            // STEP 3: No distinct zoom or offline? Skip network fetch cleanly.
            if (!url || url === designGridUrl) {
                imgEl.dataset.loadedZoom = 'true';
                return;
            }
            if (!navigator.onLine) return;

            // STEP 4: Fetch zoom from network (RAM ONLY - NO permanent storage bloat)
            console.log('[ZOOM] Network fetch:', fileName);
            var r = await window.fetchWithRetry(url);
            if (r.ok) {
                var blob = await r.blob();
                if (blob.size === 0) throw new Error("Zero byte blob");
                if (isInStock || window.isSuperAdmin || window.isAdmin || blob.size < 600000) {
                    saveImageToDB(url, blob);
                    console.log('[ZOOM] Persisted crisp Zoom to IDB Storage:', fileName);
                } else {
                    console.log('[ZOOM] Retained in transient RAM Only (Large PACKED Item):', fileName);
                }
                if (imgEl.dataset.loadedZoom !== 'true') {
                    window.renderBlobToImg(imgEl, blob);
                    imgEl.dataset.loadedZoom = 'true';
                }
                console.log('[ZOOM] Loaded into RAM:', fileName);
            } else if (r.status === 404 || r.status === 403) {
                // STEP 5: Extension fallback (.webp <-> .jpg) then Jpg/Ready Designs & Jpg/ folder fallback
                var fbUrl = null, lu = url.toLowerCase();
                if (lu.includes('.webp?alt=media')) fbUrl = url.replace(/\.webp\?alt=media/i, '.jpg?alt=media');
                else if (lu.includes('.jpg?alt=media')) fbUrl = url.replace(/\.jpg\?alt=media/i, '.webp?alt=media');
                else if (lu.includes('.jpeg?alt=media')) fbUrl = url.replace(/\.jpeg\?alt=media/i, '.jpg?alt=media');
                else if (lu.includes('.png?alt=media')) fbUrl = url.replace(/\.png\?alt=media/i, '.webp?alt=media');

                var fallbackCandidates = [];
                if (fbUrl) fallbackCandidates.push(fbUrl);
                var prodObj = window.allProducts && window.allProducts.find(function (x) { return x.id === productId; });
                var fmt = window.getProductFormatFolders ? window.getProductFormatFolders(prodObj || { gridUrl: folderPath, zoomUrl: zoomFolderPath }) : null;
                var baseDesign = String(fileName || '').replace(/\.[^/.]+$/, '');
                if (fmt && Array.isArray(fmt.jpgAll) && baseDesign) {
                    var fbOrigin = "https://firebasestorage.googleapis.com/v0/b/durga-sarees.firebasestorage.app/o/";
                    fmt.jpgAll.forEach(function (jDir) {
                        var encJDir = jDir.split('/').filter(Boolean).map(function (s) { return encodeURIComponent(s.trim()); }).join('%2F');
                        if (encJDir) {
                            fallbackCandidates.push(fbOrigin + encJDir + '%2F' + encodeURIComponent(baseDesign + '.jpg') + '?alt=media');
                        }
                    });
                }

                var loadedFallback = false;
                for (var fci = 0; fci < fallbackCandidates.length; fci++) {
                    var candUrl = fallbackCandidates[fci];
                    if (!candUrl || candUrl === url) continue;
                    try {
                        var r2 = await window.fetchWithRetry(candUrl, {}, 1);
                        if (r2 && r2.ok) {
                            var b2 = await r2.blob();
                            if (b2 && b2.size > 0) {
                                if (isInStock || window.isSuperAdmin || window.isAdmin || b2.size < 600000) {
                                    saveImageToDB(candUrl, b2);
                                }
                                if (imgEl.dataset.loadedZoom !== 'true') {
                                    window.renderBlobToImg(imgEl, b2);
                                    imgEl.dataset.loadedZoom = 'true';
                                }
                                if (typeof window.logAppError === 'function') {
                                    window.logAppError('Image Fallback', 'Detail Zoom fallback: ' + (prodObj ? prodObj.name : productId) + ' | ' + fileName + ' -> ' + candUrl.split('%2F').slice(-2).join('/').split('?')[0]);
                                }
                                loadedFallback = true;
                                break;
                            }
                        }
                    } catch (fe) { }
                }
                if (!loadedFallback) {
                    imgEl.dataset.loadedZoom = 'true'; // Stop trying, keep Grid image
                    if (isInStock) {
                        window._loggedMissingZoom = window._loggedMissingZoom || {};
                        var pTitle = prodObj ? prodObj.name : (folderPath || productId);
                        var mKey = pTitle + '|' + fileName;
                        if (!window._loggedMissingZoom[mKey]) {
                            window._loggedMissingZoom[mKey] = true;
                            if (typeof window.logAppError === 'function') {
                                window.logAppError('AUDITOR: Zoom Missing', pTitle + ' | ' + fileName + ' (Grid shown; missing in Zoom/Jpg)');
                            }
                        }
                    }
                }
            } else {
                var errTextOrig = await r.text().catch(() => "No text");
                if (typeof window.logAppError === 'function') {
                    window.logAppError('AUDITOR: Zoom Fetch Error', `HTTP ${r.status} | ${errTextOrig.substring(0, 100)}`);
                }
                imgEl.dataset.loadedZoom = 'true';
            }
        } catch (e) {
            console.error('[ZOOM] Error for', fileName, ':', e.message);
            var zErrMsg = String(e && e.message ? e.message : e || '');
            var isOfflineZoom = (typeof navigator !== 'undefined' && navigator.onLine === false) || /offline|Failed to fetch|NetworkError|Load failed|AbortError/i.test(zErrMsg);
            if (!isOfflineZoom) {
                var prod = window.allProducts && window.allProducts.find(x => x.id === productId);
                var pName = prod ? prod.name : productId;
                if (typeof window.logAppError === 'function') {
                    window.logAppError('Zoom Image Error', zErrMsg + " | " + pName);
                }
            }
        }
    })();
}

function fetchZoomNatively(zoomUrl, imgEl) {
    if (!zoomUrl) return;
    var tempImg = new Image();
    tempImg.onload = function () {
        if (imgEl.dataset.loadedZoom !== 'true') {
            if (imgEl.dataset.tempBlobUrl) {
                URL.revokeObjectURL(imgEl.dataset.tempBlobUrl);
                imgEl.removeAttribute('data-temp-blob-url');
            }
            imgEl.src = zoomUrl;
            imgEl.dataset.loadedZoom = "true";
        }
    };
    tempImg.onerror = function () {
        if (imgEl.dataset.loadedZoom === "true") return;
        var newZoomUrl = null;
        var lowerUrl = zoomUrl.toLowerCase();
        var extMatch = zoomUrl.match(/\/([^/?]+)\?alt=media/i);
        var filename = extMatch ? extMatch[1] : zoomUrl;
        var extChangeMsg = "";

        if (lowerUrl.includes('.webp?alt=media')) { newZoomUrl = zoomUrl.replace(/\.webp\?alt=media/i, '.jpg?alt=media'); extChangeMsg = ".webp -> .jpg"; }
        else if (lowerUrl.includes('.jpg?alt=media')) { newZoomUrl = zoomUrl.replace(/\.jpg\?alt=media/i, '.webp?alt=media'); extChangeMsg = ".jpg -> .webp"; }
        else if (lowerUrl.includes('.jpeg?alt=media')) { newZoomUrl = zoomUrl.replace(/\.jpeg\?alt=media/i, '.jpg?alt=media'); extChangeMsg = ".jpeg -> .jpg"; }
        else if (lowerUrl.includes('.png?alt=media')) { newZoomUrl = zoomUrl.replace(/\.png\?alt=media/i, '.webp?alt=media'); extChangeMsg = ".png -> .webp"; }

        console.log('[ZOOM] Image Fallback Triggered:', `Trying ${extChangeMsg} for ${filename}`);

        if (newZoomUrl) {
            var fallbackImg = new Image();
            fallbackImg.onload = function () {
                if (imgEl.dataset.loadedZoom !== 'true') {
                    if (imgEl.dataset.tempBlobUrl) {
                        URL.revokeObjectURL(imgEl.dataset.tempBlobUrl);
                        imgEl.removeAttribute('data-temp-blob-url');
                    }
                    imgEl.src = newZoomUrl;
                    imgEl.dataset.loadedZoom = "true";
                }
            };
            fallbackImg.onerror = function () {
                if (typeof window.logAppError === 'function') {
                    var newFilename = newZoomUrl.match(/\/([^/?]+)\?alt=media/i);
                    newFilename = newFilename ? newFilename[1] : newZoomUrl;
                    window.logAppError('AUDITOR: Image Fallback Failed (404)', `Both original and fallback missing. Failed on ${newFilename}`);
                }
            };
            fallbackImg.src = newZoomUrl;
        }
    };
    tempImg.src = zoomUrl;
}

window.recordTimeSpent = function () {
    if (window.viewStartTime && typeof curProduct !== 'undefined' && curProduct) {
        let spentMins = (Date.now() - window.viewStartTime) / 60000;
        let today = new Date().toISOString().split('T')[0];
        let historyMap = {};
        try {
            let parsed = JSON.parse(localStorage.getItem('dsLiveHistory'));
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) historyMap = parsed;
        } catch (e) { }

        if (!historyMap[today]) historyMap[today] = {};
        historyMap[today][curProduct.name] = (historyMap[today][curProduct.name] || 0) + spentMins;

        let cutoff = Date.now() - (7 * 24 * 60 * 60 * 1000); // 7 days
        for (let dateKey in historyMap) {
            if (new Date(dateKey).getTime() < cutoff) {
                delete historyMap[dateKey];
            }
        }

        localStorage.setItem('dsLiveHistory', JSON.stringify(historyMap));
        window.viewStartTime = null;
    }
};

function openDetail(productId, skipShow, keepSearchShown, onRenderComplete) {
    if (document.activeElement) document.activeElement.blur(); // Hide keyboard when opening a product

    var fabPaste = document.getElementById('fabPasteImages');
    if (fabPaste && window.pendingSharedImages && window.pendingSharedImages.length > 0 && (window.isAdminMode || window.isSuperAdmin || window.isAdmin)) {
        fabPaste.style.display = 'flex';
    } else if (fabPaste) {
        fabPaste.style.display = 'none';
    }

    if (typeof window.exitCustShareSelectMode === 'function') {
        window.exitCustShareSelectMode();
    }

    if (!skipShow) {
        cameFromDetail = false;

        // Always reset the product page's internal search UI when a new product is opened
        var dtInput = document.getElementById('dtSearchInput');
        var dtTitle = document.getElementById('dtNameTop');
        if (dtInput) {
            dtInput.style.display = 'none';
            dtInput.value = '';
        }
        if (dtTitle) dtTitle.style.display = 'block';

        var gridWrapper = document.getElementById('gridWrapper');
        if (gridWrapper && gridWrapper.parentNode !== document.getElementById('appBody')) {
            document.getElementById('appBody').appendChild(gridWrapper);
            gridWrapper.style.flex = "";
            gridWrapper.style.overflowY = "";
            gridWrapper.style.paddingBottom = "";
        }
        var detailPanel = document.getElementById('detailPanel');
        var slBody = detailPanel ? detailPanel.querySelector('.sl-body') : null;
        if (slBody) slBody.style.display = 'block';

        if (window.isGuestMode) {
            // Hide all unnecessary app UI for guests
            var hdr = document.querySelector('.hdr');
            if (hdr) hdr.style.display = 'none';
            var bNav = document.querySelector('.myntra-bottom-nav');
            if (bNav) bNav.style.display = 'none';
            var detailBottom = document.getElementById('detailBottomRow');
            if (detailBottom) detailBottom.style.display = 'none';

            // Hide back buttons in the detail panel header
            var slHdr = detailPanel ? detailPanel.querySelector('.sl-hdr') : null;
            if (slHdr) slHdr.style.display = 'none';

            // Add the sticky "Download App" bar (Play Store + Direct APK on mobile Android, Web note on iOS)
            if (detailPanel && typeof window.renderGuestStickyDownloadBar === 'function') {
                window.renderGuestStickyDownloadBar(detailPanel, false);
            }
        }

        if (!keepSearchShown) {
            var input = document.getElementById('srchMainInput');
            var logo = document.getElementById('appLogoImg');
            if (input && input.style.display !== 'none') {
                input.style.display = 'none';
                if (logo) logo.style.display = 'block';
            }
        }
    }

    if (window.viewStartTime && typeof curProduct !== 'undefined' && curProduct) {
        window.recordTimeSpent();
    }

    var targetPidLower = '';
    try { targetPidLower = decodeURIComponent(String(productId || '')).toLowerCase(); } catch (e) { targetPidLower = String(productId || '').toLowerCase(); }
    var p = allProducts.find(function (x) {
        var xDoc = '';
        try { xDoc = decodeURIComponent(String(x.docId || '')).toLowerCase(); } catch (e) { xDoc = String(x.docId || '').toLowerCase(); }
        return x.id === productId || x.docId === productId ||
            (xDoc && xDoc === targetPidLower) ||
            (x.sku && String(x.sku).toLowerCase() === String(productId).toLowerCase()) ||
            (x.name && String(x.name).toLowerCase() === String(productId).toLowerCase());
    });
    if (!p) {
        if (typeof window.logAppError === 'function') window.logAppError('Open Product Missing', 'ID not found in catalog: ' + String(productId || ''));
        return;
    }
    window._detailRenderSeq = (window._detailRenderSeq || 0) + 1;
    var renderSeq = window._detailRenderSeq;
    var openCardTargetDesign = window._pendingMainCardDesign || '';
    window._pendingMainCardDesign = null;
    if (window._detailListCtrl) { try { window._detailListCtrl.abort(); } catch (e) { } }
    window._detailListCtrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    curProduct = p;
    window.viewStartTime = Date.now();

    // Log to recent surfing list immediately so Live Customer admin sees every product
    if (typeof window.recordProductSurf === 'function') {
        window.recordProductSurf(p, openCardTargetDesign || '', 'detail');
    }

    if (typeof window.updateLivePresence === 'function') {
        window.updateLivePresence(productId, true);
    }

    // Sync Active Section Theme on Deep Link / openDetail (Audit Fix 6)
    var pSec = p.section || 'sarees';
    if (window.isDeepLinkOpen) {
        window.isDeepLinkOpen = false;
        window.activeSection = pSec;
        if (window.applySectionTheme) window.applySectionTheme(pSec);
        if (window.renderSectionTabBar) window.renderSectionTabBar();
    } else if (pSec && window.activeSection !== 'all' && pSec !== window.activeSection) {
        if (window.applySectionTheme) window.applySectionTheme(pSec);
        var urlParams = new URLSearchParams(window.location.search);
        if (urlParams.get('pid') || /^\/p\/[^/]+/i.test(window.location.pathname || '')) {
            window.activeSection = pSec;
            if (window.renderSectionTabBar) window.renderSectionTabBar();
        }
    }

    if (p && p.name) {
        if (!window.livePresenceHistory) window.livePresenceHistory = [];
        if (!window.livePresenceHistory.includes(p.name)) {
            window.livePresenceHistory.push(p.name);
            if (window.livePresenceHistory.length > 10) window.livePresenceHistory.shift();
        }
    }

    document.getElementById('dtNameTop').innerText = p.name;
    document.getElementById('dtPriceBot').innerText = (window.getProductEffectivePrice ? window.getProductEffectivePrice(p) : p.price) || '0';
    document.getElementById('dtPackBot').innerText = (p.packing && p.packing !== "") ? p.packing : "-";
    if (typeof window.syncAdminEditableFields === 'function') window.syncAdminEditableFields();

    var dtIgBtn = document.getElementById('dtIgBtn');
    if (dtIgBtn) {
        var hasLinks = p.igLinks && p.igLinks !== "[]" && p.igLinks.trim() !== "";
        dtIgBtn.style.display = (window.isAdminMode || hasLinks) ? "inline-flex" : "none";
    }

    // 🚀 NEW: LIVE SYNC FETCH WHEN OPENING PRODUCT PAGE
    if (p.docId) {
        var docUrl = "https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/Products/" + p.docId;
        window.fetchWithRetry(docUrl, { method: 'GET' }, 1)
            .then(r => r.ok ? r.json() : null)
            .then(data => {
                if (renderSeq !== window._detailRenderSeq) return;
                if (data && data.fields) {
                    var f = data.fields;
                    var livePrice = f.price ? (f.price.doubleValue || f.price.integerValue || 0) : 0;
                    var livePacking = f.packing ? (f.packing.stringValue || (f.packing.integerValue !== undefined ? String(f.packing.integerValue) : "") || (f.packing.doubleValue !== undefined ? String(f.packing.doubleValue) : "") || "1") : "1";
                    var liveIgLinks = f.igLinks ? f.igLinks.stringValue : "[]";
                    var liveSingleCov = (f.coverDesign && f.coverDesign.stringValue !== undefined) ? f.coverDesign.stringValue : "";
                    var liveArrCov = (f.coverDesigns && f.coverDesigns.arrayValue && f.coverDesigns.arrayValue.values) ? f.coverDesigns.arrayValue.values : [];
                    var parsedLiveCov = window._parseCoverDesignsList ? window._parseCoverDesignsList(liveArrCov, liveSingleCov) : (liveSingleCov ? [liveSingleCov] : []);
                    if (parsedLiveCov.length > 0 || liveSingleCov === '') {
                        p.coverDesigns = parsedLiveCov;
                        p.coverDesign = parsedLiveCov[0] || liveSingleCov;
                    }
                    if (f.b2bPrice) p.b2bPrice = f.b2bPrice.doubleValue || f.b2bPrice.integerValue || parseFloat(f.b2bPrice.stringValue) || 0;
                    if (f.superB2bPrice) p.superB2bPrice = f.superB2bPrice.doubleValue || f.superB2bPrice.integerValue || parseFloat(f.superB2bPrice.stringValue) || 0;

                    p.price = livePrice;
                    p.packing = livePacking;
                    p.igLinks = liveIgLinks;
                    if (livePrice > 0 && ((p.b2bPrice > 0 && (p.b2bPrice < livePrice * 0.45 || p.b2bPrice > livePrice)) || (p.superB2bPrice > 0 && (p.superB2bPrice < livePrice * 0.40 || p.superB2bPrice > livePrice)))) {
                        if (window.isSuperAdmin && typeof saveProductEdit === 'function') {
                            saveProductEdit(p, false, true);
                        }
                    }

                    if (curProduct && curProduct.id === p.id) {
                        document.getElementById('dtPriceBot').innerText = (window.getProductEffectivePrice ? window.getProductEffectivePrice(p) : p.price) || '0';
                        document.getElementById('dtPackBot').innerText = (p.packing && p.packing !== "") ? p.packing : "-";
                        if (dtIgBtn) {
                            var hasLiveLinks = p.igLinks && p.igLinks !== "[]" && p.igLinks.trim() !== "";
                            dtIgBtn.style.display = (window.isAdminMode || hasLiveLinks) ? "inline-flex" : "none";
                        }
                    }
                    refreshCardUI(p.id);
                }
            }).catch(e => {
                if (typeof window.logAppError === 'function') window.logAppError('Open Product Sync Error', (p.name || p.docId || '') + ' | ' + (e && e.message ? e.message : String(e)));
            });
    }

    var deck = document.getElementById('dtDesigns');
    if (deck) deck.innerHTML = '';

    if (!skipShow) {
        var detailPanel = document.getElementById('detailPanel');
        var wasOpen = detailPanel && detailPanel.classList.contains('open');
        if (detailPanel) detailPanel.classList.add('open');

        if (!wasOpen && !window.isGuestMode) {
            pushHistoryState('detail');
        } else {
            // Already open, no need to push another identical state!
        }
    }

    var gridPath = p.gridUrl;
    var zoomPath = (p.zoomUrl && p.zoomUrl !== "None") ? p.zoomUrl : p.gridUrl;

    if (window.brokenImagesMap) {
        delete window.brokenImagesMap[gridPath];
        delete window.brokenImagesMap[zoomPath];
    }

    var cleanGridPath = gridPath ? String(gridPath).trim().replace(/\\/g, '/').split('/').filter(Boolean).map(s => s.trim()).join('/') : "";
    var cleanZoomPath = zoomPath && zoomPath !== "None" ? String(zoomPath).trim().replace(/\\/g, '/').split('/').filter(Boolean).map(s => s.trim()).join('/') : cleanGridPath;

    var bucket = "durga-sarees.firebasestorage.app";
    var fbBase = "https://firebasestorage.googleapis.com/v0/b/" + bucket + "/o/";

    if (!cleanGridPath || cleanGridPath === "" || cleanGridPath.toLowerCase() === "none") {
        window.lastRenderedDesignNames = "";
        processFolderItems([]);
        return;
    }
    // List files from Grid path (always has source images), then build Zoom URLs from filenames
    var prefix = cleanGridPath.split('/').filter(Boolean).map(s => encodeURIComponent(s.trim())).join('/') + '/';
    // delimiter=/ means only DIRECT children are returned, not recursive subfolders
    var listUrl = "https://firebasestorage.googleapis.com/v0/b/" + bucket + "/o?prefix=" + prefix + "&delimiter=/";

    var renderedFilesJson = "";

    // 1. Render immediately if cached, otherwise wait for network
    window.lastRenderedDesignNames = "";

    // 2. Fetch actual folder files in background to update/upgrade the swipe deck
    function processFolderItems(items, zoomItems, jpgItems) {
        if (renderSeq !== window._detailRenderSeq) return;
        // Sync cover exists state from the actual directory items
        var coverFound = false;
        // Update main grid image using currently viewed or random in-stock design
        var mainGridImg = document.getElementById("img_" + p.id);
        if (mainGridImg && ((items && items.length > 0) || (zoomItems && zoomItems.length > 0) || (jpgItems && jpgItems.length > 0))) {
            delete window.brokenImagesMap[gridPath];
            var curMainFile = (window.getMainPageViewedFile ? window.getMainPageViewedFile(p) : null) || (window.pickMainProductDesignFile ? window.pickMainProductDesignFile(p) : null);
            window.renderWebpFromFolder(mainGridImg, p.gridUrl, p.zoomUrl, curMainFile || null);
        }

        var zoomByBase = {};
        if (Array.isArray(zoomItems)) {
            zoomItems.forEach(function (zi) {
                if (!zi || !zi.name) return;
                var zf = zi.name.substring(zi.name.lastIndexOf('/') + 1);
                var zLow = zf.toLowerCase();
                if (!/\.(webp|jpg|jpeg|png|gif)$/i.test(zLow)) return;
                var zBase = zLow.replace(/\.[^/.]+$/, '');
                if (!zoomByBase[zBase] || /\.webp$/i.test(zLow)) {
                    zoomByBase[zBase] = zi.name;
                }
            });
        }
        var jpgByBase = {};
        if (Array.isArray(jpgItems)) {
            jpgItems.forEach(function (ji) {
                if (!ji || !ji.name) return;
                var jf = ji.name.substring(ji.name.lastIndexOf('/') + 1);
                var jLow = jf.toLowerCase();
                if (!/\.(webp|jpg|jpeg|png|gif)$/i.test(jLow)) return;
                var jBase = jLow.replace(/\.[^/.]+$/, '');
                if (!jpgByBase[jBase]) jpgByBase[jBase] = ji.name;
            });
        }

        var combinedItems = Array.isArray(items) ? items.slice() : [];
        var seenBases = {};
        combinedItems.forEach(function (it) {
            if (!it || !it.name) return;
            var fn = it.name.substring(it.name.lastIndexOf('/') + 1).toLowerCase();
            seenBases[fn.replace(/\.[^/.]+$/, '')] = true;
        });
        if (Array.isArray(zoomItems)) {
            zoomItems.forEach(function (zi) {
                if (!zi || !zi.name) return;
                var fn = zi.name.substring(zi.name.lastIndexOf('/') + 1);
                var b = fn.toLowerCase().replace(/\.[^/.]+$/, '');
                if (!seenBases[b] && /\.(webp|jpg|jpeg|png|gif)$/i.test(fn)) {
                    seenBases[b] = true;
                    combinedItems.push(Object.assign({}, zi, { _fromAltFolder: true }));
                }
            });
        }
        if (Array.isArray(jpgItems)) {
            jpgItems.forEach(function (ji) {
                if (!ji || !ji.name) return;
                var fn = ji.name.substring(ji.name.lastIndexOf('/') + 1);
                var b = fn.toLowerCase().replace(/\.[^/.]+$/, '');
                if (!seenBases[b] && /\.(webp|jpg|jpeg|png|gif)$/i.test(fn)) {
                    seenBases[b] = true;
                    combinedItems.push(Object.assign({}, ji, { _fromAltFolder: true }));
                }
            });
        }

        var validFiles = [];
        var designMap = {};

        combinedItems.forEach(item => {
            var fullPath = item.name; // Storage path from Grid (or Zoom/Jpg if missing in Grid)
            var filename = fullPath.substring(fullPath.lastIndexOf('/') + 1);
            var lowerName = filename.toLowerCase();

            // Define isCoverImg (legacy cover.* files are excluded)
            var isCoverImg = window.isLegacyCoverName ? window.isLegacyCoverName(lowerName) : /^(cover|cover1)\.(webp|jpg|jpeg|png)$/i.test(lowerName);

            var ext = lowerName.substring(lowerName.lastIndexOf('.'));
            var isVideo = [".mp4", ".mov", ".webm", ".avi", ".mkv", ".3gp", ".ogg"].includes(ext);
            var isImage = [".webp", ".jpg", ".jpeg", ".png", ".gif"].includes(ext);

            if (isVideo || isImage) {
                var designName = filename.substring(0, filename.lastIndexOf('.'));
                var baseLower = designName.toLowerCase();
                var gridEncName = fullPath.split('/').filter(Boolean).map(s => encodeURIComponent(s.trim())).join('%2F');
                var exactZoomPath = zoomByBase[baseLower];
                var exactJpgPath = jpgByBase[baseLower];
                var zoomEncName;
                var isGridOnlyDesign = false;
                if (exactZoomPath) {
                    zoomEncName = exactZoomPath.split('/').filter(Boolean).map(s => encodeURIComponent(s.trim())).join('%2F');
                } else if (Array.isArray(zoomItems) && exactJpgPath) {
                    zoomEncName = exactJpgPath.split('/').filter(Boolean).map(s => encodeURIComponent(s.trim())).join('%2F');
                } else if (Array.isArray(zoomItems) && !item._fromAltFolder && Array.isArray(jpgItems)) {
                    // Both Zoom and Jpg were checked and neither has this design -> Grid-only dormant
                    zoomEncName = gridEncName;
                    if (!isCoverImg && isImage) isGridOnlyDesign = true;
                } else if (Array.isArray(zoomItems) && !item._fromAltFolder && !exactJpgPath) {
                    zoomEncName = gridEncName;
                } else {
                    zoomEncName = cleanZoomPath.split('/').filter(Boolean).map(s => encodeURIComponent(s.trim())).join('%2F') + '%2F' + encodeURIComponent(filename);
                }

                var gridUrl = fbBase + gridEncName + "?alt=media";
                var zoomUrl = fbBase + zoomEncName + "?alt=media";

                // DEDUPLICATION: If we have multiple extensions for the same design, prefer .webp
                if (designMap[designName]) {
                    var existingExt = designMap[designName].ext;
                    if (existingExt === '.webp' && ext !== '.webp') {
                        return; // Keep existing webp, skip this jpg/png
                    }
                }

                designMap[designName] = {
                    name: designName,
                    gridUrl: gridUrl,
                    url: zoomUrl,
                    isVideo: isVideo,
                    isImage: isImage,
                    isCoverImg: isCoverImg,
                    isGridOnly: isGridOnlyDesign,
                    timeCreated: item.timeCreated,
                    ext: ext
                };
            }
        });

        validFiles = Object.values(designMap);

        // Always hide cover/cover1 images from product page — they are only used for the main grid thumbnail
        validFiles = validFiles.filter(f => !f.isCoverImg);

        // 🛡️ SORT LATEST DESIGNS FIRST WITH HIGHEST STOCK FIRST
        validFiles.sort((a, b) => {
            var stockA = p.stock && p.stock[a.name] !== undefined ? p.stock[a.name] : 999;
            var stockB = p.stock && p.stock[b.name] !== undefined ? p.stock[b.name] : 999;
            if (stockA !== stockB) {
                return stockB - stockA; // Highest stock first
            }

            // Sort by newly added images first
            var timeA = a.timeCreated ? new Date(a.timeCreated).getTime() : 0;
            var timeB = b.timeCreated ? new Date(b.timeCreated).getTime() : 0;

            if (timeA !== timeB) {
                return timeB - timeA; // Newest first
            }

            var numA = parseInt(a.name.replace(/\D/g, ''));
            var numB = parseInt(b.name.replace(/\D/g, ''));
            if (isNaN(numA)) numA = 0;
            if (isNaN(numB)) numB = 0;
            return numB - numA;
        });

        if (validFiles.length > 0) {
            renderSwipeDeck(validFiles).then(() => {
                if (typeof onRenderComplete === 'function') {
                    onRenderComplete();
                    onRenderComplete = null;
                }
            });

        } else {
            // No ready designs exist (do NOT show Cover card on product page)
            window.lastRenderedDesignNames = "";
            if (deck) {
                deck.innerHTML = `
                <div style="width:100%; text-align:center; padding:45px 20px; color:var(--text-muted, #64748b); font-size:13px;">
                    <i class="fas fa-images" style="font-size:28px; color:#cbd5e1; margin-bottom:8px; display:block;"></i>
                    <div style="font-weight:700; color:#334155;">No ready design photos yet</div>
                    ${window.isAdminMode ? '<div style="font-size:11px; margin-top:4px;">Tap Camera or Gallery below to add ready designs.</div>' : ''}
                </div>`;
            }
            setTimeout(updateBottomQtyFromActiveDesign, 50);
            updateLiveDetailHeader();
            if (typeof window.initCustShareLongPress === 'function') window.initCustShareLongPress();
            if (typeof onRenderComplete === 'function') {
                onRenderComplete();
                onRenderComplete = null;
            }
        }
    }

    var cachedItems = null;
    if (window.dsFolderCache && Array.isArray(window.dsFolderCache[listUrl]) && window.dsFolderCache[listUrl].some(function (it) { return it && it.name && !/\/(cover|cover1)\./i.test(it.name); })) {
        cachedItems = window.dsFolderCache[listUrl];
    } else {
        // FAST RENDER: Generate pseudo-items from offline sources for instant offline rendering!
        cachedItems = [];
        var added = {};

        function pushItem(k) {
            if (k === "DIRECT" || k === "FULLY_PACKED" || k.toLowerCase().startsWith('cover')) return;
            var fileName = k.includes('.') ? k : k + ".webp";
            if (!added[fileName]) {
                cachedItems.push({ name: cleanGridPath + '/' + fileName });
                added[fileName] = true;
            }
        }

        function pushItemsFromString(str) {
            String(str).split(',').map(d => d.trim()).filter(d => d).forEach(pushItem);
        }

        var masterCacheString = window.dsMasterCache ? window.dsMasterCache[cleanGridPath] : null;

        if (masterCacheString) {
            pushItemsFromString(masterCacheString);
        } else if (Array.isArray(p.storageDesigns) && p.storageDesigns.length > 0) {
            p.storageDesigns.forEach(pushItem);
        } else {
            if (p.ready && typeof window.getProductReadyDesigns === 'function') {
                window.getProductReadyDesigns(p.ready).forEach(pushItem);
            } else if (p.ready) {
                pushItemsFromString(p.ready);
            }
            if (p.stock && typeof p.stock === 'object') {
                Object.keys(p.stock).forEach(pushItem);
            }
        }
    }

    if (cachedItems && cachedItems.length > 0) {
        // Instantly process and render cards from local memory!
        processFolderItems(cachedItems);
    } else {
        if (deck) deck.innerHTML = '<div style="width:100%; text-align:center; padding: 60px 20px; color: var(--text-muted, #888); font-size: 14px;"><i class="fas fa-spinner fa-spin" style="margin-right: 8px;"></i> Loading designs...</div>';
    }

    // ALWAYS fetch from network to sync any newly uploaded admin images (+ cross-folder Zoom/Jpg fallback)
    var listSig = window._detailListCtrl ? window._detailListCtrl.signal : undefined;
    var fmtDetailFolders = window.getProductFormatFolders ? window.getProductFormatFolders(p) : { zoom: cleanZoomPath, jpgAll: [] };
    var fetchFolderSafe = function (folderPath) {
        if (!folderPath) return Promise.resolve([]);
        var pfx = folderPath.split('/').filter(Boolean).map(function (s) { return encodeURIComponent(s.trim()); }).join('/') + '/';
        var u = "https://firebasestorage.googleapis.com/v0/b/" + bucket + "/o?prefix=" + pfx + "&delimiter=/&_t=" + Date.now();
        return fetch(u, { cache: 'no-store', signal: listSig }).then(function (r) { return r.ok ? r.json() : {}; }).then(function (d) { return d.items || []; }).catch(function () { return []; });
    };

    var gridReq = fetch(listUrl + "&_t=" + new Date().getTime(), { cache: 'no-store', signal: listSig })
        .then(function (res) {
            if (!res.ok) throw new Error("HTTP error " + res.status);
            return res.json();
        });
    var zoomReq = (cleanZoomPath && cleanZoomPath !== cleanGridPath) ? fetchFolderSafe(cleanZoomPath) : Promise.resolve(null);

    Promise.all([gridReq, zoomReq])
        .then(async function (pair) {
            if (renderSeq !== window._detailRenderSeq) return;
            var data = pair[0] || {};
            var items = data.items || [];
            var zoomItems = pair[1];
            var jpgItems = null;
            if (Array.isArray(fmtDetailFolders.jpgAll) && fmtDetailFolders.jpgAll.length > 0 && (items.length === 0 || (Array.isArray(zoomItems) && zoomItems.length < items.length))) {
                jpgItems = [];
                for (var ji = 0; ji < fmtDetailFolders.jpgAll.length; ji++) {
                    var jRes = await fetchFolderSafe(fmtDetailFolders.jpgAll[ji]);
                    if (jRes && jRes.length > 0) {
                        jpgItems = jpgItems.concat(jRes);
                    }
                }
            }
            if (!window.dsFolderCache) window.dsFolderCache = {};

            window.dsFolderCache[listUrl] = items;
            try { localStorage.setItem("dsFolderCache", JSON.stringify(window.dsFolderCache)); } catch (e) { }

            function normDesignList(arr) {
                if (!Array.isArray(arr)) return "";
                return Array.from(new Set(arr.filter(function (x) {
                    if (!x || !x.name) return false;
                    var fn = x.name.substring(x.name.lastIndexOf('/') + 1);
                    return /\.(webp|jpg|jpeg|png|gif|mp4|mov|webm|avi|mkv|3gp|ogg)$/i.test(fn) && !(window.isLegacyCoverName ? window.isLegacyCoverName(fn) : /^(cover|cover1)\./i.test(fn));
                }).map(function (x) {
                    return x.name.substring(x.name.lastIndexOf('/') + 1).toLowerCase().replace(/\.[^/.]+$/, '');
                }))).sort().join(',');
            }
            var oldNames = normDesignList(cachedItems);
            var combinedNewArr = (Array.isArray(items) ? items : []).concat(Array.isArray(zoomItems) ? zoomItems : []).concat(Array.isArray(jpgItems) ? jpgItems : []);
            var newNames = normDesignList(combinedNewArr);

            var needsRender = (oldNames !== newNames);
            if (!cachedItems || cachedItems.length === 0) needsRender = true; // Always render if we were stuck on 'Loading designs...'

            if (needsRender) {
                processFolderItems(items, zoomItems, jpgItems);
            }

            // 🚀 JIT PRIORITY SYNC & CLEANUP (Runs asynchronously in background)
            (async function () {
                var folderFiles = items.map(item => item.name.substring(item.name.lastIndexOf('/') + 1))
                    .filter(f => /\.(webp|jpg|jpeg|png)$/i.test(f));
                if (folderFiles.length === 0) return;

                var bucket = "durga-sarees.firebasestorage.app";
                var fbBase = "https://firebasestorage.googleapis.com/v0/b/" + bucket + "/o/";
                var cleanGrid = decodeURIComponent(String(p.gridUrl)).trim().replace(/\\/g, '/').split('/').filter(Boolean).map(s => s.trim()).join('/');
                var encGridPath = cleanGrid.split('/').map(s => encodeURIComponent(s)).join('%2F');

                var encZoomPath = "";
                if (p.zoomUrl && String(p.zoomUrl).toLowerCase() !== "none" && p.zoomUrl !== p.gridUrl) {
                    var cleanZoom = decodeURIComponent(String(p.zoomUrl)).trim().replace(/\\/g, '/').split('/').filter(Boolean).map(s => s.trim()).join('/');
                    encZoomPath = cleanZoom.split('/').map(s => encodeURIComponent(s)).join('%2F');
                }

                // 1. Stale Cleanup
                var designKeys = {};
                folderFiles.forEach(f => {
                    var gridKey = fbBase + encGridPath + "%2F" + encodeURIComponent(f) + "?alt=media";
                    designKeys[gridKey] = gridKey;
                    if (encZoomPath) {
                        var zoomKey = fbBase + encZoomPath + "%2F" + encodeURIComponent(f) + "?alt=media";
                        designKeys[zoomKey] = zoomKey;
                        var zoomAlt = /\.webp\?alt=media/i.test(zoomKey) ? zoomKey.replace(/\.webp\?alt=media/i, '.jpg?alt=media') : (/\.jpg\?alt=media/i.test(zoomKey) ? zoomKey.replace(/\.jpg\?alt=media/i, '.webp?alt=media') : null);
                        if (zoomAlt) designKeys[zoomAlt] = zoomAlt;
                    }
                });

                var prefixesToClean = [fbBase + encGridPath + "%2F"];
                if (encZoomPath) prefixesToClean.push(fbBase + encZoomPath + "%2F");
                for (var prefix of prefixesToClean) {
                    var cachedKeys = await listDBKeysForPrefix(prefix);
                    for (var ck of cachedKeys) {
                        if (!designKeys[ck]) {
                            await deleteImageFromDB(ck);
                            console.log("[JIT] Deleted stale cache:", ck);
                        }
                    }
                }

                // 2. Zoom Stock Enforcer
                if (encZoomPath) {
                    for (var fname of folderFiles) {
                        var curStock = window.getRobustStock(p, fname);
                        var zoomImgUrl = fbBase + encZoomPath + "%2F" + encodeURIComponent(fname) + "?alt=media";
                        var existing = await checkImageInDB(zoomImgUrl);

                        if (curStock > 0) {
                            if (!existing) {
                                try {
                                    var zRes = await window.fetchWithRetry(zoomImgUrl, {}, 2);
                                    if (zRes.ok) {
                                        var zBlob = await zRes.blob();
                                        if (zBlob.size > 0) await saveImageToDB(zoomImgUrl, zBlob);
                                    }
                                } catch (e) { }
                            }
                        } else {
                            if (existing) {
                                await deleteImageFromDB(zoomImgUrl);
                                console.log("[JIT] Deleted out-of-stock zoom cache:", fname);
                            }
                        }
                    }
                }
            })();
        })
        .catch(err => {
            if ((err && err.name === 'AbortError') || renderSeq !== window._detailRenderSeq) return;
            console.warn("Background folder list load failed", err);
            if (typeof window.logAppError === 'function') {
                window.logAppError('Open Product List Fallback', (p.name || '') + ' | ' + (err && err.message ? err.message : String(err)) + (window.dsFolderCache && window.dsFolderCache[listUrl] ? ' | using cache' : ' | using 01-05 fallback'));
            }
            if (!window.dsFolderCache || !window.dsFolderCache[listUrl]) {
                var fallbackItems = [];
                for (var i = 1; i <= 5; i++) {
                    var n = String(i).padStart(2, '0');
                    fallbackItems.push({ name: cleanGridPath + '/' + n + ".webp" });
                }
                processFolderItems(fallbackItems);
            } else {
                if (!cachedItems || cachedItems.length === 0) {
                    processFolderItems(window.dsFolderCache[listUrl]);
                } else if (typeof onRenderComplete === 'function') {
                    onRenderComplete();
                    onRenderComplete = null;
                }
            }
        });

    async function renderSwipeDeck(files) {
        if (renderSeq !== window._detailRenderSeq) return;
        renderedFilesJson = JSON.stringify(files);
        window.lastRenderedDesignNames = files.map(f => String(f.name).toLowerCase()).join(',');

        var placeholderSVG = window.dsMissingImage;

        function getAltMediaUrl(u) {
            if (!u) return null;
            var l = u.toLowerCase();
            if (l.includes('.webp?alt=media')) return u.replace(/\.webp\?alt=media/i, '.jpg?alt=media');
            if (l.includes('.jpg?alt=media')) return u.replace(/\.jpg\?alt=media/i, '.webp?alt=media');
            return null;
        }

        // ⚡ Single-transaction batch IDB pre-load for ALL visible designs + main grid cover keys (350ms cap)
        var cleanDetailGrid = p.gridUrl ? String(p.gridUrl).trim().replace(/\\/g, '/').split('/').filter(Boolean).map(function (s) { return s.trim(); }).join('/') : '';
        var detailCovEntry = window.dsCoverTimeCache && (window.dsCoverTimeCache[p.gridUrl] || window.dsCoverTimeCache[cleanDetailGrid]);
        var detailCovFile = (detailCovEntry && typeof detailCovEntry === 'object') ? detailCovEntry.file : null;
        var mainCardImgEl = document.getElementById('img_' + p.id);
        var mainCardLoadedFile = mainCardImgEl ? (mainCardImgEl.getAttribute('data-cover-file') || '') : '';
        var mainCardLoadedSrc = (mainCardImgEl && mainCardImgEl.complete && mainCardImgEl.naturalWidth > 1 && mainCardImgEl.src && mainCardImgEl.src.indexOf('data:image/gif') === -1) ? mainCardImgEl.src : '';
        var batchKeys = [];
        if (p.gridUrl) batchKeys.push(p.gridUrl);
        if (cleanDetailGrid && cleanDetailGrid !== p.gridUrl) batchKeys.push(cleanDetailGrid);
        files.forEach((file) => {
            if (file.isVideo) return;
            if (file.url && !(window.sessionImageCache && window.sessionImageCache.get(file.url))) {
                batchKeys.push(file.url);
                var zAlt = getAltMediaUrl(file.url);
                if (zAlt) batchKeys.push(zAlt);
            }
            if (file.gridUrl && file.gridUrl !== file.url && !(window.sessionImageCache && window.sessionImageCache.get(file.gridUrl))) {
                batchKeys.push(file.gridUrl);
                var gAlt = getAltMediaUrl(file.gridUrl);
                if (gAlt) batchKeys.push(gAlt);
            }
        });
        var batchBlobs = {};
        if (batchKeys.length > 0 && typeof getImagesBatchFromDB === 'function') {
            batchBlobs = await Promise.race([
                getImagesBatchFromDB(batchKeys),
                new Promise(function (resolve) { setTimeout(function () { resolve({}); }, 350); })
            ]);
            if (renderSeq !== window._detailRenderSeq) return;
        }

        function pickCachedBlob(u, fileNameForCov) {
            if (u) {
                var alt = getAltMediaUrl(u);
                var hit = batchBlobs[u] || (alt && batchBlobs[alt]) ||
                    (window.sessionImageCache && (window.sessionImageCache.get(u) || (alt && window.sessionImageCache.get(alt)))) || null;
                if (hit) return hit;
            }
            if (fileNameForCov && detailCovFile && window.isSameDesign && window.isSameDesign(detailCovFile, fileNameForCov)) {
                return batchBlobs[p.gridUrl] || batchBlobs[cleanDetailGrid] ||
                    (window.sessionImageCache && (window.sessionImageCache.get(p.gridUrl) || window.sessionImageCache.get(cleanDetailGrid))) || null;
            }
            return null;
        }

        var cardBlobUrls = {}; // idx -> single objectURL created ONLY for initialSrc

        // 🚀 HTML IS BUILT IMMEDIATELY WITH NO AWAIT FOR LIGHTNING FAST PANEL OPEN
        var html = '';
        files.forEach((file, idx) => {
            var dKey = p.id + '_' + file.name;
            var curStock = typeof window.getRobustStock === 'function' ? window.getRobustStock(p, file.name) : (p.stock && p.stock[file.name] !== undefined ? p.stock[file.name] : 999);
            if (file.isGridOnly) curStock = 0;
            var isItemPacked = (curStock === 0) || Boolean(file.isGridOnly) || (p.totalStock === 0) || (p.stock && p.stock['FULLY_PACKED'] === 1);

            var qtyHtml = '';
            if (window.isAdminMode) {
                qtyHtml = `<input type="number" class="admin-stock-input" value="${curStock}" onblur="window.updateAdminStock(this, '${p.docId}', '${p.id}', '${file.name}')" onkeyup="if(event.key === 'Enter') this.blur();" style="width: 60px; text-align: center; border: 1px solid #ccc; border-radius: 4px;">` + (file.isGridOnly ? `<div style="font-size:9px; color:#b45309; font-weight:700; margin-top:2px;">DORMANT (GRID ONLY)</div>` : '');
            } else if (isItemPacked) {
                qtyHtml = `<div style="background: ${file.isGridOnly ? '#64748b' : 'red'}; color: white; padding: 4px 8px; border-radius: 4px; font-weight: bold; font-size: 11px;">${file.isGridOnly ? 'DORMANT' : 'PACKED'}</div>`;
            } else {
                qtyHtml = `
                    <div class="qty-clean">
                        <button onclick="changeQty('${p.id}', '${file.name}', -1)">−</button>
                        <input type="number" id="qty_${p.id}_${file.name}" value="${cart[dKey] ? cart[dKey].qty : 0}" onchange="setExactQty('${p.id}', '${file.name}', this.value)">
                        <button onclick="changeQty('${p.id}', '${file.name}', 1)">+</button>
                    </div>`;
            }

            var adminCheckboxHtml = '';
            if (window.isAdminMode) {
                adminCheckboxHtml = `<input type="checkbox" class="admin-bulk-check" data-did="${file.name}" data-docid="${p.docId}" data-pid="${p.id}" onclick="event.stopPropagation()" style="position:absolute; top:8px; left:8px; z-index:10; transform:scale(1.5); box-shadow: 0 0 5px rgba(255,255,255,0.8);">`;
            }

            if (file.isVideo) {
                html += `
                <div class="swipe-card" data-design="${file.name}" onclick="openFs('${p.id}', ${idx}, '${file.name}')" style="position:relative;">
                    ${adminCheckboxHtml}
                    <video src="${file.url}" controls playsinline style="width: 100%; object-fit: cover;" onclick="event.stopPropagation()"></video>
                    <div class="swipe-card-bot" onclick="event.stopPropagation()">
                        <div style="font-weight:bold; font-size:12px; color:var(--text-main); display:flex; align-items:center; gap:6px;">
                            ${file.name}
                            ${window.isAdminMode ? `<i class="fas fa-edit" style="color:var(--myntra-pink); font-size:14px; cursor:pointer;" onclick="window.promptRenameDesign('${p.docId}', '${p.id}', '${file.name}', '${file.url}')" title="Rename Design"></i>` : ''}
                            ${(window.isSuperAdmin && window.isAdminMode) ? `<i class="fas fa-trash-alt" style="color:#dc2626; font-size:13px; cursor:pointer;" onclick="window.promptDeleteDesign('${p.docId}', '${p.id}', '${file.name}', '${file.url}')" title="Delete Design"></i>` : ''}
                        </div>
                        ${qtyHtml}
                    </div>
                </div>`;
            } else {
                var imgId = "design_img_" + p.id + "_" + idx;
                // ⚡ Create at most ONE objectURL per card (Zoom OR Grid, never both)
                var zoomBlob = pickCachedBlob(file.url);
                var gridBlob = zoomBlob ? null : pickCachedBlob(file.gridUrl, file.name);
                var chosenBlob = zoomBlob || gridBlob;
                if (chosenBlob) {
                    try { cardBlobUrls[idx] = URL.createObjectURL(chosenBlob); } catch (e) { }
                }
                var alreadyCached = !!zoomBlob && !!cardBlobUrls[idx];
                var alreadyGridCached = !!gridBlob && !!cardBlobUrls[idx];
                var mainInstantSrc = (!cardBlobUrls[idx] && mainCardLoadedSrc && mainCardLoadedFile && window.isSameDesign && window.isSameDesign(mainCardLoadedFile, file.name)) ? mainCardLoadedSrc : '';
                var initialSrc = cardBlobUrls[idx] || mainInstantSrc || (navigator.onLine && file.gridUrl ? file.gridUrl : placeholderSVG);
                var loadedZoomAttr = alreadyCached ? 'true' : 'false';
                var loadedGridAttr = (alreadyGridCached || Boolean(mainInstantSrc)) ? 'true' : 'false';
                var canSetCover = Boolean((window.isSuperAdmin || window.isAdmin) && window.isAdminMode && p.docId);
                var activeCoversList = window._parseCoverDesignsList ? window._parseCoverDesignsList(p.coverDesigns, p.coverDesign) : (p.coverDesign ? [p.coverDesign] : []);
                var isThisCover = activeCoversList.some(function (cov) {
                    return (typeof window.isSameDesign === 'function' ? window.isSameDesign(file.name, cov) : String(file.name).toLowerCase() === String(cov).toLowerCase());
                });
                var setCoverBtnHtml = canSetCover ? `<button type="button" class="btn-set-cover-star" data-cover-stem="${file.name}" onclick="event.stopPropagation(); window.setProductCoverDesign('${p.docId}', '${p.id}', '${file.name}')" title="${isThisCover ? 'Starred Cover (' + activeCoversList.length + ' selected) - Tap to remove' : 'Add to Cover Images'}" style="position:absolute; top:8px; right:8px; z-index:10; width:28px; height:28px; border-radius:50%; background:${isThisCover ? '#fffbeb' : 'rgba(255,255,255,0.92)'}; color:${isThisCover ? '#f59e0b' : '#64748b'}; border:1.5px solid ${isThisCover ? '#f59e0b' : 'rgba(203,213,225,0.9)'}; box-shadow:0 2px 6px rgba(0,0,0,0.18); padding:0; font-size:13px; cursor:pointer; display:inline-flex; align-items:center; justify-content:center;"><i class="fas fa-star"></i></button>` : '';
                html += `
                <div class="swipe-card" data-design="${file.name}" onclick="openFs('${p.id}', ${idx}, '${file.name}')" style="position:relative;">
                    ${adminCheckboxHtml}
                    ${setCoverBtnHtml}
                    <img id="${imgId}" src="${initialSrc}" data-loaded-zoom="${loadedZoomAttr}" data-loaded-grid="${loadedGridAttr}" data-zoom-url="${file.url}">
                    <div class="swipe-card-bot" onclick="event.stopPropagation()">
                        <div style="font-weight:bold; font-size:12px; color:var(--text-main); display:flex; align-items:center; gap:6px;">
                            ${file.name}
                            ${window.isAdminMode ? `<i class="fas fa-edit" style="color:var(--myntra-pink); font-size:14px; cursor:pointer;" onclick="window.promptRenameDesign('${p.docId}', '${p.id}', '${file.name}', '${file.gridUrl || file.url}')" title="Rename Design"></i>` : ''}
                            ${(window.isSuperAdmin && window.isAdminMode) ? `<i class="fas fa-trash-alt" style="color:#dc2626; font-size:13px; cursor:pointer;" onclick="window.promptDeleteDesign('${p.docId}', '${p.id}', '${file.name}', '${file.url || file.gridUrl}')" title="Delete Design"></i>` : ''}
                        </div>
                        ${qtyHtml}
                    </div>
                </div>`;
            }
        });
        if (renderSeq !== window._detailRenderSeq) {
            Object.keys(cardBlobUrls).forEach(function (k) { try { URL.revokeObjectURL(cardBlobUrls[k]); } catch (e) { } });
            return;
        }
        deck.innerHTML = html;

        // Trigger background load of blobs (cards 5+ & Zoom upgrades)
        files.forEach((file, idx) => {
            if (!file.isVideo) {
                var imgId = "design_img_" + p.id + "_" + idx;
                var imgEl = document.getElementById(imgId);
                if (imgEl) {
                    // Store the pre-created objectURL on the element so loadAndCacheDesignImage can revoke old ones
                    if (cardBlobUrls[idx]) imgEl.dataset.tempBlobUrl = cardBlobUrls[idx];
                    var currentStock = window.getRobustStock(p, file.name);
                    var cardIsInStock = (currentStock > 0) && !file.isGridOnly && !(p.totalStock === 0) && !(p.stock && p.stock['FULLY_PACKED'] === 1);
                    loadAndCacheDesignImage(imgEl, file.url, file.gridUrl, p.id, file.name, p.gridUrl, false, cleanZoomPath, cardIsInStock);
                }
            }
        });

        setTimeout(updateBottomQtyFromActiveDesign, 50);
        updateLiveDetailHeader();
        if (typeof window.initCustShareLongPress === 'function') window.initCustShareLongPress();

        if (openCardTargetDesign && deck) {
            var matchedSwipedFile = files.find(function (f) {
                return window.isSameDesign ? window.isSameDesign(openCardTargetDesign, f.name) : (String(f.name || '').toLowerCase() === String(openCardTargetDesign).toLowerCase());
            });
            if (matchedSwipedFile) {
                setTimeout(function () {
                    if (renderSeq !== window._detailRenderSeq) return;
                    var swCard = Array.from(deck.querySelectorAll('.swipe-card')).find(function (el) {
                        return el.getAttribute('data-design') === matchedSwipedFile.name;
                    });
                    if (swCard && typeof swCard.scrollIntoView === 'function') {
                        swCard.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'center' });
                    }
                }, 80);
            }
        }

        if (window._pendingDeepLinkDesign) {
            var targetD = String(window._pendingDeepLinkDesign).trim().toLowerCase().replace(/\.(webp|jpg|jpeg|png)$/i, '');
            window._pendingDeepLinkDesign = null;
            var matchedFile = files.find(function (f) {
                var fName = String(f.name || '').toLowerCase().replace(/\.(webp|jpg|jpeg|png)$/i, '');
                if (fName === targetD) return true;
                var numF = fName.replace(/\D/g, '');
                var numT = targetD.replace(/\D/g, '');
                return numF && numT && (numF === numT || parseInt(numF) === parseInt(numT));
            });
            if (matchedFile && typeof openFs === 'function') {
                setTimeout(function () {
                    openFs(p.id, 0, matchedFile.name);
                }, 150);
            }
        }
    }

}

window.changeQty = function (pid, designId, amount) {
    var p = allProducts.find(x => x.id === pid); if (!p) return;
    if (!window.isAdminMode && (p.totalStock === 0 || (p.stock && p.stock['FULLY_PACKED'] === 1) || (typeof window.getRobustStock === 'function' && window.getRobustStock(p, designId) === 0))) return; // Cart Protection
    if (typeof window.recordProductSurf === 'function' && p && designId && designId !== 'DIRECT') {
        window.recordProductSurf(p, designId, 'detail');
    }
    if (typeof window.updateLivePresence === 'function') window.updateLivePresence(typeof curProduct !== 'undefined' && curProduct ? curProduct.id : null);
    var key = pid + '_' + designId;
    var curQ = cart[key] ? cart[key].qty : 0;
    var newQ = Math.max(0, curQ + (amount * (p.mult || 1)));

    if (newQ === 0 || isNaN(newQ)) delete cart[key];
    else cart[key] = { p: p, design: designId, qty: newQ };

    // 1. Update Swipe Card Input
    var input = document.getElementById('qty_' + pid + '_' + designId);
    if (input) input.value = newQ;

    // 2. 🛡️ THE FIX: Update Full Screen Bottom Row instantly if it's open
    if (typeof fsDesignId !== 'undefined' && fsDesignId === designId) {
        var fsInp = document.getElementById('fsQty');
        if (fsInp) fsInp.innerText = newQ;
    }

    if (typeof window.saveCartToStorage === 'function') window.saveCartToStorage(false);
    refreshCardUI(pid);
    updateLiveDetailHeader(); // Updates the total Master Qty at bottom!
    updateBottomQtyFromActiveDesign(); // 🛡️ Keep bottom row selection updated

    var totalQty = 0;
    for (var k in cart) { if (k.startsWith(pid + '_')) totalQty += cart[k].qty; }
    manageProductHDCache(p, totalQty > 0 ? 'CACHE' : 'DELETE');

    // 3. 🚀 Update Cart Live WITHOUT re-rendering everything!
    var cartText = document.getElementById('cart_qty_text_' + pid + '_' + designId);
    if (cartText) cartText.innerText = newQ + ' pcs';
    var cartInp = document.getElementById('ie_qty_' + pid + '_' + designId);
    if (cartInp) cartInp.value = newQ;

    // Update global cart headers/badges
    if (typeof updateCartHeader === 'function') updateCartHeader();

    // Update Cart Panel Total Bottom Bar if cart is open
    var cartPanel = document.getElementById('cartPanel');
    if (cartPanel && cartPanel.classList.contains('open')) {
        var count = 0;
        for (var k in cart) { if (cart[k] && cart[k].qty) count += parseInt(cart[k].qty) || 0; }
        var footerQty = document.getElementById('cartTotalQty');
        if (footerQty) footerQty.innerText = count + " pcs";
    }
};

window.setExactQty = function (pid, designId, value) {
    var p = allProducts.find(x => x.id === pid); if (!p) return;
    if (!window.isAdminMode && (p.totalStock === 0 || (p.stock && p.stock['FULLY_PACKED'] === 1) || (typeof window.getRobustStock === 'function' && window.getRobustStock(p, designId) === 0))) return;
    var key = pid + '_' + designId;
    if (typeof window.updateLivePresence === 'function') window.updateLivePresence(typeof curProduct !== 'undefined' && curProduct ? curProduct.id : null);
    var newQ = parseInt(value) || 0;
    if (newQ < 0) newQ = 0;

    var mult = p.mult || 1;
    if (newQ % mult !== 0) {
        newQ = Math.round(newQ / mult) * mult;
    }

    if (newQ === 0) delete cart[key];
    else cart[key] = { p: p, design: designId, qty: newQ };

    var input = document.getElementById('qty_' + pid + '_' + designId);
    if (input) input.value = newQ;

    if (designId === 'DIRECT') {
        var topInput = document.getElementById('dtQtyDirect');
        if (topInput) topInput.value = newQ;
    }

    if (typeof fsDesignId !== 'undefined' && fsDesignId === designId) {
        var fsInp = document.getElementById('fsQty');
        if (fsInp) fsInp.innerText = newQ;
    }

    if (typeof window.saveCartToStorage === 'function') window.saveCartToStorage(false);
    refreshCardUI(pid);
    updateLiveDetailHeader();
    updateBottomQtyFromActiveDesign();

    var totalQty = 0;
    for (var k in cart) { if (k.startsWith(pid + '_')) totalQty += cart[k].qty; }
    manageProductHDCache(p, totalQty > 0 ? 'CACHE' : 'DELETE');

    // 3. 🚀 Update Cart Live WITHOUT re-rendering everything!
    var cartText = document.getElementById('cart_qty_text_' + pid + '_' + designId);
    if (cartText) cartText.innerText = newQ + ' pcs';
    var cartInp = document.getElementById('ie_qty_' + pid + '_' + designId);
    if (cartInp) cartInp.value = newQ;

    // Update global cart headers/badges
    if (typeof updateCartHeader === 'function') updateCartHeader();

    // Update Cart Panel Total Bottom Bar if cart is open
    var cartPanel = document.getElementById('cartPanel');
    if (cartPanel && cartPanel.classList.contains('open')) {
        var count = 0;
        for (var k in cart) { if (cart[k] && cart[k].qty) count += parseInt(cart[k].qty) || 0; }
        var footerQty = document.getElementById('cartTotalQty');
        if (footerQty) footerQty.innerText = count + " pcs";
    }
};

function updateLiveDetailHeader() {
    if (!curProduct) return;
    var totalQty = 0;
    for (var k in cart) { if (cart[k].p && cart[k].p.id === curProduct.id) totalQty += cart[k].qty; }

    // Top Header Badge
    var dtTotTop = document.getElementById('dtTotalQtyTop');
    if (dtTotTop) dtTotTop.innerText = totalQty > 0 ? totalQty : "0";

    // Display live total quantity next to product name
    var dtNameTop = document.getElementById('dtNameTop');
    if (dtNameTop) {
        dtNameTop.innerHTML = esc(curProduct.name) + ' <span style="color: var(--myntra-pink); font-weight: bold; font-size: 14px;">(' + totalQty + ' pcs)</span>';
    }

    // Admin Bulk Actions Bar Toggle
    var adminBar = document.getElementById('adminBulkBar');
    if (adminBar) {
        adminBar.style.display = window.isAdminMode ? 'flex' : 'none';
        var checkAll = document.getElementById('adminBulkCheckAll');
        if (checkAll) checkAll.checked = false; // reset state
    }

    // Update design quantities summary in bottom row
    var summaryEl = document.getElementById('dtDesignsSummary');
    if (summaryEl) {
        var parts = [];
        for (var k in cart) {
            var c = cart[k];
            if (c && c.p && c.p.id === curProduct.id && c.qty > 0) {
                var dName = c.design || 'DIRECT';
                if (dName !== 'DIRECT') {
                    parts.push({ name: dName, qty: c.qty });
                }
            }
        }
        // Sort by design name naturally (e.g., D2, D3, D10)
        parts.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
        var displayParts = parts.map(p => p.name + '*' + p.qty);
        summaryEl.innerText = displayParts.length > 0 ? displayParts.join(' + ') : '';
    }

    var oldFab = document.getElementById('adminCamFab');
    if (oldFab) oldFab.remove();
    var oldGal = document.getElementById('adminGalFab');
    if (oldGal) oldGal.remove();

    if (window.isAdminMode) {
        var panel = document.getElementById('detailPanel');
        panel.insertAdjacentHTML('beforeend', `<div id="adminCamFab" onclick="window.triggerAdminCamera('${curProduct.docId}', '${curProduct.id}')" style="position:fixed; bottom:95px; right:20px; background:var(--myntra-pink); color:white; width:55px; height:55px; border-radius:50%; display:flex; align-items:center; justify-content:center; font-size:22px; box-shadow:0 4px 12px rgba(0,0,0,0.3); z-index:2500; cursor:pointer;"><i class="fas fa-camera"></i></div>`);
        panel.insertAdjacentHTML('beforeend', `<div id="adminGalFab" onclick="window.triggerAdminGallery('${curProduct.docId}', '${curProduct.id}', '${curProduct.name}')" style="position:fixed; bottom:165px; right:25px; background:#4CAF50; color:white; width:45px; height:45px; border-radius:50%; display:flex; align-items:center; justify-content:center; font-size:20px; box-shadow:0 4px 12px rgba(0,0,0,0.3); z-index:2500; cursor:pointer;"><i class="fas fa-images"></i></div>`);
    }
}

// ====================================
// CUSTOMER MULTI-SELECT IMAGE SHARE (LONG-PRESS & SHARE PACKED PRODUCTS)
// ====================================
window._isCustShareSelectMode = false;
window._suppressCardClick = false;

window.initCustShareLongPress = function () {
    var deck = document.getElementById('dtDesigns');
    if (!deck || deck._hasCustShareLpBound) return;
    deck._hasCustShareLpBound = true;

    var lpTimer = null;
    var startX = 0, startY = 0;
    var targetCard = null;

    function clearLp() {
        if (lpTimer) {
            clearTimeout(lpTimer);
            lpTimer = null;
        }
        targetCard = null;
    }

    deck.addEventListener('touchstart', function (e) {
        if (e.touches.length !== 1) { clearLp(); return; }
        if (e.target.closest('button') || e.target.closest('input') || e.target.closest('.qty-clean') || e.target.closest('.fav-btn-inline') || e.target.closest('video')) {
            clearLp();
            return;
        }
        targetCard = e.target.closest('.swipe-card');
        if (!targetCard) return;
        startX = e.touches[0].clientX;
        startY = e.touches[0].clientY;

        lpTimer = setTimeout(function () {
            if (!targetCard) return;
            window._suppressCardClick = true;
            setTimeout(function () { window._suppressCardClick = false; }, 400);
            if (navigator.vibrate) try { navigator.vibrate(50); } catch (err) { }
            window.enterCustShareSelectMode(targetCard);
            clearLp();
        }, 450);
    }, { passive: true });

    deck.addEventListener('touchmove', function (e) {
        if (!lpTimer) return;
        var moveX = Math.abs(e.touches[0].clientX - startX);
        var moveY = Math.abs(e.touches[0].clientY - startY);
        if (moveX > 10 || moveY > 10) {
            clearLp();
        }
    }, { passive: true });

    deck.addEventListener('touchend', function () {
        clearLp();
    }, { passive: true });

    deck.addEventListener('touchcancel', function () {
        clearLp();
    }, { passive: true });

    // Desktop mouse support for long-press & context menu
    deck.addEventListener('mousedown', function (e) {
        if (e.button !== 0) return;
        if (e.target.closest('button') || e.target.closest('input') || e.target.closest('.qty-clean') || e.target.closest('.fav-btn-inline') || e.target.closest('video')) return;
        targetCard = e.target.closest('.swipe-card');
        if (!targetCard) return;
        startX = e.clientX;
        startY = e.clientY;
        lpTimer = setTimeout(function () {
            if (!targetCard) return;
            window._suppressCardClick = true;
            setTimeout(function () { window._suppressCardClick = false; }, 400);
            window.enterCustShareSelectMode(targetCard);
            clearLp();
        }, 500);
    });

    deck.addEventListener('mousemove', function (e) {
        if (!lpTimer) return;
        if (Math.abs(e.clientX - startX) > 10 || Math.abs(e.clientY - startY) > 10) {
            clearLp();
        }
    });

    deck.addEventListener('mouseup', function () {
        clearLp();
    });

    deck.addEventListener('contextmenu', function (e) {
        var card = e.target.closest('.swipe-card');
        if (card) {
            e.preventDefault();
            window._suppressCardClick = true;
            setTimeout(function () { window._suppressCardClick = false; }, 400);
            window.enterCustShareSelectMode(card);
        }
    });
};

window.enterCustShareSelectMode = function (initialCard) {
    window._isCustShareSelectMode = true;
    var bar = document.getElementById('custShareBar');
    if (bar) bar.style.display = 'flex';

    var deck = document.getElementById('dtDesigns');
    if (deck) {
        deck.classList.add('share-select-mode');
        var cards = deck.querySelectorAll('.swipe-card');
        cards.forEach(function (card) {
            var checkEl = card.querySelector('.cust-share-check');
            if (!checkEl) {
                checkEl = document.createElement('div');
                checkEl.className = 'cust-share-check';
                checkEl.innerHTML = '<i class="fas fa-check" style="display:none; color:#fff; font-size:13px;"></i>';
                checkEl.setAttribute('style', 'position:absolute; top:8px; left:8px; width:26px; height:26px; border-radius:50%; background:rgba(255,255,255,0.92); border:2px solid #94a3b8; display:flex; align-items:center; justify-content:center; z-index:20; cursor:pointer; box-shadow:0 2px 6px rgba(0,0,0,0.3); transition:all 0.15s ease;');
                checkEl.onclick = function (ev) {
                    ev.stopPropagation();
                    window.toggleCustShareCard(card);
                };
                card.appendChild(checkEl);
            } else {
                checkEl.style.display = 'flex';
            }
        });
    }

    if (initialCard) {
        window.toggleCustShareCard(initialCard, true);
    } else {
        window.updateCustShareCount();
    }
};

window.toggleCustShareCard = function (card, forceState) {
    if (!card) return;
    var isSel = (typeof forceState === 'boolean') ? forceState : !card.classList.contains('cust-share-selected');
    var checkEl = card.querySelector('.cust-share-check');
    var icon = checkEl ? checkEl.querySelector('i') : null;

    if (isSel) {
        card.classList.add('cust-share-selected');
        card.style.outline = '3px solid #25d366';
        card.style.outlineOffset = '-3px';
        if (checkEl) {
            checkEl.style.background = '#25d366';
            checkEl.style.borderColor = '#ffffff';
        }
        if (icon) icon.style.display = 'block';
    } else {
        card.classList.remove('cust-share-selected');
        card.style.outline = 'none';
        card.style.outlineOffset = '0';
        if (checkEl) {
            checkEl.style.background = 'rgba(255,255,255,0.92)';
            checkEl.style.borderColor = '#94a3b8';
        }
        if (icon) icon.style.display = 'none';
    }
    window.updateCustShareCount();
};

window.toggleAllCustShareCheckboxes = function (checked) {
    var deck = document.getElementById('dtDesigns');
    if (!deck) return;
    var cards = deck.querySelectorAll('.swipe-card');
    cards.forEach(function (card) {
        window.toggleCustShareCard(card, checked);
    });
};

window.updateCustShareCount = function () {
    var deck = document.getElementById('dtDesigns');
    if (!deck) return;
    var allCards = Array.from(deck.querySelectorAll('.swipe-card'));
    var selCards = deck.querySelectorAll('.swipe-card.cust-share-selected');
    var count = selCards.length;

    var countEl = document.getElementById('custShareSelectedCount');
    if (countEl) countEl.innerText = count + ' Selected';

    var checkAll = document.getElementById('custShareCheckAll');
    if (checkAll) {
        checkAll.checked = (allCards.length > 0 && count === allCards.length);
    }
};

window.exitCustShareSelectMode = function () {
    window._isCustShareSelectMode = false;
    var bar = document.getElementById('custShareBar');
    if (bar) bar.style.display = 'none';

    var deck = document.getElementById('dtDesigns');
    if (deck) {
        deck.classList.remove('share-select-mode');
        var cards = deck.querySelectorAll('.swipe-card');
        cards.forEach(function (card) {
            card.classList.remove('cust-share-selected');
            card.style.outline = 'none';
            card.style.outlineOffset = '0';
            var checkEl = card.querySelector('.cust-share-check');
            if (checkEl) {
                checkEl.style.display = 'none';
                checkEl.style.background = 'rgba(255,255,255,0.92)';
                checkEl.style.borderColor = '#94a3b8';
                var icon = checkEl.querySelector('i');
                if (icon) icon.style.display = 'none';
            }
        });
    }

    var checkAll = document.getElementById('custShareCheckAll');
    if (checkAll) checkAll.checked = false;
};

window.shareSelectedProductImages = async function () {
    var prod = (typeof curProduct !== 'undefined' && curProduct) ? curProduct : null;
    if (!prod) {
        alert("Please select a product first.");
        return;
    }

    var deck = document.getElementById('dtDesigns');
    if (!deck) return;
    var selCards = Array.from(deck.querySelectorAll('.swipe-card.cust-share-selected'));
    if (selCards.length === 0) {
        alert("Please select at least one image to share.");
        return;
    }

    var highResUrls = [];
    for (var i = 0; i < selCards.length; i++) {
        var card = selCards[i];
        var dName = card.getAttribute('data-design') || '';
        var imgEl = card.querySelector('img');
        var resolved = "";

        if (typeof window.resolveCorrectUrl === 'function') {
            try {
                resolved = await window.resolveCorrectUrl(prod, dName);
            } catch (e) { }
        }
        if (!resolved && imgEl) {
            resolved = imgEl.getAttribute('data-zoom-url') || imgEl.src;
        }
        if (resolved && !resolved.startsWith('data:') && !highResUrls.includes(resolved)) {
            highResUrls.push(resolved);
        }
    }

    if (highResUrls.length === 0) {
        alert("Could not load image URLs for sharing. Please check your internet connection.");
        return;
    }

    var deepLink = "https://durga-sarees.web.app/p/" + encodeURIComponent(prod.docId || prod.id);
    var effPrice = window.getProductEffectivePrice ? window.getProductEffectivePrice(prod) : prod.price;

    if (typeof window.shareNativeImages === 'function') {
        await window.shareNativeImages(prod.name, effPrice, highResUrls, deepLink);
    } else {
        if (typeof navigator !== 'undefined' && navigator.share) {
            try {
                await navigator.share({
                    title: prod.name + (effPrice ? " — ₹" + effPrice : ""),
                    text: (typeof window.generateShareMessage === 'function') ? window.generateShareMessage(prod) : ("*Durga Sarees* - " + prod.name + "\n" + deepLink)
                });
                return;
            } catch (e) { }
        }
        var msg = (typeof window.generateShareMessage === 'function') ? window.generateShareMessage(prod) : ("*Durga Sarees* - " + prod.name + "\n" + deepLink);
        window.open("https://wa.me/?text=" + encodeURIComponent(msg), '_blank');
    }
};

function closeDetail(fromHistory) {
    if (typeof window.exitCustShareSelectMode === 'function') {
        window.exitCustShareSelectMode();
    }

    var fabPaste = document.getElementById('fabPasteImages');
    if (fabPaste) fabPaste.style.display = 'none';

    if (document.activeElement) document.activeElement.blur(); // Hide keyboard when returning to home

    var fab = document.getElementById('adminCamFab'); if (fab) fab.remove();
    var galFab = document.getElementById('adminGalFab'); if (galFab) galFab.remove();
    var panel = document.getElementById('detailPanel');
    if (panel) {
        panel.classList.remove('open');
        var videos = panel.querySelectorAll('video');
        videos.forEach(function (v) {
            v.pause();
        });
        var imgs = panel.querySelectorAll('img');
        imgs.forEach(function (img) {
            if (img.dataset.tempBlobUrl) {
                URL.revokeObjectURL(img.dataset.tempBlobUrl);
                img.removeAttribute('data-temp-blob-url');
            }
        });
    }

    var dtTitle = document.getElementById('dtNameTop');
    var dtInput = document.getElementById('dtSearchInput');
    if (dtInput) {
        dtInput.style.display = 'none';
        dtInput.value = ''; // Just clear the local input box visuals, don't clear global doSearch so they can see results
    }
    if (dtTitle) dtTitle.style.display = 'block';

    var gridWrapper = document.getElementById('gridWrapper');
    if (gridWrapper && gridWrapper.parentNode !== document.getElementById('appBody')) {
        document.getElementById('appBody').appendChild(gridWrapper);
        gridWrapper.style.flex = "";
        gridWrapper.style.overflowY = "";
        gridWrapper.style.paddingBottom = "";
    }
    var slBody = panel ? panel.querySelector('.sl-body') : null;
    if (slBody) slBody.style.display = 'block';

    window.recordTimeSpent();

    if (window.applySectionTheme) {
        window.applySectionTheme(window.activeSection);
    }

    if (typeof window.updateLivePresence === 'function') {
        window.updateLivePresence(null, true);
    }

    if (!fromHistory) {
        history.back(); // Standard browser back to trigger popstate
    }
}

// ====================================
// 🧠 5. FULL SCREEN MODAL & LIVE BOTTOM ROW
// ====================================
var fsIndex = 0;
var fsDesignId = '';
var fsScale = 1;
var fsTranslateX = 0;
var fsTranslateY = 0;

function setupFsGestures() {
    var fsModal = document.getElementById('fsModal');
    var fsImg = document.getElementById('fsImg');
    if (!fsModal || !fsImg) return;

    var startTouchX = 0;
    var startTouchY = 0;
    var startTouchTime = 0;

    // Pinch variables
    var initialPinchDistance = 0;
    var initialScale = 1;
    var isPinching = false;

    // Pan variables
    var startPanX = 0;
    var startPanY = 0;
    var isPanning = false;
    var isSwipeDragging = false;

    // Double tap variable
    var lastTapTime = 0;

    // Helper: calculate distance between two fingers
    function getDistance(t1, t2) {
        var dx = t1.clientX - t2.clientX;
        var dy = t1.clientY - t2.clientY;
        return Math.sqrt(dx * dx + dy * dy);
    }

    function getAdjacentSrc(offset) {
        var deck = document.getElementById('dtDesigns');
        if (!deck) return '';
        var cards = Array.from(deck.querySelectorAll('.swipe-card')).filter(c => c.style.display !== 'none');
        if (cards.length === 0) return '';

        var targetIdx = fsIndex + offset;
        if (targetIdx < 0) targetIdx = cards.length - 1;
        if (targetIdx >= cards.length) targetIdx = 0;

        var card = cards[targetIdx];
        if (!card) return '';
        var img = card.querySelector('img');
        if (!img) return '';
        var chosenSrc = img.src;
        if (chosenSrc.includes("data:image/svg+xml")) {
            var dId = card.getAttribute('data-design');
            var pId = window.curProduct ? window.curProduct.id : '';
            var cartImgSrc = window.getCartImgSrc ? window.getCartImgSrc(pId, dId) : '';
            if (cartImgSrc) chosenSrc = cartImgSrc;
        }
        return chosenSrc;
    }

    // Swipe navigation logic
    function handleSwipe(diffX) {
        if (window.fsIsStandalone) return;
        var threshold = 50;
        if (Math.abs(diffX) > threshold) {
            // Find current index based on fsDesignId to ensure sync when swiping from Cart!
            var deck = document.getElementById('dtDesigns');
            if (deck && typeof fsDesignId !== 'undefined') {
                var cards = Array.from(deck.querySelectorAll('.swipe-card')).filter(c => c.style.display !== 'none');
                var foundIdx = cards.findIndex(card => {
                    var cardDId = card.getAttribute('data-design') || 'DIRECT';
                    return cardDId === fsDesignId;
                });
                if (foundIdx !== -1) fsIndex = foundIdx;
            }

            if (diffX > 0) {
                // Swipe Right (Go to previous image)
                openFs(fsIndex - 1);
            } else {
                // Swipe Left (Go to next image)
                openFs(fsIndex + 1);
            }
        }
    }

    // Touch Start
    fsImg.addEventListener('touchstart', function (e) {
        if (e.touches.length === 1) {
            // Potential pan, swipe, or double-tap
            isPanning = false;
            isPinching = false;

            startTouchX = e.touches[0].clientX;
            startTouchY = e.touches[0].clientY;
            startTouchTime = new Date().getTime();

            if (fsScale > 1) {
                isPanning = true;
                startPanX = e.touches[0].clientX - fsTranslateX;
                startPanY = e.touches[0].clientY - fsTranslateY;
            } else {
                isSwipeDragging = false;
            }
        } else if (e.touches.length === 2) {
            // Pinch to zoom
            isPinching = true;
            isPanning = false;
            initialPinchDistance = getDistance(e.touches[0], e.touches[1]);
            initialScale = fsScale;
        }
    }, { passive: true });

    // Touch Move
    fsImg.addEventListener('touchmove', function (e) {
        if (isPinching && e.touches.length === 2) {
            var newDistance = getDistance(e.touches[0], e.touches[1]);
            if (initialPinchDistance > 0) {
                var factor = newDistance / initialPinchDistance;
                fsScale = Math.max(1, Math.min(4, initialScale * factor));

                // If we zoom out to 1, reset offsets
                if (fsScale === 1) {
                    fsTranslateX = 0;
                    fsTranslateY = 0;
                }
                fsImg.style.transform = `translate3d(${fsTranslateX}px, ${fsTranslateY}px, 0) scale(${fsScale})`;
            }
        } else if (isPanning && e.touches.length === 1 && fsScale > 1) {
            // Drag panning when zoomed
            fsTranslateX = e.touches[0].clientX - startPanX;
            fsTranslateY = e.touches[0].clientY - startPanY;

            // Constrain translation bounds based on scale
            var maxTranslateX = (fsScale - 1) * (fsImg.clientWidth / 2);
            var maxTranslateY = (fsScale - 1) * (fsImg.clientHeight / 2);
            fsTranslateX = Math.max(-maxTranslateX, Math.min(maxTranslateX, fsTranslateX));
            fsTranslateY = Math.max(-maxTranslateY, Math.min(maxTranslateY, fsTranslateY));

            fsImg.style.transform = `translate3d(${fsTranslateX}px, ${fsTranslateY}px, 0) scale(${fsScale})`;
        } else if (e.touches.length === 1 && fsScale === 1) {
            // Smooth gallery swipe dragging
            var diffX = e.touches[0].clientX - startTouchX;
            var diffY = e.touches[0].clientY - startTouchY;

            // Start horizontal swipe smoothly
            if (isSwipeDragging || (Math.abs(diffX) > Math.abs(diffY) && Math.abs(diffX) > 5)) {
                isSwipeDragging = true;
                var wrapper = document.getElementById('fsSliderWrapper');
                if (wrapper) {
                    wrapper.style.transition = 'none';
                    wrapper.style.transform = `translate3d(${diffX}px, 0, 0)`;
                }

                var prevImg = document.getElementById('fsImgPrev');
                var nextImg = document.getElementById('fsImgNext');
                if (diffX > 0 && prevImg && prevImg.style.display === 'none') {
                    var src = getAdjacentSrc(-1);
                    if (src) { prevImg.src = src; prevImg.style.display = 'block'; }
                } else if (diffX < 0 && nextImg && nextImg.style.display === 'none') {
                    var src = getAdjacentSrc(1);
                    if (src) { nextImg.src = src; nextImg.style.display = 'block'; }
                }
            }
        }
    }, { passive: true });

    // Touch End
    fsImg.addEventListener('touchend', function (e) {
        if (isPinching) {
            isPinching = false;
        }
        if (isPanning) {
            isPanning = false;
        }

        // If it was a single finger and scale === 1, detect horizontal swipe
        if (e.changedTouches && e.changedTouches.length === 1 && fsScale === 1) {
            var endX = e.changedTouches[0].clientX;
            var endY = e.changedTouches[0].clientY;
            var diffX = endX - startTouchX;
            var diffY = endY - startTouchY;
            var diffTime = new Date().getTime() - startTouchTime;
            var velocity = Math.abs(diffX) / diffTime;

            if (isSwipeDragging) {
                isSwipeDragging = false;
                if (Math.abs(diffX) > window.innerWidth / 4 || velocity > 0.4) {
                    var dir = diffX > 0 ? 1 : -1;
                    window.fsSwipeDirection = dir; // Tell openFs which way to slide in from
                    window.fsSwipeCurrentX = diffX;
                    handleSwipe(diffX);
                } else {
                    // Snap back to center if swipe threshold not met
                    var wrapper = document.getElementById('fsSliderWrapper');
                    if (wrapper) {
                        wrapper.style.transition = 'transform 0.15s ease-out';
                        wrapper.style.transform = `translate3d(0, 0, 0)`;
                        setTimeout(() => {
                            wrapper.style.transition = 'none';
                            var pImg = document.getElementById('fsImgPrev');
                            var nImg = document.getElementById('fsImgNext');
                            if (pImg) pImg.style.display = 'none';
                            if (nImg) nImg.style.display = 'none';
                        }, 150);
                    } else {
                        fsImg.style.transition = 'transform 0.15s ease-out';
                        fsImg.style.transform = `translate3d(0, 0, 0)`;
                        setTimeout(() => { fsImg.style.transition = ''; }, 150);
                    }
                }
            } else if ((Math.abs(diffX) > 30 || velocity > 0.4) && Math.abs(diffX) > Math.abs(diffY)) {
                // Fallback for very fast swipe flick
                window.fsSwipeDirection = diffX > 0 ? 1 : -1;
                window.fsSwipeCurrentX = diffX;
                handleSwipe(diffX);
            }
        }
    }, { passive: true });

    // Double Tap detection
    fsImg.addEventListener('click', function (e) {
        var now = new Date().getTime();
        var timespan = now - lastTapTime;
        if (timespan < 300 && timespan > 0) {
            // Double Tap!
            if (fsScale > 1) {
                // Reset zoom
                fsScale = 1;
                fsTranslateX = 0;
                fsTranslateY = 0;
            } else {
                // Zoom in to 2.5
                fsScale = 2.5;
                fsTranslateX = 0;
                fsTranslateY = 0;
            }
            fsImg.style.transition = 'transform 0.2s ease-out';
            fsImg.style.transform = `translate3d(${fsTranslateX}px, ${fsTranslateY}px, 0) scale(${fsScale})`;
            setTimeout(() => {
                fsImg.style.transition = '';
            }, 200);
            e.preventDefault();
        }
        lastTapTime = now;
    });
}

function openFs(arg1, arg2, arg3, arg4) {
    if (window._suppressCardClick) return;
    if (window._isCustShareSelectMode) {
        var card = null;
        if (typeof arg3 === 'string' && arg3) {
            card = document.querySelector('.swipe-card[data-design="' + arg3 + '"]');
        }
        if (!card && typeof arg2 === 'number') {
            var allCards = document.querySelectorAll('#dtDesigns .swipe-card');
            card = allCards[arg2];
        }
        if (card && typeof window.toggleCustShareCard === 'function') {
            window.toggleCustShareCard(card);
        }
        return;
    }
    var pId, index, dId, cartImgSrc;
    if (arguments.length === 1 && typeof arg1 === 'number') {
        if (!curProduct) return;
        pId = curProduct.id; index = arg1;
    } else if (arguments.length === 4) {
        pId = arg1; index = arg2; dId = arg3; cartImgSrc = arg4;
    } else {
        pId = arg1; index = arg2; dId = arg3;
    }

    window.fsIsStandalone = false;
    document.querySelectorAll('.fs-nav').forEach(n => n.style.display = 'block');

    var deck = document.getElementById('dtDesigns');
    if (!deck) return;

    // 📱 Filter to only visible cards (images/videos that successfully loaded and aren't hidden)
    var cards = Array.from(deck.querySelectorAll('.swipe-card')).filter(card => card.style.display !== 'none');

    if (dId) {
        var foundIdx = cards.findIndex(card => {
            var cardDId = card.getAttribute('data-design') || 'DIRECT';
            return cardDId === dId;
        });
        if (foundIdx !== -1) {
            index = foundIdx;
        }
    }

    if (cards.length === 0) return;
    if (index < 0) index = cards.length - 1;
    if (index >= cards.length) index = 0;

    var targetCard = cards[index];
    if (!targetCard) return;

    // Keep detail panel swipe deck scrolled to align with full screen active card
    targetCard.scrollIntoView({ behavior: 'auto', block: 'nearest', inline: 'center' });

    dId = targetCard.getAttribute('data-design') || 'DIRECT';

    // Auto-detect direction if arrows were clicked instead of swiped
    if (typeof window.fsSwipeDirection === 'undefined' || window.fsSwipeDirection === 0) {
        if (typeof fsIndex !== 'undefined' && index !== fsIndex) {
            window.fsSwipeDirection = index < fsIndex ? 1 : -1;
            window.fsSwipeCurrentX = 0;
            // Check for wrapping
            if (fsIndex === 0 && index === cards.length - 1) window.fsSwipeDirection = 1;
            if (fsIndex === cards.length - 1 && index === 0) window.fsSwipeDirection = -1;
        }
    }

    fsIndex = index;
    fsDesignId = dId;

    var dName = dId === 'DIRECT' ? "Cover" : dId;
    document.getElementById('fsTitle').innerText = curProduct.name + " - " + dName + " (" + (fsIndex + 1) + "/" + cards.length + ")";
    if (curProduct && typeof window.recordProductSurf === 'function') {
        window.recordProductSurf(curProduct, dId === 'DIRECT' ? '' : dId, 'detail');
        if (typeof window.updateLivePresence === 'function') {
            clearTimeout(window._fsPresenceTimer);
            window._fsPresenceTimer = setTimeout(function () {
                window.updateLivePresence(curProduct.id, true, 'Viewing: ' + curProduct.name + ' (' + dName + ')');
            }, 600);
        }
    }

    var videoEl = targetCard.querySelector('video');
    var imgEl = targetCard.querySelector('img');
    var fsImg = document.getElementById('fsImg');
    var fsVideo = document.getElementById('fsVideo');

    if (!fsVideo && fsImg) {
        fsVideo = document.createElement('video');
        fsVideo.id = 'fsVideo';
        fsVideo.style.maxWidth = '100%';
        fsVideo.style.maxHeight = '100%';
        fsVideo.style.objectFit = 'contain';
        fsVideo.controls = true;
        fsVideo.playsInline = true;
        fsImg.parentNode.appendChild(fsVideo);
    }

    if (videoEl) {
        if (fsImg) fsImg.style.display = 'none';
        if (fsVideo) {
            fsVideo.style.display = 'block';
            fsVideo.src = videoEl.src;
        }
    } else {
        if (fsVideo) {
            fsVideo.style.display = 'none';
            fsVideo.src = '';
        }
        if (fsImg) {
            fsImg.style.display = 'block';

            var chosenSrc = imgEl ? imgEl.src : '';
            // If the swipe card is still showing the missing SVG placeholder, use the cart image
            if (chosenSrc.includes("data:image/svg+xml") && cartImgSrc) {
                chosenSrc = cartImgSrc;
            }

            if (window.fsSwipeDirection) {
                var dir = window.fsSwipeDirection;
                var currentX = window.fsSwipeCurrentX || 0;
                var wrapper = document.getElementById('fsSliderWrapper');

                if (wrapper) {
                    var sideImg = dir > 0 ? document.getElementById('fsImgPrev') : document.getElementById('fsImgNext');
                    if (sideImg) {
                        sideImg.src = chosenSrc;
                        sideImg.style.display = 'block';
                    }

                    var duration = '0.15s';
                    var targetX = dir * window.innerWidth;

                    wrapper.style.transition = 'none';
                    wrapper.style.transform = `translate3d(${currentX}px, 0, 0)`;
                    void wrapper.offsetWidth;

                    wrapper.style.transition = `transform ${duration} ease-out`;
                    wrapper.style.transform = `translate3d(${targetX}px, 0, 0)`;

                    setTimeout(() => {
                        wrapper.style.transition = 'none';
                        wrapper.style.transform = 'translate3d(0, 0, 0)';
                        fsImg.src = chosenSrc;
                        var pImg = document.getElementById('fsImgPrev');
                        var nImg = document.getElementById('fsImgNext');
                        if (pImg) pImg.style.display = 'none';
                        if (nImg) nImg.style.display = 'none';
                    }, 160);
                } else {
                    fsImg.src = chosenSrc;
                }

                window.fsSwipeDirection = 0;
                window.fsSwipeCurrentX = 0;
            } else {
                fsScale = 1;
                fsTranslateX = 0;
                fsTranslateY = 0;
                fsImg.style.transition = '';
                fsImg.style.transform = 'translate3d(0px, 0px, 0px) scale(1)';
                fsImg.src = chosenSrc;

                var wrapper = document.getElementById('fsSliderWrapper');
                if (wrapper) {
                    wrapper.style.transition = 'none';
                    wrapper.style.transform = 'translate3d(0, 0, 0)';
                    var pImg = document.getElementById('fsImgPrev');
                    var nImg = document.getElementById('fsImgNext');
                    if (pImg) pImg.style.display = 'none';
                    if (nImg) nImg.style.display = 'none';
                }
            }
            // On-demand Zoom upgrade in Fullscreen (for packed Grid-only designs or un-upgraded cards)
            if (imgEl && imgEl.dataset && imgEl.dataset.zoomUrl && imgEl.dataset.loadedZoom !== 'true' && typeof navigator !== 'undefined' && navigator.onLine !== false) {
                (function (targetImg, zUrl, expectedPid, expectedDid) {
                    window.fetchWithRetry(zUrl, {}, 1).then(function (r) {
                        return (r && r.ok) ? r.blob() : null;
                    }).then(function (b) {
                        if (!b || b.size === 0) return;
                        window.renderBlobToImg(targetImg, b);
                        targetImg.dataset.loadedZoom = 'true';
                        var fsNow = document.getElementById('fsImg');
                        var fsModalNow = document.getElementById('fsModal');
                        if (fsNow && fsModalNow && fsModalNow.style.display === 'flex' && curProduct && curProduct.id === expectedPid && fsDesignId === expectedDid) {
                            fsNow.src = targetImg.src;
                        }
                    }).catch(function () { });
                })(imgEl, imgEl.dataset.zoomUrl, pId, dId);
            }
        }
    }

    var key = pId + '_' + fsDesignId;

    var curStock = typeof window.getRobustStock === 'function' ? window.getRobustStock(window.curProduct, fsDesignId) : (window.curProduct && window.curProduct.stock && window.curProduct.stock[fsDesignId] !== undefined ? window.curProduct.stock[fsDesignId] : 999);
    var isPacked = (curStock === 0) || (window.curProduct && (window.curProduct.totalStock === 0 || (window.curProduct.stock && window.curProduct.stock['FULLY_PACKED'] === 1)));
    var fsControls = document.querySelector('.fs-controls');
    if (fsControls) {
        if (window.isGuestMode) {
            fsControls.style.display = 'none';
        } else if (!window.isAdminMode && isPacked) {
            fsControls.innerHTML = '<span style="background: red; color: white; padding: 6px 16px; border-radius: 4px; font-weight: bold; font-size: 16px;">PACKED</span>';
        } else {
            fsControls.innerHTML = '<button onpointerdown="event.preventDefault(); fsChg(-1)">−</button><span id="fsQty" style="font-size:36px; color:#fff; min-width:50px; text-align:center;">' + (cart[key] ? cart[key].qty : 0) + '</span><button onpointerdown="event.preventDefault(); fsChg(1)">+</button>';
        }
    }

    var fsModal = document.getElementById('fsModal');
    if (fsModal.style.display !== 'flex') {
        fsModal.style.display = 'flex';
        pushHistoryState('fs'); // 🛡️ TRAPS BACK BUTTON
    }
}

function closeFs() {
    document.getElementById('fsModal').style.display = 'none';
    var fsVideo = document.getElementById('fsVideo');
    if (fsVideo) {
        fsVideo.pause();
        fsVideo.src = '';
    }

    // Refresh Cart Live with scroll preservation
    var cartPanel = document.getElementById('cartPanel');
    if (cartPanel && cartPanel.classList.contains('open')) {
        var isEditingAny = false;
        if (window.cartEditingMap) {
            for (var ed in window.cartEditingMap) {
                if (window.cartEditingMap[ed]) isEditingAny = true;
            }
        }
        if (!isEditingAny && typeof openCart === 'function') openCart(true);
    }

    history.back();
}

function fsChg(amt) {
    if (!curProduct) return;
    changeQty(curProduct.id, fsDesignId, amt);
}

// ====================================
// 🛒 CART MODAL
// ====================================

window.openCartFsFromCache = function (pId, dId, gridUrl) {
    var pItem = allProducts.find(x => x.id === pId);
    if (!pItem) return;

    var cartImgId = "cart_img_" + pId + "_" + (dId === 'DIRECT' ? 'DIRECT' : dId.replace(/[^a-zA-Z0-9]/g, ''));
    var cartImgEl = document.getElementById(cartImgId);
    var cartImgSrc = cartImgEl ? cartImgEl.src : null;

    // 1. Instantly show full screen modal with the cached cart image
    var fsModal = document.getElementById('fsModal');
    var fsImg = document.getElementById('fsImg');
    var fsTitle = document.getElementById('fsTitle');
    var fsVideo = document.getElementById('fsVideo');

    if (fsVideo) fsVideo.style.display = 'none';
    if (fsImg) {
        fsImg.style.display = 'block';
        fsImg.src = cartImgSrc || window.dsMissingImage;
        fsImg.style.transform = 'translate3d(0px, 0px, 0px) scale(1)';
    }

    curProduct = pItem;
    fsDesignId = dId;

    if (fsTitle) {
        var dName = dId === 'DIRECT' ? "Cover" : dId;
        fsTitle.innerText = pItem.name + " - " + dName + " (Loading...)";
    }

    if (fsModal && fsModal.style.display !== 'flex') {
        fsModal.style.display = 'flex';
        pushHistoryState('fs'); // 🛡️ TRAPS BACK BUTTON
    }

    // 2. Populate detail panel silently to generate the swipe-cards
    openDetail(pId, true, false, function () {
        // 3. Once fully rendered, call openFs to hook up swipe functionality and HD images
        openFs(pId, 0, dId, cartImgSrc);
    });
};

function openCart(preserveScroll) {
    cameFromDetail = false;
    try {
        var cb = document.getElementById('cartBody');
        if (!cb) return;
        var oldScroll = cb.scrollTop || 0;
        cb.innerHTML = '';
        var count = 0;
        var grouped = {};

        function safeText(str) { return str ? String(str).replace(/</g, '&lt;').replace(/>/g, '&gt;') : ''; }

        // 🛡️ INTERNAL CACHE LOADING
        for (var k in cart) {
            var c = cart[k];
            if (!c || !c.p || !c.p.id) { delete cart[k]; continue; }
            var safeDesign = c.design || 'DIRECT';
            count += (parseInt(c.qty) || 0);
            if (!grouped[c.p.id]) grouped[c.p.id] = { p: c.p, items: [] };
            grouped[c.p.id].items.push(c);
        }

        var cHtml = [];

        var customerHTML = `
            <div style="margin-bottom: 14px; border: 1px solid #e2e8f0; border-radius: 8px; background:#fff; padding:10px 12px; box-shadow:0 1px 3px rgba(0,0,0,0.04);">
                <div id="cartCustomerDetailsBody">
                    <div style="font-size:12px; color:#64748b; font-weight:600;"><i class="fas fa-spinner fa-spin"></i> Loading customer details...</div>
                </div>
            </div>
        `;
        cHtml.push(customerHTML);

        window.cartEditingMap = window.cartEditingMap || {};
        for (var r in grouped) {
            var g = grouped[r];
            var pTot = 0;
            g.items.forEach(function (i) { pTot += (parseInt(i.qty) || 0); });
            var isEditing = window.cartEditingMap[g.p.id];

            var pSecId = g.p.section || 'sarees';
            var pSecDef = (window.appSections || window.DEFAULT_SECTIONS).find(s => s.id === pSecId);
            var pSecName = pSecDef ? pSecDef.name : pSecId.toUpperCase();
            var pSecColor = pSecDef ? (pSecDef.themeColor || '#ff3f6c') : '#ff3f6c';

            cHtml.push('<div style="margin-bottom: 20px; border: 1px solid var(--border); border-radius: 8px; overflow:hidden;">');
            cHtml.push('<div style="background:#f5f5f6; padding:10px; border-bottom:1px solid var(--border); display:flex; justify-content:space-between; align-items:center;">');
            cHtml.push('<div style="' + (!isEditing ? 'cursor:pointer;' : '') + ' flex:1;" ' + (!isEditing ? 'onclick="closeCart(true); openDetail(\'' + g.p.id + '\');"' : '') + '>');
            cHtml.push('<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;"><span style="font-size:10px; font-weight:bold; background:' + pSecColor + '18; color:' + pSecColor + '; border:1px solid ' + pSecColor + '44; padding:2px 6px; border-radius:10px; text-transform:uppercase;">' + safeText(pSecName) + '</span><span style="font-weight:bold; font-size:15px; color:var(--myntra-pink); text-decoration:underline;">' + safeText(g.p.name) + ' <i class="fas fa-external-link-alt" style="font-size:12px;"></i></span></div>');

            var effCartRate = window.getProductEffectivePrice ? window.getProductEffectivePrice(g.p) : g.p.price;
            if (isEditing) {
                var ratePackHtml = window.isSuperAdmin ?
                    (' | Retail Rate: ₹<input type="number" id="ie_rate_' + g.p.id + '" value="' + g.p.price + '" onchange="saveCartInlineEdit(\'' + g.p.id + '\', false)" style="width:60px; padding:2px 4px; border:1px solid #ccc; border-radius:4px; margin-right:4px;">' +
                        ' | Packing: <input type="text" id="ie_pack_' + g.p.id + '" value="' + safeText(g.p.packing || 1) + '" onchange="saveCartInlineEdit(\'' + g.p.id + '\', false)" style="width:40px; padding:2px 4px; border:1px solid #ccc; border-radius:4px;">') :
                    (' | Rate: ₹' + effCartRate + ' | Packing: ' + safeText(g.p.packing || 1));
                cHtml.push('<div style="font-size:12px; color:var(--text-light); margin-top:4px;">SKU: ' + safeText(g.p.sku) + ratePackHtml + '</div>');
                cHtml.push('</div>');
                cHtml.push('<div style="display:flex; gap:8px; padding:10px; align-items:center;">');
                cHtml.push('<i class="fas fa-trash" onclick="deleteCartProduct(\'' + g.p.id + '\')" style="cursor:pointer; color:red; font-size:18px;" title="Delete Product"></i>');
                cHtml.push('<i class="fas fa-check-circle" onclick="saveCartInlineEdit(\'' + g.p.id + '\', true)" style="cursor:pointer; color:green; font-size:22px;" title="Done"></i>');
                cHtml.push('</div>');
            } else {
                cHtml.push('<div style="font-size:12px; color:var(--text-light); margin-top:4px;">SKU: ' + safeText(g.p.sku) + ' | Rate: ₹' + effCartRate + ' | Packing: ' + safeText(g.p.packing) + ' | Total Qty: ' + pTot + ' pcs</div>');
                cHtml.push('</div>');
                cHtml.push('<i class="fas fa-edit" onclick="toggleCartInlineEdit(\'' + g.p.id + '\')" style="cursor:pointer; color:var(--myntra-pink); font-size:18px; padding: 10px;"></i>');
            }

            cHtml.push('</div><div style="display:flex; flex-wrap:wrap; gap:10px; padding:10px;">');

            g.items.forEach(function (item) {
                var safeDesignLabel = item.design || 'DIRECT';
                var dLabel = safeDesignLabel === 'DIRECT' ? 'Cover' : safeDesignLabel;
                var imgId = "cart_img_" + g.p.id + "_" + safeDesignLabel.replace(/[^a-zA-Z0-9]/g, '');

                var onClickAction = safeDesignLabel === 'DIRECT' ?
                    "closeCart(true); openDetail('" + g.p.id + "');" :
                    "openCartFsFromCache('" + g.p.id + "', '" + safeDesignLabel + "', '" + g.p.gridUrl + "');";

                cHtml.push('<div style="width: 80px; text-align: center;" ' + (!isEditing ? 'onclick="' + onClickAction + '"' : '') + '>');
                cHtml.push('<img id="' + imgId + '" src="' + window.dsMissingImage + '" style="width: 80px; height: 80px; object-fit: cover; object-position: top center; border: 1px solid var(--border); ' + (!isEditing ? 'cursor: pointer;' : '') + '">');
                cHtml.push('<div style="font-size: 11px; margin-top: 4px; color:var(--text-light);">' + dLabel + '</div>');

                if (isEditing) {
                    cHtml.push('<input type="number" id="ie_qty_' + g.p.id + '_' + safeDesignLabel + '" value="' + (item.qty || 0) + '" onchange="saveCartInlineEdit(\'' + g.p.id + '\', false)" style="width:60px; padding:4px; border:1px solid #myntra-pink; border-radius:4px; text-align:center; font-size:12px; font-weight:bold; color:var(--text-main); margin-top:2px;">');
                } else {
                    cHtml.push('<div id="cart_qty_text_' + g.p.id + '_' + safeDesignLabel + '" style="font-size: 12px; font-weight: bold; color: var(--myntra-pink);">' + (item.qty || 0) + ' pcs</div>');
                }
                cHtml.push('</div>');
            });
            cHtml.push('</div></div>');
        }

        if (count === 0) {
            cb.innerHTML = '<div style="text-align:center; padding:40px 20px; color:var(--text-light); font-weight:bold;">Your Cart is empty.<div id="cartRestoreBackupWrap" style="margin-top:14px;"></div></div>';
            if (typeof window.getLastSavedCartBackup === 'function') {
                window.getLastSavedCartBackup().then(function (snap) {
                    var wrap = document.getElementById('cartRestoreBackupWrap');
                    if (!wrap || !snap || !snap.cart) return;
                    var itemKeys = Object.keys(snap.cart);
                    if (itemKeys.length === 0) return;
                    var totSnapPcs = itemKeys.reduce(function (sum, k) { return sum + (Number(snap.cart[k] && snap.cart[k].qty) || 0); }, 0);
                    var partyTag = snap.partyName ? (' — ' + esc(snap.partyName)) : '';
                    var timeTag = snap.ts ? (' (' + new Date(snap.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ')') : '';
                    wrap.innerHTML = '<button type="button" onclick="window.restoreLastCartSnapshot()" style="background:#0f766e; color:#fff; border:none; padding:10px 16px; border-radius:8px; font-size:12.5px; font-weight:bold; cursor:pointer; box-shadow:0 2px 6px rgba(0,0,0,0.15);"><i class="fas fa-undo"></i> Restore Last Saved Order (' + totSnapPcs + ' pcs' + partyTag + timeTag + ')</button>';
                }).catch(function () { });
            }
        } else {
            cb.innerHTML = cHtml.join('');
            loadCartCustomerDetails();

            // Load Grid Images for Cart Items from IndexedDB cache directly
            setTimeout(() => {
                var bucket = "durga-sarees.firebasestorage.app";
                var fbBase = "https://firebasestorage.googleapis.com/v0/b/" + bucket + "/o/";
                for (var r in grouped) {
                    (function (group) {
                        group.items.forEach(function (item) {
                            var safeDesignLabel = item.design || 'DIRECT';
                            var imgId = "cart_img_" + group.p.id + "_" + safeDesignLabel.replace(/[^a-zA-Z0-9]/g, '');
                            var imgEl = document.getElementById(imgId);
                            if (!imgEl) return;
                            var fallbackSVG = "data:image/svg+xml;base64," + btoa('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="100%" height="100%" fill="#eee"/><text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" font-family="sans-serif" font-size="20" fill="#999">Design Not Found</text></svg>');

                            if (safeDesignLabel === 'DIRECT') {
                                if (window.renderWebpFromFolder) {
                                    window.renderWebpFromFolder(imgEl, group.p.gridUrl, group.p.zoomUrl, null);
                                } else {
                                    imgEl.src = fallbackSVG;
                                }
                                return;
                            }

                            if (!group.p.gridUrl) return;

                            var cleanGrid = decodeURIComponent(String(group.p.gridUrl)).trim().replace(/\\/g, '/').split('/').filter(Boolean).map(s => s.trim()).join('/');
                            var encGridPath = cleanGrid.split('/').map(s => encodeURIComponent(s)).join('%2F');

                            window.findDesignKeyInCache(group.p.gridUrl, safeDesignLabel).then(function (cacheKey) {
                                if (!cacheKey && group.p.zoomUrl && group.p.zoomUrl !== 'None' && group.p.zoomUrl !== group.p.gridUrl) {
                                    return window.findDesignKeyInCache(group.p.zoomUrl, safeDesignLabel);
                                }
                                return cacheKey;
                            }).then(function (cacheKey) {
                                if (!cacheKey) {
                                    // Not found in cache. Use Firebase List API to dynamically find the correct filename!
                                    var listPrefix = encGridPath + "%2F";
                                    var listUrl = fbBase + "?prefix=" + listPrefix + "&delimiter=/";

                                    if (!window.folderListCache) window.folderListCache = {};

                                    var fetchPromise;
                                    if (window.folderListCache[listUrl]) {
                                        fetchPromise = Promise.resolve(window.folderListCache[listUrl]);
                                    } else {
                                        fetchPromise = fetch(listUrl).then(function (res) {
                                            if (res.ok) return res.json();
                                            throw new Error("List HTTP " + res.status);
                                        }).then(function (data) {
                                            var files = (data.items || []).map(function (item) {
                                                return item.name.substring(item.name.lastIndexOf('/') + 1);
                                            }).filter(function (f) { return /\.(webp|jpg|jpeg|png)$/i.test(f); });
                                            window.folderListCache[listUrl] = files;
                                            return files;
                                        });
                                    }

                                    fetchPromise.then(function (folderFiles) {
                                        if (folderFiles.length === 0) throw new Error("Folder empty");

                                        var targetFile = null;
                                        var targetNum = parseInt(String(safeDesignLabel).replace(/\D/g, ''));

                                        if (!isNaN(targetNum)) {
                                            for (var i = 0; i < folderFiles.length; i++) {
                                                var f = folderFiles[i];
                                                var nameWithoutExt = f.substring(0, f.lastIndexOf('.'));
                                                if (parseInt(nameWithoutExt.replace(/\D/g, '')) === targetNum) {
                                                    targetFile = f;
                                                    break;
                                                }
                                            }
                                        }
                                        if (!targetFile) {
                                            for (var i = 0; i < folderFiles.length; i++) {
                                                var f = folderFiles[i];
                                                var nameWithoutExt = f.substring(0, f.lastIndexOf('.'));
                                                if (nameWithoutExt.toLowerCase() === String(safeDesignLabel).toLowerCase()) {
                                                    targetFile = f;
                                                    break;
                                                }
                                            }
                                        }
                                        if (!targetFile) targetFile = folderFiles[0];

                                        var finalUrl = fbBase + encGridPath + "%2F" + encodeURIComponent(targetFile) + "?alt=media";
                                        return fetch(finalUrl).then(function (r) {
                                            if (r.ok) {
                                                return r.blob().then(function (blob) {
                                                    window.renderBlobToImg(imgEl, blob);
                                                    saveImageToDB(finalUrl, blob);
                                                });
                                            }
                                            throw new Error("HTTP " + r.status);
                                        });
                                    }).catch(function () {
                                        imgEl.src = fallbackSVG;
                                    });
                                    return;
                                }

                                getImageFromDB(cacheKey).then(function (blob) {
                                    if (blob) {
                                        window.renderBlobToImg(imgEl, blob);
                                    } else {
                                        imgEl.src = fallbackSVG;
                                    }
                                }).catch(function () {
                                    imgEl.src = fallbackSVG;
                                });
                            });
                        });
                    })(grouped[r]);
                }
            }, 50);
        }

        var headerCount = document.getElementById('cartCountHeader');
        if (headerCount) headerCount.innerText = count;
        var panelHeaderCount = document.getElementById('cartPanelCountHeader');
        if (panelHeaderCount) panelHeaderCount.innerText = count;
        var footerQty = document.getElementById('cartTotalQty');
        if (footerQty) footerQty.innerText = count + " pcs";

        if (typeof window.saveCartToStorage === 'function') window.saveCartToStorage(false);

        var panel = document.getElementById('cartPanel');
        if (panel && !panel.classList.contains('open')) {
            panel.classList.add('open');
            pushHistoryState('cart');
        }

        if (preserveScroll && cb) {
            cb.scrollTop = oldScroll;
        }

    } catch (err) {
        console.error("Cart Error: ", err);
        if (typeof window.logAppError === 'function') {
            window.logAppError('Cart Render Error', (err && err.message ? err.message : String(err)));
        }
        alert("Cart display hit a minor error (logged). Your items were NOT deleted.");
    }
}

function closeCart(skipHistory) {
    var panel = document.getElementById('cartPanel');
    if (panel) panel.classList.remove('open');
    if (!skipHistory) history.back();
}

function clearCart() {
    if (confirm("Are you sure you want to empty your cart?")) {
        cart = {};
        if (typeof window.saveCartToStorage === 'function') window.saveCartToStorage(true);
        else { try { localStorage.removeItem("dsCart"); } catch (e) { } }
        closeCart();
        updateCartHeader();
        renderProductGrid(displayList); // Reload main screen inputs
    }
}

// ====================================
// 📄 SAVE ORDER — GENERATES CART PDF (Lightning Fast from Cache)
// ====================================
function sendWhatsapp() {
    var keys = Object.keys(cart);
    if (keys.length === 0) return alert("Your cart is empty!");

    // Generate the cart PDF and share it natively
    if (typeof generateCartOrderPDF === 'function') {
        generateCartOrderPDF('share');
    } else {
        alert("PDF Engine not loaded!");
    }
}

// ====================================
// 💬 WHATSAPP TEXT ORDER (Legacy — PC & Mobile)
// ====================================
function sendWhatsappText() {
    var keys = Object.keys(cart);
    if (keys.length === 0) return alert("Your cart is empty!");

    window._ignoreCustomerMarkup = true;
    try {
        var msg = "🛍️ *New Order from Durga Sarees App*\n";
        try {
            var cd = (typeof window.getEffectiveOrderCustomerDetails === 'function')
                ? window.getEffectiveOrderCustomerDetails()
                : JSON.parse(localStorage.getItem("dsCustomerDetails") || "null");
            if (cd && cd.name) {
                msg += "👤 *Customer:* " + cd.name + (cd.firm && cd.firm !== cd.name ? " (" + cd.firm + ")" : "") + "\n";
                if (cd.phone) msg += "📞 *Phone:* " + cd.phone + "\n";
                if (cd.station) msg += "📍 *Station:* " + cd.station + (cd.state ? ", " + cd.state : "") + "\n";
                if (cd.agent) msg += "🤝 *Agent:* " + cd.agent + "\n";
                if (cd.gst) msg += "🏛️ *GST:* " + cd.gst + "\n";
                var tVal = cd.transport || localStorage.getItem('ds_preferred_transport') || '';
                if (tVal) msg += "🚚 *Transport:* " + tVal + "\n";
            }
        } catch (e) { }
        msg += "\n";
        var totalQty = 0;
        var groups = {};

        for (var k in cart) {
            var item = cart[k];
            if (!item || !item.p) continue;
            if (!groups[item.p.id]) groups[item.p.id] = { p: item.p, items: [] };
            groups[item.p.id].items.push(item);
        }

        for (var r in groups) {
            var g = groups[r];
            var secLabel = (g.p.section && g.p.section.trim()) ? "[" + g.p.section.toUpperCase() + "] " : "";
            msg += "🏷️ *" + secLabel + g.p.name + "* (SKU: " + (g.p.sku || "-") + ")\n";
            g.items.forEach(function (item) {
                var dName = item.design === 'DIRECT' ? 'Cover' : item.design;
                msg += "  - " + dName + ": " + item.qty + " pcs\n";
                totalQty += (parseInt(item.qty) || 0);
            });
            msg += "\n";
        }
        msg += "📦 *Total Quantity:* " + totalQty + " pcs\n";
        msg += "🌐 www.durgasarees.com\n";

        var number = "919998232380";
        var encodedMsg = encodeURIComponent(msg);
        var isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);

        if (isMobile) {
            window.open("whatsapp://send?phone=" + number + "&text=" + encodedMsg, '_blank');
        } else {
            window.open("https://web.whatsapp.com/send?phone=" + number + "&text=" + encodedMsg, '_blank');
        }
    } finally {
        window._ignoreCustomerMarkup = false;
    }
}

// Utilities are defined at the bottom of the file

function getExactFirebaseUrl(folderPath, dId) {
    var fbBase = "https://firebasestorage.googleapis.com/v0/b/durga-sarees.firebasestorage.app/o/";
    var encPath = folderPath.trim().replace(/\\/g, '/').split('/').filter(Boolean).map(s => encodeURIComponent(s.trim())).join('%2F');
    var fileName = "01.webp";
    if (!dId || dId === 'DIRECT' || dId === 'Cover') {
        var normF = folderPath.trim().replace(/\\/g, '/').split('/').filter(Boolean).map(function (s) { return s.trim(); }).join('/');
        var mp = Array.isArray(allProducts) ? allProducts.find(function (ap) {
            return ap && ap.gridUrl && String(ap.gridUrl).trim().replace(/\\/g, '/').split('/').filter(Boolean).map(function (s) { return s.trim(); }).join('/') === normF;
        }) : null;
        var viewed = mp ? ((window.getMainPageViewedFile ? window.getMainPageViewedFile(mp) : null) || (window.pickMainProductDesignFile ? window.pickMainProductDesignFile(mp) : null)) : null;
        if (viewed) fileName = viewed;
    } else {
        if (/\.(webp|jpg|jpeg|png)$/i.test(dId)) {
            fileName = dId;
        } else {
            var num = dId.replace(/\D/g, '');
            if (num.length === 1) num = "0" + num;
            if (num === "") num = dId;
            fileName = num + ".webp";
        }
    }
    return fbBase + encPath + "%2F" + encodeURIComponent(fileName) + "?alt=media";
}

// ====================================
// 🖼️ 2. MODAL & SHARE LOGIC (MULTI-IMAGE UPGRADE)
// ====================================




window.openCartFs = function (productId, designId, cartImgSrc) {
    var actualProductId = curProduct ? curProduct.id : productId;

    // THE FIX: Pre-load the swipe deck in the background so swiping works correctly!
    openDetail(actualProductId, true, true);

    // Open full screen viewer instantly with the clicked cart image
    openFs(actualProductId, 0, designId, cartImgSrc);
};



// ====================================
// UTILS & HELPERS
// ====================================
window.goToHome = function () {
    cameFromDetail = false;
    var detail = document.getElementById('detailPanel');
    var cart = document.getElementById('cartPanel');
    if (detail && detail.classList.contains('open')) closeDetail();
    if (cart && cart.classList.contains('open')) { cart.classList.remove('open'); history.back(); }
    document.querySelectorAll('.action-modal').forEach(m => m.style.display = 'none');
};
var _cachedIdToken = null;
var _cachedIdTokenExp = 0;
var _cachedIdTokenActualExp = 0;
function _getJwtExpMs(tok) {
    try {
        var parts = String(tok || '').split('.');
        if (parts.length !== 3) return 0;
        var b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
        while (b64.length % 4) b64 += '=';
        var payload = JSON.parse(atob(b64));
        return (payload && payload.exp) ? Number(payload.exp) * 1000 : 0;
    } catch (e) { return 0; }
}
function _storeCachedIdToken(tok) {
    var now = Date.now();
    var jwtExp = _getJwtExpMs(tok);
    _cachedIdToken = tok;
    _cachedIdTokenActualExp = jwtExp > now ? (jwtExp - 60 * 1000) : (now + 50 * 60 * 1000);
    _cachedIdTokenExp = Math.min(now + 20 * 60 * 1000, jwtExp > now ? (jwtExp - 5 * 60 * 1000) : (now + 20 * 60 * 1000));
    return tok;
}
window._lastAuthErrorLogTs = window._lastAuthErrorLogTs || {};
window._lastAuthTokenDiag = window._lastAuthTokenDiag || null;

function _logAuthDiagThrottled(ctx, msg, minGapMs) {
    try {
        var now = Date.now();
        var prev = window._lastAuthErrorLogTs[ctx] || 0;
        if (now - prev < (minGapMs || 30000)) return;
        window._lastAuthErrorLogTs[ctx] = now;
        if (typeof window.logAppError === 'function') {
            window.logAppError(ctx, msg);
        }
    } catch (le) { }
}

function _waitForWebAuthUser(timeoutMs) {
    return new Promise(function (resolve) {
        try {
            if (typeof firebase === 'undefined' || !firebase.auth) return resolve(null);
            var cur = firebase.auth().currentUser;
            if (cur) return resolve(cur);
            var settled = false;
            var timer = setTimeout(function () {
                if (settled) return;
                settled = true;
                try { if (typeof unsub === 'function') unsub(); } catch (ue) { }
                resolve((firebase.auth && firebase.auth().currentUser) || null);
            }, timeoutMs || 2500);
            var unsub = firebase.auth().onAuthStateChanged(function (u) {
                if (settled) return;
                if (u || (typeof firebase !== 'undefined' && firebase.auth && firebase.auth().currentUser)) {
                    settled = true;
                    clearTimeout(timer);
                    try { unsub(); } catch (ue) { }
                    resolve(u || firebase.auth().currentUser);
                }
            });
        } catch (e) {
            resolve(null);
        }
    });
}

async function getCachedAuthToken(forceRefresh = false) {
    var now = Date.now();
    var prevToken = _cachedIdToken;
    var prevActualExp = _cachedIdTokenActualExp || 0;
    if (!forceRefresh && prevToken && now < _cachedIdTokenExp) {
        return prevToken;
    }

    var isNative = !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
    var hasCapPlugin = Boolean(window.CapacitorFirebaseAuthentication);
    var hasStoredSession = Boolean(window.activeUser || localStorage.getItem('dsUserToken'));
    var lastAuthErr = '';

    // Cold-boot readiness wait so Admin/Staff Firestore requests obtain and include a non-empty token
    if (!prevToken && hasStoredSession) {
        if (isNative && hasCapPlugin) {
            for (var waitIter = 0; waitIter < 12; waitIter++) {
                try {
                    var tRes = await window.CapacitorFirebaseAuthentication.getIdToken({ forceRefresh: forceRefresh });
                    if (tRes && tRes.token) return _storeCachedIdToken(tRes.token);
                } catch (e) {
                    var errMsg = String(e && e.message ? e.message : e);
                    lastAuthErr = 'Native boot: ' + errMsg;
                    if (errMsg.toLowerCase().includes('no user') || errMsg.toLowerCase().includes('signed in')) {
                        break;
                    }
                }
                await new Promise(function (r) { setTimeout(r, 150); });
            }
        } else if (typeof firebase !== 'undefined' && firebase.auth && !firebase.auth().currentUser) {
            await _waitForWebAuthUser(2500);
        }
    }

    // 1. If Native app, check Capacitor Firebase Auth first (retry transient network blip + check JWT expiry)
    if (isNative && hasCapPlugin) {
        for (var natTry = 0; natTry < 2; natTry++) {
            try {
                var wantForce = forceRefresh || natTry > 0;
                var tResNative = await window.CapacitorFirebaseAuthentication.getIdToken({ forceRefresh: wantForce });
                if (tResNative && tResNative.token) {
                    var nExp = _getJwtExpMs(tResNative.token);
                    if (!wantForce && nExp && nExp < Date.now() + 2 * 60 * 1000) {
                        var tResFresh = await window.CapacitorFirebaseAuthentication.getIdToken({ forceRefresh: true }).catch(function () { return null; });
                        if (tResFresh && tResFresh.token) return _storeCachedIdToken(tResFresh.token);
                    }
                    return _storeCachedIdToken(tResNative.token);
                }
                lastAuthErr = lastAuthErr || 'Native getIdToken returned empty token';
                break;
            } catch (e) {
                var nErr = String(e && e.message ? e.message : e);
                lastAuthErr = 'Native getIdToken: ' + nErr;
                console.warn("CapacitorFirebaseAuthentication getIdToken error:", e);
                if (/no user|signed in/i.test(nErr)) break;
                if (natTry === 0) await new Promise(function (r) { setTimeout(r, 300); });
            }
        }
    }

    // 2. Check Firebase Web SDK (Web / iOS Safari / PWA / Native Web fallback)
    if (typeof firebase !== 'undefined' && firebase.auth && firebase.auth().currentUser) {
        try {
            var tok = await firebase.auth().currentUser.getIdToken(forceRefresh);
            if (tok) {
                if (isNative && lastAuthErr) {
                    _logAuthDiagThrottled('Auth Token Fallback', 'Native failed (' + lastAuthErr + ') -> Web SDK fallback OK', 60000);
                }
                return _storeCachedIdToken(tok);
            }
            lastAuthErr = 'Web getIdToken returned empty token';
        } catch (e) {
            lastAuthErr = 'Web getIdToken: ' + (e && e.message ? e.message : String(e));
            console.warn("firebase.auth getIdToken error:", e);
        }
    }

    // Fallback to unexpired cached token during transient native refresh network blips
    if (prevToken && Date.now() < prevActualExp) {
        return prevToken;
    }

    // Web fallback removed for !isNative to avoid "Dynamic require of firebase/auth is not supported" noise
    var webUserNow = Boolean(typeof firebase !== 'undefined' && firebase.auth && firebase.auth().currentUser);
    window._lastAuthTokenDiag = {
        ts: Date.now(),
        isNative: isNative,
        hasCapPlugin: hasCapPlugin,
        hasWebUser: webUserNow,
        hasStoredSession: hasStoredSession,
        err: lastAuthErr || (webUserNow ? 'Empty token' : 'No Firebase Auth user signed in')
    };

    if (hasStoredSession) {
        _logAuthDiagThrottled(
            'Auth Token Missing',
            'isNative:' + isNative + ' | capPlugin:' + hasCapPlugin + ' | webUser:' + webUserNow + ' | err:' + window._lastAuthTokenDiag.err,
            (!isNative && !webUserNow) ? 300000 : (forceRefresh ? 5000 : 30000)
        );
    }

    return "";
}
window.getCachedAuthToken = getCachedAuthToken;

window.fetchWithRetry = async function (url, options = {}, retries = 3) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        throw new Error("Device is offline");
    }
    var reqOpts = Object.assign({}, options || {});
    reqOpts.headers = Object.assign({}, (options && options.headers) ? options.headers : {});
    var method = String(reqOpts.method || 'GET').toUpperCase();
    var isWrite = (method !== 'GET' && method !== 'HEAD');
    var isFirestore = (typeof url === 'string' && url.includes('firestore.googleapis.com'));
    var isStorage = (typeof url === 'string' && url.includes('firebasestorage.googleapis.com'));
    var isFirebaseApi = isFirestore || isStorage;
    var shortUrl = typeof url === 'string' ? url.replace(/^https:\/\/[^/]+/, '').split('?')[0].slice(0, 90) : '';

    if (isFirebaseApi) {
        try {
            var token = await getCachedAuthToken(false);
            if (token) {
                if (!reqOpts.headers['Authorization']) reqOpts.headers['Authorization'] = 'Bearer ' + token;
            } else if (isWrite || (isFirestore && (shortUrl.includes('/Users') || shortUrl.includes('/SuperAdminSecrets') || shortUrl.includes('/Settings') || shortUrl.includes('/LiveSessions')))) {
                var diag = window._lastAuthTokenDiag || {};
                _logAuthDiagThrottled('Auth Header Missing', method + ' ' + shortUrl + ' | ' + (diag.err || 'No token'), 10000);
            }
        } catch (e) { }
    }
    var refreshedAuthOnce = false;
    var res = null;
    for (let i = 0; i < retries; i++) {
        if (isFirebaseApi && !reqOpts.headers['Authorization']) {
            try {
                var retryTok = await getCachedAuthToken(false);
                if (retryTok) reqOpts.headers['Authorization'] = 'Bearer ' + retryTok;
            } catch (te) { }
        }
        try {
            res = await fetch(url, reqOpts);
            if (res.ok) return res;
            if ((res.status === 401 || res.status === 403) && isFirebaseApi && !refreshedAuthOnce) {
                refreshedAuthOnce = true;
                var firstStatus = res.status;
                try {
                    var freshTok = await getCachedAuthToken(true);
                    if (freshTok) {
                        reqOpts.headers['Authorization'] = 'Bearer ' + freshTok;
                        res = await fetch(url, reqOpts);
                        if (res.ok) {
                            if (isWrite || isFirestore) {
                                _logAuthDiagThrottled('Auth Refresh Fallback', 'Recovered HTTP ' + firstStatus + ' on ' + method + ' ' + shortUrl, 10000);
                            }
                            return res;
                        }
                    }
                    if (isWrite || isFirestore) {
                        var errSnippet = await res.clone().text().catch(function () { return ''; });
                        _logAuthDiagThrottled('Firebase Auth Error', 'HTTP ' + res.status + ' (' + method + ' ' + shortUrl + ') | first:' + firstStatus + ' | freshTok:' + Boolean(freshTok) + ' | ' + errSnippet.slice(0, 140), 5000);
                    }
                } catch (re) {
                    if (isWrite || isFirestore) {
                        _logAuthDiagThrottled('Auth Refresh Error', method + ' ' + shortUrl + ' | ' + (re && re.message ? re.message : String(re)), 5000);
                    }
                }
            }
            if (res.status === 404 || res.status === 401 || res.status === 403) {
                if (res.status === 404 && isWrite && isFirestore && typeof window.logAppError === 'function') {
                    window.logAppError('Firebase Write 404', method + ' ' + shortUrl);
                }
                return res; // Don't retry auth/not-found responses
            }
            throw new Error("HTTP " + res.status);
        } catch (err) {
            if (i === retries - 1) {
                if (err.message.includes("HTTP") && res) {
                    if ((isWrite || isFirestore) && typeof window.logAppError === 'function') {
                        var failSnippet = await res.clone().text().catch(function () { return ''; });
                        window.logAppError('Firebase API Error', 'HTTP ' + res.status + ' (' + method + ' ' + shortUrl + ') | ' + failSnippet.slice(0, 140));
                    }
                    return res; // Return the failed response on last try
                }
                if ((isWrite || isFirestore) && typeof window.logAppError === 'function') {
                    window.logAppError('Firebase Net Error', method + ' ' + shortUrl + ' | ' + (err && err.message ? err.message : String(err)));
                }
                throw err; // Throw network errors
            }
            await new Promise(r => setTimeout(r, 1000 + (i * 1000))); // Backoff
        }
    }
    return fetch(url, reqOpts); // Last ditch
};

window.isSyncing = false;
window.isHDSyncing = false;
window.catalogSyncProgress = {
    running: false,
    count: 0,
    total: 0,
    percent: 0,
    completedAt: 0
};
window.catalogSyncToastTimer = null;
window.hdSyncProgress = {
    running: false,
    count: 0,
    total: 0,
    percent: 0,
    completedAt: 0
};
window.hdSyncToastTimer = null;

window.showCatalogSyncStatusToast = function () {
    var p = window.catalogSyncProgress;
    var toastId = 'catalogSyncStatusToast';
    var existing = document.getElementById(toastId);

    if (window.catalogSyncToastTimer) {
        clearTimeout(window.catalogSyncToastTimer);
        window.catalogSyncToastTimer = null;
    }

    if (!p || !p.running) {
        var msg = (p && p.completedAt && (Date.now() - p.completedAt < 60000))
            ? "✅ Catalog Sync complete! All " + (p.total || "") + " products synced."
            : "ℹ️ Catalog sync is idle. All products up to date.";
        window.showSyncNoticeToast(msg);
        return;
    }

    var percent = p.total > 0 ? Math.min(100, Math.round((p.count / p.total) * 100)) : 0;

    if (existing) {
        var textEl = document.getElementById(toastId + '_text');
        var barEl = document.getElementById(toastId + '_bar');
        var pctEl = document.getElementById(toastId + '_pct');
        if (textEl) textEl.innerText = p.count + " / " + p.total + " products";
        if (pctEl) pctEl.innerText = percent + "%";
        if (barEl) barEl.style.width = percent + "%";

        window.catalogSyncToastTimer = setTimeout(function () {
            window.hideCatalogSyncStatusToast();
        }, 8000);
        return;
    }

    var toastHtml = `
    <div id="${toastId}" style="position:fixed; bottom:24px; left:50%; transform:translateX(-50%); background:rgba(20,20,24,0.96); color:#fff; padding:14px 20px; border-radius:18px; font-size:13px; font-family:inherit; box-shadow:0 8px 30px rgba(0,0,0,0.5); z-index:999999; display:flex; flex-direction:column; gap:10px; min-width:280px; max-width:92vw; backdrop-filter:blur(10px); -webkit-backdrop-filter:blur(10px); border:1px solid rgba(255,255,255,0.12); transition:opacity 0.3s ease, transform 0.3s ease;">
        <div style="display:flex; align-items:center; justify-content:space-between; gap:12px;">
            <div style="display:flex; align-items:center; gap:8px;">
                <i class="fas fa-sync-alt fa-spin" style="color:#ff3f6c; font-size:14px;"></i>
                <span style="font-weight:700; font-size:13px; letter-spacing:0.3px;">Catalog Sync in Progress</span>
            </div>
            <div style="display:flex; align-items:center; gap:8px;">
                <span id="${toastId}_pct" style="font-weight:700; color:#ff3f6c; font-size:13px;">${percent}%</span>
                <i class="fas fa-times" onclick="window.hideCatalogSyncStatusToast()" style="cursor:pointer; color:#aaa; font-size:15px; padding:2px 6px; margin-left:4px;" title="Dismiss"></i>
            </div>
        </div>
        <div style="width:100%; height:6px; background:rgba(255,255,255,0.15); border-radius:10px; overflow:hidden;">
            <div id="${toastId}_bar" style="width:${percent}%; height:100%; background:linear-gradient(90deg, #ff3f6c, #ff6b8b); border-radius:10px; transition:width 0.3s ease;"></div>
        </div>
        <div style="display:flex; justify-content:space-between; align-items:center; font-size:11px; color:#aaa;">
            <span id="${toastId}_text">${p.count} / ${p.total} products</span>
            <span>Live catalog sync active</span>
        </div>
    </div>`;

    document.body.insertAdjacentHTML('beforeend', toastHtml);

    window.catalogSyncToastTimer = setTimeout(function () {
        window.hideCatalogSyncStatusToast();
    }, 8000);
};

window.hideCatalogSyncStatusToast = function () {
    if (window.catalogSyncToastTimer) {
        clearTimeout(window.catalogSyncToastTimer);
        window.catalogSyncToastTimer = null;
    }
    var el = document.getElementById('catalogSyncStatusToast');
    if (el) {
        el.style.opacity = '0';
        el.style.transform = 'translate(-50%, 15px)';
        setTimeout(function () { if (el) el.remove(); }, 350);
    }
};

window.updateCatalogSyncStatusToast = function () {
    var el = document.getElementById('catalogSyncStatusToast');
    if (!el) return;
    var p = window.catalogSyncProgress;
    if (!p) return;
    var percent = p.total > 0 ? Math.min(100, Math.round((p.count / p.total) * 100)) : 0;
    var textEl = document.getElementById('catalogSyncStatusToast_text');
    var barEl = document.getElementById('catalogSyncStatusToast_bar');
    var pctEl = document.getElementById('catalogSyncStatusToast_pct');
    if (textEl) textEl.innerText = p.count + " / " + p.total + " products";
    if (pctEl) pctEl.innerText = percent + "%";
    if (barEl) barEl.style.width = percent + "%";
};

window.finishCatalogSyncStatusToast = function (totalCount) {
    var el = document.getElementById('catalogSyncStatusToast');
    if (!el) return;
    if (window.catalogSyncToastTimer) {
        clearTimeout(window.catalogSyncToastTimer);
        window.catalogSyncToastTimer = null;
    }
    el.innerHTML = `
        <div style="display:flex; align-items:center; justify-content:space-between; gap:12px;">
            <div style="display:flex; align-items:center; gap:8px;">
                <i class="fas fa-check-circle" style="color:#25D366; font-size:16px;"></i>
                <span style="font-weight:700; font-size:13px; color:#25D366;">Catalog Sync Complete!</span>
            </div>
            <i class="fas fa-times" onclick="window.hideCatalogSyncStatusToast()" style="cursor:pointer; color:#aaa; font-size:15px; padding:2px 6px;" title="Dismiss"></i>
        </div>
        <div style="font-size:12px; color:#eee; margin-top:2px;">All ${totalCount} products updated successfully.</div>
    `;
    setTimeout(function () {
        window.hideCatalogSyncStatusToast();
    }, 3500);
};

window.showHDSyncStatusToast = function () {
    var p = window.hdSyncProgress;
    var toastId = 'hdSyncStatusToast';
    var existing = document.getElementById(toastId);

    if (window.hdSyncToastTimer) {
        clearTimeout(window.hdSyncToastTimer);
        window.hdSyncToastTimer = null;
    }

    if (!p || !p.running) {
        var msg = (p && p.completedAt && (Date.now() - p.completedAt < 60000))
            ? "✅ HD Image Sync is complete! All " + (p.total || "") + " products cached."
            : "ℹ️ HD Sync is idle. All images up to date.";
        window.showSyncNoticeToast(msg);
        return;
    }

    var percent = p.total > 0 ? Math.min(100, Math.round((p.count / p.total) * 100)) : 0;

    if (existing) {
        var textEl = document.getElementById(toastId + '_text');
        var barEl = document.getElementById(toastId + '_bar');
        var pctEl = document.getElementById(toastId + '_pct');
        if (textEl) textEl.innerText = p.count + " / " + p.total + " products";
        if (pctEl) pctEl.innerText = percent + "%";
        if (barEl) barEl.style.width = percent + "%";

        window.hdSyncToastTimer = setTimeout(function () {
            window.hideHDSyncStatusToast();
        }, 8000);
        return;
    }

    var toastHtml = `
    <div id="${toastId}" style="position:fixed; bottom:24px; left:50%; transform:translateX(-50%); background:rgba(20,20,24,0.96); color:#fff; padding:14px 20px; border-radius:18px; font-size:13px; font-family:inherit; box-shadow:0 8px 30px rgba(0,0,0,0.5); z-index:999999; display:flex; flex-direction:column; gap:10px; min-width:280px; max-width:92vw; backdrop-filter:blur(10px); -webkit-backdrop-filter:blur(10px); border:1px solid rgba(255,255,255,0.12); transition:opacity 0.3s ease, transform 0.3s ease;">
        <div style="display:flex; align-items:center; justify-content:space-between; gap:12px;">
            <div style="display:flex; align-items:center; gap:8px;">
                <i class="fas fa-sync-alt fa-spin" style="color:#ff3f6c; font-size:14px;"></i>
                <span style="font-weight:700; font-size:13px; letter-spacing:0.3px;">HD Sync in Progress</span>
            </div>
            <div style="display:flex; align-items:center; gap:8px;">
                <span id="${toastId}_pct" style="font-weight:700; color:#ff3f6c; font-size:13px;">${percent}%</span>
                <i class="fas fa-times" onclick="window.hideHDSyncStatusToast()" style="cursor:pointer; color:#aaa; font-size:15px; padding:2px 6px; margin-left:4px;" title="Dismiss"></i>
            </div>
        </div>
        <div style="width:100%; height:6px; background:rgba(255,255,255,0.15); border-radius:10px; overflow:hidden;">
            <div id="${toastId}_bar" style="width:${percent}%; height:100%; background:linear-gradient(90deg, #ff3f6c, #ff6b8b); border-radius:10px; transition:width 0.3s ease;"></div>
        </div>
        <div style="display:flex; justify-content:space-between; align-items:center; font-size:11px; color:#aaa;">
            <span id="${toastId}_text">${p.count} / ${p.total} products</span>
            <span>Background caching active</span>
        </div>
    </div>`;

    document.body.insertAdjacentHTML('beforeend', toastHtml);

    window.hdSyncToastTimer = setTimeout(function () {
        window.hideHDSyncStatusToast();
    }, 8000);
};

window.hideHDSyncStatusToast = function () {
    if (window.hdSyncToastTimer) {
        clearTimeout(window.hdSyncToastTimer);
        window.hdSyncToastTimer = null;
    }
    var el = document.getElementById('hdSyncStatusToast');
    if (el) {
        el.style.opacity = '0';
        el.style.transform = 'translate(-50%, 15px)';
        setTimeout(function () { if (el) el.remove(); }, 350);
    }
};

window.updateHDSyncStatusToast = function () {
    var el = document.getElementById('hdSyncStatusToast');
    if (!el) return;
    var p = window.hdSyncProgress;
    if (!p) return;
    var percent = p.total > 0 ? Math.min(100, Math.round((p.count / p.total) * 100)) : 0;
    var textEl = document.getElementById('hdSyncStatusToast_text');
    var barEl = document.getElementById('hdSyncStatusToast_bar');
    var pctEl = document.getElementById('hdSyncStatusToast_pct');
    if (textEl) textEl.innerText = p.count + " / " + p.total + " products";
    if (pctEl) pctEl.innerText = percent + "%";
    if (barEl) barEl.style.width = percent + "%";
};

window.finishHDSyncStatusToast = function (totalCount) {
    var el = document.getElementById('hdSyncStatusToast');
    if (!el) return;
    if (window.hdSyncToastTimer) {
        clearTimeout(window.hdSyncToastTimer);
        window.hdSyncToastTimer = null;
    }
    el.innerHTML = `
        <div style="display:flex; align-items:center; justify-content:space-between; gap:12px;">
            <div style="display:flex; align-items:center; gap:8px;">
                <i class="fas fa-check-circle" style="color:#25D366; font-size:16px;"></i>
                <span style="font-weight:700; font-size:13px; color:#25D366;">HD Sync Complete!</span>
            </div>
            <i class="fas fa-times" onclick="window.hideHDSyncStatusToast()" style="cursor:pointer; color:#aaa; font-size:15px; padding:2px 6px;" title="Dismiss"></i>
        </div>
        <div style="font-size:12px; color:#eee; margin-top:2px;">All ${totalCount} products cached for offline zoom.</div>
    `;
    setTimeout(function () {
        window.hideHDSyncStatusToast();
    }, 3500);
};

window.showSyncNoticeToast = function (msg) {
    var toastId = 'syncNoticeToast';
    var existing = document.getElementById(toastId);
    if (existing) existing.remove();

    var toastHtml = `
    <div id="${toastId}" style="position:fixed; bottom:24px; left:50%; transform:translateX(-50%); background:rgba(25,25,30,0.96); color:#fff; padding:12px 22px; border-radius:30px; font-size:13px; font-weight:600; box-shadow:0 6px 20px rgba(0,0,0,0.4); z-index:999999; display:flex; align-items:center; gap:10px; backdrop-filter:blur(8px); -webkit-backdrop-filter:blur(8px); border:1px solid rgba(255,255,255,0.15); transition:opacity 0.3s ease, transform 0.3s ease;">
        <span>${msg}</span>
    </div>`;

    document.body.insertAdjacentHTML('beforeend', toastHtml);
    setTimeout(function () {
        var el = document.getElementById(toastId);
        if (el) {
            el.style.opacity = '0';
            el.style.transform = 'translate(-50%, 10px)';
            setTimeout(function () { if (el) el.remove(); }, 350);
        }
    }, 3500);
};

window.pruneNativeShareCache = async function () {
    try {
        if (!window.Capacitor || !window.Capacitor.isNativePlatform || !window.Capacitor.isNativePlatform()) return;
        var fsPlugin = window.CapacitorFilesystem || (window.Capacitor.Plugins && window.Capacitor.Plugins.Filesystem);
        if (!fsPlugin || typeof fsPlugin.readdir !== 'function') return;
        var res = await fsPlugin.readdir({ path: '', directory: 'CACHE' });
        var files = (res && res.files) ? res.files : [];
        var cutoff = Date.now() - (24 * 60 * 60 * 1000);
        for (var i = 0; i < files.length; i++) {
            var fObj = files[i];
            var fname = typeof fObj === 'string' ? fObj : (fObj && fObj.name);
            if (!fname) continue;
            if (!(/^(share_|DurgaSarees_|Order_).*\.(jpg|jpeg|pdf)$/i.test(fname) || /_Design_.*\.(jpg|jpeg)$/i.test(fname))) continue;
            var mtime = (fObj && typeof fObj === 'object' && fObj.mtime) ? Number(fObj.mtime) : 0;
            if (mtime > 0 && mtime < 1e12) mtime *= 1000;
            if (!mtime) {
                var tsMatch = fname.match(/_(\d{13})\.(?:jpg|jpeg|pdf)$/i);
                if (tsMatch) mtime = Number(tsMatch[1]);
            }
            if (mtime > 0 && mtime < cutoff) {
                await fsPlugin.deleteFile({ path: fname, directory: 'CACHE' }).catch(function () { });
            }
        }
    } catch (e) { }
};

async function syncImages(silent = false) {
    var bootScreen = document.getElementById('boot');
    var bootMsg = document.getElementById('bootMsg');
    var syncIcon = document.querySelector('.fa-sync-alt');

    if (window.isSyncing) {
        if (!silent) {
            window.showCatalogSyncStatusToast();
        }
        return;
    }

    if (window.isHDSyncing) {
        if (!silent) {
            window.showHDSyncStatusToast();
        }
        return;
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        if (!silent) {
            alert("Offline Mode: Showing saved catalog. Connect to the internet to sync latest updates.");
        }
        return;
    }

    window.isSyncing = true;
    if (syncIcon) syncIcon.classList.add('fa-spin');

    // Reset stale legacy cover keys
    try {
        localStorage.removeItem("dsCoverExists");
        localStorage.removeItem("dsFallbackMap");
    } catch (e) { }
    if (!window.dsFolderCache) {
        try { window.dsFolderCache = JSON.parse(localStorage.getItem("dsFolderCache")) || {}; } catch (e) { window.dsFolderCache = {}; }
    }
    window.syncReportResults = [];

    if (bootMsg) bootMsg.innerText = "Fetching latest product list...";

    try {
        var productsToSync = [];
        if (silent === true && Array.isArray(allProducts) && allProducts.length > 0) {
            allProducts.forEach(function (ap) {
                if (ap && ap.name && ap.gridUrl && ap.gridUrl.trim() !== "" && ap.gridUrl.toLowerCase() !== "none") {
                    productsToSync.push({
                        id: ap.id || ap.docId,
                        name: ap.name,
                        sku: ap.sku || "",
                        ready: ap.ready || "",
                        gridUrl: ap.gridUrl,
                        zoomUrl: ap.zoomUrl || "",
                        docId: ap.docId,
                        stock: ap.stock || {},
                        totalStock: ap.totalStock !== undefined ? ap.totalStock : ((ap.stock && ap.stock['FULLY_PACKED'] === 1) ? 0 : 999)
                    });
                }
            });
        } else {
            var docs = await window.fetchAllProductsFromFirestore();
            if (!docs || docs.length === 0) docs = [];

            docs.forEach(d => {
                var f = d.fields || {};
                var name = f.name ? f.name.stringValue : "";
                var gridUrl = f.gridUrl ? f.gridUrl.stringValue : "";
                var zoomUrl = f.zoomUrl ? f.zoomUrl.stringValue : "";
                var ready = f.ready ? (f.ready.stringValue || "") : "";
                var sku = f.sku ? (f.sku.stringValue || "") : "";
                var docId = d.name ? d.name.split('/').pop() : "";
                var isWix = JSON.stringify(f).toLowerCase().includes("wix import");

                var stock = {};
                if (f.stock && f.stock.mapValue && f.stock.mapValue.fields) {
                    var sf = f.stock.mapValue.fields;
                    for (var key in sf) {
                        stock[key] = parseInt(sf[key].integerValue || sf[key].doubleValue || sf[key].stringValue || "0", 10);
                    }
                }

                if (name && name.toLowerCase() !== "temp" && name.toLowerCase() !== "unnamed"
                    && !isWix && gridUrl && gridUrl.trim() !== "" && gridUrl.toLowerCase() !== "none") {
                    var matchedProd = (window.allProducts || allProducts || []).find(function (ap) { return ap.docId === docId || ap.gridUrl === gridUrl; });
                    var id = (f.id && (f.id.stringValue || f.id.integerValue)) ? String(f.id.stringValue || f.id.integerValue) : (matchedProd && matchedProd.id ? matchedProd.id : docId);
                    var totalStock = (f.totalStock && (f.totalStock.integerValue !== undefined || f.totalStock.doubleValue !== undefined))
                        ? Number(f.totalStock.integerValue || f.totalStock.doubleValue || 0)
                        : (matchedProd && matchedProd.totalStock !== undefined ? matchedProd.totalStock : ((stock['FULLY_PACKED'] === 1) ? 0 : 999));
                    productsToSync.push({ id, name, sku, ready, gridUrl, zoomUrl, docId, stock, totalStock });
                }
            });
        }

        if (productsToSync.length === 0) {
            window.isSyncing = false;
            if (syncIcon) syncIcon.classList.remove('fa-spin');
            if (bootScreen) bootScreen.style.display = 'none';
            alert("No products found to sync.");
            initApp();
            return;
        }

        var total = productsToSync.length;
        var count = 0;
        window.catalogSyncProgress.running = true;
        window.catalogSyncProgress.count = 0;
        window.catalogSyncProgress.total = total;
        window.catalogSyncProgress.percent = 0;
        var failed = 0;
        var failedList = [];
        var bucket = "durga-sarees.firebasestorage.app";
        var fbBase = "https://firebasestorage.googleapis.com/v0/b/" + bucket + "/o/";

        if (bootMsg) bootMsg.innerText = "Smart syncing 0 / " + total + "...";

        // 🚀 Fetch all cached IndexedDB keys once into memory to eliminate IDB transaction starvation on tablets
        var allCachedKeys = new Set(await listAllDBKeys());
        var validImageKeys = new Set();
        var failedPrefixes = [];
        var hasCrmTeam = Boolean(window.hasCRMAccess && window.hasCRMAccess());

        // Process in manageable batches so ALL catalogues complete Phase 1 (Cover + Grid + Audit) quickly
        var batchSize = 4;
        var dirtyFolderCache = false;
        var dirtyCoverTimeCache = false;
        var abortedOffline = false;
        var newlyReadyForUI = 0;
        for (var i = 0; i < productsToSync.length; i += batchSize) {
            if (typeof navigator !== 'undefined' && navigator.onLine === false) {
                abortedOffline = true;
                break;
            }
            var batch = productsToSync.slice(i, i + batchSize);
            await Promise.all(batch.map(async (p) => {
                var downloaded = false;
                var hadLocalBefore = Boolean(p.gridUrl && (allCachedKeys.has(p.gridUrl) || (window._idbReadyGridKeys && window._idbReadyGridKeys.has(p.gridUrl))));
                var lastFailReason = "";
                var auditIssues = [];
                var readyDesignFiles = [];
                var missingDesignsForProduct = [];

                try {
                    var cleanGrid = decodeURIComponent(String(p.gridUrl)).trim().replace(/\\/g, '/').split('/').filter(Boolean).map(s => s.trim()).join('/');
                    var encGridPath = cleanGrid.split('/').map(s => encodeURIComponent(s)).join('%2F');
                    var listPrefix = cleanGrid.split('/').map(s => encodeURIComponent(s)).join('/') + '/';
                    var listUrl = "https://firebasestorage.googleapis.com/v0/b/" + bucket + "/o?prefix=" + listPrefix + "&delimiter=/";

                    // ── 1. Fetch Firebase folder listing (15s timeout + 1 auto-retry on abort) ──
                    var folderFiles = []; // filenames only (e.g. "01.webp", "02.webp")
                    var listSuccess = false;
                    var listData = null;
                    for (var listTry = 1; listTry <= 2; listTry++) {
                        try {
                            const ctrl = new AbortController();
                            const tid = setTimeout(() => ctrl.abort(), 22000);
                            var listRes = await window.fetchWithRetry(listUrl, { signal: ctrl.signal }, 1);
                            clearTimeout(tid);
                            if (listRes.ok) {
                                listData = await listRes.json();
                                if (!window.dsFolderCache) window.dsFolderCache = {};
                                window.dsFolderCache[listUrl] = listData.items || [];
                                dirtyFolderCache = true;

                                folderFiles = (listData.items || [])
                                    .map(item => item.name.substring(item.name.lastIndexOf('/') + 1))
                                    .filter(f => /\.(webp|jpg|jpeg|png)$/i.test(f));
                                listSuccess = true;
                                break;
                            } else {
                                lastFailReason = "List HTTP " + listRes.status;
                                if (listTry === 2 && !silent && typeof window.logAppError === 'function') {
                                    window.logAppError('syncImages List', lastFailReason + " | " + p.name);
                                }
                            }
                        } catch (e) {
                            lastFailReason = "List failed: " + (e.name === 'AbortError' ? 'Timeout (22s)' : e.message);
                            var isOfflineListErr = (typeof navigator !== 'undefined' && navigator.onLine === false) || /offline|Failed to fetch|NetworkError|Load failed/i.test(lastFailReason);
                            if (isOfflineListErr) abortedOffline = true;
                            if (listTry === 2 && !isOfflineListErr && !(silent && e && e.name === 'AbortError') && typeof window.logAppError === 'function') {
                                if (!(e && e.name === 'AbortError' && typeof document !== 'undefined' && document.hidden)) {
                                    window.logAppError('syncImages List', lastFailReason + " | " + p.name);
                                }
                            } else if (listTry < 2 && !isOfflineListErr) {
                                await new Promise(function (r) { setTimeout(r, 1200); });
                            } else if (isOfflineListErr) {
                                break;
                            }
                        }
                    }

                    if (!listSuccess) {
                        var failedG = fbBase + encGridPath + "%2F";
                        if (failedPrefixes.indexOf(failedG) === -1) failedPrefixes.push(failedG);
                        if (p.zoomUrl && String(p.zoomUrl).toLowerCase() !== "none" && p.zoomUrl !== p.gridUrl) {
                            var czFail = decodeURIComponent(String(p.zoomUrl)).trim().replace(/\\/g, '/').split('/').filter(Boolean).map(function (s) { return encodeURIComponent(s.trim()); }).join('%2F');
                            if (czFail) {
                                var failedZ = fbBase + czFail + "%2F";
                                if (failedPrefixes.indexOf(failedZ) === -1) failedPrefixes.push(failedZ);
                            }
                        }
                        // Offline / error — keep existing cache, log error
                        var existingCover = allCachedKeys.has(p.gridUrl);
                        if (existingCover) {
                            validImageKeys.add(p.gridUrl);
                            downloaded = true;
                        } else {
                            lastFailReason = lastFailReason || "Offline & no local cache";
                        }

                    } else if (folderFiles.length === 0) {
                        // Try alternate Ready Designs / Images folder if Sheet overwrote gridUrl without Ready Designs
                        var altGrid = /^Grid\/(?!Ready Designs\/)/i.test(cleanGrid) ? cleanGrid.replace(/^Grid\//i, 'Grid/Ready Designs/') : '';
                        if (altGrid) {
                            try {
                                var altPrefix = altGrid.split('/').map(function (s) { return encodeURIComponent(s); }).join('/') + '/';
                                var altListUrl = "https://firebasestorage.googleapis.com/v0/b/" + bucket + "/o?prefix=" + altPrefix + "&delimiter=/";
                                var altRes = await window.fetchWithRetry(altListUrl, { cache: 'no-store' }, 1);
                                if (altRes && altRes.ok) {
                                    var altData = await altRes.json();
                                    var altFiles = (altData.items || [])
                                        .map(function (item) { return item.name.substring(item.name.lastIndexOf('/') + 1); })
                                        .filter(function (f) { return /\.(webp|jpg|jpeg|png)$/i.test(f); });
                                    if (altFiles.length > 0) {
                                        cleanGrid = altGrid;
                                        encGridPath = cleanGrid.split('/').map(function (s) { return encodeURIComponent(s); }).join('%2F');
                                        listUrl = altListUrl;
                                        if (!window.dsFolderCache) window.dsFolderCache = {};
                                        window.dsFolderCache[altListUrl] = altData.items || [];
                                        dirtyFolderCache = true;
                                        folderFiles = altFiles;
                                    }
                                }
                            } catch (ae) { }
                        }
                    }
                    if (!listSuccess) {
                        // handled above
                    } else if (folderFiles.length === 0) {
                        // Firebase folder is confirmed EMPTY — mark emptyFolderMap so non-admins won't see a blank card
                        window.emptyFolderMap = window.emptyFolderMap || {};
                        if (!window.emptyFolderMap[p.gridUrl]) newlyReadyForUI++;
                        window.emptyFolderMap[p.gridUrl] = true;
                        if (window._idbReadyGridKeys) window._idbReadyGridKeys.delete(p.gridUrl);
                        lastFailReason = "Empty folder (no cover or ready design photos)";
                        if (typeof window.logAppError === 'function') window.logAppError('Sync Audit: Empty Folder', p.gridUrl + ' | ' + p.name);
                        console.log("[SYNC] Folder empty for", p.name);

                    } else {
                        if (p.gridUrl) validImageKeys.add(p.gridUrl);
                        // Sort files: 01.webp first, then 02, 03...
                        folderFiles.sort((a, b) =>
                            (parseInt(a.replace(/\D/g, '')) || 999) - (parseInt(b.replace(/\D/g, '')) || 999));

                        // Pick/keep random in-stock design for main grid display
                        var coverFile = (typeof window.pickMainProductDesignFile === 'function' ? window.pickMainProductDesignFile(p, folderFiles) : null) || folderFiles[0];
                        var coverUrl = fbBase + encGridPath + "%2F" + encodeURIComponent(coverFile) + "?alt=media";

                        var remoteItem = listData.items.find(it => it.name.endsWith("/" + coverFile));
                        var remoteTime = remoteItem && remoteItem.updated ? new Date(remoteItem.updated).getTime() : 0;
                        if (!window.dsCoverTimeCache) window.dsCoverTimeCache = JSON.parse(localStorage.getItem("dsCoverTimeCache") || "{}");

                        var encZoomPath = "";
                        if (p.zoomUrl && String(p.zoomUrl).toLowerCase() !== "none" && p.zoomUrl !== p.gridUrl) {
                            var cleanZoom = decodeURIComponent(String(p.zoomUrl)).trim().replace(/\\/g, '/').split('/').filter(Boolean).map(s => s.trim()).join('/');
                            encZoomPath = cleanZoom.split('/').map(s => encodeURIComponent(s)).join('%2F');
                        }

                        var isProductPacked = (p.totalStock === 0) || (p.stock && p.stock['FULLY_PACKED'] === 1);
                        var designKeys = {};
                        folderFiles.forEach(f => {
                            var gridKey = fbBase + encGridPath + "%2F" + encodeURIComponent(f) + "?alt=media";
                            designKeys[gridKey] = gridKey;
                            var fStock = (typeof window.getRobustStock === 'function') ? window.getRobustStock(p, f) : 999;
                            if (!isProductPacked && fStock > 0) {
                                validImageKeys.add(gridKey);
                                var gAlt = /\.webp\?alt=media/i.test(gridKey) ? gridKey.replace(/\.webp\?alt=media/i, '.jpg?alt=media') : (/\.jpg\?alt=media/i.test(gridKey) ? gridKey.replace(/\.jpg\?alt=media/i, '.webp?alt=media') : null);
                                if (gAlt) validImageKeys.add(gAlt);
                            }
                            if (encZoomPath) {
                                var zoomKey = fbBase + encZoomPath + "%2F" + encodeURIComponent(f) + "?alt=media";
                                designKeys[zoomKey] = zoomKey;
                                var zoomAlt = /\.webp\?alt=media/i.test(zoomKey) ? zoomKey.replace(/\.webp\?alt=media/i, '.jpg?alt=media') : (/\.jpg\?alt=media/i.test(zoomKey) ? zoomKey.replace(/\.jpg\?alt=media/i, '.webp?alt=media') : null);
                                if (zoomAlt) designKeys[zoomAlt] = zoomAlt;
                                if (!isProductPacked && fStock > 0 && hasCrmTeam) {
                                    validImageKeys.add(zoomKey);
                                    if (zoomAlt) validImageKeys.add(zoomAlt);
                                }
                            }
                        });

                        // ── 2. Cleanup: Delete from DB keys NOT in Firebase anymore (in-memory lookup) ──
                        var prefixesToClean = [fbBase + encGridPath + "%2F"];
                        if (encZoomPath) prefixesToClean.push(fbBase + encZoomPath + "%2F");

                        for (var prefix of prefixesToClean) {
                            for (var ck of allCachedKeys) {
                                if (ck.startsWith(prefix) && !designKeys[ck]) {
                                    await deleteImageFromDB(ck);
                                    allCachedKeys.delete(ck);
                                    console.log("[SYNC] Deleted stale cache:", ck);
                                }
                            }
                        }

                        // Save folder files for Phase 2 & audit ready design numbers vs Storage files
                        p._folderFiles = folderFiles;
                        readyDesignFiles = folderFiles.slice();
                        if (window.isSuperAdmin && readyDesignFiles.length > 0) {
                            var verifiedNames = Array.from(new Set(readyDesignFiles.map(function (f) {
                                return String(f).replace(/\.[^/.]+$/, '').trim();
                            }).filter(Boolean)));
                            p.storageDesigns = verifiedNames;
                            var liveProd = Array.isArray(window.allProducts) ? window.allProducts.find(function (ap) { return (p.docId && ap.docId === p.docId) || (p.id && ap.id === p.id); }) : null;
                            if (liveProd) liveProd.storageDesigns = verifiedNames;
                        }
                        if (!isProductPacked) {
                            var missingDesigns = window.findMissingDesignPhotos ? window.findMissingDesignPhotos(p, listData.items || []) : [];
                            if (missingDesigns.length > 0) {
                                missingDesignsForProduct = missingDesigns;
                                auditIssues.push("Missing photo(s): " + missingDesigns.join(', '));
                                if (typeof window.logAppError === 'function') window.logAppError('Sync Audit: Missing Design Photos', 'Missing: ' + missingDesigns.join(', ') + ' | ' + p.name);
                            } else if (Array.isArray(window.globalErrorLog) && p.name) {
                                var prevErrLen = window.globalErrorLog.length;
                                var suffixTag = ' | ' + String(p.name).trim().toLowerCase();
                                window.globalErrorLog = window.globalErrorLog.filter(function (le) {
                                    if (!le || String(le.src || '').indexOf('Sync Audit:') !== 0) return true;
                                    return !String(le.msg || '').toLowerCase().endsWith(suffixTag);
                                });
                                if (window.globalErrorLog.length !== prevErrLen) {
                                    setTimeout(function () { try { localStorage.setItem('dsGlobalErrors', JSON.stringify(window.globalErrorLog)); } catch (e) { } }, 0);
                                }
                            }
                        }

                        // ——— 3. Download the COVER file (GRID ONLY) —————————————————————————————————
                        var existingCover = allCachedKeys.has(p.gridUrl);
                        var cachedEntry = window.dsCoverTimeCache[p.gridUrl];
                        var cachedCoverFile = (typeof cachedEntry === 'object' && cachedEntry) ? cachedEntry.file : null;
                        var localTime = (typeof cachedEntry === 'object' && cachedEntry) ? (cachedEntry.time || 0) : (Number(cachedEntry) || 0);

                        var isSameCover = (cachedCoverFile && window.isSameDesign(cachedCoverFile, coverFile));

                        if (existingCover && isSameCover && localTime >= remoteTime) {
                            downloaded = true;
                        } else {
                            if (existingCover) {
                                console.log("[SYNC] Updating stale cover for", p.name, "from", cachedCoverFile, "to", coverFile);
                                await deleteImageFromDB(p.gridUrl);
                                allCachedKeys.delete(p.gridUrl);
                            }
                            try {
                                const ctrl2 = new AbortController();
                                const tid2 = setTimeout(() => ctrl2.abort(), 15000);
                                var coverRes = await window.fetchWithRetry(coverUrl, { signal: ctrl2.signal, cache: 'no-store' }, 2);
                                if (!coverRes.ok && coverRes.status === 404) {
                                    var coverAlt = /\.webp\?alt=media/i.test(coverUrl) ? coverUrl.replace(/\.webp\?alt=media/i, '.jpg?alt=media') : (/\.jpg\?alt=media/i.test(coverUrl) ? coverUrl.replace(/\.jpg\?alt=media/i, '.webp?alt=media') : null);
                                    if (coverAlt) coverRes = await window.fetchWithRetry(coverAlt, { signal: ctrl2.signal, cache: 'no-store' }, 1);
                                }
                                clearTimeout(tid2);

                                if (coverRes.ok) {
                                    var coverBlob = await coverRes.blob();
                                    if (coverBlob.size === 0) {
                                        lastFailReason = "Cover image is 0 bytes (corrupted)";
                                        if (typeof window.logAppError === 'function') window.logAppError('Sync Corrupt Image', coverFile + " | " + p.name);
                                        downloaded = false;
                                    } else {
                                        await saveImageToDB(p.gridUrl, coverBlob);
                                        allCachedKeys.add(p.gridUrl);
                                        if (!window.isLegacyCoverName(coverFile) && coverUrl !== p.gridUrl) {
                                            await saveImageToDB(coverUrl, coverBlob);
                                            allCachedKeys.add(coverUrl);
                                        }
                                        window.dsCoverTimeCache[p.gridUrl] = { file: coverFile, time: remoteTime };
                                        dirtyCoverTimeCache = true;
                                        downloaded = true;
                                    }
                                } else {
                                    lastFailReason = "Cover HTTP " + coverRes.status;
                                }
                            } catch (e) {
                                lastFailReason = "Cover fetch: " + (e.name === 'AbortError' ? 'Timeout (15s)' : e.message);
                            }
                        }

                        // ——— 4. Download remaining ready design GRID thumbnails fast in Phase 1 (Native APK or manual sync; Web/iOS loads designs on-demand to avoid IDB quota crashes) ————
                        var isNativePhase1 = Boolean(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
                        if (downloaded && (isNativePhase1 || !silent)) {
                            var innerBatchSize = 4;
                            var remainingFiles = readyDesignFiles;
                            for (var fIdx = 0; fIdx < remainingFiles.length; fIdx += innerBatchSize) {
                                var fBatch = remainingFiles.slice(fIdx, fIdx + innerBatchSize);
                                await Promise.all(fBatch.map(async (fname) => {
                                    var designGridKey = fbBase + encGridPath + "%2F" + encodeURIComponent(fname) + "?alt=media";
                                    var designGridAlt = /\.webp\?alt=media/i.test(designGridKey) ? designGridKey.replace(/\.webp\?alt=media/i, '.jpg?alt=media') : (/\.jpg\?alt=media/i.test(designGridKey) ? designGridKey.replace(/\.jpg\?alt=media/i, '.webp?alt=media') : null);
                                    var curDesignStock = (typeof window.getRobustStock === 'function') ? window.getRobustStock(p, fname, false) : 999;
                                    var zoomMainKey = encZoomPath ? (fbBase + encZoomPath + "%2F" + encodeURIComponent(fname) + "?alt=media") : null;
                                    var zoomAltKey = zoomMainKey ? (/\.webp\?alt=media/i.test(zoomMainKey) ? zoomMainKey.replace(/\.webp\?alt=media/i, '.jpg?alt=media') : (/\.jpg\?alt=media/i.test(zoomMainKey) ? zoomMainKey.replace(/\.jpg\?alt=media/i, '.webp?alt=media') : null)) : null;
                                    if (isProductPacked || curDesignStock <= 0) {
                                        if (allCachedKeys.has(designGridKey)) { await deleteImageFromDB(designGridKey); allCachedKeys.delete(designGridKey); }
                                        if (designGridAlt && allCachedKeys.has(designGridAlt)) { await deleteImageFromDB(designGridAlt); allCachedKeys.delete(designGridAlt); }
                                        if (encZoomPath) {
                                            if (allCachedKeys.has(zoomMainKey)) { await deleteImageFromDB(zoomMainKey); allCachedKeys.delete(zoomMainKey); }
                                            if (zoomAltKey && allCachedKeys.has(zoomAltKey)) { await deleteImageFromDB(zoomAltKey); allCachedKeys.delete(zoomAltKey); }
                                        }
                                        return;
                                    }
                                    // Skip Grid download if Grid OR Zoom for this design is already cached
                                    var targetSyncUrl = designGridKey;
                                    var existing = allCachedKeys.has(designGridKey) ||
                                        (designGridAlt && allCachedKeys.has(designGridAlt)) ||
                                        ((zoomMainKey && allCachedKeys.has(zoomMainKey)) || (zoomAltKey && allCachedKeys.has(zoomAltKey)));

                                    var remoteDesignItem = listData.items.find(it => it.name.endsWith("/" + fname));
                                    var remoteDesignTime = remoteDesignItem && remoteDesignItem.updated ? new Date(remoteDesignItem.updated).getTime() : 0;
                                    var localDesignTime = window.dsCoverTimeCache[targetSyncUrl] || 0;

                                    if (!existing || (allCachedKeys.has(targetSyncUrl) && localDesignTime > 0 && localDesignTime < remoteDesignTime)) {
                                        if (allCachedKeys.has(targetSyncUrl)) {
                                            await deleteImageFromDB(targetSyncUrl);
                                            allCachedKeys.delete(targetSyncUrl);
                                        }
                                        try {
                                            const ctrl3 = new AbortController();
                                            const tid3 = setTimeout(() => ctrl3.abort(), 8000);
                                            var usedSyncUrl = targetSyncUrl;
                                            var dRes = await window.fetchWithRetry(targetSyncUrl, { signal: ctrl3.signal, cache: 'no-store' }, 1);
                                            if (!dRes.ok && designGridAlt) {
                                                usedSyncUrl = designGridAlt;
                                                dRes = await window.fetchWithRetry(designGridAlt, { signal: ctrl3.signal, cache: 'no-store' }, 1);
                                            }
                                            clearTimeout(tid3);
                                            if (dRes.ok) {
                                                var dBlob = await dRes.blob();
                                                if (dBlob.size === 0) {
                                                    if (typeof window.logAppError === 'function') window.logAppError('Sync Corrupt Image', fname + " | " + p.name);
                                                } else {
                                                    await saveImageToDB(usedSyncUrl, dBlob);
                                                    allCachedKeys.add(usedSyncUrl);
                                                    window.dsCoverTimeCache[usedSyncUrl] = remoteDesignTime;
                                                    dirtyCoverTimeCache = true;
                                                }
                                            } else {
                                                auditIssues.push("Missing " + fname + " (HTTP " + dRes.status + ")");
                                                window.logAppError('AUDITOR: Sync Engine Failure', `Missing File: HTTP ${dRes.status} | ${fname} | ${p.name}`);
                                            }
                                        } catch (e) {
                                            console.warn("[SYNC] Fast grid design fetch failed:", fname, e.message);
                                        }
                                    }
                                }));
                            }
                        }
                    }
                } catch (productErr) {
                    if (p.gridUrl) {
                        var cgErr = decodeURIComponent(String(p.gridUrl)).trim().replace(/\\/g, '/').split('/').filter(Boolean).map(function (s) { return encodeURIComponent(s.trim()); }).join('%2F');
                        if (cgErr) failedPrefixes.push(fbBase + cgErr + "%2F");
                    }
                    lastFailReason = "Unexpected: " + productErr.message;
                    console.error("[SYNC] Error processing product:", p.name, productErr);
                }

                // ── 5. Track errors & audit issues PER PRODUCT ─────────
                if (downloaded && p.gridUrl) {
                    if (window.emptyFolderMap && window.emptyFolderMap[p.gridUrl]) {
                        delete window.emptyFolderMap[p.gridUrl];
                        newlyReadyForUI++;
                    }
                    if (window.brokenImagesMap && window.brokenImagesMap[p.gridUrl]) delete window.brokenImagesMap[p.gridUrl];
                    if (typeof window._markIdbGridReady === 'function') window._markIdbGridReady(p.gridUrl);
                    if (!hadLocalBefore) newlyReadyForUI++;
                } else if (!downloaded) {
                    failed++;
                    failedList.push({ name: p.name, path: p.gridUrl, reason: lastFailReason });
                    console.error("❌ SYNC FAILED:", p.name, "|", lastFailReason);
                }
                if (!downloaded || auditIssues.length > 0) {
                    var combinedErr = (!downloaded ? ("Sync Failed: " + lastFailReason) : "") + (auditIssues.length > 0 ? ((!downloaded ? " | " : "") + auditIssues.join("; ")) : "");
                    if (!window.syncReportResults) window.syncReportResults = [];
                    var syncErrKey = p.gridUrl;
                    var existing2 = window.syncReportResults.find(r => r._gridUrl === syncErrKey);
                    if (existing2) {
                        existing2.error = combinedErr;
                        existing2.status = 'error';
                        if (missingDesignsForProduct.length > 0) existing2.missingDesigns = missingDesignsForProduct.slice();
                        if (p.docId && !existing2.docId) existing2.docId = p.docId;
                    } else {
                        window.syncReportResults.push({
                            id: p.id || null, docId: p.docId || null, _gridUrl: syncErrKey,
                            name: p.name, sku: p.sku || '-',
                            error: combinedErr,
                            missingDesigns: missingDesignsForProduct.slice(),
                            imageCount: readyDesignFiles.length, status: 'error'
                        });
                    }
                }

                count++;
                window.catalogSyncProgress.count = count;
                window.catalogSyncProgress.percent = total > 0 ? Math.min(100, Math.round((count / total) * 100)) : 0;
                if (bootMsg) bootMsg.innerText = "Smart syncing " + count + " / " + total + "...";
                window.updateCatalogSyncStatusToast();
            }));

            if (dirtyFolderCache) {
                try { localStorage.setItem("dsFolderCache", JSON.stringify(window.dsFolderCache)); } catch (e) { }
                dirtyFolderCache = false;
            }
            if (dirtyCoverTimeCache) {
                try { localStorage.setItem("dsCoverTimeCache", JSON.stringify(window.dsCoverTimeCache)); } catch (e) { }
                dirtyCoverTimeCache = false;
            }

            // Yield the main thread to keep UI smooth
            await new Promise(resolve => setTimeout(resolve, 30));
        }
        if (dirtyFolderCache) {
            try { localStorage.setItem("dsFolderCache", JSON.stringify(window.dsFolderCache)); } catch (e) { }
        }
        if (dirtyCoverTimeCache) {
            try { localStorage.setItem("dsCoverTimeCache", JSON.stringify(window.dsCoverTimeCache)); } catch (e) { }
        }
        // Close boot screen and unlock UI before Phase 2 starts!
        if (bootScreen) bootScreen.style.display = 'none';
        window.isSyncing = false;
        window.catalogSyncProgress.running = false;
        window.catalogSyncProgress.count = total;
        window.catalogSyncProgress.percent = 100;
        window.catalogSyncProgress.completedAt = Date.now();
        window.finishCatalogSyncStatusToast(total);
        if (syncIcon) syncIcon.classList.remove('fa-spin');
        if (newlyReadyForUI > 0 && typeof window.applyFilter === 'function') {
            window.applyFilter(true);
        }

        // Safe global orphan & Zoom cleanup (only when device stayed online; skips failed folders, never touches metadata keys)
        if (!abortedOffline && productsToSync.length > 0 && validImageKeys.size > 0) {
            try {
                for (var orphanKey of allCachedKeys) {
                    if (typeof orphanKey !== 'string') continue;
                    var isMediaKey = orphanKey.startsWith('https://firebasestorage.googleapis.com/') || orphanKey.startsWith('Grid/') || orphanKey.startsWith('Zoom/');
                    if (!isMediaKey || validImageKeys.has(orphanKey)) continue;
                    var isFailedFolderKey = failedPrefixes.some(function (fp) { return orphanKey.startsWith(fp); });
                    if (!isFailedFolderKey) {
                        await deleteImageFromDB(orphanKey);
                        allCachedKeys.delete(orphanKey);
                    }
                }
            } catch (orphanErr) { }
        }

        // Async prune of stale temporary share JPEGs & PDFs in native CACHE
        if (typeof window.pruneNativeShareCache === 'function') {
            window.pruneNativeShareCache();
        }

        // 🚀 PHASE 2: NON-BLOCKING BACKGROUND ZOOM SYNC (Admin / Staff Teams only, online only)
        if (!abortedOffline && (typeof navigator === 'undefined' || navigator.onLine !== false) && window.hasCRMAccess && window.hasCRMAccess()) {
            (async function () {
                window.isHDSyncing = true;
                window.hdSyncProgress = {
                    running: true,
                    count: 0,
                    total: total,
                    percent: 0,
                    completedAt: 0
                };

                var zCount = 0;
                var zBatchSize = 3;

                // 🚀 MASSIVE OPTIMIZATION: Fetch ALL cached keys instantly into memory to prevent IDB transaction starvation
                var allCachedKeys = new Set(await listAllDBKeys());

                for (var i = 0; i < productsToSync.length; i += zBatchSize) {
                    if (typeof navigator !== 'undefined' && navigator.onLine === false) break;
                    var batch = productsToSync.slice(i, i + zBatchSize);
                    await Promise.all(batch.map(async (p) => {
                        if (!p._folderFiles || p._folderFiles.length === 0) return;
                        if (!p.zoomUrl || String(p.zoomUrl).toLowerCase() === "none" || p.zoomUrl === p.gridUrl) return;

                        var cleanZoom = decodeURIComponent(String(p.zoomUrl)).trim().replace(/\\/g, '/').split('/').filter(Boolean).map(s => s.trim()).join('/');
                        var encZoomPath = cleanZoom.split('/').map(s => encodeURIComponent(s)).join('%2F');

                        var sortedFiles = Array.from(p._folderFiles).sort((a, b) => {
                            return (parseInt(a.replace(/\D/g, '')) || 999) - (parseInt(b.replace(/\D/g, '')) || 999);
                        });

                        var consecutiveFails = 0;
                        async function handleZoomImage(fname, index) {
                            while (window.isSharing || document.getElementById('detailPanel')?.classList.contains('open')) {
                                await new Promise(r => setTimeout(r, 500));
                            }
                            return new Promise(async (resolve) => {
                                var timeoutId = setTimeout(() => resolve(), 15000); // 15s hard timeout per file
                                try {
                                    var isCover = false;
                                    var curStock = window.getRobustStock(p, fname, isCover);
                                    var zoomImgUrl = fbBase + encZoomPath + "%2F" + encodeURIComponent(fname) + "?alt=media";
                                    var zoomAltUrl = /\.webp\?alt=media/i.test(zoomImgUrl) ? zoomImgUrl.replace(/\.webp\?alt=media/i, '.jpg?alt=media') : (/\.jpg\?alt=media/i.test(zoomImgUrl) ? zoomImgUrl.replace(/\.jpg\?alt=media/i, '.webp?alt=media') : null);

                                    // O(1) Instant memory check! Fixes offline detail image load starvation.
                                    var existing = allCachedKeys.has(zoomImgUrl) || (zoomAltUrl && allCachedKeys.has(zoomAltUrl));

                                    if (curStock > 0) {
                                        if (existing) { resolve(); return; }
                                        const ctrlZ = new AbortController();
                                        const tidZ = setTimeout(() => ctrlZ.abort(), 12000); // 12s abort
                                        try {
                                            var savedZoomUrl = zoomImgUrl;
                                            var zRes = await window.fetchWithRetry(zoomImgUrl, { signal: ctrlZ.signal, cache: 'no-store' }, 1);
                                            if (!zRes.ok && zRes.status === 404 && zoomAltUrl) {
                                                savedZoomUrl = zoomAltUrl;
                                                zRes = await window.fetchWithRetry(zoomAltUrl, { signal: ctrlZ.signal, cache: 'no-store' }, 1);
                                            }
                                            if (zRes.ok) {
                                                var zBlob = await zRes.blob();
                                                if (zBlob.size > 0) {
                                                    await saveImageToDB(savedZoomUrl, zBlob);
                                                    allCachedKeys.add(savedZoomUrl); // update memory
                                                    consecutiveFails = 0; // reset on success
                                                }
                                            }
                                        } finally {
                                            clearTimeout(tidZ);
                                        }
                                    } else {
                                        if (allCachedKeys.has(zoomImgUrl)) {
                                            await deleteImageFromDB(zoomImgUrl);
                                            allCachedKeys.delete(zoomImgUrl);
                                        }
                                        if (zoomAltUrl && allCachedKeys.has(zoomAltUrl)) {
                                            await deleteImageFromDB(zoomAltUrl);
                                            allCachedKeys.delete(zoomAltUrl);
                                        }
                                    }
                                } catch (e) {
                                    consecutiveFails++;
                                    console.warn("Phase 2 Error:", fname, e.message);
                                } finally {
                                    clearTimeout(timeoutId);
                                    resolve();
                                }
                            });
                        }

                        for (var iFile = 0; iFile < sortedFiles.length; iFile++) {
                            if (consecutiveFails >= 2) {
                                console.warn("Skipping remaining HD images for product due to network stalls.");
                                break;
                            }
                            await handleZoomImage(sortedFiles[iFile], iFile);
                        }
                        zCount++;
                        window.hdSyncProgress.count = zCount;
                        window.hdSyncProgress.percent = total > 0 ? Math.min(100, Math.round((zCount / total) * 100)) : 0;
                        window.updateHDSyncStatusToast();
                    }));

                    await new Promise(resolve => setTimeout(resolve, 50));
                }

                window.isHDSyncing = false;
                window.hdSyncProgress.running = false;
                window.hdSyncProgress.count = total;
                window.hdSyncProgress.percent = 100;
                window.hdSyncProgress.completedAt = Date.now();
                window.finishHDSyncStatusToast(total);
            })();
        }

        if (silent) {
            // Background sync update: only refresh UI in-place without flashing existing cards
            if (typeof window.applyFilter === 'function') window.applyFilter(true);
            else renderProductGrid(displayList);
            return;
        }

        if (failed > 0) {
            var elSum = document.getElementById('syncReportSummary');
            var elDet = document.getElementById('syncReportDetails');
            if (elSum && elDet) {
                elSum.innerText = "Sync done: " + (total - failed) + " OK, " + failed + " failed.";
                elSum.style.color = "var(--myntra-pink)";
                var html = "";
                failedList.forEach(f => {
                    html += `<div style="margin-bottom: 8px; border-bottom: 1px solid #f0f0f0; padding-bottom: 8px;">
                                <span style="font-weight: bold;">${f.name}</span><br>
                                <span style="color: red;">Error: ${f.reason}</span>
                             </div>`;
                });
                elDet.innerHTML = html;
                openModal('syncResultsModal');
            } else {
                alert("Sync done. " + failed + " failed. (UI missing)");
            }
        } else {
            var elSum = document.getElementById('syncReportSummary');
            var elDet = document.getElementById('syncReportDetails');
            if (elSum && elDet) {
                elSum.innerText = "✅ Sync complete!";
                elSum.style.color = "#25D366";
                elDet.innerHTML = "<div style='text-align:center; padding: 20px;'>All " + total + " products synced successfully!</div>";
                openModal('syncResultsModal');
            } else {
                alert("✅ Sync complete! All " + total + " products synced.");
            }
        }

        initApp();

    } catch (err) {
        window.isSyncing = false;
        window.isHDSyncing = false;
        if (window.hdSyncProgress) window.hdSyncProgress.running = false;
        if (syncIcon) syncIcon.classList.remove('fa-spin');
        if (bootScreen) bootScreen.style.display = 'none';
        var sErrMsg = String(err && err.message ? err.message : err || '');
        var isOfflineCatch = (typeof navigator !== 'undefined' && navigator.onLine === false) || /offline|Failed to fetch|NetworkError|Load failed/i.test(sErrMsg);
        if (!silent) {
            alert(isOfflineCatch ? "Offline Mode: Showing saved catalog. Connect to the internet to sync updates." : ("Sync error: " + sErrMsg));
        }
        initApp();
    }
}

window.getShareFormatPref = function () {
    var pref = 'images';
    try {
        var saved = localStorage.getItem('ds_share_format_pref');
        if (saved === 'pdf' || saved === 'images') pref = saved;
    } catch (e) { }
    return pref;
};

window.syncShareModalUI = function () {
    var isDetailOpen = Boolean(document.getElementById('detailPanel') && document.getElementById('detailPanel').classList.contains('open'));
    var shareLinkBtn = document.getElementById('shareLinkActionBtn');
    if (shareLinkBtn) {
        shareLinkBtn.style.display = isDetailOpen ? 'block' : 'none';
    }
    var label = document.getElementById('shareMainWaLabel');
    if (label) {
        label.textContent = 'WhatsApp';
    }
};

window.setShareFormatPref = function (mode) {
    var clean = (mode === 'pdf') ? 'pdf' : 'images';
    try { localStorage.setItem('ds_share_format_pref', clean); } catch (e) { }
    window.syncShareModalUI();
};

window.toggle11zaShareMode = function () {
    if (!window.isSuperAdmin) return;
    window._use11zaShare = !Boolean(window._use11zaShare);
    window.syncShareModalUI();
};

window.triggerMergedShare = function () {
    var fmt = window.getShareFormatPref();
    var use11za = Boolean(window.isSuperAdmin && window._use11zaShare);
    var action = use11za ? '11za' : (fmt === 'images' ? 'images' : 'wa');
    if (typeof window.triggerShare === 'function') {
        window.triggerShare(action, { mediaMode: fmt, via11za: use11za, fromShareModal: true });
    }
};

function openModal(id) {
    cameFromDetail = false;
    if (id === 'shareModal') {
        if (typeof window.syncAdminUI === 'function') window.syncAdminUI();
        if (typeof window.syncShareModalUI === 'function') window.syncShareModalUI();
    }
    var m = document.getElementById(id);
    if (m) { m.style.display = 'flex'; pushHistoryState(id); }
}
function closeModals(fromHistory) {
    document.querySelectorAll('.action-modal').forEach(m => m.style.display = 'none');

    // Completely destroy IG embeds to stop any audio playing
    var igLinksList = document.getElementById('igLinksList');
    if (igLinksList) igLinksList.innerHTML = '';
    if (window.currentIgObserver) {
        window.currentIgObserver.disconnect();
        window.currentIgObserver = null;
    }

    if (!fromHistory) history.back();
}

function pushHistoryState(modal) {
    history.pushState({ modal: modal }, '', '#' + modal);
    updateAndroidBackState();
}

function showDevLog(msg, isErr) {
    var d = document.createElement('div');
    d.style.position = 'fixed'; d.style.top = '70px'; d.style.left = '10px'; d.style.right = '10px';
    d.style.background = isErr ? '#c62828' : '#2e7d32'; d.style.color = '#fff';
    d.style.padding = '12px'; d.style.borderRadius = '8px'; d.style.zIndex = '999999';
    d.style.boxShadow = '0 4px 6px rgba(0,0,0,0.3)'; d.style.fontSize = '14px';
    d.innerText = msg;
    document.body.appendChild(d);
    setTimeout(() => d.remove(), 7000);
}

function saveProductEdit(p, forceTierRecalc, silentHeal) {
    if (!window.isSuperAdmin || (!silentHeal && !window.isAdminMode)) {
        return;
    }
    try {
        if (p && p.docId) {
            if (!silentHeal) showDevLog("Syncing Page: " + p.name + " -> Rate: " + p.price + " Pack: " + p.packing, false);

            var prevB2b = Number(p.b2bPrice) || 0;
            var prevSuperB2b = Number(p.superB2bPrice) || 0;
            var staleB2b = (p.price > 0 && prevB2b > 0 && (prevB2b < p.price * 0.45 || prevB2b > p.price));
            var staleSuperB2b = (p.price > 0 && prevSuperB2b > 0 && (prevSuperB2b < p.price * 0.40 || prevSuperB2b > p.price));
            var shouldCalcTier = Boolean(forceTierRecalc === true || !prevB2b || !prevSuperB2b || staleB2b || staleSuperB2b);
            if (forceTierRecalc !== 'directTier' && shouldCalcTier && p.price > 0 && typeof window.calcCategoryTierPrices === 'function') {
                var est = window.calcCategoryTierPrices(p.cat, p.price, p.id);
                if (est.b2bPrice > 0 && (forceTierRecalc === true || !prevB2b || staleB2b)) p.b2bPrice = est.b2bPrice;
                if (est.superB2bPrice > 0 && (forceTierRecalc === true || !prevSuperB2b || staleSuperB2b)) p.superB2bPrice = est.superB2bPrice;
            }
            var sentB2b = Number(p.b2bPrice) || 0;
            var sentSuperB2b = Number(p.superB2bPrice) || 0;
            try { localStorage.setItem("dsOfflineProducts", JSON.stringify(window.allProducts || [])); } catch (e) { }

            var fbUpdateUrlPrice = "https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/Products/" + encodeURIComponent(p.docId) + "?updateMask.fieldPaths=price&updateMask.fieldPaths=b2bPrice&updateMask.fieldPaths=superB2bPrice";
            window.fetchWithRetry(fbUpdateUrlPrice, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    fields: {
                        price: { doubleValue: Number(p.price) || 0 },
                        b2bPrice: { doubleValue: sentB2b },
                        superB2bPrice: { doubleValue: sentSuperB2b }
                    }
                })
            }, 1).then(async res => {
                if (!silentHeal) {
                    if (res.ok) showDevLog("✅ Firebase Price Updated: " + p.name, false);
                    else {
                        var errT = await res.text().catch(() => '');
                        showDevLog("❌ FB Err " + res.status + " - No Admin Perms for Price?", true);
                        if (typeof window.logAppError === 'function') window.logAppError('Product Edit Save Error', 'Price HTTP ' + res.status + ' | ' + p.name + ' (' + p.docId + ') | ' + errT.slice(0, 140));
                    }
                }
            }).catch(err => { if (!silentHeal) { showDevLog("FB Net Err: " + err.message, true); if (typeof window.logAppError === 'function') window.logAppError('Product Edit Save Error', 'Price Net: ' + err.message + ' | ' + p.name); } });

            if (!silentHeal) {
                var fbUpdateUrlPacking = "https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/Products/" + encodeURIComponent(p.docId) + "?updateMask.fieldPaths=packing";
                window.fetchWithRetry(fbUpdateUrlPacking, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ fields: { packing: { stringValue: p.packing } } })
                }, 1).then(async res => {
                    if (res.ok) showDevLog("✅ Firebase Packing Updated: " + p.name, false);
                    else {
                        var errP = await res.text().catch(() => '');
                        showDevLog("❌ FB Err " + res.status + " - No Perms for Packing?", true);
                        if (typeof window.logAppError === 'function') window.logAppError('Product Edit Save Error', 'Packing HTTP ' + res.status + ' | ' + p.name + ' (' + p.docId + ') | ' + errP.slice(0, 140));
                    }
                }).catch(err => { showDevLog("FB Net Err: " + err.message, true); if (typeof window.logAppError === 'function') window.logAppError('Product Edit Save Error', 'Packing Net: ' + err.message + ' | ' + p.name); });
            }

            if (window.DS_APP_SCRIPT_URL) {
                fetch(window.DS_APP_SCRIPT_URL, {
                    method: 'POST',
                    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                    body: JSON.stringify({
                        action: 'updateProductDetails',
                        productName: p.name,
                        price: p.price,
                        b2bPrice: sentB2b,
                        superB2bPrice: sentSuperB2b,
                        packing: p.packing,
                        section: p.section || 'sarees'
                    })
                }).then(r => r.json())
                    .then(data => {
                        if (!data.success) {
                            var sheetErrMsg = data.msg || data.error || 'Unknown';
                            if (!silentHeal) showDevLog("❌ Excel Err: " + sheetErrMsg, true);
                            if (typeof window.logAppError === 'function') window.logAppError('Product Edit Sheet Error', sheetErrMsg + ' | ' + p.name);
                            if (/not found/i.test(sheetErrMsg)) {
                                if (typeof window.logAppError === 'function') window.logAppError('Product Edit Sheet Fallback', 'createProduct triggered for ' + p.name);
                                fetch(window.DS_APP_SCRIPT_URL, {
                                    method: 'POST',
                                    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                                    body: JSON.stringify({
                                        action: 'createProduct',
                                        docId: p.docId || '',
                                        section: p.section || 'sarees',
                                        category: p.cat || '',
                                        name: p.name,
                                        price: p.price,
                                        b2bPrice: sentB2b,
                                        superB2bPrice: sentSuperB2b,
                                        packing: p.packing,
                                        mult: p.mult || 1,
                                        sku: p.sku || '',
                                        gridUrl: p.gridUrl || '',
                                        zoomUrl: p.zoomUrl || ''
                                    })
                                }).then(function (cr) { return cr.text(); }).then(function (ct) {
                                    try { var cj = JSON.parse(ct || '{}'); if (cj && cj.success === false && typeof window.logAppError === 'function') window.logAppError('Product Edit Sheet Fallback Error', (cj.msg || ct.slice(0, 140)) + ' | ' + p.name); } catch (ce) { }
                                }).catch(function (ce) { if (typeof window.logAppError === 'function') window.logAppError('Product Edit Sheet Fallback Error', (ce && ce.message ? ce.message : String(ce)) + ' | ' + p.name); });
                            }
                        } else {
                            if (!silentHeal) showDevLog("✅ Excel Updated: " + p.name, false);
                            if (forceTierRecalc !== 'directTier') {
                                var retB2b = Number(data.b2bPrice) || 0;
                                var retSb2b = Number(data.superB2bPrice) || 0;
                                var retB2bStale = (p.price > 0 && retB2b > 0 && (retB2b < p.price * 0.45 || retB2b > p.price));
                                var retSb2bStale = (p.price > 0 && retSb2b > 0 && (retSb2b < p.price * 0.40 || retSb2b > p.price));
                                if (retB2b > 0 && !retB2bStale && (!shouldCalcTier || retB2b !== prevB2b)) p.b2bPrice = retB2b;
                                if (retSb2b > 0 && !retSb2bStale && (!shouldCalcTier || retSb2b !== prevSuperB2b)) p.superB2bPrice = retSb2b;
                            }
                        }
                        if (p.docId && (p.b2bPrice || p.superB2bPrice)) {
                            var fbTierPatch = "https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/Products/" + p.docId + "?updateMask.fieldPaths=b2bPrice&updateMask.fieldPaths=superB2bPrice";
                            window.fetchWithRetry(fbTierPatch, {
                                method: 'PATCH',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({
                                    fields: {
                                        b2bPrice: { doubleValue: Number(p.b2bPrice) || 0 },
                                        superB2bPrice: { doubleValue: Number(p.superB2bPrice) || 0 }
                                    }
                                })
                            }, 1).then(async function (tr) {
                                if (tr && !tr.ok && typeof window.logAppError === 'function') {
                                    var tb = await tr.text().catch(function () { return ''; });
                                    window.logAppError('Product Edit Tier Sync Error', 'HTTP ' + tr.status + ' | ' + p.name + ' | ' + tb.slice(0, 140));
                                }
                            }).catch(function (te) {
                                if (typeof window.logAppError === 'function') window.logAppError('Product Edit Tier Sync Error', (te && te.message ? te.message : String(te)) + ' | ' + p.name);
                            });
                        }
                        try { localStorage.setItem("dsOfflineProducts", JSON.stringify(window.allProducts || [])); } catch (e) { }
                        refreshCardUI(p.id);
                    }).catch(e => {
                        if (!silentHeal) showDevLog("Excel Net Err: " + e.message, true);
                        if (typeof window.logAppError === 'function') window.logAppError('Product Edit Sheet Net Error', (e && e.message ? e.message : String(e)) + ' | ' + p.name);
                    });
            } else {
                if (!silentHeal) showDevLog("❌ DS_APP_SCRIPT_URL is missing!", true);
            }
        } else {
            if (!silentHeal) showDevLog("❌ p or docId missing for " + (p ? p.name : "unknown"), true);
            if (typeof window.logAppError === 'function') window.logAppError('Product Edit Save Error', 'Missing p or docId for ' + (p ? p.name : 'unknown'));
        }
    } catch (e) {
        console.error("Error saving product edit:", e);
        if (typeof window.logAppError === 'function') window.logAppError('Product Edit Crash', (e && e.message ? e.message : String(e)) + ' | ' + (p ? p.name : 'unknown'));
    }
}

function setupEditableFields() {
    var priceBot = document.getElementById('dtPriceBot');
    var packBot = document.getElementById('dtPackBot');

    if (priceBot) {
        priceBot.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') {
                e.preventDefault();
                priceBot.blur();
            }
        });
        priceBot.addEventListener('blur', function () {
            if (!(window.isSuperAdmin && window.isAdminMode)) return;
            if (!curProduct) return;
            var val = parseFloat(priceBot.innerText.replace(/[^0-9.]/g, '').trim());
            if (!isNaN(val) && val >= 0) {
                var curTier = window.activePricingTier || 'retail';
                if (curTier === 'b2b') {
                    var changedB2b = (Number(curProduct.b2bPrice) || 0) !== val;
                    curProduct.b2bPrice = val;
                    if (changedB2b) saveProductEdit(curProduct, 'directTier');
                } else if (curTier === 'super_b2b') {
                    var changedSb2b = (Number(curProduct.superB2bPrice) || 0) !== val;
                    curProduct.superB2bPrice = val;
                    if (changedSb2b) saveProductEdit(curProduct, 'directTier');
                } else {
                    var rateChanged = (Number(curProduct.price) || 0) !== val;
                    var hasStaleOrMissingTier = (val > 0 && (!curProduct.b2bPrice || !curProduct.superB2bPrice ||
                        curProduct.b2bPrice < val * 0.45 || curProduct.b2bPrice > val ||
                        curProduct.superB2bPrice < val * 0.40 || curProduct.superB2bPrice > val));
                    curProduct.price = val;
                    if (rateChanged || hasStaleOrMissingTier) saveProductEdit(curProduct, rateChanged);
                }
                priceBot.innerText = (window.getProductEffectivePrice ? window.getProductEffectivePrice(curProduct) : curProduct.price) || 0;
                refreshCardUI(curProduct.id);
            } else {
                priceBot.innerText = (window.getProductEffectivePrice ? window.getProductEffectivePrice(curProduct) : curProduct.price) || 0;
            }
        });
    }

    if (packBot) {
        packBot.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') {
                e.preventDefault();
                packBot.blur();
            }
        });
        packBot.addEventListener('blur', function () {
            if (!(window.isSuperAdmin && window.isAdminMode)) return;
            if (!curProduct) return;
            var val = packBot.innerText.trim();
            if (val !== "") {
                var packChanged = val !== String(curProduct.packing || '');
                curProduct.packing = val;
                packBot.innerText = val;
                if (packChanged) saveProductEdit(curProduct);
                refreshCardUI(curProduct.id);
            } else {
                packBot.innerText = curProduct.packing || "-";
            }
        });
    }
}

function updateBottomQtyFromActiveDesign() {
    if (!curProduct) return;

    var dKey = curProduct.id + '_DIRECT';
    var qty = cart[dKey] ? cart[dKey].qty : 0;

    var dtQtyInput = document.getElementById('dtQtyDirect');
    if (dtQtyInput) {
        dtQtyInput.value = qty;
    }

    var btnMinus = document.getElementById('dtQtyBotMinus');
    var btnPlus = document.getElementById('dtQtyBotPlus');

    if (btnMinus) {
        btnMinus.onclick = function () {
            changeQty(curProduct.id, 'DIRECT', -1);
        };
    }
    if (btnPlus) {
        btnPlus.onclick = function () {
            changeQty(curProduct.id, 'DIRECT', 1);
        };
    }
}

var backButtonPressedOnce = false;
var backButtonTimer = null;

function handleHardwareBack() {
    // 1. If Bill Invoice modal is open, close it
    var billM = document.getElementById('billDetailModal');
    if (billM && billM.style.display === 'flex') {
        if (typeof window.closeBillModal === 'function') window.closeBillModal();
        else billM.style.display = 'none';
        return;
    }

    // 2. If unified ERP/CRM Workspace (or legacy reports/directory modal) is open
    var wsM = document.getElementById('customerWorkspaceModal');
    if (wsM && wsM.style.display === 'flex') {
        if (typeof window.closeCustomerReportsModal === 'function') {
            window.closeCustomerReportsModal();
        } else {
            wsM.style.display = 'none';
        }
        return;
    }
    var repM = document.getElementById('customerDetailReportsModal');
    if (repM && repM.style.display === 'flex') {
        if (typeof window.closeCustomerReportsModal === 'function') {
            window.closeCustomerReportsModal();
        } else {
            repM.style.display = 'none';
        }
        return;
    }

    // 2b. If WhatsApp Cloud Inbox is open, return to chat list from thread or close modal
    if (typeof window.handleWhatsAppInboxBack === 'function' && window.handleWhatsAppInboxBack()) {
        return;
    }

    // 3. If legacy Customer Directory / CRM Hub modal is open, close it
    var crmM = document.getElementById('customerDirectoryModal');
    if (crmM && crmM.style.display === 'flex') {
        crmM.style.display = 'none';
        return;
    }

    // 4. If Full Screen Image modal is open
    var fsModal = document.getElementById('fsModal');
    if (fsModal && fsModal.style.display === 'flex') {
        fsModal.style.display = 'none';
        return;
    }

    // 5. If Cart Panel is open
    var cartPanel = document.getElementById('cartPanel');
    if (cartPanel && cartPanel.classList.contains('open')) {
        if (typeof closeCart === 'function') closeCart(true);
        else cartPanel.classList.remove('open');
        return;
    }

    // 6. If Detail Panel is open
    var detailPanel = document.getElementById('detailPanel');
    if (detailPanel && detailPanel.classList.contains('open')) {
        if (typeof closeDetail === 'function') closeDetail(true);
        else detailPanel.classList.remove('open');
        return;
    }

    // 7. Check if returning from "Take Order" to Customer Report
    var retParty = window._returnToReportPartyCode || localStorage.getItem('ds_return_to_report_party');
    if (retParty) {
        window._returnToReportPartyCode = null;
        try { localStorage.removeItem('ds_return_to_report_party'); } catch (e) { }
        if (typeof window.openCustomerReportsModal === 'function') {
            window.openCustomerReportsModal(retParty, false);
            return;
        }
    }

    // 8. Any other visible modal
    var openActionModals = Array.from(document.querySelectorAll('.action-modal')).filter(m => m.style.display === 'flex');
    if (openActionModals.length > 0) {
        openActionModals[openActionModals.length - 1].style.display = 'none';
        return;
    }

    // We are on the main home screen
    if (backButtonPressedOnce) {
        if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App) {
            window.Capacitor.Plugins.App.minimizeApp();
        }
    } else {
        backButtonPressedOnce = true;

        // Show disappearing toast message
        var toastId = 'exitToast_' + Date.now();
        var toastHtml = `<div id="${toastId}" style="position:fixed; bottom:80px; left:50%; transform:translateX(-50%); background:rgba(40,40,40,0.95); color:#fff; padding:12px 24px; border-radius:30px; font-size:14px; box-shadow:0 4px 15px rgba(0,0,0,0.4); z-index:999999; text-align:center; transition: opacity 0.3s; pointer-events:none;">Press back again to exit</div>`;
        document.body.insertAdjacentHTML('beforeend', toastHtml);

        if (backButtonTimer) clearTimeout(backButtonTimer);
        backButtonTimer = setTimeout(() => {
            backButtonPressedOnce = false;
            var t = document.getElementById(toastId);
            if (t) {
                t.style.opacity = '0';
                setTimeout(() => t.remove(), 300);
            }
        }, 2000);
    }
}

// 📱 Listen to hybrid app native backbutton event to prevent app minimization and handle stack back transition
if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App) {
    window.Capacitor.Plugins.App.addListener('backButton', ({ canGoBack }) => {
        handleHardwareBack();
    });
    window.Capacitor.Plugins.App.addListener('appUrlOpen', function (data) {
        try {
            if (!data || !data.url) return;
            var uDeep = (typeof window.extractDeepLinkParams === 'function')
                ? window.extractDeepLinkParams(data.url)
                : { pid: '', list: '', favids: '', wak: '', design: '' };
            var uPid = uDeep.pid;
            var uWak = uDeep.wak;
            if (uDeep.design) window._pendingDeepLinkDesign = uDeep.design;
            if (uPid && uWak && typeof window._triggerWaLinkClick === 'function') {
                window._triggerWaLinkClick(uPid, uWak);
            }
            if (uPid && typeof openDetail === 'function') openDetail(uPid);
            else if ((uDeep.list || uDeep.favids) && typeof window.handleSharedFavListUrl === 'function') {
                var normListUrl = data.url.includes('?') ? data.url : ('https://durga-sarees.web.app/?list=' + encodeURIComponent(uDeep.list));
                window.handleSharedFavListUrl(normListUrl);
            }
        } catch (e) { }
    });
} else {
    document.addEventListener("backbutton", function (e) {
        e.preventDefault();
        handleHardwareBack();
    }, false);
}

// ====================================
// 🔎 SEARCH, SORT, FILTER & FAVORITES ENGINE
// ====================================
var showOnlyFavs = false;

window.doSearch = function (val) {
    var srch = document.getElementById('srch');
    if (srch) srch.value = val;
    applyFilter();

    var detailPanel = document.getElementById('detailPanel');
    var gridWrapper = document.getElementById('gridWrapper');
    var slBody = detailPanel ? detailPanel.querySelector('.sl-body') : null;
    var dtSearchInput = document.getElementById('dtSearchInput');

    if (detailPanel && detailPanel.classList.contains('open') && dtSearchInput && dtSearchInput.style.display !== 'none' && val.trim() !== '') {
        if (slBody) slBody.style.display = 'none';
        if (gridWrapper.parentNode !== detailPanel) {
            detailPanel.insertBefore(gridWrapper, document.getElementById('detailBottomRow'));
            gridWrapper.style.flex = "1";
            gridWrapper.style.overflowY = "auto";
            gridWrapper.style.paddingBottom = "100px";
        }
    } else {
        if (slBody) slBody.style.display = 'block';
        if (gridWrapper && gridWrapper.parentNode !== document.getElementById('appBody')) {
            document.getElementById('appBody').appendChild(gridWrapper);
            gridWrapper.style.flex = "";
            gridWrapper.style.overflowY = "";
            gridWrapper.style.paddingBottom = "";
        }
    }
};

window.renderHorizontalCategories = function () {
    var stripEl = document.getElementById('horizontalCategoryStrip');
    if (!stripEl) return;

    var curSec = window.activeSection || 'sarees';
    var cats = {};

    allProducts.forEach(p => {
        if ((curSec === 'all' || (p.section || 'sarees') === curSec) && p.cat) {
            if (!cats[p.cat]) {
                cats[p.cat] = p;
            } else if (!(cats[p.cat].totalStock > 0) && (p.totalStock > 0)) {
                cats[p.cat] = p;
            } else if (!cats[p.cat].latestImageAddedAt && p.latestImageAddedAt) {
                cats[p.cat] = p;
            }
        }
    });

    if (curSec === 'all') {
        (window.appSections || []).forEach(s => {
            if (Array.isArray(s.categories)) {
                s.categories.forEach(c => {
                    if (c && !cats[c]) cats[c] = null;
                });
            }
        });
    } else {
        var secDef = (window.appSections || []).find(s => s.id === curSec);
        if (secDef && Array.isArray(secDef.categories)) {
            secDef.categories.forEach(c => {
                if (c && !cats[c]) cats[c] = null;
            });
        }
    }

    var sortedCats = Object.keys(cats).sort();
    var html = '';

    sortedCats.forEach(cat => {
        var activeClass = activeCategories.includes(cat) ? 'active' : '';
        var p = cats[cat];
        var imgId = 'cat-circle-img-' + encodeURIComponent(cat).replace(/[^a-zA-Z0-9]/g, '');

        html += `
        <div class="cat-circle-item ${activeClass}" onclick="toggleCategoryFilter(null, '${esc(cat)}')">
            <div class="cat-circle-img-wrap">
                <img id="${imgId}" crossorigin="anonymous" onload="if(window.autoCropImage) window.autoCropImage(this)" src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=" alt="${esc(cat)}">
            </div>
            <div class="cat-circle-label">${esc(cat)}</div>
        </div>`;

        // Schedule image render
        setTimeout(() => {
            var el = document.getElementById(imgId);
            if (el && p && window.renderWebpFromFolder) {
                var catImgFile = (window.getMainPageViewedFile ? window.getMainPageViewedFile(p) : null) || (window.pickMainProductDesignFile ? window.pickMainProductDesignFile(p) : null);
                window.renderWebpFromFolder(el, p.gridUrl, null, catImgFile || null);
            }
        }, 10);
    });

    stripEl.innerHTML = html;
};

window.populateCategories = function () {
    var catListEl = document.getElementById('categoryList');
    if (!catListEl) return;

    var curSec = window.activeSection || 'sarees';
    var cats = {};
    allProducts.forEach(p => {
        if ((curSec === 'all' || (p.section || 'sarees') === curSec) && p.cat) cats[p.cat] = true;
    });

    if (curSec === 'all') {
        (window.appSections || []).forEach(s => {
            if (Array.isArray(s.categories)) {
                s.categories.forEach(c => { if (c) cats[c] = true; });
            }
        });
    } else {
        var secDef = (window.appSections || []).find(s => s.id === curSec);
        if (secDef && Array.isArray(secDef.categories)) {
            secDef.categories.forEach(c => { if (c) cats[c] = true; });
        }
    }
    var sortedCats = Object.keys(cats).sort();

    var html = '';
    sortedCats.forEach(cat => {
        var activeClass = activeCategories.includes(cat) ? 'active' : '';
        html += `<div class="filter-row ${activeClass}" onclick="toggleCategoryFilter(this, '${esc(cat)}')">${esc(cat)}</div>`;
    });
    catListEl.innerHTML = html;
};

window.toggleCategoryFilter = function (element, cat) {
    cameFromDetail = false;
    var idx = activeCategories.indexOf(cat);

    if (!element) {
        // Top Round Icons: Single Selection Behavior
        if (idx === -1) {
            activeCategories = [cat];
        } else {
            if (activeCategories.length === 1) {
                activeCategories = [];
            } else {
                activeCategories = [cat];
            }
        }
        if (window.populateCategories) window.populateCategories();
    } else {
        // Bottom Filter UI: Multiple Selection Behavior
        if (idx === -1) {
            activeCategories.push(cat);
            if (element) element.classList.add('active');
        } else {
            activeCategories.splice(idx, 1);
            if (element) element.classList.remove('active');
        }
    }

    applyFilter();
    if (window.renderHorizontalCategories) window.renderHorizontalCategories();
};

window.clearCategoryFilter = function () {
    activeCategories = [];
    applyFilter();
    if (window.renderHorizontalCategories) window.renderHorizontalCategories();
    if (window.populateCategories) window.populateCategories();
};

window.togglePriceFilter = function (element, min, max) {
    cameFromDetail = false;
    var filterStr = min + '-' + max;
    var idx = activePriceFilters.indexOf(filterStr);
    if (idx === -1) {
        activePriceFilters.push(filterStr);
        if (element) element.classList.add('active');
    } else {
        activePriceFilters.splice(idx, 1);
        if (element) element.classList.remove('active');
    }
    applyFilter();
};

window.clearPriceFilters = function () {
    cameFromDetail = false;
    activePriceFilters = [];
    var modal = document.getElementById('filterModal');
    if (modal) {
        var rows = modal.querySelectorAll('.filter-row');
        rows.forEach(r => r.classList.remove('active'));
    }
    applyFilter();
};

window.closeEmptySearch = function () {
    var input = document.getElementById('srchMainInput');
    if (input && input.value.trim() === '' && input.style.display !== 'none') {
        setTimeout(function () {
            // Only pop the state if we are STILL in the search state
            // This prevents popping the 'detail' state if the user tapped a product
            if (history.state && history.state.modal === 'search') {
                history.back();
            }
        }, 150);
    }
};

window.toggleSearch = function () {
    var input = document.getElementById('srchMainInput');
    if (input) {
        if (input.style.display === 'none' || input.style.display === '') {
            pushHistoryState('search');
            applyModalState('search');
            input.focus();
        } else {
            history.back(); // This will trigger popstate which closes search
        }
    }
};

window.toggleDetailSearch = function () {
    var title = document.getElementById('dtNameTop');
    var input = document.getElementById('dtSearchInput');
    if (input.style.display === 'none') {
        title.style.display = 'none';
        input.style.display = 'block';
        input.focus();
    } else {
        input.style.display = 'none';
        title.style.display = 'block';
        input.value = '';
        doSearch('');
    }
};

window.toggleFavView = function () {
    cameFromDetail = false;
    showOnlyFavs = !showOnlyFavs;
    var favIcon = document.getElementById('favTopIcon');
    if (favIcon) {
        if (showOnlyFavs) {
            favIcon.classList.remove('far');
            favIcon.classList.add('fas');
            favIcon.style.color = 'var(--myntra-pink)';
        } else {
            favIcon.classList.remove('fas');
            favIcon.classList.add('far');
            favIcon.style.color = '';
        }
    }
    updateCartHeader();
    if (typeof window.renderFavListsBar === 'function') window.renderFavListsBar();
    applyFilter();
};

window.setSort = function (type, element) {
    cameFromDetail = false;
    currentSort = type;

    var modal = document.getElementById('sortModal');
    if (modal) {
        var rows = modal.querySelectorAll('.filter-row');
        rows.forEach(r => r.classList.remove('active'));
    }
    if (element) {
        element.classList.add('active');
    }

    applyFilter();
    closeModals();
};

window.applyFilter = function (bgOnly) {
    var srch = document.getElementById('srch');
    var query = srch ? srch.value.trim().toLowerCase() : '';

    if (typeof window.renderFavListsBar === 'function') window.renderFavListsBar();
    var hasMasterCache = window.dsMasterCache && Object.keys(window.dsMasterCache).length > 50;
    var filtered = allProducts.filter(p => {
        if (window.isGuestListMode && window._guestSharedListIds) {
            return window._guestSharedListIds.has(p.docId) || window._guestSharedListIds.has(p.id);
        }
        // Hide products with no image folder, confirmed empty images, or brand-new items not yet in MasterCache/phone (SuperAdmin, Admin & Staff always see all)
        if (!(window.isSuperAdmin || window.isAdmin || window.isStaff)) {
            var gUrl = p.gridUrl ? String(p.gridUrl).trim() : '';
            if (!gUrl || gUrl.toLowerCase() === 'none') return false;
            if (window.emptyFolderMap && window.emptyFolderMap[p.gridUrl]) return false;
            var cleanG = gUrl.replace(/\\/g, '/').split('/').filter(Boolean).map(function (s) { return s.trim(); }).join('/');
            var isOnlineCatalog = (typeof navigator === 'undefined' || navigator.onLine !== false);
            var isLocalReady = Boolean(window._idbReadyGridKeys && (window._idbReadyGridKeys.has(gUrl) || window._idbReadyGridKeys.has(cleanG)));
            var isMasterReady = Boolean(hasMasterCache && (window.dsMasterCache[cleanG] || window.dsMasterCache[gUrl]));
            if (!isOnlineCatalog) {
                if (window._idbKeysLoaded && window._idbReadyGridKeys && window._idbReadyGridKeys.size > 15) {
                    if (!isLocalReady) return false;
                } else if (hasMasterCache && !isMasterReady) {
                    return false;
                }
            } else if (hasMasterCache) {
                if (!isLocalReady && !isMasterReady) return false;
            } else if (window._idbKeysLoaded && window._idbReadyGridKeys && window._idbReadyGridKeys.size > 15) {
                var isNativeFilter = Boolean(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
                if (isNativeFilter && !isLocalReady) return false;
            }
        }
        // Section Filtering: When favorites are active or 'all' is selected, show across sections!
        if (!showOnlyFavs && window.activeSection && window.activeSection !== 'all' && (p.section || 'sarees') !== window.activeSection) {
            return false;
        }

        // 1. Search Query
        if (query !== "") {
            var nameMatch = p.name && p.name.toLowerCase().includes(query);
            var skuMatch = p.sku && p.sku.toLowerCase().includes(query);
            var fabricMatch = p.fabric && p.fabric.toLowerCase().includes(query);
            if (!nameMatch && !skuMatch && !fabricMatch) return false;
        }

        // 2. Category
        if (query === "" && activeCategories.length > 0) {
            if (!activeCategories.includes(p.cat)) return false;
        }

        // 3. Price
        if (query === "" && activePriceFilters.length > 0) {
            var matchPrice = false;
            var effP = window.getProductEffectivePrice ? window.getProductEffectivePrice(p) : p.price;
            activePriceFilters.forEach(f => {
                var parts = f.split('-');
                var min = parseFloat(parts[0]);
                var max = parseFloat(parts[1]);
                if (effP >= min && effP <= max) {
                    matchPrice = true;
                }
            });
            if (!matchPrice) return false;
        }

        // 4. Favorites
        if (query === "" && showOnlyFavs) {
            if (!favorites[p.id] && (!p.docId || !favorites[p.docId])) return false;
        }

        return true;
    });

    // Cross-Section Search Notification Banner (Safeguard 5 & Audit Fix 5)
    var searchBanner = document.getElementById('crossSectionSearchBanner');
    if (searchBanner) {
        if (query !== "" && !showOnlyFavs && window.activeSection !== 'all') {
            var countsBySec = {};
            allProducts.forEach(p => {
                var pSec = p.section || 'sarees';
                if (pSec !== window.activeSection) {
                    var m = (p.name && p.name.toLowerCase().includes(query)) ||
                        (p.sku && p.sku.toLowerCase().includes(query)) ||
                        (p.fabric && p.fabric.toLowerCase().includes(query));
                    if (m) {
                        countsBySec[pSec] = (countsBySec[pSec] || 0) + 1;
                    }
                }
            });

            var secKeys = Object.keys(countsBySec);
            if (secKeys.length > 0) {
                var curSecName = ((window.appSections || []).find(s => s.id === window.activeSection) || {}).name || "Current Section";
                var linksHtml = secKeys.map(sid => {
                    var sName = ((window.appSections || []).find(s => s.id === sid) || {}).name || sid;
                    return `<span style="text-decoration:underline; font-weight:bold; cursor:pointer; color:var(--myntra-pink);" onclick="window.switchSection('${sid}')">${countsBySec[sid]} in ${esc(sName)}</span>`;
                }).join(' • ');

                searchBanner.style.display = 'flex';
                searchBanner.innerHTML = `<span>Showing <strong>${filtered.length}</strong> in ${esc(curSecName)} • Tap to view: ${linksHtml}</span>`;
            } else {
                searchBanner.style.display = 'none';
            }
        } else {
            searchBanner.style.display = 'none';
        }
    }

    // 5. Sorting
    if (currentSort === 'priceAsc') {
        filtered.sort((a, b) => (window.getProductEffectivePrice ? window.getProductEffectivePrice(a) : a.price) - (window.getProductEffectivePrice ? window.getProductEffectivePrice(b) : b.price));
    } else if (currentSort === 'priceDesc') {
        filtered.sort((a, b) => (window.getProductEffectivePrice ? window.getProductEffectivePrice(b) : b.price) - (window.getProductEffectivePrice ? window.getProductEffectivePrice(a) : a.price));
    } else if (currentSort === 'new') {
        filtered.sort((a, b) => {
            var timeA = new Date(a.updateTime || 0).getTime();
            var timeB = new Date(b.updateTime || 0).getTime();
            return timeB - timeA;
        });
    }

    displayList = filtered;
    var gridNode = document.getElementById('grid');
    var nextSig = filtered.map(function (x) { return x.id + ':' + (x.price || 0) + ':' + (x.b2bPrice || 0) + ':' + (x.superB2bPrice || 0) + ':' + (x.totalStock || 0) + ':' + (x._chosenMainFile || ''); }).join(',') + '|' + (window.activePricingTier || '') + '|' + (window.isAdminMode ? '1' : '0') + '|' + (window.isGuestListMode ? '1' : '0');
    if (bgOnly === true && gridNode && gridNode.dataset.renderedSig === nextSig && gridNode.children.length === filtered.length) {
        if (typeof window._refreshMainGridDotsInPlace === 'function') window._refreshMainGridDotsInPlace();
        return;
    }
    if (gridNode) gridNode.dataset.renderedSig = nextSig;
    renderProductGrid(displayList);
};

// 📱 Listen to popstate to handle history back/forward navigation and close/open modals accordingly
function applyModalState(modal) {
    var detailPanel = document.getElementById('detailPanel');
    var cartPanel = document.getElementById('cartPanel');
    var fsModal = document.getElementById('fsModal');
    var actionModals = document.querySelectorAll('.action-modal');

    // 1. Sync Full Screen Modal
    if (modal === 'fs') {
        if (fsModal) fsModal.style.display = 'flex';
    } else {
        if (fsModal) {
            fsModal.style.display = 'none';
            var fsVideo = document.getElementById('fsVideo');
            if (fsVideo) {
                fsVideo.pause();
            }
        }
    }

    // 2. Sync Detail Panel
    let isActionModal = false;
    actionModals.forEach(m => { if (m.id === modal) isActionModal = true; });

    if (modal === 'detail' || modal === 'fs') {
        if (detailPanel && !detailPanel.classList.contains('open')) {
            detailPanel.classList.add('open');
        }
    } else if (!isActionModal) {
        // Only close the detail panel if we are navigating to a top-level view (home, cart, search)
        // If we are just restoring an action modal overlay, leave the detail panel open!
        if (detailPanel && detailPanel.classList.contains('open')) {
            if (typeof closeDetail === 'function') closeDetail(true);
        }
    }

    // 3. Sync Cart Panel
    if (modal === 'cart') {
        if (cartPanel && !cartPanel.classList.contains('open')) {
            cartPanel.classList.add('open');
        } else if (cartPanel && cartPanel.classList.contains('open')) {
            // Returning to an already open cart via hardware back button (popstate).
            // Redraw cart live to catch newly added/removed swipe designs!
            var isEditingAny = false;
            if (window.cartEditingMap) {
                for (var ed in window.cartEditingMap) {
                    if (window.cartEditingMap[ed]) isEditingAny = true;
                }
            }
            if (!isEditingAny && typeof openCart === 'function') openCart(true);
        }
    } else {
        if (cartPanel) {
            cartPanel.classList.remove('open');
        }
    }

    // 4. Sync Search
    var input = document.getElementById('srchMainInput');
    var logo = document.getElementById('appLogoImg');
    if (modal === 'search') {
        if (input && input.style.display !== 'block') {
            if (logo) logo.style.display = 'none';
            input.style.display = 'block';
        }
    } else {
        if (input && input.style.display === 'block') {
            input.style.display = 'none';
            if (logo) logo.style.display = 'block';
            input.value = '';
            doSearch('');
        }
    }

    // 5. Sync Action Modals (categoryModal, sortModal, filterModal, shareModal, waModal)
    actionModals.forEach(function (m) {
        if (m.id === modal) {
            m.style.display = 'flex';
        } else {
            m.style.display = 'none';
        }
    });
}

window.addEventListener('popstate', function (e) {
    if (window._ignoreNextBillPop) {
        window._ignoreNextBillPop = false;
        updateAndroidBackState();
        if (e && typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
        return;
    }
    var billM = document.getElementById('billDetailModal');
    if (billM && billM.style.display === 'flex') {
        if (typeof window.closeBillModal === 'function') window.closeBillModal(true);
        else billM.style.display = 'none';
        updateAndroidBackState();
        if (e && typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
        return;
    }

    var state = e.state || {};

    // Auto-close empty search when returning from another view
    if (state.modal === 'search') {
        var input = document.getElementById('srchMainInput');
        if (input && input.value.trim() === '') {
            history.back();
            return;
        }
    }

    applyModalState(state.modal);
    updateAndroidBackState();
});

function updateAndroidBackState() {
    try {
        var detailPanel = document.getElementById('detailPanel');
        var cartPanel = document.getElementById('cartPanel');
        var fsModal = document.getElementById('fsModal');
        var billM = document.getElementById('billDetailModal');
        var wsM = document.getElementById('customerWorkspaceModal');
        var repM = document.getElementById('customerDetailReportsModal');

        var hasOpenModal = false;

        if (billM && billM.style.display === 'flex') {
            hasOpenModal = true;
        } else if (wsM && wsM.style.display === 'flex') {
            hasOpenModal = true;
        } else if (repM && repM.style.display === 'flex') {
            hasOpenModal = true;
        } else if (detailPanel && detailPanel.classList.contains('open')) {
            hasOpenModal = true;
        } else if (cartPanel && cartPanel.classList.contains('open')) {
            hasOpenModal = true;
        } else if (fsModal && fsModal.style.display === 'flex') {
            hasOpenModal = true;
        } else {
            var actionModals = document.querySelectorAll('.action-modal');
            for (var i = 0; i < actionModals.length; i++) {
                if (actionModals[i].style.display === 'flex') {
                    hasOpenModal = true;
                    break;
                }
            }
        }

        var input = document.getElementById('srchMainInput');
        if (input && input.style.display === 'block') {
            hasOpenModal = true;
        }

        if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.AndroidBackBridge) {
            window.Capacitor.Plugins.AndroidBackBridge.setCanGoBack({ canGoBack: hasOpenModal });
        }
    } catch (e) {
        console.error("Error updating Android bridge back state:", e);
    }
}
window.updateAndroidBackState = updateAndroidBackState;

// Sync back state on initial script load
updateAndroidBackState();

function toggleHdrMenu(event) {
    if (event) event.stopPropagation();
    if (typeof window.syncAdminUI === 'function') window.syncAdminUI();
    if (typeof window.updateCustomerPricingUI === 'function') window.updateCustomerPricingUI();
    var menu = document.getElementById('hdrMenu');
    if (menu) {
        var isAllowed = Boolean(window.hasCRMAccess ? window.hasCRMAccess() : (window.isSuperAdmin || window.isAdminMode));
        var menuCustDir = document.getElementById('menuCustomerDirectory');
        if (menuCustDir) menuCustDir.style.display = isAllowed ? 'flex' : 'none';
        var menuLiveAdmin = document.getElementById('menuLiveAdmin');
        if (menuLiveAdmin) menuLiveAdmin.style.display = (window.isSuperAdmin || window.isAdmin) ? 'flex' : 'none';
        menu.style.display = menu.style.display === 'none' ? 'block' : 'none';
    }
}

['click', 'touchstart'].forEach(evt =>
    document.addEventListener(evt, function (e) {
        var menu = document.getElementById('hdrMenu');
        if (menu && menu.style.display === 'block') {
            if (!menu.contains(e.target) && (!e.target.closest || !e.target.closest('.fa-ellipsis-v'))) {
                menu.style.display = 'none';
            }
        }
    })
);

async function logout() {
    if (typeof toggleHdrMenu === 'function') toggleHdrMenu();
    if (!confirm('Are you sure you want to logout?')) return;
    try {
        if (window.Capacitor && window.Capacitor.isNativePlatform()) {
            if (window.CapacitorFirebaseAuthentication) {
                await window.CapacitorFirebaseAuthentication.signOut();
            }
        } else {
            if (typeof firebase !== 'undefined') {
                await firebase.auth().signOut();
            }
        }
        localStorage.removeItem('dsUserToken');
        localStorage.removeItem('dsUserPhone');
        localStorage.removeItem('dsCustomerDetails');
        localStorage.removeItem('dsIsSuperAdmin');
        localStorage.removeItem('dsIsAdmin');
        localStorage.removeItem('dsIsStaff');
        localStorage.removeItem('dsAdminPhone');
        localStorage.removeItem('dsAdminOwnProfile');
        localStorage.removeItem('ds_active_on_behalf');
        localStorage.removeItem('ds_return_to_report_party');
        localStorage.removeItem('ds_party_links_backup');
        localStorage.removeItem('ds_active_tracked_call');
        localStorage.removeItem('ds_last_active_call_phone');
        try {
            Object.keys(localStorage).forEach(function (k) {
                if (k && (k.startsWith('ds_rep_cache_') || k.startsWith('dsAgentCustomers_'))) localStorage.removeItem(k);
            });
        } catch (lsErr) { }
        window.isAdminMode = false;
        window.isSuperAdmin = false;
        window.isAdmin = false;
        window.isStaff = false;
        if (typeof window.teardownTeamRealtimeBridge === 'function') {
            window.teardownTeamRealtimeBridge();
        }
        if (window.Capacitor && window.Capacitor.isNativePlatform() && window.Capacitor.Plugins && window.Capacitor.Plugins.CallMonitor) {
            var cmOut = window.Capacitor.Plugins.CallMonitor;
            if (typeof cmOut.setStaffPhone === 'function') {
                await cmOut.setStaffPhone({ phone10: '', hasCrmAccess: false }).catch(function () { });
            }
            if (typeof cmOut.setSuperAdmin === 'function') {
                await cmOut.setSuperAdmin({ isSuperAdmin: false }).catch(function () { });
            }
        }
        ['crmHubModal', 'postCallCRMModal', 'incomingCallerLookupModal'].forEach(function (id) {
            var m = document.getElementById(id);
            if (m) m.style.display = 'none';
        });
        if (typeof window.syncAdminUI === 'function') window.syncAdminUI();
        window._compiledCustomersList = [];
        window._agentCustomersList = [];
        window._cachedFollowupsHtml = '';
        localStorage.removeItem('ds_cached_followups_html');
        window._accountingReportsCache = null;
        window._mjData = null;
        window._partyLinksMap = null;
        window._lastActiveCallPhone = null;
        window._lastActiveCallName = null;
        window._liveDesktopCallCtx = null;
        window._partyCrmCache = {};
        window._partyCrmInFlight = {};
        window._currentReportingCustomer = null;
        window._currentActivePartySisterAccounts = null;
        window._accountingMetaDashboard = null;
        try {
            if (typeof getDB === 'function' && typeof storeName !== 'undefined') {
                getDB().then(function (db) {
                    try {
                        var tx = db.transaction(storeName, 'readwrite');
                        tx.objectStore(storeName).delete('accounting_customers_cache');
                    } catch (txErr) { }
                }).catch(function () { });
            }
        } catch (idbErr) { }
        if (typeof closeModals === 'function') closeModals(true);
        if (document.getElementById('menuCustomerDirectory')) document.getElementById('menuCustomerDirectory').style.display = 'none';
        if (document.getElementById('customerWorkspaceModal')) document.getElementById('customerWorkspaceModal').style.display = 'none';
        if (document.getElementById('customerDetailReportsModal')) document.getElementById('customerDetailReportsModal').style.display = 'none';
        if (document.getElementById('customerDirectoryModal')) document.getElementById('customerDirectoryModal').style.display = 'none';
        document.getElementById("appBody").style.display = "none";
        document.getElementById("loginScreen").style.display = "flex";
        document.getElementById("loginBoxPhone").style.display = "block";
        document.getElementById("loginBoxOtp").style.display = "none";
        document.getElementById("lPhone").value = "";
    } catch (err) {
        console.error("Logout failed", err);
        alert("Logout failed: " + err.message);
    }
}
