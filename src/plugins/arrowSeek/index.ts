import { matchesKeybind } from "@shared/keybinds";
import { definePlugin } from "@shared/plugin";

const USER_INTENT_MS = 350;
const TEXT_INPUT_TYPES = new Set(["text", "search", "email", "url", "tel", "password", "number"]);

let keyHandler: ((event: KeyboardEvent) => void) | undefined;
let focusHandler: ((event: FocusEvent) => void) | undefined;
let intentHandler: ((event: Event) => void) | undefined;
let blurPollTimer: number | undefined;
let isDispatchingSyntheticNav = false;

const isCaptionOrDescriptionBox = (el: HTMLElement): boolean => {
    if (el.id === "caption-input" || el.id === "description-input") return true;
    if (el.closest('[data-testid="preview-modal-caption-input"]') !== null) return true;
    if (!(el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && TEXT_INPUT_TYPES.has(el.type)))) {
        return false;
    }
    const hint = `${el.id} ${el.name} ${el.placeholder} ${el.getAttribute("aria-label") ?? ""}`.toLowerCase();
    return hint.includes("caption") || hint.includes("description") || hint.includes("title");
};

const ARROW_CODES = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]);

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

const isAnyTextInput = (target: EventTarget | null): boolean => {
    const check = (el: Element | null): boolean => {
        if (!el) return false;
        if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true;
        if (el instanceof HTMLInputElement && TEXT_INPUT_TYPES.has(el.type)) return true;
        if (el instanceof HTMLElement && el.isContentEditable) return true;
        return el.closest('[contenteditable="true"], [role="textbox"], [data-testid="preview-modal-caption-input"]') !== null;
    };
    return check(target instanceof Element ? target : null) || check(document.activeElement);
};

// A text field only counts as "typing" once it has content, because Medal auto-focuses an empty caption/description box.
const isTyping = (target: EventTarget | null): boolean => {
    if (!(target instanceof HTMLElement)) return false;
    if (target.isContentEditable) return (target.textContent ?? "").length > 0;
    if (target instanceof HTMLTextAreaElement) return target.value.length > 0;
    if (target instanceof HTMLInputElement && TEXT_INPUT_TYPES.has(target.type)) return target.value.length > 0;
    return false;
};

const isEmptyTextField = (target: EventTarget | null): target is HTMLElement => {
    if (target instanceof HTMLTextAreaElement) return target.value.length === 0;
    return target instanceof HTMLInputElement && TEXT_INPUT_TYPES.has(target.type) && target.value.length === 0;
};

const visibleArea = (video: HTMLVideoElement): number => {
    const rect = video.getBoundingClientRect();
    return rect.width * rect.height;
};

// Prefer the video that is actually playing, otherwise the largest visible one.
const findVideo = (): HTMLVideoElement | undefined => {
    const videos = Array.from(document.querySelectorAll("video")).filter(video => video.readyState > 0 && visibleArea(video) > 0);
    return videos.find(video => !video.paused) ?? videos.sort((a, b) => visibleArea(b) - visibleArea(a))[0];
};

const isViewingScreenshot = (): boolean => {
    if (document.querySelector('[class*="group/screenshot"]') !== null) return true;
    const playerSection = document.querySelector(".playerSection");
    if (playerSection && playerSection.querySelector("video") === null && playerSection.querySelector("img") !== null) {
        return true;
    }
    return false;
};

const isInMediaViewer = (): boolean => {
    if (findVideo() !== undefined || isViewingScreenshot()) return true;
    return document.querySelector(`[${CUSTOM_HINT_ATTR}], .playerSection`) !== null;
};

const triggerNativeMediaNavigation = (direction: "prev" | "next"): void => {
    const mappedKey = direction === "prev" ? "ArrowLeft" : "ArrowRight";
    const mappedCode = direction === "prev" ? "ArrowLeft" : "ArrowRight";
    const mappedKeyCode = direction === "prev" ? 37 : 39;

    isDispatchingSyntheticNav = true;
    try {
        const keydown = new KeyboardEvent("keydown", {
            key: mappedKey,
            code: mappedCode,
            keyCode: mappedKeyCode,
            which: mappedKeyCode,
            shiftKey: true,
            bubbles: true,
            cancelable: true
        });
        document.dispatchEvent(keydown);
        const keyup = new KeyboardEvent("keyup", {
            key: mappedKey,
            code: mappedCode,
            keyCode: mappedKeyCode,
            which: mappedKeyCode,
            shiftKey: false,
            bubbles: true,
            cancelable: true
        });
        document.dispatchEvent(keyup);
    } finally {
        isDispatchingSyntheticNav = false;
    }
};

