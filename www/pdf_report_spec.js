// ============================================================================
// SINGLE SOURCE OF TRUTH FOR ALL DURGA SAREES PDF & WHATSAPP REPORT FORMATTING
// Shared by Browser/App (www/erp_reports.js) AND Cloud Functions (functions/whatsapp_pdf.js).
// Edit ONLY www/pdf_report_spec.js — firebase.json predeploy auto-syncs to functions/.
// ============================================================================
(function (root) {
    'use strict';

    function rgbToHex(rgb) {
        if (!Array.isArray(rgb) || rgb.length < 3) return '#000000';
        return '#' + rgb.slice(0, 3).map(function (n) {
            var h = Math.max(0, Math.min(255, Math.round(Number(n) || 0))).toString(16);
            return h.length === 1 ? '0' + h : h;
        }).join('');
    }

    var PAGE = {
        size: 'a4',
        orientation: 'portrait',
        width: 595.28,
        height: 841.89,
        margin: 14,
        contentWidth: 595.28 - 28 // 567.28 pt
    };

    var RGB = {
        bannerBg: [185, 28, 28],
        bannerText: [255, 255, 255],
        subBoxBg: [254, 242, 242],
        subBoxBorder: [254, 202, 202],
        subBoxTitle: [153, 27, 27],
        subBoxMeta: [71, 85, 105],
        tableHeadBg: [241, 245, 249],
        tableHeadText: [51, 65, 85],
        tableText: [30, 41, 59],
        tableRowAlt: [248, 250, 252],
        tableBorder: [203, 213, 225],
        osFootBg: [254, 226, 226],
        osFootText: [153, 27, 27],
        osFootBorder: [252, 165, 165],
        defaultFootBg: [241, 245, 249],
        defaultFootText: [30, 41, 59],
        ledgerCloseBg: [226, 232, 240],
        ledgerCloseText: [15, 23, 42],
        salesFootBg: [219, 234, 254],
        salesFootText: [30, 58, 138],
        salesFootBorder: [147, 197, 253],
        bankBoxBg: [248, 250, 252],
        bankBoxBorder: [203, 213, 225],
        bankTitle: [153, 27, 27],
        bankText: [15, 23, 42],
        bankUpi: [3, 105, 161],
        footerRule: [226, 232, 240],
        footerText: [100, 116, 139],
        accentBlue: [2, 132, 199],
        accentRed: [220, 38, 38],
        accentGreen: [22, 163, 74],
        muted: [148, 163, 184],
        pinkCellBg: [255, 241, 242]
    };

    var HEX = {};
    Object.keys(RGB).forEach(function (k) { HEX[k] = rgbToHex(RGB[k]); });

    var FIRM_LABELS = {
        DS: 'DURGA SAREES',
        'R.F': 'RADHA FABRIC (DURGA SAREES)',
        DSPL: 'DSPL (DURGA SAREES)',
        ALL: 'DURGA SAREES'
    };

    var BANK = {
        header: 'BANK DETAILS & UPI PAYMENT (DURGA SAREES)',
        acLine: 'A/C Name: DURGA SAREES   |   Bank: HDFC BANK',
        numIfscLine: 'A/C No.: 59209427113115   |   IFSC: HDFC0000251',
        upiId: 'durgasarees@hdfcbank',
        upiLine: 'UPI ID: durgasarees@hdfcbank   (Scan QR to pay instantly)',
        upiUri: 'upi://pay?pa=durgasarees@hdfcbank&pn=DURGA%20SAREES&cu=INR',
        boxHeight: 66,
        qrSize: 54
    };

    var TYPOGRAPHY = {
        bannerSize: 10,
        partyLineSize: 8,
        metaLineSize: 7.5,
        bankHeaderSize: 8.5,
        bankTextSize: 8,
        bankUpiSize: 7.8,
        footerSize: 6.5
    };

    function getTableTypography(colCount) {
        var n = Number(colCount) || 6;
        return {
            fontSize: n >= 12 ? 5.2 : (n >= 10 ? 5.7 : (n >= 8 ? 6.2 : 6.9)),
            cellPadding: n >= 11 ? 1.5 : (n >= 9 ? 1.8 : 2.2)
        };
    }

    function getFirmDisplayName(firmCode) {
        var key = String(firmCode || 'DS').trim().toUpperCase();
        return FIRM_LABELS[key] || FIRM_LABELS.DS;
    }

    function getBannerTitle(reportType, firmCode, billNo) {
        var firm = getFirmDisplayName(firmCode);
        var key = String(reportType || 'sales').trim().toLowerCase();
        var map = {
            outstanding: 'OUTSTANDING REPORT -- ' + firm,
            os: 'OUTSTANDING REPORT -- ' + firm,
            ledger: 'LEDGER STATEMENT -- ' + firm,
            lr: 'TRANSPORT & LR DISPATCH REPORT -- ' + firm,
            bill: (billNo ? ('INVOICE / BILL #' + billNo + ' -- ' + firm) : ('INVOICE / BILL DETAILS -- ' + firm)),
            cn: (billNo ? ('CREDIT NOTE #' + billNo + ' -- ' + firm) : ('CREDIT NOTE -- ' + firm)),
            credit_note: (billNo ? ('CREDIT NOTE #' + billNo + ' -- ' + firm) : ('CREDIT NOTE -- ' + firm)),
            dn: (billNo ? ('DEBIT NOTE #' + billNo + ' -- ' + firm) : ('DEBIT NOTE -- ' + firm)),
            debit_note: (billNo ? ('DEBIT NOTE #' + billNo + ' -- ' + firm) : ('DEBIT NOTE -- ' + firm)),
            m_pend: 'MILL PENDING REPORT -- DURGA SAREES',
            m_rec: 'MILL RECEIPT REPORT -- DURGA SAREES',
            j_full: 'JOB WORK FULL REPORT -- DURGA SAREES',
            j_pend: 'JOB WORK PENDING REPORT -- DURGA SAREES',
            g_pur: 'GREY PURCHASE REPORT -- DURGA SAREES',
            f_pur: 'FINISH PURCHASE REPORT -- DURGA SAREES'
        };
        return map[key] || ('FINISH SALES DETAILS REPORT -- ' + firm);
    }

    function fmtPdfDateShort(val) {
        var s = String(val == null ? '' : val).trim();
        if (!s) return '';
        var mIso = s.match(/^(\d{4})[\/\-](0?[1-9]|1[0-2])[\/\-](0?[1-9]|[12]\d|3[01])(?:[T\s].*)?$/);
        if (mIso) return mIso[3].padStart(2, '0') + '-' + mIso[2].padStart(2, '0') + '-' + mIso[1].slice(2);
        var mDmy = s.match(/^(0?[1-9]|[12]\d|3[01])[\/\-](0?[1-9]|1[0-2])[\/\-](\d{2}|\d{4})(?:\s.*)?$/);
        if (mDmy) return mDmy[1].padStart(2, '0') + '-' + mDmy[2].padStart(2, '0') + '-' + (mDmy[3].length === 4 ? mDmy[3].slice(2) : mDmy[3]);
        return s;
    }

    function fmtIstGenDateTime(dateInput) {
        var baseMs = (dateInput instanceof Date) ? dateInput.getTime() : Date.now();
        var d = new Date(baseMs + (19800 * 1000)); // Explicit IST UTC+05:30
        var dd = String(d.getUTCDate()).padStart(2, '0');
        var mm = String(d.getUTCMonth() + 1).padStart(2, '0');
        var yy = String(d.getUTCFullYear()).slice(-2);
        var hr = d.getUTCHours();
        var amPm = hr >= 12 ? 'PM' : 'AM';
        var hr12 = String(hr % 12 || 12).padStart(2, '0');
        var min = String(d.getUTCMinutes()).padStart(2, '0');
        return dd + '-' + mm + '-' + yy + ' ' + hr12 + ':' + min + ' ' + amPm;
    }

    function fmtInd(val, decimals) {
        var dec = (decimals === undefined || decimals === null) ? 0 : decimals;
        var n = Number(val);
        if (!Number.isFinite(n)) return dec > 0 ? ('0.' + '0'.repeat(dec)) : '0';
        return n.toLocaleString('en-IN', {
            minimumFractionDigits: dec,
            maximumFractionDigits: dec
        });
    }

    function cleanPdfText(val) {
        return String(val == null ? '' : val)
            .replace(/₹\s*/g, 'Rs. ')
            .replace(/[^\x20-\x7E]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    }

    function fmtPdfIndianNum(rawTxt) {
        var s = String(rawTxt || '').replace(/₹\s*/g, 'Rs. ').trim();
        if (!s || s === '-' || s === '—') return { text: s, isNum: false };
        var m = s.match(/^(Rs\.\s*)?(-?[\d,]+(?:\.\d+)?)(\s*(?:Dr|Cr|%|d))?$/i);
        if (!m) return { text: s, isNum: false };
        var prefix = m[1] ? 'Rs. ' : '';
        var numClean = m[2].replace(/,/g, '');
        var numVal = Number(numClean);
        if (isNaN(numVal) || !isFinite(numVal)) return { text: s, isNum: false };
        var decIdx = numClean.indexOf('.');
        var decLen = decIdx !== -1 ? Math.min(4, numClean.length - decIdx - 1) : 0;
        var formatted = numVal.toLocaleString('en-IN', {
            minimumFractionDigits: decLen,
            maximumFractionDigits: decLen
        });
        var suffix = m[3] ? m[3].replace(/\s+/g, ' ') : '';
        return { text: prefix + formatted + suffix, isNum: true };
    }

    function isIdColHeader(h) {
        return /^(sr|bill|chal|gp|rec|lot|lr|l\/r|vno|v\.no|doc|gst|phone|ph|a\/c|marka|design)/i.test(String(h || '').trim());
    }

    function isDateColHeader(h) {
        return /(date|\bdt\b)/i.test(String(h || '').trim());
    }

    function resolvePartyPdfHeader(cust, repBills, fallbackName, fallbackPhone) {
        var rawName = String(
            (cust && (cust.name || cust.n || cust.code || cust.c)) || fallbackName || 'Party'
        ).trim();
        var billAddr = '';
        var billGst = '';
        if (repBills && typeof repBills === 'object') {
            var keys = Object.keys(repBills);
            for (var i = 0; i < keys.length; i++) {
                var br = repBills[keys[i]];
                if (Array.isArray(br)) {
                    if (!billAddr && br[4] && String(br[4]).trim()) billAddr = String(br[4]).trim();
                    if (!billGst && br[24] && String(br[24]).trim()) billGst = String(br[24]).trim();
                    if (billAddr && billGst) break;
                }
            }
        }
        var rawAddr = String((cust && (cust.address || cust.a)) || billAddr || '').trim();
        var rawCity = String((cust && (cust.station || cust.ct)) || '').trim();
        var rawState = String((cust && (cust.state || cust.st)) || '').trim();
        var addrCityParts = [];
        if (rawAddr) addrCityParts.push(rawAddr);
        if (rawCity && (!rawAddr || rawAddr.toUpperCase().indexOf(rawCity.toUpperCase()) === -1)) addrCityParts.push(rawCity);
        if (rawState && rawState.toUpperCase() !== rawCity.toUpperCase() && (!rawAddr || rawAddr.toUpperCase().indexOf(rawState.toUpperCase()) === -1)) {
            addrCityParts.push(rawState);
        }
        var phoneRaw = (cust && (cust.phone || cust.p || (Array.isArray(cust.cleanPhones) && cust.cleanPhones[0]))) || fallbackPhone || 'N/A';
        var gstRaw = (cust && (cust.gst || cust.g)) || billGst || 'N/A';

        return {
            rawName: rawName,
            name: cleanPdfText(rawName),
            partyAddrCity: cleanPdfText(addrCityParts.join(', ')),
            phoneStr: cleanPdfText(phoneRaw),
            gstStr: cleanPdfText(gstRaw)
        };
    }

    function buildWhatsAppCaption(type, info) {
        var party = String((info && info.partyName) || 'Customer').trim();
        var t = String(type || 'general').trim().toLowerCase();
        if (t === 'os' || t === 'outstanding') {
            if (info && info.count > 0) {
                return 'Namaste ' + party + ',\nGreeting from Durga Sarees!\nYour current Pending O/S is ₹ ' + fmtInd(Math.round(info.totPend)) + ' (' + info.count + ' bill' + (info.count > 1 ? 's' : '') + ', max ' + (info.maxDays || 0) + 'd).\nKindly find your attached Outstanding Report PDF with HDFC Bank & UPI QR details. Thank you!';
            }
            return 'Namaste ' + party + ',\nGreeting from Durga Sarees!\nYour current balance is ' + (info && info.waBalText ? info.waBalText : '₹ 0 (Clear)') + ' (0 pending bills).\nKindly find your attached Outstanding Status PDF. Thank you!';
        }
        if (t === 'ledger') {
            return 'Namaste ' + party + ',\nGreeting from Durga Sarees!\nYour current ledger balance is ' + (info && info.waBal ? info.waBal : '₹ 0') + ' (Dr: ₹ ' + fmtInd(Math.round((info && info.totDr) || 0)) + ' | Cr: ₹ ' + fmtInd(Math.round((info && info.totCr) || 0)) + ').\nKindly find your attached Ledger Statement PDF. Thank you!';
        }
        if (t === 'sales') {
            if (info && info.billCount > 0) {
                return 'Namaste ' + party + ',\nGreeting from Durga Sarees!\nFinish Sales Summary: ' + info.billCount + ' bill(s), ' + fmtInd(info.totPcs || 0) + ' pcs, Net ₹ ' + fmtInd(Math.round(info.totBill || 0)) + '.\nKindly find your attached Finish Sales Report PDF (reply "bill <No>" for single Bill PDF). Thank you!';
            }
            return 'Namaste ' + party + ',\nGreeting from Durga Sarees!\nNo Finish Sales invoices recorded yet. Thank you!';
        }
        if (t === 'lr') {
            if (info && info.latest) {
                var l = info.latest;
                return 'Namaste ' + party + ',\nGreeting from Durga Sarees!\nLatest Dispatch: Bill #' + l.billNo + ' (' + fmtPdfDateShort(l.dt) + ') via ' + l.transport + ', LR: ' + l.lrNo + ', Parcels: ' + l.parcels + '.\nKindly find your attached Transport & LR Report PDF. Thank you!';
            }
            return 'Namaste ' + party + ',\nGreeting from Durga Sarees!\nNo Transport / LR dispatches recorded yet. Thank you!';
        }
        if (t === 'cn' || t === 'credit_note') {
            return 'Namaste ' + party + ',\nGreeting from Durga Sarees!\nCredit Note #' + (info.billNo || '') + ' dated ' + fmtPdfDateShort(info.dt || '') + ' for ₹ ' + fmtInd(Math.round(info.netAmt || 0)) + ' is attached. Thank you!';
        }
        if (t === 'dn' || t === 'debit_note') {
            return 'Namaste ' + party + ',\nGreeting from Durga Sarees!\nDebit Note #' + (info.billNo || '') + ' dated ' + fmtPdfDateShort(info.dt || '') + ' for ₹ ' + fmtInd(Math.round(info.netAmt || 0)) + ' is attached. Thank you!';
        }
        if (t === 'bill') {
            return 'Namaste ' + party + ',\nGreeting from Durga Sarees!\nHere are details of Invoice #' + (info.billNo || '') + ' dated ' + fmtPdfDateShort(info.dt || '') + ':\n• Net Amount: ₹ ' + fmtInd(Math.round(info.netAmt || 0)) + '\n• Transport: ' + (info.transport || 'Direct') + '\n• LR No: ' + (info.lrNo || 'N/A') + '\n• Status: ' + (info.paidFlag || 'Unpaid') + '\nThank you!';
        }
        var waBal = (info && info.bal > 0) ? ('₹ ' + fmtInd(info.bal) + ' ' + (info.side || '')) : '0.00';
        return 'Namaste ' + party + ',\nGreeting from Durga Sarees!\nYour current ledger balance is ' + waBal + '.\nKindly let us know if you require any invoices or ledger statements. Thank you!';
    }

    var TABLE_COLUMNS = {
        os: [
            { label: 'BILL DATE', weight: 48, align: 'left' },
            { label: 'BILL NO.', weight: 64, align: 'left' },
            { label: 'NET BILL AMT', weight: 56, align: 'right' },
            { label: 'GOODS RET.', weight: 48, align: 'right' },
            { label: 'GR PEND', weight: 42, align: 'right' },
            { label: 'PAID AMT.', weight: 50, align: 'right' },
            { label: 'PEND. AMT.', weight: 58, align: 'right' },
            { label: 'DA', weight: 26, align: 'center' },
            { label: 'DESTINATION', weight: 88, align: 'left' },
            { label: 'BROKER', weight: 87, align: 'left' }
        ],
        ledger: [
            { label: 'DATE', weight: 46, align: 'left' },
            { label: 'CHQ/BILL', weight: 68, align: 'left' },
            { label: 'A/C', weight: 130, align: 'left' },
            { label: 'DEBIT', weight: 66, align: 'right' },
            { label: 'CREDIT', weight: 66, align: 'right' },
            { label: 'BALANCE', weight: 76, align: 'right' },
            { label: 'V NO.', weight: 42, align: 'left' },
            { label: 'REMARK', weight: 73, align: 'left' }
        ],
        sales: [
            { label: 'DATE', weight: 42, align: 'left' },
            { label: 'BILL', weight: 48, align: 'left' },
            { label: 'SCREEN NAME', weight: 98, align: 'left' },
            { label: 'COLOUR', weight: 32, align: 'left' },
            { label: 'PACK', weight: 30, align: 'left' },
            { label: 'UN', weight: 22, align: 'left' },
            { label: 'PC', weight: 30, align: 'right' },
            { label: 'MTR', weight: 38, align: 'right' },
            { label: 'RATE', weight: 36, align: 'right' },
            { label: 'GROS', weight: 46, align: 'right' },
            { label: 'BILL AMT', weight: 48, align: 'right' },
            { label: 'DAYS', weight: 24, align: 'center' },
            { label: 'TRANSPO', weight: 52, align: 'left' },
            { label: 'L/R NO.', weight: 44, align: 'left' }
        ],
        lr: [
            { label: 'DATE', weight: 46, align: 'left' },
            { label: 'BILL NO.', weight: 62, align: 'left' },
            { label: 'PCL', weight: 32, align: 'center' },
            { label: 'PCS', weight: 40, align: 'right' },
            { label: 'MTR', weight: 50, align: 'right' },
            { label: 'BILL AMT', weight: 62, align: 'right' },
            { label: 'TRANSPORT', weight: 98, align: 'left' },
            { label: 'L/R NO.', weight: 66, align: 'left' },
            { label: 'DESTINATION', weight: 62, align: 'left' },
            { label: 'HASTE', weight: 49, align: 'left' }
        ],
        bill: [
            { label: 'SR', weight: 24, align: 'center' },
            { label: 'QUALITY / SCREEN', weight: 170, align: 'left' },
            { label: 'COLOUR', weight: 58, align: 'left' },
            { label: 'PACK', weight: 54, align: 'left' },
            { label: 'UNIT', weight: 34, align: 'left' },
            { label: 'PCS', weight: 46, align: 'right' },
            { label: 'MTR', weight: 52, align: 'right' },
            { label: 'RATE', weight: 56, align: 'right' },
            { label: 'AMOUNT', weight: 73, align: 'right' }
        ]
    };

    var UPI_MAX_LIMIT = 100000;

    function sanitizeUpiText(val) {
        return String(val == null ? '' : val)
            .replace(/[\/\\&=?#]+/g, '-')
            .replace(/[^\w\s.,-]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    }

    // Fit Bill No + Customer Name + Station (or Party + Station + OS) strictly within NPCI 50-char UPI remark limit
    function formatUpiScannerRemark(opts) {
        var o = opts || {};
        var billClean = sanitizeUpiText(o.billNo || '');
        var partyClean = sanitizeUpiText(o.partyName || '');
        var stnClean = sanitizeUpiText(String(o.station || '').split(',')[0] || '');
        var suffixTag = sanitizeUpiText(o.extraLabel || (!billClean ? 'OS' : ''));
        var customRaw = sanitizeUpiText(o.remark || '');
        if (customRaw) return customRaw.slice(0, 50);

        var prefix = billClean ? ('Bill ' + billClean.slice(0, 14) + ' ') : '';
        var tail = (stnClean ? (', ' + stnClean.slice(0, 14)) : '') + (suffixTag ? (' ' + suffixTag) : '');
        var budget = Math.max(8, 50 - prefix.length - tail.length);
        var pPart = partyClean ? partyClean.slice(0, budget).trim() : '';
        if (!pPart && !prefix) pPart = 'Durga Sarees';
        return (prefix + pPart + tail).replace(/\s+/g, ' ').trim().slice(0, 50);
    }

    // NPCI UPI caps standard QR transfers at Rs. 1,00,000 per txn; omit `am` above limit so scanner never blocks payment
    function buildDynamicUpiUri(opts) {
        var o = opts || {};
        var upiId = String(o.upiId || BANK.upiId || 'durgasarees@hdfcbank').trim();
        var numAmt = parseFloat(o.amount);
        var hasValidAmt = Number.isFinite(numAmt) && numAmt > 0;
        var overLimit = hasValidAmt && numAmt > UPI_MAX_LIMIT;
        var prefilledAmt = (hasValidAmt && !overLimit) ? Math.round(numAmt * 100) / 100 : 0;
        var remark = formatUpiScannerRemark(o);

        var uri = 'upi://pay?pa=' + encodeURIComponent(upiId) + '&pn=DURGA%20SAREES';
        if (prefilledAmt > 0) uri += '&am=' + prefilledAmt.toFixed(2);
        if (remark) uri += '&tn=' + encodeURIComponent(remark);
        uri += '&cu=INR';
        return {
            uri: uri,
            remark: remark,
            amount: prefilledAmt,
            rawAmount: hasValidAmt ? numAmt : 0,
            overLimit: overLimit
        };
    }

    function getBillDocKind(billNo, statusCode) {
        var st = String(statusCode || '').trim().toLowerCase();
        if (st === 'cn' || st === 'zcn') return 'cn';
        if (st === 'dn' || st === 'zdn') return 'dn';
        var up = String(billNo || '').trim().toUpperCase();
        if (!up) return 'bill';
        if (up.indexOf('/CS') !== -1 || up.indexOf('/GR') !== -1 || up.indexOf('/CN') !== -1 || up.indexOf('/CR') !== -1 || up.endsWith('CS') || up.endsWith('GR') || /^CN\b|^CN\d|^GR-/.test(up)) return 'cn';
        if (up.indexOf('/DN') !== -1 || up.indexOf('/DR') !== -1 || /^DN\b|^DN\d|^DN-/.test(up)) return 'dn';
        return 'bill';
    }

    var spec = {
        PAGE: PAGE,
        RGB: RGB,
        HEX: HEX,
        FIRM_LABELS: FIRM_LABELS,
        BANK: BANK,
        UPI_MAX_LIMIT: UPI_MAX_LIMIT,
        TYPOGRAPHY: TYPOGRAPHY,
        TABLE_COLUMNS: TABLE_COLUMNS,
        rgbToHex: rgbToHex,
        getTableTypography: getTableTypography,
        getFirmDisplayName: getFirmDisplayName,
        getBannerTitle: getBannerTitle,
        getBillDocKind: getBillDocKind,
        fmtPdfDateShort: fmtPdfDateShort,
        fmtIstGenDateTime: fmtIstGenDateTime,
        fmtInd: fmtInd,
        cleanPdfText: cleanPdfText,
        fmtPdfIndianNum: fmtPdfIndianNum,
        isIdColHeader: isIdColHeader,
        isDateColHeader: isDateColHeader,
        resolvePartyPdfHeader: resolvePartyPdfHeader,
        buildWhatsAppCaption: buildWhatsAppCaption,
        formatUpiScannerRemark: formatUpiScannerRemark,
        buildDynamicUpiUri: buildDynamicUpiUri
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = spec;
    } else if (root) {
        root.DS_PDF_REPORT_SPEC = spec;
    }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));

