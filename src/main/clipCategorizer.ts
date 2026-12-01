import { net } from "electron";
import { existsSync } from "node:fs";
import { copyFile, mkdir, rename, stat, unlink, utimes } from "node:fs/promises";
import { basename, dirname, extname, join, resolve } from "node:path";
import type { ClipMoveInput, ClipMoveResult, GameCategoryOption } from "@shared/ipc";

const SCREEN_RECORDING_DIRS = new Set(["screen recording", "screen capture", "desktop capture"]);
const SCREEN_RECORDING_IDS = new Set(["4533", "1b7CpvXVSuB"]);
const MEDAL_CATEGORY_SEARCH_URL = "https://api-v2.medal.tv/categories/search";

export const sanitizeGameFolderName = (gameName: string): string =>
    gameName
        .replace(/[<>:"/\\|?*\x00-\x1f]/g, "")
        .replace(/\.+$/, "")
        .trim();

export const buildCategorizedClipFileName = (originalName: string, safeGameName: string): string => {
    const compact = safeGameName.replace(/[^a-zA-Z0-9]/g, "");
    if (!compact) return originalName;
    return originalName.replace(/^MedalTV(?:ScreenRecording|ScreenCapture|DesktopCapture)(?=\d)/i, `MedalTV${compact}`);
};

const uniqueDestination = (directory: string, filename: string, sourcePath: string): string => {
    const initial = join(directory, filename);
    if (resolve(initial).toLowerCase() === resolve(sourcePath).toLowerCase()) return initial;
    if (!existsSync(initial)) return initial;

    const ext = extname(filename);
    const stem = ext ? filename.slice(0, -ext.length) : filename;
    for (let index = 1; index < 10_000; index++) {
        const candidate = join(directory, `${stem} (${index})${ext}`);
        if (resolve(candidate).toLowerCase() === resolve(sourcePath).toLowerCase()) return candidate;
        if (!existsSync(candidate)) return candidate;
    }
    throw new Error(`Could not find an available filename for ${filename}`);
};

const movePreservingTimestamps = async (source: string, destination: string): Promise<void> => {
    const info = await stat(source);
    try {
        await rename(source, destination);
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EXDEV") throw error;
        await copyFile(source, destination);
        await utimes(destination, info.atime, info.mtime);
        await unlink(source);
    }
};

const resolveClipsDirFromEdits = (editsDir: string): string => {
    const parent = dirname(editsDir);
    const siblingClips = join(parent, "Clips");
    return existsSync(siblingClips) ? siblingClips : parent;
};

const resolveTargetDir = (currentDir: string, safeGameName: string, keepEditsInGameFolder: boolean): string => {
    const currentFolder = basename(currentDir).toLowerCase();
    if (SCREEN_RECORDING_DIRS.has(currentFolder)) {
        const parent = dirname(currentDir);
        if (basename(parent).toLowerCase() === "edits") {
            return keepEditsInGameFolder ? join(resolveClipsDirFromEdits(parent), safeGameName) : parent;
        }
        return join(parent, safeGameName);
    }
    if (currentFolder === "edits") {
        return keepEditsInGameFolder ? join(resolveClipsDirFromEdits(currentDir), safeGameName) : currentDir;
    }
    if (currentFolder === safeGameName.toLowerCase()) {
        return currentDir;
    }
    return join(currentDir, safeGameName);
};

export const moveClipFile = async (
    { localContentId, filePath, gameName }: ClipMoveInput,
    keepEditsInGameFolder = false
): Promise<ClipMoveResult> => {
    const safeGameName = sanitizeGameFolderName(gameName);
    if (!safeGameName) throw new Error("Invalid game name");
    if (!filePath || !existsSync(filePath)) throw new Error(`Clip file not found: ${filePath}`);

    const targetDir = resolveTargetDir(dirname(filePath), safeGameName, keepEditsInGameFolder);

    await mkdir(targetDir, { recursive: true });
    const newName = buildCategorizedClipFileName(basename(filePath), safeGameName);
    const destination = uniqueDestination(targetDir, newName, filePath);

    if (resolve(destination).toLowerCase() === resolve(filePath).toLowerCase()) {
        return { localContentId, oldPath: filePath, newPath: filePath, moved: false };
    }

    await movePreservingTimestamps(filePath, destination);
    return { localContentId, oldPath: filePath, newPath: destination, moved: true };
};

interface RawCategoryItem {
    readonly categoryId?: unknown;
    readonly id?: unknown;
    readonly categoryName?: unknown;
    readonly name?: unknown;
    readonly categoryThumbnail?: unknown;
    readonly icon?: unknown;
}

const extractCategoryArray = (payload: unknown): readonly RawCategoryItem[] => {
    if (Array.isArray(payload)) return payload as RawCategoryItem[];
    if (!payload || typeof payload !== "object") return [];
    const record = payload as Record<string, unknown>;
    for (const key of ["categories", "data", "items", "results"]) {
        if (Array.isArray(record[key])) return record[key] as RawCategoryItem[];
    }
    return [];
};

export const searchGameCategories = async (query: string, authHeader?: string): Promise<readonly GameCategoryOption[]> => {
    const trimmed = query.trim();
    if (!trimmed) return [];

    const url = `${MEDAL_CATEGORY_SEARCH_URL}?${new URLSearchParams({
        q: trimmed,
        context: "MAIN_SEARCH",
        limit: "25"
    }).toString()}`;

    const headers: Record<string, string> = {
        Accept: "application/json",
        "User-Agent": "Medal-Core"
    };
    if (authHeader) headers["x-authentication"] = authHeader;

    const response = await net.fetch(url, { headers });
    if (!response.ok) {
        throw new Error(`Game search failed (${response.status})`);
    }

    const items = extractCategoryArray(await response.json());
    const seen = new Set<string>();
    const results: GameCategoryOption[] = [];

    for (const item of items) {
        const categoryId = String(item.categoryId ?? item.id ?? "").trim();
        const categoryName = String(item.categoryName ?? item.name ?? "").trim();
        if (!categoryId || !categoryName || SCREEN_RECORDING_IDS.has(categoryId) || seen.has(categoryId)) continue;
        seen.add(categoryId);
        const thumbnail = typeof item.categoryThumbnail === "string" ? item.categoryThumbnail : typeof item.icon === "string" ? item.icon : undefined;
        results.push({ categoryId, categoryName, ...(thumbnail ? { thumbnail } : {}) });
    }

    return results;
};