const HINT_PHRASE = "to navigate between clips";
const CUSTOM_HINT_ATTR = "data-arrowseek-footer";
const SKIP_PARENT_TAGS = new Set(["SCRIPT", "STYLE", "TEXTAREA", "NOSCRIPT", "TEMPLATE"]);
const BUILD_MARKER = "footer-hint-v14";

let hintObserver: MutationObserver | undefined;
let hintRafId: number | undefined;
let blurStopTimer: number | undefined;
let isUpdatingHints = false;
const originalContainers = new Map<HTMLElement, string>();

const makeVerticalIcon = (sourceIcon: Element, direction: "up" | "down"): HTMLElement => {
    const clone = sourceIcon.cloneNode(true) as HTMLElement;
    const shapeEl = clone.matches("[data-shape]") ? clone : clone.querySelector<HTMLElement>("[data-shape]");

    if (shapeEl) {
        const shape = shapeEl.getAttribute("data-shape") ?? "";
        const updatedShape = shape.replace(/left|right/, direction);
        shapeEl.setAttribute("data-shape", updatedShape);
        if (shapeEl.style.maskImage) {
            shapeEl.style.maskImage = shapeEl.style.maskImage.replace(/left|right/, direction);
        }
        if (shapeEl.style.webkitMaskImage) {
            shapeEl.style.webkitMaskImage = shapeEl.style.webkitMaskImage.replace(/left|right/, direction);
        }
        return clone;
    }

    const innerGraphic = clone.querySelector<HTMLElement>("svg") ?? clone;
    innerGraphic.style.transform = direction === "up" ? "rotate(90deg)" : "rotate(-90deg)";
    return clone;
};

const findFooterContainer = (textNode: Text): HTMLElement | null => {
    let el = textNode.parentElement;
    while (el && el !== document.body && el !== document.documentElement) {
        if (SKIP_PARENT_TAGS.has(el.tagName)) return null;
        const text = el.textContent ?? "";
        const lower = text.toLowerCase();
        if (text.includes(HINT_PHRASE) && (lower.includes("delete") || lower.includes("trash")) && el.children.length >= 2) {
            return el;
        }
        el = el.parentElement;
    }
    return textNode.parentElement;
};

const buildFooterHint = (container: HTMLElement, step: number, showClipPart: boolean, swapArrows: boolean): void => {
    if (!originalContainers.has(container)) {
        originalContainers.set(container, container.innerHTML);
    }

    const template = document.createElement("div");
    template.innerHTML = originalContainers.get(container) ?? container.innerHTML;

    const children = Array.from(template.children);
    const arrowLeftOriginal =
        children.find(el => el.matches('[data-shape="arrow-left"]') || el.querySelector('[data-shape="arrow-left"]') !== null) ??
        children[0] ??
        null;
    const arrowRightOriginal =
        children.find(el => el.matches('[data-shape="arrow-right"]') || el.querySelector('[data-shape="arrow-right"]') !== null) ??
        children[1] ??
        null;
    const deleteIconOriginal =
        children.find(el => (el.textContent ?? "").trim().toLowerCase() === "del") ??
        children[children.length - 1] ??
        null;
    const deleteSuffix = (template.textContent ?? "").toLowerCase().includes("trash") ? " to move to Trash." : " to delete.";

    const navFirst = swapArrows ? arrowLeftOriginal?.cloneNode(true) : arrowLeftOriginal ? makeVerticalIcon(arrowLeftOriginal, "up") : null;
    const navSecond = swapArrows ? arrowRightOriginal?.cloneNode(true) : arrowRightOriginal ? makeVerticalIcon(arrowRightOriginal, "down") : null;
    const seekFirst = swapArrows ? (arrowLeftOriginal ? makeVerticalIcon(arrowLeftOriginal, "up") : null) : arrowLeftOriginal?.cloneNode(true);
    const seekSecond = swapArrows ? (arrowRightOriginal ? makeVerticalIcon(arrowRightOriginal, "down") : null) : arrowRightOriginal?.cloneNode(true);

    const nodes: Node[] = [document.createTextNode("Use ")];
    if (navFirst) nodes.push(navFirst);
    nodes.push(document.createTextNode(" and "));
    if (navSecond) nodes.push(navSecond);
    nodes.push(document.createTextNode(" to navigate between media. "));

    if (showClipPart) {
        const unit = step === 1 ? "second" : "seconds";
        if (seekFirst) nodes.push(seekFirst);
        nodes.push(document.createTextNode(" and "));
        if (seekSecond) nodes.push(seekSecond);
        nodes.push(document.createTextNode(` to seek ${step} ${unit}. `));
    }

    if (deleteIconOriginal) nodes.push(deleteIconOriginal.cloneNode(true));
    nodes.push(document.createTextNode(deleteSuffix));

    container.replaceChildren(...nodes);
    container.setAttribute(CUSTOM_HINT_ATTR, `${showClipPart ? "clip" : "media"}:${step}:${swapArrows ? "swapped" : "default"}`);
};

