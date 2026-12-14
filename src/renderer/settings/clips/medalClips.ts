import { importExport } from "../../medal/chunks";
import type { Source } from "../../medal/components";

const SCREEN_RECORDING_CATEGORY_IDS = ["4533", "1b7CpvXVSuB"] as const;
const PAGE_SIZE = 500;

export const changeGameSource: Source = ["renderer-audio-streams", "m"];

type MedalChangeGameFn = (localContentId: string, categoryId: string) => Promise<boolean>;

let cachedChangeGame: Promise<MedalChangeGameFn | null> | undefined;

const getMedalChangeGame = (): Promise<MedalChangeGameFn | null> =>
    (cachedChangeGame ??= importExport(changeGameSource[0], changeGameSource[1])
        .then(fn => (typeof fn === "function" ? (fn as MedalChangeGameFn) : null))
        .catch(() => null));

interface RawMedalContent {
    readonly local_content_id: string;
    readonly remote_content_id?: string | null;
    readonly category_id: string;
    readonly created_at: number;
    readonly video_path: string | null;
    readonly image_path: string | null;
    readonly thumbnail_path: string | null;
    readonly metadata?: string | Record<string, unknown>;
}

interface MedalContentsResponse {
    readonly contents?: readonly RawMedalContent[];
}

interface MedalIpcBridge {
    getContents(query: {
        readonly sortOrder?: "newest" | "oldest";
        readonly categoryId?: readonly string[] | string;
        readonly localContentId?: string;
        readonly hasLocalContent?: boolean;
        readonly offset?: number;
        readonly limit?: number;
    }): Promise<MedalContentsResponse>;
    updateContent(
        where: { readonly local_content_id: string },
        patch: {
            readonly category_id?: string;
            readonly video_path?: string;
            readonly image_path?: string;
            readonly metadata?: Record<string, unknown>;
        }
    ): Promise<{ readonly changes?: number }>;
    kvGet?: (key: string, fallback?: unknown) => Promise<{ readonly userId?: unknown } | null>;
    auth?: {
        getKey?: (userId: string) => Promise<string | null>;
    };
    emitEvent?: (event: string, ...args: readonly unknown[]) => void;
}

export interface ScreenRecordingClip {
    readonly localContentId: string;
    readonly remoteContentId: string | null;
    readonly categoryId: string;
    readonly createdAtMs: number;
    readonly filePath: string;
    readonly fileName: string;
    readonly folderName: string;
    readonly isVideo: boolean;
    readonly thumbnailPath: string | null;
    readonly title: string;
    readonly metadata: Record<string, unknown>;
}

const getMedalIpc = (): MedalIpcBridge => {
    const ipc = (window as unknown as { MedalIPC?: MedalIpcBridge }).MedalIPC;
    if (!ipc?.getContents || !ipc?.updateContent) {
        throw new Error("MedalIPC is not available in this window.");
    }
    return ipc;
};

const parseMetadata = (raw: RawMedalContent["metadata"]): Record<string, unknown> => {
    if (!raw) return {};
    if (typeof raw === "object") return raw;
    try {
        const parsed = JSON.parse(raw) as unknown;
        return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
    } catch {
        return {};
    }
};

const pathBaseName = (fullPath: string): string => {
    const normalized = fullPath.replace(/\\/g, "/");
    const lastSlash = normalized.lastIndexOf("/");
    return lastSlash >= 0 ? normalized.slice(lastSlash + 1) : normalized;
};

const pathParentName = (fullPath: string): string => {
    const normalized = fullPath.replace(/\\/g, "/");
    const lastSlash = normalized.lastIndexOf("/");
    if (lastSlash <= 0) return "";
    const parent = normalized.slice(0, lastSlash);
    const parentSlash = parent.lastIndexOf("/");
    return parentSlash >= 0 ? parent.slice(parentSlash + 1) : parent;
};

const toCreatedAtMs = (createdAt: number): number => (createdAt < 1e12 ? createdAt * 1000 : createdAt);

export const toFileUrl = (filePath: string): string => `file:///${filePath.replace(/\\/g, "/").replace(/^\/+/, "")}`;

export const loadScreenRecordingClips = async (): Promise<readonly ScreenRecordingClip[]> => {
    const ipc = getMedalIpc();
    const collected: ScreenRecordingClip[] = [];
    let offset = 0;

    while (true) {
        const response = await ipc.getContents({
            sortOrder: "newest",
            categoryId: SCREEN_RECORDING_CATEGORY_IDS,
            hasLocalContent: true,
            offset,
            limit: PAGE_SIZE
        });
        const batch = response?.contents ?? [];
        for (const item of batch) {
            const filePath = item.video_path || item.image_path;
            if (!filePath || !item.local_content_id) continue;

            const metadata = parseMetadata(item.metadata);
            const fileName = pathBaseName(filePath);
            const rawTitle = typeof metadata.title === "string" && metadata.title.trim() ? metadata.title.trim() : fileName;

            collected.push({
                localContentId: item.local_content_id,
                remoteContentId: item.remote_content_id ?? null,
                categoryId: String(item.category_id),
                createdAtMs: toCreatedAtMs(Number(item.created_at) || Date.now()),
                filePath,
                fileName,
                folderName: pathParentName(filePath),
                isVideo: Boolean(item.video_path),
                thumbnailPath: item.thumbnail_path ?? null,
                title: rawTitle,
                metadata
            });
        }

        if (batch.length < PAGE_SIZE) break;
        offset += PAGE_SIZE;
    }

    return collected;
};

