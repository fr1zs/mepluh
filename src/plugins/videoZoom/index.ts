import { definePlugin } from "@shared/plugin";
import { createShareDropdownController, type ShareDropdownController } from "../shareActions";

const MIN_ZOOM = 1;
const MAX_ZOOM = 6;
const WHEEL_STEP = 0.25;
const DRAG_THRESHOLD_PX = 5;
const ZOOM_BADGE_VISIBLE_MS = 1400;
const AUTO_FS_TIMEOUT_MS = 2500;

const STYLE_ID = "mepluh-video-zoom-style";
const ZOOM_BADGE_ATTR = "data-mepluh-video-zoom-badge";
const ZOOM_VISIBLE_ATTR = "data-mepluh-video-zoom-visible";
const WINDOW_FS_ATTR = "data-mepluh-video-window-fs";

const LIBRARY_CARD_SELECTOR = '[data-testid="library-card"]';
const CONTROLS_SELECTOR = "#controls-inner-container";
const FULLSCREEN_BTN_SELECTOR =
    '.full-screen, [title*="Fullscreen"], [title*="fullscreen"], [aria-label*="Fullscreen"], [aria-label*="fullscreen"]';
const FULLSCREEN_ICON_SELECTOR =
    '[data-shape="controls-maximize"], [data-shape="controls-minimize"], [data-shape="maximize"], [data-shape="fullscreen"]';

let clickHandler: ((event: MouseEvent) => void) | undefined;
let pointerDownHandler: ((event: PointerEvent) => void) | undefined;
let pointerUpHandler: ((event: PointerEvent) => void) | undefined;
let mouseDownHandler: ((event: MouseEvent) => void) | undefined;
let mouseMoveHandler: ((event: MouseEvent) => void) | undefined;
let mouseUpHandler: ((event: MouseEvent) => void) | undefined;
let wheelHandler: ((event: WheelEvent) => void) | undefined;
let keyDownHandler: ((event: KeyboardEvent) => void) | undefined;
let fullscreenChangeHandler: (() => void) | undefined;
let zoomBadgeTimer: number | undefined;

let pendingFsObserver: MutationObserver | undefined;
let pendingFsTimer: number | undefined;
let shareObserver: MutationObserver | undefined;
let shareRafId: number | undefined;
let shareController: ShareDropdownController | undefined;

let origRequestFullscreen: ((options?: FullscreenOptions) => Promise<void>) | undefined;
let origWebkitRequestFullscreen: (() => void) | undefined;

let activeVideo: HTMLVideoElement | null = null;
let activeRoot: HTMLElement | null = null;
let openedFromLibrary = false;
let scale = 1;
let translateX = 0;
let translateY = 0;
let isDragging = false;
let hasDragged = false;
let startX = 0;
let startY = 0;

interface PlayerTarget {
    root: HTMLElement;
    video: HTMLVideoElement;
}

const getParentCrossingShadow = (node: Node | null): Element | null => {
    if (!node) return null;
    if (node instanceof Element && node.parentElement) return node.parentElement;
    const root = node.getRootNode();
    if (root instanceof ShadowRoot) return root.host;
    return null;
};

const closestDeep = (el: Element | null, selector: string): HTMLElement | null => {
    let curr: Element | null = el;
    while (curr) {
        if (curr instanceof HTMLElement && curr.matches(selector)) return curr;
        curr = getParentCrossingShadow(curr);
    }
    return null;
};

const findFullscreenButtonFromEvent = (event: Event): HTMLElement | null => {
    for (const node of event.composedPath()) {
        if (!(node instanceof Element)) continue;
        if (node instanceof HTMLElement && node.matches(FULLSCREEN_BTN_SELECTOR)) {
            return node;
        }
        if (node.matches(FULLSCREEN_ICON_SELECTOR)) {
            const parent = getParentCrossingShadow(node);
            if (parent instanceof HTMLElement) return parent;
        }
    }
    return null;
};

const findPlayerFromControls = (controls: Element): PlayerTarget | null => {
    let el: HTMLElement | null = controls.parentElement;
    while (el && el !== document.body && el !== document.documentElement) {
        const video = el.querySelector<HTMLVideoElement>("video");
        if (video) return { root: el, video };
        el = el.parentElement;
    }
    return null;
};

