/**
 * Stage 1: Strictly Read-Only SQL Schema Inspector for IMMBE2627 (10.10.10.140:1424)
 * -------------------------------------------------------------------------------
 * - Uses ONLY read-only SELECT metadata queries + SELECT TOP 3 WITH (NOLOCK) samples.
 * - Never prints or logs SQL_PASSWORD; redacts phone/GST/PAN/address/email in samples.
 * - Does NOT write to Firestore or modify SQL/accounting files.
 */

const path = require('path');
const dotenv = require('dotenv');
const sql = require('mssql');

dotenv.config({ path: path.join(__dirname, '..', '.env') });

const REDACT_COL_RE = /(MO|PH\d*|FX\d*|TEL|MOBILE|PHONE\d*|OFFICE|RES|CONTACT|GST|PNO|PAN|AD\d*|EML|MAIL|CTNM|BAC|BNM|BCD|PASS|AADHAR|ADHAR)/i;

function redactRow(row) {
    const out = {};
    for (const [k, v] of Object.entries(row || {})) {
        if (v === null || v === undefined || v === '') {
            out[k] = v;
        } else if (REDACT_COL_RE.test(k)) {
            const s = String(v).trim();
            out[k] = s ? `[REDACTED len=${s.length}]` : '';
        } else if (v instanceof Date) {
            out[k] = v.toISOString();
        } else if (typeof v === 'string' && v.length > 80) {
            out[k] = v.slice(0, 80) + '...';
        } else {
            out[k] = v;
        }
    }
    return out;
}

function qIdent(name) {
    return '[' + String(name).replace(/\]/g, ']]') + ']';
}

