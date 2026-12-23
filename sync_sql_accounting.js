/**
 * Durga Sarees - Direct Read-Only SQL Accounting Sync ("Firebase Brain" Model)
 * --------------------------------------------------------------------------
 * Strictly READ-ONLY connection to LAN SQL Server (10.10.10.140:1424 / IMMBE2627).
 * - Uses durga_readonly credentials from .env (encrypt:false, trustServerCertificate:true).
 * - Every query uses WITH (NOLOCK), OPTION (MAXDOP 1), explicit column lists,
 *   and CONVERT(varchar(10), col, 23) for dates (avoids UTC/IST day shift).
 * - Code-level guard blocks any non-SELECT or write/DDL statement.
 * - Supports --dry-run: writes ONLY erp_sync_cache/sql_dryrun_*.json (zero Firestore writes)
 *   and prints timing + side-by-side comparison vs JSON-based cache.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const sql = require('mssql');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const IS_DRY_RUN = process.argv.includes('--dry-run');
const CACHE_DIR = path.join(__dirname, 'erp_sync_cache');
const HASHES_FILE = path.join(CACHE_DIR, 'sync_hashes.json');
const PARTY_LINKS_BACKUP = path.join(CACHE_DIR, 'party_links_backup.json');

if (!fs.existsSync(CACHE_DIR)) {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
}

// ── Strict Read-Only SQL Guard ───────────────────────────────────
const FORBIDDEN_SQL_RE = /\b(INSERT|UPDATE|DELETE|MERGE|ALTER|DROP|TRUNCATE|CREATE|EXEC|EXECUTE|GRANT|REVOKE|DENY|SP_|XP_)\b/i;

async function safeSelect(pool, label, queryText, timings) {
    const cleaned = String(queryText || '').trim();
    if (!/^SELECT\s+/i.test(cleaned)) {
        throw new Error(`[READ-ONLY GUARD] Rejected non-SELECT query (${label})`);
    }
    if (cleaned.includes(';')) {
        throw new Error(`[READ-ONLY GUARD] Rejected multi-statement semicolon (${label})`);
    }
    if (FORBIDDEN_SQL_RE.test(cleaned)) {
        throw new Error(`[READ-ONLY GUARD] Rejected forbidden keyword in query (${label})`);
    }
    if (!/OPTION\s*\(\s*MAXDOP\s+1\s*\)/i.test(cleaned)) {
        throw new Error(`[READ-ONLY GUARD] Query (${label}) must end with OPTION (MAXDOP 1)`);
    }
    const t0 = Date.now();
    const res = await pool.request().query(cleaned);
    const ms = Date.now() - t0;
    const rows = res.recordset || [];
    timings.push({ label, ms, rows: rows.length });
    return rows;
}

// ── GST & State Mapping ──────────────────────────────────────────
const GST_STATE_MAP = {
    '01': 'JAMMU AND KASHMIR', '02': 'HIMACHAL PRADESH', '03': 'PUNJAB', '04': 'CHANDIGARH',
    '05': 'UTTARAKHAND', '06': 'HARYANA', '07': 'DELHI', '08': 'RAJASTHAN', '09': 'UTTAR PRADESH',
    '10': 'BIHAR', '11': 'SIKKIM', '12': 'ARUNACHAL PRADESH', '13': 'NAGALAND', '14': 'MANIPUR',
    '15': 'MIZORAM', '16': 'TRIPURA', '17': 'MEGHALAYA', '18': 'ASSAM', '19': 'WEST BENGAL',
    '20': 'JHARKHAND', '21': 'ODISHA', '22': 'CHHATTISGARH', '23': 'MADHYA PRADESH', '24': 'GUJARAT',
    '25': 'DAMAN AND DIU', '26': 'DADRA AND NAGAR HAVELI', '27': 'MAHARASHTRA', '28': 'ANDHRA PRADESH',
    '29': 'KARNATAKA', '30': 'GOA', '31': 'LAKSHADWEEP', '32': 'KERALA', '33': 'TAMIL NADU',
    '34': 'PUDUCHERRY', '35': 'ANDAMAN AND NICOBAR', '36': 'TELANGANA', '37': 'ANDHRA PRADESH', '38': 'LADAKH'
};

function extractState(m) {
    if (!m) return '';
    const gst = String(m.GST || m.gstin || m.GSTNO || m.g || '').trim();
    if (gst.length >= 2 && GST_STATE_MAP[gst.substring(0, 2)]) {
        return GST_STATE_MAP[gst.substring(0, 2)];
    }
    const txt = ((m.city || m.CITY1 || m.ct || '') + ' ' + (m.ST || m.STATE1 || m.st || '') + ' ' + (m.AD1 || m.ADDRESS1 || '') + ' ' + (m.AD2 || m.ADDRESS2 || '') + ' ' + (m.AD3 || m.ADDRESS3 || '') + ' ' + (m.AD4 || m.ADDRESS4 || '')).toUpperCase();
    if (txt.includes('(M.H') || txt.includes('(MH') || txt.includes('MAHARASHTRA') || txt.includes('MUMBAI') || txt.includes('PUNE') || txt.includes('NAGPUR') || txt.includes('BHUSAVAL')) return 'MAHARASHTRA';
    if (txt.includes('(G.J') || txt.includes('(GJ') || txt.includes('GUJARAT') || txt.includes('SURAT') || txt.includes('AHMEDABAD') || txt.includes('RAJKOT') || txt.includes('VADODARA')) return 'GUJARAT';
    if (txt.includes('(R.J') || txt.includes('(RJ') || txt.includes('(RAJ') || txt.includes('RAJASTHAN') || txt.includes('JAIPUR') || txt.includes('JODHPUR')) return 'RAJASTHAN';
    if (txt.includes('(M.P') || txt.includes('(MP') || txt.includes('MADHYA PRADESH') || txt.includes('INDORE') || txt.includes('BHOPAL') || txt.includes('JABALPUR')) return 'MADHYA PRADESH';
    if (txt.includes('(U.P') || txt.includes('(UP') || txt.includes('UTTAR PRADESH') || txt.includes('KANPUR') || txt.includes('LUCKNOW') || txt.includes('VARANASI') || txt.includes('AGRA')) return 'UTTAR PRADESH';
    if (txt.includes('(C.G') || txt.includes('(CG') || txt.includes('CHHATTISGARH') || txt.includes('RAIPUR') || txt.includes('BILASPUR')) return 'CHHATTISGARH';
    if (txt.includes('(A.P') || txt.includes('(AP') || txt.includes('ANDHRA PRADESH') || txt.includes('VIJAYWADA') || txt.includes('VISAKHAPATNAM') || txt.includes('GUNTUR')) return 'ANDHRA PRADESH';
    if (txt.includes('(T.S') || txt.includes('(TS') || txt.includes('(TG') || txt.includes('TELANGANA') || txt.includes('HYDERABAD') || txt.includes('WARANGAL')) return 'TELANGANA';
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
    const stRaw = String(m.ST || m.STATE1 || '').trim();
    return (stRaw && stRaw !== '-') ? stRaw : '';
}

function extractMasterPhones(raw) {
    if (!raw) return [];
    const str = String(raw).trim();
    if (!str || /adhar|addar|aadhar|tin|bank|a\/c|acct|ifsc|pan/i.test(str)) return [];
    const tokens = str.split(/[,;/|\\+\n\r\t&]+/);
    const phones = [];
    tokens.forEach(tok => {
        tok.split(/\s+/).forEach(part => {
            const digits = part.replace(/\D/g, '');
            if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) {
                phones.push(digits);
            } else if ((digits.length === 11 || digits.length === 12) && digits.length >= 10) {
                const p10 = digits.slice(-10);
                if (/^[6-9]\d{9}$/.test(p10)) phones.push(p10);
            } else if (digits.length === 10) {
                phones.push(digits);
            }
        });
    });
    return phones;
}

function dedupeByKey(rows, keyFn) {
    const map = new Map();
    for (const r of rows) {
        const k = keyFn(r);
        if (!map.has(k)) map.set(k, r);
    }
    return Array.from(map.values());
}

// ── Firebase Auth & Encoder ──────────────────────────────────────
async function getFirebaseAccessToken() {
    try {
        const auth = require('C:/Users/DELLNEW/AppData/Roaming/npm/node_modules/firebase-tools/lib/auth');
        const c = require('C:/Users/DELLNEW/.config/configstore/firebase-tools.json');
        if (c && c.tokens && c.tokens.refresh_token) {
            const tokenObj = await auth.getAccessToken(c.tokens.refresh_token, c.tokens.scopes || []);
            if (tokenObj && tokenObj.access_token) return tokenObj.access_token;
        }
    } catch (e) {
        console.warn('Could not obtain Firebase CLI token:', e.message);
    }
    return null;
}

function toFirestoreValue(val, inArray = false) {
    if (val === null || val === undefined) return { nullValue: null };
    if (typeof val === 'boolean') return { booleanValue: val };
    if (typeof val === 'number') {
        if (Number.isInteger(val)) return { integerValue: String(val) };
        return { doubleValue: val };
    }
    if (typeof val === 'string') return { stringValue: val };
    if (Array.isArray(val)) {
        if (inArray) return { mapValue: { fields: { _a: toFirestoreValue(val, false) } } };
        return { arrayValue: { values: val.map(v => toFirestoreValue(v, true)) } };
    }
    if (typeof val === 'object') {
        const fields = {};
        for (const k of Object.keys(val)) {
            if (val[k] !== undefined) fields[k] = toFirestoreValue(val[k], false);
        }
        return { mapValue: { fields } };
    }
    return { stringValue: String(val) };
}

function sanitizeDocId(str) {
    if (!str) return 'UNKNOWN';
    return String(str).trim().toUpperCase()
        .replace(/\//g, '__SLASH__')
        .replace(/\.+$/g, match => '__DOT'.repeat(match.length))
        .replace(/^\.+/g, match => '__DOT'.repeat(match.length))
        .replace(/\./g, '_DOT_')
        .replace(/\s{2,}/g, match => '__SP'.repeat(match.length))
        .replace(/\s/g, '_');
}

function computeHash(obj) {
    return crypto.createHash('md5').update(JSON.stringify(obj)).digest('hex');
}

// ── Main SQL Sync Pipeline ───────────────────────────────────────
async function runSqlSync() {
    const startTs = Date.now();
    console.log('====================================================');
    console.log(`Durga Sarees - Direct SQL Sync (${IS_DRY_RUN ? 'DRY RUN' : 'LIVE'})`);
    console.log(`Time: ${new Date().toLocaleString('en-IN')}`);
    console.log('====================================================');

    if (!process.env.SQL_PASSWORD) {
        throw new Error('SQL_PASSWORD missing in .env');
    }

    const pool = await sql.connect({
        server: process.env.SQL_HOST || '10.10.10.140',
        port: parseInt(process.env.SQL_PORT, 10) || 1424,
        database: process.env.SQL_DB || 'IMMBE2627',
        user: process.env.SQL_USER || 'durga_readonly',
        password: process.env.SQL_PASSWORD,
        connectionTimeout: 10000,
        requestTimeout: 25000,
        pool: { max: 2, min: 0, idleTimeoutMillis: 10000 },
        options: { encrypt: false, trustServerCertificate: true }
    });

    const timings = [];
    let compRows, mstRows, acgRows, fasRows, blsRows, detRows, ostRows, outFasRows, pinvRows, millRecRows, jwDetRows;

    try {
        compRows = await safeSelect(pool, 'COMPMST',
            'SELECT CNO, FIRM, SHORTNAME FROM dbo.COMPMST WITH (NOLOCK) OPTION (MAXDOP 1)', timings);

        mstRows = dedupeByKey(
            await safeSelect(pool, 'MASTER', `
                SELECT code, NAME, ATYPE, GCODE, CITY1, STATE1, STATION, ADATIYA, TRANSPORT,
                       MOBILE, PHONE1, PHONE2, FAX1, CONTACT, MULTI_CONTACT,
                       WEB_MOBILE, WEB_MOBILE2, WEB_MOBILE3, WEB_MOBILE4,
                       ADDRESS1, ADDRESS2, ADDRESS3, ADDRESS4, GSTNO, gstin, PNRNO
                FROM dbo.MASTER WITH (NOLOCK)
                WHERE ATYPE IN (1, 12, 2, 14, 114, 119, 126)
                OPTION (MAXDOP 1)
            `, timings),
            r => String(r.code || '').trim().toUpperCase()
        );

        acgRows = dedupeByKey(
            await safeSelect(pool, 'ACGROUP', `
                SELECT gcode, NAME, ATYPE, CITY1, STATE1, STATION,
                       MOBILE, PHONE1, PHONE2, FAX1, CONTACT, MULTI_CONTACT
                FROM dbo.ACGROUP WITH (NOLOCK)
                OPTION (MAXDOP 1)
            `, timings),
            r => String(r.gcode || '').trim().toUpperCase()
        );

        fasRows = dedupeByKey(
            await safeSelect(pool, 'FAS (Ledger)', `
                SELECT f.CNO, f.TYPE, f.VNO, f.SRNO, f.code,
                       CONVERT(varchar(10), f.DATE, 23) AS DT,
                       f.DRAMT, f.CRAMT, f.RMK, f.refcode, f.DOCNO, f.BILLNO,
                       f.OTHERAMT, f.OTHERSTATUS, f.OTHERCODE
                FROM dbo.FAS f WITH (NOLOCK)
                JOIN dbo.MASTER m WITH (NOLOCK) ON m.code = f.code
                WHERE m.ATYPE IN (1, 12)
                OPTION (MAXDOP 1)
            `, timings),
            r => `${r.CNO}|${r.TYPE}|${r.VNO}|${r.SRNO}|${String(r.code || '').trim().toUpperCase()}`
        );

        blsRows = dedupeByKey(
            await safeSelect(pool, 'BILLS (Finish Sales)', `
                SELECT b.CNO, b.TYPE, b.VNO, b.code, b.BILL,
                       CONVERT(varchar(10), b.DATE, 23) AS DT,
                       CONVERT(varchar(10), b.PAYDATE, 23) AS PAYDET,
                       b.paid, b.BILLAMT, b.finalamt, b.grossamt, b.REC_AMT,
                       b.BCODE, b.haste, b.TRANSPORT, b.RRNO,
                       CONVERT(varchar(10), b.RRDATE, 23) AS RRDET,
                       b.PARCELS, b.CASENO, b.WEIGHT, b.FREIGHT, b.EWB_NO,
                       b.QUAL, b.TOTPCS, b.TOTMTS, b.billdis, b.discamt,
                       b.VATRATE, b.VATAMT, b.DISCOUNT, b.OTH_LESS, b.RD_AMT, b.claims, b.SWTS_AMT, b.RMK
                FROM dbo.BILLS b WITH (NOLOCK)
                JOIN dbo.MASTER m WITH (NOLOCK) ON m.code = b.code
                WHERE m.ATYPE IN (1, 12)
                  AND b.CNO = 4
                  AND b.DATE >= '2026-04-01'
                  AND b.TYPE IN ('S1','O20','P7','P3','S8','P92','S92','S29','P93')
                OPTION (MAXDOP 1)
            `, timings),
            r => `${r.CNO}|${r.TYPE}|${r.VNO}`
        );

        detRows = dedupeByKey(
            await safeSelect(pool, 'BILLDET (Sales Lines)', `
                SELECT d.CNO, d.TYPE, d.VNO, d.SRNO, d.PACK, d.qual, d.altqual,
                       d.CATEGORY, d.UNIT, d.PCS, d.MTS, d.RATE, d.AMT, d.hsn_code
                FROM dbo.BILLDET d WITH (NOLOCK)
                JOIN dbo.BILLS b WITH (NOLOCK) ON b.CNO = d.CNO AND b.TYPE = d.TYPE AND b.VNO = d.VNO
                JOIN dbo.MASTER m WITH (NOLOCK) ON m.code = b.code
                WHERE m.ATYPE IN (1, 12)
                  AND b.CNO = 4
                  AND b.DATE >= '2026-04-01'
                  AND b.TYPE IN ('S1','O20','P7','P3','S8','P92','S92','S29','P93')
                ORDER BY d.CNO, d.TYPE, d.VNO, d.SRNO
                OPTION (MAXDOP 1)
            `, timings),
            r => `${r.CNO}|${r.TYPE}|${r.VNO}|${r.SRNO}`
        );

        ostRows = dedupeByKey(
            await safeSelect(pool, 'OUTSTANDING4', `
                SELECT o.CNO, o.SHORTNAME, o.TYPE, o.VNO, o.BILL,
                       CONVERT(varchar(10), o.DATE, 23) AS DT,
                       o.code, o.ACTFINALAMT, o.BILLAMT, o.PENDAMT,
                       o.BROKER, o.CITY, o.haste, b.TRANSPORT
                FROM dbo.OUTSTANDING4 o WITH (NOLOCK)
                JOIN dbo.MASTER m WITH (NOLOCK) ON m.code = o.code
                LEFT JOIN dbo.BILLS b WITH (NOLOCK) ON b.CNO = o.CNO AND b.TYPE = o.TYPE AND b.VNO = o.VNO
                WHERE m.ATYPE = 1
                  AND o.paid = 'N'
                  AND o.PENDAMT <> 0
                  AND o.TYPE IN ('S1','XX','S8','P3','P7','S77','S92','S21','S81','P93')
                OPTION (MAXDOP 1)
            `, timings),
            r => `${r.CNO}|${r.TYPE}|${r.VNO}`
        );

        outFasRows = dedupeByKey(
            await safeSelect(pool, 'OUT_FAS (Unadj ZSB/ZSC)', `
                SELECT o.CNO, o.SHORTNAME, o.TYPE, o.VNO,
                       CONVERT(varchar(10), o.DATE, 23) AS DT,
                       o.code, o.BILL, o.DRAMT, o.CRAMT, o.ACTREC_AMT,
                       o.BROKER, o.CITY
                FROM dbo.OUT_FAS o WITH (NOLOCK)
                JOIN dbo.MASTER m WITH (NOLOCK) ON m.code = o.code
                WHERE m.ATYPE = 1
                  AND o.TALLY = 0
                  AND o.TYPE IN ('ZSB1','ZSC1','ZSB2','ZSC2')
                  AND (
                      (o.ACTREC_AMT IS NOT NULL AND o.ACTREC_AMT <> 0)
                      OR (o.ACTREC_AMT IS NULL AND (o.DRAMT - o.CRAMT) <> 0)
                  )
                OPTION (MAXDOP 1)
            `, timings),
            r => `${r.CNO}|${r.TYPE}|${r.VNO}|${String(r.code || '').trim().toUpperCase()}`
        );

        // Mill Pending (PINVTRN minus cumulative MILLREC per CARDNO), Mill Receipt & JobWork (CNO=4)
        pinvRows = await safeSelect(pool, 'PINVTRN+MILLREC (Mill Pend)', `
            SELECT p.CNO, p.TYPE, p.VNO, p.CARDNO, p.WEAVER,
                   CONVERT(varchar(10), p.DDATE, 23) AS DT,
                   p.DESPNO, p.QUAL, p.WMTS, p.WPCS, p.MILL,
                   ISNULL(mr.MR_RPCS, 0) AS MR_RPCS,
                   ISNULL(mr.MR_RMTS, 0) AS MR_RMTS,
                   p.PURRATE, p.RATE, p.BROKER_CODE, p.DESIGN, p.LOT, p.DRMK
            FROM dbo.PINVTRN p WITH (NOLOCK)
            LEFT JOIN (
                SELECT CNO, CARDNO, SUM(ISNULL(RPCS, 0)) AS MR_RPCS, SUM(ISNULL(RMTS, 0)) AS MR_RMTS
                FROM dbo.MILLREC WITH (NOLOCK)
                WHERE CNO = 4
                GROUP BY CNO, CARDNO
            ) mr ON mr.CNO = p.CNO AND mr.CARDNO = p.CARDNO
            WHERE p.CNO = 4 AND p.MILL IS NOT NULL AND p.MILL <> '*'
              AND (ISNULL(p.WPCS, 0) - ISNULL(mr.MR_RPCS, 0)) > 0
            OPTION (MAXDOP 1)
        `, timings);

        millRecRows = await safeSelect(pool, 'MILLREC (Mill Receipt)', `
            SELECT CNO, TYPE, VNO, CARDNO, RECCARDNO,
                   CONVERT(varchar(10), CUTDATE, 23) AS DT,
                   DESPNO, chalno, MILL_CODE, GREYQUAL,
                   WPCS, WMTS, RPCS, RMTS, RWASTAGE,
                   ACT_JOBRATE, JOBRATE, RATE, lot, RECRMK, PRINT_STYLE
            FROM dbo.MILLREC WITH (NOLOCK)
            WHERE CNO = 4 AND CUTDATE >= '2026-04-01' AND MILL_CODE IS NOT NULL AND MILL_CODE <> '*'
            OPTION (MAXDOP 1)
        `, timings);

        jwDetRows = dedupeByKey(
            await safeSelect(pool, 'BILLS+DET O5/P5 (JobWork)', `
                SELECT d.CNO, d.TYPE, d.VNO, d.SRNO, d.qual, d.PCS,
                       d.MTS, d.RATE, d.DETAILS,
                       CONVERT(varchar(10), b.DATE, 23) AS DT,
                       b.BILL, b.code, b.RMK,
                       ISNULL(p5.RPS, 0) AS RPS,
                       ISNULL(p5.SEC, 0) AS SEC,
                       ISNULL(p5.RM, 0) AS RM
                FROM dbo.BILLDET d WITH (NOLOCK)
                JOIN dbo.BILLS b WITH (NOLOCK) ON b.CNO = d.CNO AND b.TYPE = d.TYPE AND b.VNO = d.VNO
                LEFT JOIN (
                    SELECT TRACK_CNO, TRACK_TYPE, TRACK_VNO, TRACK_SRNO,
                           SUM(ISNULL(PCS, 0)) AS RPS,
                           SUM(ISNULL(SEC_PCS1, 0) + ISNULL(SEC_PCS2, 0) + ISNULL(LOST_PCS, 0)) AS SEC,
                           SUM(ISNULL(MTS, 0)) AS RM
                    FROM dbo.BILLDET WITH (NOLOCK)
                    WHERE CNO = 4 AND TYPE = 'P5' AND TRACK_TYPE = 'O5'
                    GROUP BY TRACK_CNO, TRACK_TYPE, TRACK_VNO, TRACK_SRNO
                ) p5 ON p5.TRACK_CNO = d.CNO AND p5.TRACK_TYPE = d.TYPE AND p5.TRACK_VNO = d.VNO AND p5.TRACK_SRNO = d.SRNO
                WHERE b.CNO = 4 AND b.TYPE = 'O5' AND b.DATE >= '2021-01-01'
                OPTION (MAXDOP 1)
            `, timings),
            r => `${r.CNO}|${r.TYPE}|${r.VNO}|${r.SRNO}`
        );
    } finally {
        await pool.close();
    }

    // Build dynamic firm map from dbo.COMPMST (4 -> DS, 2 -> R.F, 1 -> DSPL)
    const firmMap = new Map();
    compRows.forEach(c => {
        firmMap.set(String(c.CNO), String(c.SHORTNAME || c.FIRM || 'DS').trim());
    });
    const getFirm = (cno) => firmMap.get(String(cno)) || 'DS';

    // Step 2: Build Allowed Parties (ATYPE 1 & 12) + Mill/JobWorker suppliers
    const allowedPartyCodes = new Set();
    const mstPartyMap = new Map();
    const supMstRows = [];

    mstRows.forEach(m => {
        const at = Number(m.ATYPE);
        const code = String(m.code || m.NAME || '').trim().toUpperCase();
        if (!code || code === '---' || code === '*') return;
        if (at === 1 || at === 12) {
            allowedPartyCodes.add(code);
            mstPartyMap.set(code, m);
        } else {
            supMstRows.push(m);
        }
    });

    // Step 3: Phone mappings from ACGROUP & MASTER
    const acgroupByCode = new Map();
    acgRows.forEach(g => {
        const gc = String(g.gcode || g.NAME || '').trim().toUpperCase();
        if (gc) acgroupByCode.set(gc, g);
    });

    const phoneMap = new Map();
    const allPhonesByParty = new Map();
    const addPartyPhones = (code, fields) => {
        fields.forEach(f => {
            extractMasterPhones(f).forEach(p10 => {
                if (!phoneMap.has(code)) phoneMap.set(code, p10);
                if (!allPhonesByParty.has(code)) allPhonesByParty.set(code, new Set());
                allPhonesByParty.get(code).add(p10);
            });
        });
    };

    mstPartyMap.forEach((m, code) => {
        addPartyPhones(code, [
            m.MOBILE, m.PHONE1, m.PHONE2, m.FAX1, m.CONTACT, m.MULTI_CONTACT,
            m.WEB_MOBILE, m.WEB_MOBILE2, m.WEB_MOBILE3, m.WEB_MOBILE4
        ]);
        const gCode = String(m.GCODE || '').trim().toUpperCase();
        const g = acgroupByCode.get(gCode) || acgroupByCode.get(code);
        if (g) {
            addPartyPhones(code, [g.MOBILE, g.PHONE1, g.PHONE2, g.FAX1, g.CONTACT, g.MULTI_CONTACT]);
        }
    });

    // Step 4: Map BILLDET by CNO|TYPE|VNO
    const detMap = new Map();
    detRows.forEach(d => {
        const k = `${d.CNO}|${d.TYPE}|${d.VNO}`;
        if (!detMap.has(k)) detMap.set(k, []);
        detMap.get(k).push(d);
    });

    // Step 5: Compile customer financial reports
    const reportsByParty = {};
    const transportByParty = new Map();
    const agentByParty = new Map();
    const allAgentsByParty = new Map();
    const customersByAgentCode = new Map();

    function getPartyReport(code) {
        const k = String(code || '').trim().toUpperCase();
        if (!reportsByParty[k]) {
            reportsByParty[k] = { ledger: [], salesItems: [], finishSales: [], transport: [], outstanding: [], bills: {} };
        }
        return reportsByParty[k];
    }

    // A. Ledger (dbo.FAS)
    fasRows.forEach(l => {
        const code = String(l.code || '').trim().toUpperCase();
        if (!code || !allowedPartyCodes.has(code)) return;
        const p = getPartyReport(code);
        const dr = parseFloat(l.DRAMT) || 0;
        const cr = parseFloat(l.CRAMT) || 0;
        p.ledger.push({
            d: l.DT || '',
            v: l.DOCNO || l.BILLNO || String(l.VNO || ''),
            t: l.TYPE || '',
            r: l.refcode || l.RMK || '',
            dr,
            cr,
            f: getFirm(l.CNO)
        });
    });

    // B. Finish Sales & Bills (dbo.BILLS + dbo.BILLDET)
    blsRows.forEach(b => {
        const code = String(b.code || '').trim().toUpperCase();
        if (!code || !allowedPartyCodes.has(code)) return;
        const p = getPartyReport(code);
        const m = mstPartyMap.get(code) || {};
        const billNo = String(b.BILL || b.VNO || '').trim();
        const billAgent = String(b.BCODE || '').trim();
        const billAgentUpper = billAgent.toUpperCase();
        const billHaste = String(b.haste || '').trim();
        const billHasteUpper = billHaste.toUpperCase();
        const isValidAgentRef = (v) => Boolean(v && !['DIRECT', 'SELF', 'NA', 'N/A', '-', '.'].includes(v));
        const effectiveAgCode = (isValidAgentRef(billAgentUpper) && allowedPartyCodes.has(billAgentUpper) && billAgentUpper !== code)
            ? billAgentUpper
            : ((isValidAgentRef(billHasteUpper) && allowedPartyCodes.has(billHasteUpper) && billHasteUpper !== code) ? billHasteUpper : '');
        const combinedAgentHaste = billAgent
            ? (billHaste && billAgentUpper !== billHasteUpper ? `${billAgent} (Haste: ${billHaste})` : billAgent)
            : (billHaste || '');

        if (isValidAgentRef(billAgentUpper)) {
            if (!allAgentsByParty.has(code)) allAgentsByParty.set(code, new Set());
            allAgentsByParty.get(code).add(billAgent);
            if (billAgentUpper !== code) {
                if (!customersByAgentCode.has(billAgentUpper)) customersByAgentCode.set(billAgentUpper, new Set());
                customersByAgentCode.get(billAgentUpper).add(code);
            }
        }
        if (isValidAgentRef(billHasteUpper) && billHasteUpper !== code) {
            if (!allAgentsByParty.has(code)) allAgentsByParty.set(code, new Set());
            allAgentsByParty.get(code).add(billHaste);
            if (!customersByAgentCode.has(billHasteUpper)) customersByAgentCode.set(billHasteUpper, new Set());
            customersByAgentCode.get(billHasteUpper).add(code);
        }

        let paidDays = null;
        if (b.paid === 'Y') {
            if (b.PAYDET && b.DT) {
                const d1 = new Date(b.DT).getTime();
                const d2 = new Date(b.PAYDET).getTime();
                if (!isNaN(d1) && !isNaN(d2) && d2 >= d1) {
                    paidDays = Math.round((d2 - d1) / (1000 * 60 * 60 * 24));
                }
            }
            if (paidDays === null) paidDays = 0;
        }
        const dtStatus = (b.paid === 'Y') ? (paidDays !== null ? `paid:${paidDays}` : 'paid') : '';

        const items = detMap.get(`${b.CNO}|${b.TYPE}|${b.VNO}`) || [];
        const itemRows = [];
        const netBillAmt = parseFloat(b.BILLAMT ?? b.finalamt ?? 0);

        if (items.length > 0) {
            items.forEach((it, itemIdx) => {
                const qualName = it.qual || it.altqual || '';
                const ctgry = it.CATEGORY || '';
                const pck = it.PACK || '';
                const unit = it.UNIT || 'PCS';
                const pcs = parseInt(it.PCS) || 0;
                const mts = parseFloat(it.MTS) || 0;
                const rate = parseFloat(it.RATE) || 0;
                const amt = parseFloat(it.AMT) || 0;
                const sr = it.hsn_code || '540754';

                itemRows.push([qualName, ctgry, pck, unit, pcs, mts, rate, amt, sr]);
                p.salesItems.push({ b: billNo, d: b.DT || '', q: qualName, c: ctgry, pck, unit, pcs, mts, r: rate, a: amt });

                const fsRow = [
                    b.DT || '', billNo, qualName, ctgry, pck, unit, pcs, mts, rate, amt,
                    netBillAmt, dtStatus, b.TRANSPORT || '', b.RRNO || '', b.haste ? (m.CITY1 || '') : (m.CITY1 || ''),
                    String(b.PARCELS || b.CASENO || '1'), combinedAgentHaste, itemIdx === 0
                ];
                p.finishSales.push(fsRow);

                if (effectiveAgCode) {
                    const agRep = getPartyReport(effectiveAgCode);
                    const agRow = fsRow.slice();
                    agRow[18] = m.NAME || code;
                    agRep.finishSales.push(agRow);
                }
            });
        } else {
            const fsSingle = [
                b.DT || '', billNo, b.QUAL || '', '', '', 'PCS',
                parseInt(b.TOTPCS) || 0, parseFloat(b.TOTMTS) || 0, 0,
                parseFloat(b.grossamt || netBillAmt) || 0, netBillAmt, dtStatus,
                b.TRANSPORT || '', b.RRNO || '', m.CITY1 || '',
                String(b.PARCELS || b.CASENO || '1'), combinedAgentHaste, true
            ];
            p.finishSales.push(fsSingle);
            if (effectiveAgCode) {
                const agRep = getPartyReport(effectiveAgCode);
                const agRow = fsSingle.slice();
                agRow[18] = m.NAME || code;
                agRep.finishSales.push(agRow);
            }
        }

        if (billNo) {
            p.bills[billNo] = [
                billNo, b.DT || '', m.NAME || code, phoneMap.get(code) || '',
                m.ADDRESS1 ? `${m.ADDRESS1 || ''} ${m.ADDRESS2 || ''}`.trim() : (m.CITY1 || ''),
                m.CITY1 || '', b.TRANSPORT || '', b.RRNO || '', b.RRDET || '',
                String(b.PARCELS || b.CASENO || '1'), b.WEIGHT || '', b.FREIGHT || '',
                b.EWB_NO || '', combinedAgentHaste, parseFloat(b.grossamt || netBillAmt) || 0,
                'Discount', parseFloat(b.billdis || b.DISCOUNT || 0), parseFloat(b.discamt || 0),
                parseFloat(b.VATRATE || 5), parseFloat(b.VATAMT || 0), netBillAmt,
                b.paid || 'N', dtStatus, itemRows
            ];
        }

        if (b.TRANSPORT && !transportByParty.has(code)) transportByParty.set(code, String(b.TRANSPORT).trim());
        if (billAgent && !agentByParty.has(code)) agentByParty.set(code, billAgent);

        // Missing discount entry check (matches auto_sync_accounting.js AD_AMT formula: finalamt - BILLAMT)
        const adAmt = Math.round(((parseFloat(b.finalamt) || 0) - (parseFloat(b.BILLAMT) || 0)) * 100) / 100;
        if (b.paid === 'Y' && adAmt > 0) {
            const alreadyHas = p.ledger.some(e =>
                (e.v === billNo || (e.r && e.r.includes(billNo))) &&
                (e.r && e.r.toUpperCase().includes('DISCOUNT')) &&
                (Math.abs(e.dr - adAmt) < 0.01 || Math.abs(e.cr - adAmt) < 0.01)
            );
            if (!alreadyHas) {
                const rcAmt = parseFloat(b.REC_AMT || b.finalamt || 0);
                p.ledger.push({
                    d: b.PAYDET || b.DT || '',
                    v: billNo,
                    t: 'V1',
                    r: 'DISCOUNT ON SALES (NON-GST)',
                    dr: (rcAmt >= (parseFloat(b.BILLAMT) || 0)) ? adAmt : 0,
                    cr: ((parseFloat(b.BILLAMT) || 0) > rcAmt) ? adAmt : 0,
                    f: getFirm(b.CNO)
                });
            }
        }
    });

    // C. Outstanding Bills (OUTSTANDING4 + Unadjusted B1/B2/C1/C2 from FAS vs RECPAY)
    const addOsItem = (code, osItem) => {
        const p = getPartyReport(code);
        p.outstanding.push(osItem);
        const bBrokerUpper = String(osItem.ag || '').trim().toUpperCase();
        if (bBrokerUpper) {
            if (!allAgentsByParty.has(code)) allAgentsByParty.set(code, new Set());
            allAgentsByParty.get(code).add(osItem.ag);
            if (bBrokerUpper !== code) {
                if (!customersByAgentCode.has(bBrokerUpper)) customersByAgentCode.set(bBrokerUpper, new Set());
                customersByAgentCode.get(bBrokerUpper).add(code);
                if (allowedPartyCodes.has(bBrokerUpper)) {
                    const mParty = mstPartyMap.get(code) || {};
                    const agRep = getPartyReport(bBrokerUpper);
                    agRep.outstanding.push(Object.assign({}, osItem, { party: mParty.NAME || code }));
                }
            }
            if (!agentByParty.has(code)) agentByParty.set(code, osItem.ag);
        }
    };

    ostRows.forEach(o => {
        const code = String(o.code || '').trim().toUpperCase();
        if (!code || !allowedPartyCodes.has(code)) return;
        const billDt = o.DT || '';
        const osDays = billDt ? Math.max(0, Math.floor((Date.now() - new Date(billDt).getTime()) / 86400000)) : 0;
        const rawPend = parseFloat(o.PENDAMT) || 0;
        const tp = String(o.TYPE || '').toUpperCase();
        const pamt = (tp === 'XX' || tp === 'P7') ? -rawPend : rawPend;
        const bamt = ['S1', 'S21', 'S81', 'P93'].includes(tp) ? (parseFloat(o.ACTFINALAMT || o.BILLAMT) || 0) : 0;
        let bno = String(o.BILL || o.VNO || '').trim();
        if (tp === 'P3' && bno && !bno.toUpperCase().startsWith('GR-')) bno = 'GR-' + bno;
        addOsItem(code, {
            bno,
            dt: billDt,
            bamt,
            pamt,
            ag: String(o.BROKER || '').trim(),
            ct: o.CITY || '',
            tr: String(o.TRANSPORT || '').trim(),
            du: osDays,
            f: o.SHORTNAME || getFirm(o.CNO)
        });
    });

    // Unadjusted Bank/Cash receipts (ZSB1 / ZSC1 / ZSB2 / ZSC2) directly from dbo.OUT_FAS (TALLY = 0)
    outFasRows.forEach(o => {
        const code = String(o.code || '').trim().toUpperCase();
        if (!code || !allowedPartyCodes.has(code)) return;
        const pamt = Math.round((
            (o.ACTREC_AMT !== null && o.ACTREC_AMT !== undefined)
                ? -Number(o.ACTREC_AMT)
                : (Number(o.DRAMT || 0) - Number(o.CRAMT || 0))
        ) * 100) / 100;
        if (Math.abs(pamt) < 0.01) return;
        const dt = o.DT || '';
        const osDays = dt ? Math.max(0, Math.floor((Date.now() - new Date(dt).getTime()) / 86400000)) : 0;
        const rawBill = String(o.BILL || '').trim();
        const bno = rawBill || ('V NO ' + o.VNO);
        addOsItem(code, {
            bno,
            dt,
            bamt: 0,
            pamt,
            ag: String(o.BROKER || '').trim(),
            ct: o.CITY || '',
            tr: '',
            du: osDays,
            f: o.SHORTNAME || getFirm(o.CNO)
        });
    });

    // D. MST broker assignments fallback
    mstPartyMap.forEach((m, code) => {
        if (Number(m.ATYPE) !== 1) return;
        const mstBroker = String(m.ADATIYA || '').trim();
        const mstBrokerUpper = mstBroker.toUpperCase();
        if (!mstBrokerUpper || ['DIRECT', 'SELF', 'NA', 'N/A', '-', '.'].includes(mstBrokerUpper) || mstBrokerUpper === code) return;
        if (!agentByParty.has(code)) agentByParty.set(code, mstBroker);
        if (!allAgentsByParty.has(code)) allAgentsByParty.set(code, new Set());
        allAgentsByParty.get(code).add(mstBroker);
        if (!customersByAgentCode.has(mstBrokerUpper)) customersByAgentCode.set(mstBrokerUpper, new Set());
        customersByAgentCode.get(mstBrokerUpper).add(code);
    });

    // Running ledger balances
    const ledgerBalances = new Map();
    const totalDrByParty = new Map();
    const totalCrByParty = new Map();
    Object.keys(reportsByParty).forEach(code => {
        const lList = reportsByParty[code].ledger;
        lList.sort((a, b) => (a.d || '').localeCompare(b.d || ''));
        let running = 0, totDr = 0, totCr = 0;
        lList.forEach(entry => {
            totDr += entry.dr;
            totCr += entry.cr;
            running += (entry.dr - entry.cr);
            if (Math.abs(running) < 0.01) running = 0;
            entry.bal = Math.round(running * 100) / 100;
        });
        if (Math.abs(running) < 0.01) running = 0;
        ledgerBalances.set(code, running);
        totalDrByParty.set(code, totDr);
        totalCrByParty.set(code, totCr);
    });

    // Load local PartyLinks cache (live Firebase read only when not dry-run, or read backup in dry-run)
    let localLinks = {};
    if (fs.existsSync(PARTY_LINKS_BACKUP)) {
        try { localLinks = JSON.parse(fs.readFileSync(PARTY_LINKS_BACKUP, 'utf8')); } catch (e) { }
    }

    // Compile Customer Records + Phone Directory
    const customers = [];
    const phoneDirectoryMap = {};
    const uniqueStates = new Set();
    const uniqueAgents = new Set();

    allowedPartyCodes.forEach(code => {
        const m = mstPartyMap.get(code);
        const rep = reportsByParty[code] || { ledger: [], finishSales: [], outstanding: [] };
        const linkOverride = localLinks[code] || null;

        const addrParts = [m.ADDRESS1, m.ADDRESS2, m.ADDRESS3, m.ADDRESS4].map(s => String(s || '').trim()).filter(Boolean);
        let station = (linkOverride && linkOverride.station) || String(m.CITY1 || m.STATION || '').trim();
        let state = (linkOverride && linkOverride.state) || extractState(m);
        let agent = (linkOverride && linkOverride.agent) || agentByParty.get(code) || String(m.ADATIYA || '').trim();
        const agentListSet = new Set(allAgentsByParty.get(code) || []);
        if (agent) agentListSet.add(agent);
        const agentsList = Array.from(agentListSet).filter(Boolean);
        let transport = (linkOverride && linkOverride.transport) || transportByParty.get(code) || String(m.TRANSPORT || '').trim();
        let gst = (linkOverride && linkOverride.gst) || String(m.gstin || m.GSTNO || '').trim();
        let address = (linkOverride && linkOverride.address) || addrParts.join(', ');
        let role = (linkOverride && linkOverride.role) || (Number(m.ATYPE) === 12 ? 'agent' : 'customer');
        let name = (linkOverride && linkOverride.name) || m.NAME || code;

        const cleanPhoneSet = new Set(allPhonesByParty.get(code) || []);
        if (linkOverride && linkOverride.phone) {
            extractMasterPhones(linkOverride.phone).forEach(p10 => cleanPhoneSet.add(p10));
        }
        const cleanPhones = Array.from(cleanPhoneSet);
        const phone = (linkOverride && linkOverride.phone) || cleanPhones[0] || phoneMap.get(code) || '';

        if (state) uniqueStates.add(state);
        if (agent) uniqueAgents.add(agent);

        let bal = ledgerBalances.get(code);
        if (bal === undefined) {
            bal = 0;
            rep.outstanding.forEach(o => { bal += (Number(o.pamt) || 0); });
        }
        if (Math.abs(bal) < 0.01) bal = 0;
        if (rep.outstanding.length === 0 && Math.abs(bal) < 1) bal = 0;
        const netBal = Math.abs(Math.round(bal * 100) / 100);
        const drCr = (netBal < 0.01) ? '' : (bal < 0 ? 'Cr' : 'Dr');
        const totDr = Math.round((totalDrByParty.get(code) || 0) * 100) / 100;
        const totCr = Math.round((totalCrByParty.get(code) || 0) * 100) / 100;

        customers.push({
            code, name, phone, cleanPhones, station, state, gst, address, agent, agents: agentsList, transport,
            role, atype: String(m.ATYPE), netBalance: netBal, drCr, totalDebit: totDr, totalCredit: totCr,
            outstandingCount: rep.outstanding.length, salesBillsCount: rep.finishSales.length,
            hasReports: (rep.ledger.length > 0 || rep.finishSales.length > 0 || rep.outstanding.length > 0),
            updatedAt: new Date().toISOString()
        });

        cleanPhones.forEach(p10 => {
            if (!phoneDirectoryMap[p10]) phoneDirectoryMap[p10] = { phone: p10, matchedAccounts: [], allowedDocIds: [], updatedAt: new Date().toISOString() };
            if (!phoneDirectoryMap[p10].matchedAccounts.some(a => a.code === code)) {
                phoneDirectoryMap[p10].matchedAccounts.push({ code, name, station, state, gst, agent, agents: agentsList, transport, role });
            }
        });
    });

    // Compile Mill Pending, Mill Receipt, JobWork & Supplier Masters
    const byDateDesc = (a, b) => (a.dt !== b.dt) ? String(b.dt).localeCompare(String(a.dt)) : ((parseInt(b.chal, 10) || 0) - (parseInt(a.chal, 10) || 0));
    const mPendSql = pinvRows
        .map(r => {
            const wmts = +(Number(r.WMTS) || 0).toFixed(2);
            const mrRmts = +(Number(r.MR_RMTS) || 0).toFixed(2);
            const wpcs = +(Number(r.WPCS) || 0);
            const mrRpcs = +(Number(r.MR_RPCS) || 0);
            const ppcs = Math.max(0, wpcs - mrRpcs);
            const pmts = Math.max(0, +(wmts - mrRmts).toFixed(2));
            const pret = +(Number(r.PURRATE) || 0).toFixed(2);
            return {
                dt: r.DT || '', bill: String(r.VNO || ''), chal: String(r.DESPNO || ''), frm: getFirm(r.CNO),
                lot: r.LOT || '', ql: r.QUAL || '', wmts, wpcs, mill: String(r.MILL || '').trim(),
                ppcs, pmts, wvr: String(r.WEAVER || '').trim(),
                pret, bamt: +(pmts * pret).toFixed(2), bcod: String(r.BROKER_CODE || '').trim(),
                lr: '', mrk: String(r.DESIGN || '').trim(), rmk: String(r.DRMK || '').trim(), tp: r.TYPE || ''
            };
        }).sort(byDateDesc);

    const mRecSql = millRecRows.map(r => {
        const rmts = +(Number(r.RMTS) || 0).toFixed(2);
        const wmts = +(Number(r.WMTS) || 0).toFixed(2);
        const mrt = +(Number(r.ACT_JOBRATE || r.JOBRATE) || 0).toFixed(2);
        const sht = wmts > 0 ? +(((wmts - rmts) / wmts) * 100).toFixed(2) : 0;
        return {
            dt: r.DT || '', rec: String(r.VNO || ''), gp: String(r.DESPNO || ''), chal: String(r.chalno || r.DESPNO || ''),
            frm: getFirm(r.CNO), lot: r.lot || '', ql: r.GREYQUAL || '', mill: String(r.MILL_CODE || '').trim(),
            wpcs: +(Number(r.WPCS) || 0), wmts, rpcs: +(Number(r.RPCS) || 0), rmts,
            bill: String(r.VNO || ''), mrt, sht, shm: +(wmts - rmts).toFixed(2),
            jamt: +(rmts * mrt).toFixed(2), pret: +(Number(r.RATE) || 0).toFixed(2),
            wvr: '', lr: '', dsg: String(r.PRINT_STYLE || ''), rmk: String(r.RECRMK || '')
        };
    }).sort(byDateDesc);

    const mapJwRow = (d) => {
        const sps = +(Number(d.PCS) || 0);
        const rps = +(Number(d.RPS) || 0);
        const sec = +(Number(d.SEC) || 0).toFixed(2);
        const bp = +(sps - rps - sec).toFixed(2);
        const sm = +(Number(d.MTS) || 0).toFixed(2);
        const rm = +(Number(d.RM) || 0).toFixed(2);
        return {
            dt: d.DT || '', chal: String(d.BILL || d.VNO || ''), party: String(d.code || '').trim(),
            ql: d.qual || '', sps, rps, bp, sec, rt: +(Number(d.RATE) || 0),
            sm, rm, rmk: d.RMK || '', d: d.DETAILS || '', frm: getFirm(d.CNO)
        };
    };
    const jAllRows = jwDetRows.map(mapJwRow);
    const jFullSql = jAllRows.filter(r => r.dt >= '2026-04-01').sort(byDateDesc);
    const jPendSql = jAllRows.filter(r => r.bp > 0).sort(byDateDesc);

    // Supplier masters
    const supMap = new Map();
    supMstRows.forEach(m => {
        const code = String(m.code || m.NAME || '').trim().toUpperCase();
        const phSet = new Set();
        addPartyPhonesToSet(m, phSet, acgroupByCode);
        const ps = Array.from(phSet);
        const addr = [m.ADDRESS1, m.ADDRESS2, m.ADDRESS3, m.ADDRESS4].map(s => String(s || '').trim()).filter(Boolean).join(', ');
        supMap.set(code, {
            c: code, n: m.NAME || code, p: ps[0] || '', ps,
            ct: String(m.CITY1 || '').trim(), st: extractState(m),
            br: String(m.ADATIYA || '').trim(), g: String(m.gstin || m.GSTNO || '').trim(),
            ad: addr, at: String(m.ATYPE || '')
        });
    });

    function addPartyPhonesToSet(m, set, acgMap) {
        [m.MOBILE, m.PHONE1, m.PHONE2, m.FAX1, m.CONTACT, m.MULTI_CONTACT, m.WEB_MOBILE, m.WEB_MOBILE2, m.WEB_MOBILE3, m.WEB_MOBILE4].forEach(f => {
            extractMasterPhones(f).forEach(x => set.add(x));
        });
        const gc = String(m.GCODE || '').trim().toUpperCase();
        const g = acgMap.get(gc);
        if (g) {
            [g.MOBILE, g.PHONE1, g.PHONE2, g.FAX1, g.CONTACT, g.MULTI_CONTACT].forEach(f => extractMasterPhones(f).forEach(x => set.add(x)));
        }
    }

    if (IS_DRY_RUN) {
        fs.writeFileSync(path.join(CACHE_DIR, 'sql_dryrun_customers.json'), JSON.stringify(customers));
        fs.writeFileSync(path.join(CACHE_DIR, 'sql_dryrun_reports.json'), JSON.stringify(reportsByParty));

        console.log('\n⏱️ SQL QUERY TIMINGS (OPTION (MAXDOP 1)):');
        let totalSqlMs = 0;
        timings.forEach(t => {
            totalSqlMs += t.ms;
            console.log(`  - ${t.label.padEnd(26)} : ${String(t.ms).padStart(5)} ms  (${t.rows} rows)`);
        });
        console.log(`  TOTAL SQL QUERY TIME       : ${totalSqlMs} ms | Total dry-run runtime: ${Date.now() - startTs} ms`);

        // Side-by-side comparison vs current JSON cache
        const jsonCusts = JSON.parse(fs.readFileSync(path.join(CACHE_DIR, 'accounting_customers.json'), 'utf8'));
        const jsonReps = JSON.parse(fs.readFileSync(path.join(CACHE_DIR, 'accounting_reports.json'), 'utf8'));

        const jCustMap = new Map(jsonCusts.map(c => [String(c.code || '').toUpperCase(), c]));
        const sumStats = (list, repDict) => {
            let fsCnt = 0, osCnt = 0, osSum = 0;
            list.filter(c => c.role === 'customer').forEach(c => {
                const r = repDict[c.code] || {};
                fsCnt += (r.finishSales || []).length;
                (r.outstanding || []).forEach(o => { osCnt++; osSum += Number(o.pamt) || 0; });
            });
            return {
                customers: list.filter(c => c.role === 'customer').length,
                agents: list.filter(c => c.role === 'agent').length,
                fsCnt, osCnt, osSum: Math.round(osSum)
            };
        };

        const sqlStat = sumStats(customers, reportsByParty);
        const jStat = sumStats(jsonCusts, jsonReps);

        console.log('\n📊 SIDE-BY-SIDE TALLY COMPARISON (SQL Dry-Run vs JSON Cache):');
        console.log(`  Customers (ATYPE=1)   : SQL=${sqlStat.customers} | JSON=${jStat.customers}`);
        console.log(`  Agents (ATYPE=12)     : SQL=${sqlStat.agents} | JSON=${jStat.agents}`);
        console.log(`  Finish Sales Rows     : SQL=${sqlStat.fsCnt} | JSON=${jStat.fsCnt}`);
        console.log(`  Outstanding Bills     : SQL=${sqlStat.osCnt} | JSON=${jStat.osCnt}`);
        console.log(`  Grand Total Pend (Rs) : SQL=${sqlStat.osSum.toLocaleString('en-IN')} | JSON=${jStat.osSum.toLocaleString('en-IN')}`);
        console.log(`  Mill & JobWork Ready  : mPend=${mPendSql.length} (pmts=${Math.round(mPendSql.reduce((a,r)=>a+r.pmts,0))}), mRec=${mRecSql.length}, jFull=${jFullSql.length}, jPend=${jPendSql.length}, suppliers=${supMap.size}`);

        // Sample diff on 5 active parties
        const active5 = customers
            .filter(c => c.role === 'customer' && c.salesBillsCount > 10 && c.outstandingCount > 3 && jCustMap.has(c.code))
            .sort((a, b) => b.totalDebit - a.totalDebit)
            .slice(0, 5);

        console.log('\n🔍 SAMPLE DIFF ON 5 ACTIVE PARTIES (SQL vs JSON Cache):');
        active5.forEach(sc => {
            const jc = jCustMap.get(sc.code);
            const sr = reportsByParty[sc.code] || {};
            const jr = jsonReps[sc.code] || {};
            const sOs = Math.round((sr.outstanding || []).reduce((a, o) => a + (Number(o.pamt) || 0), 0));
            const jOs = Math.round((jr.outstanding || []).reduce((a, o) => a + (Number(o.pamt) || 0), 0));
            const sBal = `${sc.netBalance} ${sc.drCr}`;
            const jBal = `${jc.netBalance} ${jc.drCr}`;
            console.log(`  [${sc.code}]`);
            console.log(`    Ledger Bal : SQL=${sBal} | JSON=${jBal}`);
            console.log(`    O/S Pending: SQL=Rs.${sOs} (${(sr.outstanding||[]).length} bills) | JSON=Rs.${jOs} (${(jr.outstanding||[]).length} bills)`);
            console.log(`    Sales Rows : SQL=${(sr.finishSales||[]).length} | JSON=${(jr.finishSales||[]).length}`);
            console.log(`    Phones/Ag  : SQL=${sc.cleanPhones.length} ph (${sc.agent||'-'}) | JSON=${(jc.cleanPhones||[]).length} ph (${jc.agent||'-'})`);
        });

        console.log('\n✅ Dry-run complete. ZERO Firestore writes, ZERO sync_hashes.json or accounting_*.json edits.');
        return;
    }

    // Live write path intentionally guarded until Stage 3 confirmation
    console.log('Live SQL sync mode is ready for Stage 3 approval.');
}

runSqlSync().catch(err => {
    console.error('❌ SQL Sync Error:', err.message);
    process.exit(1);
});
