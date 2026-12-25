import { app, BrowserWindow, dialog, ipcMain, net, shell } from "electron";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import {
    IpcChannel,
    type ChangelogCommit,
    type ClipMoveInput,
    type ModLocation,
    type MonacoAssets,
    type PendingChangelog,
    type UpdateResult,
    type WindowBackdropMaterial
} from "@shared/ipc";
import type { PatchReport } from "@shared/patchReport";
import type { PluginSettings } from "@shared/settings";
import type { ThemeSettings } from "@shared/themes";
import { moveClipFile, searchGameCategories } from "./clipCategorizer";
import type { NativeRuntime } from "./nativeRuntime";
import type { ModPaths } from "./paths";
import type { SettingsStore } from "./settingsStore";
import type { OverlayThemeSync } from "./themes/overlayThemeSync";
import type { ThemeService } from "./themes/themeService";

const GITHUB_COMMIT_API = "https://api.github.com/repos/fr1zs/mepluh/commits/main";
const GITHUB_COMMIT_ATOM = "https://github.com/fr1zs/mepluh/commits/main.atom";
const GITHUB_REPO_API = "https://api.github.com/repos/fr1zs/mepluh";
const REPO_ZIP_URL = "https://github.com/fr1zs/mepluh/archive/refs/heads/main.zip";
const UPDATE_CHECK_INTERVAL_MS = 3 * 60 * 60 * 1000;
const TAB_UPDATE_CHECK_COOLDOWN_MS = 5 * 60 * 1000;
const CHANGELOG_CACHE_VERSION = 2;
const MAX_README_INSPECTIONS = 8;

