$ErrorActionPreference = "Stop"

Write-Host "Closing Medal..." -ForegroundColor Cyan
Stop-Process -Name "Medal" -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds 1

# Install Bun automatically if missing
$env:Path += ";$env:USERPROFILE\.bun\bin"
if (-not (Get-Command bun -ErrorAction SilentlyContinue)) {
    Write-Host "Installing Bun..." -ForegroundColor Cyan
    $bunInstall = Join-Path $env:TEMP "bun-install.ps1"
    Invoke-WebRequest -Uri "https://bun.sh/install.ps1" -OutFile $bunInstall
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $bunInstall
    Remove-Item $bunInstall -Force -ErrorAction SilentlyContinue
    $env:Path += ";$env:USERPROFILE\.bun\bin"
}

# Download and extract the latest repo ZIP from GitHub (no Git required)
$dir = "$env:USERPROFILE\mepluh"
$zip = "$env:TEMP\mepluh.zip"
$extractTemp = "$env:TEMP\mepluh-extract"

Write-Host "Downloading latest Mepluh build..." -ForegroundColor Cyan
Invoke-WebRequest -Uri "https://github.com/fr1zs/mepluh/archive/refs/heads/main.zip" -OutFile $zip

Remove-Item $extractTemp -Recurse -Force -ErrorAction SilentlyContinue
Expand-Archive -Path $zip -DestinationPath $extractTemp -Force

# Replace old code while keeping node_modules for faster reinstalls
New-Item -ItemType Directory -Path $dir -Force | Out-Null
foreach ($stale in @("src", "scripts", "assets", "dist")) {
    $stalePath = Join-Path $dir $stale
    if (Test-Path -LiteralPath $stalePath) {
        Remove-Item -LiteralPath $stalePath -Recurse -Force
    }
}
Copy-Item -Path "$extractTemp\mepluh-main\*" -Destination $dir -Recurse -Force

Remove-Item $zip -Force -ErrorAction SilentlyContinue
Remove-Item $extractTemp -Recurse -Force -ErrorAction SilentlyContinue

# Install dependencies and patch Medal
Set-Location $dir
Write-Host "Installing dependencies and patching Medal..." -ForegroundColor Cyan
& bun install --no-progress
if ($LASTEXITCODE -ne 0) { throw "bun install failed with exit code $LASTEXITCODE" }
& bun run inject
if ($LASTEXITCODE -ne 0) { throw "bun run inject failed with exit code $LASTEXITCODE" }

# Record the installed commit SHA and clear any pending update marker
$mepluhData = Join-Path $env:APPDATA "Mepluh"
New-Item -ItemType Directory -Path $mepluhData -Force | Out-Null
Remove-Item (Join-Path $mepluhData ".available-commit") -Force -ErrorAction SilentlyContinue

try {
    $commitInfo = Invoke-RestMethod -Uri "https://api.github.com/repos/fr1zs/mepluh/commits/main" -Headers @{ "User-Agent" = "Mepluh-Installer" }
    if ($commitInfo.sha) {
        Set-Content -Path (Join-Path $mepluhData ".installed-commit") -Value $commitInfo.sha.Trim() -NoNewline
    }
} catch {
    # Non-fatal if rate-limited; in-app updater will sync on next check
}

$medalRoot = Join-Path $env:LOCALAPPDATA "Medal"
$squirrelUpdater = Join-Path $medalRoot "Update.exe"
$medalExe = Join-Path $medalRoot "current\Medal.exe"

if (Test-Path $squirrelUpdater) {
    Write-Host "`nDone! Opening Medal..." -ForegroundColor Green
    Start-Process -FilePath $squirrelUpdater -ArgumentList "--processStart", "Medal.exe"
} elseif (Test-Path $medalExe) {
    Write-Host "`nDone! Opening Medal..." -ForegroundColor Green
    Start-Process -FilePath $medalExe
} else {
    Write-Host "`nDone! You can close this window and reopen Medal now." -ForegroundColor Green
}