const syncFooterHints = (step: number, swapArrows: boolean): void => {
    if (!document.documentElement || document.hidden || isUpdatingHints) return;
    isUpdatingHints = true;
    try {
        const previewModal = document.querySelector<HTMLElement>('#clip-preview-modal-new, [data-testid="preview-modal"]');
        const existingContainers = Array.from(document.querySelectorAll<HTMLElement>(`[${CUSTOM_HINT_ATTR}]`));
        if (!previewModal && existingContainers.length === 0) {
            return;
        }

        const showClipPart = !isViewingScreenshot();
        const desiredMode = `${showClipPart ? "clip" : "media"}:${step}:${swapArrows ? "swapped" : "default"}`;

        for (const container of existingContainers) {
            if (!container.isConnected) {
                originalContainers.delete(container);
                continue;
            }
            if (container.getAttribute(CUSTOM_HINT_ATTR) !== desiredMode) {
                buildFooterHint(container, step, showClipPart, swapArrows);
            }
        }

        if (!previewModal || !(previewModal.textContent ?? "").includes(HINT_PHRASE)) {
            return;
        }

        const walker = document.createTreeWalker(previewModal, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
            if (!node.nodeValue || !node.nodeValue.includes(HINT_PHRASE)) continue;
            const container = findFooterContainer(node);
            if (!container || container.hasAttribute(CUSTOM_HINT_ATTR)) continue;
            buildFooterHint(container, step, showClipPart, swapArrows);
        }
    } finally {
        isUpdatingHints = false;
    }
};

const scheduleFooterHints = (step: number, swapArrows: boolean): void => {
    if (hintRafId !== undefined) return;
    hintRafId = requestAnimationFrame(() => {
        hintRafId = undefined;
        syncFooterHints(step, swapArrows);
    });
};

const restoreHints = (): void => {
    if (hintRafId !== undefined) {
        cancelAnimationFrame(hintRafId);
        hintRafId = undefined;
    }
    hintObserver?.disconnect();
    hintObserver = undefined;
    isUpdatingHints = true;
    try {
        for (const [container, originalHtml] of originalContainers) {
            if (container.isConnected) {
                container.innerHTML = originalHtml;
                container.removeAttribute(CUSTOM_HINT_ATTR);
            }
        }
    } finally {
        isUpdatingHints = false;
    }
    originalContainers.clear();
};

