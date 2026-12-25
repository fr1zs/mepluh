import { matchesKeybind } from "@shared/keybinds";
import { definePlugin } from "@shared/plugin";
import { createShareDropdownController, type ShareDropdownController } from "../shareActions";

const MIN_ZOOM = 1;
const MAX_ZOOM = 6;
const WHEEL_STEP = 0.25;
const DRAG_THRESHOLD_PX = 5;
const ZOOM_BADGE_VISIBLE_MS = 1400;
const MOUSE_IDLE_MS = 1500;
const STYLE_ID = "mepluh-screenshot-zoom-style";
const FULLSCREEN_BTN_ATTR = "data-mepluh-screenshot-fs-btn";
const ZOOM_BADGE_ATTR = "data-mepluh-screenshot-zoom-badge";
const WINDOW_FS_ATTR = "data-mepluh-window-fs";
const IDLE_HIDDEN_ATTR = "data-mepluh-idle-hidden";
const ZOOM_VISIBLE_ATTR = "data-mepluh-zoom-visible";

let clickHandler: ((event: MouseEvent) => void) | undefined;
let pointerDownHandler: ((event: PointerEvent) => void) | undefined;
let pointerUpHandler: ((event: PointerEvent) => void) | undefined;
let wheelHandler: ((event: WheelEvent) => void) | undefined;
let mouseDownHandler: ((event: MouseEvent) => void) | undefined;
let mouseMoveHandler: ((event: MouseEvent) => void) | undefined;
let mouseUpHandler: ((event: MouseEvent) => void) | undefined;
let mouseLeaveHandler: ((event: MouseEvent) => void) | undefined;
let windowBlurHandler: (() => void) | undefined;
let keyDownHandler: ((event: KeyboardEvent) => void) | undefined;
let fullscreenChangeHandler: (() => void) | undefined;
let domObserver: MutationObserver | undefined;
let shareController: ShareDropdownController | undefined;
let syncRafId: number | undefined;
let zoomBadgeTimer: number | undefined;
let mouseIdleTimer: number | undefined;
let isSyncing = false;

let activeImg: HTMLImageElement | null = null;
let scale = 1;
let translateX = 0;
let translateY = 0;
let isDragging = false;
let hasDragged = false;
let startX = 0;
let startY = 0;
let isMouseIdle = false;
let isZoomBadgeVisible = false;
let currentOptions = {
    enableZoom: true,
    windowFullscreen: true,
    clickOutsideToExit: true,
    copyButton: true
};

const isScreenshotBackdropClick = (target: EventTarget | null, screenshotContainer: HTMLElement): boolean => {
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
            'button, a, input, textarea, select, label, video, img, [role="button"], [role="menuitem"], [role="slider"], [data-slot="button-group"], [class*="group/screenshot"]'
        )
    ) {
        return false;
    }
    if (target.matches('[data-slot="dialog-overlay"], [data-base-ui-backdrop], [data-radix-dialog-overlay]')) {
        return true;
    }
    const previewModal = document.querySelector<HTMLElement>('#clip-preview-modal-new, [data-testid="preview-modal"]');
    if (previewModal && (target === previewModal || previewModal.contains(target))) {
        if (target !== screenshotContainer && target.contains(screenshotContainer)) {
            return true;
        }
    }
    return false;
};

const exitScreenshotToLibrary = (): void => {
    const candidates = [
        ...Array.from(document.querySelectorAll<HTMLElement>('button[aria-label="Close"], [data-testid*="close"]')),
        ...Array.from(document.querySelectorAll<HTMLElement>('[data-shape="close"], [data-shape="x"]'))
            .map(icon => icon.closest<HTMLElement>("button, [role='button']"))
            .filter((el): el is HTMLElement => el !== null)
    ];
    const closeBtn = candidates.find(el => !el.closest('[data-testid="app-title-bar"]') && el.offsetWidth > 0 && el.offsetHeight > 0);
    if (closeBtn) {
        closeBtn.click();
        return;
    }
    const holder = (
        globalThis as {
            dataRouter?: {
                promise?: Promise<{
                    readonly state?: { readonly location?: { readonly pathname?: string; readonly search?: string } };
                    navigate(to: string, options?: { readonly replace?: boolean }): void;
                }>;
            };
        }
    ).dataRouter;
    if (holder?.promise) {
        void holder.promise.then(router => {
            const loc = router.state?.location;
            const target = loc?.pathname?.startsWith("/library") ? `${loc.pathname}${loc.search ?? ""}` : "/library";
            router.navigate(target, { replace: true });
        });
    } else {
        window.history.back();
    }
};

