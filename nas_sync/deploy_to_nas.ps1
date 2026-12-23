param(
    [ValidateSet('dry-run', 'start', 'logs')]
    [string]$Mode = 'dry-run',
    [string]$Target = 'qnapadmin@10.10.10.200',
    [string]$RemoteDir = '/share/Container/durga-sql-sync'
)

$ErrorActionPreference = 'Stop'

$RepoRoot = Split-Path -Parent $PSScriptRoot
$EnvFile = Join-Path $RepoRoot '.env'
$SaFile = Join-Path $RepoRoot 'firebase-service-account.json'
$SyncScript = Join-Path $RepoRoot 'sync_sql_accounting.js'
$NasDir = Join-Path $RepoRoot 'nas_sync'
$CacheDir = Join-Path $RepoRoot 'erp_sync_cache'

function Invoke-Checked {
    param([string]$Label, [scriptblock]$Cmd)
    Write-Host "==> $Label" -ForegroundColor Cyan
    & $Cmd
    if ($LASTEXITCODE -ne 0) {
        throw "$Label failed with exit code $LASTEXITCODE"
    }
}

if (-not (Get-Command ssh -ErrorAction SilentlyContinue) -or -not (Get-Command scp -ErrorAction SilentlyContinue)) {
    throw "OpenSSH client ('ssh' and 'scp') must be available in PATH."
}