export default definePlugin({
    name: "ArrowSeek",
    description:
        "Left/Right arrow keys seek in videos, and Up/Down arrow keys navigate between previous/next media globally.",
    category: "Experimental",
    enabledByDefault: true,
    options: {
        seconds: {
            type: "string",
            label: "Skip length (seconds)",
            description: "How many seconds to seek forward or backward in videos.",
            default: "5"
        },
        swapArrows: {
            type: "boolean",
            label: "Flip Up/Down and Left/Right arrows",
            description: "Quickly swap Left/Right and Up/Down when using the default arrow keys.",
            default: false
        },
        seekBackKey: {
            type: "keybind",
            label: "Seek backward hotkey",
            description: "Skip backward in videos.",
            default: "ArrowLeft"
        },
        seekForwardKey: {
            type: "keybind",
            label: "Seek forward hotkey",
            description: "Skip forward in videos.",
            default: "ArrowRight"
        },
        prevMediaKey: {
            type: "keybind",
            label: "Previous media hotkey",
            description: "Switch to the previous clip or screenshot.",
            default: "ArrowUp"
        },
        nextMediaKey: {
            type: "keybind",
            label: "Next media hotkey",
            description: "Switch to the next clip or screenshot.",
            default: "ArrowDown"
        }
    },
    start({ options }) {
        const parsed = Number.parseFloat(options.seconds);
        const step = Number.isFinite(parsed) && parsed > 0 ? parsed : 5;
        const swapArrows = options.swapArrows;
        const seekBackKey = swapArrows && options.seekBackKey === "ArrowLeft" ? "ArrowDown" : options.seekBackKey;
        const seekForwardKey = swapArrows && options.seekForwardKey === "ArrowRight" ? "ArrowUp" : options.seekForwardKey;
        const prevMediaKey = swapArrows && options.prevMediaKey === "ArrowUp" ? "ArrowLeft" : options.prevMediaKey;
        const nextMediaKey = swapArrows && options.nextMediaKey === "ArrowDown" ? "ArrowRight" : options.nextMediaKey;
        let lastUserIntent = 0;
        let clickedTarget: EventTarget | null = null;

        intentHandler = event => {
            if (event.type === "keydown") {
                if ((event as KeyboardEvent).key !== "Tab") return;
                clickedTarget = null;
                lastUserIntent = Date.now();
                return;
            }
            clickedTarget = event.target;
            lastUserIntent = Date.now();
        };

        const shouldAllowFocus = (target: HTMLElement): boolean => {
            if (Date.now() - lastUserIntent >= USER_INTENT_MS) return false;
            return clickedTarget === null || (clickedTarget instanceof Node && target.contains(clickedTarget));
        };

        const blurIfAutofocused = (target: Element | null): void => {
            if (!(target instanceof HTMLElement) || !isCaptionOrDescriptionBox(target)) return;
            if (shouldAllowFocus(target)) return;
            target.blur();
            target.dispatchEvent(new FocusEvent("blur", { bubbles: false }));
            target.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
            requestAnimationFrame(() => {
                if (document.activeElement === target && !shouldAllowFocus(target)) {
                    target.blur();
                    target.dispatchEvent(new FocusEvent("blur", { bubbles: false }));
                    target.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
                }
            });
        };

        focusHandler = event => {
            const target = event.target instanceof Element ? event.target : null;
            if (target instanceof HTMLElement && isCaptionOrDescriptionBox(target) && !shouldAllowFocus(target)) {
                event.stopImmediatePropagation();
            }
            blurIfAutofocused(target);
        };

        keyHandler = event => {
            if (isDispatchingSyntheticNav) return;
            if (hasBlockingOverlay()) return;

            const isPlainArrow =
                ARROW_CODES.has(event.code) && !event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey;
            if (isPlainArrow ? isTyping(event.target) : isAnyTextInput(event.target)) return;

            const isPrevMedia = matchesKeybind(event, prevMediaKey);
            const isNextMedia = matchesKeybind(event, nextMediaKey);
            if (isPrevMedia || isNextMedia) {
                if (!isInMediaViewer()) return;
                event.preventDefault();
                event.stopImmediatePropagation();
                if (isEmptyTextField(event.target)) event.target.blur();
                triggerNativeMediaNavigation(isPrevMedia ? "prev" : "next");
                return;
            }

            const isSeekBack = matchesKeybind(event, seekBackKey);
            const isSeekForward = matchesKeybind(event, seekForwardKey);
            if (!isSeekBack && !isSeekForward) return;

            const video = findVideo();
            if (video) {
                event.preventDefault();
                event.stopImmediatePropagation();
                if (isEmptyTextField(event.target)) event.target.blur();

                const delta = isSeekForward ? step : -step;
                const max = Number.isFinite(video.duration) ? video.duration : Infinity;
                video.currentTime = Math.min(Math.max(video.currentTime + delta, 0), max);
                return;
            }

            // Block seek keys from switching media when viewing a screenshot.
            if (isViewingScreenshot()) {
                event.preventDefault();
                event.stopImmediatePropagation();
                if (isEmptyTextField(event.target)) event.target.blur();
            }
        };

        window.addEventListener("pointerdown", intentHandler, true);
        window.addEventListener("keydown", intentHandler, true);
        window.addEventListener("focusin", focusHandler, true);
        window.addEventListener("keydown", keyHandler, true);

        blurIfAutofocused(document.activeElement);
        blurPollTimer = window.setInterval(() => {
            if (document.hidden) return;
            const active = document.activeElement;
            if (!active || active === document.body || active === document.documentElement) return;
            blurIfAutofocused(active);
        }, 250);
        blurStopTimer = window.setTimeout(() => {
            blurStopTimer = undefined;
            if (blurPollTimer !== undefined) {
                window.clearInterval(blurPollTimer);
                blurPollTimer = undefined;
            }
        }, 4000);

        hintObserver = new MutationObserver(mutations => {
            if (document.hidden) return;
            if (!mutations.some(m => m.addedNodes.length > 0 || m.removedNodes.length > 0)) return;
            scheduleFooterHints(step, swapArrows);
        });
        hintObserver.observe(document.body ?? document.documentElement ?? document, { childList: true, subtree: true });
        syncFooterHints(step, swapArrows);
        console.info(`[ArrowSeek] footer hint rewrite is active (${BUILD_MARKER}, ${step}s, swap=${swapArrows})`);
    },
    stop() {
        if (blurStopTimer !== undefined) {
            window.clearTimeout(blurStopTimer);
            blurStopTimer = undefined;
        }
        if (blurPollTimer !== undefined) {
            window.clearInterval(blurPollTimer);
            blurPollTimer = undefined;
        }
        if (intentHandler) {
            window.removeEventListener("pointerdown", intentHandler, true);
            window.removeEventListener("keydown", intentHandler, true);
        }
        if (focusHandler) window.removeEventListener("focusin", focusHandler, true);
        if (keyHandler) window.removeEventListener("keydown", keyHandler, true);
        intentHandler = focusHandler = undefined;
        keyHandler = undefined;
        restoreHints();
    }
});