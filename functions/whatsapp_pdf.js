'use strict';

const crypto = require('crypto');
const PDFDocument = require('pdfkit');
const QRCode = require('qrcode');
const SPEC = require('./pdf_report_spec');

const GRAPH_VERSION = 'v25.0';
const PAGE_W = SPEC.PAGE.width;
const PAGE_H = SPEC.PAGE.height;
const MARGIN = SPEC.PAGE.margin;
const CONTENT_W = SPEC.PAGE.contentWidth;
const HEX = SPEC.HEX;
const BANK = SPEC.BANK;
const TYPO = SPEC.TYPOGRAPHY;

const {
    fmtPdfDateShort,
    fmtIstGenDateTime,
    fmtInd,
    cleanPdfText,
    resolvePartyPdfHeader,
    getBannerTitle,
    getBillDocKind,
    buildWhatsAppCaption,
    getTableTypography,
    TABLE_COLUMNS,
    buildDynamicUpiUri
} = SPEC;

let _cachedUpiQrBuffer = null;
async function getUpiQrPngBuffer(upiUriOverride) {
    if (upiUriOverride) {
        return QRCode.toBuffer(upiUriOverride, {
            type: 'png',
            width: 140,
            margin: 1,
            errorCorrectionLevel: 'M'
        });
    }
    if (_cachedUpiQrBuffer) return _cachedUpiQrBuffer;
    _cachedUpiQrBuffer = await QRCode.toBuffer(BANK.upiUri, {
        type: 'png',
        width: 140,
        margin: 1,
        errorCorrectionLevel: 'M'
    });
    return _cachedUpiQrBuffer;
}
// Pre-warm QR PNG buffer on cold module load to avoid delay during first PDF request
getUpiQrPngBuffer().catch(() => null);

const PDF_MEDIA_CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const _pdfMediaCache = new Map(); // cacheKey -> { ts, mediaId, filename, caption, hasRecords, reportType }

function getIstDateKey() {
    return new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
}

function buildPdfCacheKey(phoneNumberId, reportType, billNo, firmCode, opts) {
    const { repData, custData, partyCode, partyName } = opts;
    const h = crypto.createHash('md5');
    const safeCust = custData ? {
        c: custData.c || custData.code || '',
        n: custData.n || custData.name || '',
        b: custData.netBalance ?? custData.b ?? 0,
        d: custData.drCr || custData.d || '',
        g: custData.g || custData.gst || '',
        a: custData.a || custData.address || '',
        ct: custData.ct || custData.station || ''
    } : null;
    let sliceData = null;
    if (reportType === 'os') sliceData = repData && repData.outstanding;
    else if (reportType === 'ledger') sliceData = repData && repData.ledger;
    else if (reportType === 'sales' || reportType === 'lr') sliceData = repData && repData.finishSales;
    else if (reportType === 'bill') {
        sliceData = {
            bills: repData && repData.bills,
            os: Array.isArray(repData && repData.outstanding) ? repData.outstanding.length : 0,
            fsLen: Array.isArray(repData && repData.finishSales) ? repData.finishSales.length : 0
        };
    }
    h.update(JSON.stringify({
        dt: getIstDateKey(),
        pc: String(partyCode || ''),
        pn: String(partyName || ''),
        rt: reportType,
        bn: String(billNo || ''),
        fc: String(firmCode || 'DS'),
        cust: safeCust,
        data: sliceData
    }));
    return `${phoneNumberId}|${reportType}|${String(billNo || '').toUpperCase()}|${h.digest('hex')}`;
}

