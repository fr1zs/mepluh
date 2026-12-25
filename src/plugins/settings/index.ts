import { chunkMarker } from "@shared/chunkPatches";
import { MOD_NAME } from "@shared/constants";
import { definePlugin } from "@shared/plugin";
import { SETTINGS_TABS } from "@shared/settingsTabs";

const routes = SETTINGS_TABS.map(({ id, route }) => `{path:"${route}",lazy:()=>globalThis.Mepluh.loadSettingsRoute("${id}")},`).join("");

const sidebarLinks = (jsx: string, link: string): string =>
    SETTINGS_TABS.map(({ label, route }) => `(0,${jsx}.jsx)(${link},{to:"/settings/${route}",children:"${label}"})`).join(",");

const SETTINGS_ICON_DOT_ATTR = "data-mepluh-settings-dot";
const MEPLUH_TAB_BADGE_ATTR = "data-mepluh-tab-badge";
const UPDATE_BADGE_STYLE_ID = "mepluh-update-badge-style";

let badgeObserver: MutationObserver | undefined;
let badgeRafId: number | undefined;
let unsubscribeUpdate: (() => void) | undefined;
let visibilityHandler: (() => void) | undefined;
let isSyncingBadges = false;

const injectBadgeStyle = (): void => {
    const root = document.head ?? document.documentElement;
    if (!root || document.getElementById(UPDATE_BADGE_STYLE_ID)) return;

    const style = document.createElement("style");
    style.id = UPDATE_BADGE_STYLE_ID;
    style.textContent = `
        [${SETTINGS_ICON_DOT_ATTR}="true"] {
            position: absolute;
            top: 4px;
            right: 4px;
            width: 8px;
            height: 8px;
            border-radius: 9999px;
            background: #fb923c;
            border: none;
            pointer-events: none;
        }
        [${MEPLUH_TAB_BADGE_ATTR}="true"] {
            margin-left: auto;
            padding: 1px 6px;
            border-radius: 9999px;
            background: rgba(251, 146, 60, 0.16);
            border: 1px solid rgba(251, 146, 60, 0.5);
            color: #fb923c;
            font-size: 10px;
            font-weight: 700;
            line-height: 14px;
            letter-spacing: 0.03em;
            text-transform: uppercase;
            pointer-events: none;
        }
    `;
    root.appendChild(style);
};

const removeBadgeElements = (): void => {
    document.querySelectorAll(`[${SETTINGS_ICON_DOT_ATTR}="true"]`).forEach(el => el.remove());
    document.querySelectorAll(`[${MEPLUH_TAB_BADGE_ATTR}="true"]`).forEach(el => el.remove());
};

const findMainSettingsWrapper = (): HTMLElement | null => {
    const settingsIcons = Array.from(
        document.querySelectorAll<HTMLElement>(
            '[data-slot="standard-icon"][data-shape="settings-filled"], [data-slot="standard-icon"][data-shape="settings"]'
        )
    ).filter(icon => !icon.closest('[data-slot="tab-page"]'));

    if (settingsIcons.length === 0) return null;

    const navIcons = settingsIcons.filter(icon => Boolean(icon.closest("nav, aside")));
    const candidates = navIcons.length > 0 ? navIcons : settingsIcons;

    let bestIcon = candidates[0]!;
    let bestRect = bestIcon.getBoundingClientRect();
    let bestScore = bestRect.bottom - bestRect.left * 0.5;

    for (const icon of candidates.slice(1)) {
        const rect = icon.getBoundingClientRect();
        const score = rect.bottom - rect.left * 0.5;
        if (score > bestScore) {
            bestScore = score;
            bestIcon = icon;
            bestRect = rect;
        }
    }

    return bestIcon.closest<HTMLElement>("div.grid, button, a") ?? bestIcon.parentElement;
};

const syncUpdateBadges = (available: boolean): void => {
    if (isSyncingBadges) return;
    isSyncingBadges = true;
    try {
        if (!available) {
            removeBadgeElements();
            return;
        }
        if (document.hidden) return;

        injectBadgeStyle();

        // 1. Only place the update dot on the main bottom-left settings button
        const targetWrapper = findMainSettingsWrapper();
        document.querySelectorAll<HTMLElement>(`[${SETTINGS_ICON_DOT_ATTR}="true"]`).forEach(dot => {
            if (!targetWrapper || !targetWrapper.contains(dot)) dot.remove();
        });

        if (targetWrapper) {
            if (targetWrapper.style.position !== "relative" && getComputedStyle(targetWrapper).position === "static") {
                targetWrapper.style.position = "relative";
            }
            if (!targetWrapper.querySelector(`[${SETTINGS_ICON_DOT_ATTR}="true"]`)) {
                const dot = document.createElement("span");
                dot.setAttribute(SETTINGS_ICON_DOT_ATTR, "true");
                targetWrapper.appendChild(dot);
            }
        }

        // 2. "Update" pill badge on the Mepluh item in the Settings sidebar (only when Settings is open)
        const settingsContainer = document.querySelector<HTMLElement>('[data-testid="settings-page-container"]');
        const isSettingsRoute =
            settingsContainer !== null ||
            window.location.pathname.includes("/settings") ||
            window.location.hash.includes("/settings");
        if (isSettingsRoute) {
            const scope: ParentNode = settingsContainer ?? document;
            const sidebarCandidates = scope.querySelectorAll<HTMLElement>('a[href*="/settings/mepluh"], div.cursor-pointer');
            for (const el of sidebarCandidates) {
                const isMepluhItem =
                    el.getAttribute("href")?.endsWith("/settings/mepluh") ||
                    Array.from(el.childNodes).some(
                        node => node.nodeType === Node.TEXT_NODE && (node.nodeValue ?? "").trim() === MOD_NAME
                    );
                if (!isMepluhItem) continue;
                if (!el.querySelector(`[${MEPLUH_TAB_BADGE_ATTR}="true"]`)) {
                    const badge = document.createElement("span");
                    badge.setAttribute(MEPLUH_TAB_BADGE_ATTR, "true");
                    badge.textContent = "Update";
                    el.appendChild(badge);
                }
            }
        }
    } finally {
        isSyncingBadges = false;
    }
};

