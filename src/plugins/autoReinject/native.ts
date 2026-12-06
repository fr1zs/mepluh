import { spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { defineNative } from "@main/native";
import { MOD_NAME } from "@shared/constants";
import autoReinject from ".";

const STUB_MARKER = `${MOD_NAME.toLowerCase()}Stub`;

let spawned = false;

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

const buildReinjectScript = (repoDir: string, medalExe: string): string => {
    const medalRoot = dirname(dirname(medalExe));
    const resourcesDir = join(medalRoot, "current", "resources");
    const appAsar = join(resourcesDir, "app.asar");
    const relocatedAsar = join(resourcesDir, "_app.asar");
    const squirrelUpdater = join(medalRoot, "Update.exe");

    return [
        `$ErrorActionPreference = "Stop"`,
        `Set-Location -LiteralPath $env:TEMP`,
        `$Host.UI.RawUI.WindowTitle = "Mepluh Auto-Reinject"`,
        `$repoDir = '${escapePsSingleQuoted(repoDir)}'`,
        `$appAsar = '${escapePsSingleQuoted(appAsar)}'`,
        `$relocatedAsar = '${escapePsSingleQuoted(relocatedAsar)}'`,
        `$squirrelUpdater = '${escapePsSingleQuoted(squirrelUpdater)}'`,
        `$medalExe = '${escapePsSingleQuoted(medalExe)}'`,
        `$stubMarker = '${STUB_MARKER}'`,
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
        `            $dots++`,
        `            if ($dots % 5 -eq 0) {`,
        `                Write-Host "  Medal updater is running..." -ForegroundColor DarkGray`,
        `            }`,
        `            continue`,
        `        }`,
        ``,
        `        if (-not $sawMedalExit) {`,
        `            continue`,
        `        }`,
        ``,
        `        $hasStub = Test-IsMepluhStub $appAsar`,
        `        if ((Test-Path -LiteralPath $appAsar) -and (-not $hasStub)) {`,
        `            $updated = $true`,
        `            break`,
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
        `    Set-Location -LiteralPath $repoDir`,
        `    if (Test-Path -LiteralPath (Join-Path $repoDir "dist\\main.js")) {`,
        `        Write-Host "Re-injecting Mepluh from $repoDir..." -ForegroundColor Cyan`,
        `        & bun src/installer/cli.ts install`,
        `    } else {`,
        `        Write-Host "Building and re-injecting Mepluh from $repoDir..." -ForegroundColor Cyan`,
        `        & bun run inject`,
        `    }`,
        `    if ($LASTEXITCODE -ne 0) {`,
        `        throw "Mepluh inject exited with code $LASTEXITCODE"`,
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
        `}`,
        `if ($failed) { exit 1 } else { exit 0 }`
    ].join("\r\n");
};

export default defineNative(autoReinject, {
    hooks: {
        onBeforeMedalUpdate({ paths, log }) {
            if (spawned) return;
            spawned = true;
            try {
                const repoDir = resolveRepoDir(paths.data);
                const scriptPath = join(tmpdir(), "mepluh-auto-reinject.ps1");
                writeFileSync(scriptPath, buildReinjectScript(repoDir, process.execPath), "utf8");

                const child = spawn(
                    "cmd.exe",
                    ["/c", "start", '"Mepluh Auto-Reinject"', "powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", scriptPath],
                    { cwd: tmpdir(), detached: true, stdio: "ignore", windowsVerbatimArguments: true }
                );
                child.unref();
                log.info(`Spawned auto-reinject watcher for repo: ${repoDir}`);
            } catch (error) {
                spawned = false;
                log.error("Failed to spawn auto-reinject watcher", error);
            }
        }
    }
});
