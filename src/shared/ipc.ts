import type { PatchReport } from "./patchReport";
import type { PluginSettings, SettingsSnapshot } from "./settings";
import type { ThemeMeta, ThemeSettings } from "./themes";

export const IpcChannel = {
    RendererSource: "mepluh:renderer-source",
    NativePlugins: "mepluh:native-plugins",
    SettingsGet: "mepluh:settings:get",
    SettingsSet: "mepluh:settings:set",
    SettingsExport: "mepluh:settings:export",
    SettingsImport: "mepluh:settings:import",
    Relaunch: "mepluh:relaunch",
    UpdateMepluh: "mepluh:update-mepluh",
    UpdateCheck: "mepluh:update-check",
    UpdateAvailableGet: "mepluh:update-available:get",
    UpdateAvailableChanged: "mepluh:update-available:changed",
    GetPendingChangelog: "mepluh:changelog:get",
    DismissPendingChangelog: "mepluh:changelog:dismiss",
    GetChangelog: "mepluh:changelog:cached",
    OpenPath: "mepluh:open-path",
    PatchReport: "mepluh:patch-report",
    MonacoAssets: "mepluh:monaco-assets",
    ThemesList: "mepluh:themes:list",
    ThemesRead: "mepluh:themes:read",
    ThemesFetch: "mepluh:themes:fetch",
    ThemesSet: "mepluh:themes:set",
    ThemesChanged: "mepluh:themes:changed",
    ThemesOverlayCss: "mepluh:themes:overlay-css",
    WindowSetMaterial: "mepluh:window:set-material",
    ClipsSearchGames: "mepluh:clips:search-games",
    ClipsMoveFile: "mepluh:clips:move-file",
    ClipsCopyFile: "mepluh:clips:copy-file",
    PluginInvoke: "mepluh:plugin:invoke",
    PluginEvent: "mepluh:plugin:event"
} as const;

export type UpdateResult = "up-to-date" | "available" | "updating";

export interface ChangelogCommit {
    readonly title: string;
    readonly body: string;
    readonly date: string;
}

export interface PendingChangelog {
    readonly commits: readonly ChangelogCommit[];
}

export interface MonacoAssets {
    readonly script: string;
    readonly css: string;
    readonly workers: Readonly<Record<"editor" | "css", string>>;
}

export interface MonacoStyles {
    readonly css: string;
    readonly workers: MonacoAssets["workers"];
}

export type ModLocation = "data" | "customCss" | "themes";

export interface ThemesNative {
    list(): Promise<readonly ThemeMeta[]>;
    read(id: string): Promise<string>;
    fetchOnline(link: string): Promise<string>;
    setSettings(settings: ThemeSettings): Promise<void>;
    onChanged(listener: () => void): () => void;
    syncOverlayCss(css: string): Promise<void>;
}

export interface GameCategoryOption {
    readonly categoryId: string;
    readonly categoryName: string;
    readonly thumbnail?: string;
}

export interface ClipMoveInput {
    readonly localContentId: string;
    readonly filePath: string;
    readonly gameName: string;
}

export interface ClipMoveResult {
    readonly localContentId: string;
    readonly oldPath: string;
    readonly newPath: string;
    readonly moved: boolean;
}

export interface ClipsNative {
    searchGames(query: string, authHeader?: string): Promise<readonly GameCategoryOption[]>;
    moveClipFile(input: ClipMoveInput): Promise<ClipMoveResult>;
    copyFile(filePath: string): Promise<boolean>;
}

export type PluginEventListener = (event: string, payload: unknown) => void;

export type WindowBackdropMaterial = "none" | "acrylic" | "mica" | "tabbed";

export interface MepluhNative {
    readonly nativePlugins: readonly string[];
    readonly settings: {
        get(): SettingsSnapshot;
        set(plugin: string, settings: PluginSettings): Promise<void>;
        exportBackup(localState?: Readonly<Record<string, string>>): Promise<boolean>;
        importBackup(): Promise<{ readonly imported: boolean; readonly localStorage?: Readonly<Record<string, string>> }>;
    };
    relaunch(): Promise<void>;
    updateMepluh(install?: boolean): Promise<UpdateResult>;
    checkForUpdates(): Promise<void>;
    isUpdateAvailable(): boolean;
    onUpdateAvailableChanged(listener: (available: boolean) => void): () => void;
    getPendingChangelog(): Promise<PendingChangelog | null>;
    dismissPendingChangelog(): Promise<void>;
    getChangelog(): Promise<PendingChangelog | null>;
    openPath(location: ModLocation): Promise<void>;
    patchReport(): Promise<PatchReport>;
    loadMonaco(): Promise<MonacoStyles>;
    readonly themes: ThemesNative;
    readonly clips: ClipsNative;
    setWindowMaterial(material: WindowBackdropMaterial): Promise<void>;
    invoke(plugin: string, handler: string, args: readonly unknown[]): Promise<unknown>;
    subscribe(plugin: string, listener: PluginEventListener): () => void;
}