export default definePlugin({
    name: "Settings",
    description: `Adds the ${MOD_NAME} section to Medal's settings, rendered with Medal's own components.`,
    category: "Core",
    enabledByDefault: true,
    required: true,
    patches: [
        {
            find: '{path:"pc-storage",',
            replacement: { match: '{path:"pc-storage",', replace: `${routes}{path:"pc-storage",` }
        },
        {
            find: chunkMarker("renderer-SettingsLayout"),
            replacement: {
                match: /\(0,(\i)\.jsxs\)\((\i),\{children:\[\(0,\i\.jsx\)\((\i),\{children:\(0,\i\.jsx\)\(\i,\{id:"recording",[^]*?\(0,\i\.jsx\)\((\i),\{to:"\/settings\/capture-hotkeys"/,
                replace: `(0,$1.jsxs)($2,{children:[(0,$1.jsx)($3,{children:"${MOD_NAME}"}),${sidebarLinks("$1", "$4")}]}),$&`
            }
        }
    ],
    mainPatches: [
        {
            find: ") AS games,",
            replacement: {
                match: /\(SELECT COUNT\(DISTINCT category_id\) FROM contents WHERE category_id <> '' AND \$\{(\i)\(\)\} = 1\) AS games/,
                replace:
                    "(SELECT COUNT(DISTINCT category_id) FROM contents WHERE category_id <> '' AND (${$1()} = 1 OR (${$1()} IS NULL AND category_id NOT IN ('4533','1b7CpvXVSuB')))) AS games"
            }
        },
        {
            find: "getCachedCategory db lookup failed",
            replacement: {
                match: "AND json_extract(metadata, '$.remoteContent.category') IS NOT NULL",
                replace: "AND json_extract(metadata, '$.remoteContent.category.categoryName') IS NOT NULL"
            }
        }
    ],
    start() {
        let updateAvailable = false;
        try {
            updateAvailable = MepluhNative.isUpdateAvailable();
        } catch {}

        const scheduleBadgeSync = (mutations?: readonly MutationRecord[]): void => {
            if (!updateAvailable || document.hidden || badgeRafId !== undefined) return;
            if (mutations && !mutations.some(m => m.addedNodes.length > 0 || m.removedNodes.length > 0)) return;
            badgeRafId = requestAnimationFrame(() => {
                badgeRafId = undefined;
                if (updateAvailable && !document.hidden) syncUpdateBadges(true);
            });
        };

        const detachBadgeObserver = (): void => {
            if (badgeRafId !== undefined) {
                cancelAnimationFrame(badgeRafId);
                badgeRafId = undefined;
            }
            badgeObserver?.disconnect();
            badgeObserver = undefined;
            if (visibilityHandler) {
                document.removeEventListener("visibilitychange", visibilityHandler);
                visibilityHandler = undefined;
            }
        };

        const attachBadgeObserver = (): void => {
            if (!badgeObserver) {
                badgeObserver = new MutationObserver(scheduleBadgeSync);
                badgeObserver.observe(document, { childList: true, subtree: true });
            }
            if (!visibilityHandler) {
                visibilityHandler = () => {
                    if (updateAvailable && !document.hidden) scheduleBadgeSync();
                };
                document.addEventListener("visibilitychange", visibilityHandler);
            }
        };

        const applyUpdateState = (available: boolean): void => {
            updateAvailable = available;
            if (available) {
                attachBadgeObserver();
                if (document.documentElement) syncUpdateBadges(true);
            } else {
                detachBadgeObserver();
                removeBadgeElements();
            }
        };

        unsubscribeUpdate = MepluhNative.onUpdateAvailableChanged(applyUpdateState);
        applyUpdateState(updateAvailable);
    },
    stop() {
        if (badgeRafId !== undefined) {
            cancelAnimationFrame(badgeRafId);
            badgeRafId = undefined;
        }
        badgeObserver?.disconnect();
        badgeObserver = undefined;
        if (visibilityHandler) {
            document.removeEventListener("visibilitychange", visibilityHandler);
            visibilityHandler = undefined;
        }
        unsubscribeUpdate?.();
        unsubscribeUpdate = undefined;
        removeBadgeElements();
        document.getElementById(UPDATE_BADGE_STYLE_ID)?.remove();
    }
});