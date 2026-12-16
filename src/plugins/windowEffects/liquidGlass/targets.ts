import type { GlassConfig } from "./variants";

const BASE_FLOATING_TARGETS = [
    '[data-slot="select-content"]',
    '[data-slot="dropdown-menu-content"]',
    '[data-slot="popover-content"]',
    '[data-slot="tooltip-content"]',
    '[role="menu"]',
    '[role="listbox"]',
    '[role="dialog"]'
] as const;

const SIDEBAR_AND_BAR_TARGETS = [
    "aside",
    '[data-slot="sidebar-inner"]',
    '[data-testid="settings-page-container"] > .max-w-xs.shrink-0',
    "#clip-preview-modal-new > div > :last-child",
    "#controls-inner-container"
] as const;

const CARD_TARGETS = [
    '[data-testid="settings-page-container"] .rounded-xl',
    '[data-testid="settings-page-container"] .rounded-lg.bg-third-layer',
    '[data-testid="library-card"]'
] as const;

export const GLASS_TARGETS = [...SIDEBAR_AND_BAR_TARGETS, ...CARD_TARGETS, ...BASE_FLOATING_TARGETS] as const;
export const GLASS_SELECTOR = GLASS_TARGETS.join(",");

export const buildGlassSelector = (config: Pick<GlassConfig, "cardOutlines" | "sidebarOutlines">): string =>
    [
        ...(config.sidebarOutlines ? SIDEBAR_AND_BAR_TARGETS : []),
        ...(config.cardOutlines ? CARD_TARGETS : []),
        ...BASE_FLOATING_TARGETS
    ].join(",");

export const TRANSPARENT_BACKDROPS = [".bg-neutral-1000", ".bg-netural-1000", "html", "body", "#root"] as const;