async function main() {
    if (!process.env.SQL_PASSWORD) {
        console.error('SQL_PASSWORD missing in .env');
        process.exit(1);
    }

    const config = {
        server: process.env.SQL_HOST || '10.10.10.140',
        port: parseInt(process.env.SQL_PORT, 10) || 1424,
        database: process.env.SQL_DB || 'IMMBE2627',
        user: process.env.SQL_USER || 'durga_readonly',
        password: process.env.SQL_PASSWORD,
        connectionTimeout: 10000,
        requestTimeout: 15000,
        pool: { max: 2, min: 0, idleTimeoutMillis: 10000 },
        options: {
            encrypt: false,
            trustServerCertificate: true
        }
    };

    console.log(`Connecting read-only to ${config.server}:${config.port}/${config.database} as ${config.user}...`);
    const pool = await sql.connect(config);

    try {
        const who = await pool.request().query('SELECT DB_NAME() AS dbName, SYSTEM_USER AS loginName OPTION (MAXDOP 1)');
        console.log('Connected:', who.recordset[0]);

        // 1. All tables + instant row counts (use sys.partitions; gracefully fall back to INFORMATION_SCHEMA.TABLES if restricted)
        let tables = [];
        try {
            const tblRes = await pool.request().query(`
                SELECT
                    t.TABLE_SCHEMA AS schemaName,
                    t.TABLE_NAME AS tableName,
                    t.TABLE_TYPE AS tableType,
                    ISNULL(SUM(p.[rows]), 0) AS approxRows
                FROM INFORMATION_SCHEMA.TABLES t
                LEFT JOIN sys.schemas ss ON ss.name = t.TABLE_SCHEMA
                LEFT JOIN sys.tables st ON st.name = t.TABLE_NAME AND st.schema_id = ss.schema_id
                LEFT JOIN sys.partitions p ON p.object_id = st.object_id AND p.index_id IN (0, 1)
                GROUP BY t.TABLE_SCHEMA, t.TABLE_NAME, t.TABLE_TYPE
                ORDER BY approxRows DESC, t.TABLE_NAME ASC
                OPTION (MAXDOP 1)
            `);
            tables = tblRes.recordset || [];
        } catch (metaErr) {
            console.log('sys.partitions note:', metaErr.message, '-> using INFORMATION_SCHEMA.TABLES');
            const tblRes2 = await pool.request().query(`
                SELECT TABLE_SCHEMA AS schemaName, TABLE_NAME AS tableName, TABLE_TYPE AS tableType, -1 AS approxRows
                FROM INFORMATION_SCHEMA.TABLES
                ORDER BY TABLE_NAME ASC
                OPTION (MAXDOP 1)
            `);
            tables = tblRes2.recordset || [];
        }

        console.log(`\nTotal tables/views in ${config.database}: ${tables.length}`);
        console.log('--- ALL TABLES (schema.table : approxRows) ---');
        tables.forEach(t => {
            if (Number(t.approxRows) !== 0 || /^(MST|ACGROUP|ATYPE|LEDGER|BLS|DET|BILLS|BILLDET|OUTSTAND|MILL|JOB|CHAL|SERIES|COMP|FIRM|QUAL|QUL)/i.test(t.tableName)) {
                console.log(`  ${t.schemaName}.${t.tableName} (${t.tableType}) : ${t.approxRows}`);
            }
        });

        // 2. Fetch all columns
        const colRes = await pool.request().query(`
            SELECT TABLE_SCHEMA, TABLE_NAME, COLUMN_NAME, DATA_TYPE, CHARACTER_MAXIMUM_LENGTH
            FROM INFORMATION_SCHEMA.COLUMNS
            ORDER BY TABLE_SCHEMA, TABLE_NAME, ORDINAL_POSITION
            OPTION (MAXDOP 1)
        `);
        const colsByTable = new Map();
        (colRes.recordset || []).forEach(c => {
            const key = `${c.TABLE_SCHEMA}.${c.TABLE_NAME}`;
            if (!colsByTable.has(key)) colsByTable.set(key, []);
            colsByTable.get(key).push(`${c.COLUMN_NAME}:${c.DATA_TYPE}${c.CHARACTER_MAXIMUM_LENGTH ? '(' + c.CHARACTER_MAXIMUM_LENGTH + ')' : ''}`);
        });

        // 3. Pick candidate tables matching auto_sync_accounting inputs + top non-empty tables
        const INTERESTING_RE = /^(MST|ACGROUP|ATYPE|LEDGER|BLS|DET|BILLS|BILLDET|BILLS_LR|OUTSTAND|OST|MILL|JOBWORK|JOB|CHALTRN|CHALLAN|SERIES|COMP|FIRM|QUAL|QUL)/i;
        const candidateKeys = [];
        const seen = new Set();

        // First prioritize exact/prefix matches, then any non-empty table > 50 rows up to 28 total
        tables.forEach(t => {
            const key = `${t.schemaName}.${t.tableName}`;
            if (INTERESTING_RE.test(t.tableName) && !seen.has(key)) {
                seen.add(key);
                candidateKeys.push({ ...t, key });
            }
        });
        tables.forEach(t => {
            const key = `${t.schemaName}.${t.tableName}`;
            if (Number(t.approxRows) > 20 && !seen.has(key) && candidateKeys.length < 30) {
                seen.add(key);
                candidateKeys.push({ ...t, key });
            }
        });

        console.log(`\n=== DETAILED COLUMNS & TOP 3 REDACTED SAMPLES (${candidateKeys.length} candidate tables) ===`);
        for (const t of candidateKeys) {
            const cols = colsByTable.get(t.key) || [];
            console.log(`\n[${t.key}] (rows=${t.approxRows}, cols=${cols.length})`);
            console.log('  Columns:', cols.join(', '));
            try {
                const q = `SELECT TOP 3 * FROM ${qIdent(t.schemaName)}.${qIdent(t.tableName)} WITH (NOLOCK) OPTION (MAXDOP 1)`;
                const sRes = await pool.request().query(q);
                const rows = (sRes.recordset || []).map(redactRow);
                console.log('  Sample:', JSON.stringify(rows));
            } catch (e) {
                console.log('  Sample error:', e.message);
            }
        }
    } finally {
        await pool.close();
        console.log('\nRead-only inspection complete & SQL connection closed.');
    }
}

main().catch(err => {
    console.error('Inspection failed:', err.message);
    process.exit(1);
});
