# Durga Sarees SQL Sync — NAS Deployment Guide (QNAP / Linux)

Lightweight, strictly **read-only** (`durga_readonly`, `WITH (NOLOCK)`, `OPTION (MAXDOP 1)`) SQL Server (`10.10.10.140:1424`) -> Firebase Firestore sync container.

- Active sync window: **09:00 – 22:00 IST** (`Asia/Kolkata`)
- Default interval: **every 30 minutes** (override by setting `SYNC_INTERVAL_MIN=15` in `.env`)
- PC6 offline behavior: skips cycle cleanly with `exit 0` and zero writes to `sync_hashes.json`
- Rotating log: `erp_sync_cache/sync_accounting.log` (capped at 5 MB + 1 backup `.log.1`)

---

## Option A — QNAP Container Station (Recommended)

### 1. Prepare folder on your QNAP NAS
Copy/clone the repository onto the NAS (e.g. `/share/CACHEDEV1_DATA/durga-sql-sync`), or deploy directly from your Windows PC using `nas_sync/deploy_to_nas.ps1`.

If deploying via Git on the NAS:
```sh
cd /share/CACHEDEV1_DATA
git clone https://github.com/mehultibra/DurgaSareesApp.git durga-sql-sync
cd durga-sql-sync
```

Place these two secret files into `/share/CACHEDEV1_DATA/durga-sql-sync/` (never commit either to git):
1. `.env`
   ```env
   SQL_HOST=10.10.10.140
   SQL_PORT=1424
   SQL_DB=IMMBE2627
   SQL_USER=durga_readonly
   SQL_PASSWORD=YOUR_READONLY_SQL_PASSWORD
   SYNC_INTERVAL_MIN=30
   ```
2. `firebase-service-account.json` (from Firebase Console -> Project Settings -> Service Accounts -> Generate new private key).

*(Optional, avoids re-pushing unchanged docs on first NAS run)*: Copy `sync_hashes.json` and `party_links_backup.json` from your Windows PC's `erp_sync_cache/` into `/share/CACHEDEV1_DATA/durga-sql-sync/erp_sync_cache/`.

### 2. Test Dry-Run First (Zero Firestore Writes)
Via SSH inside `/share/CACHEDEV1_DATA/durga-sql-sync/nas_sync`:
```sh
docker compose build
docker compose run --rm durga-sql-sync --dry-run
```

### 3. Start 24x7 Container
```sh
cd /share/CACHEDEV1_DATA/durga-sql-sync/nas_sync
docker compose up -d
```
*(In QNAP Container Station GUI: **Applications -> Create -> Create Application**, point YAML to `nas_sync/docker-compose.yml` or manage the running `durga-sql-sync` stack directly.)*

### 4. View Logs / Manual One-Shot Sync
```sh
tail -f /share/CACHEDEV1_DATA/durga-sql-sync/erp_sync_cache/sync_accounting.log
docker compose run --rm durga-sql-sync --once
```

### 5. Updating Code Later
```sh
cd /share/CACHEDEV1_DATA/durga-sql-sync
git pull origin main
cd nas_sync
docker compose up -d --build
```

---

## Option B — Plain Linux / QNAP SSH Fallback (Without Docker / Container Station)

If Container Station is unavailable on your NAS/Linux box (requires Node.js 20+ installed):

```sh
# Install only mssql + dotenv in an isolated folder (keeps Android/Capacitor deps out)
mkdir -p /opt/durga-sync && cp sync_sql_accounting.js nas_sync/package.json nas_sync/run_loop.sh /opt/durga-sync/
cp .env firebase-service-account.json /opt/durga-sync/
chmod +x /opt/durga-sync/run_loop.sh
cd /opt/durga-sync && npm install --omit=dev
```

Run `--dry-run` check:
```sh
node /opt/durga-sync/sync_sql_accounting.js --dry-run
```

Run every 30 minutes (09:00–22:00 IST) via `crontab -e`:
```cron
TZ=Asia/Kolkata
*/30 9-22 * * * /usr/bin/node /opt/durga-sync/sync_sql_accounting.js >> /opt/durga-sync/erp_sync_cache/sync_accounting.log 2>&1
```
