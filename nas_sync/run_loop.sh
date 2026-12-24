#!/bin/sh
set -u

APP_DIR="/app"
CACHE_DIR="${APP_DIR}/erp_sync_cache"
LOG_FILE="${CACHE_DIR}/sync_accounting.log"
MAX_LOG_BYTES=5242880

mkdir -p "${CACHE_DIR}"

# One-shot dry-run support: docker compose run --rm durga-sql-sync --dry-run
if [ "${1:-}" = "--dry-run" ]; then
    exec node "${APP_DIR}/sync_sql_accounting.js" --dry-run
fi

# One-shot immediate live run: docker compose run --rm durga-sql-sync --once
if [ "${1:-}" = "--once" ]; then
    exec node "${APP_DIR}/sync_sql_accounting.js"
fi

# Read SYNC_INTERVAL_MIN from environment or .env (default 30 min)
INTERVAL_MIN="${SYNC_INTERVAL_MIN:-}"
if [ -z "${INTERVAL_MIN}" ] && [ -f "${APP_DIR}/.env" ]; then
    INTERVAL_MIN=$(grep -E '^SYNC_INTERVAL_MIN=' "${APP_DIR}/.env" | tail -n 1 | cut -d'=' -f2 | tr -d ' "\r')
fi
case "${INTERVAL_MIN}" in
    ''|*[!0-9]*) INTERVAL_MIN=30 ;;
esac
[ "${INTERVAL_MIN}" -lt 5 ] && INTERVAL_MIN=5
SLEEP_SEC=$((INTERVAL_MIN * 60))

STOP_REQUESTED=0
WAIT_PID=""
trap 'STOP_REQUESTED=1; [ -n "${WAIT_PID}" ] && kill "${WAIT_PID}" 2>/dev/null || true' TERM INT

rotate_log() {
    if [ -f "${LOG_FILE}" ]; then
        SIZE=$(wc -c < "${LOG_FILE}" 2>/dev/null || echo 0)
        if [ "${SIZE}" -ge "${MAX_LOG_BYTES}" ]; then
            mv -f "${LOG_FILE}" "${LOG_FILE}.1"
        fi
    fi
}

PING_INTERVAL_SEC=240
LAST_SYNC_EPOCH=0
WEBHOOK_PING_URL="https://asia-south1-durga-sarees.cloudfunctions.net/whatsappWebhook?ping=1"
SEND_PING_URL="https://asia-south1-durga-sarees.cloudfunctions.net/whatsappSend?ping=1"

echo "[$(date '+%Y-%m-%d %H:%M:%S %Z')] NAS SQL Sync daemon started (interval=${INTERVAL_MIN}m, sync=09:00-22:00 IST, wa_ping=08:00-22:00 IST every 4m)" | tee -a "${LOG_FILE}"

while [ "${STOP_REQUESTED}" -eq 0 ]; do
    rotate_log
    HHMM=$(date +%H%M | sed 's/^0*//')
    [ -z "${HHMM}" ] && HHMM=0
    NOW_EPOCH=$(date +%s)

    if [ "${HHMM}" -ge 800 ] && [ "${HHMM}" -le 2200 ]; then
        wget -q -T 10 -O /dev/null "${WEBHOOK_PING_URL}" >/dev/null 2>&1 || true
        wget -q -T 10 -O /dev/null "${SEND_PING_URL}" >/dev/null 2>&1 || true
    fi

    if [ "${HHMM}" -ge 900 ] && [ "${HHMM}" -le 2200 ]; then
        ELAPSED=$((NOW_EPOCH - LAST_SYNC_EPOCH))
        if [ "${LAST_SYNC_EPOCH}" -eq 0 ] || [ "${ELAPSED}" -ge "${SLEEP_SEC}" ]; then
            LAST_SYNC_EPOCH="${NOW_EPOCH}"
            echo "[$(date '+%Y-%m-%d %H:%M:%S %Z')] Starting scheduled SQL sync..." >> "${LOG_FILE}"
            node "${APP_DIR}/sync_sql_accounting.js" >> "${LOG_FILE}" 2>&1
            RC=$?
            echo "[$(date '+%Y-%m-%d %H:%M:%S %Z')] Cycle finished (exit=${RC}). Next sync in ${INTERVAL_MIN}m." >> "${LOG_FILE}"
        fi
    elif [ "${LAST_SYNC_EPOCH}" -eq 0 ] || [ "$((NOW_EPOCH - LAST_SYNC_EPOCH))" -ge "${SLEEP_SEC}" ]; then
        LAST_SYNC_EPOCH="${NOW_EPOCH}"
        echo "[$(date '+%Y-%m-%d %H:%M:%S %Z')] Outside 09:00-22:00 IST sync window." >> "${LOG_FILE}"
    fi

    sleep "${PING_INTERVAL_SEC}" &
    WAIT_PID=$!
    wait "${WAIT_PID}" 2>/dev/null || true
    WAIT_PID=""
done

echo "[$(date '+%Y-%m-%d %H:%M:%S %Z')] NAS SQL Sync daemon stopped cleanly." >> "${LOG_FILE}"