const escapePsSingleQuoted = (value: string): string => value.replace(/'/g, "''");

interface CachedChangelogFile extends PendingChangelog {
    readonly version?: number;
    readonly sha?: string;
}

interface GitHubCommitItem {
    readonly sha?: string;
    readonly commit?: {
        readonly message?: string;
        readonly author?: {
            readonly date?: string;
        };
    };
}

export interface PatchReportSource {
    readonly report: PatchReport;
}

export interface IpcServices {
    readonly paths: ModPaths;
    readonly store: SettingsStore;
    readonly runtime: NativeRuntime;
    readonly patches: PatchReportSource;
    readonly themes: ThemeService;
    readonly overlayThemes: OverlayThemeSync;
}

const isIgnoredDocsFile = (filename: string): boolean => {
    const normalized = filename.trim().toLowerCase();
    return normalized === "readme.md" || normalized.endsWith("/readme.md");
};

const isReadmeOnlyTitle = (title: string): boolean => {
    const normalized = title.trim().toLowerCase();
    return /^(update|edit|fix|docs?|chore)?\s*(\(.+\))?:?\s*readme(\.md)?$/i.test(normalized);
};

const fetchLatestMainSha = async (): Promise<string> => {
    const headers = { "User-Agent": "Mepluh-Updater", Accept: "application/vnd.github+json" };

    // 1. Try GitHub REST API first
    try {
        const res = await net.fetch(GITHUB_COMMIT_API, { headers });
        if (res.ok) {
            const data = (await res.json()) as { sha?: string };
            const sha = data.sha?.trim();
            if (sha) return sha;
        }
    } catch {}

    // 2. Fallback to GitHub's Atom feed (not subject to the 60/hr REST API rate limit)
    const atomRes = await net.fetch(GITHUB_COMMIT_ATOM, {
        headers: { "User-Agent": "Mepluh-Updater", Accept: "application/atom+xml" }
    });
    if (!atomRes.ok) {
        throw new Error(`GitHub check failed (${atomRes.status})`);
    }
    const xml = await atomRes.text();
    const match = xml.match(/<id>tag:github\.com,2008:Grit::Commit\/([0-9a-f]{40})<\/id>/i);
    const sha = match?.[1]?.trim();
    if (!sha) throw new Error("Unable to read latest version from GitHub");
    return sha;
};

const hasCodeChangesBetween = async (fromSha: string, toSha: string): Promise<boolean> => {
    const headers = { "User-Agent": "Mepluh-Updater", Accept: "application/vnd.github+json" };
    try {
        const res = await net.fetch(`${GITHUB_REPO_API}/compare/${fromSha}...${toSha}`, { headers });
        if (!res.ok) return true;
        const data = (await res.json()) as { files?: ReadonlyArray<{ readonly filename?: string }> };
        if (!Array.isArray(data.files) || data.files.length === 0) return false;
        return data.files.some(file => typeof file.filename === "string" && !isIgnoredDocsFile(file.filename));
    } catch {
        return true;
    }
};

const commitIsReadmeOnly = async (sha: string): Promise<boolean> => {
    if (!sha) return false;
    const headers = { "User-Agent": "Mepluh-Updater", Accept: "application/vnd.github+json" };
    try {
        const res = await net.fetch(`${GITHUB_REPO_API}/commits/${sha}`, { headers });
        if (!res.ok) return false;
        const data = (await res.json()) as { files?: ReadonlyArray<{ readonly filename?: string }> };
        if (!Array.isArray(data.files) || data.files.length === 0) return false;
        return data.files.every(file => typeof file.filename === "string" && isIgnoredDocsFile(file.filename));
    } catch {
        return false;
    }
};

const stripTrailingEllipsis = (value: string): string => value.replace(/(?:\.\.\.|…)+$/, "").trim();
const stripLeadingEllipsis = (value: string): string => value.replace(/^(?:\.\.\.|…)+/, "").trim();
const hasEllipsisSuffix = (value: string): boolean => /(?:\.\.\.|…)$/.test(value);
const hasEllipsisPrefix = (value: string): boolean => /^(?:\.\.\.|…)/.test(value);

const parseGitHubCommit = (item: GitHubCommitItem): ChangelogCommit | null => {
    const rawMessage = item.commit?.message?.trim() ?? "";
    if (!rawMessage) return null;

    const lines = rawMessage.split(/\r?\n/);
    let title = (lines[0] ?? "").trim();
    const rest = lines.slice(1);

    // GitHub wraps commit titles longer than 72 chars into the first body line prefixed with "..." or "…"
    if (hasEllipsisSuffix(title) && rest.length > 0) {
        const firstRestIdx = rest.findIndex(line => line.trim().length > 0);
        if (firstRestIdx !== -1) {
            const continuation = rest[firstRestIdx]!.trim();
            if (hasEllipsisPrefix(continuation)) {
                title = `${stripTrailingEllipsis(title)} ${stripLeadingEllipsis(continuation)}`.replace(/\s{2,}/g, " ").trim();
                rest.splice(firstRestIdx, 1);
            }
        }
    }

    const body = rest.join("\n").trim();
    const date = item.commit?.author?.date ?? "";

    return { title, body, date };
};

const parseAtomCommits = (xml: string): ChangelogCommit[] => {
    const entries = xml.match(/<entry>[\s\S]*?<\/entry>/g) ?? [];
    const results: ChangelogCommit[] = [];

    for (const entry of entries) {
        const titleRaw = entry.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? "";
        const dateRaw = entry.match(/<updated>([\s\S]*?)<\/updated>/)?.[1] ?? "";
        const title = titleRaw
            .replace(/&amp;/g, "&")
            .replace(/&lt;/g, "<")
            .replace(/&gt;/g, ">")
            .replace(/&quot;/g, '"')
            .replace(/&#39;/g, "'")
            .trim();
        if (!title || isReadmeOnlyTitle(title)) continue;
        results.push({ title, body: "", date: dateRaw.trim() });
    }

    return results;
};

const fetchAllCommitsUpTo = async (toSha: string): Promise<readonly ChangelogCommit[]> => {
    const headers = { "User-Agent": "Mepluh-Updater", Accept: "application/vnd.github+json" };

    // 1. Fetch all commits and README-touching commits in just 2 requests total
    const [allRes, readmeRes] = await Promise.all([
        net.fetch(`${GITHUB_REPO_API}/commits?sha=${toSha}&per_page=100`, { headers }).catch(() => null),
        net.fetch(`${GITHUB_REPO_API}/commits?path=README.md&sha=${toSha}&per_page=100`, { headers }).catch(() => null)
    ]);

    // If API is rate-limited, fall back to the Atom feed so the changelog still populates
    if (!allRes || !allRes.ok) {
        try {
            const atomRes = await net.fetch(GITHUB_COMMIT_ATOM, {
                headers: { "User-Agent": "Mepluh-Updater", Accept: "application/atom+xml" }
            });
            if (atomRes.ok) return parseAtomCommits(await atomRes.text());
        } catch {}
        return [];
    }

    const rawItems = (await allRes.json()) as readonly GitHubCommitItem[];
    if (!Array.isArray(rawItems) || rawItems.length === 0) return [];

    const readmeTouchingShas = new Set<string>();
    if (readmeRes && readmeRes.ok) {
        const readmeItems = (await readmeRes.json()) as readonly GitHubCommitItem[];
        if (Array.isArray(readmeItems)) {
            for (const item of readmeItems) {
                if (item.sha) readmeTouchingShas.add(item.sha.trim());
            }
        }
    }

    // 2. Only inspect commits that touched README.md and don't already look README-only by title,
    // capped to avoid burning through GitHub's 60 req/hr unauthenticated rate limit.
    const readmeOnlyShas = new Set<string>();
    const shasToInspect: string[] = [];
    for (const item of rawItems) {
        const sha = item.sha?.trim() ?? "";
        if (!sha || !readmeTouchingShas.has(sha)) continue;
        const parsed = parseGitHubCommit(item);
        if (parsed && isReadmeOnlyTitle(parsed.title)) {
            readmeOnlyShas.add(sha);
            continue;
        }
        shasToInspect.push(sha);
        if (shasToInspect.length >= MAX_README_INSPECTIONS) break;
    }

    for (let i = 0; i < shasToInspect.length; i += 4) {
        const batch = shasToInspect.slice(i, i + 4);
        await Promise.all(
            batch.map(async sha => {
                if (await commitIsReadmeOnly(sha)) {
                    readmeOnlyShas.add(sha);
                }
            })
        );
    }

    const filtered: ChangelogCommit[] = [];
    for (const item of rawItems) {
        const sha = item.sha?.trim() ?? "";
        if (sha && readmeOnlyShas.has(sha)) continue;

        const parsed = parseGitHubCommit(item);
        if (!parsed) continue;
        if (isReadmeOnlyTitle(parsed.title)) continue;

        filtered.push(parsed);
    }

    return filtered;
};

export const registerIpcBridge = ({ paths, store, runtime, patches, themes, overlayThemes }: IpcServices): void => {
    const locations: Readonly<Record<ModLocation, string>> = { data: paths.data, customCss: paths.customCss, themes: paths.themes };
    const rendererSource = readFileSync(paths.renderer, "utf8");
    const versionFile = join(paths.data, ".installed-commit");
    const availableFile = join(paths.data, ".available-commit");
    const lastCheckFile = join(paths.data, ".last-update-check");
    const pendingChangelogFile = join(paths.data, ".pending-changelog.json");
    const cachedChangelogFile = join(paths.data, "changelog.json");

    const readChangelogFile = (filePath: string, requireCurrentVersion = false, expectedSha?: string): PendingChangelog | null => {
        if (!existsSync(filePath)) return null;
        try {
            const raw = readFileSync(filePath, "utf8");
            const parsed = JSON.parse(raw) as CachedChangelogFile;
            if (requireCurrentVersion && parsed.version !== CHANGELOG_CACHE_VERSION) return null;
            if (expectedSha && parsed.sha !== expectedSha) return null;
            return Array.isArray(parsed.commits) && parsed.commits.length > 0 ? { commits: parsed.commits } : null;
        } catch {
            return null;
        }
    };

    const broadcastUpdateAvailable = (available: boolean): void => {
        for (const win of BrowserWindow.getAllWindows()) {
            if (!win.isDestroyed()) {
                win.webContents.send(IpcChannel.UpdateAvailableChanged, available);
            }
        }
    };

    const readUpdateAvailable = (): boolean => {
        if (!existsSync(availableFile)) return false;
        const availableSha = readFileSync(availableFile, "utf8").trim();
        const installedSha = existsSync(versionFile) ? readFileSync(versionFile, "utf8").trim() : "";
        if (availableSha && availableSha !== installedSha) return true;
        try {
            unlinkSync(availableFile);
        } catch {}
        return false;
    };

    let pendingUpdateCheck: Promise<{ status: "up-to-date" | "available"; latestSha: string }> | null = null;

    const runCheckForUpdates = async (): Promise<{ status: "up-to-date" | "available"; latestSha: string }> => {
        const latestSha = await fetchLatestMainSha();

        mkdirSync(paths.data, { recursive: true });
        writeFileSync(lastCheckFile, String(Date.now()), "utf8");

        const wasAvailable = readUpdateAvailable();
        const installedSha = existsSync(versionFile) ? readFileSync(versionFile, "utf8").trim() : "";

        if (installedSha && installedSha === latestSha) {
            if (existsSync(availableFile)) {
                try {
                    unlinkSync(availableFile);
                } catch {}
            }
            if (wasAvailable) broadcastUpdateAvailable(false);
            return { status: "up-to-date", latestSha };
        }

        if (installedSha) {
            const hasCodeChanges = await hasCodeChangesBetween(installedSha, latestSha);
            if (!hasCodeChanges) {
                writeFileSync(versionFile, latestSha, "utf8");
                if (existsSync(availableFile)) {
                    try {
                        unlinkSync(availableFile);
                    } catch {}
                }
                if (wasAvailable) broadcastUpdateAvailable(false);
                return { status: "up-to-date", latestSha };
            }
        }

        writeFileSync(availableFile, latestSha, "utf8");
        if (!wasAvailable) broadcastUpdateAvailable(true);
        return { status: "available", latestSha };
    };

    const checkForUpdates = (): Promise<{ status: "up-to-date" | "available"; latestSha: string }> => {
        if (!pendingUpdateCheck) {
            pendingUpdateCheck = runCheckForUpdates().finally(() => {
                pendingUpdateCheck = null;
            });
        }
        return pendingUpdateCheck;
    };

    const runScheduledUpdateCheck = async (cooldownMs = UPDATE_CHECK_INTERVAL_MS): Promise<void> => {
        try {
            if (existsSync(lastCheckFile)) {
                const lastCheck = Number(readFileSync(lastCheckFile, "utf8").trim());
                if (Number.isFinite(lastCheck) && Date.now() - lastCheck < cooldownMs) {
                    return;
                }
            }
            await checkForUpdates();
        } catch {}
    };

    const startupCheckTimer = setTimeout(() => {
        void runScheduledUpdateCheck();
    }, 10_000);
    startupCheckTimer.unref?.();

    const periodicCheckTimer = setInterval(() => {
        void checkForUpdates().catch(() => {});
    }, UPDATE_CHECK_INTERVAL_MS);
    periodicCheckTimer.unref?.();

    ipcMain.on(IpcChannel.RendererSource, event => {
        event.returnValue = rendererSource;
    });

    ipcMain.on(IpcChannel.NativePlugins, event => {
        event.returnValue = runtime.pluginNames;
    });

    ipcMain.on(IpcChannel.SettingsGet, event => {
        event.returnValue = store.current;
    });

    ipcMain.on(IpcChannel.UpdateAvailableGet, event => {
        event.returnValue = readUpdateAvailable();
    });

    ipcMain.handle(IpcChannel.GetPendingChangelog, (): PendingChangelog | null => readChangelogFile(pendingChangelogFile));

    ipcMain.handle(IpcChannel.DismissPendingChangelog, (): void => {
        try {
            if (existsSync(pendingChangelogFile)) unlinkSync(pendingChangelogFile);
        } catch {}
    });

    ipcMain.handle(IpcChannel.GetChangelog, async (): Promise<PendingChangelog | null> => {
        const installedSha = existsSync(versionFile) ? readFileSync(versionFile, "utf8").trim() : "";
        const cached = readChangelogFile(cachedChangelogFile, true, installedSha || undefined);
        if (cached) return cached;

        const latestSha = await fetchLatestMainSha();
        const commits = await fetchAllCommitsUpTo(latestSha);
        if (commits.length === 0) return null;

        mkdirSync(paths.data, { recursive: true });
        const payload: CachedChangelogFile = { version: CHANGELOG_CACHE_VERSION, sha: installedSha || latestSha, commits };
        writeFileSync(cachedChangelogFile, JSON.stringify(payload), "utf8");
        return { commits };
    });

    ipcMain.handle(IpcChannel.SettingsSet, (_event, plugin: string, settings: PluginSettings) => store.update(plugin, settings));

    ipcMain.handle(IpcChannel.SettingsExport, async (event, localState?: Readonly<Record<string, string>>): Promise<boolean> => {
        const win = BrowserWindow.fromWebContents(event.sender);
        const dateStamp = new Date().toISOString().slice(0, 10);
        const dialogOptions = {
            title: "Export Mepluh Settings Backup",
            defaultPath: `mepluh-backup-${dateStamp}.json`,
            filters: [{ name: "Mepluh Backup (JSON)", extensions: ["json"] }]
        };
        const result = win ? await dialog.showSaveDialog(win, dialogOptions) : await dialog.showSaveDialog(dialogOptions);
        if (result.canceled || !result.filePath) return false;

        const customCss = existsSync(paths.customCss) ? readFileSync(paths.customCss, "utf8") : "";
        const localThemes: Record<string, string> = {};
        if (existsSync(paths.themes)) {
            for (const entry of readdirSync(paths.themes, { withFileTypes: true })) {
                if (!entry.isFile() || !entry.name.toLowerCase().endsWith(".css")) continue;
                try {
                    localThemes[entry.name] = readFileSync(join(paths.themes, entry.name), "utf8");
                } catch {}
            }
        }

        const sanitizedLocalStorage: Record<string, string> = {};
        if (localState && typeof localState === "object") {
            for (const [key, value] of Object.entries(localState)) {
                if (key.startsWith("mepluh-") && typeof value === "string") {
                    sanitizedLocalStorage[key] = value;
                }
            }
        }

        const payload = {
            version: 2,
            exportedAt: new Date().toISOString(),
            settings: store.current,
            customCss,
            localThemes,
            localStorage: sanitizedLocalStorage
        };
        writeFileSync(result.filePath, JSON.stringify(payload, null, 2), "utf8");
        return true;
    });

    ipcMain.handle(
        IpcChannel.SettingsImport,
        async (event): Promise<{ readonly imported: boolean; readonly localStorage?: Readonly<Record<string, string>> }> => {
            const win = BrowserWindow.fromWebContents(event.sender);
            const dialogOptions = {
                title: "Import Mepluh Settings Backup",
                properties: ["openFile" as const],
                filters: [{ name: "Mepluh Backup (JSON)", extensions: ["json"] }]
            };
            const result = win ? await dialog.showOpenDialog(win, dialogOptions) : await dialog.showOpenDialog(dialogOptions);
            if (result.canceled || !result.filePaths[0]) return { imported: false };

            const raw = readFileSync(result.filePaths[0], "utf8");
            const parsed = JSON.parse(raw) as {
                readonly settings?: Partial<typeof store.current>;
                readonly customCss?: unknown;
                readonly localThemes?: unknown;
                readonly localStorage?: unknown;
            };
            const isRecord = (value: unknown): value is Record<string, unknown> =>
                typeof value === "object" && value !== null && !Array.isArray(value);
            if (
                !isRecord(parsed) ||
                (!isRecord(parsed.settings) && typeof parsed.customCss !== "string" && !isRecord(parsed.localThemes) && !isRecord(parsed.localStorage))
            ) {
                throw new Error("Invalid Mepluh backup file.");
            }

            if (isRecord(parsed.settings)) {
                store.replaceAll(parsed.settings as Partial<typeof store.current>);
            }
            if (typeof parsed.customCss === "string") {
                mkdirSync(paths.data, { recursive: true });
                writeFileSync(paths.customCss, parsed.customCss, "utf8");
                runtime.broadcast("CustomCSS", "updated", parsed.customCss);
            }
            if (isRecord(parsed.localThemes)) {
                mkdirSync(paths.themes, { recursive: true });
                for (const [rawName, css] of Object.entries(parsed.localThemes)) {
                    const safeName = basename(rawName);
                    if (
                        !safeName ||
                        safeName !== rawName ||
                        rawName.includes("..") ||
                        rawName.includes("/") ||
                        rawName.includes("\\") ||
                        rawName.includes(":") ||
                        !safeName.toLowerCase().endsWith(".css") ||
                        typeof css !== "string"
                    ) {
                        continue;
                    }
                    writeFileSync(join(paths.themes, safeName), css, "utf8");
                }
            }

            const restoredLocalStorage: Record<string, string> = {};
            if (isRecord(parsed.localStorage)) {
                for (const [key, value] of Object.entries(parsed.localStorage)) {
                    if (key.startsWith("mepluh-") && typeof value === "string") {
                        restoredLocalStorage[key] = value;
                    }
                }
            }

            runtime.broadcastCore(IpcChannel.ThemesChanged);
            return { imported: true, localStorage: restoredLocalStorage };
        }
    );

    ipcMain.handle(IpcChannel.Relaunch, () => {
        app.relaunch();
        app.exit(0);
    });

    ipcMain.handle(IpcChannel.UpdateCheck, async (): Promise<void> => {
        await runScheduledUpdateCheck(TAB_UPDATE_CHECK_COOLDOWN_MS);
    });

    ipcMain.handle(IpcChannel.UpdateMepluh, async (_event, install = false): Promise<UpdateResult> => {
        const { status, latestSha } = await checkForUpdates();
        if (status === "up-to-date") return "up-to-date";
        if (!install) return "available";

        const commits = await fetchAllCommitsUpTo(latestSha);
        if (commits.length > 0) {
            mkdirSync(paths.data, { recursive: true });
            const serialized = JSON.stringify({ version: CHANGELOG_CACHE_VERSION, sha: latestSha, commits } satisfies CachedChangelogFile);
            writeFileSync(pendingChangelogFile, serialized, "utf8");
            writeFileSync(cachedChangelogFile, serialized, "utf8");
        }

        const medalExe = process.execPath;
        const squirrelUpdater = join(medalExe, "..", "..", "Update.exe");
        const updaterScript = join(tmpdir(), "mepluh-updater.ps1");
        const scriptContent = [
            `$ErrorActionPreference = "Stop"`,
            `Set-Location -LiteralPath $env:TEMP`,
            `$Host.UI.RawUI.WindowTitle = "Mepluh Updater"`,
            `$repoZipUrl = '${escapePsSingleQuoted(REPO_ZIP_URL)}'`,
            `$dataDir = '${escapePsSingleQuoted(paths.data)}'`,
            `$versionFile = '${escapePsSingleQuoted(versionFile)}'`,
            `$availableFile = '${escapePsSingleQuoted(availableFile)}'`,
            `$latestSha = '${escapePsSingleQuoted(latestSha)}'`,
            `$squirrelUpdater = '${escapePsSingleQuoted(squirrelUpdater)}'`,
            `$medalExe = '${escapePsSingleQuoted(medalExe)}'`,
            `$failed = $false`,
            `try {`,
            `    Write-Host "Waiting for Medal to close..." -ForegroundColor Cyan`,
            `    Start-Sleep -Seconds 2`,
            `    Stop-Process -Name "Medal" -Force -ErrorAction SilentlyContinue`,
            `    Start-Sleep -Seconds 1`,
            `    $env:Path += ";$env:USERPROFILE\\.bun\\bin"`,
            `    if (-not (Get-Command bun -ErrorAction SilentlyContinue)) {`,
            `        Write-Host "Installing Bun..." -ForegroundColor Cyan`,
            `        $bunInstall = Join-Path $env:TEMP "bun-install.ps1"`,
            `        Invoke-WebRequest -Uri "https://bun.sh/install.ps1" -OutFile $bunInstall`,
            `        & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $bunInstall`,
            `        Remove-Item -LiteralPath $bunInstall -Force -ErrorAction SilentlyContinue`,
            `        $env:Path += ";$env:USERPROFILE\\.bun\\bin"`,
            `    }`,
            `    $dir = Join-Path $env:USERPROFILE "mepluh"`,
            `    $zip = Join-Path $env:TEMP "mepluh.zip"`,
            `    $extractTemp = Join-Path $env:TEMP "mepluh-extract"`,
            `    Write-Host "Downloading latest Mepluh update..." -ForegroundColor Cyan`,
            `    Invoke-WebRequest -Uri $repoZipUrl -OutFile $zip`,
            `    Remove-Item -LiteralPath $extractTemp -Recurse -Force -ErrorAction SilentlyContinue`,
            `    Expand-Archive -Path $zip -DestinationPath $extractTemp -Force`,
            `    New-Item -ItemType Directory -Path $dir -Force | Out-Null`,
            `    foreach ($stale in @("src", "scripts", "assets", "dist")) {`,
            `        $stalePath = Join-Path $dir $stale`,
            `        if (Test-Path -LiteralPath $stalePath) {`,
            `            Remove-Item -LiteralPath $stalePath -Recurse -Force`,
            `        }`,
            `    }`,
            `    Copy-Item -Path (Join-Path $extractTemp "mepluh-main\\*") -Destination $dir -Recurse -Force`,
            `    Remove-Item -LiteralPath $zip -Force -ErrorAction SilentlyContinue`,
            `    Remove-Item -LiteralPath $extractTemp -Recurse -Force -ErrorAction SilentlyContinue`,
            `    Set-Location -LiteralPath $dir`,
            `    Write-Host "Installing dependencies and patching Medal..." -ForegroundColor Cyan`,
            `    & bun install --no-progress`,
            `    if ($LASTEXITCODE -ne 0) { throw "bun install failed with exit code $LASTEXITCODE" }`,
            `    & bun run inject`,
            `    if ($LASTEXITCODE -ne 0) { throw "bun run inject failed with exit code $LASTEXITCODE" }`,
            `    New-Item -ItemType Directory -Path $dataDir -Force | Out-Null`,
            `    Set-Content -LiteralPath $versionFile -Value $latestSha -NoNewline`,
            `    Remove-Item -LiteralPath $availableFile -Force -ErrorAction SilentlyContinue`,
            `    Write-Host "Update complete! Relaunching Medal..." -ForegroundColor Green`,
            `    $launchCmd = if (Test-Path -LiteralPath $squirrelUpdater) {`,
            `        '"' + $squirrelUpdater + '" --processStart Medal.exe'`,
            `    } else {`,
            `        '"' + $medalExe + '"'`,
            `    }`,
            `    Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $launchCmd } | Out-Null`,
            `    Start-Sleep -Seconds 1`,
            `} catch {`,
            `    $failed = $true`,
            `    Write-Host ""`,
            `    Write-Host "Mepluh update failed: $($_.Exception.Message)" -ForegroundColor Red`,
            `    Read-Host "Press Enter to close"`,
            `} finally {`,
            `    Remove-Item -LiteralPath $PSCommandPath -Force -ErrorAction SilentlyContinue`,
            `}`,
            `if ($failed) { exit 1 } else { exit 0 }`
        ].join("\r\n");

        writeFileSync(updaterScript, scriptContent, "utf8");

        const child = spawn(
            "cmd.exe",
            ["/c", "start", '"Mepluh Updater"', "powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", `"${updaterScript}"`],
            { cwd: tmpdir(), detached: true, stdio: "ignore", windowsVerbatimArguments: true }
        );
        child.unref();

        setTimeout(() => app.exit(0), 300);
        return "updating";
    });

    ipcMain.handle(IpcChannel.OpenPath, async (_event, location: ModLocation) => {
        const failure = await shell.openPath(locations[location]);
        if (failure) throw new Error(failure);
    });

    ipcMain.handle(IpcChannel.PatchReport, () => patches.report);

    let monaco: Promise<MonacoAssets> | undefined;
    const readMonaco = (file: string): Promise<string> => readFile(join(paths.monaco, file), "utf8");
    ipcMain.handle(IpcChannel.MonacoAssets, () =>
        (monaco ??= Promise.all(["monaco.js", "monaco.css", "editor.worker.js", "css.worker.js"].map(readMonaco)).then(([script = "", css = "", editor = "", cssWorker = ""]) => ({
            script,
            css,
            workers: { editor, css: cssWorker }
        })))
    );

    ipcMain.handle(IpcChannel.ThemesList, () => themes.list());
    ipcMain.handle(IpcChannel.ThemesRead, (_event, id: string) => themes.read(id));
    ipcMain.handle(IpcChannel.ThemesFetch, (_event, link: string) => themes.fetchOnline(link));
    ipcMain.handle(IpcChannel.ThemesSet, (_event, settings: ThemeSettings) => store.updateThemes(settings));
    ipcMain.handle(IpcChannel.ThemesOverlayCss, (_event, css: string) => overlayThemes.updateCss(typeof css === "string" ? css : ""));
    ipcMain.handle(IpcChannel.WindowSetMaterial, (event, material: WindowBackdropMaterial) => {
        const win = BrowserWindow.fromWebContents(event.sender);
        if (!win || win.isDestroyed()) return;
        const allowed = new Set<WindowBackdropMaterial>(["none", "acrylic", "mica", "tabbed"]);
        const next: WindowBackdropMaterial = allowed.has(material) ? material : "none";
        win.setBackgroundMaterial("none");
        if (next !== "none") {
            win.setBackgroundColor("#00000000");
            win.setBackgroundMaterial(next);
        }
    });

    ipcMain.handle(IpcChannel.ClipsSearchGames, (_event, query: string, authHeader?: string) => searchGameCategories(query, authHeader));
    ipcMain.handle(IpcChannel.ClipsMoveFile, (_event, input: ClipMoveInput) =>
        moveClipFile(input, Boolean(store.current.plugins.KeepEditsInGameFolder?.enabled))
    );
    ipcMain.handle(IpcChannel.ClipsCopyFile, (_event, rawPath: string) =>
        new Promise<boolean>((resolve, reject) => {
            const filePath = typeof rawPath === "string" ? rawPath.trim() : "";
            if (!filePath || !existsSync(filePath)) {
                reject(new Error(`File not found: ${filePath}`));
                return;
            }
            const ps = spawn(
                "powershell.exe",
                ["-NoProfile", "-NonInteractive", "-Sta", "-Command", "Set-Clipboard -LiteralPath $env:MEPLUH_CLIP_PATH"],
                { windowsHide: true, stdio: "ignore", env: { ...process.env, MEPLUH_CLIP_PATH: filePath } }
            );
            ps.once("error", reject);
            ps.once("exit", code => {
                if (code === 0) resolve(true);
                else reject(new Error(`Set-Clipboard failed with code ${code ?? "unknown"}`));
            });
        })
    );

    ipcMain.handle(IpcChannel.PluginInvoke, (_event, plugin: string, handler: string, args: readonly unknown[]) => runtime.invoke(plugin, handler, args));
};