interface ScreenshotTarget {
    container: HTMLElement;
    img: HTMLImageElement;
}

const EXPAND_SVG = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>`;
const COMPRESS_SVG = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" y1="10" x2="21" y2="3"/><line x1="3" y1="21" x2="10" y2="14"/></svg>`;

const injectStyle = (): void => {
    const root = document.head ?? document.documentElement;
    if (!root || document.getElementById(STYLE_ID)) return;

    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
        ${
            currentOptions.enableZoom
                ? `[class*="group/screenshot"] > div:not([${FULLSCREEN_BTN_ATTR}]):not([${ZOOM_BADGE_ATTR}]),
        [class*="group-hover/screenshot"]:not([${FULLSCREEN_BTN_ATTR}]):not([${ZOOM_BADGE_ATTR}]) {
            display: none !important;
            visibility: hidden !important;
            opacity: 0 !important;
            pointer-events: none !important;
        }`
                : ""
        }
        [${FULLSCREEN_BTN_ATTR}="true"] {
            position: absolute;
            top: 12px;
            right: 12px;
            z-index: 30;
            width: 34px;
            height: 34px;
            border-radius: 8px;
            border: 1px solid rgba(255, 255, 255, 0.14);
            background: rgba(15, 15, 18, 0.72);
            backdrop-filter: blur(8px);
            color: #ffffff;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            cursor: pointer;
            opacity: 0;
            transition: opacity 0.18s ease, background-color 0.15s ease, transform 0.12s ease;
            pointer-events: none;
        }
        [${ZOOM_BADGE_ATTR}="true"] {
            position: absolute;
            bottom: 12px;
            left: 12px;
            z-index: 30;
            height: 28px;
            padding: 0 9px;
            border-radius: 8px;
            border: 1px solid rgba(255, 255, 255, 0.14);
            background: rgba(15, 15, 18, 0.72);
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
            transition: opacity 0.18s ease, background-color 0.15s ease, transform 0.12s ease;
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
            background: rgba(32, 32, 38, 0.9);
            transform: scale(1.04);
        }
        [class*="group/screenshot"]:hover:not([${IDLE_HIDDEN_ATTR}="true"]) [${FULLSCREEN_BTN_ATTR}="true"],
        [${WINDOW_FS_ATTR}="true"]:not([${IDLE_HIDDEN_ATTR}="true"]) [${FULLSCREEN_BTN_ATTR}="true"] {
            opacity: 1;
            pointer-events: auto !important;
        }
        [class*="group/screenshot"][${IDLE_HIDDEN_ATTR}="true"],
        [class*="group/screenshot"][${IDLE_HIDDEN_ATTR}="true"] * {
            cursor: none !important;
        }
        [class*="group/screenshot"][${IDLE_HIDDEN_ATTR}="true"] [${FULLSCREEN_BTN_ATTR}="true"],
        [class*="group/screenshot"][${IDLE_HIDDEN_ATTR}="true"] [${ZOOM_BADGE_ATTR}="true"] {
            opacity: 0 !important;
            pointer-events: none !important;
        }
        [${FULLSCREEN_BTN_ATTR}="true"]:hover {
            background: rgba(32, 32, 38, 0.9);
            transform: scale(1.04);
        }
        [${FULLSCREEN_BTN_ATTR}="true"]:active {
            transform: scale(0.97);
        }
        [${WINDOW_FS_ATTR}="true"],
        [class*="group/screenshot"]:fullscreen {
            position: fixed !important;
            inset: 0 !important;
            z-index: 99999 !important;
            width: 100% !important;
            height: 100% !important;
            max-width: none !important;
            max-height: none !important;
            margin: 0 !important;
            border-radius: 0 !important;
            background: #000000 !important;
            display: flex !important;
            align-items: center !important;
            justify-content: center !important;
        }
        [${WINDOW_FS_ATTR}="true"] img,
        [class*="group/screenshot"]:fullscreen img {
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

const hasBlockingOverlay = (): boolean => {
    if (document.documentElement?.dataset.mepluhKeybindRecording === "true") return true;
    if (document.querySelector('[role="menu"], [role="listbox"], #mepluh-changelog-modal') !== null) return true;
    return Array.from(document.querySelectorAll('[role="dialog"]')).some(
        el =>
            el.id !== "clip-preview-modal-new" &&
            el.getAttribute("data-testid") !== "preview-modal" &&
            el.querySelector('#clip-preview-modal-new, [data-testid="preview-modal"]') === null
    );
};

const isTypingTarget = (target: EventTarget | null): boolean => {
    const check = (el: Element | null): boolean => {
        if (!el) return false;
        if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true;
        if (el instanceof HTMLElement && el.isContentEditable) return true;
        return el.closest('[contenteditable="true"], [role="textbox"], [data-testid="preview-modal-caption-input"]') !== null;
    };
    return check(target instanceof Element ? target : null) || check(document.activeElement);
};

const getActiveScreenshot = (): ScreenshotTarget | null => {
    const modal = document.querySelector<HTMLElement>('#clip-preview-modal-new, [data-testid="preview-modal"]');
    const containers = (modal ?? document).querySelectorAll<HTMLElement>('[class*="group/screenshot"]');
    for (const container of containers) {
        if (container.offsetWidth === 0 || container.offsetHeight === 0) continue;
        const img = container.querySelector<HTMLImageElement>("img[alt='Screenshot'], img");
        if (img) return { container, img };
    }
    return null;
};

const getScreenshotTarget = (target: EventTarget | null): ScreenshotTarget | null => {
    if (!(target instanceof Element)) return null;
    if (target.closest(`[${FULLSCREEN_BTN_ATTR}="true"]`) || target.closest(`[${ZOOM_BADGE_ATTR}="true"]`)) {
        return null;
    }
    const container = target.closest<HTMLElement>('[class*="group/screenshot"]');
    if (!container) return null;
    const img = container.querySelector<HTMLImageElement>("img[alt='Screenshot'], img");
    if (!img) return null;
    return { container, img };
};

const syncIdleStateOnDom = (container?: HTMLElement | null): void => {
    const target = container ?? getActiveScreenshot()?.container;
    if (!target) return;
    if (isMouseIdle) {
        if (target.getAttribute(IDLE_HIDDEN_ATTR) !== "true") {
            target.setAttribute(IDLE_HIDDEN_ATTR, "true");
        }
    } else if (target.hasAttribute(IDLE_HIDDEN_ATTR)) {
        target.removeAttribute(IDLE_HIDDEN_ATTR);
    }
};

const setMouseIdle = (idle: boolean, container?: HTMLElement | null): void => {
    isMouseIdle = idle;
    if (idle) {
        isZoomBadgeVisible = false;
        if (zoomBadgeTimer !== undefined) {
            window.clearTimeout(zoomBadgeTimer);
            zoomBadgeTimer = undefined;
        }
        const target = container ?? getActiveScreenshot()?.container;
        const badge = target?.querySelector<HTMLElement>(`[${ZOOM_BADGE_ATTR}="true"]`);
        badge?.removeAttribute(ZOOM_VISIBLE_ATTR);
    }
    syncIdleStateOnDom(container);
};

const bumpMouseActivity = (container?: HTMLElement | null): void => {
    if (mouseIdleTimer !== undefined) {
        window.clearTimeout(mouseIdleTimer);
        mouseIdleTimer = undefined;
    }
    if (isMouseIdle) {
        setMouseIdle(false, container);
    }
    mouseIdleTimer = window.setTimeout(() => {
        mouseIdleTimer = undefined;
        if (!isDragging) {
            setMouseIdle(true, container);
        }
    }, MOUSE_IDLE_MS);
};

const flashZoomBadge = (container?: HTMLElement | null): void => {
    const targetContainer =
        container ??
        activeImg?.closest<HTMLElement>('[class*="group/screenshot"]') ??
        getActiveScreenshot()?.container;
    if (!targetContainer) return;

    if (isMouseIdle) {
        setMouseIdle(false, targetContainer);
    }
    bumpMouseActivity(targetContainer);

    isZoomBadgeVisible = true;
    const badge = targetContainer.querySelector<HTMLElement>(`[${ZOOM_BADGE_ATTR}="true"]`);
    if (badge) {
        badge.setAttribute(ZOOM_VISIBLE_ATTR, "true");
    }

    if (zoomBadgeTimer !== undefined) {
        window.clearTimeout(zoomBadgeTimer);
    }
    zoomBadgeTimer = window.setTimeout(() => {
        zoomBadgeTimer = undefined;
        isZoomBadgeVisible = false;
        const currentBadge = (
            targetContainer.isConnected ? targetContainer : getActiveScreenshot()?.container
        )?.querySelector<HTMLElement>(`[${ZOOM_BADGE_ATTR}="true"]`);
        currentBadge?.removeAttribute(ZOOM_VISIBLE_ATTR);
    }, ZOOM_BADGE_VISIBLE_MS);
};

const updateZoomBadge = (container?: HTMLElement | null, announceChange = false): void => {
    const targetContainer =
        container ??
        activeImg?.closest<HTMLElement>('[class*="group/screenshot"]') ??
        getActiveScreenshot()?.container;
    if (!targetContainer) return;

    const badge = targetContainer.querySelector<HTMLElement>(`[${ZOOM_BADGE_ATTR}="true"]`);
    if (!badge) return;

    const pct = `${Math.round(scale * 100)}%`;
    const isZoomed = scale > 1.01 ? "true" : "false";
    const changed = badge.textContent !== pct;
    if (changed) badge.textContent = pct;
    if (badge.dataset.zoomed !== isZoomed) {
        badge.dataset.zoomed = isZoomed;
        badge.title = isZoomed === "true" ? "Reset zoom (100%)" : "Zoom level";
    }

    if (announceChange && changed) {
        flashZoomBadge(targetContainer);
    } else if (isZoomBadgeVisible && !isMouseIdle) {
        badge.setAttribute(ZOOM_VISIBLE_ATTR, "true");
    } else {
        badge.removeAttribute(ZOOM_VISIBLE_ATTR);
    }
};

const clampTranslation = (
    img: HTMLImageElement,
    targetScale: number,
    nextX: number,
    nextY: number
): { x: number; y: number } => {
    const rect = img.getBoundingClientRect();
    const baseWidth = rect.width / scale;
    const baseHeight = rect.height / scale;

    const maxOffsetX = Math.max(0, (baseWidth * targetScale - baseWidth) / 2);
    const maxOffsetY = Math.max(0, (baseHeight * targetScale - baseHeight) / 2);

    return {
        x: Math.min(maxOffsetX, Math.max(-maxOffsetX, nextX)),
        y: Math.min(maxOffsetY, Math.max(-maxOffsetY, nextY))
    };
};

const applyTransform = (img: HTMLImageElement, smooth: boolean, announceZoom = false): void => {
    img.style.willChange = scale > 1 ? "transform" : "auto";
    img.style.transition = smooth ? "transform 0.16s cubic-bezier(0.2, 0, 0, 1)" : "none";
    img.style.transform = `translate(${translateX}px, ${translateY}px) scale(${scale})`;

    const container = img.closest<HTMLElement>('[class*="group/screenshot"]');
    const cursor = scale > 1 ? (isDragging ? "grabbing" : "grab") : "zoom-in";
    img.style.cursor = cursor;
    if (container) container.style.cursor = cursor;
    updateZoomBadge(container, announceZoom);
};

const resetZoom = (smooth = true, announceZoom = true): void => {
    if (!activeImg) {
        const hadZoom = scale !== 1;
        scale = 1;
        translateX = 0;
        translateY = 0;
        updateZoomBadge(undefined, announceZoom && hadZoom);
        return;
    }
    const img = activeImg;
    const hadZoom = scale !== 1;
    scale = 1;
    translateX = 0;
    translateY = 0;
    isDragging = false;
    hasDragged = false;
    applyTransform(img, smooth, announceZoom && hadZoom);
    activeImg = null;
};

const updateFullscreenButtonState = (btn: HTMLButtonElement, container: HTMLElement): void => {
    const isWindowFs = container.getAttribute(WINDOW_FS_ATTR) === "true";
    const isNativeFs = document.fullscreenElement === container;
    const isFs = isWindowFs || isNativeFs;
    const nextState = isFs ? (isWindowFs ? "window-fs" : "native-fs") : currentOptions.windowFullscreen ? "normal-window" : "normal-screen";
    if (btn.dataset.fsState === nextState) return;
    btn.dataset.fsState = nextState;
    btn.innerHTML = isFs ? COMPRESS_SVG : EXPAND_SVG;
    btn.title = isFs
        ? isWindowFs
            ? "Exit window fullscreen"
            : "Exit fullscreen"
        : currentOptions.windowFullscreen
          ? "Expand to window"
          : "Fullscreen";
    btn.setAttribute("aria-label", btn.title);
};

const ensureOverlayControls = (container: HTMLElement): void => {
    if (container.style.position !== "relative" && getComputedStyle(container).position === "static") {
        container.style.position = "relative";
    }

    let btn = container.querySelector<HTMLButtonElement>(`button[${FULLSCREEN_BTN_ATTR}="true"]`);
    if (!btn) {
        btn = document.createElement("button");
        btn.type = "button";
        btn.setAttribute(FULLSCREEN_BTN_ATTR, "true");
        container.appendChild(btn);
    }
    updateFullscreenButtonState(btn, container);

    let badge = container.querySelector<HTMLDivElement>(`div[${ZOOM_BADGE_ATTR}="true"]`);
    if (!badge) {
        badge = document.createElement("div");
        badge.setAttribute(ZOOM_BADGE_ATTR, "true");
        container.appendChild(badge);
    }
    updateZoomBadge(container, false);
    syncIdleStateOnDom(container);
};

const setWindowFullscreen = (container: HTMLElement, enabled: boolean): void => {
    isSyncing = true;
    try {
        resetZoom(false, false);
        if (enabled) {
            container.setAttribute(WINDOW_FS_ATTR, "true");
        } else {
            container.removeAttribute(WINDOW_FS_ATTR);
        }
        const btn = container.querySelector<HTMLButtonElement>(`button[${FULLSCREEN_BTN_ATTR}="true"]`);
        if (btn) updateFullscreenButtonState(btn, container);
        updateZoomBadge(container, false);
        bumpMouseActivity(container);
    } finally {
        isSyncing = false;
    }
};

const toggleFullscreen = (container: HTMLElement): void => {
    if (currentOptions.windowFullscreen) {
        const isCurrentlyFs = container.getAttribute(WINDOW_FS_ATTR) === "true";
        setWindowFullscreen(container, !isCurrentlyFs);
        return;
    }
    resetZoom(false, false);
    if (document.fullscreenElement === container) {
        void document.exitFullscreen().catch(() => {});
    } else if (typeof container.requestFullscreen === "function") {
        void container.requestFullscreen().catch(() => {});
    }
};

const zoomAtPoint = (
    img: HTMLImageElement,
    targetScale: number,
    clientX: number,
    clientY: number,
    smooth: boolean
): void => {
    if (activeImg && activeImg !== img) {
        resetZoom(false, false);
    }

    const clampedScale = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, targetScale));
    if (clampedScale <= 1.01) {
        resetZoom(smooth, true);
        return;
    }

    const rect = img.getBoundingClientRect();
    const imgCenterX = rect.left + rect.width / 2;
    const imgCenterY = rect.top + rect.height / 2;
    const offsetX = clientX - imgCenterX;
    const offsetY = clientY - imgCenterY;

    const scaleRatio = clampedScale / scale;
    const rawX = offsetX - (offsetX - translateX) * scaleRatio;
    const rawY = offsetY - (offsetY - translateY) * scaleRatio;

    const clamped = clampTranslation(img, clampedScale, rawX, rawY);
    translateX = clamped.x;
    translateY = clamped.y;
    scale = clampedScale;
    activeImg = img;

    applyTransform(img, smooth, true);
};

