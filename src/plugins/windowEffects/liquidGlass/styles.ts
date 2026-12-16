import { TRANSPARENT_BACKDROPS } from "./targets";
import type { GlassConfig } from "./variants";

export const GLASS_CLASS = "mepluh-liquid-glass";
export const MATERIALIZE_MS = 320;

export const backdropStyles = (config: GlassConfig): string => {
    if (config.transparencyOff) return "";
    const tint = `rgb(${config.rgb} / ${config.tintAlpha})`;
    const surfaceTint = `rgb(${config.rgb} / ${config.surfaceAlpha})`;
    const elevatedTint = `rgb(${config.elevatedRgb} / ${config.elevatedAlpha})`;
    const dropdownBlur = Math.max(config.blurPx, 16);
    const backdropFilter = config.blurPx > 0 ? `blur(${config.blurPx}px) saturate(${config.saturationPct}%)` : "none";

    return `
:root,
:host {
    --color-first-layer: transparent !important;
    --color-second-layer: ${surfaceTint} !important;
    --color-third-layer: ${elevatedTint} !important;
    --color-neutral-950: ${elevatedTint} !important;
    --color-neutral-1000: transparent !important;
}

${TRANSPARENT_BACKDROPS.join(",")},
#app,
.bg-black,
.bg-first-layer {
    background: transparent !important;
    background-color: transparent !important;
}

/* Soften modal/clip-preview backdrop dimming so Acrylic/Mica/Liquid Glass stays visible */
#clip-preview-modal-new,
[data-testid="preview-modal"],
[data-slot="dialog-overlay"],
[data-base-ui-backdrop],
[data-radix-dialog-overlay] {
    background-color: rgb(${config.rgb} / ${config.clipBackdropAlpha}) !important;
    backdrop-filter: ${config.blurPx > 0 ? `blur(${Math.min(config.blurPx, 12)}px)` : "none"} !important;
}

/* Keep clip preview details, comments, caption inputs, and timeline controls crisp and readable */
#clip-preview-modal-new,
[data-testid="preview-modal"] {
    --color-second-layer: rgb(${config.rgb} / ${config.clipPanelAlpha}) !important;
    --color-third-layer: rgb(${config.elevatedRgb} / ${Math.min(1, config.clipPanelAlpha + 0.1).toFixed(2)}) !important;
    --color-neutral-950: rgb(${config.elevatedRgb} / ${Math.min(1, config.clipPanelAlpha + 0.1).toFixed(2)}) !important;
}

#clip-preview-modal-new > div > :last-child,
[data-testid="preview-modal"] > div > :last-child {
    background-color: rgb(${config.rgb} / ${config.clipPanelAlpha}) !important;
    backdrop-filter: ${backdropFilter} !important;
    border-radius: 12px;
}

#controls-inner-container {
    background-color: rgb(${config.rgb} / ${config.controlsAlpha}) !important;
    backdrop-filter: ${backdropFilter} !important;
    border-radius: 10px;
}

/* Keep floating dropdowns, menus, popovers, tooltips, and dialogs readable even in non-Liquid-Glass materials */
[role="menu"],
[role="listbox"],
[data-slot="select-content"],
[data-slot="dropdown-menu-content"],
[data-slot="popover-content"],
[data-slot="tooltip-content"] {
    background-color: rgb(${config.rgb} / ${config.dropdownAlpha}) !important;
    backdrop-filter: blur(${dropdownBlur}px) saturate(135%) !important;
}

/* Keep the titlebar translucent without creating a compositor/backdrop layer that breaks window control hit-testing */
[data-testid="app-title-bar"] {
    background-color: ${tint} !important;
    border-bottom: 1px solid rgb(255 255 255 / 0.08) !important;
}

[data-testid="app-title-bar"] button,
[data-testid="app-title-bar"] a,
[data-testid="app-title-bar"] input,
[data-testid="app-title-bar"] [role="button"] {
    -webkit-app-region: no-drag !important;
}
`;
};

