#!/bin/sh
set -e

MODE="${1:-dry-run}"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
DEFAULT_BASE="$(cd "$SCRIPT_DIR/.." && pwd)"
REMOTE_DIR="${2:-$DEFAULT_BASE}"
OVERWRITE_CACHE="${3:-0}"

export PATH="$PATH:/usr/local/bin:/usr/bin:/bin"
for p in /share/*/.qpkg/container-station/bin /share/*/.qpkg/container-station/usr/bin; do
    [ -d "$p" ] && PATH="$PATH:$p"
done

DOCKER_BIN="$(command -v docker 2>/dev/null || true)"
if [ -z "$DOCKER_BIN" ]; then
    for p in /share/*/.qpkg/container-station/bin/docker /share/*/.qpkg/container-station/usr/bin/docker; do
        if [ -x "$p" ]; then
            DOCKER_BIN="$p"
            break
        fi
    done
fi
if [ -z "$DOCKER_BIN" ]; then
    echo "ERROR: 'docker' binary not found. Verify QNAP Container Station is installed and running." >&2
    exit 1
fi

DC_BIN=""
if ! sudo "$DOCKER_BIN" compose version >/dev/null 2>&1; then
    DC_BIN="$(command -v docker-compose 2>/dev/null || true)"
    if [ -z "$DC_BIN" ]; then
        for p in /share/*/.qpkg/container-station/bin/docker-compose /share/*/.qpkg/container-station/usr/bin/docker-compose; do
            if [ -x "$p" ]; then
                DC_BIN="$p"
                break
            fi
        done
    fi
    if [ -z "$DC_BIN" ]; then
        echo "ERROR: Neither 'docker compose' nor 'docker-compose' was found." >&2
        exit 1
    fi
fi

run_compose() {
    if [ -n "$DC_BIN" ]; then
        sudo "$DC_BIN" "$@"
    else
        sudo "$DOCKER_BIN" compose "$@"
    fi
}

show_logs() {
    echo "=== Container Status ==="
    sudo "$DOCKER_BIN" ps -a --filter "name=durga-sql-sync" 2>/dev/null || true
    echo "=== sync_accounting.log (last 20 lines) ==="
    if [ -f "$REMOTE_DIR/erp_sync_cache/sync_accounting.log" ]; then
        tail -n 20 "$REMOTE_DIR/erp_sync_cache/sync_accounting.log"
    else
        sudo "$DOCKER_BIN" logs --tail 20 durga-sql-sync 2>/dev/null || echo "No logs available yet."
    fi
}

if [ "$MODE" = "logs" ]; then
    show_logs
    exit 0
fi

mkdir -p "$REMOTE_DIR/erp_sync_cache" "$REMOTE_DIR/nas_sync"

# Harden local secret permissions & normalize line endings
[ -f "$REMOTE_DIR/.env" ] && chmod 600 "$REMOTE_DIR/.env"
[ -f "$REMOTE_DIR/firebase-service-account.json" ] && chmod 600 "$REMOTE_DIR/firebase-service-account.json"
for shf in "$REMOTE_DIR/nas_sync/run_loop.sh" "$REMOTE_DIR/nas_sync/nas_run.sh"; do
    if [ -f "$shf" ]; then
        sed -i 's/\r$//' "$shf" 2>/dev/null || true
        chmod +x "$shf"
    fi
done

# Safely promote seeded cache files only if absent remotely or -OverwriteCache was requested
for cf in sync_hashes.json party_links_backup.json; do
    seed="$REMOTE_DIR/erp_sync_cache/$cf.seed"
    target="$REMOTE_DIR/erp_sync_cache/$cf"
    if [ -f "$seed" ]; then
        if [ ! -f "$target" ] || [ "$OVERWRITE_CACHE" = "1" ]; then
            mv -f "$seed" "$target"
            echo "Seeded $cf into $REMOTE_DIR/erp_sync_cache/"
        else
            rm -f "$seed"
            echo "Preserved existing NAS $cf (use -OverwriteCache to replace)."
        fi
    fi
done

cd "$REMOTE_DIR/nas_sync"
if [ -n "$DC_BIN" ]; then
    echo "Using Compose: $DC_BIN"
else
    echo "Using Compose: $DOCKER_BIN compose"
fi

case "$MODE" in
    dry-run)
        run_compose build
        run_compose run --rm durga-sql-sync --dry-run
        ;;
    start)
        run_compose build
        run_compose up -d
        sleep 2
        show_logs
        ;;
    *)
        echo "ERROR: Unknown mode '$MODE' (expected dry-run, start, or logs)" >&2
        exit 1
        ;;
esac