export const updateClipCategoryInMedal = async (
    clip: ScreenRecordingClip,
    targetCategoryId: string,
    targetGameName: string,
    newFilePath: string
): Promise<void> => {
    const ipc = getMedalIpc();
    let baseMetadata = clip.metadata;

    // For uploaded/saved_draft clips, use Medal's own change-game function (Ai) so Medal's
    // backend updates categoryId and future cloud syncs won't revert it to Screen Recording.
    if (clip.remoteContentId) {
        const changeGame = await getMedalChangeGame();
        if (changeGame) {
            const ok = await changeGame(clip.localContentId, targetCategoryId);
            if (!ok) {
                throw new Error("Medal's server rejected updating the game for this clip.");
            }
            const refreshed = await ipc.getContents({ localContentId: clip.localContentId, limit: 1 });
            if (refreshed?.contents?.[0]?.metadata) {
                baseMetadata = parseMetadata(refreshed.contents[0].metadata);
            }
        }
    }

    const existingRemote =
        baseMetadata.remoteContent && typeof baseMetadata.remoteContent === "object"
            ? (baseMetadata.remoteContent as Record<string, unknown>)
            : {};
    const existingCategory =
        existingRemote.category && typeof existingRemote.category === "object"
            ? (existingRemote.category as Record<string, unknown>)
            : {};

    const nextMetadata: Record<string, unknown> = {
        ...baseMetadata,
        ...(clip.remoteContentId ? { remoteSyncedAt: Date.now() } : {}),
        remoteContent: {
            ...existingRemote,
            categoryId: targetCategoryId,
            category: {
                ...existingCategory,
                categoryId: targetCategoryId,
                categoryName: targetGameName,
                isGame: true
            }
        }
    };

    await ipc.updateContent(
        { local_content_id: clip.localContentId },
        {
            category_id: targetCategoryId,
            ...(clip.isVideo ? { video_path: newFilePath } : { image_path: newFilePath }),
            metadata: nextMetadata
        }
    );
};

export const repairGameCounts = async (): Promise<number> => {
    const ipc = getMedalIpc();
    const changeGame = await getMedalChangeGame();
    let offset = 0;
    let repaired = 0;
    const screenRecordingSet = new Set<string>(SCREEN_RECORDING_CATEGORY_IDS);

    while (true) {
        const response = await ipc.getContents({
            sortOrder: "newest",
            offset,
            limit: PAGE_SIZE
        });
        const batch = response?.contents ?? [];

        for (const item of batch) {
            const categoryId = String(item.category_id ?? "").trim();
            if (!categoryId || screenRecordingSet.has(categoryId) || !item.local_content_id) continue;

            let metadata = parseMetadata(item.metadata);
            let existingRemote =
                metadata.remoteContent && typeof metadata.remoteContent === "object"
                    ? (metadata.remoteContent as Record<string, unknown>)
                    : {};
            let existingCategory =
                existingRemote.category && typeof existingRemote.category === "object"
                    ? (existingRemote.category as Record<string, unknown>)
                    : {};

            const hasRemoteObj = Boolean(metadata.remoteContent && typeof metadata.remoteContent === "object");
            const needsRemoteSync =
                Boolean(item.remote_content_id) &&
                String(existingRemote.categoryId ?? "") !== categoryId;
            const needsLocalFlag =
                hasRemoteObj &&
                existingCategory.isGame !== true &&
                existingCategory.isGame !== 1;

            if (!needsRemoteSync && !needsLocalFlag) continue;

            if (needsRemoteSync && changeGame) {
                await changeGame(item.local_content_id, categoryId);
                const refreshed = await ipc.getContents({ localContentId: item.local_content_id, limit: 1 });
                if (refreshed?.contents?.[0]?.metadata) {
                    metadata = parseMetadata(refreshed.contents[0].metadata);
                    existingRemote =
                        metadata.remoteContent && typeof metadata.remoteContent === "object"
                            ? (metadata.remoteContent as Record<string, unknown>)
                            : {};
                    existingCategory =
                        existingRemote.category && typeof existingRemote.category === "object"
                            ? (existingRemote.category as Record<string, unknown>)
                            : {};
                }
            }

            const nextMetadata: Record<string, unknown> = {
                ...metadata,
                ...(item.remote_content_id ? { remoteSyncedAt: Date.now() } : {}),
                remoteContent: {
                    ...existingRemote,
                    categoryId,
                    category: {
                        ...existingCategory,
                        categoryId,
                        isGame: true
                    }
                }
            };

            await ipc.updateContent({ local_content_id: item.local_content_id }, { metadata: nextMetadata });
            repaired++;
        }

        if (batch.length < PAGE_SIZE) break;
        offset += PAGE_SIZE;
    }

    if (repaired > 0) notifyClipsChanged();
    return repaired;
};

export const notifyClipsChanged = (): void => {
    try {
        const ipc = getMedalIpc();
        ipc.emitEvent?.("contentChanged");
        ipc.emitEvent?.("contentCountsChanged");
    } catch {
        // Non-fatal
    }
};

export const getMedalAuthHeader = async (): Promise<string | undefined> => {
    try {
        const ipc = getMedalIpc();
        const user = await ipc.kvGet?.("User", null);
        const userId = user?.userId != null ? String(user.userId).trim() : "";
        if (!userId) return undefined;
        const key = await ipc.auth?.getKey?.(userId);
        return key ? `${userId},${key}` : undefined;
    } catch {
        return undefined;
    }
};