export const glassStyles = (config: GlassConfig): string => {
    const tint = `rgb(${config.rgb} / ${config.tintAlpha})`;
    const backdropFilter = config.blurPx > 0 ? `blur(${config.blurPx}px) saturate(${config.saturationPct}%)` : "none";
    const dropdownBlur = Math.max(config.blurPx, 18);
    const rimHighlight = config.rimOpacity;
    const rimBase = config.rimBaseOpacity;
    const rimEdge = Number(Math.min(1, rimBase + 0.06).toFixed(2));

    const surfaceStyle = config.transparencyOff
        ? `.${GLASS_CLASS} {
    --lg-light-x: 20%;
    --lg-light-y: 0%;
    border-color: rgb(255 255 255 / ${config.showOutlines ? rimBase : 0.08}) !important;
}`
        : `.${GLASS_CLASS} {
    --lg-light-x: 20%;
    --lg-light-y: 0%;
    background-color: ${tint} !important;
    backdrop-filter: ${backdropFilter} !important;
    border-color: rgb(255 255 255 / ${config.showOutlines ? rimBase : 0.08}) !important;
    box-shadow:
        0 12px 36px -8px rgb(0 0 0 / 0.45),
        0 2px 10px rgb(0 0 0 / 0.18) !important;
}

/* Keep floating dropdowns, menus, popovers, tooltips, and dialogs crisp & highly readable */
[role="menu"].${GLASS_CLASS},
[role="listbox"].${GLASS_CLASS},
[role="dialog"].${GLASS_CLASS},
[data-slot="select-content"].${GLASS_CLASS},
[data-slot="dropdown-menu-content"].${GLASS_CLASS},
[data-slot="popover-content"].${GLASS_CLASS},
[data-slot="tooltip-content"].${GLASS_CLASS} {
    background-color: rgb(${config.rgb} / ${config.dropdownAlpha}) !important;
    backdrop-filter: blur(${dropdownBlur}px) saturate(135%) !important;
}

/* Preserve darker readable backing on clip preview panel & player controls while keeping the glass rim */
#clip-preview-modal-new > div > :last-child.${GLASS_CLASS},
[data-testid="preview-modal"] > div > :last-child.${GLASS_CLASS} {
    background-color: rgb(${config.rgb} / ${config.clipPanelAlpha}) !important;
}

#controls-inner-container.${GLASS_CLASS} {
    background-color: rgb(${config.rgb} / ${config.controlsAlpha}) !important;
}

/* Library cards are filled with thumbnails; skip per-card backdrop blur & heavy shadows to keep scrolling at 60fps */
[data-testid="library-card"].${GLASS_CLASS} {
    backdrop-filter: none !important;
    box-shadow: none !important;
}`;

    return `
${backdropStyles(config)}

${surfaceStyle}

${
    config.windowOutline
        ? `/* Full-window mouse-reactive glass rim */
body::after {
    content: "";
    position: fixed;
    inset: 0;
    z-index: 999990;
    border-radius: 0;
    padding: 2px;
    box-sizing: border-box;
    pointer-events: none;
    background:
        radial-gradient(60% 60% at var(--lg-win-x, 20%) var(--lg-win-y, 0%), rgb(255 255 255 / ${rimHighlight}), rgb(255 255 255 / ${rimBase}) 55%, rgb(255 255 255 / ${rimEdge}) 100%);
    mask: linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0) border-box;
    mask-composite: exclude;
}`
        : ""
}

.${GLASS_CLASS}[data-lg-positioned] {
    position: relative;
}

${
    config.showOutlines
        ? `.${GLASS_CLASS}::after {
    content: "";
    position: absolute;
    inset: 0;
    z-index: 2;
    border-radius: inherit;
    padding: 1.5px;
    box-sizing: border-box;
    pointer-events: none;
    background:
        radial-gradient(120% 120% at var(--lg-light-x) var(--lg-light-y), rgb(255 255 255 / ${rimHighlight}), rgb(255 255 255 / ${rimBase}) 55%, rgb(255 255 255 / ${rimEdge}) 100%);
    mask: linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0) border-box;
    mask-composite: exclude;
}`
        : ""
}

`;
};
