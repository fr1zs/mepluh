import { MOD_NAME } from "@shared/constants";
import type { PluginDefinition } from "@shared/plugin";
import { settingsPath } from "@shared/settingsTabs";
import { showChangelogModal } from "../../changelogModal";
import { medalUi } from "../../medal/components";
import type { RendererPluginManager } from "../../pluginManager";
import type { SettingsContext } from "../context";
import { runAction, useAsync, usePluginManager } from "../hooks";
import { Card } from "../ui/Card";
import { QuickAction } from "../ui/QuickAction";
import { RestartNotice } from "../ui/RestartNotice";
import { StatTile } from "../ui/StatTile";
import { TabPage } from "../ui/TabPage";

const THREE_COL_GRID = {
    display: "grid",
    gridTemplateColumns: "repeat(3, minmax(0, 1fr))"
} as const;

const TWO_COL_GRID = {
    display: "grid",
    gridTemplateColumns: "repeat(2, minmax(0, 1fr))"
} as const;

const Hero = ({ enabled, total }: { readonly enabled: number; readonly total: number }) => {
    const { Badge, Icon } = medalUi().components;
    return (
        <Card tone="brand" className="w-full">
            <div className="flex items-center justify-between gap-4">
                <div className="flex flex-col gap-2">
                    <div className="flex items-center gap-2">
                        <span className="text-xl font-bold text-foreground-0">{MOD_NAME}</span>
                        <Badge variant="brand">v{MEPLUH_VERSION}</Badge>
                        <Badge variant="success">Active</Badge>
                    </div>
                    <span className="text-sm text-foreground-300">
                        A client mod for Medal. {enabled} of {total} plugins are running, ads and telemetry are handled before Medal ever sees them.
                    </span>
                </div>
                <Icon shape="stars" size={48} className="text-brand-primary-400" />
            </div>
        </Card>
    );
};

const QuickToggle = ({ manager, plugin }: { readonly manager: RendererPluginManager; readonly plugin: PluginDefinition }) => {
    const { Row, Label, Description, Handler, Switch } = medalUi().components;
    return (
        <Row
            title={<Label>{plugin.name}</Label>}
            description={<Description>{plugin.description}</Description>}
            handler={
                <Handler>
                    {labelId => (
                        <Switch
                            aria-labelledby={labelId}
                            checked={manager.settingsOf(plugin).enabled}
                            onCheckedChange={enabled => void manager.setEnabled(plugin, enabled)}
                        />
                    )}
                </Handler>
            }
        />
    );
};

const TrayArrowIcon = ({ direction }: { readonly direction: "up" | "down" }) => (
    <svg
        width={18}
        height={18}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        style={{ flexShrink: 0 }}
    >
        <path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
        {direction === "up" ? (
            <>
                <path d="M12 15V4" />
                <path d="M7 9l5-5 5 5" />
            </>
        ) : (
            <>
                <path d="M12 4v11" />
                <path d="M7 10l5 5 5-5" />
            </>
        )}
    </svg>
);

