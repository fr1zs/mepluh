import windowEffects from "@plugins/windowEffects";
import { settingsPath } from "@shared/settingsTabs";
import type { ThemeMeta, ThemeSource } from "@shared/themes";
import { medalUi } from "../../medal/components";
import type { SettingsContext } from "../context";
import { runAction } from "../hooks";
import { OptionRow } from "../plugins/OptionRow";
import { Card } from "../ui/Card";
import { QuickAction } from "../ui/QuickAction";
import { AccentColorDialog } from "./AccentColorDialog";
import { ThemeCard } from "./ThemeCard";

const THREE_COL_GRID = {
    display: "grid",
    gridTemplateColumns: "repeat(3, minmax(0, 1fr))"
} as const;

const GROUPS: readonly { readonly source: ThemeSource; readonly title: string }[] = [
    { source: "builtin", title: "Built-in Themes" },
    { source: "local", title: "Your Themes" }
];

const FindThemes = () => {
    const { Link, Description } = medalUi().components;
    return (
        <Card className="w-full">
            <span className="text-sm font-semibold text-foreground-0">Find Themes</span>
            <Description>
                Drop any <code>.css</code> file into your themes folder and it appears here instantly. Headers use the BetterDiscord format (<code>@name</code>, <code>@author</code>, <code>@description</code>).
            </Description>
            <div className="flex flex-wrap items-center gap-4">
                <Link href="https://github.com/catppuccin/discord" newWindow>
                    Catppuccin
                </Link>
                <Link href="https://github.com/search?q=medal+theme+css&type=repositories" newWindow>
                    GitHub
                </Link>
            </div>
        </Card>
    );
};

const WindowEffectsSection = ({ context }: { readonly context: SettingsContext }) => {
    const { Section, SectionTitle, Row, Label, Description, Handler, Switch } = medalUi().components;
    const { plugins } = context;
    const settings = plugins.settingsOf(windowEffects);
    return (
        <Section header={<SectionTitle>Window Transparency</SectionTitle>}>
            <Row
                title={<Label>Native backdrop</Label>}
                description={<Description>{windowEffects.description} Requires a restart.</Description>}
                handler={<Handler>{labelId => <Switch aria-labelledby={labelId} checked={settings.enabled} onCheckedChange={enabled => void plugins.setEnabled(windowEffects, enabled)} />}</Handler>}
            />
            {Object.entries(windowEffects.options).map(([key, option]) => (
                <OptionRow
                    key={key}
                    id={`mepluh-window-effects-${key}`}
                    option={option}
                    value={settings.options[key] ?? option.default}
                    onChange={value => void plugins.setOption(windowEffects, key, value)}
                />
            ))}
        </Section>
    );
};

const ThemeGroup = ({ context, title, themes }: { readonly context: SettingsContext; readonly title: string; readonly themes: readonly ThemeMeta[] }) => {
    const { Section, SectionTitle, EmptyState, Icon } = medalUi().components;
    return (
        <Section header={<SectionTitle>{title}</SectionTitle>}>
            {themes.length === 0 ? (
                <EmptyState compact icon={<Icon shape="color-picker" />} header="No themes yet" subtext="Open the themes folder and drop a .css file in." />
            ) : (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {themes.map(theme => (
                        <ThemeCard key={theme.id} theme={theme} enabled={context.themes.isEnabled(theme)} onChange={enabled => void context.themes.setEnabled(theme, enabled)} />
                    ))}
                </div>
            )}
        </Section>
    );
};

const AccentColorAction = ({ context }: { readonly context: SettingsContext }) => {
    const { React, components } = medalUi();
    const { Button, Icon } = components;
    const { themes } = context;
    const [open, setOpen] = React.useState(false);
    const activeColor = themes.accentColor;

    const handleReset = (event: { stopPropagation(): void; preventDefault(): void }): void => {
        event.stopPropagation();
        event.preventDefault();
        void runAction(() => themes.setAccentColor(undefined), "Accent color reset");
    };

    return (
        <div style={{ gridColumn: "1 / -1" }}>
            <Button variant="secondary" size="lg" className="w-full" onClick={() => setOpen(true)}>
                <span style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", width: "100%" }}>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: "8px", minWidth: 0 }}>
                        <Icon shape="color-picker" size={18} />
                        <span className="truncate">Custom Accent Color</span>
                        <span
                            style={{
                                fontSize: "12px",
                                opacity: 0.65,
                                fontFamily: "monospace",
                                marginLeft: "4px"
                            }}
                        >
                            {activeColor ? activeColor.toUpperCase() : "Theme default"}
                        </span>
                    </span>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: "8px", flexShrink: 0 }}>
                        {activeColor && (
                            <span
                                role="button"
                                tabIndex={0}
                                title="Reset to theme default"
                                onClick={handleReset}
                                onKeyDown={(event: { key: string; stopPropagation(): void; preventDefault(): void }) => {
                                    if (event.key === "Enter" || event.key === " ") handleReset(event);
                                }}
                                style={{
                                    fontSize: "12px",
                                    padding: "2px 8px",
                                    borderRadius: "6px",
                                    background: "rgba(255, 255, 255, 0.1)",
                                    color: "inherit",
                                    cursor: "pointer"
                                }}
                            >
                                Reset
                            </span>
                        )}
                        <span
                            style={{
                                width: "22px",
                                height: "22px",
                                borderRadius: "6px",
                                border: "1px solid rgba(255, 255, 255, 0.28)",
                                background: activeColor ?? "var(--color-brand-primary-500, #f5455c)",
                                boxShadow: "inset 0 0 0 1px rgba(0, 0, 0, 0.2)",
                                display: "inline-block"
                            }}
                        />
                    </span>
                </span>
            </Button>
            <AccentColorDialog themes={themes} open={open} onOpenChange={setOpen} />
        </div>
    );
};

export const LocalThemes = ({ context }: { readonly context: SettingsContext }) => {
    const { Section, SectionTitle } = medalUi().components;
    const { themes } = context;
    return (
        <>
            <FindThemes />
            <Section header={<SectionTitle>Quick Actions</SectionTitle>}>
                <div className="gap-2" style={THREE_COL_GRID}>
                    <QuickAction icon="library-filled" label="Open Themes Folder" onClick={() => void runAction(() => MepluhNative.openPath("themes"), "Opened themes folder")} />
                    <QuickAction icon="refresh" label="Reload Themes" onClick={() => void runAction(() => themes.refresh(), "Themes reloaded")} />
                    <QuickAction icon="code" label="Edit Custom CSS" to={settingsPath("css")} />
                    <AccentColorAction context={context} />
                </div>
            </Section>
            {GROUPS.map(({ source, title }) => (
                <ThemeGroup key={source} context={context} title={title} themes={themes.themes.filter(theme => theme.source === source)} />
            ))}
            <WindowEffectsSection context={context} />
        </>
    );
};