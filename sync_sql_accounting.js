/**
 * Durga Sarees - Direct Read-Only SQL Accounting Sync ("Firebase Brain" Model)
 * --------------------------------------------------------------------------
 * Strictly READ-ONLY connection to LAN SQL Server (10.10.10.140:1424 / IMMBE2627).
 * - Uses durga_readonly credentials from .env (encrypt:false, trustServerCertificate:true).
 * - Every query uses WITH (NOLOCK), OPTION (MAXDOP 1), explicit column lists,
 *   and CONVERT(varchar(10), col, 23) for dates (avoids UTC/IST day shift).
 * - Code-level guard blocks any non-SELECT or write/DDL statement.
 * - Full schema/push parity with auto_sync_accounting.js: live PartyLinks & custom contacts,
 *   AgentDirectories, PhoneDirectory.allowedDocIds, dir_chunk_0..N, AccountingMeta,
 *   Mill/JobWork/Supplier chunks, >900KB doc trimming, MD5 delta hashing, 100-doc/3.5MB
 *   byte-aware batches with 3-attempt retry, and lockfile concurrency guard.
 * - Supports --dry-run: writes ONLY erp_sync_cache/sql_dryrun_*.json (zero Firestore writes,
 *   zero sync_hashes.json / accounting_*.json / party_links_backup.json overwrites).
 */

const fs = require('fs');
const os = require('os');
const dns = require('dns');
const path = require('path');
const crypto = require('crypto');
const sql = require('mssql');
require('dotenv').config({ path: path.join(__dirname, '.env') });

// Prefer IPv4 first to avoid IPv6 stalls inside Alpine Docker containers
try { dns.setDefaultResultOrder('ipv4first'); } catch (e) { }