function normalizePartyDocId(rawCode) {
    if (!rawCode) return 'UNKNOWN';
    return String(rawCode).trim().toUpperCase()
        .replace(/\//g, '__SLASH__')
        .replace(/\.+$/g, m => '__DOT'.repeat(m.length))
        .replace(/^\.+/g, m => '__DOT'.repeat(m.length))
        .replace(/\./g, '_DOT_')
        .replace(/\s{2,}/g, m => '__SP'.repeat(m.length))
        .replace(/\s/g, '_');
}

function sanitizeMessageDocId(raw) {
    return String(raw || '').trim().replace(/[/.#$[\]]+/g, '_');
}

function isCreditOrReturnSalesRow(r) {
    if (!Array.isArray(r)) return true;
    const st = String(r[11] || '').toUpperCase();
    const b = String(r[1] || '').trim().toUpperCase();
    if (!b || st === 'CN' || st.includes('CREDIT') || /^CN/.test(b)) return true;
    if (b.includes('/CS') || b.includes('/GR') || b.includes('/CN') || b.includes('/CR') || b.endsWith('CS') || b.endsWith('GR')) return true;
    return false;
}

function unwrapFirestoreArrays(val) {
    if (Array.isArray(val)) return val.map(unwrapFirestoreArrays);
    if (val && typeof val === 'object') {
        const keys = Object.keys(val);
        if (Array.isArray(val._a) && keys.length === 1) {
            return val._a.map(unwrapFirestoreArrays);
        }
        const out = {};
        for (const k of keys) out[k] = unwrapFirestoreArrays(val[k]);
        return out;
    }
    return val;
}

function calcLiveOverdueDays(o) {
    if (o && typeof o === 'object') {
        const dtStr = o.dt || o.d || o.date || (Array.isArray(o) ? o[0] : '');
        if (dtStr) {
            const t = new Date(dtStr).getTime();
            if (!Number.isNaN(t)) return Math.max(0, Math.floor((Date.now() - t) / 86400000));
        }
        return parseInt(o.du ?? o.days ?? (Array.isArray(o) ? o[7] : 0) ?? 0, 10) || 0;
    }
    return 0;
}

function buildOsData(repData, custData) {
    const raw = Array.isArray(repData && repData.outstanding) ? repData.outstanding : [];
    const rows = raw.map(r => {
        const isArr = Array.isArray(r);
        const dt = String((isArr ? r[0] : (r && (r.dt || r.d || r.date))) || '').trim();
        const bno = String((isArr ? r[1] : (r && (r.bno || r.bill))) || '').trim();
        const bamt = Number(isArr ? r[2] : (r && (r.bamt || r.amt || r.billAmt))) || 0;
        const ret = Number(isArr ? r[3] : (r && r.ret)) || 0;
        const grpend = Number(isArr ? r[4] : (r && r.grpend)) || 0;
        const paid = Number(isArr ? r[5] : (r && r.paid)) || 0;
        const pamt = Number(isArr ? r[6] : (r && (r.pamt !== undefined ? r.pamt : (r.pending ?? r.bamt)))) || 0;
        const du = calcLiveOverdueDays(r);
        const ct = String((isArr ? r[8] : (r && (r.ct || r.city || r.dest))) || '').trim();
        const ag = String((isArr ? r[9] : (r && (r.ag || r.agent || r.broker))) || '').trim();
        return { dt, bno, bamt, ret, grpend, paid, pamt, du, ct, ag };
    }).sort((a, b) =>
        String(b.dt).localeCompare(String(a.dt)) ||
        String(b.bno).localeCompare(String(a.bno), undefined, { numeric: true, sensitivity: 'base' })
    );

    let totNet = 0, totRet = 0, totGr = 0, totPaid = 0, totPend = 0, totDays = 0, maxDays = 0;
    rows.forEach(r => {
        totNet += r.bamt;
        totRet += r.ret;
        totGr += r.grpend;
        totPaid += r.paid;
        totPend += r.pamt;
        totDays += r.du;
        if (r.du > maxDays) maxDays = r.du;
    });
    const avgDays = rows.length > 0 ? Math.round(totDays / rows.length) : 0;
    const ledBal = Number(custData && (custData.netBalance ?? custData.b)) || 0;
    const ledSide = String((custData && (custData.drCr || custData.d)) || (ledBal >= 0 ? 'Dr' : 'Cr'));
    return { rows, totNet, totRet, totGr, totPaid, totPend, avgDays, maxDays, ledBal, ledSide };
}

function buildLedgerData(repData, custData, firmCode) {
    const raw = Array.isArray(repData && repData.ledger) ? repData.ledger : [];
    const targetFirm = String(firmCode || 'DS').trim().toUpperCase();
    const allLd = raw.map(r => {
        const isArr = Array.isArray(r);
        if (isArr) {
            return {
                d: String(r[0] || ''),
                v: String(r[1] || ''),
                t: String(r[2] || ''),
                r: String(r[3] || ''),
                dr: Number(r[4]) || 0,
                cr: Number(r[5]) || 0,
                bal: r[6] !== undefined ? Number(r[6]) : undefined,
                vno: String(r[7] || ''),
                rmk: String(r[8] || ''),
                f: String(r[9] || 'DS')
            };
        }
        return {
            d: String(r.d || r.dt || r.date || ''),
            v: String(r.v || r.docno || r.vno || r.bill || ''),
            t: String(r.t || r.type || ''),
            r: String(r.r || r.rfcode || r.rmk || r.account || ''),
            dr: Number(r.dr || r.dramt) || 0,
            cr: Number(r.cr || r.cramt) || 0,
            bal: r.bal !== undefined ? Number(r.bal) : undefined,
            vno: String(r.vno || r.v || ''),
            rmk: String(r.rmk || r.r || ''),
            f: String(r.f || 'DS')
        };
    }).filter(r => !targetFirm || targetFirm === 'ALL' || String(r.f || 'DS').toUpperCase() === targetFirm || (!r.f && targetFirm === 'DS'))
      .sort((a, b) => String(a.d).localeCompare(String(b.d)));

    const openingEntries = [];
    const txEntries = [];
    for (const r of allLd) {
        const isOp = (r.r && r.r.toUpperCase().includes('OPENING')) || (r.d === '2026-04-01' && (r.t === '00' || !r.v));
        if (isOp) openingEntries.push(r);
        else txEntries.push(r);
    }

    const ldList = [];
    if (openingEntries.length > 0) {
        let opDr = 0, opCr = 0;
        openingEntries.forEach(r => { opDr += r.dr; opCr += r.cr; });
        const netOp = opDr - opCr;
        ldList.push({
            d: '2026-04-01',
            v: '',
            t: 'OB',
            r: 'OPENING BALANCE',
            dr: netOp > 0 ? netOp : 0,
            cr: netOp < 0 ? Math.abs(netOp) : 0,
            vno: '',
            rmk: openingEntries.length > 1 ? 'Consolidated' : (openingEntries[0].rmk || '')
        });
    }
    txEntries.forEach(r => ldList.push(r));

    let totDr = 0, totCr = 0, running = 0;
    ldList.forEach(r => {
        totDr += r.dr;
        totCr += r.cr;
        running += (r.dr - r.cr);
        if (Math.abs(running) < 0.01) running = 0;
        r.bal = running;
    });
    if (Math.abs(running) < 0.01) running = 0;

    const closingAmt = ldList.length > 0
        ? running
        : (Number(custData && (custData.netBalance ?? custData.b)) || 0);
    const closingSide = ldList.length > 0
        ? (closingAmt >= 0 ? 'Dr' : 'Cr')
        : String((custData && (custData.drCr || custData.d)) || 'Dr');

    return { rows: ldList, totDr, totCr, closingAmt, closingSide };
}

function buildFinishSalesData(repData) {
    const raw = Array.isArray(repData && repData.finishSales) ? repData.finishSales : [];
    const osRaw = Array.isArray(repData && repData.outstanding) ? repData.outstanding : [];
    const pendingMap = new Map();
    for (const o of osRaw) {
        const bno = String((o && (o.bno || o.bill)) || (Array.isArray(o) ? o[1] : '') || '').trim();
        if (bno) pendingMap.set(bno, calcLiveOverdueDays(o));
    }

    const filtered = raw.filter(r => !isCreditOrReturnSalesRow(r)).sort((a, b) =>
        String(b[0] || '').localeCompare(String(a[0] || '')) ||
        String(b[1] || '').localeCompare(String(a[1] || ''), undefined, { numeric: true, sensitivity: 'base' })
    );

    let totPcs = 0, totMtr = 0, totGross = 0, totBill = 0, totParcels = 0;
    const seenBill = new Set();
    const rows = filtered.map(r => {
        const billNo = String(r[1] || '').trim();
        const isFirst = !seenBill.has(billNo);
        seenBill.add(billNo);

        const pcs = Number(r[6]) || 0;
        const mtr = Number(r[7]) || 0;
        const rate = Number(r[8]) || 0;
        const gross = Number(r[9]) || 0;
        const billAmt = Number(r[10]) || 0;
        const parcels = parseInt(r[15] || '1', 10) || 1;

        totPcs += pcs;
        totMtr += mtr;
        totGross += gross;
        if (isFirst) {
            totBill += billAmt;
            totParcels += parcels;
        }

        let daysTxt = '';
        if (isFirst) {
            if (pendingMap.has(billNo)) {
                daysTxt = `${pendingMap.get(billNo)}d`;
            } else {
                const rawDt = String(r[11] || '').toLowerCase();
                if (rawDt.startsWith('paid:')) daysTxt = `${parseInt(rawDt.split(':')[1], 10) || 0}d`;
                else if (rawDt === 'due' || rawDt.includes('due')) daysTxt = `${calcLiveOverdueDays([r[0]])}d`;
                else daysTxt = 'Paid';
            }
        }

        return {
            isFirst,
            dt: isFirst ? String(r[0] || '') : '',
            billNo: isFirst ? billNo : '',
            screen: String(r[2] || ''),
            colour: String(r[3] || ''),
            pack: String(r[4] || ''),
            unit: String(r[5] || ''),
            pcs,
            mtr,
            rate,
            gross,
            billAmt: isFirst ? billAmt : 0,
            daysTxt,
            transport: isFirst ? String(r[12] || '') : '',
            lrNo: isFirst ? String(r[13] || '') : '',
            dest: isFirst ? String(r[14] || '') : ''
        };
    });

    const avgRate = totMtr > 0 ? (totGross / totMtr) : (totPcs > 0 ? (totGross / totPcs) : 0);
    return {
        rows,
        billCount: seenBill.size,
        totPcs,
        totMtr,
        avgRate,
        totGross,
        totBill,
        totParcels
    };
}

function buildLrDispatchData(repData) {
    const raw = Array.isArray(repData && repData.finishSales) ? repData.finishSales : [];
    const billMap = new Map();
    for (const r of raw) {
        if (isCreditOrReturnSalesRow(r)) continue;
        const billNo = String(r[1] || '').trim();
        if (!billMap.has(billNo)) {
            billMap.set(billNo, {
                dt: String(r[0] || ''),
                billNo,
                parcels: String(r[15] || '1').trim() || '1',
                pcs: 0,
                mts: 0,
                netAmt: Number(r[10] || 0) || 0,
                transport: String(r[12] || 'Direct').trim() || 'Direct',
                lrNo: String(r[13] || '-').trim() || '-',
                dest: String(r[14] || '-').trim() || '-',
                haste: String(r[16] || '-').trim() || '-'
            });
        }
        const b = billMap.get(billNo);
        b.pcs += (Number(r[6]) || 0);
        b.mts += (Number(r[7]) || 0);
        const net = Number(r[10]) || 0;
        if (net > b.netAmt) b.netAmt = net;
    }

    const rows = Array.from(billMap.values()).sort((a, b) =>
        String(b.dt).localeCompare(String(a.dt)) ||
        String(b.billNo).localeCompare(String(a.billNo), undefined, { numeric: true, sensitivity: 'base' })
    );
    let totPcs = 0, totMts = 0, totNet = 0, totParcels = 0;
    rows.forEach(b => {
        totPcs += b.pcs;
        totMts += b.mts;
        totNet += b.netAmt;
        totParcels += (parseInt(b.parcels, 10) || 1);
    });
    return { rows, totPcs, totMts, totNet, totParcels };
}

function buildSingleBillData(repData, custData, rawBillNo) {
    const queryClean = String(rawBillNo || '').trim().toUpperCase();
    if (!queryClean) return null;
    const allowCreditQuery = /(?:CS|GR|CN|CR|DN|DR)/.test(queryClean);
    const isCreditBillKey = (kUp) => (
        kUp.includes('/CS') || kUp.includes('/GR') || kUp.includes('/CN') || kUp.includes('/CR') ||
        kUp.endsWith('CS') || kUp.endsWith('GR') || /^CN/.test(kUp)
    );

    const billsDict = (repData && repData.bills && typeof repData.bills === 'object') ? repData.bills : {};
    let bArr = billsDict[rawBillNo] || billsDict[queryClean] || null;
    let matchedKey = bArr ? (billsDict[rawBillNo] ? rawBillNo : queryClean) : '';
    if (bArr && !allowCreditQuery && isCreditBillKey(matchedKey.toUpperCase())) {
        bArr = null;
        matchedKey = '';
    }

    if (!bArr) {
        const digits = queryClean.replace(/\D/g, '');
        for (const k of Object.keys(billsDict)) {
            const up = k.toUpperCase();
            if (!allowCreditQuery && isCreditBillKey(up)) continue;
            if (up === queryClean || up.endsWith('/' + queryClean) || (digits && k.replace(/\D/g, '') === digits)) {
                bArr = billsDict[k];
                matchedKey = k;
                break;
            }
        }
    }

    const fsRaw = Array.isArray(repData && repData.finishSales) ? repData.finishSales : [];
    const digits = queryClean.replace(/\D/g, '');
    const fsMatches = fsRaw.filter(r => {
        if (!Array.isArray(r)) return false;
        if (!allowCreditQuery && isCreditOrReturnSalesRow(r)) return false;
        const rBill = String(r[1] || '').trim().toUpperCase();
        return rBill === queryClean || (matchedKey && rBill === matchedKey.toUpperCase()) || rBill.endsWith('/' + queryClean) || (digits && rBill.replace(/\D/g, '') === digits);
    });

    if (!bArr && fsMatches.length === 0) return null;

    const billNo = String((Array.isArray(bArr) && bArr[0]) || matchedKey || (fsMatches[0] && fsMatches[0][1]) || rawBillNo).trim();
    const dt = String((Array.isArray(bArr) && bArr[1]) || (fsMatches[0] && fsMatches[0][0]) || '').trim();
    const transport = String((Array.isArray(bArr) && bArr[6]) || (fsMatches[0] && fsMatches[0][12]) || 'Direct').trim();
    const lrNo = String((Array.isArray(bArr) && bArr[7]) || (fsMatches[0] && fsMatches[0][13]) || 'N/A').trim();
    const parcels = String((Array.isArray(bArr) && bArr[9]) || (fsMatches[0] && fsMatches[0][15]) || '1').trim();
    const haste = String((Array.isArray(bArr) && bArr[13]) || (fsMatches[0] && fsMatches[0][16]) || '').trim();

    const osRaw = Array.isArray(repData && repData.outstanding) ? repData.outstanding : [];
    const isInOs = osRaw.some(o => String((o && (o.bno || o.bill)) || (Array.isArray(o) ? o[1] : '') || '').trim().toUpperCase() === billNo.toUpperCase());
    const paidFlag = (Array.isArray(bArr) && bArr[21] === 'Y' && !isInOs) ? 'Paid' : (isInOs ? 'Unpaid' : (String((fsMatches[0] && fsMatches[0][11]) || '').toLowerCase().startsWith('paid') ? 'Paid' : 'Unpaid'));

    let items = [];
    if (Array.isArray(bArr) && Array.isArray(bArr[23]) && bArr[23].length > 0) {
        items = bArr[23].map((it, idx) => ({
            sr: idx + 1,
            quality: String(it[0] || 'SAREE').trim(),
            colour: String(it[1] || '-').trim(),
            pack: String(it[2] || '-').trim(),
            unit: String(it[3] || 'PCS').trim(),
            pcs: Number(it[4]) || 0,
            mts: Number(it[5]) || 0,
            rate: Number(it[6]) || 0,
            amt: Number(it[7]) || 0
        }));
    } else {
        items = fsMatches.map((r, idx) => ({
            sr: idx + 1,
            quality: String(r[2] || 'SAREE').trim(),
            colour: String(r[3] || '-').trim(),
            pack: String(r[4] || '-').trim(),
            unit: String(r[5] || 'PCS').trim(),
            pcs: Number(r[6]) || 0,
            mts: Number(r[7]) || 0,
            rate: Number(r[8]) || 0,
            amt: Number(r[9]) || 0
        }));
    }

    const grossAmt = (Array.isArray(bArr) && Number(bArr[14])) || items.reduce((a, it) => a + it.amt, 0);
    const gstAmt = (Array.isArray(bArr) && bArr[19] !== undefined) ? Number(bArr[19]) || 0 : 0;
    const netAmt = (Array.isArray(bArr) && Number(bArr[20])) || (fsMatches[0] && Number(fsMatches[0][10])) || (grossAmt + gstAmt);
    const totPcs = items.reduce((a, it) => a + it.pcs, 0);
    const totMts = items.reduce((a, it) => a + it.mts, 0);
    const dtStatus = String((Array.isArray(bArr) && bArr[22]) || (fsMatches[0] && fsMatches[0][11]) || '').trim();
    const docKind = typeof getBillDocKind === 'function' ? getBillDocKind(billNo, dtStatus) : 'bill';

    return { billNo, dt, transport, lrNo, parcels, haste, paidFlag, docKind, items, grossAmt, gstAmt, netAmt, totPcs, totMts };
}

function drawReportHeader(doc, bannerTitle, partyMeta, dtRangeText) {
    doc.save();
    doc.rect(MARGIN, 12, CONTENT_W, 19).fill(HEX.bannerBg);
    doc.fillColor(HEX.bannerText).font('Helvetica-Bold').fontSize(TYPO.bannerSize);
    doc.text(cleanPdfText(bannerTitle), MARGIN, 17, { width: CONTENT_W, align: 'center', lineBreak: false });

    const line1 = `PARTY: ${partyMeta.name}${partyMeta.partyAddrCity ? '   |   ' + partyMeta.partyAddrCity : ''}`;
    const line2 = `PH: ${partyMeta.phoneStr}    |    GST: ${partyMeta.gstStr}    |    ${cleanPdfText(dtRangeText || 'Dates: All Dates')}`;

    doc.font('Helvetica-Bold').fontSize(TYPO.partyLineSize);
    const l1H = doc.heightOfString(line1, { width: CONTENT_W - 14 });
    doc.font('Helvetica').fontSize(TYPO.metaLineSize);
    const l2H = doc.heightOfString(line2, { width: CONTENT_W - 14 });

    const boxH = 8 + l1H + 2 + l2H + 6;
    doc.rect(MARGIN, 31, CONTENT_W, boxH).fillAndStroke(HEX.subBoxBg, HEX.subBoxBorder);

    doc.fillColor(HEX.subBoxTitle).font('Helvetica-Bold').fontSize(TYPO.partyLineSize);
    doc.text(line1, MARGIN + 6, 36, { width: CONTENT_W - 12 });

    doc.fillColor(HEX.subBoxMeta).font('Helvetica').fontSize(TYPO.metaLineSize);
    doc.text(line2, MARGIN + 6, 36 + l1H + 2, { width: CONTENT_W - 12 });
    doc.restore();

    return 31 + boxH + 6;
}

function drawGridTable(doc, startY, columns, bodyRows, footerRows) {
    const totalWeight = columns.reduce((s, c) => s + (c.weight || 1), 0);
    const colWidths = columns.map(c => (c.weight / totalWeight) * CONTENT_W);
    const colX = [];
    let curX = MARGIN;
    for (const w of colWidths) {
        colX.push(curX);
        curX += w;
    }

    const tblTypo = getTableTypography(columns.length);
    const fontSize = tblTypo.fontSize;
    const padX = tblTypo.cellPadding;
    const padY = tblTypo.cellPadding + 0.4;
    const maxY = PAGE_H - 24;

    function measureRowHeight(cells, fontName, fSize) {
        doc.font(fontName).fontSize(fSize);
        let maxH = fSize + 2;
        for (let i = 0; i < columns.length; i++) {
            const cellObj = cells[i];
            const txt = cleanPdfText(typeof cellObj === 'object' && cellObj !== null ? cellObj.text : cellObj);
            if (!txt) continue;
            const h = doc.heightOfString(txt, { width: Math.max(8, colWidths[i] - (padX * 2)) });
            if (h > maxH) maxH = h;
        }
        return Math.ceil(maxH + (padY * 2));
    }

    function drawRow(cells, y, rowH, defaultStyle) {
        for (let i = 0; i < columns.length; i++) {
            const c = columns[i];
            const cellObj = (typeof cells[i] === 'object' && cells[i] !== null) ? cells[i] : { text: cells[i] };
            const bg = cellObj.bg || defaultStyle.bg || '#ffffff';
            const fg = cellObj.color || defaultStyle.color || HEX.tableText;
            const fName = cellObj.bold || defaultStyle.bold ? 'Helvetica-Bold' : 'Helvetica';
            const align = cellObj.align || c.align || 'left';
            const txt = cleanPdfText(cellObj.text);

            doc.save();
            doc.rect(colX[i], y, colWidths[i], rowH).fill(bg);
            doc.lineWidth(0.45).strokeColor(defaultStyle.border || HEX.tableBorder).rect(colX[i], y, colWidths[i], rowH).stroke();
            if (txt) {
                doc.fillColor(fg).font(fName).fontSize(defaultStyle.fontSize || fontSize);
                doc.text(txt, colX[i] + padX, y + padY, {
                    width: Math.max(8, colWidths[i] - (padX * 2)),
                    align
                });
            }
            doc.restore();
        }
    }

    function drawSpannedFooterRow(rowSpec, y) {
        const flatCells = [];
        let cursor = 0;
        for (const spec of rowSpec.cells) {
            const span = Math.max(1, Number(spec.colSpan) || 1);
            let w = 0;
            for (let k = 0; k < span && (cursor + k) < colWidths.length; k++) {
                w += colWidths[cursor + k];
            }
            flatCells.push({ x: colX[cursor], w, spec });
            cursor += span;
        }
        const fSize = fontSize + 0.3;
        doc.font('Helvetica-Bold').fontSize(fSize);
        let maxH = fSize + 3;
        for (const fc of flatCells) {
            const txt = cleanPdfText(fc.spec.text);
            if (!txt) continue;
            const h = doc.heightOfString(txt, { width: Math.max(8, fc.w - (padX * 2)) });
            if (h > maxH) maxH = h;
        }
        const rowH = Math.ceil(maxH + (padY * 2) + 1);
        if (y + rowH > maxY) {
            doc.addPage();
            y = 16;
            const hH = measureRowHeight(columns.map(c => c.label), 'Helvetica-Bold', fontSize);
            drawRow(columns.map(c => ({ text: c.label, align: c.align })), y, hH, { bg: HEX.tableHeadBg, color: HEX.tableHeadText, bold: true });
            y += hH;
        }
        for (const fc of flatCells) {
            const bg = fc.spec.bg || rowSpec.bg || HEX.defaultFootBg;
            const fg = fc.spec.color || rowSpec.color || HEX.defaultFootText;
            const border = fc.spec.border || rowSpec.border || HEX.tableBorder;
            doc.save();
            doc.rect(fc.x, y, fc.w, rowH).fill(bg);
            doc.lineWidth(0.5).strokeColor(border).rect(fc.x, y, fc.w, rowH).stroke();
            const txt = cleanPdfText(fc.spec.text);
            if (txt) {
                doc.fillColor(fg).font('Helvetica-Bold').fontSize(fSize);
                doc.text(txt, fc.x + padX, y + padY + 0.5, {
                    width: Math.max(8, fc.w - (padX * 2)),
                    align: fc.spec.align || 'left'
                });
            }
            doc.restore();
        }
        return y + rowH;
    }

    let curY = startY;
    const headCells = columns.map(c => ({ text: c.label, align: c.align }));
    const headH = measureRowHeight(headCells, 'Helvetica-Bold', fontSize);

    if (curY + headH > maxY) {
        doc.addPage();
        curY = 16;
    }
    drawRow(headCells, curY, headH, { bg: HEX.tableHeadBg, color: HEX.tableHeadText, bold: true });
    curY += headH;

    for (let rIdx = 0; rIdx < bodyRows.length; rIdx++) {
        const row = bodyRows[rIdx];
        const rowH = measureRowHeight(row, 'Helvetica', fontSize);
        if (curY + rowH > maxY) {
            doc.addPage();
            curY = 16;
            drawRow(headCells, curY, headH, { bg: HEX.tableHeadBg, color: HEX.tableHeadText, bold: true });
            curY += headH;
        }
        drawRow(row, curY, rowH, { bg: rIdx % 2 === 0 ? '#ffffff' : HEX.tableRowAlt, color: HEX.tableText, bold: false });
        curY += rowH;
    }

    if (Array.isArray(footerRows)) {
        for (const fRow of footerRows) {
            curY = drawSpannedFooterRow(fRow, curY);
        }
    }

    return curY;
}

function drawBankAndQrBox(doc, afterTableY, qrPngBuffer, upiInfo, opts) {
    const hideRemark = Boolean(opts && opts.hideRemark);
    const bankBoxH = BANK.boxHeight;
    let bankBoxY = afterTableY + 10;
    if (bankBoxY + bankBoxH > PAGE_H - 22) {
        doc.addPage();
        bankBoxY = 20;
    }

    doc.save();
    doc.lineWidth(0.6).roundedRect(MARGIN, bankBoxY, CONTENT_W, bankBoxH, 4).fillAndStroke(HEX.bankBoxBg, HEX.bankBoxBorder);

    doc.fillColor(HEX.bankTitle).font('Helvetica-Bold').fontSize(TYPO.bankHeaderSize);
    doc.text(BANK.header, MARGIN + 8, bankBoxY + 8, { lineBreak: false });

    doc.fillColor(HEX.bankText).font('Helvetica-Bold').fontSize(TYPO.bankTextSize);
    doc.text(BANK.acLine, MARGIN + 8, bankBoxY + 21, { lineBreak: false });
    doc.text(BANK.numIfscLine, MARGIN + 8, bankBoxY + 33, { lineBreak: false });

    let upiDisplayLine = 'Tap Box to Pay UPI: ' + BANK.upiId + '  (Scan QR or Tap)';
    if (upiInfo && upiInfo.amount > 0) {
        upiDisplayLine = hideRemark
            ? `Tap Box to Pay UPI: ${BANK.upiId}  |  Amt: Rs. ${fmtInd(upiInfo.amount, 2)}`
            : `Tap Box to Pay UPI: ${BANK.upiId}  |  Amt: Rs. ${fmtInd(upiInfo.amount, 2)} (${upiInfo.remark || ''})`;
    } else if (upiInfo && upiInfo.overLimit) {
        upiDisplayLine = `Tap Box to Pay UPI: ${BANK.upiId}  |  Open Amt (<=Rs. 1L UPI; NEFT/RTGS >1L)`;
    } else if (!hideRemark && upiInfo && upiInfo.remark) {
        upiDisplayLine = `Tap Box to Pay UPI: ${BANK.upiId}  |  Note: ${upiInfo.remark}`;
    }
    doc.fillColor(HEX.bankUpi).font('Helvetica-Bold').fontSize(7.1);
    doc.text(cleanPdfText(upiDisplayLine), MARGIN + 8, bankBoxY + 46, {
        width: CONTENT_W - (BANK.qrSize + 24),
        underline: true,
        lineBreak: false
    });

    if (qrPngBuffer) {
        doc.image(qrPngBuffer, PAGE_W - MARGIN - (BANK.qrSize + 7), bankBoxY + 5, { width: BANK.qrSize, height: BANK.qrSize });
    }
    doc.link(MARGIN, bankBoxY, CONTENT_W, bankBoxH, (upiInfo && upiInfo.uri) ? upiInfo.uri : BANK.upiUri);
    doc.restore();
}

function stampAllPageFooters(doc, genDateTimeStr) {
    const range = doc.bufferedPageRange();
    const total = range.count;
    for (let i = range.start; i < range.start + total; i++) {
        doc.switchToPage(i);
        doc.save();
        doc.lineWidth(0.4).strokeColor(HEX.footerRule).moveTo(MARGIN, PAGE_H - 16).lineTo(PAGE_W - MARGIN, PAGE_H - 16).stroke();
        doc.fillColor(HEX.footerText).font('Helvetica').fontSize(TYPO.footerSize);
        doc.text(`Generated: ${genDateTimeStr}`, MARGIN, PAGE_H - 11, { lineBreak: false });
        doc.text(`Page ${i + 1} of ${total}  |  Durga Sarees`, MARGIN, PAGE_H - 11, {
            width: CONTENT_W,
            align: 'right',
            lineBreak: false
        });
        doc.restore();
    }
}

async function generatePartyReportPdfBuffer(reportType, context) {
    const { repData, custData, partyCode, partyName, phone10, billNo, firmCode } = context;
    const partyMeta = resolvePartyPdfHeader(
        custData,
        repData && repData.bills,
        partyName || partyCode || 'Party',
        phone10
    );
    const genDateTimeStr = fmtIstGenDateTime();
    const qrPng = await getUpiQrPngBuffer();

    const doc = new PDFDocument({
        size: 'A4',
        layout: 'portrait',
        margin: 0,
        compress: true,
        bufferPages: true,
        info: {
            Title: `Durga Sarees - ${reportType.toUpperCase()} Report (${partyMeta.name})`,
            Author: 'Durga Sarees'
        }
    });

    const chunks = [];
    doc.on('data', c => chunks.push(c));
    const endPromise = new Promise((resolve, reject) => {
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);
    });

    let caption = '';
    let safeSuffix = reportType.toUpperCase();
    let hasRecords = true;

    if (reportType === 'os') {
        const os = buildOsData(repData, custData);
        const startY = drawReportHeader(doc, getBannerTitle('os', firmCode), partyMeta, 'Dates: All Dates');
        let afterY = startY;
        if (os.rows.length > 0) {
            const bodyRows = os.rows.map(r => [
                fmtPdfDateShort(r.dt),
                { text: r.bno, bold: true, color: HEX.accentBlue },
                fmtInd(r.bamt, 2),
                fmtInd(r.ret, 2),
                fmtInd(r.grpend, 2),
                { text: fmtInd(r.paid, 2), color: HEX.accentGreen },
                { text: fmtInd(r.pamt, 2), bold: true, color: HEX.accentRed, bg: HEX.pinkCellBg },
                { text: String(r.du || 0), bold: true, color: HEX.subBoxTitle, align: 'center' },
                r.ct,
                r.ag
            ]);
            const footerRows = [{
                bg: HEX.osFootBg,
                color: HEX.osFootText,
                border: HEX.osFootBorder,
                cells: [
                    { colSpan: 2, text: 'GRAND TOTAL', align: 'center' },
                    { colSpan: 1, text: `Rs. ${fmtInd(os.totNet, 2)}`, align: 'right' },
                    { colSpan: 1, text: os.totRet ? `-Rs. ${fmtInd(Math.abs(os.totRet), 2)}` : '0.00', align: 'right' },
                    { colSpan: 1, text: '0.00', align: 'right' },
                    { colSpan: 1, text: os.totPaid ? `-Rs. ${fmtInd(Math.abs(os.totPaid), 2)}` : '0.00', align: 'right' },
                    { colSpan: 1, text: `Rs. ${fmtInd(os.totPend, 2)}`, align: 'right', color: HEX.accentRed },
                    { colSpan: 1, text: String(os.avgDays), align: 'center' },
                    { colSpan: 2, text: `${os.rows.length} Pending Bill(s)`, align: 'center' }
                ]
            }];
            afterY = drawGridTable(doc, startY, TABLE_COLUMNS.os, bodyRows, footerRows);
            caption = buildWhatsAppCaption('os', { partyName: partyMeta.rawName, totPend: os.totPend, count: os.rows.length, maxDays: os.maxDays });
        } else {
            const balTxt = Math.abs(os.ledBal) > 0
                ? `Closing Ledger Balance: Rs. ${fmtInd(Math.abs(os.ledBal), 2)} ${os.ledSide}`
                : 'Account Clear -- Rs. 0.00 Pending';
            doc.save();
            doc.rect(MARGIN, startY, CONTENT_W, 38).fillAndStroke('#f0fdf4', '#86efac');
            doc.fillColor('#15803d').font('Helvetica-Bold').fontSize(10);
            doc.text('NO PENDING OUTSTANDING BILLS', MARGIN + 10, startY + 9, { width: CONTENT_W - 20, align: 'center' });
            doc.fillColor(HEX.subBoxMeta).font('Helvetica').fontSize(8.5);
            doc.text(balTxt, MARGIN + 10, startY + 23, { width: CONTENT_W - 20, align: 'center' });
            doc.restore();
            afterY = startY + 42;
            const waBalText = Math.abs(os.ledBal) > 0 ? `₹ ${fmtInd(Math.round(Math.abs(os.ledBal)))} ${os.ledSide}` : '₹ 0 (Clear)';
            caption = buildWhatsAppCaption('os', { partyName: partyMeta.rawName, count: 0, waBalText });
        }
        const osUpiAmount = os.rows.length > 0 ? os.totPend : (os.ledSide === 'Dr' ? Math.abs(os.ledBal) : 0);
        const osUpiInfo = buildDynamicUpiUri({
            amount: osUpiAmount,
            partyName: partyMeta.rawName,
            station: (custData && (custData.ct || custData.station)) || ''
        });
        const osQrPng = osUpiInfo && osUpiInfo.uri ? await getUpiQrPngBuffer(osUpiInfo.uri).catch(() => qrPng) : qrPng;
        drawBankAndQrBox(doc, afterY, osQrPng, osUpiInfo);
        safeSuffix = 'OS_Report';
    } else if (reportType === 'ledger') {
        const ld = buildLedgerData(repData, custData, firmCode || 'DS');
        const startY = drawReportHeader(doc, getBannerTitle('ledger', firmCode), partyMeta, 'Dates: 01-04-26 to Current');
        let afterY = startY;
        const rowsToShow = ld.rows.length > 260 ? ld.rows.slice(-260) : ld.rows;
        if (rowsToShow.length > 0) {
            const bodyRows = rowsToShow.map(r => {
                const balTxt = r.bal !== 0 ? `${fmtInd(Math.abs(r.bal), 2)} ${r.bal > 0 ? 'Dr' : 'Cr'}` : '0.00';
                return [
                    fmtPdfDateShort(r.d),
                    r.v,
                    { text: r.r, bold: true },
                    { text: r.dr > 0 ? fmtInd(r.dr, 2) : '0.00', bold: r.dr > 0, color: r.dr > 0 ? HEX.accentRed : HEX.muted },
                    { text: r.cr > 0 ? fmtInd(r.cr, 2) : '0.00', bold: r.cr > 0, color: r.cr > 0 ? HEX.accentGreen : HEX.muted },
                    { text: balTxt, bold: true },
                    r.vno,
                    r.rmk
                ];
            });
            const closingStr = ld.closingAmt !== 0
                ? `Rs. ${fmtInd(Math.abs(ld.closingAmt), 2)} ${ld.closingSide}`
                : 'Rs. 0.00';
            const footerRows = [
                {
                    bg: HEX.defaultFootBg,
                    color: HEX.defaultFootText,
                    cells: [
                        { colSpan: 3, text: 'TRANSACTION TOTAL', align: 'center' },
                        { colSpan: 1, text: `Rs. ${fmtInd(ld.totDr, 2)}`, align: 'right', color: HEX.accentRed },
                        { colSpan: 1, text: `Rs. ${fmtInd(ld.totCr, 2)}`, align: 'right', color: HEX.accentGreen },
                        { colSpan: 3, text: ld.rows.length > 260 ? `Showing latest 260 of ${ld.rows.length} entries` : `${ld.rows.length} Entries`, align: 'center' }
                    ]
                },
                {
                    bg: HEX.ledgerCloseBg,
                    color: HEX.ledgerCloseText,
                    cells: [
                        { colSpan: 3, text: 'CLOSING BALANCE', align: 'center' },
                        { colSpan: 2, text: closingStr, align: 'right', color: ld.closingAmt > 0 ? HEX.accentRed : HEX.accentGreen },
                        { colSpan: 3, text: '', align: 'left' }
                    ]
                }
            ];
            afterY = drawGridTable(doc, startY, TABLE_COLUMNS.ledger, bodyRows, footerRows);
        } else {
            doc.save();
            doc.rect(MARGIN, startY, CONTENT_W, 38).fillAndStroke(HEX.tableRowAlt, HEX.tableBorder);
            doc.fillColor(HEX.tableHeadText).font('Helvetica-Bold').fontSize(9.5);
            doc.text(
                `CLOSING BALANCE: Rs. ${fmtInd(Math.abs(ld.closingAmt), 2)} ${ld.closingSide} (No recent ledger vouchers)`,
                MARGIN + 10, startY + 14, { width: CONTENT_W - 20, align: 'center' }
            );
            doc.restore();
            afterY = startY + 42;
        }
        drawBankAndQrBox(doc, afterY, qrPng);
        const waBal = `₹ ${fmtInd(Math.round(Math.abs(ld.closingAmt)))} ${ld.closingSide}`;
        caption = buildWhatsAppCaption('ledger', { partyName: partyMeta.rawName, waBal, totDr: ld.totDr, totCr: ld.totCr });
        safeSuffix = 'Ledger_Statement';
    } else if (reportType === 'sales') {
        const fs = buildFinishSalesData(repData);
        if (fs.rows.length === 0) hasRecords = false;
        const startY = drawReportHeader(doc, getBannerTitle('sales', firmCode), partyMeta, 'Dates: All Dates');
        if (fs.rows.length > 0) {
            const showRows = fs.rows.slice(0, 180);
            const bodyRows = showRows.map(r => [
                fmtPdfDateShort(r.dt),
                { text: r.billNo, bold: Boolean(r.billNo), color: HEX.accentBlue },
                { text: r.screen, bold: true },
                r.colour,
                r.pack,
                r.unit,
                r.pcs ? fmtInd(r.pcs) : '-',
                r.mtr ? fmtInd(r.mtr, 2) : '-',
                r.rate ? fmtInd(r.rate, 2) : '-',
                r.gross ? fmtInd(Math.round(r.gross)) : '-',
                { text: (r.isFirst && r.billAmt) ? fmtInd(Math.round(r.billAmt)) : '', bold: true },
                { text: r.daysTxt, align: 'center', color: r.daysTxt === 'Paid' ? HEX.accentGreen : HEX.accentRed, bold: Boolean(r.daysTxt) },
                r.transport,
                r.lrNo
            ]);
            const footerRows = [{
                bg: HEX.salesFootBg,
                color: HEX.salesFootText,
                border: HEX.salesFootBorder,
                cells: [
                    { colSpan: 6, text: `GRAND TOTAL (${fs.billCount} Bills${fs.rows.length > 180 ? ', Latest 180 rows' : ''})`, align: 'center' },
                    { colSpan: 1, text: fmtInd(fs.totPcs), align: 'right' },
                    { colSpan: 1, text: fmtInd(fs.totMtr, 2), align: 'right' },
                    { colSpan: 1, text: fmtInd(fs.avgRate, 2), align: 'right' },
                    { colSpan: 1, text: `Rs. ${fmtInd(Math.round(fs.totGross))}`, align: 'right' },
                    { colSpan: 1, text: `Rs. ${fmtInd(Math.round(fs.totBill))}`, align: 'right' },
                    { colSpan: 3, text: `Total Parcels: ${fs.totParcels}`, align: 'center' }
                ]
            }];
            const afterY = drawGridTable(doc, startY, TABLE_COLUMNS.sales, bodyRows, footerRows);
            drawBankAndQrBox(doc, afterY, qrPng);
            caption = buildWhatsAppCaption('sales', { partyName: partyMeta.rawName, billCount: fs.billCount, totPcs: fs.totPcs, totBill: fs.totBill });
        } else {
            doc.save();
            doc.rect(MARGIN, startY, CONTENT_W, 34).fillAndStroke(HEX.tableRowAlt, HEX.tableBorder);
            doc.fillColor(HEX.subBoxMeta).font('Helvetica-Bold').fontSize(9.5);
            doc.text('No Finish Sales records found for this party.', MARGIN + 10, startY + 12, { width: CONTENT_W - 20, align: 'center' });
            doc.restore();
            drawBankAndQrBox(doc, startY + 38, qrPng);
            caption = buildWhatsAppCaption('sales', { partyName: partyMeta.rawName, billCount: 0 });
        }
        safeSuffix = 'Finish_Sales_Report';
    } else if (reportType === 'lr') {
        const lr = buildLrDispatchData(repData);
        if (lr.rows.length === 0) hasRecords = false;
        const startY = drawReportHeader(doc, getBannerTitle('lr', firmCode), partyMeta, 'Dates: All Dates');
        if (lr.rows.length > 0) {
            const showRows = lr.rows.slice(0, 120);
            const bodyRows = showRows.map(b => [
                fmtPdfDateShort(b.dt),
                { text: b.billNo, bold: true, color: HEX.accentBlue },
                { text: b.parcels, align: 'center' },
                fmtInd(b.pcs),
                fmtInd(b.mts, 2),
                { text: fmtInd(Math.round(b.netAmt)), bold: true },
                b.transport,
                { text: b.lrNo, bold: true, color: HEX.bankUpi },
                b.dest,
                b.haste
            ]);
            const footerRows = [{
                bg: HEX.defaultFootBg,
                color: HEX.defaultFootText,
                cells: [
                    { colSpan: 2, text: `TOTAL (${lr.rows.length} Dispatches)`, align: 'center' },
                    { colSpan: 1, text: String(lr.totParcels), align: 'center' },
                    { colSpan: 1, text: fmtInd(lr.totPcs), align: 'right' },
                    { colSpan: 1, text: fmtInd(lr.totMts, 2), align: 'right' },
                    { colSpan: 1, text: `Rs. ${fmtInd(Math.round(lr.totNet))}`, align: 'right' },
                    { colSpan: 4, text: '', align: 'left' }
                ]
            }];
            const afterY = drawGridTable(doc, startY, TABLE_COLUMNS.lr, bodyRows, footerRows);
            drawBankAndQrBox(doc, afterY, qrPng);
            caption = buildWhatsAppCaption('lr', { partyName: partyMeta.rawName, latest: lr.rows[0] });
        } else {
            doc.save();
            doc.rect(MARGIN, startY, CONTENT_W, 34).fillAndStroke(HEX.tableRowAlt, HEX.tableBorder);
            doc.fillColor(HEX.subBoxMeta).font('Helvetica-Bold').fontSize(9.5);
            doc.text('No Transport / LR dispatches recorded yet.', MARGIN + 10, startY + 12, { width: CONTENT_W - 20, align: 'center' });
            doc.restore();
            drawBankAndQrBox(doc, startY + 38, qrPng);
            caption = buildWhatsAppCaption('lr', { partyName: partyMeta.rawName, latest: null });
        }
        safeSuffix = 'Transport_LR_Report';
    } else if (reportType === 'bill') {
        const b = buildSingleBillData(repData, custData, billNo);
        if (!b) {
            doc.end();
            await endPromise;
            return null;
        }
        const bKind = b.docKind || 'bill';
        const isCnOrDn = (bKind === 'cn' || bKind === 'dn');
        const noHdrLabel = bKind === 'cn' ? 'CR NOTE NO' : (bKind === 'dn' ? 'DR NOTE NO' : 'BILL NO');
        const startY = drawReportHeader(doc, getBannerTitle(bKind, firmCode, b.billNo), partyMeta, `${noHdrLabel}: #${b.billNo} | Date: ${fmtPdfDateShort(b.dt)}`);
        doc.save();
        doc.rect(MARGIN, startY, CONTENT_W, 24).fillAndStroke(HEX.tableRowAlt, HEX.tableBorder);
        doc.fillColor(HEX.bankText).font('Helvetica-Bold').fontSize(7.5);
        doc.text(
            cleanPdfText(`${noHdrLabel}: #${b.billNo}   |   DATE: ${fmtPdfDateShort(b.dt)}   |   ${isCnOrDn ? 'TYPE: ' + (bKind === 'cn' ? 'CREDIT NOTE' : 'DEBIT NOTE') : 'STATUS: ' + b.paidFlag.toUpperCase()}   |   PARCELS: ${b.parcels}`),
            MARGIN + 6, startY + 4, { width: CONTENT_W - 12, lineBreak: false }
        );
        doc.fillColor(HEX.subBoxMeta).font('Helvetica').fontSize(7.2);
        doc.text(
            cleanPdfText(`TRANSPORT: ${b.transport}   |   L/R NO: ${b.lrNo}${b.haste ? '   |   HASTE: ' + b.haste : ''}`),
            MARGIN + 6, startY + 14, { width: CONTENT_W - 12, lineBreak: false }
        );
        doc.restore();

        const bodyRows = b.items.map(it => [
            { text: String(it.sr), align: 'center' },
            { text: it.quality, bold: true },
            it.colour,
            it.pack,
            it.unit,
            fmtInd(it.pcs),
            it.mts ? fmtInd(it.mts, 2) : '-',
            it.rate ? fmtInd(it.rate, 2) : '-',
            { text: fmtInd(it.amt, 2), bold: true }
        ]);
        const netTotalLabel = bKind === 'cn' ? 'NET CREDIT AMOUNT' : (bKind === 'dn' ? 'NET DEBIT AMOUNT' : 'NET BILL AMOUNT');
        const footerRows = [
            {
                bg: HEX.defaultFootBg,
                color: HEX.defaultFootText,
                cells: [
                    { colSpan: 5, text: 'SUBTOTAL / GROSS', align: 'right' },
                    { colSpan: 1, text: fmtInd(b.totPcs), align: 'right' },
                    { colSpan: 1, text: b.totMts ? fmtInd(b.totMts, 2) : '-', align: 'right' },
                    { colSpan: 1, text: b.gstAmt > 0 ? `GST: Rs.${fmtInd(b.gstAmt, 2)}` : '', align: 'right' },
                    { colSpan: 1, text: `Rs. ${fmtInd(b.grossAmt, 2)}`, align: 'right' }
                ]
            },
            {
                bg: HEX.osFootBg,
                color: HEX.osFootText,
                border: HEX.osFootBorder,
                cells: [
                    { colSpan: 7, text: netTotalLabel, align: 'right' },
                    { colSpan: 2, text: `Rs. ${fmtInd(Math.round(b.netAmt), 2)}`, align: 'right', color: HEX.accentRed }
                ]
            }
        ];
        const afterY = drawGridTable(doc, startY + 28, TABLE_COLUMNS.bill, bodyRows, footerRows);
        if (!isCnOrDn) {
            const billUpiInfo = buildDynamicUpiUri({
                amount: b.netAmt,
                billNo: b.billNo,
                partyName: partyMeta.rawName,
                station: (custData && (custData.ct || custData.station)) || b.destination || ''
            });
            const billQrPng = billUpiInfo && billUpiInfo.uri ? await getUpiQrPngBuffer(billUpiInfo.uri).catch(() => qrPng) : qrPng;
            drawBankAndQrBox(doc, afterY, billQrPng, billUpiInfo, { hideRemark: true });
        }
        caption = buildWhatsAppCaption(bKind, {
            partyName: partyMeta.rawName,
            billNo: b.billNo,
            dt: b.dt,
            netAmt: b.netAmt,
            transport: b.transport,
            lrNo: b.lrNo,
            paidFlag: b.paidFlag
        });
        const cleanBnoSuffix = String(b.billNo).replace(/[^a-zA-Z0-9_-]+/g, '_');
        safeSuffix = bKind === 'cn' ? `CreditNote_${cleanBnoSuffix}` : (bKind === 'dn' ? `DebitNote_${cleanBnoSuffix}` : `Bill_${cleanBnoSuffix}`);
    }

    stampAllPageFooters(doc, genDateTimeStr);
    doc.end();
    const buffer = await endPromise;
    const cleanPartyFile = partyMeta.rawName.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 32) || 'Party';
    const filename = `DurgaSarees_${safeSuffix}_${cleanPartyFile}.pdf`;

    return { buffer, filename, caption, hasRecords, reportType };
}

async function uploadPdfToMetaMedia(pdfBuffer, filename, accessToken, phoneNumberId) {
    const form = new FormData();
    form.append('messaging_product', 'whatsapp');
    form.append('type', 'application/pdf');
    form.append('file', new Blob([pdfBuffer], { type: 'application/pdf' }), filename);

    const mediaUrl = `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(phoneNumberId)}/media`;
    const res = await fetch(mediaUrl, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${accessToken}`
        },
        body: form,
        signal: AbortSignal.timeout(20000)
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.id) {
        const errMsg = (json && json.error && json.error.message) || `Meta Media upload failed (${res.status})`;
        const err = new Error(errMsg);
        err.response = { data: json };
        throw err;
    }
    return String(json.id);
}

function normalizeReportTypes(rawList) {
    const valid = ['os', 'ledger', 'sales', 'lr', 'bill'];
    const out = [];
    for (const r of (Array.isArray(rawList) ? rawList : [rawList])) {
        const t = String(r || '').trim().toLowerCase();
        if (valid.includes(t) && !out.includes(t)) out.push(t);
    }
    return out;
}

async function sendErpPdfReports(opts) {
    const {
        db, admin, http, recipientId, chatId, phone10, waId, bsuid,
        partyCode, partyName, repData, custData,
        reportTypes, billNo, firmCode,
        isBot = true, staffName = 'Durga Bot', staffPhone = '', staffUid = '',
        extraChatFields = null
    } = opts;

    const accessToken = String(process.env.WA_ACCESS_TOKEN || '').trim();
    const phoneNumberId = String(process.env.WA_PHONE_NUMBER_ID || '').trim();
    if (!accessToken || !phoneNumberId) {
        throw new Error('Meta WhatsApp credentials (WA_ACCESS_TOKEN / WA_PHONE_NUMBER_ID) are not configured.');
    }

    const types = normalizeReportTypes(reportTypes);
    if (types.length === 0) throw new Error('No valid report types selected.');

    const billTokens = [];
    const seenBills = new Set();
    String(billNo || '').split(/[\s,;]+/).forEach(tok => {
        const clean = tok.trim();
        if (!clean) return;
        const up = clean.toUpperCase();
        if (!seenBills.has(up)) {
            seenBills.add(up);
            billTokens.push(clean);
        }
    });

    const nonBillTypes = types.filter(t => t !== 'bill');
    const getOrPrepareItem = async (reportType, singleBillNo) => {
        const cacheKey = buildPdfCacheKey(phoneNumberId, reportType, singleBillNo, firmCode, {
            repData, custData, partyCode, partyName
        });
        const cached = _pdfMediaCache.get(cacheKey);
        if (cached && (Date.now() - cached.ts) < PDF_MEDIA_CACHE_TTL_MS) {
            return Object.assign({}, cached, { cacheKey, singleBillNo, fromCache: true });
        }
        const built = await generatePartyReportPdfBuffer(reportType, {
            repData, custData, partyCode, partyName, phone10, billNo: singleBillNo, firmCode
        });
        if (!built) return null;
        return Object.assign({}, built, { cacheKey, singleBillNo, fromCache: false });
    };

    const nonBillPromise = Promise.all(nonBillTypes.map(t => getOrPrepareItem(t, '')));
    const billPromise = (types.includes('bill') || billTokens.length > 0)
        ? Promise.all(billTokens.map(async (bn) => ({
            billNo: bn,
            pdf: await getOrPrepareItem('bill', bn)
        })))
        : Promise.resolve([]);

    const [nonBillBuilt, billBuiltPairs] = await Promise.all([nonBillPromise, billPromise]);
    const missingBills = [];
    const builtList = nonBillBuilt.slice();
    for (const pair of billBuiltPairs) {
        if (pair.pdf) builtList.push(pair.pdf);
        else missingBills.push(pair.billNo);
    }

    const validBuilt = [];
    for (let i = 0; i < builtList.length; i++) {
        const item = builtList[i];
        if (!item) continue;
        if (builtList.length > 1 && !item.hasRecords && (item.reportType === 'sales' || item.reportType === 'lr')) {
            continue;
        }
        validBuilt.push(item);
    }
    if (validBuilt.length === 0 && builtList[0]) {
        validBuilt.push(builtList[0]);
    }
    if (validBuilt.length === 0) {
        return { sentCount: 0, results: [], missingBills, notFound: true };
    }

    const uploadedList = await Promise.all(validBuilt.map(async (item) => {
        if (item.fromCache && item.mediaId) return item;
        const mediaId = await uploadPdfToMetaMedia(item.buffer, item.filename, accessToken, phoneNumberId);
        if (_pdfMediaCache.size >= 300) {
            const oldestKey = _pdfMediaCache.keys().next().value;
            if (oldestKey) _pdfMediaCache.delete(oldestKey);
        }
        _pdfMediaCache.set(item.cacheKey, {
            ts: Date.now(),
            mediaId,
            filename: item.filename,
            caption: item.caption,
            hasRecords: item.hasRecords,
            reportType: item.reportType
        });
        return Object.assign({}, item, { mediaId });
    }));

    const graphMsgUrl = `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(phoneNumberId)}/messages`;
    const chatRef = db.collection('WhatsAppChats').doc(chatId);

    const sentItems = await Promise.all(uploadedList.map(async (origItem, idx) => {
        if (idx > 0) await new Promise(r => setTimeout(r, idx * 80));
        let item = origItem;
        const caption = String(item.caption || '').slice(0, 1024);
        const sendDocPayload = async (mediaId) => http.post(graphMsgUrl, {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: recipientId,
            type: 'document',
            document: { id: mediaId, filename: item.filename, caption }
        }, {
            headers: {
                Authorization: `Bearer ${accessToken}`,
                'Content-Type': 'application/json'
            },
            timeout: 15000
        });

        let metaRes;
        try {
            metaRes = await sendDocPayload(item.mediaId);
        } catch (sendErr) {
            if (item.fromCache) {
                _pdfMediaCache.delete(item.cacheKey);
                const freshBuilt = await generatePartyReportPdfBuffer(item.reportType, {
                    repData, custData, partyCode, partyName, phone10, billNo: item.singleBillNo || '', firmCode
                });
                const freshMediaId = await uploadPdfToMetaMedia(freshBuilt.buffer, freshBuilt.filename, accessToken, phoneNumberId);
                item = Object.assign({}, freshBuilt, { cacheKey: item.cacheKey, mediaId: freshMediaId, fromCache: false });
                _pdfMediaCache.set(item.cacheKey, {
                    ts: Date.now(),
                    mediaId: freshMediaId,
                    filename: item.filename,
                    caption: item.caption,
                    hasRecords: item.hasRecords,
                    reportType: item.reportType
                });
                metaRes = await sendDocPayload(freshMediaId);
            } else {
                throw sendErr;
            }
        }

        const metaData = metaRes.data || {};
        const wamid = String(
            (metaData.messages && metaData.messages[0] && metaData.messages[0].id) ||
            `pdf_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`
        );

        const nowMs = Date.now() + idx;
        const nowIso = new Date(nowMs).toISOString();
        const summary = caption || `[PDF: ${item.filename}]`;

        const msgDoc = {
            wamid,
            direction: 'outbound',
            type: 'document',
            text: summary,
            body: summary,
            mediaId: item.mediaId,
            filename: item.filename,
            reportType: item.reportType,
            to: String(recipientId),
            phone10: phone10 || '',
            staffName: String(staffName || (isBot ? 'Durga Bot' : 'Staff')),
            isBot: Boolean(isBot),
            status: 'sent',
            sentAtMs: nowMs,
            sentAt: nowIso,
            timestampMs: nowMs,
            timestamp: nowIso,
            createdAt: admin.firestore.FieldValue.serverTimestamp()
        };
        if (staffPhone) msgDoc.staffPhone = staffPhone;
        if (staffUid) msgDoc.staffUid = staffUid;

        return {
            reportType: item.reportType,
            filename: item.filename,
            mediaId: item.mediaId,
            wamid,
            msgDoc,
            nowMs,
            nowIso,
            summary
        };
    }));

    const results = sentItems.map(r => ({
        reportType: r.reportType,
        filename: r.filename,
        mediaId: r.mediaId,
        wamid: r.wamid
    }));
    const lastEntry = sentItems[sentItems.length - 1];
    const lastNowMs = lastEntry ? lastEntry.nowMs : Date.now();
    const lastNowIso = lastEntry ? lastEntry.nowIso : new Date(lastNowMs).toISOString();
    const lastSummary = lastEntry ? lastEntry.summary : '';

    const chatPatch = Object.assign({
        phone10: phone10 || '',
        waId: waId || '',
        lastMessage: (results.length > 1
            ? `📄 Sent ${results.length} ERP Report PDFs`
            : lastSummary).slice(0, 500),
        lastMessageAt: lastNowIso,
        lastMessageMs: lastNowMs,
        lastOutboundAt: lastNowIso,
        lastDirection: 'outbound',
        lastStaffName: String(staffName || (isBot ? 'Durga Bot' : 'Staff')),
        updatedAt: admin.firestore.FieldValue.serverTimestamp()
    }, extraChatFields || {});
    if (isBot) {
        chatPatch.lastBotReplyAtMs = lastNowMs;
        chatPatch.lastBotError = '';
    } else {
        chatPatch.lastManualOutboundMs = lastNowMs;
    }
    if (bsuid) chatPatch.bsuid = bsuid;
    if (partyCode) chatPatch.partyCode = String(partyCode);
    if (partyName) chatPatch.partyName = String(partyName);

    const batch = db.batch();
    sentItems.forEach(r => {
        batch.set(chatRef.collection('messages').doc(sanitizeMessageDocId(r.wamid)), r.msgDoc, { merge: true });
    });
    batch.set(chatRef, chatPatch, { merge: true });
    await batch.commit();

    return { sentCount: results.length, results, missingBills, notFound: false };
}

module.exports = {
    generatePartyReportPdfBuffer,
    uploadPdfToMetaMedia,
    sendErpPdfReports,
    normalizeReportTypes,
    buildSingleBillData,
    normalizePartyDocId,
    sanitizeMessageDocId,
    isCreditOrReturnSalesRow,
    unwrapFirestoreArrays
};
