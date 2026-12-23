import { spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { defineNative } from "@main/native";
import { MOD_NAME } from "@shared/constants";
import autoReinject from ".";

const STUB_MARKER = `${MOD_NAME.toLowerCase()}Stub`;
const GITHUB_COMMIT_API = "https://api.github.com/repos/fr1zs/mepluh/commits/main";
const GITHUB_COMMIT_ATOM = "https://github.com/fr1zs/mepluh/commits/main.atom";
const REPO_ZIP_URL = "https://github.com/fr1zs/mepluh/archive/refs/heads/main.zip";
const LOCK_FILE_NAME = "mepluh-auto-reinject.lock";
const LOCK_TTL_MS = 60_000;

let spawned = false;

const isRecentlySpawned = (lockPath: string): boolean => {
    try {
        if (!existsSync(lockPath)) return false;
        const ts = Number(readFileSync(lockPath, "utf8").trim());
        return Number.isFinite(ts) && Date.now() - ts < LOCK_TTL_MS;
    } catch {
        return false;
    }
};

const escapePsSingleQuoted = (value: string): string => value.replace(/'/g, "''");

const resolveRepoDir = (dataDir: string): string => {
    const marker = join(dataDir, ".repo-path");
    if (existsSync(marker)) {
        try {
            const saved = readFileSync(marker, "utf8").trim();
            if (saved && existsSync(join(saved, "src", "installer", "cli.ts"))) return saved;
        } catch {
            // Fall back to default install directory
        }
    }
    return join(homedir(), "mepluh");
};

const buildReinjectScript = (repoDir: string, dataDir: string, medalExe: string, lockPath: string): string => {
    const medalRoot = dirname(dirname(medalExe));
    const resourcesDir = join(medalRoot, "current", "resources");
    const appAsar = join(resourcesDir, "app.asar");
    const relocatedAsar = join(resourcesDir, "_app.asar");
    const squirrelUpdater = join(medalRoot, "Update.exe");
    const versionFile = join(dataDir, ".installed-commit");
    const availableFile = join(dataDir, ".available-commit");

    return [
        `$ErrorActionPreference = "Stop"`,
        `Set-Location -LiteralPath $env:TEMP`,
        `$Host.UI.RawUI.WindowTitle = "Mepluh Auto-Reinject"`,
        `$repoDir = '${escapePsSingleQuoted(repoDir)}'`,
        `$dataDir = '${escapePsSingleQuoted(dataDir)}'`,
        `$lockPath = '${escapePsSingleQuoted(lockPath)}'`,
        `$versionFile = '${escapePsSingleQuoted(versionFile)}'`,
        `$availableFile = '${escapePsSingleQuoted(availableFile)}'`,
        `$appAsar = '${escapePsSingleQuoted(appAsar)}'`,
        `$relocatedAsar = '${escapePsSingleQuoted(relocatedAsar)}'`,
        `$squirrelUpdater = '${escapePsSingleQuoted(squirrelUpdater)}'`,
        `$medalExe = '${escapePsSingleQuoted(medalExe)}'`,
        `$stubMarker = '${STUB_MARKER}'`,
        `$commitApi = '${GITHUB_COMMIT_API}'`,
        `$commitAtom = '${GITHUB_COMMIT_ATOM}'`,
        `$repoZipUrl = '${REPO_ZIP_URL}'`,
        ``,
        `function Get-LatestMepluhSha {`,
        `    try {`,
        `        $info = Invoke-RestMethod -Uri $commitApi -Headers @{ "User-Agent" = "Mepluh-AutoReinject" } -TimeoutSec 10`,
        `        if ($info.sha) { return $info.sha.Trim() }`,
        `    } catch {}`,
        `    try {`,
        `        $resp = Invoke-WebRequest -Uri $commitAtom -Headers @{ "User-Agent" = "Mepluh-AutoReinject" } -UseBasicParsing -TimeoutSec 10`,
        `        if ($resp.Content -match '<id>tag:github\\.com,2008:Grit::Commit/([0-9a-f]{40})</id>') {`,
        `            return $Matches[1].Trim()`,
        `        }`,
        `    } catch {}`,
        `    return $null`,
        `}`,
        ``,
        `function Test-IsMepluhStub([string]$Path) {`,
        `    if (-not (Test-Path -LiteralPath $Path)) { return $false }`,
        `    try {`,
        `        $fs = [System.IO.File]::Open($Path, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]::ReadWrite)`,
        `        try {`,
        `            $buf = New-Object byte[] 4096`,
        `            $read = $fs.Read($buf, 0, $buf.Length)`,
        `            $text = [System.Text.Encoding]::UTF8.GetString($buf, 0, $read)`,
        `            return $text.Contains($stubMarker)`,
        `        } finally {`,
        `            $fs.Dispose()`,
        `        }`,
        `    } catch {`,
        `        return $true`,
        `    }`,
        `}`,
        ``,
        `$failed = $false`,
        `try {`,
        `    Write-Host "=== Mepluh Auto-Reinject ===" -ForegroundColor Cyan`,
        `    Write-Host "Waiting for Medal to close and install the update..." -ForegroundColor Yellow`,
        ``,
        `    $deadline = (Get-Date).AddMinutes(5)`,
        `    $sawMedalExit = $false`,
        `    $relaunchChecks = 0`,
        `    $updated = $false`,
        `    $dots = 0`,
        `    while ((Get-Date) -lt $deadline) {`,
        `        Start-Sleep -Seconds 1`,
        `        $medalRunning = $null -ne (Get-Process -Name "Medal" -ErrorAction SilentlyContinue)`,
        `        $updaterRunning = $null -ne (Get-Process -Name "Update" -ErrorAction SilentlyContinue)`,
        `        if (-not $medalRunning) { $sawMedalExit = $true }`,
        ``,
        `        # Never touch any files inside Medal's folder while Update.exe is active`,
        `        if ($updaterRunning) {`,
        `            $sawMedalExit = $true`,
        `            $dots++`,
        `            if ($dots % 5 -eq 0) {`,
        `                Write-Host "  Medal updater is running..." -ForegroundColor DarkGray`,
        `            }`,
        `            continue`,
        `        }`,
        ``,
        `        $hasStub = Test-IsMepluhStub $appAsar`,
        `        if ((Test-Path -LiteralPath $appAsar) -and (-not $hasStub)) {`,
        `            $updated = $true`,
        `            break`,
        `        }`,
        ``,
        `        if (-not $sawMedalExit) {`,
        `            continue`,
        `        }`,
        ``,
        `        if ($medalRunning -and $hasStub) {`,
        `            $relaunchChecks++`,
        `            if ($relaunchChecks -ge 15) {`,
        `                Write-Host "Medal relaunched without updating (Mepluh is still injected)." -ForegroundColor Yellow`,
        `                Start-Sleep -Seconds 3`,
        `                break`,
        `            }`,
        `        }`,
        `        $dots++`,
        `        if ($dots % 5 -eq 0) {`,
        `            Write-Host "  Still waiting for Medal update to finish..." -ForegroundColor DarkGray`,
        `        }`,
        `    }`,
        ``,
        `    if (-not $updated) {`,
        `        if ($relaunchChecks -ge 15) { return }`,
        `        throw "Timed out waiting for Medal to finish updating."`,
        `    }`,
        ``,
        `    Write-Host "Medal update detected! Waiting a few seconds for it to settle..." -ForegroundColor Cyan`,
        `    Start-Sleep -Seconds 3`,
        ``,
        `    Write-Host "Closing Medal..." -ForegroundColor Cyan`,
        `    Stop-Process -Name "Medal" -Force -ErrorAction SilentlyContinue`,
        `    Start-Sleep -Seconds 1`,
        ``,
        `    if (Test-Path -LiteralPath $relocatedAsar) {`,
        `        Remove-Item -LiteralPath $relocatedAsar -Force -ErrorAction SilentlyContinue`,
        `    }`,
        `    if (Test-Path -LiteralPath ($relocatedAsar + ".unpacked")) {`,
        `        Remove-Item -LiteralPath ($relocatedAsar + ".unpacked") -Recurse -Force -ErrorAction SilentlyContinue`,
        `    }`,
        ``,
        `    $env:Path += ";$env:USERPROFILE\\.bun\\bin"`,
        `    if (-not (Get-Command bun -ErrorAction SilentlyContinue)) {`,
        `        throw "Bun was not found in PATH or $env:USERPROFILE\\.bun\\bin"`,
        `    }`,
        `    if (-not (Test-Path -LiteralPath $repoDir)) {`,
        `        throw "Mepluh folder not found at $repoDir"`,
        `    }`,
        ``,
        `    $updatedMepluh = $false`,
        `    $latestSha = $null`,
        `    $isGitRepo = Test-Path -LiteralPath (Join-Path $repoDir ".git")`,
        `    if (-not $isGitRepo) {`,
        `        Write-Host "Checking for latest Mepluh update..." -ForegroundColor Cyan`,
        `        $latestSha = Get-LatestMepluhSha`,
        `        $installedSha = if (Test-Path -LiteralPath $versionFile) { (Get-Content -LiteralPath $versionFile -Raw).Trim() } else { "" }`,
        `        if ($latestSha -and ($latestSha -ne $installedSha)) {`,
        `            Write-Host "New Mepluh update found! Downloading latest version..." -ForegroundColor Cyan`,
        `            try {`,
        `                $zip = Join-Path $env:TEMP "mepluh-reinject.zip"`,
        `                $extractTemp = Join-Path $env:TEMP "mepluh-reinject-extract"`,
        `                Invoke-WebRequest -Uri $repoZipUrl -OutFile $zip -TimeoutSec 30`,
        `                Remove-Item -LiteralPath $extractTemp -Recurse -Force -ErrorAction SilentlyContinue`,
        `                Expand-Archive -Path $zip -DestinationPath $extractTemp -Force`,
        `                New-Item -ItemType Directory -Path $repoDir -Force | Out-Null`,
        `                foreach ($stale in @("src", "scripts", "assets", "dist")) {`,
        `                    $stalePath = Join-Path $repoDir $stale`,
        `                    if (Test-Path -LiteralPath $stalePath) {`,
        `                        Remove-Item -LiteralPath $stalePath -Recurse -Force`,
        `                    }`,
        `                }`,
        `                Copy-Item -Path (Join-Path $extractTemp "mepluh-main\\*") -Destination $repoDir -Recurse -Force`,
        `                Remove-Item -LiteralPath $zip -Force -ErrorAction SilentlyContinue`,
        `                Remove-Item -LiteralPath $extractTemp -Recurse -Force -ErrorAction SilentlyContinue`,
        `                $updatedMepluh = $true`,
        `            } catch {`,
        `                Write-Host "Could not download Mepluh update ($($_.Exception.Message)); falling back to local build." -ForegroundColor Yellow`,
        `            }`,
        `        } elseif ($latestSha) {`,
        `            Write-Host "Mepluh is already up to date." -ForegroundColor DarkGray`,
        `        }`,
        `    }`,
        ``,
        `    Set-Location -LiteralPath $repoDir`,
        `    if ($updatedMepluh) {`,
        `        Write-Host "Installing dependencies and injecting latest Mepluh..." -ForegroundColor Cyan`,
        `        & bun install --no-progress`,
        `        if ($LASTEXITCODE -ne 0) { throw "bun install exited with code $LASTEXITCODE" }`,
        `        & bun run inject`,
        `    } elseif (Test-Path -LiteralPath (Join-Path $repoDir "dist\\main.js")) {`,
        `        Write-Host "Re-injecting Mepluh from $repoDir..." -ForegroundColor Cyan`,
        `        & bun src/installer/cli.ts install`,
        `    } else {`,
        `        Write-Host "Building and re-injecting Mepluh from $repoDir..." -ForegroundColor Cyan`,
        `        & bun run inject`,
        `    }`,
        `    if ($LASTEXITCODE -ne 0) {`,
        `        throw "Mepluh inject exited with code $LASTEXITCODE"`,
        `    }`,
        `    if ($updatedMepluh -and $latestSha) {`,
        `        New-Item -ItemType Directory -Path $dataDir -Force | Out-Null`,
        `        Set-Content -LiteralPath $versionFile -Value $latestSha -NoNewline`,
        `        Remove-Item -LiteralPath $availableFile -Force -ErrorAction SilentlyContinue`,
        `    }`,
        ``,
        `    Write-Host "Mepluh re-injected! Reopening Medal..." -ForegroundColor Green`,
        `    $launchCmd = if (Test-Path -LiteralPath $squirrelUpdater) {`,
        `        '"' + $squirrelUpdater + '" --processStart Medal.exe'`,
        `    } else {`,
        `        '"' + $medalExe + '"'`,
        `    }`,
        `    Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $launchCmd } | Out-Null`,
        `    Write-Host "Done! Closing this window in 2 seconds..." -ForegroundColor Green`,
        `    Start-Sleep -Seconds 2`,
        `} catch {`,
        `    $failed = $true`,
        `    Write-Host ""`,
        `    Write-Host "Auto-reinject failed: $($_.Exception.Message)" -ForegroundColor Red`,
        `    Read-Host "Press Enter to close"`,
        `} finally {`,
        `    Remove-Item -LiteralPath $PSCommandPath -Force -ErrorAction SilentlyContinue`,
        `    Remove-Item -LiteralPath $lockPath -Force -ErrorAction SilentlyContinue`,
        `}`,
        `if ($failed) { exit 1 } else { exit 0 }`
    ].join("\r\n");
};

const spawnReinjectWatcher = (
    paths: { readonly data: string },
    log: { info(message: string): void; error(message: string, error?: unknown): void },
    trigger: string
): void => {
    if (spawned) return;
    const lockPath = join(tmpdir(), LOCK_FILE_NAME);
    if (isRecentlySpawned(lockPath)) {
        spawned = true;
        log.info(`Auto-reinject watcher already active (skipping duplicate ${trigger} trigger)`);
        return;
    }
    spawned = true;
    try {
        const repoDir = resolveRepoDir(paths.data);
        const scriptPath = join(tmpdir(), "mepluh-auto-reinject.ps1");
        writeFileSync(lockPath, String(Date.now()), "utf8");
        writeFileSync(scriptPath, buildReinjectScript(repoDir, paths.data, process.execPath, lockPath), "utf8");

        const child = spawn(
            "cmd.exe",
            ["/c", "start", '"Mepluh Auto-Reinject"', "powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", `"${scriptPath}"`],
            { cwd: tmpdir(), detached: true, stdio: "ignore", windowsVerbatimArguments: true }
        );
        child.unref();
        log.info(`Spawned auto-reinject watcher (${trigger}) for repo: ${repoDir}`);
    } catch (error) {
        spawned = false;
        log.error(`Failed to spawn auto-reinject watcher (${trigger})`, error);
    }
};

export default defineNative(autoReinject, {
    preReady({ paths, log }) {
        if (process.argv.includes("--veloapp-obsolete")) {
            spawnReinjectWatcher(paths, log, "veloapp-obsolete");
        }
    },
    hooks: {
        onBeforeMedalUpdate({ paths, log }) {
            spawnReinjectWatcher(paths, log, "waitExitThenApplyUpdate");
        }
    }
});