// Keep CPU priority BelowNormal so background runs never load PC6/DELL6 or NAS
try { os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (e) { }

const IS_DRY_RUN = process.argv.includes('--dry-run');
const SKIP_LOCAL_DUMP = process.env.SKIP_LOCAL_DUMP === '1' || process.env.SKIP_LOCAL_DUMP === 'true';
const CACHE_DIR = path.join(__dirname, 'erp_sync_cache');
const HASHES_FILE = path.join(CACHE_DIR, 'sync_hashes.json');
const PARTY_LINKS_BACKUP = path.join(CACHE_DIR, 'party_links_backup.json');
const LOCK_FILE = path.join(CACHE_DIR, 'sql_sync.lock');
const PROJECT_ID = 'durga-sarees';

if (!fs.existsSync(CACHE_DIR)) {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
}

// ── Lockfile Guard (prevents overlapping runs) ───────────────────
function acquireLock() {
    if (fs.existsSync(LOCK_FILE)) {
        try {
            const info = JSON.parse(fs.readFileSync(LOCK_FILE, 'utf8'));
            const ageMs = Date.now() - (info.startedAt || 0);
            if (ageMs < 15 * 60 * 1000 && info.pid && info.pid !== process.pid) {
                let alive = false;
                try { process.kill(info.pid, 0); alive = true; } catch (e) { alive = false; }
                if (alive) {
                    console.warn(`⏳ Another SQL sync process (PID ${info.pid}) is already running (${Math.round(ageMs / 1000)}s old). Exiting cleanly.`);
                    return false;
                }
            }
        } catch (e) { /* stale or unreadable lockfile */ }
    }
    fs.writeFileSync(LOCK_FILE, JSON.stringify({ pid: process.pid, startedAt: Date.now(), mode: IS_DRY_RUN ? 'dry-run' : 'live' }));
    return true;
}

function releaseLock() {
    try {
        if (fs.existsSync(LOCK_FILE)) {
            const info = JSON.parse(fs.readFileSync(LOCK_FILE, 'utf8'));
            if (!info.pid || info.pid === process.pid) fs.unlinkSync(LOCK_FILE);
        }
    } catch (e) { /* ignore cleanup error */ }
}

['SIGINT', 'SIGTERM', 'SIGHUP'].forEach(sig => {
    process.on(sig, () => {
        releaseLock();
        process.exit(0);
    });
});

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
function base64UrlEncode(input) {
    return Buffer.from(input).toString('base64')
        .replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

async function getServiceAccountAccessToken(saPath) {
    const sa = JSON.parse(fs.readFileSync(saPath, 'utf8'));
    if (!sa.client_email || !sa.private_key) {
        throw new Error('Missing client_email or private_key in service account JSON');
    }
    const nowSec = Math.floor(Date.now() / 1000);
    const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const payload = base64UrlEncode(JSON.stringify({
        iss: sa.client_email,
        scope: 'https://www.googleapis.com/auth/datastore',
        aud: sa.token_uri || 'https://oauth2.googleapis.com/token',
        exp: nowSec + 3600,
        iat: nowSec
    }));
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(`${header}.${payload}`);
    const signature = base64UrlEncode(signer.sign(sa.private_key));
    const assertion = `${header}.${payload}.${signature}`;

    const res = await fetch(sa.token_uri || 'https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${encodeURIComponent(assertion)}`
    });
    if (!res.ok) {
        const errBody = await res.text();
        throw new Error(`OAuth token exchange HTTP ${res.status}: ${errBody.slice(0, 200)}`);
    }
    const json = await res.json();
    if (!json.access_token) throw new Error('OAuth response missing access_token');
    return json.access_token;
}

async function getFirebaseAccessToken() {
    const saPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH
        ? path.resolve(__dirname, process.env.FIREBASE_SERVICE_ACCOUNT_PATH)
        : path.join(__dirname, 'firebase-service-account.json');

    if (fs.existsSync(saPath)) {
        try {
            const saToken = await getServiceAccountAccessToken(saPath);
            console.log(`🔑 Authenticated via Service Account (${path.basename(saPath)})`);
            return saToken;
        } catch (e) {
            console.error(`❌ Service account auth failed (${path.basename(saPath)}):`, e.message);
        }
    } else {
        console.warn(`ℹ️ Service account key not found at ${saPath}; checking local CLI fallback.`);
    }

    const cliConfigPath = 'C:/Users/DELLNEW/.config/configstore/firebase-tools.json';
    const cliAuthPath = 'C:/Users/DELLNEW/AppData/Roaming/npm/node_modules/firebase-tools/lib/auth';
    if (fs.existsSync(cliConfigPath) && fs.existsSync(cliAuthPath)) {
        try {
            const auth = require(cliAuthPath);
            const c = require(cliConfigPath);
            if (c && c.tokens && c.tokens.refresh_token) {
                const tokenObj = await auth.getAccessToken(c.tokens.refresh_token, c.tokens.scopes || []);
                if (tokenObj && tokenObj.access_token) return tokenObj.access_token;
            }
        } catch (e) {
            console.warn('⚠️ Could not obtain Firebase CLI token:', e.message);
        }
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
    const copy = Object.assign({}, obj);
    delete copy.updatedAt;
    delete copy.lastSyncedAt;
    delete copy.lastCheckedAt;
    if (Array.isArray(copy.outstanding)) {
        copy.outstanding = copy.outstanding.map(o => {
            if (o && typeof o === 'object' && !Array.isArray(o)) {
                const oc = Object.assign({}, o);
                delete oc.du;
                return oc;
            }
            return o;
        });
    }
    return crypto.createHash('md5').update(JSON.stringify(copy)).digest('hex');
}

// ── Main SQL Sync Pipeline ───────────────────────────────────────
async function runSqlSync() {
    if (!acquireLock()) return;

    try {
        const startTs = Date.now();
        console.log('====================================================');
        console.log(`🔄 Durga Sarees - Direct SQL Sync (${IS_DRY_RUN ? 'DRY RUN' : 'LIVE'})`);
        console.log(`⏰ Time: ${new Date().toLocaleString('en-IN')}`);
        console.log('====================================================');

        if (!process.env.SQL_PASSWORD) {
            throw new Error('SQL_PASSWORD missing in .env');
        }

        const sqlHost = process.env.SQL_HOST || '10.10.10.140';
        const sqlPort = parseInt(process.env.SQL_PORT, 10) || 1424;

        let pool = null;
        try {
            pool = await sql.connect({
                server: sqlHost,
                port: sqlPort,
                database: process.env.SQL_DB || 'IMMBE2627',
                user: process.env.SQL_USER || 'durga_readonly',
                password: process.env.SQL_PASSWORD,
                connectionTimeout: 10000,
                requestTimeout: 25000,
                pool: { max: 2, min: 0, idleTimeoutMillis: 10000 },
                options: { encrypt: false, trustServerCertificate: true }
            });
        } catch (connErr) {
            const code = String(connErr.code || (connErr.originalError && connErr.originalError.code) || '').toUpperCase();
            const msg = String(connErr.message || '');
            if (['ESOCKET', 'ECONNREFUSED', 'ETIMEDOUT', 'EHOSTUNREACH', 'ENETUNREACH'].includes(code) || /timeout|failed to connect|econnrefused|esocket/i.test(msg)) {
                console.log(`⏸️ SQL Server ${sqlHost}:${sqlPort} unreachable (PC6 offline). Skipping this cycle.`);
                return;
            }
            throw connErr;
        }

        const timings = [];
        let compRows, mstRows, acgRows, fasRows, blsRows, detRows, ostRows, outFasRows, pinvRows, millRecRows, jwDetRows, purBlsRows, purDetRows;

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
                    WHERE ATYPE IN (1, 12, 2, 14, 113, 114, 119, 126)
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
                           f.DRAMT, f.CRAMT, f.RMK, f.refcode, f.DOCNO, f.BILLNO
                    FROM dbo.FAS f WITH (NOLOCK)
                    JOIN dbo.MASTER m WITH (NOLOCK) ON m.code = f.code
                    WHERE m.ATYPE IN (1, 12, 2, 14, 113, 114, 119, 126)
                    ORDER BY f.DATE, f.TYPE, f.VNO, f.SRNO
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
                           b.BCODE, b.haste, b.TRANSPORT, b.RRNO, b.PLACE,
                           CONVERT(varchar(10), b.RRDATE, 23) AS RRDET,
                           b.PARCELS, b.CASENO, b.WEIGHT, b.FREIGHT, b.EWB_NO,
                           b.QUAL, b.TOTPCS, b.TOTMTS, b.billdis, b.discamt,
                           b.VATRATE, b.VATAMT, b.DISCOUNT
                    FROM dbo.BILLS b WITH (NOLOCK)
                    JOIN dbo.MASTER m WITH (NOLOCK) ON m.code = b.code
                    WHERE m.ATYPE IN (1, 12)
                      AND b.CNO = 4
                      AND b.DATE >= '2026-04-01'
                      AND b.TYPE IN ('S1','O20','P7','P3','S8','P92','S92','S29','P93')
                    ORDER BY b.DATE, b.TYPE, b.VNO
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
                           o.BROKER, o.CITY, b.TRANSPORT
                    FROM dbo.OUTSTANDING4 o WITH (NOLOCK)
                    JOIN dbo.MASTER m WITH (NOLOCK) ON m.code = o.code
                    LEFT JOIN dbo.BILLS b WITH (NOLOCK) ON b.CNO = o.CNO AND b.TYPE = o.TYPE AND b.VNO = o.VNO
                    WHERE m.ATYPE IN (1, 2, 14, 113, 114, 119, 126)
                      AND o.paid = 'N'
                      AND o.PENDAMT <> 0
                      AND o.TYPE IN ('S1','XX','S8','P3','P7','S77','S92','S21','S81','P93','P1','P2','P5','P8','P95','J1','O5','O6','O22','O98','S66')
                    ORDER BY o.DATE, o.TYPE, o.VNO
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
                    ORDER BY o.DATE, o.TYPE, o.VNO
                    OPTION (MAXDOP 1)
                `, timings),
                r => `${r.CNO}|${r.TYPE}|${r.VNO}|${String(r.code || '').trim().toUpperCase()}`
            );

            // Mill Pending (PINVTRN minus cumulative MILLREC consumed WPCS/WMTS per CARDNO)
            pinvRows = await safeSelect(pool, 'PINVTRN+MILLREC (Mill Pend)', `
                SELECT p.CNO, p.TYPE, p.VNO, p.CARDNO, p.WEAVER,
                       CONVERT(varchar(10), p.DDATE, 23) AS DT,
                       p.DESPNO, p.QUAL, p.WMTS, p.WPCS, p.MILL,
                       ISNULL(mr.MR_WPCS, 0) AS MR_WPCS,
                       ISNULL(mr.MR_WMTS, 0) AS MR_WMTS,
                       p.PURRATE, p.RATE, p.BROKER_CODE, p.DESIGN, p.LOT, p.DRMK
                FROM dbo.PINVTRN p WITH (NOLOCK)
                LEFT JOIN (
                    SELECT CNO, CARDNO, SUM(ISNULL(WPCS, 0)) AS MR_WPCS, SUM(ISNULL(WMTS, 0)) AS MR_WMTS
                    FROM dbo.MILLREC WITH (NOLOCK)
                    WHERE CNO = 4
                    GROUP BY CNO, CARDNO
                ) mr ON mr.CNO = p.CNO AND mr.CARDNO = p.CARDNO
                WHERE p.CNO = 4 AND p.MILL IS NOT NULL AND p.MILL <> '*' AND p.MILL <> 'GODOWN STOCK'
                  AND (ISNULL(p.WMTS, 0) - ISNULL(mr.MR_WMTS, 0)) > 0.01
                OPTION (MAXDOP 1)
            `, timings);

            // Mill Receipt (grouped 1 row per CARDNO for CUTDATE >= 2026-04-01 matching MILL.json)
            millRecRows = await safeSelect(pool, 'MILLREC (Mill Receipt)', `
                SELECT m.CNO, m.CARDNO,
                       MAX(CONVERT(varchar(10), m.CUTDATE, 23)) AS DT,
                       MAX(CONVERT(varchar(10), p.DDATE, 23)) AS DDT,
                       MAX(m.RECCARDNO) AS RECCARDNO,
                       MAX(m.DESPNO) AS DESPNO,
                       MAX(m.chalno) AS chalno,
                       MAX(m.MILL_CODE) AS MILL_CODE,
                       MAX(m.GREYQUAL) AS GREYQUAL,
                       ISNULL(p.WPCS, MAX(m.WPCS)) AS WPCS,
                       ISNULL(p.WMTS, MAX(m.WMTS)) AS WMTS,
                       SUM(ISNULL(m.RPCS, 0)) AS RPCS,
                       SUM(ISNULL(m.RMTS, 0)) AS RMTS,
                       MAX(ISNULL(m.ACT_JOBRATE, m.JOBRATE)) AS MRT,
                       ISNULL(p.PURRATE, MAX(m.RATE)) AS PRET,
                       MAX(m.lot) AS lot,
                       MAX(m.RECRMK) AS RECRMK,
                       MAX(m.PRINT_STYLE) AS PRINT_STYLE,
                       MAX(p.VNO) AS P_VNO,
                       ISNULL(MAX(p.WEAVER), '') AS WEAVER,
                       ISNULL(MAX(p.DESIGN), '') AS DESIGN
                FROM dbo.MILLREC m WITH (NOLOCK)
                LEFT JOIN dbo.PINVTRN p WITH (NOLOCK) ON p.CNO = m.CNO AND p.CARDNO = m.CARDNO
                WHERE m.CNO = 4 AND m.CUTDATE >= '2026-04-01'
                  AND m.MILL_CODE IS NOT NULL AND m.MILL_CODE <> '*' AND m.MILL_CODE <> 'GODOWN STOCK'
                GROUP BY m.CNO, m.CARDNO, p.WPCS, p.WMTS, p.PURRATE
                HAVING SUM(ISNULL(m.RPCS, 0)) > 0 OR SUM(ISNULL(m.RMTS, 0)) > 0
                OPTION (MAXDOP 1)
            `, timings);

            // Job Work (BILLS + BILLDET O5 joined with P5 TRACK_TYPE='O5')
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

            // Grey Purchase (P1) & Finish Purchase (P2)
            purBlsRows = dedupeByKey(
                await safeSelect(pool, 'BILLS (Grey & Finish Pur)', `
                    SELECT b.CNO, b.TYPE, b.VNO, b.code, b.BILL,
                           CONVERT(varchar(10), b.DATE, 23) AS DT,
                           b.paid, b.BILLAMT, b.finalamt, b.grossamt,
                           b.BCODE, b.QUAL, b.TOTPCS, b.TOTMTS, b.RATE, b.KG_MTS, b.KG_RATE
                    FROM dbo.BILLS b WITH (NOLOCK)
                    WHERE b.CNO = 4
                      AND b.DATE >= '2026-04-01'
                      AND b.TYPE IN ('P1','P2')
                    ORDER BY b.DATE DESC, b.TYPE, b.VNO DESC
                    OPTION (MAXDOP 1)
                `, timings),
                r => `${r.CNO}|${r.TYPE}|${r.VNO}`
            );

            purDetRows = dedupeByKey(
                await safeSelect(pool, 'BILLDET (Pur Lines)', `
                    SELECT d.CNO, d.TYPE, d.VNO, d.SRNO, d.qual, d.CATEGORY,
                           d.UNIT, d.PCS, d.MTS, d.RATE, d.AMT
                    FROM dbo.BILLDET d WITH (NOLOCK)
                    JOIN dbo.BILLS b WITH (NOLOCK) ON b.CNO = d.CNO AND b.TYPE = d.TYPE AND b.VNO = d.VNO
                    WHERE b.CNO = 4
                      AND b.DATE >= '2026-04-01'
                      AND b.TYPE IN ('P1','P2')
                    ORDER BY d.CNO, d.TYPE, d.VNO, d.SRNO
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

        // Step 2: Build Allowed Parties (ATYPE 1 & 12) + Supplier Masters
        const SUP_TYPES = new Set(['2', '14', '113', '114', '119', '126']);
        const allowedPartyCodes = new Set();
        const supPartyCodes = new Set();
        const mstPartyMap = new Map();
        const allMstRows = [];

        mstRows.forEach(m => {
            const at = Number(m.ATYPE);
            const code = String(m.code || m.NAME || '').trim().toUpperCase();
            if (!code || code === '---' || code === '*') return;
            allMstRows.push(m);
            if (at === 1 || at === 12) {
                allowedPartyCodes.add(code);
                mstPartyMap.set(code, m);
            } else if (SUP_TYPES.has(String(m.ATYPE || '').trim())) {
                supPartyCodes.add(code);
            }
        });

        // Step 3: Phone mappings from ACGROUP & MASTER (merging ACGROUP via GCODE/code)
        const acgroupByCode = new Map();
        acgRows.forEach(g => {
            const gc = String(g.gcode || g.NAME || '').trim().toUpperCase();
            if (gc) acgroupByCode.set(gc, g);
        });
        compRows = null;
        mstRows = null;
        acgRows = null;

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
            const gCode = String(m.GCODE || '').trim().toUpperCase();
            const g = acgroupByCode.get(gCode) || acgroupByCode.get(code);
            if (g) {
                addPartyPhones(code, [g.MOBILE, g.PHONE1, g.PHONE2, g.FAX1, g.CONTACT, g.MULTI_CONTACT]);
            }
            addPartyPhones(code, [
                m.MOBILE, m.PHONE1, m.PHONE2, m.FAX1, m.CONTACT, m.MULTI_CONTACT,
                m.WEB_MOBILE, m.WEB_MOBILE2, m.WEB_MOBILE3, m.WEB_MOBILE4
            ]);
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
            if (!code || (!allowedPartyCodes.has(code) && !supPartyCodes.has(code))) return;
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
        const BLS_DT_MAP = { S1: 'os', O20: 'zso', P7: 'cn', P3: 'cn', S8: 'dn', P92: 'zcn', S92: 'zdn', S29: 'os', P93: 'zp' };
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
            const tpUpper = String(b.TYPE || '').toUpperCase();
            const dtStatus = (b.paid === 'Y') ? (paidDays !== null ? `paid:${paidDays}` : 'paid') : (BLS_DT_MAP[tpUpper] || '');

            const items = detMap.get(`${b.CNO}|${b.TYPE}|${b.VNO}`) || [];
            const itemRows = [];
            const netBillAmt = parseFloat(b.BILLAMT ?? b.finalamt ?? 0);
            const placeName = String(b.PLACE || m.CITY1 || '').trim();
            const partyDisplayName = String(m.NAME || code).trim();

            if (items.length > 0) {
                items.forEach((it, itemIdx) => {
                    const qualName = String(it.qual || it.altqual || '').trim();
                    const ctgry = String(it.CATEGORY || '').trim();
                    const pck = String(it.PACK || '').trim();
                    const unit = String(it.UNIT || 'PCS').trim();
                    const pcs = parseInt(it.PCS, 10) || 0;
                    const mts = parseFloat(it.MTS) || 0;
                    const rate = parseFloat(it.RATE) || 0;
                    const amt = parseFloat(it.AMT) || 0;
                    const sr = String(it.hsn_code || '540754').trim();

                    itemRows.push([qualName, ctgry, pck, unit, pcs, mts, rate, amt, sr]);
                    p.salesItems.push({ b: billNo, d: b.DT || '', q: qualName, c: ctgry, pck, unit, pcs, mts, r: rate, a: amt });

                    const fsRow = [
                        b.DT || '', billNo, qualName, ctgry, pck, unit, pcs, mts, rate, amt,
                        netBillAmt, dtStatus, String(b.TRANSPORT || '').trim(), String(b.RRNO || '').trim(), placeName,
                        String(b.PARCELS || b.CASENO || '1'), combinedAgentHaste, itemIdx === 0
                    ];
                    p.finishSales.push(fsRow);

                    if (effectiveAgCode) {
                        const agRep = getPartyReport(effectiveAgCode);
                        const agRow = fsRow.slice();
                        agRow[18] = partyDisplayName;
                        agRep.finishSales.push(agRow);
                    }
                });
            } else {
                const fsSingle = [
                    b.DT || '', billNo, String(b.QUAL || '').trim(), '', '', 'PCS',
                    parseInt(b.TOTPCS, 10) || 0, parseFloat(b.TOTMTS) || 0, 0,
                    parseFloat(b.grossamt || netBillAmt) || 0, netBillAmt, dtStatus,
                    String(b.TRANSPORT || '').trim(), String(b.RRNO || '').trim(), placeName,
                    String(b.PARCELS || b.CASENO || '1'), combinedAgentHaste, true
                ];
                p.finishSales.push(fsSingle);
                if (effectiveAgCode) {
                    const agRep = getPartyReport(effectiveAgCode);
                    const agRow = fsSingle.slice();
                    agRow[18] = partyDisplayName;
                    agRep.finishSales.push(agRow);
                }
            }

            if (billNo) {
                p.bills[billNo] = [
                    billNo, b.DT || '', partyDisplayName, phoneMap.get(code) || '',
                    m.ADDRESS1 ? `${m.ADDRESS1 || ''} ${m.ADDRESS2 || ''}`.trim() : placeName,
                    placeName, String(b.TRANSPORT || '').trim(), String(b.RRNO || '').trim(), b.RRDET || '',
                    String(b.PARCELS || b.CASENO || '1'), String(b.WEIGHT ?? '0'), String(b.FREIGHT ?? '0'),
                    String(b.EWB_NO || '').trim(), combinedAgentHaste, parseFloat(b.grossamt || netBillAmt) || 0,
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

        // C. Outstanding Bills (OUTSTANDING4 + Unadjusted ZSB1/ZSC1/ZSB2/ZSC2 from OUT_FAS)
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
            const isCustOst = allowedPartyCodes.has(code) && Number((mstPartyMap.get(code) || {}).ATYPE) === 1;
            const isSupOst = !isCustOst && supPartyCodes.has(code);
            if (!code || (!isCustOst && !isSupOst)) return;
            const billDt = o.DT || '';
            const osDays = billDt ? Math.max(0, Math.floor((Date.now() - new Date(billDt).getTime()) / 86400000)) : 0;
            const rawPend = parseFloat(o.PENDAMT) || 0;
            const tp = String(o.TYPE || '').toUpperCase();
            if (isCustOst && !['S1', 'XX', 'S8', 'P3', 'P7', 'S77', 'S92', 'S21', 'S81', 'P93'].includes(tp)) return;
            const pamt = isSupOst
                ? (['XX', 'P7', 'S66', 'S92'].includes(tp) ? rawPend : -rawPend)
                : ((tp === 'XX' || tp === 'P7') ? -rawPend : rawPend);
            const bamt = isSupOst
                ? (['XX', 'P7'].includes(tp) ? 0 : (parseFloat(o.ACTFINALAMT || o.BILLAMT) || 0))
                : (['S1', 'S21', 'S81', 'P93'].includes(tp) ? (parseFloat(o.ACTFINALAMT || o.BILLAMT) || 0) : 0);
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
            addOsItem(code, {
                bno: rawBill || ('V NO ' + o.VNO),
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

        // Running ledger balances & chronological outstanding sort
        const ledgerBalances = new Map();
        const totalDrByParty = new Map();
        const totalCrByParty = new Map();
        Object.keys(reportsByParty).forEach(code => {
            if (reportsByParty[code].outstanding.length > 1) {
                reportsByParty[code].outstanding.sort((a, b) =>
                    (a.dt || '').localeCompare(b.dt || '') ||
                    String(a.bno || '').localeCompare(String(b.bno || ''), undefined, { numeric: true, sensitivity: 'base' })
                );
            }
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

        // Free raw SQL arrays and DET map immediately after compilation to keep RAM flat
        detMap.clear();
        fasRows = null;
        blsRows = null;
        detRows = null;
        ostRows = null;
        outFasRows = null;

        // Step 6: Fetch live PartyLinks from Firestore & merge into local cache (exact parity with auto_sync_accounting.js)
        let localLinks = {};
        if (fs.existsSync(PARTY_LINKS_BACKUP)) {
            try { localLinks = JSON.parse(fs.readFileSync(PARTY_LINKS_BACKUP, 'utf8')); } catch (e) { }
        }
        const firebaseToken = await getFirebaseAccessToken();
        if (firebaseToken) {
            try {
                let pageToken = '';
                let fetchedCount = 0;
                let fetchOk = true;
                do {
                    const url = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/PartyLinks?pageSize=1000` + (pageToken ? `&pageToken=${pageToken}` : '');
                    let res = null;
                    let lastFetchErr = null;
                    for (let attempt = 1; attempt <= 3; attempt++) {
                        try {
                            res = await fetch(url, { headers: { 'Authorization': 'Bearer ' + firebaseToken } });
                            if (res.ok || (res.status < 500 && res.status !== 429)) {
                                lastFetchErr = null;
                                break;
                            }
                            lastFetchErr = new Error(`HTTP ${res.status}`);
                        } catch (err) {
                            lastFetchErr = err;
                        }
                        if (attempt < 3) {
                            console.warn(`⚠️ PartyLinks fetch error (attempt ${attempt}/3): ${lastFetchErr.message}. Retrying in 2s...`);
                            await new Promise(r => setTimeout(r, 2000));
                        }
                    }
                    if (lastFetchErr) {
                        console.warn(`⚠️ PartyLinks fetch failed after 3 attempts: ${lastFetchErr.message}`);
                        fetchOk = false;
                        break;
                    }
                    if (res && res.ok) {
                        const json = await res.json();
                        (json.documents || []).forEach(doc => {
                            const f = doc.fields || {};
                            const rawCode = (f.partyCode && f.partyCode.stringValue) || decodeURIComponent(doc.name.split('/').pop());
                            const code = String(rawCode || '').trim().toUpperCase();
                            if (code) {
                                localLinks[code] = Object.assign(localLinks[code] || {}, {
                                    name: (f.partyName && f.partyName.stringValue) || (f.name && f.name.stringValue) || (localLinks[code] && localLinks[code].name),
                                    phone: f.phone ? f.phone.stringValue : (localLinks[code] && localLinks[code].phone),
                                    transport: f.transport ? f.transport.stringValue : (localLinks[code] && localLinks[code].transport),
                                    agent: f.agent ? f.agent.stringValue : (localLinks[code] && localLinks[code].agent),
                                    state: f.state ? f.state.stringValue : (localLinks[code] && localLinks[code].state),
                                    role: f.role ? f.role.stringValue : (localLinks[code] && localLinks[code].role),
                                    station: f.station ? f.station.stringValue : (localLinks[code] && localLinks[code].station),
                                    gst: f.gst ? f.gst.stringValue : (localLinks[code] && localLinks[code].gst),
                                    address: f.address ? f.address.stringValue : (localLinks[code] && localLinks[code].address),
                                    firm: f.firm ? f.firm.stringValue : (localLinks[code] && localLinks[code].firm)
                                });
                                fetchedCount++;
                            }
                        });
                        pageToken = json.nextPageToken || '';
                    } else {
                        console.warn(`⚠️ PartyLinks fetch returned HTTP ${res ? res.status : 'unknown'}`);
                        fetchOk = false;
                        break;
                    }
                } while (pageToken);
                if (fetchOk && !IS_DRY_RUN) {
                    fs.writeFileSync(PARTY_LINKS_BACKUP, JSON.stringify(localLinks, null, 2));
                }
                if (fetchOk) {
                    console.log(`✅ Live PartyLinks fetched: ${fetchedCount} links (${IS_DRY_RUN ? 'read-only dry-run' : 'merged into backup cache'}).`);
                }
            } catch (e) {
                console.warn('⚠️ Could not fetch live PartyLinks from Firestore:', e.message);
            }
        }

        // Step 7: Compile Customer Summaries & Phone Directory (exact schema/key parity with auto_sync_accounting.js)
        const nowIso = new Date().toISOString();
        const customers = [];
        const phoneDirectoryMap = {};
        const uniqueStates = new Set();
        const uniqueAgents = new Set();

        allowedPartyCodes.forEach(code => {
            const m = mstPartyMap.get(code);
            if (!m) return;
            const isAgent = (Number(m.ATYPE) === 12);
            const rep = reportsByParty[code] || { ledger: [], salesItems: [], finishSales: [], transport: [], outstanding: [] };

            let bal = ledgerBalances.get(code);
            if (bal === undefined) {
                bal = 0;
                rep.outstanding.forEach(o => { bal += (Number(o.pamt) || 0); });
            }
            if (Math.abs(bal) < 0.01) bal = 0;
            if (rep.outstanding.length === 0 && Math.abs(bal) < 1) bal = 0;
            const absBal = Math.abs(bal || 0);
            const drCr = (absBal < 0.01) ? '' : (bal < 0 ? 'Cr' : 'Dr');

            let primaryPhone = phoneMap.get(code) || '';
            const phonesSet = new Set(allPhonesByParty.get(code) || []);
            const partyDisplayName = String(m.NAME || code).trim();
            const partyNameUpper = partyDisplayName.toUpperCase();
            const linkData = localLinks[code] || localLinks[partyNameUpper] || null;
            if (linkData && linkData.phone) {
                extractMasterPhones(linkData.phone).forEach(pClean => {
                    if (!primaryPhone) primaryPhone = pClean;
                    phonesSet.add(pClean);
                });
            }

            const detectedState = extractState(m);
            const finalState = (linkData && linkData.state) ? linkData.state : detectedState;
            const finalStation = (linkData && linkData.station) ? linkData.station : String(m.CITY1 || m.STATION || '').trim();
            const finalTransport = (linkData && linkData.transport) ? linkData.transport : (transportByParty.get(code) || '');
            const finalAgent = (linkData && linkData.agent) ? linkData.agent : (agentByParty.get(code) || '');

            if (finalAgent) {
                const finalAgentUpper = String(finalAgent).trim().toUpperCase();
                if (!allAgentsByParty.has(code)) allAgentsByParty.set(code, new Set());
                allAgentsByParty.get(code).add(finalAgent);
                if (!isAgent && finalAgentUpper && !['DIRECT', 'SELF', 'NA', 'N/A', '-', '.'].includes(finalAgentUpper) && finalAgentUpper !== code) {
                    if (!customersByAgentCode.has(finalAgentUpper)) customersByAgentCode.set(finalAgentUpper, new Set());
                    customersByAgentCode.get(finalAgentUpper).add(code);
                }
            }
            const customerAgents = Array.from(allAgentsByParty.get(code) || []);
            if (finalAgent && !customerAgents.includes(finalAgent)) customerAgents.push(finalAgent);
            const finalGst = (linkData && linkData.gst) ? linkData.gst : String(m.gstin || m.GSTNO || '').trim();
            const role = isAgent ? 'agent' : 'customer';

            if (finalState) uniqueStates.add(finalState);
            if (finalAgent) uniqueAgents.add(finalAgent);

            const cleanPhonesArr = Array.from(phonesSet);
            const totDr = Math.round(totalDrByParty.get(code) || 0);
            const totCr = Math.round(totalCrByParty.get(code) || 0);
            const addrParts = [m.ADDRESS1, m.ADDRESS2, m.ADDRESS3, m.ADDRESS4]
                .map(s => String(s || '').trim())
                .filter(Boolean);
            const pinStr = String(m.PNRNO || '').trim();
            const fullAddr = addrParts.join(', ') + (pinStr ? (addrParts.length ? ' - ' : '') + pinStr : '');

            const summaryObj = {
                code: code,
                name: partyDisplayName,
                nameUpper: partyNameUpper,
                phone: primaryPhone,
                phones: cleanPhonesArr,
                cleanPhones: cleanPhonesArr,
                gst: finalGst,
                station: finalStation,
                state: finalState,
                address: fullAddr,
                transport: finalTransport,
                agent: finalAgent,
                agents: customerAgents,
                atype: String(m.ATYPE),
                role: role,
                totalDebit: totDr,
                totalCredit: totCr,
                netBalance: Math.round(absBal),
                drCr: drCr,
                outstandingCount: rep.outstanding.length,
                salesBillsCount: rep.finishSales.length,
                updatedAt: nowIso
            };
            customers.push(summaryObj);

            cleanPhonesArr.forEach(p10 => {
                if (!phoneDirectoryMap[p10]) {
                    phoneDirectoryMap[p10] = {
                        phone: p10,
                        matchedAccounts: [],
                        updatedAt: nowIso
                    };
                }
                phoneDirectoryMap[p10].matchedAccounts.push({
                    code: code,
                    name: partyDisplayName,
                    station: finalStation,
                    state: finalState,
                    agent: finalAgent,
                    agents: customerAgents,
                    transport: finalTransport,
                    gst: finalGst,
                    totalDebit: totDr,
                    totalSales: totDr,
                    role: role
                });
            });
        });

        // Step 7.1: Append PartyLinks-only custom contacts (not in SQL MASTER)
        Object.keys(localLinks).forEach(code => {
            if (allowedPartyCodes.has(code)) return;
            const link = localLinks[code];
            if (!link || !link.name) return;
            const pCleanArr = extractMasterPhones(link.phone);
            const pClean = pCleanArr[0] || String(link.phone || '').replace(/\D/g, '').slice(-10);
            const role = (link.role === 'agent' || link.isAgent) ? 'agent' : 'customer';
            const finalState = link.state || '';
            const finalAgent = link.agent || '';
            if (finalState) uniqueStates.add(finalState);
            if (finalAgent) uniqueAgents.add(finalAgent);

            const cleanPhonesArr = pCleanArr.length ? pCleanArr : (pClean && pClean.length === 10 ? [pClean] : []);
            customers.push({
                code: code,
                name: link.name,
                nameUpper: String(link.name).trim().toUpperCase(),
                phone: pClean,
                phones: cleanPhonesArr,
                cleanPhones: cleanPhonesArr,
                station: link.station || '',
                state: finalState,
                agent: finalAgent,
                agents: finalAgent ? [finalAgent] : [],
                transport: link.transport || '',
                gst: link.gst || '',
                atype: role === 'agent' ? '12' : '1',
                role: role,
                totalDebit: 0,
                totalCredit: 0,
                netBalance: 0,
                drCr: '',
                outstandingCount: 0,
                salesBillsCount: 0,
                updatedAt: nowIso
            });

            cleanPhonesArr.forEach(ph => {
                if (ph && ph.length === 10) {
                    if (!phoneDirectoryMap[ph]) {
                        phoneDirectoryMap[ph] = {
                            phone: ph,
                            primaryRole: role,
                            matchedAccounts: [],
                            updatedAt: nowIso
                        };
                    }
                    phoneDirectoryMap[ph].matchedAccounts.push({
                        code: code,
                        name: link.name,
                        station: link.station || '',
                        state: finalState,
                        agent: finalAgent,
                        agents: finalAgent ? [finalAgent] : [],
                        transport: link.transport || '',
                        gst: link.gst || '',
                        totalDebit: 0,
                        totalSales: 0,
                        role: role
                    });
                }
            });
        });

        // Step 8: Dashboard Meta Document
        const CHUNK_SIZE = 800;
        const totalChunks = Math.ceil(customers.length / CHUNK_SIZE);
        const custMasterHash = crypto.createHash('md5').update(JSON.stringify(customers.map(c => [c.code, c.name, c.cleanPhones, c.station, c.address, c.netBalance]))).digest('hex');

        const dashboardDoc = {
            totalCustomers: customers.filter(c => c.role === 'customer').length,
            totalAgents: customers.filter(c => c.role === 'agent').length,
            states: Array.from(uniqueStates).filter(Boolean).sort(),
            agents: Array.from(uniqueAgents).filter(Boolean).sort(),
            dirChunkCount: totalChunks,
            totalRecords: customers.length,
            custMasterHash: custMasterHash,
            lastSyncedAt: nowIso,
            lastCheckedAt: nowIso
        };

        // Write dry-run cache immediately; in live mode, defer writing ~50MB local JSON caches until delta check avoids redundant disk churn
        const custCachePath = path.join(CACHE_DIR, 'accounting_customers.json');
        const repCachePath = path.join(CACHE_DIR, 'accounting_reports.json');
        if (IS_DRY_RUN && !SKIP_LOCAL_DUMP) {
            fs.writeFileSync(path.join(CACHE_DIR, 'sql_dryrun_customers.json'), JSON.stringify(customers));
            fs.writeFileSync(path.join(CACHE_DIR, 'sql_dryrun_reports.json'), JSON.stringify(reportsByParty));
        }

        // Step 9: Compile Delta Writes
        let existingHashes = {};
        if (fs.existsSync(HASHES_FILE)) {
            try { existingHashes = JSON.parse(fs.readFileSync(HASHES_FILE, 'utf8')); } catch (e) { }
        }
        const newHashes = Object.assign({}, existingHashes);
        const pendingWrites = [];

        // A. AccountingCustomers
        customers.forEach(c => {
            const docId = sanitizeDocId(c.code);
            const hKey = 'cust_' + docId;
            const currentHash = computeHash(c);
            if (existingHashes[hKey] !== currentHash) {
                pendingWrites.push({ collection: 'AccountingCustomers', docId, data: c, hashKey: hKey, hashValue: currentHash });
            }
        });

        // B. AccountingReports (with >900KB / >2.5MB REST op trimming for S.S.AGENCY etc.; includes Suppliers for O/S & Ledger)
        const reportPartyCodes = new Set(allowedPartyCodes);
        supPartyCodes.forEach(sc => {
            const sRep = reportsByParty[sc];
            if (sRep && ((sRep.ledger && sRep.ledger.length > 0) || (sRep.outstanding && sRep.outstanding.length > 0))) {
                reportPartyCodes.add(sc);
            }
        });
        reportPartyCodes.forEach(code => {
            const docId = sanitizeDocId(code);
            const rep = reportsByParty[code] || { ledger: [], salesItems: [], finishSales: [], transport: [], outstanding: [], bills: {} };
            let lEntries = rep.ledger || [];
            let fSales = rep.finishSales || [];
            let sItems = rep.salesItems || [];
            let billsObj = rep.bills || {};
            let repData = {
                code: code,
                ledger: lEntries,
                finishSales: fSales,
                salesItems: sItems,
                transport: rep.transport || [],
                outstanding: rep.outstanding || [],
                bills: billsObj,
                updatedAt: nowIso
            };

            const rawBytes = Buffer.byteLength(JSON.stringify(repData), 'utf8');
            let needsTrim = rawBytes > 921600;
            if (!needsTrim) {
                const testOp = {
                    update: {
                        name: `projects/${PROJECT_ID}/databases/(default)/documents/AccountingReports/${docId}`,
                        fields: toFirestoreValue(repData).mapValue.fields
                    }
                };
                if (Buffer.byteLength(JSON.stringify(testOp), 'utf8') > 2500000) needsTrim = true;
            }
            if (needsTrim) {
                console.warn(`⚠️ AccountingReports doc for ${code} exceeds 900 KB / 2.5 MB op limit (${(rawBytes / 1024).toFixed(0)} KB raw). Trimming oldest entries...`);
                lEntries = lEntries.slice(-500);
                fSales = fSales.slice(-300);
                sItems = sItems.slice(-300);
                const trimmedBills = {};
                Object.keys(billsObj).slice(-300).forEach(k => { trimmedBills[k] = billsObj[k]; });
                repData = {
                    code: code,
                    ledger: lEntries,
                    finishSales: fSales,
                    salesItems: sItems,
                    transport: rep.transport || [],
                    outstanding: rep.outstanding || [],
                    bills: trimmedBills,
                    updatedAt: nowIso
                };
            }

            const hKey = 'rep_' + docId;
            const currentHash = computeHash(repData);
            if (existingHashes[hKey] !== currentHash) {
                pendingWrites.push({ collection: 'AccountingReports', docId, data: repData, hashKey: hKey, hashValue: currentHash });
            }
        });

        // C. PhoneDirectory & AgentDirectories
        const custSummaryByCode = new Map(customers.map(c => [String(c.code || '').trim().toUpperCase(), c]));
        const normAgKey = (s) => String(s || '').toUpperCase().replace(/\./g, ' ').replace(/\s+/g, ' ').trim();
        const customersByNormAgent = new Map();
        customersByAgentCode.forEach((cSet, agK) => {
            const nk = normAgKey(agK);
            if (!nk || nk.length < 2) return;
            if (!customersByNormAgent.has(nk)) customersByNormAgent.set(nk, new Set());
            cSet.forEach(cc => customersByNormAgent.get(nk).add(cc));
        });

        let agentDirectoryCount = 0;
        let phoneNonEmptyAllowed = 0;
        Object.keys(phoneDirectoryMap).forEach(p10 => {
            const docData = phoneDirectoryMap[p10];
            if (Array.isArray(docData.matchedAccounts) && docData.matchedAccounts.length > 1) {
                const hasAgent = docData.matchedAccounts.some(a => a.role === 'agent' || (a.code && String(a.code).startsWith('AG')));
                if (hasAgent) {
                    docData.matchedAccounts = docData.matchedAccounts.filter(a => a.role === 'agent' || (a.code && String(a.code).startsWith('AG')));
                }
            }
            const allowedSet = new Set();
            const isAgentPhone = Array.isArray(docData.matchedAccounts) && docData.matchedAccounts.some(a => a.role === 'agent' || (a.code && String(a.code).startsWith('AG')));
            (docData.matchedAccounts || []).forEach(a => {
                const ac = String(a.code || '').trim().toUpperCase();
                if (ac) allowedSet.add(sanitizeDocId(ac));
            });
            if (isAgentPhone) {
                const agCustCodes = new Set();
                (docData.matchedAccounts || []).forEach(a => {
                    [a.code, a.name].forEach(k => {
                        const ku = String(k || '').trim().toUpperCase();
                        if (ku && customersByAgentCode.has(ku)) {
                            customersByAgentCode.get(ku).forEach(cc => agCustCodes.add(cc));
                        }
                        const nku = normAgKey(k);
                        if (nku && customersByNormAgent.has(nku)) {
                            customersByNormAgent.get(nku).forEach(cc => agCustCodes.add(cc));
                        }
                    });
                });
                const agCustomersArr = [];
                agCustCodes.forEach(cc => {
                    const cObj = custSummaryByCode.get(cc);
                    if (!cObj || cObj.role === 'agent') return;
                    const cDocId = sanitizeDocId(cc);
                    allowedSet.add(cDocId);
                    agCustomersArr.push({
                        c: cObj.code,
                        docId: cDocId,
                        n: cObj.name || cObj.code,
                        ct: cObj.station || ''
                    });
                });
                agCustomersArr.sort((x, y) => String(x.n || '').localeCompare(String(y.n || '')));
                const agDirDoc = {
                    phone: p10,
                    agentCustomersJson: JSON.stringify(agCustomersArr),
                    updatedAt: nowIso
                };
                agentDirectoryCount++;
                const agDirHashKey = 'agdir_' + p10;
                const agDirHash = computeHash(agDirDoc);
                if (existingHashes[agDirHashKey] !== agDirHash) {
                    pendingWrites.push({ collection: 'AgentDirectories', docId: p10, data: agDirDoc, hashKey: agDirHashKey, hashValue: agDirHash });
                }
            }
            docData.allowedDocIds = Array.from(allowedSet);
            if (docData.allowedDocIds.length > 0) phoneNonEmptyAllowed++;
            const hKey = 'phone_' + p10;
            const currentHash = computeHash(docData);
            if (existingHashes[hKey] !== currentHash) {
                pendingWrites.push({ collection: 'PhoneDirectory', docId: p10, data: docData, hashKey: hKey, hashValue: currentHash });
            }
        });

        // E. AccountingMeta/dir_chunk_0..N
        for (let ci = 0; ci < totalChunks; ci++) {
            const slice = customers.slice(ci * CHUNK_SIZE, (ci + 1) * CHUNK_SIZE);
            const chunkItems = slice.map(c => ({
                c: c.code, n: c.name, p: c.phone || '',
                cleanPhones: c.cleanPhones || [], phones: c.cleanPhones || [],
                ct: c.station || '', st: c.state || '', a: c.address || '', g: c.gst || '',
                ag: c.agent || '', agList: c.agents || (c.agent ? [c.agent] : []),
                tr: c.transport || '', b: c.netBalance || 0, d: c.drCr || 'Dr',
                totDr: c.totalDebit || 0, pb: c.outstandingCount || 0, sbills: c.salesBillsCount || 0,
                ho: (c.outstandingCount > 0), hs: (c.salesBillsCount > 0), role: c.role || 'customer'
            }));
            const chunkDoc = {
                chunkIndex: ci,
                totalChunks: totalChunks,
                count: chunkItems.length,
                itemsJson: JSON.stringify(chunkItems),
                updatedAt: nowIso
            };
            const docId = 'dir_chunk_' + ci;
            const hKey = 'meta_' + docId;
            const currentHash = computeHash(chunkDoc);
            if (existingHashes[hKey] !== currentHash) {
                pendingWrites.push({ collection: 'AccountingMeta', docId, data: chunkDoc, hashKey: hKey, hashValue: currentHash });
            }
        }

        // F. Mill Pending, Mill Receipt, Job Work Full/Pending & Supplier Masters in AccountingMeta
        const byDateDesc = (a, b) => (a.dt !== b.dt) ? String(b.dt).localeCompare(String(a.dt)) : ((parseInt(b.chal, 10) || 0) - (parseInt(a.chal, 10) || 0));

        const mPend = pinvRows.map(r => {
            const wmts = +(Number(r.WMTS) || 0).toFixed(2);
            const mrWmts = +(Number(r.MR_WMTS) || 0).toFixed(2);
            const wpcs = +(Number(r.WPCS) || 0);
            const mrWpcs = +(Number(r.MR_WPCS) || 0);
            const ppcs = Math.max(0, wpcs - mrWpcs);
            const pmts = Math.max(0, +(wmts - mrWmts).toFixed(2));
            const pret = +(Number(r.PURRATE) || 0).toFixed(2);
            return {
                dt: r.DT || '', bill: r.VNO ? String(r.VNO) : '', chal: String(r.DESPNO || ''), frm: getFirm(r.CNO),
                lot: r.LOT || '', ql: r.QUAL || '', wmts, wpcs, mill: String(r.MILL || '').trim(),
                ppcs, pmts, wvr: String(r.WEAVER || '').trim(),
                pret, bamt: +(pmts * pret).toFixed(2), bcod: String(r.BROKER_CODE || '').trim(),
                lr: '', mrk: String(r.DESIGN || '').trim(), rmk: String(r.DRMK || '').trim(), tp: r.TYPE || ''
            };
        }).sort(byDateDesc);

        const mRec = millRecRows.map(r => {
            const rmts = +(Number(r.RMTS) || 0).toFixed(2);
            const wmts = +(Number(r.WMTS) || 0).toFixed(2);
            const mrt = +(Number(r.MRT) || 0).toFixed(2);
            const sht = wmts > 0 ? +(((wmts - rmts) / wmts) * 100).toFixed(2) : 0;
            return {
                dt: r.DT || '', ddt: r.DDT || '', rec: String(r.CARDNO || ''), gp: String(r.DESPNO || ''), chal: String(r.chalno || r.DESPNO || ''),
                frm: getFirm(r.CNO), lot: r.lot || '', ql: r.GREYQUAL || '', mill: String(r.MILL_CODE || '').trim(),
                wpcs: +(Number(r.WPCS) || 0), wmts, rpcs: +(Number(r.RPCS) || 0), rmts,
                bill: r.P_VNO ? String(r.P_VNO) : '', mrt, sht, shm: +(wmts - rmts).toFixed(2),
                jamt: +(rmts * mrt).toFixed(2), pret: +(Number(r.PRET) || 0).toFixed(2),
                wvr: String(r.WEAVER || '').trim(), lr: '', dsg: String(r.DESIGN || r.PRINT_STYLE || '').trim(), rmk: String(r.RECRMK || '')
            };
        }).sort(byDateDesc);

        const mapJwRow = (d) => {
            const sps = +(Number(d.PCS) || 0);
            const rps = +(Number(d.RPS) || 0);
            const bp = +(sps - rps).toFixed(2);
            const sec = +(Number(d.SEC) || 0).toFixed(2);
            const sm = +(Number(d.MTS) || 0).toFixed(2);
            const rm = +(Number(d.RM) || 0).toFixed(2);
            return {
                dt: d.DT || '', chal: String(d.BILL || d.VNO || ''), party: String(d.code || '').trim(),
                ql: d.qual || '', sps, rps, bp, sec, rt: +(Number(d.RATE) || 0),
                sm, rm, rmk: d.RMK || '', ss: '', bcd: '', frm: getFirm(d.CNO), d: d.DETAILS || ''
            };
        };
        const jAllRows = jwDetRows.map(mapJwRow);
        const jFull = jAllRows.filter(r => r.dt >= '2026-04-01').sort(byDateDesc);
        const jPend = jAllRows.filter(r => r.bp > 0).sort(byDateDesc);

        const purDetMap = new Map();
        (purDetRows || []).forEach(d => {
            const k = `${d.CNO}|${d.TYPE}|${d.VNO}`;
            if (!purDetMap.has(k)) purDetMap.set(k, []);
            purDetMap.get(k).push(d);
        });
        const mapPurBillRow = (b) => {
            const k = `${b.CNO}|${b.TYPE}|${b.VNO}`;
            const items = purDetMap.get(k) || [];
            const qualList = [];
            const seenQ = new Set();
            const units = new Set();
            let detPcs = 0, detMts = 0, detAmt = 0, uPcsAmt = 0, uMtsAmt = 0;
            items.forEach(it => {
                const q = String(it.qual || '').trim();
                if (q && !seenQ.has(q.toUpperCase())) {
                    seenQ.add(q.toUpperCase());
                    qualList.push(q);
                }
                const iu = String(it.UNIT || '').trim().toUpperCase();
                if (iu) units.add(iu);
                const iAmt = parseFloat(it.AMT) || 0;
                if (iu === 'PCS' || iu === 'PC') uPcsAmt += iAmt;
                else uMtsAmt += iAmt;
                detPcs += parseInt(it.PCS, 10) || 0;
                detMts += parseFloat(it.MTS) || 0;
                detAmt += iAmt;
            });
            const pcs = parseInt(b.TOTPCS, 10) || detPcs || 0;
            const mts = +(parseFloat(b.TOTMTS) || detMts || 0).toFixed(2);
            const grossAmt = +(detAmt || Number(b.grossamt) || Number(b.BILLAMT) || 0).toFixed(2);
            const netAmt = +(Number(b.BILLAMT ?? b.finalamt ?? grossAmt ?? 0)).toFixed(2);
            const hdrRate = +(Number(b.RATE) || Number(b.KG_RATE) || 0);
            let un = '';
            if (items.length > 0) {
                if (uPcsAmt > uMtsAmt) un = 'PCS';
                else if (units.has('KG (FENT)')) un = 'KG (FENT)';
                else if (units.has('KG')) un = 'KG';
                else if (units.size > 0) un = Array.from(units)[0];
            }
            if (items.length === 0 && Number(b.KG_RATE) > 0 && Number(b.KG_MTS) > 0) {
                un = 'KG';
            }
            if (!un && hdrRate > 0 && pcs > 0 && (mts <= 0 || Math.abs((hdrRate * pcs) - grossAmt) < Math.abs((hdrRate * mts) - grossAmt))) {
                un = 'PCS';
            }
            if (!un) un = (mts > 0) ? 'MTS' : (pcs > 0 ? 'PCS' : '');
            let rt = 0;
            if (un === 'KG' || un === 'KG (FENT)') {
                const kgMts = Number(b.KG_MTS) || 0;
                rt = Number(b.KG_RATE) > 0 ? +Number(b.KG_RATE).toFixed(2) : (hdrRate > 0 ? +hdrRate.toFixed(2) : (kgMts > 0 ? +(grossAmt / kgMts).toFixed(2) : (mts > 0 ? +(grossAmt / mts).toFixed(2) : 0)));
            } else if (items.length === 0 && Number(b.RATE) > 0) {
                rt = +Number(b.RATE).toFixed(2);
            } else if (un === 'PCS') {
                rt = pcs > 0 ? +(grossAmt / pcs).toFixed(2) : (hdrRate ? +hdrRate.toFixed(2) : 0);
            } else {
                rt = mts > 0 ? +(grossAmt / mts).toFixed(2) : (hdrRate > 0 ? +hdrRate.toFixed(2) : (pcs > 0 ? +(grossAmt / pcs).toFixed(2) : 0));
            }
            const fallbackQ = String(b.QUAL || '').trim();
            const ql = qualList.length > 0 ? qualList.slice(0, 4).join(', ') + (qualList.length > 4 ? (' +' + (qualList.length - 4)) : '') : fallbackQ;
            return {
                dt: b.DT || '',
                bill: String(b.BILL || b.VNO || '').trim(),
                chal: String(b.VNO || ''),
                frm: getFirm(b.CNO),
                party: String(b.code || '').trim(),
                ql,
                un,
                pcs,
                mts,
                rt,
                amt: grossAmt,
                bamt: netAmt,
                bcod: String(b.BCODE || '').trim(),
                pd: b.paid === 'Y' ? 'Y' : 'N',
                tp: String(b.TYPE || '').trim()
            };
        };
        const gPur = (purBlsRows || []).filter(b => String(b.TYPE || '').toUpperCase() === 'P1').map(mapPurBillRow).sort(byDateDesc);
        const fPur = (purBlsRows || []).filter(b => String(b.TYPE || '').toUpperCase() === 'P2').map(mapPurBillRow).sort(byDateDesc);
        purDetMap.clear();
        purBlsRows = null;
        purDetRows = null;

        const millSet = new Set(mPend.map(x => x.mill.toUpperCase()).concat(mRec.map(x => x.mill.toUpperCase())).filter(Boolean));
        const jwSet = new Set(jFull.map(x => x.party.toUpperCase()).concat(jPend.map(x => x.party.toUpperCase())).filter(Boolean));
        const gPurSet = new Set(gPur.map(x => x.party.toUpperCase()).filter(Boolean));
        const fPurSet = new Set(fPur.map(x => x.party.toUpperCase()).filter(Boolean));
        const supMap = new Map();

        allMstRows.forEach(m => {
            const code = String(m.code || m.NAME || '').trim().toUpperCase();
            if (!code || code === '---' || code === '*') return;
            const at = String(m.ATYPE || '').trim();
            const isM = millSet.has(code);
            const isJ = jwSet.has(code);
            const isG = gPurSet.has(code);
            const isF = fPurSet.has(code);
            if (!isM && !isJ && !isG && !isF && !SUP_TYPES.has(at)) return;
            const phSet = new Set();
            [m.MOBILE, m.PHONE1, m.PHONE2, m.FAX1, m.CONTACT, m.MULTI_CONTACT, m.WEB_MOBILE, m.WEB_MOBILE2, m.WEB_MOBILE3, m.WEB_MOBILE4].forEach(f => {
                extractMasterPhones(f).forEach(x => phSet.add(x));
            });
            const gc = String(m.GCODE || '').trim().toUpperCase();
            const g = acgroupByCode.get(gc) || acgroupByCode.get(code);
            if (g) {
                [g.MOBILE, g.PHONE1, g.PHONE2, g.FAX1, g.CONTACT, g.MULTI_CONTACT].forEach(f => extractMasterPhones(f).forEach(x => phSet.add(x)));
            }
            const ps = Array.from(phSet);
            const addr = [m.ADDRESS1, m.ADDRESS2, m.ADDRESS3, m.ADDRESS4].map(s => String(s || '').trim()).filter(Boolean).join(', ');
            const sRep = reportsByParty[code] || { ledger: [], outstanding: [] };
            let sBal = ledgerBalances.get(code);
            if (sBal === undefined) {
                sBal = 0;
                (sRep.outstanding || []).forEach(o => { sBal += (Number(o.pamt) || 0); });
            }
            if (Math.abs(sBal) < 0.01) sBal = 0;
            if ((sRep.outstanding || []).length === 0 && Math.abs(sBal) < 1) sBal = 0;
            const sAbsBal = Math.abs(sBal || 0);
            const sDrCr = (sAbsBal < 0.01) ? '' : (sBal < 0 ? 'Cr' : 'Dr');
            supMap.set(code, {
                c: code,
                n: String(m.NAME || code).trim(),
                p: ps[0] || '',
                ps: ps,
                ct: String(m.CITY1 || '').trim(),
                st: extractState(m),
                br: String(m.ADATIYA || '').trim(),
                g: String(m.gstin || m.GSTNO || '').trim(),
                ad: addr,
                at: at,
                b: Math.round(sAbsBal),
                d: sDrCr,
                pb: (sRep.outstanding || []).length,
                totDr: Math.round(totalDrByParty.get(code) || 0),
                totCr: Math.round(totalCrByParty.get(code) || 0),
                ho: (sRep.outstanding || []).length > 0 || sAbsBal >= 1,
                hl: (sRep.ledger || []).length > 0,
                grp: (isM && isJ) ? 'BOTH' : (isM ? 'MILL' : (isJ ? 'JOBWORK' : ((isF || at === '113') ? 'FINISH PUR' : ((isG || at === '2') ? 'GREY PUR' : 'SUPPLIER'))))
            });
        });
        const suppliers = Array.from(supMap.values()).sort((a, b) => a.n.localeCompare(b.n));

        function queueMetaChunks(prefix, items, chunkSize) {
            const count = Math.max(1, Math.ceil(items.length / chunkSize));
            for (let ci = 0; ci < count; ci++) {
                const slice = items.slice(ci * chunkSize, (ci + 1) * chunkSize);
                const docId = `${prefix}_${ci}`;
                const docObj = {
                    chunkIndex: ci,
                    totalChunks: count,
                    count: slice.length,
                    itemsJson: JSON.stringify(slice),
                    updatedAt: nowIso
                };
                const hKey = 'meta_' + docId;
                const hVal = computeHash(docObj);
                if (existingHashes[hKey] !== hVal) {
                    pendingWrites.push({ collection: 'AccountingMeta', docId, data: docObj, hashKey: hKey, hashValue: hVal });
                }
            }
            return count;
        }

        const mPendChunks = queueMetaChunks('mill_pending', mPend, 1000);
        const mRecChunks = queueMetaChunks('mill_receipt', mRec, 1200);
        const jFullChunks = queueMetaChunks('jobwork_full', jFull, 1500);
        const jPendChunks = queueMetaChunks('jobwork_pending', jPend, 1000);
        const gPurChunks = queueMetaChunks('grey_purchase', gPur, 1000);
        const fPurChunks = queueMetaChunks('finish_purchase', fPur, 1000);
        const supChunks = queueMetaChunks('supplier_masters', suppliers, 1000);

        const mjMetaDoc = {
            mPendCount: mPend.length, mPendChunks,
            mRecCount: mRec.length, mRecChunks,
            jFullCount: jFull.length, jFullChunks,
            jPendCount: jPend.length, jPendChunks,
            gPurCount: gPur.length, gPurChunks,
            fPurCount: fPur.length, fPurChunks,
            supplierCount: suppliers.length, supChunks,
            mills: Array.from(millSet).sort(),
            jobWorkers: Array.from(jwSet).sort(),
            greySuppliers: Array.from(gPurSet).sort(),
            finishSuppliers: Array.from(fPurSet).sort(),
            lastSyncedAt: nowIso
        };
        const mjHash = computeHash(mjMetaDoc);
        if (existingHashes['meta_mill_jobwork'] !== mjHash) {
            pendingWrites.push({ collection: 'AccountingMeta', docId: 'mill_jobwork_meta', data: mjMetaDoc, hashKey: 'meta_mill_jobwork', hashValue: mjHash });
        }

        // D. AccountingMeta/dashboard (after Sections E & F so dir chunks or Mill/JobWork-only deltas also refresh lastSyncedAt)
        const dashHash = computeHash(dashboardDoc);
        if (existingHashes['meta_dashboard'] !== dashHash || pendingWrites.length > 0) {
            pendingWrites.push({ collection: 'AccountingMeta', docId: 'dashboard', data: dashboardDoc, hashKey: 'meta_dashboard', hashValue: dashHash });
        }

        // Free Mill/JobWork/Supplier raw arrays right after chunking
        pinvRows = null;
        millRecRows = null;
        jwDetRows = null;
        allMstRows.length = 0;

        // Breakdown of delta writes by collection
        const deltaByCol = {};
        pendingWrites.forEach(w => { deltaByCol[w.collection] = (deltaByCol[w.collection] || 0) + 1; });

        if (!IS_DRY_RUN && !SKIP_LOCAL_DUMP && (pendingWrites.length > 0 || !fs.existsSync(custCachePath) || !fs.existsSync(repCachePath))) {
            fs.writeFileSync(custCachePath, JSON.stringify(customers));
            fs.writeFileSync(repCachePath, JSON.stringify(reportsByParty));
        }

        if (IS_DRY_RUN) {
            console.log('\n⏱️ SQL QUERY TIMINGS (OPTION (MAXDOP 1)):');
            let totalSqlMs = 0;
            timings.forEach(t => {
                totalSqlMs += t.ms;
                console.log(`  - ${t.label.padEnd(28)} : ${String(t.ms).padStart(5)} ms  (${t.rows} rows)`);
            });
            console.log(`  TOTAL SQL QUERY TIME         : ${totalSqlMs} ms | Total dry-run runtime: ${Date.now() - startTs} ms`);

            const sumStats = (list, repDict) => {
                let fsCnt = 0, osCnt = 0, osSum = 0;
                list.filter(c => c.role === 'customer').forEach(c => {
                    const r = repDict[c.code] || {};
                    fsCnt += (r.finishSales || []).length;
                    (r.outstanding || []).forEach(o => { osCnt++; osSum += Number(o.pamt) || 0; });
                });
                return {
                    totalRecords: list.length,
                    customers: list.filter(c => c.role === 'customer').length,
                    agents: list.filter(c => c.role === 'agent').length,
                    fsCnt, osCnt, osSum: Math.round(osSum)
                };
            };
            const sqlStat = sumStats(customers, reportsByParty);
            const hasJsonBaseline = !SKIP_LOCAL_DUMP && fs.existsSync(custCachePath) && fs.existsSync(repCachePath);
            if (hasJsonBaseline) {
                const jsonCusts = JSON.parse(fs.readFileSync(custCachePath, 'utf8'));
                const jsonReps = JSON.parse(fs.readFileSync(repCachePath, 'utf8'));
                const jStat = sumStats(jsonCusts, jsonReps);

                console.log('\n📊 SIDE-BY-SIDE PARITY CHECK (SQL Dry-Run vs JSON Cache):');
                console.log(`  Total Accounts (incl custom) : SQL=${sqlStat.totalRecords} | JSON=${jStat.totalRecords}`);
                console.log(`  Customers (ATYPE=1)          : SQL=${sqlStat.customers} | JSON=${jStat.customers}`);
                console.log(`  Agents (ATYPE=12)            : SQL=${sqlStat.agents} | JSON=${jStat.agents}`);
                console.log(`  Finish Sales Rows            : SQL=${sqlStat.fsCnt} | JSON=${jStat.fsCnt}`);
                console.log(`  Outstanding Bills            : SQL=${sqlStat.osCnt} | JSON=${jStat.osCnt}`);
                console.log(`  Grand Total Pend (Rs)        : SQL=${sqlStat.osSum.toLocaleString('en-IN')} | JSON=${jStat.osSum.toLocaleString('en-IN')}`);
            } else {
                console.log('\n📊 LIVE SQL COUNTS (Fresh baseline — local dump skipped or absent):');
                console.log(`  Total Accounts (incl custom) : ${sqlStat.totalRecords} (Customers=${sqlStat.customers}, Agents=${sqlStat.agents})`);
                console.log(`  Finish Sales Rows            : ${sqlStat.fsCnt}`);
                console.log(`  Outstanding Bills            : ${sqlStat.osCnt} | Grand Total Pend: Rs.${sqlStat.osSum.toLocaleString('en-IN')}`);
            }
            console.log(`  Mill Pending                 : SQL mPend=${mPend.length} (ppcs=${mPend.reduce((a,r)=>a+r.ppcs,0)}, pmts=${Math.round(mPend.reduce((a,r)=>a+r.pmts,0))})`);
            console.log(`  Mill Receipt                 : SQL mRec=${mRec.length} (rpcs=${mRec.reduce((a,r)=>a+r.rpcs,0)}, rmts=${Math.round(mRec.reduce((a,r)=>a+r.rmts,0))})`);
            console.log(`  Grey Pur (P1) / Finish Pur (P2) : gPur=${gPur.length} | fPur=${fPur.length} | Suppliers=${suppliers.length}`);
            console.log(`  Job Work & Suppliers         : SQL jFull=${jFull.length}, jPend=${jPend.length} (bp=${+jPend.reduce((a,r)=>a+r.bp,0).toFixed(2)}), suppliers=${suppliers.length}`);
            console.log(`  Directory & Chunks           : dirChunks=${totalChunks}, PhoneDirectory=${Object.keys(phoneDirectoryMap).length} (non-empty allowedDocIds=${phoneNonEmptyAllowed}), AgentDirectories=${agentDirectoryCount}`);
            console.log(`  Simulated Firestore Delta    : ${pendingWrites.length} / ${Object.keys(existingHashes).length} hashed docs ->`, deltaByCol);

            console.log('\n✅ Dry-run complete. ZERO Firestore writes, ZERO sync_hashes.json / accounting_*.json / party_links_backup.json edits.');
            return;
        }

        // Step 10: Streaming Live Firestore Push (max 40 docs / 1.0 MB per batch, 3 parallel workers)
        console.log(`📊 Delta Analysis: ${pendingWrites.length} documents modified/new since last sync ->`, deltaByCol);

        if (pendingWrites.length > 0) {
            console.log('🚀 Authenticating with Firebase for streaming batch push...');
            const token = firebaseToken || await getFirebaseAccessToken();
            if (!token) {
                throw new Error('Could not obtain Firebase access token.');
            }

            const MAX_BATCH_DOCS = 40;
            const MAX_BATCH_BYTES = 1048576; // 1.0 MB per batch
            const CONCURRENCY = 3;

            let nextWriteIdx = 0;
            let committedCount = 0;
            let committedBatches = 0;
            let anyBatchCommitted = false;

            function takeNextBatch() {
                if (nextWriteIdx >= pendingWrites.length) return null;
                const items = [];
                const ops = [];
                let batchBytes = 0;

                while (nextWriteIdx < pendingWrites.length && items.length < MAX_BATCH_DOCS) {
                    const item = pendingWrites[nextWriteIdx];
                    const writeOp = {
                        update: {
                            name: `projects/${PROJECT_ID}/databases/(default)/documents/${item.collection}/${item.docId}`,
                            fields: toFirestoreValue(item.data).mapValue.fields
                        }
                    };
                    const opBytes = Buffer.byteLength(JSON.stringify(writeOp), 'utf8');
                    if (items.length > 0 && batchBytes + opBytes > MAX_BATCH_BYTES) {
                        break;
                    }
                    items.push(item);
                    ops.push(writeOp);
                    batchBytes += opBytes;
                    nextWriteIdx++;
                }
                return { items, ops };
            }

            async function commitBatch(items, ops) {
                let commitRes = null;
                let lastNetErr = null;
                for (let attempt = 1; attempt <= 3; attempt++) {
                    try {
                        commitRes = await fetch(`https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents:commit`, {
                            method: 'POST',
                            headers: {
                                'Authorization': 'Bearer ' + token,
                                'Content-Type': 'application/json'
                            },
                            body: JSON.stringify({ writes: ops })
                        });
                        if (commitRes.ok || (commitRes.status < 500 && commitRes.status !== 429)) {
                            lastNetErr = null;
                            break;
                        }
                        lastNetErr = new Error(`HTTP ${commitRes.status}`);
                    } catch (err) {
                        lastNetErr = err;
                    }
                    if (attempt < 3) {
                        console.warn(`⚠️ Batch commit network error (attempt ${attempt}/3): ${lastNetErr.message}. Retrying in 2s...`);
                        await new Promise(r => setTimeout(r, 2000));
                    }
                }
                if (lastNetErr) throw lastNetErr;

                if (commitRes.ok) {
                    items.forEach(item => {
                        newHashes[item.hashKey] = item.hashValue;
                        item.data = null;
                    });
                    committedCount += items.length;
                    committedBatches++;
                    anyBatchCommitted = true;
                    if (committedBatches % 5 === 0) {
                        fs.writeFileSync(HASHES_FILE, JSON.stringify(newHashes));
                    }
                    console.log(`✅ Batch committed: ${committedCount} / ${pendingWrites.length} documents synced.`);
                    return true;
                } else {
                    const errText = await commitRes.text();
                    console.error(`❌ Batch commit failed (HTTP ${commitRes.status}):`, errText.slice(0, 300));
                    if (commitRes.status === 400 && items.length > 1) {
                        const SUB_SIZE = Math.max(1, Math.floor(items.length / 4));
                        console.log(`🔄 Splitting failed batch of ${items.length} docs into sub-batches of ${SUB_SIZE}...`);
                        for (let s = 0; s < items.length; s += SUB_SIZE) {
                            await commitBatch(items.slice(s, s + SUB_SIZE), ops.slice(s, s + SUB_SIZE));
                        }
                        return true;
                    }
                    return false;
                }
            }

            async function runWorker() {
                while (true) {
                    const batch = takeNextBatch();
                    if (!batch) return;
                    try {
                        await commitBatch(batch.items, batch.ops);
                    } catch (batchErr) {
                        console.error('❌ Network error during batch commit:', batchErr.message);
                    }
                }
            }

            try {
                console.log(`📦 Streaming ${pendingWrites.length} writes (${MAX_BATCH_DOCS} docs / 1.0 MB max per batch, ${CONCURRENCY} parallel workers)...`);
                await Promise.all(Array.from({ length: Math.min(CONCURRENCY, pendingWrites.length) }, () => runWorker()));
            } finally {
                if (anyBatchCommitted) {
                    fs.writeFileSync(HASHES_FILE, JSON.stringify(newHashes));
                }
            }
            console.log(`💾 Delta hashes updated (compact). Successfully synced ${committedCount} / ${pendingWrites.length} documents in ${committedBatches} batches.`);
        } else {
            console.log('⚡ All Firestore documents are already up-to-date. Updating lastCheckedAt timestamp only...');
            try {
                const token = firebaseToken || await getFirebaseAccessToken();
                if (token) {
                    const patchUrl = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/AccountingMeta/dashboard?updateMask.fieldPaths=lastCheckedAt`;
                    const patchRes = await fetch(patchUrl, {
                        method: 'PATCH',
                        headers: {
                            'Authorization': 'Bearer ' + token,
                            'Content-Type': 'application/json'
                        },
                        body: JSON.stringify({ fields: { lastCheckedAt: { stringValue: nowIso } } })
                    });
                    if (patchRes.ok) {
                        console.log(`🕒 Updated AccountingMeta/dashboard.lastCheckedAt (${nowIso}).`);
                    } else {
                        console.warn(`⚠️ Failed to patch lastCheckedAt (HTTP ${patchRes.status}).`);
                    }
                }
            } catch (patchErr) {
                console.warn('⚠️ Network error patching lastCheckedAt:', patchErr.message);
            }
        }

        console.log(`🎉 Direct SQL Accounting Sync finished in ${((Date.now() - startTs) / 1000).toFixed(1)}s.`);
    } finally {
        releaseLock();
    }
}

runSqlSync().catch(err => {
    console.error('❌ SQL Sync Error:', err.message);
    process.exit(1);
});
