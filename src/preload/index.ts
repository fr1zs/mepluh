import { contextBridge, ipcRenderer, webFrame, type IpcRendererEvent } from "electron";
import {
    IpcChannel,
    type ClipMoveInput,
    type ClipMoveResult,
    type GameCategoryOption,
    type MepluhNative,
    type MonacoAssets,
    type MonacoStyles,
    type PendingChangelog,
    type PluginEventListener,
    type UpdateResult,
    type WindowBackdropMaterial
} from "@shared/ipc";
import type { PatchReport } from "@shared/patchReport";
import type { SettingsSnapshot } from "@shared/settings";
import type { ThemeMeta } from "@shared/themes";
import { isMainWindowUrl } from "@shared/windows";

const subscribe = (plugin: string, listener: PluginEventListener): (() => void) => {
    const forward = (_event: IpcRendererEvent, source: string, name: string, payload: unknown): void => {
        if (source === plugin) listener(name, payload);
    };
    ipcRenderer.on(IpcChannel.PluginEvent, forward);
    return () => ipcRenderer.off(IpcChannel.PluginEvent, forward);
};

let monaco: Promise<MonacoStyles> | undefined;

const loadMonaco = (): Promise<MonacoStyles> =>
    (monaco ??= (ipcRenderer.invoke(IpcChannel.MonacoAssets) as Promise<MonacoAssets>).then(async ({ script, css, workers }) => {
        await webFrame.executeJavaScript(script);
        return { css, workers };
    }));

const native: MepluhNative = {
    nativePlugins: ipcRenderer.sendSync(IpcChannel.NativePlugins) as readonly string[],
    settings: {
        get: () => ipcRenderer.sendSync(IpcChannel.SettingsGet) as SettingsSnapshot,
        set: (plugin, settings) => ipcRenderer.invoke(IpcChannel.SettingsSet, plugin, settings) as Promise<void>,
        exportBackup: localState => ipcRenderer.invoke(IpcChannel.SettingsExport, localState) as Promise<boolean>,
        importBackup: () =>
            ipcRenderer.invoke(IpcChannel.SettingsImport) as Promise<{
                readonly imported: boolean;
                readonly localStorage?: Readonly<Record<string, string>>;
            }>
    },
    relaunch: () => ipcRenderer.invoke(IpcChannel.Relaunch) as Promise<void>,
    updateMepluh: (install = false) => ipcRenderer.invoke(IpcChannel.UpdateMepluh, install) as Promise<UpdateResult>,
    checkForUpdates: () => ipcRenderer.invoke(IpcChannel.UpdateCheck) as Promise<void>,
    isUpdateAvailable: () => Boolean(ipcRenderer.sendSync(IpcChannel.UpdateAvailableGet)),
    onUpdateAvailableChanged: listener => {
        const forward = (_event: IpcRendererEvent, available: unknown): void => listener(Boolean(available));
        ipcRenderer.on(IpcChannel.UpdateAvailableChanged, forward);
        return () => ipcRenderer.off(IpcChannel.UpdateAvailableChanged, forward);
    },
    getPendingChangelog: () => ipcRenderer.invoke(IpcChannel.GetPendingChangelog) as Promise<PendingChangelog | null>,
    dismissPendingChangelog: () => ipcRenderer.invoke(IpcChannel.DismissPendingChangelog) as Promise<void>,
    getChangelog: () => ipcRenderer.invoke(IpcChannel.GetChangelog) as Promise<PendingChangelog | null>,
    openPath: location => ipcRenderer.invoke(IpcChannel.OpenPath, location) as Promise<void>,
    patchReport: () => ipcRenderer.invoke(IpcChannel.PatchReport) as Promise<PatchReport>,
    loadMonaco,
    themes: {
        list: () => ipcRenderer.invoke(IpcChannel.ThemesList) as Promise<readonly ThemeMeta[]>,
        read: id => ipcRenderer.invoke(IpcChannel.ThemesRead, id) as Promise<string>,
        fetchOnline: link => ipcRenderer.invoke(IpcChannel.ThemesFetch, link) as Promise<string>,
        setSettings: settings => ipcRenderer.invoke(IpcChannel.ThemesSet, settings) as Promise<void>,
        onChanged: listener => {
            const forward = (): void => listener();
            ipcRenderer.on(IpcChannel.ThemesChanged, forward);
            return () => ipcRenderer.off(IpcChannel.ThemesChanged, forward);
        },
        syncOverlayCss: css => ipcRenderer.invoke(IpcChannel.ThemesOverlayCss, css) as Promise<void>
    },
    clips: {
        searchGames: (query: string, authHeader?: string) =>
            ipcRenderer.invoke(IpcChannel.ClipsSearchGames, query, authHeader) as Promise<readonly GameCategoryOption[]>,
        moveClipFile: (input: ClipMoveInput) => ipcRenderer.invoke(IpcChannel.ClipsMoveFile, input) as Promise<ClipMoveResult>,
        copyFile: (filePath: string) => ipcRenderer.invoke(IpcChannel.ClipsCopyFile, filePath) as Promise<boolean>
    },
    setWindowMaterial: (material: WindowBackdropMaterial) => ipcRenderer.invoke(IpcChannel.WindowSetMaterial, material) as Promise<void>,
    invoke: (plugin, handler, args) => ipcRenderer.invoke(IpcChannel.PluginInvoke, plugin, handler, args),
    subscribe
};

if (location.protocol === "file:" && process.isMainFrame && isMainWindowUrl(location.pathname)) {
    contextBridge.exposeInMainWorld("MepluhNative", native);
    void webFrame.executeJavaScript(ipcRenderer.sendSync(IpcChannel.RendererSource) as string);
}