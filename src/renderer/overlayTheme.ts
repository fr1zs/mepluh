import { whenDomReady } from "./domReady";

const OVERLAY_COLOR_VARS = [
    "--color-first-layer",
    "--color-second-layer",
    "--color-third-layer",
    "--color-stroke-0",
    "--color-stroke-500",
    "--color-neutral-0",
    "--color-neutral-100",
    "--color-neutral-200",
    "--color-neutral-300",
    "--color-neutral-500",
    "--color-neutral-700",
    "--color-neutral-800",
    "--color-neutral-900",
    "--color-neutral-950",
    "--color-neutral-1000",
    "--color-foreground-0",
    "--color-foreground-300",
    "--color-foreground-500",
    "--color-foreground-700",
    "--color-foreground-950",
    "--color-foreground-1000",
    "--color-brand-primary-400",
    "--color-brand-primary-500",
    "--color-brand-primary-600",
    "--color-brand-secondary-500",
    "--color-brand-tertiary-500",
    "--color-danger-500",
    "--color-success-500",
    "--color-warning-500",
    "--color-content-type-clip",
    "--color-content-type-session",
    "--color-content-type-screenshot",
    "--color-content-type-autoclip"
] as const;

let syncTimer: number | undefined;
let lastSentCss: string | null = null;

const getActiveThemeStyles = (): HTMLStyleElement[] =>
    Array.from(document.querySelectorAll<HTMLStyleElement>("style[data-mepluh]")).filter(el => {
        const id = el.dataset["mepluh"] ?? "";
        const isThemeOrCustomCss = id.startsWith("theme:") || id.startsWith("theme-online:") || id === "plugin:CustomCSS:user";
        return isThemeOrCustomCss && Boolean(el.textContent?.trim());
    });

const buildOverlayThemeCss = (): string => {
    const activeStyles = getActiveThemeStyles();
    if (activeStyles.length === 0) return "";

    const combinedCss = activeStyles.map(el => el.textContent ?? "").join("\n");
    const computed = getComputedStyle(document.documentElement);
    const declarations: string[] = [];
    const values = new Map<string, string>();

    for (const token of OVERLAY_COLOR_VARS) {
        const value = computed.getPropertyValue(token).trim();
        if (!value) continue;
        values.set(token, value);
    }

    // If the theme changes the primary accent but doesn't explicitly set --color-content-type-clip,
    // map the clipping scissors icon color to the theme's primary accent.
    const definesClipColor = /--color-content-type-clip\s*:/.test(combinedCss);
    const definesBrandPrimary = /--color-brand-primary-500\s*:/.test(combinedCss);
    const brandPrimary = values.get("--color-brand-primary-500");
    if (!definesClipColor && definesBrandPrimary && brandPrimary) {
        values.set("--color-content-type-clip", brandPrimary);
    }

    for (const [token, value] of values) {
        declarations.push(`    ${token}: ${value};`);
    }

    if (declarations.length === 0) return "";

    return [
        ":root, :host {",
        ...declarations,
        "}",
        "html, body, #root {",
        "    background: transparent !important;",
        "    background-color: transparent !important;",
        "}"
    ].join("\n");
};

export const scheduleOverlayThemeSync = (): void => {
    if (syncTimer !== undefined) window.clearTimeout(syncTimer);
    syncTimer = window.setTimeout(() => {
        syncTimer = undefined;
        void whenDomReady().then(() => {
            const css = buildOverlayThemeCss();
            if (css === lastSentCss) return;
            lastSentCss = css;
            void MepluhNative.themes.syncOverlayCss(css);
        });
    }, 80);
};
