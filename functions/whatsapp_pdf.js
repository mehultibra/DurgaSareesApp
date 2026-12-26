'use strict';

const PDFDocument = require('pdfkit');
const QRCode = require('qrcode');

const GRAPH_VERSION = 'v25.0';
const PAGE_W = 595.28; // A4 Portrait width in pt
const PAGE_H = 841.89; // A4 Portrait height in pt
const MARGIN = 14;
const CONTENT_W = PAGE_W - (MARGIN * 2); // 567.28 pt
const UPI_URI = 'upi://pay?pa=durgasarees@hdfcbank&pn=DURGA%20SAREES&cu=INR';

let _cachedUpiQrBuffer = null;
async function getUpiQrPngBuffer() {
    if (_cachedUpiQrBuffer) return _cachedUpiQrBuffer;
    _cachedUpiQrBuffer = await QRCode.toBuffer(UPI_URI, {
        type: 'png',
        width: 160,
        margin: 1,
        errorCorrectionLevel: 'M'
    });
    return _cachedUpiQrBuffer;
}

function sanitizeDocId(raw) {
    let s = String(raw || '').trim();
    if (!s) return 'unknown';
    s = s.replace(/\//g, '__SLASH__');
    s = s.replace(/^\.+/, '__DOT_');
    s = s.replace(/\.+$/, '_DOT__');
    s = s.replace(/  +/g, '__SP__');
    s = s.replace(/ /g, '_');
    return s;
}

function fmtPdfDateShort(val) {
    const s = String(val || '').trim();
    const mIso = s.match(/^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/);
    if (mIso) return `${mIso[3]}-${mIso[2]}-${mIso[1].slice(2)}`;
    const mDmy = s.match(/^(0[1-9]|[12]\d|3[01])[\/\-](0[1-9]|1[0-2])[\/\-](\d{2}|\d{4})$/);
    if (mDmy) return `${mDmy[1]}-${mDmy[2]}-${mDmy[3].length === 4 ? mDmy[3].slice(2) : mDmy[3]}`;
    return s;
}

function fmtIstGenDateTime() {
    const istMs = Date.now() + (19800 * 1000); // UTC + 05:30 IST
    const d = new Date(istMs);
    const dd = String(d.getUTCDate()).padStart(2, '0');
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    const yy = String(d.getUTCFullYear()).slice(-2);
    const hr = d.getUTCHours();
    const ampm = hr >= 12 ? 'PM' : 'AM';
    const hr12 = String(hr % 12 || 12).padStart(2, '0');
    const min = String(d.getUTCMinutes()).padStart(2, '0');
    return `${dd}-${mm}-${yy} ${hr12}:${min} ${ampm}`;
}

function fmtInd(val, decimals = 0) {
    const n = Number(val);
    if (!Number.isFinite(n)) return decimals > 0 ? '0.' + '0'.repeat(decimals) : '0';
    return n.toLocaleString('en-IN', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals
    });
}