const copyScreenshotToClipboard = async (img: HTMLImageElement): Promise<boolean> => {
    try {
        const width = img.naturalWidth || img.width;
        const height = img.naturalHeight || img.height;
        if (!width || !height) return false;

        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) return false;

        ctx.drawImage(img, 0, 0, width, height);

        const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png"));
        if (!blob) return false;

        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
        return true;
    } catch (err) {
        console.error("[ScreenshotZoom] Failed to copy screenshot:", err);
        return false;
    }
};

const syncScreenshotUI = (): void => {
    if (isSyncing) return;
    isSyncing = true;
    try {
        if (document.head) injectStyle();
        const active = getActiveScreenshot();

        if (active) {
            ensureOverlayControls(active.container);
        }

        shareController?.sync();
    } finally {
        isSyncing = false;
    }
};

export default definePlugin({
    name: "ScreenshotFixes",
    description:
        "Zoom and pan into screenshots on click/scroll, fullscreen (window or whole screen), and adds Copy to the share dropdown as default.",
    category: "Experimental",
    enabledByDefault: true,
    options: {
        enableZoom: {
            type: "boolean",
            label: "Zoom & pan",
            description: "Click or scroll to zoom and drag to pan screenshots instead of copying on click.",
            default: true
        },
        clickZoom: {
            type: "string",
            label: "Click zoom multiplier",
            description: "Zoom level when clicking a screenshot (e.g. 2.5)",
            default: "2.5"
        },
        windowFullscreen: {
            type: "boolean",
            label: "Window-only fullscreen",
            description: "Expand screenshots to fill the Medal window instead of the whole screen.",
            default: true
        },
        clickOutsideToExit: {
            type: "boolean",
            label: "Click outside to exit",
            description: "Clicking the backdrop outside an expanded screenshot returns to your library.",
            default: true
        },
        copyButton: {
            type: "boolean",
            label: "Copy in share dropdown",
            description: "Adds Copy to the share dropdown (default from the start) and lets Create Link be set as default.",
            default: true
        },
        copyScreenshotKey: {
            type: "keybind",
            label: "Copy screenshot hotkey",
            description: "Hotkey to copy the active screenshot to your clipboard.",
            default: "Shift+KeyC"
        },
        fullscreenKey: {
            type: "keybind",
            label: "Toggle fullscreen hotkey",
            description: "Hotkey to toggle fullscreen while viewing a screenshot.",
            default: "KeyF"
        }
    },
    start({ options }) {
        const parsed = Number.parseFloat(options.clickZoom);
        const clickZoomLevel = Number.isFinite(parsed) && parsed > 1 ? Math.min(MAX_ZOOM, parsed) : 2.5;
        const copyScreenshotKey = options.copyScreenshotKey;
        const fullscreenKey = options.fullscreenKey;
        currentOptions = {
            enableZoom: options.enableZoom,
            windowFullscreen: options.windowFullscreen,
            clickOutsideToExit: options.clickOutsideToExit,
            copyButton: options.copyButton
        };

        if (document.head) {
            injectStyle();
        } else {
            document.addEventListener("DOMContentLoaded", injectStyle, { once: true });
        }

        if (currentOptions.copyButton) {
            shareController = createShareDropdownController({
                storageKey: "mepluh-screenshot-default-share-action",
                initialDefaultId: "screenshot-copy",
                isActiveMedia: () => getActiveScreenshot() !== null,
                actions: [
                    {
                        id: "screenshot-copy-link",
                        label: "Copy Link",
                        iconShape: "link",
                        isNativeLink: true,
                        execute: ({ triggerNativeLink }) => triggerNativeLink()
                    },
                    {
                        id: "screenshot-copy",
                        label: "Copy",
                        iconShape: "copy",
                        execute: async ({ setFeedback }) => {
                            const active = getActiveScreenshot();
                            if (!active) return;
                            const ok = await copyScreenshotToClipboard(active.img);
                            if (ok) setFeedback("Copied!", "check");
                        }
                    }
                ]
            });
        }

        fullscreenChangeHandler = (): void => {
            resetZoom(false, false);
            const active = getActiveScreenshot();
            if (active) {
                const btn = active.container.querySelector<HTMLButtonElement>(`button[${FULLSCREEN_BTN_ATTR}="true"]`);
                if (btn) updateFullscreenButtonState(btn, active.container);
            }
        };

        clickHandler = (event: MouseEvent): void => {
            if (event.button !== 0) return;

            if (shareController?.handlePrimaryClick(event)) return;

            if (event.target instanceof Element) {
                const zoomBadge = event.target.closest<HTMLElement>(`[${ZOOM_BADGE_ATTR}="true"]`);
                if (zoomBadge) {
                    event.preventDefault();
                    event.stopImmediatePropagation();
                    if (scale > 1) resetZoom(true, true);
                    return;
                }

                const fsBtn = event.target.closest<HTMLButtonElement>(`button[${FULLSCREEN_BTN_ATTR}="true"]`);
                if (fsBtn) {
                    event.preventDefault();
                    event.stopImmediatePropagation();
                    const container = fsBtn.closest<HTMLElement>('[class*="group/screenshot"]');
                    if (container) toggleFullscreen(container);
                    return;
                }
            }

            const found = getScreenshotTarget(event.target);
            if (!found) {
                if (
                    currentOptions.clickOutsideToExit &&
                    event.isTrusted &&
                    scale <= 1 &&
                    !document.fullscreenElement &&
                    !document.querySelector(`[${WINDOW_FS_ATTR}="true"], [role="menu"], [role="listbox"], .mepluh-share-popover, #mepluh-changelog-modal`)
                ) {
                    const active = getActiveScreenshot();
                    if (active && isScreenshotBackdropClick(event.target, active.container)) {
                        event.preventDefault();
                        event.stopImmediatePropagation();
                        exitScreenshotToLibrary();
                    }
                }
                return;
            }

            if (!currentOptions.enableZoom) return;

            event.preventDefault();
            event.stopImmediatePropagation();
            bumpMouseActivity(found.container);

            if (hasDragged) {
                hasDragged = false;
                return;
            }

            if (scale > 1) {
                resetZoom(true, true);
            } else {
                zoomAtPoint(found.img, clickZoomLevel, event.clientX, event.clientY, true);
            }
        };

        pointerDownHandler = (event: PointerEvent): void => {
            if (event.button !== 0) return;
            if (shareController?.handlePointerEvent(event)) return;
            if (currentOptions.enableZoom && getScreenshotTarget(event.target)) {
                event.stopImmediatePropagation();
                return;
            }
            if (
                event.target instanceof Element &&
                (event.target.closest(`button[${FULLSCREEN_BTN_ATTR}="true"]`) ||
                    event.target.closest(`[${ZOOM_BADGE_ATTR}="true"]`))
            ) {
                event.stopImmediatePropagation();
            }
        };

        pointerUpHandler = (event: PointerEvent): void => {
            if (event.button !== 0) return;
            if (shareController?.handlePointerEvent(event)) return;
            if (currentOptions.enableZoom && getScreenshotTarget(event.target)) {
                event.stopImmediatePropagation();
                return;
            }
            if (
                event.target instanceof Element &&
                (event.target.closest(`button[${FULLSCREEN_BTN_ATTR}="true"]`) ||
                    event.target.closest(`[${ZOOM_BADGE_ATTR}="true"]`))
            ) {
                event.stopImmediatePropagation();
            }
        };

        if (currentOptions.enableZoom) {
            wheelHandler = (event: WheelEvent): void => {
                const found = getScreenshotTarget(event.target);
                if (!found) return;

                event.preventDefault();
                event.stopImmediatePropagation();

                const delta = event.deltaY < 0 ? WHEEL_STEP : -WHEEL_STEP;
                zoomAtPoint(found.img, scale + delta, event.clientX, event.clientY, false);
            };

            mouseDownHandler = (event: MouseEvent): void => {
                if (event.button !== 0) return;
                const found = getScreenshotTarget(event.target);
                if (!found) return;

                event.preventDefault();
                bumpMouseActivity(found.container);
                if (scale <= 1) return;

                event.stopImmediatePropagation();
                isDragging = true;
                hasDragged = false;
                startX = event.clientX - translateX;
                startY = event.clientY - translateY;
                applyTransform(found.img, false, false);
            };
        }

        mouseMoveHandler = (event: MouseEvent): void => {
            const active = getActiveScreenshot();
            if (active) {
                const insideContainer =
                    event.target instanceof Element && active.container.contains(event.target);
                if (insideContainer || isDragging) {
                    bumpMouseActivity(active.container);
                } else if (!isMouseIdle) {
                    if (mouseIdleTimer !== undefined) {
                        window.clearTimeout(mouseIdleTimer);
                        mouseIdleTimer = undefined;
                    }
                    setMouseIdle(true, active.container);
                }
            }

            if (!isDragging || !activeImg) return;

            const rawX = event.clientX - startX;
            const rawY = event.clientY - startY;

            if (Math.abs(rawX - translateX) > DRAG_THRESHOLD_PX || Math.abs(rawY - translateY) > DRAG_THRESHOLD_PX) {
                hasDragged = true;
            }

            const clamped = clampTranslation(activeImg, scale, rawX, rawY);
            translateX = clamped.x;
            translateY = clamped.y;
            applyTransform(activeImg, false, false);
        };

        mouseUpHandler = (): void => {
            if (!isDragging) return;
            isDragging = false;
            if (activeImg) {
                applyTransform(activeImg, false, false);
                bumpMouseActivity(activeImg.closest<HTMLElement>('[class*="group/screenshot"]'));
            }
        };

        mouseLeaveHandler = (event: MouseEvent): void => {
            if (event.relatedTarget !== null) return;
            if (mouseIdleTimer !== undefined) {
                window.clearTimeout(mouseIdleTimer);
                mouseIdleTimer = undefined;
            }
            setMouseIdle(true);
        };

        windowBlurHandler = (): void => {
            if (mouseIdleTimer !== undefined) {
                window.clearTimeout(mouseIdleTimer);
                mouseIdleTimer = undefined;
            }
            setMouseIdle(true);
        };

        keyDownHandler = (event: KeyboardEvent): void => {
            if (hasBlockingOverlay()) return;

            if (event.key === "Escape") {
                if (scale > 1) {
                    event.preventDefault();
                    event.stopImmediatePropagation();
                    resetZoom(true, true);
                    return;
                }

                const fsContainer = document.querySelector<HTMLElement>(`[${WINDOW_FS_ATTR}="true"]`);
                if (fsContainer) {
                    event.preventDefault();
                    event.stopImmediatePropagation();
                    setWindowFullscreen(fsContainer, false);
                    return;
                }

                // If viewing a screenshot with no open dropdown/input, ensure Escape returns to the library
                if (event.isTrusted && getActiveScreenshot() !== null && !document.fullscreenElement) {
                    if (!isTypingTarget(event.target)) {
                        event.preventDefault();
                        event.stopImmediatePropagation();
                        exitScreenshotToLibrary();
                    }
                }
                return;
            }

            if (!event.isTrusted) return;
            if (isTypingTarget(event.target)) return;

            const active = getActiveScreenshot();
            if (!active) return;

            if (matchesKeybind(event, fullscreenKey)) {
                if (event.repeat) return;
                event.preventDefault();
                event.stopImmediatePropagation();
                toggleFullscreen(active.container);
                return;
            }

            if (matchesKeybind(event, copyScreenshotKey)) {
                if (event.repeat) return;
                event.preventDefault();
                event.stopImmediatePropagation();
                void copyScreenshotToClipboard(active.img);
            }
        };

        document.addEventListener("fullscreenchange", fullscreenChangeHandler, true);
        window.addEventListener("click", clickHandler, true);
        window.addEventListener("pointerdown", pointerDownHandler, true);
        window.addEventListener("pointerup", pointerUpHandler, true);
        if (wheelHandler) window.addEventListener("wheel", wheelHandler, { capture: true, passive: false });
        if (mouseDownHandler) window.addEventListener("mousedown", mouseDownHandler, true);
        window.addEventListener("mousemove", mouseMoveHandler, true);
        window.addEventListener("mouseup", mouseUpHandler, true);
        document.addEventListener("mouseleave", mouseLeaveHandler, true);
        window.addEventListener("blur", windowBlurHandler, true);
        window.addEventListener("keydown", keyDownHandler, true);

        const scheduleScreenshotSync = (mutations?: readonly MutationRecord[]): void => {
            if (mutations && !mutations.some(m => m.addedNodes.length > 0 || m.removedNodes.length > 0)) return;
            if (syncRafId !== undefined) return;
            syncRafId = requestAnimationFrame(() => {
                syncRafId = undefined;
                syncScreenshotUI();
            });
        };

        domObserver = new MutationObserver(scheduleScreenshotSync);
        domObserver.observe(document, { childList: true, subtree: true });
        if (document.documentElement) syncScreenshotUI();
    },
    stop() {
        if (syncRafId !== undefined) {
            cancelAnimationFrame(syncRafId);
            syncRafId = undefined;
        }
        domObserver?.disconnect();
        domObserver = undefined;
        shareController?.destroy();
        shareController = undefined;

        if (zoomBadgeTimer !== undefined) {
            window.clearTimeout(zoomBadgeTimer);
            zoomBadgeTimer = undefined;
        }
        if (mouseIdleTimer !== undefined) {
            window.clearTimeout(mouseIdleTimer);
            mouseIdleTimer = undefined;
        }

        document.querySelectorAll<HTMLElement>(`[${WINDOW_FS_ATTR}="true"]`).forEach(el => {
            el.removeAttribute(WINDOW_FS_ATTR);
        });
        document.querySelectorAll<HTMLElement>(`[${IDLE_HIDDEN_ATTR}="true"]`).forEach(el => {
            el.removeAttribute(IDLE_HIDDEN_ATTR);
        });
        document.querySelectorAll(`button[${FULLSCREEN_BTN_ATTR}="true"]`).forEach(btn => btn.remove());
        document.querySelectorAll(`div[${ZOOM_BADGE_ATTR}="true"]`).forEach(badge => badge.remove());
        document.removeEventListener("DOMContentLoaded", injectStyle);
        removeStyle();

        resetZoom(false, false);

        if (fullscreenChangeHandler) document.removeEventListener("fullscreenchange", fullscreenChangeHandler, true);
        if (clickHandler) window.removeEventListener("click", clickHandler, true);
        if (pointerDownHandler) window.removeEventListener("pointerdown", pointerDownHandler, true);
        if (pointerUpHandler) window.removeEventListener("pointerup", pointerUpHandler, true);
        if (wheelHandler) window.removeEventListener("wheel", wheelHandler, true);
        if (mouseDownHandler) window.removeEventListener("mousedown", mouseDownHandler, true);
        if (mouseMoveHandler) window.removeEventListener("mousemove", mouseMoveHandler, true);
        if (mouseUpHandler) window.removeEventListener("mouseup", mouseUpHandler, true);
        if (mouseLeaveHandler) document.removeEventListener("mouseleave", mouseLeaveHandler, true);
        if (windowBlurHandler) window.removeEventListener("blur", windowBlurHandler, true);
        if (keyDownHandler) window.removeEventListener("keydown", keyDownHandler, true);

        fullscreenChangeHandler = undefined;
        clickHandler = undefined;
        pointerDownHandler = undefined;
        pointerUpHandler = undefined;
        wheelHandler = undefined;
        mouseDownHandler = undefined;
        mouseMoveHandler = undefined;
        mouseUpHandler = undefined;
        mouseLeaveHandler = undefined;
        windowBlurHandler = undefined;
        keyDownHandler = undefined;
    }
});