export const createOverviewTab = ({ plugins: manager, themes }: SettingsContext) => () => {
    usePluginManager(manager);
    const { React, components, toast } = medalUi();
    const { Section, SectionTitle, Description, Button } = components;
    const [report] = useAsync(() => MepluhNative.patchReport(), []);
    const enabled = manager.plugins.filter(plugin => manager.settingsOf(plugin).enabled);
    const failures = report.status === "ready" ? report.value.entries.filter(entry => entry.status === "failed").length : "…";
    const applied = report.status === "ready" ? report.value.entries.filter(entry => entry.status === "applied").length : "…";

    const [updateStatus, setUpdateStatus] = React.useState<"idle" | "checking" | "latest" | "available" | "updating" | "error">(
        () => (MepluhNative.isUpdateAvailable() ? "available" : "idle")
    );
    const resetTimerRef = React.useRef<number | undefined>(undefined);

    const clearResetTimer = () => {
        if (resetTimerRef.current !== undefined) {
            window.clearTimeout(resetTimerRef.current);
            resetTimerRef.current = undefined;
        }
    };

    React.useEffect(() => {
        const unsubscribe = MepluhNative.onUpdateAvailableChanged(available => {
            setUpdateStatus(prev => {
                if (prev === "checking" || prev === "updating") return prev;
                return available ? "available" : prev === "available" ? "idle" : prev;
            });
        });
        void MepluhNative.checkForUpdates().catch(() => {});
        return () => {
            unsubscribe();
            clearResetTimer();
        };
    }, []);

    const handleUpdateClick = async () => {
        if (updateStatus === "checking" || updateStatus === "updating") return;
        clearResetTimer();

        if (updateStatus === "latest") {
            setUpdateStatus("idle");
            void showChangelogModal();
            return;
        }

        if (updateStatus === "available") {
            setUpdateStatus("updating");
            try {
                await MepluhNative.updateMepluh(true);
            } catch {
                setUpdateStatus("error");
                resetTimerRef.current = window.setTimeout(() => setUpdateStatus("idle"), 4000);
            }
            return;
        }

        setUpdateStatus("checking");
        try {
            const result = await MepluhNative.updateMepluh(false);
            if (result === "up-to-date") {
                setUpdateStatus("latest");
                resetTimerRef.current = window.setTimeout(() => setUpdateStatus("idle"), 10000);
            } else if (result === "available") {
                setUpdateStatus("available");
            } else {
                setUpdateStatus("updating");
            }
        } catch {
            setUpdateStatus("error");
            resetTimerRef.current = window.setTimeout(() => setUpdateStatus("idle"), 4000);
        }
    };

    const updateLabel =
        updateStatus === "checking"
            ? "Checking for updates..."
            : updateStatus === "latest"
              ? "The latest version of Mepluh is installed. Click again to show patch notes."
              : updateStatus === "available"
                ? "Update available — Click again to install & restart Medal"
                : updateStatus === "updating"
                  ? "Updating Mepluh..."
                  : updateStatus === "error"
                    ? "Failed to check for updates"
                    : "Check For Mepluh Updates";

    const updateIcon = updateStatus === "latest" ? "check-circle-filled" : "refresh";
    const updateStyle =
        updateStatus === "latest"
            ? {
                  backgroundColor: "rgba(16, 185, 129, 0.16)",
                  borderColor: "rgba(16, 185, 129, 0.45)",
                  color: "#34d399"
              }
            : updateStatus === "available"
              ? {
                    backgroundColor: "rgba(249, 115, 22, 0.16)",
                    borderColor: "rgba(249, 115, 22, 0.5)",
                    color: "#fb923c"
                }
              : undefined;

    const collectMepluhLocalStorage = (): Record<string, string> => {
        const out: Record<string, string> = {};
        try {
            for (let i = 0; i < window.localStorage.length; i++) {
                const key = window.localStorage.key(i);
                if (!key || !key.startsWith("mepluh-")) continue;
                const value = window.localStorage.getItem(key);
                if (value !== null) out[key] = value;
            }
        } catch {}
        return out;
    };

    const handleExportBackup = async () => {
        try {
            const saved = await MepluhNative.settings.exportBackup(collectMepluhLocalStorage());
            if (saved) toast({ variant: "success", title: "Settings backup exported" });
        } catch (error) {
            toast({ variant: "error", title: error instanceof Error ? error.message : String(error) });
        }
    };

    const handleImportBackup = async () => {
        try {
            const result = await MepluhNative.settings.importBackup();
            if (!result.imported) return;
            if (result.localStorage) {
                try {
                    for (const [key, value] of Object.entries(result.localStorage)) {
                        if (key.startsWith("mepluh-")) window.localStorage.setItem(key, value);
                    }
                } catch {}
            }
            await themes.refresh();
            toast({ variant: "success", title: "Settings imported — relaunch Medal to apply all plugin changes" });
        } catch (error) {
            toast({ variant: "error", title: error instanceof Error ? error.message : String(error) });
        }
    };

    return (
        <TabPage icon="settings-filled" title={MOD_NAME} description="Overview, quick actions and the toggles you reach for most.">
            <Hero enabled={enabled.length} total={manager.plugins.length} />
            <RestartNotice manager={manager} />
            <div className="w-full gap-3" style={THREE_COL_GRID}>
                <StatTile icon="shapes-filled" label="Plugins enabled" value={`${enabled.length}/${manager.plugins.length}`} />
                <StatTile icon="check-circle-filled" label="Patches applied" value={applied} />
                <StatTile icon="warning-filled" label="Patches failed" value={failures} />
            </div>
            <Section header={<SectionTitle>Quick Actions</SectionTitle>}>
                <div className="flex flex-col gap-2">
                    <div className="gap-2" style={THREE_COL_GRID}>
                        <QuickAction icon="refresh" label="Relaunch Medal" onClick={() => void MepluhNative.relaunch()} />
                        <QuickAction icon="code" label="Edit Custom CSS" to={settingsPath("css")} />
                        <QuickAction icon="external-link" label="Open custom.css" onClick={() => void runAction(() => MepluhNative.openPath("customCss"), "Opened custom.css")} />
                        <QuickAction icon="library-filled" label="Open Data Folder" onClick={() => void runAction(() => MepluhNative.openPath("data"), "Opened data folder")} />
                        <QuickAction icon="shapes" label="Manage Plugins" to={settingsPath("plugins")} />
                        <QuickAction icon="stats" label="Patch Report" to={settingsPath("patches")} />
                    </div>
                    <QuickAction
                        icon={updateIcon}
                        label={updateLabel}
                        className="justify-center"
                        {...(updateStyle !== undefined ? { style: updateStyle } : {})}
                        disabled={updateStatus === "checking" || updateStatus === "updating"}
                        onClick={() => void handleUpdateClick()}
                    />
                </div>
            </Section>
            <Section header={<SectionTitle>Privacy</SectionTitle>}>
                {manager.plugins
                    .filter(plugin => plugin.category === "Privacy")
                    .map(plugin => (
                        <QuickToggle key={plugin.name} manager={manager} plugin={plugin} />
                    ))}
            </Section>
            <Section header={<SectionTitle>Settings Backup &amp; Restore</SectionTitle>}>
                <Description>
                    Export all plugin settings, hotkeys, enabled &amp; local themes, custom accent color, Custom CSS, and saved preferences into one JSON file — or import a backup to restore everything.
                </Description>
                <div className="gap-2" style={TWO_COL_GRID}>
                    <Button variant="secondary" size="lg" className="w-full justify-start gap-2" onClick={() => void handleExportBackup()}>
                        <TrayArrowIcon direction="up" />
                        <span className="truncate">Export Settings</span>
                    </Button>
                    <Button variant="secondary" size="lg" className="w-full justify-start gap-2" onClick={() => void handleImportBackup()}>
                        <TrayArrowIcon direction="down" />
                        <span className="truncate">Import Settings</span>
                    </Button>
                </div>
            </Section>
        </TabPage>
    );
};