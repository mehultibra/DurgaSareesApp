param(
    [ValidateSet('dry-run', 'start', 'logs')]
    [string]$Mode = 'dry-run',
    [string]$Target = 'qnapadmin@10.10.10.200',
    [string]$RemoteDir = '/share/CACHEDEV1_DATA/durga-sql-sync',
    [switch]$OverwriteCache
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
    Invoke-Checked "Fetching status and logs from $Target" {
        ssh -t $Target "sh '$RemoteDir/nas_sync/nas_run.sh' 'logs' '$RemoteDir'"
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
    @{ Path = (Join-Path $NasDir 'run_loop.sh'); Name = 'nas_sync/run_loop.sh' },
    @{ Path = (Join-Path $NasDir 'nas_run.sh'); Name = 'nas_sync/nas_run.sh' }
)

foreach ($req in $requiredFiles) {
    if (-not (Test-Path -LiteralPath $req.Path -PathType Leaf)) {
        throw "Required file missing: $($req.Name) ($($req.Path))"
    }
}
Write-Host "Verified local config (.env + firebase-service-account.json) and NAS bundle files." -ForegroundColor Green

$overwriteFlag = if ($OverwriteCache) { '1' } else { '0' }
$includeSyncHashes = ($Mode -ne 'start') -or [bool]$OverwriteCache
$tarCmd = Get-Command tar.exe -ErrorAction SilentlyContinue

if ($tarCmd) {
    $stageDir = Join-Path ([System.IO.Path]::GetTempPath()) ("durga_nas_stage_" + $PID)
    $tmpTar = Join-Path ([System.IO.Path]::GetTempPath()) ("durga_nas_deploy_" + $PID + ".tar")
    try {
        New-Item -ItemType Directory -Path (Join-Path $stageDir 'nas_sync') -Force | Out-Null
        New-Item -ItemType Directory -Path (Join-Path $stageDir 'erp_sync_cache') -Force | Out-Null

        Copy-Item -LiteralPath $SyncScript -Destination (Join-Path $stageDir 'sync_sql_accounting.js') -Force
        Copy-Item -LiteralPath $EnvFile -Destination (Join-Path $stageDir '.env') -Force
        Copy-Item -LiteralPath $SaFile -Destination (Join-Path $stageDir 'firebase-service-account.json') -Force

        foreach ($nf in @('Dockerfile', 'docker-compose.yml', 'package.json', 'run_loop.sh', 'nas_run.sh')) {
            $src = Join-Path $NasDir $nf
            $dst = Join-Path (Join-Path $stageDir 'nas_sync') $nf
            if ($nf.EndsWith('.sh')) {
                $lfContent = (Get-Content -LiteralPath $src -Raw) -replace "`r`n", "`n"
                [System.IO.File]::WriteAllText($dst, $lfContent, (New-Object System.Text.UTF8Encoding($false)))
            } else {
                Copy-Item -LiteralPath $src -Destination $dst -Force
            }
        }

        $linksFile = Join-Path $CacheDir 'party_links_backup.json'
        if (Test-Path -LiteralPath $linksFile -PathType Leaf) {
            Copy-Item -LiteralPath $linksFile -Destination (Join-Path $stageDir 'erp_sync_cache\party_links_backup.json.seed') -Force
        }
        $hashesFile = Join-Path $CacheDir 'sync_hashes.json'
        if ($includeSyncHashes -and (Test-Path -LiteralPath $hashesFile -PathType Leaf)) {
            Copy-Item -LiteralPath $hashesFile -Destination (Join-Path $stageDir 'erp_sync_cache\sync_hashes.json.seed') -Force
        }

        Invoke-Checked "Packaging minimal NAS bundle archive" {
            & tar.exe --format=ustar -cf $tmpTar -C $stageDir .
        }

        Invoke-Checked "Uploading NAS deploy bundle to $Target (prompt 1 of 2)" {
            scp $tmpTar "${Target}:/tmp/durga_nas_deploy.tar"
        }

        Invoke-Checked "Extracting and running nas_run.sh ($Mode) on $Target (prompt 2 of 2)" {
            ssh -t $Target "mkdir -p '$RemoteDir' && tar -xf /tmp/durga_nas_deploy.tar -C '$RemoteDir' && rm -f /tmp/durga_nas_deploy.tar && sh '$RemoteDir/nas_sync/nas_run.sh' '$Mode' '$RemoteDir' '$overwriteFlag'"
        }
    } finally {
        if (Test-Path -LiteralPath $stageDir) { Remove-Item -LiteralPath $stageDir -Recurse -Force -ErrorAction SilentlyContinue }
        if (Test-Path -LiteralPath $tmpTar) { Remove-Item -LiteralPath $tmpTar -Force -ErrorAction SilentlyContinue }
    }
} else {
    Invoke-Checked "Creating remote directories on $Target" {
        ssh $Target "mkdir -p '$RemoteDir/nas_sync' '$RemoteDir/erp_sync_cache'"
    }
    Invoke-Checked "Uploading root files" {
        scp $SyncScript $EnvFile $SaFile "${Target}:${RemoteDir}/"
    }
    $nasFiles = @(
        (Join-Path $NasDir 'Dockerfile'),
        (Join-Path $NasDir 'docker-compose.yml'),
        (Join-Path $NasDir 'package.json'),
        (Join-Path $NasDir 'run_loop.sh'),
        (Join-Path $NasDir 'nas_run.sh')
    )
    Invoke-Checked "Uploading nas_sync/ files" {
        scp @nasFiles "${Target}:${RemoteDir}/nas_sync/"
    }
    Invoke-Checked "Running nas_run.sh ($Mode) on $Target" {
        ssh -t $Target "sh '$RemoteDir/nas_sync/nas_run.sh' '$Mode' '$RemoteDir' '$overwriteFlag'"
    }
}

Write-Host "NAS deploy ($Mode) finished cleanly." -ForegroundColor Green