const getVisibleMedalPlayer = (): PlayerTarget | null => {
    const controlsList = document.querySelectorAll(CONTROLS_SELECTOR);
    for (const controls of controlsList) {
        const player = findPlayerFromControls(controls);
        if (player && player.root.offsetWidth > 0 && player.root.offsetHeight > 0) {
            return player;
        }
    }
    return null;
};

const getExpandedPlayerFromElement = (el: Element | null): PlayerTarget | null => {
    if (!el) return null;

    const controlsList = document.querySelectorAll(CONTROLS_SELECTOR);
    for (const controls of controlsList) {
        const player = findPlayerFromControls(controls);
        if (player && player.root.contains(el)) {
            return player;
        }
    }
    return null;
};

const getZoomablePlayerFromEvent = (event: Event): PlayerTarget | null => {
    const firstEl = event.composedPath().find((n): n is Element => n instanceof Element);
    if (!firstEl) return null;
    if (closestDeep(firstEl, CONTROLS_SELECTOR)) return null;
    if (closestDeep(firstEl, `[${ZOOM_BADGE_ATTR}="true"]`)) return null;

    return getExpandedPlayerFromElement(firstEl);
};

const injectStyle = (): void => {
    const root = document.head ?? document.documentElement;
    if (!root || document.getElementById(STYLE_ID)) return;

    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
        [${ZOOM_BADGE_ATTR}="true"] {
            position: absolute;
            top: 12px;
            left: 12px;
            z-index: 40;
            height: 28px;
            padding: 0 9px;
            border-radius: 8px;
            border: 1px solid rgba(255, 255, 255, 0.16);
            background: rgba(15, 15, 18, 0.78);
            backdrop-filter: blur(8px);
            color: #ffffff;
            font-size: 11px;
            font-weight: 600;
            font-variant-numeric: tabular-nums;
            letter-spacing: 0.02em;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            user-select: none;
            cursor: default;
            opacity: 0;
            transition: opacity 0.16s ease, background-color 0.14s ease, transform 0.12s ease;
            pointer-events: none;
        }
        [${ZOOM_BADGE_ATTR}="true"][${ZOOM_VISIBLE_ATTR}="true"] {
            opacity: 1;
            pointer-events: auto !important;
        }
        [${ZOOM_BADGE_ATTR}="true"][data-zoomed="true"] {
            cursor: pointer;
        }
        [${ZOOM_BADGE_ATTR}="true"][data-zoomed="true"]:hover {
            background: rgba(32, 32, 38, 0.92);
            transform: scale(1.04);
        }
        [${WINDOW_FS_ATTR}="true"] {
            position: fixed !important;
            inset: 0 !important;
            z-index: 999999 !important;
            width: 100vw !important;
            height: 100vh !important;
            max-width: none !important;
            max-height: none !important;
            margin: 0 !important;
            padding: 0 !important;
            border-radius: 0 !important;
            background: #000000 !important;
            overflow: hidden !important;
        }
        [${WINDOW_FS_ATTR}="true"] video {
            width: 100% !important;
            height: 100% !important;
            max-width: 100% !important;
            max-height: 100% !important;
            object-fit: contain !important;
        }
    `;
    root.appendChild(style);
};

const removeStyle = (): void => {
    document.getElementById(STYLE_ID)?.remove();
};

const ensureZoomBadge = (root: HTMLElement): HTMLDivElement => {
    let badge = root.querySelector<HTMLDivElement>(`div[${ZOOM_BADGE_ATTR}="true"]`);
    if (!badge) {
        badge = document.createElement("div");
        badge.setAttribute(ZOOM_BADGE_ATTR, "true");
        root.appendChild(badge);
    }
    return badge;
};

const flashZoomBadge = (root: HTMLElement): void => {
    const badge = ensureZoomBadge(root);
    const pct = `${Math.round(scale * 100)}%`;
    const isZoomed = scale > 1.01 ? "true" : "false";

    badge.textContent = pct;
    badge.dataset.zoomed = isZoomed;
    badge.title = isZoomed === "true" ? "Reset zoom (100%)" : "Zoom level";
    badge.setAttribute(ZOOM_VISIBLE_ATTR, "true");

    if (zoomBadgeTimer !== undefined) {
        window.clearTimeout(zoomBadgeTimer);
    }
    zoomBadgeTimer = window.setTimeout(() => {
        zoomBadgeTimer = undefined;
        badge.removeAttribute(ZOOM_VISIBLE_ATTR);
    }, ZOOM_BADGE_VISIBLE_MS);
};

const clampTranslation = (
    video: HTMLVideoElement,
    targetScale: number,
    nextX: number,
    nextY: number
): { x: number; y: number } => {
    const rect = video.getBoundingClientRect();
    const baseWidth = rect.width / scale;
    const baseHeight = rect.height / scale;

    const maxOffsetX = Math.max(0, (baseWidth * targetScale - baseWidth) / 2);
    const maxOffsetY = Math.max(0, (baseHeight * targetScale - baseHeight) / 2);

    return {
        x: Math.min(maxOffsetX, Math.max(-maxOffsetX, nextX)),
        y: Math.min(maxOffsetY, Math.max(-maxOffsetY, nextY))
    };
};

const applyTransform = (root: HTMLElement, video: HTMLVideoElement, smooth: boolean, announceZoom = false): void => {
    video.style.willChange = scale > 1 ? "transform" : "auto";
    video.style.transition = smooth ? "transform 0.16s cubic-bezier(0.2, 0, 0, 1)" : "none";
    video.style.transform = `translate(${translateX}px, ${translateY}px) scale(${scale})`;

    root.style.cursor = scale > 1 ? (isDragging ? "grabbing" : "grab") : "";
    if (announceZoom) {
        flashZoomBadge(root);
    }
};

const resetZoom = (smooth = true, announceZoom = true): void => {
    const video = activeVideo;
    const root = activeRoot;
    const hadZoom = scale !== 1;

    scale = 1;
    translateX = 0;
    translateY = 0;
    isDragging = false;
    hasDragged = false;
    activeVideo = null;
    activeRoot = null;

    if (video && root) {
        applyTransform(root, video, smooth, announceZoom && hadZoom);
        video.style.transform = "";
        video.style.transition = "";
        video.style.willChange = "";
        root.style.cursor = "";
    }
};

const zoomAtPoint = (
    root: HTMLElement,
    video: HTMLVideoElement,
    targetScale: number,
    clientX: number,
    clientY: number,
    smooth: boolean
): void => {
    if (activeVideo && activeVideo !== video) {
        resetZoom(false, false);
    }

    const clampedScale = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, targetScale));
    if (clampedScale <= 1.01) {
        resetZoom(smooth, true);
        return;
    }

    const rect = video.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const offsetX = clientX - centerX;
    const offsetY = clientY - centerY;

    const scaleRatio = clampedScale / scale;
    const rawX = offsetX - (offsetX - translateX) * scaleRatio;
    const rawY = offsetY - (offsetY - translateY) * scaleRatio;

    const clamped = clampTranslation(video, clampedScale, rawX, rawY);
    translateX = clamped.x;
    translateY = clamped.y;
    scale = clampedScale;
    activeVideo = video;
    activeRoot = root;

    applyTransform(root, video, smooth, true);
};

const clearPendingAutoFs = (): void => {
    pendingFsObserver?.disconnect();
    pendingFsObserver = undefined;
    if (pendingFsTimer !== undefined) {
        window.clearTimeout(pendingFsTimer);
        pendingFsTimer = undefined;
    }
};

interface MedalRouterLike {
    readonly state?: {
        readonly location?: {
            readonly pathname?: string;
            readonly search?: string;
        };
    };
    navigate(to: string, options?: { readonly replace?: boolean }): void;
}

const navigateToLibrary = (): void => {
    const holder = (globalThis as { dataRouter?: { promise?: Promise<MedalRouterLike> } }).dataRouter;
    if (holder?.promise) {
        void holder.promise.then(router => {
            const loc = router.state?.location;
            const target = loc?.pathname?.startsWith("/library") ? `${loc.pathname}${loc.search ?? ""}` : "/library";
            router.navigate(target, { replace: true });
        });
        return;
    }
    const closeBtn = findClipCloseButton();
    if (closeBtn) closeBtn.click();
    else window.history.back();
};

const findClipCloseButton = (): HTMLElement | null => {
    const candidates = [
        ...Array.from(document.querySelectorAll<HTMLElement>('button[aria-label="Close"], [data-testid*="close"]')),
        ...Array.from(document.querySelectorAll<HTMLElement>('[data-shape="close"], [data-shape="x"]'))
            .map(icon => icon.closest<HTMLElement>("button, [role='button']"))
            .filter((el): el is HTMLElement => el !== null)
    ];
    return candidates.find(el => !el.closest('[data-testid="app-title-bar"]') && el.offsetWidth > 0 && el.offsetHeight > 0) ?? null;
};

const closeExpandedClipView = (): void => {
    window.setTimeout(() => {
        if (!getVisibleMedalPlayer()) return;
        const closeBtn = findClipCloseButton();
        if (closeBtn) closeBtn.click();
        else navigateToLibrary();
    }, 50);
};

const setWindowFullscreen = (
    root: HTMLElement,
    enabled: boolean,
    fromLibrary = false,
    triggerLibraryReturn = true
): void => {
    injectStyle();
    if (document.fullscreenElement) {
        void document.exitFullscreen().catch(() => {});
    }
    resetZoom(false, false);

    document.querySelectorAll<HTMLElement>(`[${WINDOW_FS_ATTR}="true"]`).forEach(other => {
        if (other !== root) other.removeAttribute(WINDOW_FS_ATTR);
    });

    if (enabled) {
        openedFromLibrary = fromLibrary;
        root.setAttribute(WINDOW_FS_ATTR, "true");
    } else {
        const shouldReturnToLibrary = openedFromLibrary;
        openedFromLibrary = false;
        root.removeAttribute(WINDOW_FS_ATTR);
        if (shouldReturnToLibrary && triggerLibraryReturn) {
            closeExpandedClipView();
        }
    }
};

const dispatchCardOpen = (card: HTMLElement): void => {
    const rect = card.getBoundingClientRect();
    const clientX = rect.left + rect.width / 2;
    const clientY = rect.top + rect.height / 2;
    const common: MouseEventInit = {
        bubbles: true,
        cancelable: true,
        composed: true,
        view: window,
        button: 0,
        clientX,
        clientY
    };

    card.dispatchEvent(new PointerEvent("pointerdown", { ...common, pointerId: 1, pointerType: "mouse", isPrimary: true, buttons: 1 }));
    card.dispatchEvent(new MouseEvent("mousedown", { ...common, buttons: 1 }));
    card.dispatchEvent(new PointerEvent("pointerup", { ...common, pointerId: 1, pointerType: "mouse", isPrimary: true, buttons: 0 }));
    card.dispatchEvent(new MouseEvent("mouseup", { ...common, buttons: 0 }));
    card.dispatchEvent(new MouseEvent("click", { ...common, buttons: 0 }));
};

const openMedalPlayerInWindowFullscreen = (card: HTMLElement): void => {
    clearPendingAutoFs();

    const tryAttach = (): boolean => {
        const player = getVisibleMedalPlayer();
        if (!player) return false;
        clearPendingAutoFs();
        setWindowFullscreen(player.root, true, true);
        return true;
    };

    pendingFsObserver = new MutationObserver(() => {
        tryAttach();
    });
    pendingFsObserver.observe(document.body ?? document.documentElement, {
        childList: true,
        subtree: true
    });

    pendingFsTimer = window.setTimeout(() => {
        clearPendingAutoFs();
    }, AUTO_FS_TIMEOUT_MS);

    window.setTimeout(() => {
        if (!tryAttach()) {
            dispatchCardOpen(card);
        }
    }, 0);
};

const isBackdropClick = (target: EventTarget | null, playerRoot: HTMLElement): boolean => {
    if (!(target instanceof HTMLElement)) return false;
    if (
        target.closest(
            '[data-testid="app-title-bar"], nav, aside, [role="menu"], [role="listbox"], .mepluh-share-popover, #mepluh-changelog-modal'
        )
    ) {
        return false;
    }
    if (
        target.closest(
            'button, a, input, textarea, select, label, video, img, [role="button"], [role="menuitem"], [role="slider"], #controls-inner-container, [data-slot="button-group"]'
        )
    ) {
        return false;
    }
    if (target.matches('[data-slot="dialog-overlay"], [data-base-ui-backdrop], [data-radix-dialog-overlay]')) {
        return true;
    }
    // Clicking directly on the preview modal backdrop / outer wrapper around the player (never siblings like details/comments)
    const previewModal = document.querySelector<HTMLElement>('#clip-preview-modal-new, [data-testid="preview-modal"]');
    if (previewModal && (target === previewModal || previewModal.contains(target))) {
        if (target !== playerRoot && target.contains(playerRoot)) {
            return true;
        }
    }
    return false;
};

const isViewingVideo = (): boolean => {
    if (getVisibleMedalPlayer() === null) return false;
    const modal = document.querySelector<HTMLElement>('#clip-preview-modal-new, [data-testid="preview-modal"]');
    const screenshot = (modal ?? document).querySelector<HTMLElement>('[class*="group/screenshot"]');
    return !(screenshot && screenshot.offsetWidth > 0 && screenshot.offsetHeight > 0);
};

const getActiveVideoFilePath = (): string | null => {
    const player = getVisibleMedalPlayer();
    const video = player?.video ?? activeVideo;
    if (!video) return null;
    const rawSrc = video.currentSrc || video.src || video.querySelector("source")?.src || "";
    if (!rawSrc) return null;
    try {
        const url = new URL(rawSrc);
        if (url.protocol !== "file:") return null;
        let filePath = decodeURIComponent(url.pathname);
        if (/^\/[a-zA-Z]:/.test(filePath)) filePath = filePath.slice(1);
        return filePath.replace(/\//g, "\\");
    } catch {
        return null;
    }
};

export default definePlugin({
    name: "VideoFixes",
    description: "Scroll-wheel zoom and pan on videos, optional window-only fullscreen, and Copy Link / Copy File in the share dropdown.",
    category: "Experimental",
    enabledByDefault: true,
    options: {
        enableZoom: {
            type: "boolean",
            label: "Zoom & pan",
            description: "Use the scroll wheel to zoom in/out and drag to pan videos.",
            default: true
        },
        windowFullscreen: {
            type: "boolean",
            label: "Window-only fullscreen",
            description: "Expand videos to fill the Medal window instead of the whole screen.",
            default: true
        },
        clickOutsideToExit: {
            type: "boolean",
            label: "Click outside to exit",
            description: "Clicking the backdrop outside an expanded video returns to your library.",
            default: true
        },
        shareDropdownActions: {
            type: "boolean",
            label: "Copy Link & Copy File in share dropdown",
            description: "Adds Copy File to the share dropdown and lets both Copy Link and Copy File be set as default.",
            default: true
        },
        defaultShareAction: {
            type: "select",
            label: "Initial default share button",
            description: "Which action the main share button starts as (can also be changed anytime via Set as default in the dropdown).",
            default: "video-copy-link",
            choices: [
                { value: "video-copy-link", label: "Copy Link" },
                { value: "video-copy-file", label: "Copy File" },
                { value: "native", label: "Medal default" }
            ]
        }
    },
    start({ options }) {
        const enableZoom = options.enableZoom;
        const windowFullscreen = options.windowFullscreen;
        const clickOutsideToExit = options.clickOutsideToExit;

        if (document.head) {
            injectStyle();
        } else {
            document.addEventListener("DOMContentLoaded", injectStyle, { once: true });
        }

        if (options.shareDropdownActions) {
            shareController = createShareDropdownController({
                storageKey: "mepluh-video-default-share-action",
                initialDefaultId: options.defaultShareAction,
                isActiveMedia: isViewingVideo,
                actions: [
                    {
                        id: "video-copy-link",
                        label: "Copy Link",
                        iconShape: "link",
                        isNativeLink: true,
                        execute: ({ triggerNativeLink }) => triggerNativeLink()
                    },
                    {
                        id: "video-copy-file",
                        label: "Copy File",
                        iconShape: "copy",
                        execute: async ({ setFeedback }) => {
                            const filePath = getActiveVideoFilePath();
                            if (!filePath) return;
                            try {
                                const ok = await MepluhNative.clips.copyFile(filePath);
                                if (ok) setFeedback("Copied!", "check");
                            } catch (error) {
                                console.error("[VideoFixes] Failed to copy video file:", error);
                            }
                        }
                    }
                ]
            });

            const scheduleShareSync = (mutations?: readonly MutationRecord[]): void => {
                if (mutations && !mutations.some(m => m.addedNodes.length > 0 || m.removedNodes.length > 0)) return;
                if (shareRafId !== undefined) return;
                shareRafId = requestAnimationFrame(() => {
                    shareRafId = undefined;
                    shareController?.sync();
                });
            };
            shareObserver = new MutationObserver(scheduleShareSync);
            shareObserver.observe(document, { childList: true, subtree: true });
            if (document.documentElement) shareController.sync();
        }

        const proto = Element.prototype as Element & {
            requestFullscreen?: (options?: FullscreenOptions) => Promise<void>;
            webkitRequestFullscreen?: () => void;
        };

        if (windowFullscreen && typeof proto.requestFullscreen === "function" && !origRequestFullscreen) {
            origRequestFullscreen = proto.requestFullscreen;
            proto.requestFullscreen = function (this: Element, fsOptions?: FullscreenOptions): Promise<void> {
                const card = closestDeep(this, LIBRARY_CARD_SELECTOR);
                if (card) {
                    openMedalPlayerInWindowFullscreen(card);
                    return Promise.resolve();
                }
                const player = getExpandedPlayerFromElement(this);
                if (player) {
                    const isFs = player.root.getAttribute(WINDOW_FS_ATTR) === "true";
                    setWindowFullscreen(player.root, !isFs);
                    return Promise.resolve();
                }
                return origRequestFullscreen!.call(this, fsOptions);
            };
        }

        if (windowFullscreen && typeof proto.webkitRequestFullscreen === "function" && !origWebkitRequestFullscreen) {
            origWebkitRequestFullscreen = proto.webkitRequestFullscreen;
            proto.webkitRequestFullscreen = function (this: Element): void {
                const card = closestDeep(this, LIBRARY_CARD_SELECTOR);
                if (card) {
                    openMedalPlayerInWindowFullscreen(card);
                    return;
                }
                const player = getExpandedPlayerFromElement(this);
                if (player) {
                    const isFs = player.root.getAttribute(WINDOW_FS_ATTR) === "true";
                    setWindowFullscreen(player.root, !isFs);
                    return;
                }
                origWebkitRequestFullscreen!.call(this);
            };
        }

        if (windowFullscreen) {
            fullscreenChangeHandler = (): void => {
                const fsEl = document.fullscreenElement;
                if (!fsEl) return;
                const card = closestDeep(fsEl, LIBRARY_CARD_SELECTOR);
                if (card) {
                    void document.exitFullscreen().catch(() => {});
                    openMedalPlayerInWindowFullscreen(card);
                    return;
                }
                const player = getExpandedPlayerFromElement(fsEl);
                if (player) {
                    void document.exitFullscreen().catch(() => {});
                    setWindowFullscreen(player.root, true);
                }
            };
        }

        pointerDownHandler = (event: PointerEvent): void => {
            if (event.button !== 0) return;

            if (shareController?.handlePointerEvent(event)) return;

            if (windowFullscreen) {
                const fsBtn = findFullscreenButtonFromEvent(event);
                if (fsBtn && (closestDeep(fsBtn, LIBRARY_CARD_SELECTOR) || getExpandedPlayerFromElement(fsBtn))) {
                    event.stopImmediatePropagation();
                    return;
                }
            }

            // Prevent Medal's hold-for-2x speed when panning a paused zoomed video
            if (enableZoom && scale > 1) {
                const player = getZoomablePlayerFromEvent(event);
                if (player && player.video.paused) {
                    event.stopImmediatePropagation();
                }
            }
        };

        pointerUpHandler = (event: PointerEvent): void => {
            if (event.button !== 0) return;

            if (shareController?.handlePointerEvent(event)) return;

            if (windowFullscreen) {
                const fsBtn = findFullscreenButtonFromEvent(event);
                if (fsBtn && (closestDeep(fsBtn, LIBRARY_CARD_SELECTOR) || getExpandedPlayerFromElement(fsBtn))) {
                    event.stopImmediatePropagation();
                    return;
                }
            }

            if (enableZoom && scale > 1) {
                const player = getZoomablePlayerFromEvent(event);
                if (player && player.video.paused) {
                    event.stopImmediatePropagation();
                }
            }
        };

        clickHandler = (event: MouseEvent): void => {
            if (event.button !== 0) return;

            if (shareController?.handlePrimaryClick(event)) return;

            const firstEl = event.composedPath().find((n): n is Element => n instanceof Element);
            if (!firstEl) return;

            if (enableZoom) {
                const zoomBadge = closestDeep(firstEl, `[${ZOOM_BADGE_ATTR}="true"]`);
                if (zoomBadge) {
                    event.preventDefault();
                    event.stopImmediatePropagation();
                    if (scale > 1) resetZoom(true, true);
                    return;
                }
            }

            if (windowFullscreen) {
                const fsBtn = findFullscreenButtonFromEvent(event);
                if (fsBtn) {
                    const card = closestDeep(fsBtn, LIBRARY_CARD_SELECTOR);
                    if (card) {
                        event.preventDefault();
                        event.stopImmediatePropagation();
                        openMedalPlayerInWindowFullscreen(card);
                        return;
                    }

                    const player = getExpandedPlayerFromElement(fsBtn);
                    if (player) {
                        event.preventDefault();
                        event.stopImmediatePropagation();
                        const isFs = player.root.getAttribute(WINDOW_FS_ATTR) === "true";
                        setWindowFullscreen(player.root, !isFs);
                        return;
                    }
                }
            }

            if (enableZoom && hasDragged) {
                hasDragged = false;
                event.preventDefault();
                event.stopImmediatePropagation();
                return;
            }

            if (
                clickOutsideToExit &&
                event.isTrusted &&
                scale <= 1 &&
                !document.fullscreenElement &&
                !document.querySelector(`[${WINDOW_FS_ATTR}="true"], [role="menu"], [role="listbox"], .mepluh-share-popover, #mepluh-changelog-modal`)
            ) {
                const player = isViewingVideo() ? getVisibleMedalPlayer() : null;
                if (player && isBackdropClick(event.target, player.root)) {
                    event.preventDefault();
                    event.stopImmediatePropagation();
                    const closeBtn = findClipCloseButton();
                    if (closeBtn) closeBtn.click();
                    else navigateToLibrary();
                }
            }
        };

        if (enableZoom) {
            wheelHandler = (event: WheelEvent): void => {
                const player = getZoomablePlayerFromEvent(event);
                if (!player) return;

                event.preventDefault();
                event.stopImmediatePropagation();

                const delta = event.deltaY < 0 ? WHEEL_STEP : -WHEEL_STEP;
                zoomAtPoint(player.root, player.video, scale + delta, event.clientX, event.clientY, false);
            };

            mouseDownHandler = (event: MouseEvent): void => {
                if (event.button !== 0 || scale <= 1) return;
                const player = getZoomablePlayerFromEvent(event);
                if (!player || player.video !== activeVideo) return;

                event.preventDefault();
                event.stopImmediatePropagation();
                isDragging = true;
                hasDragged = false;
                startX = event.clientX - translateX;
                startY = event.clientY - translateY;
                applyTransform(player.root, player.video, false, false);
            };

            mouseMoveHandler = (event: MouseEvent): void => {
                if (!isDragging || !activeVideo || !activeRoot) return;

                const rawX = event.clientX - startX;
                const rawY = event.clientY - startY;

                if (Math.abs(rawX - translateX) > DRAG_THRESHOLD_PX || Math.abs(rawY - translateY) > DRAG_THRESHOLD_PX) {
                    hasDragged = true;
                }

                const clamped = clampTranslation(activeVideo, scale, rawX, rawY);
                translateX = clamped.x;
                translateY = clamped.y;
                applyTransform(activeRoot, activeVideo, false, false);
            };

            mouseUpHandler = (event: MouseEvent): void => {
                if (!isDragging) return;
                isDragging = false;
                if (activeVideo?.paused) {
                    event.stopImmediatePropagation();
                }
                if (activeRoot && activeVideo) {
                    applyTransform(activeRoot, activeVideo, false, false);
                }
            };
        }

        keyDownHandler = (event: KeyboardEvent): void => {
            if (event.key !== "Escape") return;

            if (enableZoom && scale > 1) {
                event.preventDefault();
                event.stopImmediatePropagation();
                resetZoom(true, true);
                return;
            }

            if (windowFullscreen) {
                const fsRoot = document.querySelector<HTMLElement>(`[${WINDOW_FS_ATTR}="true"]`);
                if (fsRoot) {
                    if (openedFromLibrary) {
                        setWindowFullscreen(fsRoot, false, false, false);
                    } else {
                        event.preventDefault();
                        event.stopImmediatePropagation();
                        setWindowFullscreen(fsRoot, false, false, false);
                    }
                    return;
                }
            }

            // If viewing a video clip with no open dropdown/input, ensure Escape returns to the library
            if (event.isTrusted && isViewingVideo() && !document.fullscreenElement) {
                const activeEl = document.activeElement;
                const isInput =
                    activeEl instanceof HTMLInputElement ||
                    activeEl instanceof HTMLTextAreaElement ||
                    (activeEl instanceof HTMLElement && activeEl.isContentEditable);
                const hasOverlay =
                    document.querySelector('[role="menu"], [role="listbox"], #mepluh-changelog-modal') !== null;
                if (!isInput && !hasOverlay) {
                    event.preventDefault();
                    event.stopImmediatePropagation();
                    const closeBtn = findClipCloseButton();
                    if (closeBtn) closeBtn.click();
                    else navigateToLibrary();
                }
            }
        };

        if (fullscreenChangeHandler) document.addEventListener("fullscreenchange", fullscreenChangeHandler, true);
        window.addEventListener("pointerdown", pointerDownHandler, true);
        window.addEventListener("pointerup", pointerUpHandler, true);
        window.addEventListener("click", clickHandler, true);
        if (wheelHandler) window.addEventListener("wheel", wheelHandler, { capture: true, passive: false });
        if (mouseDownHandler) window.addEventListener("mousedown", mouseDownHandler, true);
        if (mouseMoveHandler) window.addEventListener("mousemove", mouseMoveHandler, true);
        if (mouseUpHandler) window.addEventListener("mouseup", mouseUpHandler, true);
        window.addEventListener("keydown", keyDownHandler, true);
    },
    stop() {
        const proto = Element.prototype as Element & {
            requestFullscreen?: (options?: FullscreenOptions) => Promise<void>;
            webkitRequestFullscreen?: () => void;
        };
        if (origRequestFullscreen && proto.requestFullscreen) {
            proto.requestFullscreen = origRequestFullscreen;
            origRequestFullscreen = undefined;
        }
        if (origWebkitRequestFullscreen && proto.webkitRequestFullscreen) {
            proto.webkitRequestFullscreen = origWebkitRequestFullscreen;
            origWebkitRequestFullscreen = undefined;
        }

        clearPendingAutoFs();
        openedFromLibrary = false;

        if (shareRafId !== undefined) {
            cancelAnimationFrame(shareRafId);
            shareRafId = undefined;
        }
        shareObserver?.disconnect();
        shareObserver = undefined;
        shareController?.destroy();
        shareController = undefined;

        if (zoomBadgeTimer !== undefined) {
            window.clearTimeout(zoomBadgeTimer);
            zoomBadgeTimer = undefined;
        }

        document.removeEventListener("DOMContentLoaded", injectStyle);
        document.querySelectorAll<HTMLElement>(`[${WINDOW_FS_ATTR}="true"]`).forEach(el => {
            el.removeAttribute(WINDOW_FS_ATTR);
        });
        document.querySelectorAll(`div[${ZOOM_BADGE_ATTR}="true"]`).forEach(badge => badge.remove());
        removeStyle();
        resetZoom(false, false);

        if (fullscreenChangeHandler) document.removeEventListener("fullscreenchange", fullscreenChangeHandler, true);
        if (pointerDownHandler) window.removeEventListener("pointerdown", pointerDownHandler, true);
        if (pointerUpHandler) window.removeEventListener("pointerup", pointerUpHandler, true);
        if (clickHandler) window.removeEventListener("click", clickHandler, true);
        if (wheelHandler) window.removeEventListener("wheel", wheelHandler, true);
        if (mouseDownHandler) window.removeEventListener("mousedown", mouseDownHandler, true);
        if (mouseMoveHandler) window.removeEventListener("mousemove", mouseMoveHandler, true);
        if (mouseUpHandler) window.removeEventListener("mouseup", mouseUpHandler, true);
        if (keyDownHandler) window.removeEventListener("keydown", keyDownHandler, true);

        fullscreenChangeHandler = undefined;
        pointerDownHandler = undefined;
        pointerUpHandler = undefined;
        clickHandler = undefined;
        wheelHandler = undefined;
        mouseDownHandler = undefined;
        mouseMoveHandler = undefined;
        mouseUpHandler = undefined;
        keyDownHandler = undefined;
    }
});