function cleanPdfText(val) {
    return String(val == null ? '' : val)
        .replace(/₹\s*/g, 'Rs. ')
        .replace(/[^\x20-\x7E]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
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

function resolvePartyMeta({ partyName, partyCode, custData, repData, phone10 }) {
    const name = cleanPdfText((custData && (custData.name || custData.n)) || partyName || partyCode || 'Party');
    let billAddr = '';
    let billGst = '';
    const repBills = repData && repData.bills;
    if (repBills && typeof repBills === 'object') {
        for (const k of Object.keys(repBills)) {
            const br = repBills[k];
            if (Array.isArray(br)) {
                if (!billAddr && br[4] && String(br[4]).trim()) billAddr = String(br[4]).trim();
                if (!billGst && br[24] && String(br[24]).trim()) billGst = String(br[24]).trim();
                if (billAddr && billGst) break;
            }
        }
    }
    const rawAddr = String((custData && (custData.address || custData.a)) || billAddr || '').trim();
    const rawCity = String((custData && (custData.station || custData.ct)) || '').trim();
    const rawState = String((custData && (custData.state || custData.st)) || '').trim();
    const addrParts = [];
    if (rawAddr) addrParts.push(rawAddr);
    if (rawCity && (!rawAddr || rawAddr.toUpperCase().indexOf(rawCity.toUpperCase()) === -1)) addrParts.push(rawCity);
    if (rawState && rawState.toUpperCase() !== rawCity.toUpperCase() && (!rawAddr || rawAddr.toUpperCase().indexOf(rawState.toUpperCase()) === -1)) {
        addrParts.push(rawState);
    }
    const partyAddrCity = cleanPdfText(addrParts.join(', '));
    const phoneStr = cleanPdfText(
        (custData && (custData.phone || custData.p || (Array.isArray(custData.cleanPhones) && custData.cleanPhones[0])))
        || phone10
        || 'N/A'
    );
    const gstStr = cleanPdfText((custData && (custData.gst || custData.g)) || billGst || 'N/A');

    return { name, rawName: String((custData && (custData.name || custData.n)) || partyName || partyCode || 'Party').trim(), partyAddrCity, phoneStr, gstStr };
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

function buildLedgerData(repData, custData) {
    const raw = Array.isArray(repData && repData.ledger) ? repData.ledger : [];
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
    }).sort((a, b) => String(a.d).localeCompare(String(b.d)));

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

    // Fallback to custData closing balance when no ledger rows exist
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

    const filtered = raw.filter(r => {
        if (!Array.isArray(r)) return false;
        const st = String(r[11] || '').toUpperCase();
        const billNo = String(r[1] || '').trim().toUpperCase();
        if (!billNo || st === 'CN' || st.includes('CREDIT') || /^CN/.test(billNo)) return false;
        return true;
    }).sort((a, b) =>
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

    const avgRate = totPcs > 0 ? (totGross / totPcs) : 0;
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
        if (!Array.isArray(r)) continue;
        const st = String(r[11] || '').toUpperCase();
        const billNo = String(r[1] || '').trim();
        if (!billNo || st === 'CN' || st.includes('CREDIT') || /^CN/i.test(billNo)) continue;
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

    const billsDict = (repData && repData.bills && typeof repData.bills === 'object') ? repData.bills : {};
    let bArr = billsDict[rawBillNo] || billsDict[queryClean] || null;
    let matchedKey = bArr ? (billsDict[rawBillNo] ? rawBillNo : queryClean) : '';

    if (!bArr) {
        const digits = queryClean.replace(/\D/g, '');
        for (const k of Object.keys(billsDict)) {
            const up = k.toUpperCase();
            if (up === queryClean || up.endsWith('/' + queryClean) || (digits && k.replace(/\D/g, '') === digits)) {
                bArr = billsDict[k];
                matchedKey = k;
                break;
            }
        }
    }

    // Also inspect finishSales items for that bill
    const fsRaw = Array.isArray(repData && repData.finishSales) ? repData.finishSales : [];
    const digits = queryClean.replace(/\D/g, '');
    const fsMatches = fsRaw.filter(r => {
        if (!Array.isArray(r)) return false;
        const rBill = String(r[1] || '').trim().toUpperCase();
        return rBill === queryClean || rBill === matchedKey.toUpperCase() || rBill.endsWith('/' + queryClean) || (digits && rBill.replace(/\D/g, '') === digits);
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

    return { billNo, dt, transport, lrNo, parcels, haste, paidFlag, items, grossAmt, gstAmt, netAmt, totPcs, totMts };
}

function drawReportHeader(doc, bannerTitle, partyMeta, dtRangeText) {
    // 1. Red Header Banner
    doc.save();
    doc.rect(MARGIN, 12, CONTENT_W, 19).fill('#b91c1c');
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(10);
    doc.text(cleanPdfText(bannerTitle), MARGIN, 17, { width: CONTENT_W, align: 'center', lineBreak: false });

    // 2. Party Sub-header Box (Address + City after Party Name)
    const line1 = `PARTY: ${partyMeta.name}${partyMeta.partyAddrCity ? '   |   ' + partyMeta.partyAddrCity : ''}`;
    const line2 = `PH: ${partyMeta.phoneStr}    |    GST: ${partyMeta.gstStr}    |    ${cleanPdfText(dtRangeText || 'Dates: All Dates')}`;

    doc.font('Helvetica-Bold').fontSize(8);
    const l1H = doc.heightOfString(line1, { width: CONTENT_W - 14 });
    doc.font('Helvetica').fontSize(7.5);
    const l2H = doc.heightOfString(line2, { width: CONTENT_W - 14 });

    const boxH = 8 + l1H + 2 + l2H + 6;
    doc.rect(MARGIN, 31, CONTENT_W, boxH).fillAndStroke('#fef2f2', '#fecaca');

    doc.fillColor('#991b1b').font('Helvetica-Bold').fontSize(8);
    doc.text(line1, MARGIN + 6, 36, { width: CONTENT_W - 12 });

    doc.fillColor('#475569').font('Helvetica').fontSize(7.5);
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

    const colCount = columns.length;
    const fontSize = colCount >= 12 ? 5.2 : (colCount >= 10 ? 5.7 : (colCount >= 8 ? 6.2 : 6.8));
    const padX = colCount >= 11 ? 1.8 : 2.5;
    const padY = colCount >= 11 ? 2.2 : 2.6;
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
            const fg = cellObj.color || defaultStyle.color || '#1e293b';
            const fName = cellObj.bold || defaultStyle.bold ? 'Helvetica-Bold' : 'Helvetica';
            const align = cellObj.align || c.align || 'left';
            const txt = cleanPdfText(cellObj.text);

            doc.save();
            doc.rect(colX[i], y, colWidths[i], rowH).fill(bg);
            doc.lineWidth(0.45).strokeColor(defaultStyle.border || '#cbd5e1').rect(colX[i], y, colWidths[i], rowH).stroke();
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
        // rowSpec: { cells: [{ colSpan, text, align, bg, color, bold }] }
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
            drawRow(columns.map(c => ({ text: c.label, align: c.align })), y, hH, { bg: '#f1f5f9', color: '#334155', bold: true });
            y += hH;
        }
        for (const fc of flatCells) {
            const bg = fc.spec.bg || rowSpec.bg || '#f1f5f9';
            const fg = fc.spec.color || rowSpec.color || '#1e293b';
            const border = fc.spec.border || rowSpec.border || '#cbd5e1';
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
    drawRow(headCells, curY, headH, { bg: '#f1f5f9', color: '#334155', bold: true });
    curY += headH;

    for (let rIdx = 0; rIdx < bodyRows.length; rIdx++) {
        const row = bodyRows[rIdx];
        const rowH = measureRowHeight(row, 'Helvetica', fontSize);
        if (curY + rowH > maxY) {
            doc.addPage();
            curY = 16;
            drawRow(headCells, curY, headH, { bg: '#f1f5f9', color: '#334155', bold: true });
            curY += headH;
        }
        drawRow(row, curY, rowH, { bg: rIdx % 2 === 0 ? '#ffffff' : '#f8fafc', color: '#1e293b', bold: false });
        curY += rowH;
    }

    if (Array.isArray(footerRows)) {
        for (const fRow of footerRows) {
            curY = drawSpannedFooterRow(fRow, curY);
        }
    }

    return curY;
}

function drawBankAndQrBox(doc, afterTableY, qrPngBuffer) {
    const bankBoxH = 66;
    let bankBoxY = afterTableY + 10;
    if (bankBoxY + bankBoxH > PAGE_H - 22) {
        doc.addPage();
        bankBoxY = 20;
    }

    doc.save();
    doc.lineWidth(0.6).roundedRect(MARGIN, bankBoxY, CONTENT_W, bankBoxH, 4).fillAndStroke('#f8fafc', '#cbd5e1');

    doc.fillColor('#991b1b').font('Helvetica-Bold').fontSize(8.5);
    doc.text('BANK DETAILS & UPI PAYMENT (DURGA SAREES)', MARGIN + 8, bankBoxY + 8, { lineBreak: false });

    doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(8);
    doc.text('A/C Name: DURGA SAREES   |   Bank: HDFC BANK', MARGIN + 8, bankBoxY + 21, { lineBreak: false });
    doc.text('A/C No.: 59209427113115   |   IFSC: HDFC0000251', MARGIN + 8, bankBoxY + 33, { lineBreak: false });

    doc.fillColor('#0369a1').font('Helvetica-Bold').fontSize(7.8);
    doc.text('UPI ID: durgasarees@hdfcbank   (Scan QR to pay instantly)', MARGIN + 8, bankBoxY + 46, { lineBreak: false });

    if (qrPngBuffer) {
        doc.image(qrPngBuffer, PAGE_W - MARGIN - 61, bankBoxY + 5, { width: 54, height: 54 });
    }
    doc.restore();
}

function stampAllPageFooters(doc, genDateTimeStr) {
    const range = doc.bufferedPageRange();
    const total = range.count;
    for (let i = range.start; i < range.start + total; i++) {
        doc.switchToPage(i);
        doc.save();
        doc.lineWidth(0.4).strokeColor('#e2e8f0').moveTo(MARGIN, PAGE_H - 16).lineTo(PAGE_W - MARGIN, PAGE_H - 16).stroke();
        doc.fillColor('#64748b').font('Helvetica').fontSize(6.5);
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
    const { repData, custData, partyCode, partyName, phone10, billNo } = context;
    const partyMeta = resolvePartyMeta({ partyName, partyCode, custData, repData, phone10 });
    const genDateTimeStr = fmtIstGenDateTime();
    const qrPng = await getUpiQrPngBuffer();

    const doc = new PDFDocument({
        size: 'A4',
        layout: 'portrait',
        margin: 0,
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
        const startY = drawReportHeader(doc, 'OUTSTANDING REPORT -- DURGA SAREES', partyMeta, 'Dates: All Dates');
        const columns = [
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
        ];

        let afterY = startY;
        if (os.rows.length > 0) {
            const bodyRows = os.rows.map(r => [
                fmtPdfDateShort(r.dt),
                { text: r.bno, bold: true, color: '#0284c7' },
                fmtInd(r.bamt, 2),
                fmtInd(r.ret, 2),
                fmtInd(r.grpend, 2),
                { text: fmtInd(r.paid, 2), color: '#16a34a' },
                { text: fmtInd(r.pamt, 2), bold: true, color: '#dc2626', bg: '#fff1f2' },
                { text: String(r.du || 0), bold: true, color: '#b91c1c', align: 'center' },
                r.ct,
                r.ag
            ]);
            const footerRows = [{
                bg: '#fee2e2',
                color: '#991b1b',
                border: '#fca5a5',
                cells: [
                    { colSpan: 2, text: 'GRAND TOTAL', align: 'center' },
                    { colSpan: 1, text: `Rs. ${fmtInd(os.totNet, 2)}`, align: 'right' },
                    { colSpan: 1, text: os.totRet ? `-Rs. ${fmtInd(Math.abs(os.totRet), 2)}` : '0.00', align: 'right' },
                    { colSpan: 1, text: '0.00', align: 'right' },
                    { colSpan: 1, text: os.totPaid ? `-Rs. ${fmtInd(Math.abs(os.totPaid), 2)}` : '0.00', align: 'right' },
                    { colSpan: 1, text: `Rs. ${fmtInd(os.totPend, 2)}`, align: 'right', color: '#dc2626' },
                    { colSpan: 1, text: String(os.avgDays), align: 'center' },
                    { colSpan: 2, text: `${os.rows.length} Pending Bill(s)`, align: 'center' }
                ]
            }];
            afterY = drawGridTable(doc, startY, columns, bodyRows, footerRows);

            caption = `Namaste ${partyMeta.rawName},\n`
                + `Greeting from Durga Sarees!\n`
                + `Your current Pending O/S is ₹ ${fmtInd(Math.round(os.totPend))} (${os.rows.length} bill${os.rows.length > 1 ? 's' : ''}, max ${os.maxDays}d).\n`
                + `Kindly find your attached Outstanding Report PDF with HDFC Bank & UPI QR details. Thank you!`;
        } else {
            const balTxt = Math.abs(os.ledBal) > 0
                ? `Closing Ledger Balance: Rs. ${fmtInd(Math.abs(os.ledBal), 2)} ${os.ledSide}`
                : 'Account Clear -- Rs. 0.00 Pending';
            doc.save();
            doc.rect(MARGIN, startY, CONTENT_W, 38).fillAndStroke('#f0fdf4', '#86efac');
            doc.fillColor('#15803d').font('Helvetica-Bold').fontSize(10);
            doc.text('NO PENDING OUTSTANDING BILLS', MARGIN + 10, startY + 9, { width: CONTENT_W - 20, align: 'center' });
            doc.fillColor('#334155').font('Helvetica').fontSize(8.5);
            doc.text(balTxt, MARGIN + 10, startY + 23, { width: CONTENT_W - 20, align: 'center' });
            doc.restore();
            afterY = startY + 42;

            const waBalText = Math.abs(os.ledBal) > 0
                ? `₹ ${fmtInd(Math.round(Math.abs(os.ledBal)))} ${os.ledSide}`
                : '₹ 0 (Clear)';
            caption = `Namaste ${partyMeta.rawName},\n`
                + `Greeting from Durga Sarees!\n`
                + `Your current balance is ${waBalText} (0 pending bills).\n`
                + `Kindly find your attached Outstanding Status PDF. Thank you!`;
        }
        drawBankAndQrBox(doc, afterY, qrPng);
        safeSuffix = 'OS_Report';
    } else if (reportType === 'ledger') {
        const ld = buildLedgerData(repData, custData);
        const startY = drawReportHeader(doc, 'LEDGER STATEMENT -- DURGA SAREES', partyMeta, 'Dates: 01-04-26 to Current');
        const columns = [
            { label: 'DATE', weight: 46, align: 'left' },
            { label: 'CHQ/BILL', weight: 68, align: 'left' },
            { label: 'A/C', weight: 130, align: 'left' },
            { label: 'DEBIT', weight: 66, align: 'right' },
            { label: 'CREDIT', weight: 66, align: 'right' },
            { label: 'BALANCE', weight: 76, align: 'right' },
            { label: 'V NO.', weight: 42, align: 'left' },
            { label: 'REMARK', weight: 73, align: 'left' }
        ];

        let afterY = startY;
        const rowsToShow = ld.rows.length > 260 ? ld.rows.slice(-260) : ld.rows;
        if (rowsToShow.length > 0) {
            const bodyRows = rowsToShow.map(r => {
                const balTxt = r.bal !== 0 ? `${fmtInd(Math.abs(r.bal), 2)} ${r.bal > 0 ? 'Dr' : 'Cr'}` : '0.00';
                return [
                    fmtPdfDateShort(r.d),
                    r.v,
                    { text: r.r, bold: true },
                    { text: r.dr > 0 ? fmtInd(r.dr, 2) : '0.00', bold: r.dr > 0, color: r.dr > 0 ? '#dc2626' : '#94a3b8' },
                    { text: r.cr > 0 ? fmtInd(r.cr, 2) : '0.00', bold: r.cr > 0, color: r.cr > 0 ? '#16a34a' : '#94a3b8' },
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
                    bg: '#f1f5f9',
                    color: '#1e293b',
                    cells: [
                        { colSpan: 3, text: 'TRANSACTION TOTAL', align: 'center' },
                        { colSpan: 1, text: `Rs. ${fmtInd(ld.totDr, 2)}`, align: 'right', color: '#dc2626' },
                        { colSpan: 1, text: `Rs. ${fmtInd(ld.totCr, 2)}`, align: 'right', color: '#16a34a' },
                        { colSpan: 3, text: ld.rows.length > 260 ? `Showing latest 260 of ${ld.rows.length} entries` : `${ld.rows.length} Entries`, align: 'center' }
                    ]
                },
                {
                    bg: '#e2e8f0',
                    color: '#0f172a',
                    cells: [
                        { colSpan: 3, text: 'CLOSING BALANCE', align: 'center' },
                        { colSpan: 2, text: closingStr, align: 'right', color: ld.closingAmt > 0 ? '#dc2626' : '#16a34a' },
                        { colSpan: 3, text: '', align: 'left' }
                    ]
                }
            ];
            afterY = drawGridTable(doc, startY, columns, bodyRows, footerRows);
        } else {
            doc.save();
            doc.rect(MARGIN, startY, CONTENT_W, 38).fillAndStroke('#f8fafc', '#cbd5e1');
            doc.fillColor('#334155').font('Helvetica-Bold').fontSize(9.5);
            doc.text(
                `CLOSING BALANCE: Rs. ${fmtInd(Math.abs(ld.closingAmt), 2)} ${ld.closingSide} (No recent ledger vouchers)`,
                MARGIN + 10, startY + 14, { width: CONTENT_W - 20, align: 'center' }
            );
            doc.restore();
            afterY = startY + 42;
        }
        drawBankAndQrBox(doc, afterY, qrPng);
        const waBal = `₹ ${fmtInd(Math.round(Math.abs(ld.closingAmt)))} ${ld.closingSide}`;
        caption = `Namaste ${partyMeta.rawName},\n`
            + `Greeting from Durga Sarees!\n`
            + `Your current ledger balance is ${waBal} (Dr: ₹ ${fmtInd(Math.round(ld.totDr))} | Cr: ₹ ${fmtInd(Math.round(ld.totCr))}).\n`
            + `Kindly find your attached Ledger Statement PDF. Thank you!`;
        safeSuffix = 'Ledger_Statement';
    } else if (reportType === 'sales') {
        const fs = buildFinishSalesData(repData);
        if (fs.rows.length === 0) {
            hasRecords = false;
        }
        const startY = drawReportHeader(doc, 'FINISH SALES DETAILS REPORT -- DURGA SAREES', partyMeta, 'Dates: All Dates');
        if (fs.rows.length > 0) {
            const columns = [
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
            ];
            const showRows = fs.rows.slice(0, 180);
            const bodyRows = showRows.map(r => [
                fmtPdfDateShort(r.dt),
                { text: r.billNo, bold: Boolean(r.billNo), color: '#0284c7' },
                { text: r.screen, bold: true },
                r.colour,
                r.pack,
                r.unit,
                r.pcs ? fmtInd(r.pcs) : '-',
                r.mtr ? fmtInd(r.mtr, 2) : '-',
                r.rate ? fmtInd(r.rate, 2) : '-',
                r.gross ? fmtInd(Math.round(r.gross)) : '-',
                { text: (r.isFirst && r.billAmt) ? fmtInd(Math.round(r.billAmt)) : '', bold: true },
                { text: r.daysTxt, align: 'center', color: r.daysTxt === 'Paid' ? '#16a34a' : '#dc2626', bold: Boolean(r.daysTxt) },
                r.transport,
                r.lrNo
            ]);
            const footerRows = [{
                bg: '#dbeafe',
                color: '#1e3a8a',
                border: '#93c5fd',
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
            const afterY = drawGridTable(doc, startY, columns, bodyRows, footerRows);
            drawBankAndQrBox(doc, afterY, qrPng);
            caption = `Namaste ${partyMeta.rawName},\n`
                + `Greeting from Durga Sarees!\n`
                + `Finish Sales Summary: ${fs.billCount} bill(s), ${fmtInd(fs.totPcs)} pcs, Net ₹ ${fmtInd(Math.round(fs.totBill))}.\n`
                + `Kindly find your attached Finish Sales Report PDF (reply "bill <No>" for single Bill PDF). Thank you!`;
        } else {
            doc.save();
            doc.rect(MARGIN, startY, CONTENT_W, 34).fillAndStroke('#f8fafc', '#cbd5e1');
            doc.fillColor('#475569').font('Helvetica-Bold').fontSize(9.5);
            doc.text('No Finish Sales records found for this party.', MARGIN + 10, startY + 12, { width: CONTENT_W - 20, align: 'center' });
            doc.restore();
            drawBankAndQrBox(doc, startY + 38, qrPng);
            caption = `Namaste ${partyMeta.rawName},\nGreeting from Durga Sarees!\nNo Finish Sales invoices recorded yet. Thank you!`;
        }
        safeSuffix = 'Finish_Sales_Report';
    } else if (reportType === 'lr') {
        const lr = buildLrDispatchData(repData);
        if (lr.rows.length === 0) hasRecords = false;
        const startY = drawReportHeader(doc, 'TRANSPORT & LR DISPATCH REPORT -- DURGA SAREES', partyMeta, 'Dates: All Dates');
        if (lr.rows.length > 0) {
            const columns = [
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
            ];
            const showRows = lr.rows.slice(0, 120);
            const bodyRows = showRows.map(b => [
                fmtPdfDateShort(b.dt),
                { text: b.billNo, bold: true, color: '#0284c7' },
                { text: b.parcels, align: 'center' },
                fmtInd(b.pcs),
                fmtInd(b.mts, 2),
                { text: fmtInd(Math.round(b.netAmt)), bold: true },
                b.transport,
                { text: b.lrNo, bold: true, color: '#0369a1' },
                b.dest,
                b.haste
            ]);
            const footerRows = [{
                bg: '#f1f5f9',
                color: '#1e293b',
                cells: [
                    { colSpan: 2, text: `TOTAL (${lr.rows.length} Dispatches)`, align: 'center' },
                    { colSpan: 1, text: String(lr.totParcels), align: 'center' },
                    { colSpan: 1, text: fmtInd(lr.totPcs), align: 'right' },
                    { colSpan: 1, text: fmtInd(lr.totMts, 2), align: 'right' },
                    { colSpan: 1, text: `Rs. ${fmtInd(Math.round(lr.totNet))}`, align: 'right' },
                    { colSpan: 4, text: '', align: 'left' }
                ]
            }];
            const afterY = drawGridTable(doc, startY, columns, bodyRows, footerRows);
            drawBankAndQrBox(doc, afterY, qrPng);
            const latest = lr.rows[0];
            caption = `Namaste ${partyMeta.rawName},\n`
                + `Greeting from Durga Sarees!\n`
                + `Latest Dispatch: Bill #${latest.billNo} (${fmtPdfDateShort(latest.dt)}) via ${latest.transport}, LR: ${latest.lrNo}, Parcels: ${latest.parcels}.\n`
                + `Kindly find your attached Transport & LR Report PDF. Thank you!`;
        } else {
            doc.save();
            doc.rect(MARGIN, startY, CONTENT_W, 34).fillAndStroke('#f8fafc', '#cbd5e1');
            doc.fillColor('#475569').font('Helvetica-Bold').fontSize(9.5);
            doc.text('No Transport / LR dispatches recorded yet.', MARGIN + 10, startY + 12, { width: CONTENT_W - 20, align: 'center' });
            doc.restore();
            drawBankAndQrBox(doc, startY + 38, qrPng);
            caption = `Namaste ${partyMeta.rawName},\nGreeting from Durga Sarees!\nNo Transport / LR dispatches recorded yet. Thank you!`;
        }
        safeSuffix = 'Transport_LR_Report';
    } else if (reportType === 'bill') {
        const b = buildSingleBillData(repData, custData, billNo);
        if (!b) {
            doc.end();
            await endPromise;
            return null;
        }
        const startY = drawReportHeader(doc, `INVOICE / BILL DETAILS -- DURGA SAREES`, partyMeta, `Bill: #${b.billNo} | Date: ${fmtPdfDateShort(b.dt)}`);
        // Compact dispatch summary strip
        doc.save();
        doc.rect(MARGIN, startY, CONTENT_W, 24).fillAndStroke('#f8fafc', '#cbd5e1');
        doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(7.5);
        doc.text(
            cleanPdfText(`BILL NO: #${b.billNo}   |   DATE: ${fmtPdfDateShort(b.dt)}   |   STATUS: ${b.paidFlag.toUpperCase()}   |   PARCELS: ${b.parcels}`),
            MARGIN + 6, startY + 4, { width: CONTENT_W - 12, lineBreak: false }
        );
        doc.fillColor('#475569').font('Helvetica').fontSize(7.2);
        doc.text(
            cleanPdfText(`TRANSPORT: ${b.transport}   |   L/R NO: ${b.lrNo}${b.haste ? '   |   HASTE: ' + b.haste : ''}`),
            MARGIN + 6, startY + 14, { width: CONTENT_W - 12, lineBreak: false }
        );
        doc.restore();

        const columns = [
            { label: 'SR', weight: 24, align: 'center' },
            { label: 'QUALITY / SCREEN', weight: 170, align: 'left' },
            { label: 'COLOUR', weight: 58, align: 'left' },
            { label: 'PACK', weight: 54, align: 'left' },
            { label: 'UNIT', weight: 34, align: 'left' },
            { label: 'PCS', weight: 46, align: 'right' },
            { label: 'MTR', weight: 52, align: 'right' },
            { label: 'RATE', weight: 56, align: 'right' },
            { label: 'AMOUNT', weight: 73, align: 'right' }
        ];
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
        const footerRows = [
            {
                bg: '#f1f5f9',
                color: '#1e293b',
                cells: [
                    { colSpan: 5, text: 'SUBTOTAL / GROSS', align: 'right' },
                    { colSpan: 1, text: fmtInd(b.totPcs), align: 'right' },
                    { colSpan: 1, text: b.totMts ? fmtInd(b.totMts, 2) : '-', align: 'right' },
                    { colSpan: 1, text: b.gstAmt > 0 ? `GST: Rs.${fmtInd(b.gstAmt, 2)}` : '', align: 'right' },
                    { colSpan: 1, text: `Rs. ${fmtInd(b.grossAmt, 2)}`, align: 'right' }
                ]
            },
            {
                bg: '#fee2e2',
                color: '#991b1b',
                border: '#fca5a5',
                cells: [
                    { colSpan: 7, text: 'NET BILL AMOUNT', align: 'right' },
                    { colSpan: 2, text: `Rs. ${fmtInd(Math.round(b.netAmt), 2)}`, align: 'right', color: '#dc2626' }
                ]
            }
        ];
        const afterY = drawGridTable(doc, startY + 28, columns, bodyRows, footerRows);
        drawBankAndQrBox(doc, afterY, qrPng);
        caption = `Namaste ${partyMeta.rawName},\n`
            + `Greeting from Durga Sarees!\n`
            + `Here are details of Invoice #${b.billNo} dated ${fmtPdfDateShort(b.dt)}:\n`
            + `• Net Amount: ₹ ${fmtInd(Math.round(b.netAmt))}\n`
            + `• Transport: ${b.transport}\n`
            + `• LR No: ${b.lrNo}\n`
            + `• Status: ${b.paidFlag}\n`
            + `Thank you!`;
        safeSuffix = `Bill_${String(b.billNo).replace(/[^a-zA-Z0-9_-]+/g, '_')}`;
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
        reportTypes, billNo,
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

    // 1. Build all PDFs in parallel
    const builtList = await Promise.all(types.map(t =>
        generatePartyReportPdfBuffer(t, { repData, custData, partyCode, partyName, phone10, billNo })
    ));

    const validBuilt = [];
    for (let i = 0; i < builtList.length; i++) {
        const item = builtList[i];
        if (!item) continue;
        // When sending a multi-report bundle, skip empty Sales/LR PDFs automatically while always including O/S & Ledger
        if (types.length > 1 && !item.hasRecords && (item.reportType === 'sales' || item.reportType === 'lr')) {
            continue;
        }
        validBuilt.push(item);
    }

    // Fallback: if all selected items had 0 records in a bundle, still include the first generated PDF
    if (validBuilt.length === 0 && builtList[0]) {
        validBuilt.push(builtList[0]);
    }
    if (validBuilt.length === 0) {
        return { sentCount: 0, results: [], notFound: true };
    }

    // 2. Upload all PDF buffers to Meta Media API in parallel
    const uploadedList = await Promise.all(validBuilt.map(async (item) => {
        const mediaId = await uploadPdfToMetaMedia(item.buffer, item.filename, accessToken, phoneNumberId);
        return Object.assign({}, item, { mediaId });
    }));

    // 3. Send messages sequentially so WhatsApp displays them in exact logical order (O/S -> Ledger -> Sales -> LR)
    const graphMsgUrl = `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(phoneNumberId)}/messages`;
    const chatRef = db.collection('WhatsAppChats').doc(chatId);
    const results = [];
    let lastSummary = '';
    let lastNowMs = Date.now();
    let lastNowIso = new Date(lastNowMs).toISOString();

    for (const item of uploadedList) {
        const caption = String(item.caption || '').slice(0, 1024);
        const payload = {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: recipientId,
            type: 'document',
            document: {
                id: item.mediaId,
                filename: item.filename,
                caption
            }
        };

        const metaRes = await http.post(graphMsgUrl, payload, {
            headers: {
                Authorization: `Bearer ${accessToken}`,
                'Content-Type': 'application/json'
            },
            timeout: 15000
        });
        const metaData = metaRes.data || {};
        const wamid = String(
            (metaData.messages && metaData.messages[0] && metaData.messages[0].id) ||
            `pdf_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
        );

        lastNowMs = Date.now();
        lastNowIso = new Date(lastNowMs).toISOString();
        lastSummary = caption || `[PDF: ${item.filename}]`;

        const msgDoc = {
            wamid,
            direction: 'outbound',
            type: 'document',
            text: lastSummary,
            body: lastSummary,
            mediaId: item.mediaId,
            filename: item.filename,
            reportType: item.reportType,
            to: String(recipientId),
            phone10: phone10 || '',
            staffName: String(staffName || (isBot ? 'Durga Bot' : 'Staff')),
            isBot: Boolean(isBot),
            status: 'sent',
            sentAtMs: lastNowMs,
            sentAt: lastNowIso,
            timestampMs: lastNowMs,
            timestamp: lastNowIso,
            createdAt: admin.firestore.FieldValue.serverTimestamp()
        };
        if (staffPhone) msgDoc.staffPhone = staffPhone;
        if (staffUid) msgDoc.staffUid = staffUid;

        await chatRef.collection('messages').doc(sanitizeDocId(wamid)).set(msgDoc, { merge: true });
        results.push({ reportType: item.reportType, filename: item.filename, mediaId: item.mediaId, wamid });
    }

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

    await chatRef.set(chatPatch, { merge: true });

    return { sentCount: results.length, results };
}

function normalizePartyDocId(rawCode) {
    let s = String(rawCode || '').trim();
    if (!s) return 'unknown';
    s = s.replace(/\//g, '__SLASH__');
    s = s.replace(/^\.+/, '__DOT_');
    s = s.replace(/\.+$/, '_DOT__');
    s = s.replace(/  +/g, '__SP__');
    s = s.replace(/ /g, '_');
    return s;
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

module.exports = {
    generatePartyReportPdfBuffer,
    uploadPdfToMetaMedia,
    sendErpPdfReports,
    normalizeReportTypes,
    buildSingleBillData,
    normalizePartyDocId,
    unwrapFirestoreArrays
};