if ($Mode -eq 'logs') {
    $logsCmd = @"
set -e
export PATH="`$PATH:/usr/local/bin"
for p in /share/*/.qpkg/container-station/bin /share/*/.qpkg/container-station/usr/bin; do
    [ -d "`$p" ] && PATH="`$PATH:`$p"
done
echo "=== Container Status ==="
sudo docker ps -a --filter "name=durga-sql-sync" 2>/dev/null || true
echo "=== sync_accounting.log (last 20 lines) ==="
if [ -f "$RemoteDir/erp_sync_cache/sync_accounting.log" ]; then
    tail -n 20 "$RemoteDir/erp_sync_cache/sync_accounting.log"
else
    sudo docker logs --tail 20 durga-sql-sync 2>/dev/null || echo "No logs available yet."
fi
"@ -replace "`r`n", "`n"

    Invoke-Checked "Fetching status and logs from $Target" {
        ssh -t $Target $logsCmd
    }
    exit 0
}

# Verify required local files (never print contents)
$requiredFiles = @(
    @{ Path = $SyncScript; Name = 'sync_sql_accounting.js' },
    @{ Path = $EnvFile; Name = '.env' },
    @{ Path = $SaFile; Name = 'firebase-service-account.json' },
    @{ Path = (Join-Path $NasDir 'Dockerfile'); Name = 'nas_sync/Dockerfile' },
    @{ Path = (Join-Path $NasDir 'docker-compose.yml'); Name = 'nas_sync/docker-compose.yml' },
    @{ Path = (Join-Path $NasDir 'package.json'); Name = 'nas_sync/package.json' },
    @{ Path = (Join-Path $NasDir 'run_loop.sh'); Name = 'nas_sync/run_loop.sh' }
)

foreach ($req in $requiredFiles) {
    if (-not (Test-Path -LiteralPath $req.Path -PathType Leaf)) {
        throw "Required file missing: $($req.Name) ($($req.Path))"
    }
}
Write-Host "Verified local config (.env + firebase-service-account.json) and NAS bundle files." -ForegroundColor Green

# 1. Ensure remote folder layout exists
Invoke-Checked "Creating remote directories on $Target ($RemoteDir)" {
    ssh $Target "mkdir -p '$RemoteDir/nas_sync' '$RemoteDir/erp_sync_cache'"
}

# 2. Upload minimal root files (NO node_modules, NO android/, NO www/)
Invoke-Checked "Uploading sync_sql_accounting.js, .env, firebase-service-account.json" {
    scp $SyncScript $EnvFile $SaFile "${Target}:${RemoteDir}/"
}

# 3. Upload nas_sync/ files
$nasFiles = @(
    (Join-Path $NasDir 'Dockerfile'),
    (Join-Path $NasDir 'docker-compose.yml'),
    (Join-Path $NasDir 'package.json'),
    (Join-Path $NasDir 'run_loop.sh')
)
Invoke-Checked "Uploading nas_sync/ container definitions" {
    scp @nasFiles "${Target}:${RemoteDir}/nas_sync/"
}

# 4. Upload existing hash/link caches if present so NAS matches PC state
$cacheUploads = @()
foreach ($cf in @('sync_hashes.json', 'party_links_backup.json')) {
    $full = Join-Path $CacheDir $cf
    if (Test-Path -LiteralPath $full -PathType Leaf) {
        $cacheUploads += $full
    }
}
if ($cacheUploads.Count -gt 0) {
    Invoke-Checked "Uploading erp_sync_cache baseline ($($cacheUploads.Count) file(s))" {
        scp @cacheUploads "${Target}:${RemoteDir}/erp_sync_cache/"
    }
}

# 5. Lock permissions, detect QNAP docker compose, and execute requested mode
$remoteAction = if ($Mode -eq 'dry-run') {
    @"
sudo `$COMPOSE_CMD build
sudo `$COMPOSE_CMD run --rm durga-sql-sync --dry-run
"@
} else {
    @"
sudo `$COMPOSE_CMD build
sudo `$COMPOSE_CMD up -d
echo "=== Container Status ==="
sudo `$DOCKER_BIN ps --filter "name=durga-sql-sync"
sleep 2
echo "=== sync_accounting.log (last 20 lines) ==="
if [ -f "$RemoteDir/erp_sync_cache/sync_accounting.log" ]; then
    tail -n 20 "$RemoteDir/erp_sync_cache/sync_accounting.log"
else
    sudo `$DOCKER_BIN logs --tail 20 durga-sql-sync 2>/dev/null || true
fi
"@
}

$remoteScript = @"
set -e
chmod 600 "$RemoteDir/.env" "$RemoteDir/firebase-service-account.json"
chmod +x "$RemoteDir/nas_sync/run_loop.sh"
sed -i 's/\r$//' "$RemoteDir/nas_sync/run_loop.sh" 2>/dev/null || true

export PATH="`$PATH:/usr/local/bin:/usr/bin:/bin"
for p in /share/*/.qpkg/container-station/bin /share/*/.qpkg/container-station/usr/bin; do
    [ -d "`$p" ] && PATH="`$PATH:`$p"
done

DOCKER_BIN="`$(command -v docker 2>/dev/null || true)"
if [ -z "`$DOCKER_BIN" ]; then
    for p in /share/*/.qpkg/container-station/bin/docker /share/*/.qpkg/container-station/usr/bin/docker; do
        if [ -x "`$p" ]; then DOCKER_BIN="`$p"; break; fi
    done
fi
if [ -z "`$DOCKER_BIN" ]; then
    echo "ERROR: 'docker' binary not found. Verify QNAP Container Station is installed and running." >&2
    exit 1
fi

if sudo "`$DOCKER_BIN" compose version >/dev/null 2>&1; then
    COMPOSE_CMD="`$DOCKER_BIN compose"
else
    DC_BIN="`$(command -v docker-compose 2>/dev/null || true)"
    if [ -z "`$DC_BIN" ]; then
        for p in /share/*/.qpkg/container-station/bin/docker-compose /share/*/.qpkg/container-station/usr/bin/docker-compose; do
            if [ -x "`$p" ]; then DC_BIN="`$p"; break; fi
        done
    fi
    if [ -z "`$DC_BIN" ]; then
        echo "ERROR: Neither 'docker compose' nor 'docker-compose' was found." >&2
        exit 1
    fi
    COMPOSE_CMD="`$DC_BIN"
fi

echo "Using Compose command: `$COMPOSE_CMD"
cd "$RemoteDir/nas_sync"
$remoteAction
"@ -replace "`r`n", "`n"

Invoke-Checked "Executing NAS deployment ($Mode)" {
    ssh -t $Target $remoteScript
}

Write-Host "✅ NAS deploy ($Mode) finished cleanly." -ForegroundColor Green
