import { TRANSPARENT_BACKDROPS } from "./targets";
import type { VariantTuning } from "./variants";

export const GLASS_CLASS = "mepluh-liquid-glass";
export const MATERIALIZE_MS = 320;

export const glassStyles = ({ tint, rimOpacity, blur }: VariantTuning): string => `
${TRANSPARENT_BACKDROPS.join(",")} {
    background-color: transparent !important;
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

.${GLASS_CLASS} {
    --lg-light-x: 20%;
    --lg-light-y: 0%;
    background-color: ${tint} !important;
    backdrop-filter: blur(${Math.max(12, Math.round(blur * 8))}px) saturate(155%) !important;
    border-color: rgb(255 255 255 / 0.1) !important;
    box-shadow:
        0 10px 32px -8px rgb(0 0 0 / 0.42),
        0 2px 8px rgb(0 0 0 / 0.16),
        inset 0 1px 0 rgb(255 255 255 / 0.18),
        inset 0 -1px 0 rgb(255 255 255 / 0.05) !important;
}

.${GLASS_CLASS}[data-lg-positioned] {
    position: relative;
}

.${GLASS_CLASS}::after {
    content: "";
    position: absolute;
    inset: 0;
    z-index: 2;
    border-radius: inherit;
    padding: 1px;
    pointer-events: none;
    background:
        radial-gradient(140% 140% at var(--lg-light-x) var(--lg-light-y), rgb(255 255 255 / ${rimOpacity}), rgb(255 255 255 / 0.03) 42%, rgb(255 255 255 / 0.12) 100%);
    -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
    -webkit-mask-composite: xor;
    mask-composite: exclude;
    transition: background 120ms linear;
}

@media (prefers-reduced-motion: reduce) {
    .${GLASS_CLASS}::after { transition: none; }
}
`;
