import { definePlugin } from "@shared/plugin";

const STYLE_ID = "mepluh-hide-online-features-style";

const RULES = {
    hideHome: `[aria-disabled]:has(> .icon-container [data-shape="home-filled"]) { display: none !important; }`,
    hideGames: `[aria-disabled]:has(> .icon-container [data-shape="game-filled"]) { display: none !important; }`,
    hideEvents: `[aria-disabled]:has(> .icon-container [data-shape="quests-filled"]) { display: none !important; }`,
    hidePremium: `[aria-disabled]:has(> .icon-container [data-shape="medal-premium"]) { display: none !important; }`,
    disableLogoClick: `[data-testid="medal-logo-button"] { pointer-events: none !important; cursor: default !important; }`,
    hideCloudSync: [
        `button:has(> [data-shape="clip-sync-back-up"]) { display: none !important; }`,
        `[role="menuitem"]:has([data-shape="medal-premium"]) { display: none !important; }`
    ].join("\n"),
    hideLibraryMore: `[data-slot="sidebar-group"]:has(a[href="/library/liked"], a[href="/library/watch-history"]) { display: none !important; }`,
    hideSearch: `div[aria-disabled]:has(> [data-shape="search"]) { display: none !important; }`,
    hideChat: `div[aria-disabled]:has(> [data-shape="chat-and-comments"]) { display: none !important; }`,
    hideNotifications: `div:has(> [data-testid="notification-bell-button"]) { display: none !important; }`
} as const;

let pendingDomHandler: (() => void) | undefined;

const removeStyle = (): void => {
    if (typeof document === "undefined") return;
    if (pendingDomHandler) {
        document.removeEventListener("DOMContentLoaded", pendingDomHandler);
        pendingDomHandler = undefined;
    }
    document.getElementById(STYLE_ID)?.remove();
};

const applyStyle = (css: string): void => {
    if (typeof document === "undefined") return;
    removeStyle();
    if (!css) return;

    const mount = (): void => {
        const root = document.head ?? document.documentElement;
        if (!root) return;
        document.getElementById(STYLE_ID)?.remove();
        const style = document.createElement("style");
        style.id = STYLE_ID;
        style.textContent = css;
        root.appendChild(style);
    };

    if (document.head) {
        mount();
    } else {
        pendingDomHandler = () => {
            pendingDomHandler = undefined;
            mount();
        };
        document.addEventListener("DOMContentLoaded", pendingDomHandler, { once: true });
    }
};

export default definePlugin({
    name: "HideOnlineFeatures",
    description:
        "Hides Home, Games, Events and Premium, the search/chat/notification icons, and the More section in the Library.",
    category: "Appearance",
    enabledByDefault: true,
    options: {
        hideHome: {
            type: "boolean",
            label: "Hide Home tab",
            description: "Removes the Home icon from the left navigation bar.",
            default: true
        },
        hideGames: {
            type: "boolean",
            label: "Hide Games tab",
            description: "Removes the Games icon from the left navigation bar.",
            default: true
        },
        hideEvents: {
            type: "boolean",
            label: "Hide Events tab",
            description: "Removes the Events / Quests icon from the left navigation bar.",
            default: true
        },
        hidePremium: {
            type: "boolean",
            label: "Hide Premium tab",
            description: "Removes the Medal Premium icon from the left navigation bar.",
            default: true
        },
        disableLogoClick: {
            type: "boolean",
            label: "Disable Medal logo click",
            description: "Prevents clicking the Medal logo from navigating to the Home feed.",
            default: true
        },
        hideCloudSync: {
            type: "boolean",
            label: "Hide Cloud Backup & Sync",
            description: "Hides the 'Back up now' button and 'Sync to Cloud' menu item.",
            default: true
        },
        hideLibraryMore: {
            type: "boolean",
            label: "Hide Library 'More' section",
            description: "Hides Liked, Saved, Clips You Are In, Sent by friends, and Watch History.",
            default: true
        },
        hideSearch: {
            type: "boolean",
            label: "Hide Search icon",
            description: "Removes the search button from the top bar.",
            default: true
        },
        hideChat: {
            type: "boolean",
            label: "Hide Chat icon",
            description: "Removes the chat & comments button from the top bar.",
            default: true
        },
        hideNotifications: {
            type: "boolean",
            label: "Hide Notifications bell",
            description: "Removes the notifications bell from the top bar.",
            default: true
        }
    },
    start({ options }) {
        if (typeof document === "undefined") return;
        const css = (Object.keys(RULES) as (keyof typeof RULES)[])
            .filter(key => options[key])
            .map(key => RULES[key])
            .join("\n");
        applyStyle(css);
    },
    stop() {
        removeStyle();
    }
});