import { Logger } from "@shared/logger";
import { normalizeHexColor, type ThemeMeta, type ThemeSettings } from "@shared/themes";
import { scheduleOverlayThemeSync } from "./overlayTheme";
import { styles } from "./styleRegistry";

export type OnlineThemeStatus = { readonly state: "loading" } | { readonly state: "loaded" } | { readonly state: "failed"; readonly error: string };

const log = new Logger("themes");

const localStyleId = (id: string): string => `theme:${id}`;
const onlineStyleId = (link: string): string => `theme-online:${link}`;
const ACCENT_STYLE_ID = "theme:accent-override";

const ACCENT_STEPS = [
    [50, 14, "#ffffff"],
    [100, 28, "#ffffff"],
    [200, 46, "#ffffff"],
    [300, 64, "#ffffff"],
    [400, 84, "#ffffff"],
    [500, 100, "#000000"],
    [600, 84, "#000000"],
    [700, 68, "#000000"],
    [800, 54, "#000000"],
    [900, 42, "#000000"],
    [950, 26, "#000000"]
] as const;

const buildAccentCss = (hex: string): string => {
    const scaleLines = ACCENT_STEPS.map(([step, ratio, target]) =>
        ratio === 100
            ? `    --color-brand-primary-${step}: ${hex} !important;`
            : `    --color-brand-primary-${step}: color-mix(in oklab, ${hex} ${ratio}%, ${target}) !important;`
    );
    return [
        ":root, :host {",
        `    --ctp-accent: ${hex} !important;`,
        ...scaleLines,
        `    --color-content-type-clip: ${hex} !important;`,
        "}",
        "::selection {",
        `    background-color: color-mix(in oklab, ${hex} 35%, transparent) !important;`,
        "}"
    ].join("\n");
};

export class ThemeManager {
    private readonly listeners = new Set<() => void>();
    private readonly applied = new Set<string>();
    private readonly onlineStatus = new Map<string, OnlineThemeStatus>();
    private settings: ThemeSettings;
    private catalogue: readonly ThemeMeta[] = [];
    private revision = 0;

    public constructor() {
        this.settings = MepluhNative.settings.get().themes;
    }

    public get version(): number {
        return this.revision;
    }

    public get themes(): readonly ThemeMeta[] {
        return this.catalogue;
    }

    public get links(): readonly string[] {
        return this.settings.links;
    }

    public get accentColor(): string | undefined {
        return this.settings.accentColor;
    }

    public readonly subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    };

    public isEnabled(theme: ThemeMeta): boolean {
        return this.settings.enabled.includes(theme.id);
    }

    public statusOf(link: string): OnlineThemeStatus {
        return this.onlineStatus.get(link) ?? { state: "loading" };
    }

    public async start(): Promise<void> {
        MepluhNative.themes.onChanged(() => void this.refresh());
        await this.refresh();
    }

    public async refresh(): Promise<void> {
        this.settings = MepluhNative.settings.get().themes;
        this.catalogue = await MepluhNative.themes.list();
        await this.applyAll();
    }

    public async setEnabled(theme: ThemeMeta, enabled: boolean): Promise<void> {
        const others = this.settings.enabled.filter(id => id !== theme.id);
        await this.save({ ...this.settings, enabled: enabled ? [...others, theme.id] : others });
    }

    public async setLinks(links: readonly string[]): Promise<void> {
        await this.save({ ...this.settings, links });
    }

    public previewAccentColor(color: string | undefined): void {
        const normalized = normalizeHexColor(color);
        if (normalized) {
            this.apply(ACCENT_STYLE_ID, buildAccentCss(normalized));
        } else {
            this.remove(ACCENT_STYLE_ID);
        }
    }

    public async setAccentColor(color: string | undefined): Promise<void> {
        const normalized = normalizeHexColor(color);
        const next: ThemeSettings = normalized
            ? { enabled: this.settings.enabled, links: this.settings.links, accentColor: normalized }
            : { enabled: this.settings.enabled, links: this.settings.links };
        await this.save(next);
    }

    private async save(next: ThemeSettings): Promise<void> {
        await MepluhNative.themes.setSettings(next);
        this.settings = MepluhNative.settings.get().themes;
        await this.applyAll();
    }

    private async applyAll(): Promise<void> {
        const local = this.catalogue.filter(theme => this.isEnabled(theme)).map(theme => theme.id);
        const accent = normalizeHexColor(this.settings.accentColor);
        const wanted = new Set([
            ...local.map(localStyleId),
            ...this.settings.links.map(onlineStyleId),
            ...(accent ? [ACCENT_STYLE_ID] : [])
        ]);
        [...this.applied].filter(id => !wanted.has(id)).forEach(id => this.remove(id));
        this.notify();
        await Promise.all([...local.map(id => this.applyLocal(id)), ...this.settings.links.map(link => this.applyOnline(link))]);
        if (accent) {
            // Re-apply last so it overrides any newly mounted theme <style> element
            this.remove(ACCENT_STYLE_ID);
            this.apply(ACCENT_STYLE_ID, buildAccentCss(accent));
        }
        this.notify();
        scheduleOverlayThemeSync();
    }

    private async applyLocal(id: string): Promise<void> {
        try {
            this.apply(localStyleId(id), await MepluhNative.themes.read(id));
        } catch (error) {
            log.error(`Failed to load theme ${id}`, error);
        }
    }

    private async applyOnline(link: string): Promise<void> {
        this.onlineStatus.set(link, { state: "loading" });
        try {
            this.apply(onlineStyleId(link), await MepluhNative.themes.fetchOnline(link));
            this.onlineStatus.set(link, { state: "loaded" });
        } catch (error) {
            this.onlineStatus.set(link, { state: "failed", error: error instanceof Error ? error.message : String(error) });
        }
    }

    private apply(styleId: string, css: string): void {
        styles.set(styleId, css);
        this.applied.add(styleId);
    }

    private remove(styleId: string): void {
        styles.delete(styleId);
        this.applied.delete(styleId);
    }

    private notify(): void {
        this.revision++;
        this.listeners.forEach(listener => listener());
    }
}
