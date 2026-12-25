const STYLE_ID = "mepluh-share-actions-style";
const MENU_ITEM_ATTR = "data-mepluh-share-item";
const ENHANCED_LINK_ATTR = "data-mepluh-link-enhanced";
const SET_DEFAULT_BTN_ATTR = "data-mepluh-set-default";
const ACTIVE_DEFAULT_ATTR = "data-mepluh-active-default";
const OVERRIDE_ACTIVE_ATTR = "data-mepluh-override-active";
const PRIMARY_ACTION_ATTR = "data-mepluh-primary-action";

const KNOWN_SHARE_LABELS = [
    "post",
    "post recording",
    "post to profile",
    "create link",
    "copy link",
    "add to story",
    "added to story",
    "send to phone",
    "share to tiktok",
    "send to discord",
    "share to discord",
    "open file location",
    "copy",
    "copy file",
    "copied!"
];

export interface CustomShareAction {
    readonly id: string;
    readonly label: string;
    readonly iconShape: string;
    readonly isNativeLink?: boolean;
    readonly execute: (context: { readonly triggerNativeLink: () => void; readonly setFeedback: (label: string, icon: "copy" | "check") => void }) => void | Promise<void>;
}

export interface ShareDropdownControllerOptions {
    readonly storageKey: string;
    readonly initialDefaultId: string | "native";
    readonly isActiveMedia: () => boolean;
    readonly actions: readonly CustomShareAction[];
}

export interface ShareDropdownController {
    readonly sync: () => void;
    readonly handlePrimaryClick: (event: MouseEvent) => boolean;
    readonly handlePointerEvent: (event: PointerEvent) => boolean;
    readonly destroy: () => void;
}

const injectShareStyles = (): void => {
    if (document.getElementById(STYLE_ID)) return;
    const mount = (): void => {
        const root = document.head ?? document.documentElement;
        if (!root || document.getElementById(STYLE_ID)) return;
        const style = document.createElement("style");
        style.id = STYLE_ID;
        style.textContent = `
        [${MENU_ITEM_ATTR}],
        [${ENHANCED_LINK_ATTR}] {
            position: relative !important;
        }
        .mepluh-share-item {
            display: flex;
            align-items: center;
            gap: 10px;
            width: 100%;
            padding: 8px 12px;
            border-radius: 6px;
            border: none;
            background: transparent;
            color: var(--color-foreground-0, #ffffff);
            font-size: 14px;
            font-weight: 400;
            line-height: 1.3;
            cursor: pointer;
            text-align: left;
            user-select: none;
            box-sizing: border-box;
            transition: background-color 0.12s ease, color 0.12s ease;
        }
        .mepluh-share-item:hover {
            background: rgba(255, 255, 255, 0.08);
        }
        .mepluh-share-item[${ACTIVE_DEFAULT_ATTR}="true"],
        .mepluh-share-item[${ACTIVE_DEFAULT_ATTR}="true"] *:not(.mepluh-share-dots):not(.mepluh-share-popover):not(.mepluh-share-dots *),
        [${ENHANCED_LINK_ATTR}][${ACTIVE_DEFAULT_ATTR}="true"],
        [${ENHANCED_LINK_ATTR}][${ACTIVE_DEFAULT_ATTR}="true"] *:not(.mepluh-share-dots):not(.mepluh-share-popover):not(.mepluh-share-dots *) {
            color: var(--color-brand-primary-400, #ff6b6b) !important;
        }
        .mepluh-share-item[${ACTIVE_DEFAULT_ATTR}="true"] [data-slot="standard-icon"],
        [${ENHANCED_LINK_ATTR}][${ACTIVE_DEFAULT_ATTR}="true"] [data-slot="standard-icon"] {
            background-color: var(--color-brand-primary-400, #ff6b6b) !important;
        }
        [${OVERRIDE_ACTIVE_ATTR}="true"] [role="menuitem"]:not([${ACTIVE_DEFAULT_ATTR}="true"]),
        [${OVERRIDE_ACTIVE_ATTR}="true"] [role="menuitem"]:not([${ACTIVE_DEFAULT_ATTR}="true"]) *:not(.mepluh-share-dots):not(.mepluh-share-popover):not(.mepluh-share-dots *) {
            color: var(--color-foreground-0, #ffffff) !important;
        }
        [${OVERRIDE_ACTIVE_ATTR}="true"] [role="menuitem"]:not([${ACTIVE_DEFAULT_ATTR}="true"]) [data-slot="standard-icon"] {
            background-color: var(--color-foreground-0, #ffffff) !important;
        }
        .mepluh-share-dots {
            position: absolute;
            right: 6px;
            top: 50%;
            transform: translateY(-50%);
            width: 26px;
            height: 26px;
            border-radius: 6px;
            border: none;
            background: rgba(255, 255, 255, 0.12);
            color: var(--color-foreground-0, #ffffff);
            display: inline-flex;
            align-items: center;
            justify-content: center;
            cursor: pointer;
            opacity: 0;
            pointer-events: none;
            transition: opacity 0.12s ease, background-color 0.12s ease;
            z-index: 5;
        }
        [${ENHANCED_LINK_ATTR}] ~ button:has([data-shape="kebab"]),
        [${ENHANCED_LINK_ATTR}] ~ *:has([data-shape="kebab"]) {
            display: none !important;
        }
        [${MENU_ITEM_ATTR}]:hover > .mepluh-share-dots,
        [${ENHANCED_LINK_ATTR}]:hover > .mepluh-share-dots,
        div.group:has(> [${ENHANCED_LINK_ATTR}]):hover [${ENHANCED_LINK_ATTR}] > .mepluh-share-dots,
        .mepluh-share-dots[data-open="true"] {
            opacity: 1;
            pointer-events: auto;
        }
        .mepluh-share-dots:hover {
            background: rgba(255, 255, 255, 0.22);
        }
        .mepluh-share-popover {
            position: fixed;
            padding: 6px 12px;
            border-radius: 8px;
            border: 1px solid rgba(255, 255, 255, 0.14);
            background: var(--color-second-layer, #141418);
            color: var(--color-foreground-0, #ffffff);
            font-size: 13px;
            font-weight: 500;
            white-space: nowrap;
            box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
            cursor: pointer;
            z-index: 999999;
            transition: background-color 0.12s ease;
        }
        .mepluh-share-popover:hover {
            background: var(--color-third-layer, #1f1f26);
        }
    `;
        root.appendChild(style);
    };
    if (document.head) {
        mount();
    } else {
        document.addEventListener("DOMContentLoaded", mount, { once: true });
    }
};

const DOTS_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>`;

const resolveInitialDefault = (storageKey: string, configuredInitial: string | "native"): string | "native" => {
    const configuredKey = `${storageKey}:configured`;
    try {
        const prevConfigured = window.localStorage?.getItem(configuredKey);
        const saved = window.localStorage?.getItem(storageKey);
        if (prevConfigured !== configuredInitial) {
            window.localStorage?.setItem(configuredKey, configuredInitial);
            window.localStorage?.setItem(storageKey, configuredInitial);
            return configuredInitial;
        }
        return saved ? saved : configuredInitial;
    } catch {
        return configuredInitial;
    }
};

const writeSavedDefault = (storageKey: string, value: string | "native"): void => {
    try {
        window.localStorage?.setItem(storageKey, value);
    } catch {
        // Ignore storage errors
    }
};

const setButtonDisplay = (btn: HTMLButtonElement, label: string, iconShape: string): void => {
    const icon = btn.querySelector<HTMLElement>('[data-slot="standard-icon"]');
    if (icon) {
        icon.setAttribute("data-shape", iconShape);
        icon.style.maskImage = `url("./src/assets/icons/standard/${iconShape}.svg")`;
    }
    const walker = document.createTreeWalker(btn, NodeFilter.SHOW_TEXT);
    let firstText: Text | null = null;
    let node: Node | null;
    while ((node = walker.nextNode())) {
        const textNode = node as Text;
        if (textNode.parentElement?.closest('[data-slot="standard-icon"]')) continue;
        if ((textNode.nodeValue ?? "").trim().length > 0) {
            if (!firstText) {
                firstText = textNode;
            } else {
                textNode.nodeValue = "";
            }
        }
    }
    if (firstText) {
        firstText.nodeValue = label;
        return;
    }
    btn.appendChild(document.createTextNode(label));
};

const getButtonText = (btn: Element): string => (btn.textContent ?? "").trim();

let cachedShareGroup: { primary: HTMLButtonElement; chevron: HTMLButtonElement } | null = null;

const isKnownShareButtonText = (text: string): boolean => {
    const normalized = text.trim().toLowerCase();
    if (!normalized) return false;
    return KNOWN_SHARE_LABELS.some(label => normalized === label || (label.length > 4 && normalized.includes(label)));
};

const isVisibleElement = (el: HTMLElement): boolean => el.isConnected && el.offsetWidth > 0 && el.offsetHeight > 0;

const findShareButtonGroup = (): { primary: HTMLButtonElement; chevron: HTMLButtonElement } | null => {
    if (cachedShareGroup && isVisibleElement(cachedShareGroup.primary) && isVisibleElement(cachedShareGroup.chevron)) {
        return cachedShareGroup;
    }

    // Prefer Medal's explicit primary share button testid inside the active preview modal
    const testIdButtons = document.querySelectorAll<HTMLButtonElement>('[data-testid="preview-modal-button-post"]');
    for (const primary of testIdButtons) {
        if (!isVisibleElement(primary)) continue;
        const group = primary.closest<HTMLElement>('[data-slot="button-group"]');
        if (!group) continue;
        const buttons = Array.from(group.children).filter(
            (el): el is HTMLButtonElement => el instanceof HTMLButtonElement && el.getAttribute("data-slot") === "button"
        );
        const chevron = buttons.find(btn => btn !== primary && getButtonText(btn).length === 0);
        if (chevron && isVisibleElement(chevron)) {
            cachedShareGroup = { primary, chevron };
            return cachedShareGroup;
        }
    }

    const groups = document.querySelectorAll<HTMLElement>('[data-slot="button-group"]');
    for (const group of groups) {
        if (!isVisibleElement(group)) continue;
        const buttons = Array.from(group.children).filter(
            (el): el is HTMLButtonElement => el instanceof HTMLButtonElement && el.getAttribute("data-slot") === "button"
        );
        if (buttons.length < 2) continue;
        const primary = buttons[0]!;
        const chevron = buttons[1]!;
        const text = getButtonText(primary);
        const isSharePrimary = primary.hasAttribute(PRIMARY_ACTION_ATTR) || isKnownShareButtonText(text);
        const chevronText = getButtonText(chevron);
        if (isSharePrimary && chevronText.length === 0) {
            cachedShareGroup = { primary, chevron };
            return cachedShareGroup;
        }
    }
    cachedShareGroup = null;
    return null;
};

const findShareMenu = (): HTMLElement | null => {
    const menus = document.querySelectorAll<HTMLElement>('[role="menu"], [data-slot="dropdown-menu-content"], [data-slot="popover-content"]');
    for (const menu of menus) {
        const text = (menu.textContent ?? "").toLowerCase();
        if (
            (text.includes("post to profile") || text.includes("add to story")) &&
            (text.includes("open file location") || text.includes("create link") || text.includes("copy link"))
        ) {
            return menu;
        }
    }
    return null;
};

const findNativeLinkItem = (menu: HTMLElement): HTMLElement | null => {
    const items = menu.querySelectorAll<HTMLElement>('[role="menuitem"], button');
    for (const item of items) {
        if (item.hasAttribute(MENU_ITEM_ATTR) || item.classList.contains("mepluh-share-dots") || item.classList.contains("mepluh-share-popover")) {
            continue;
        }
        const text = (item.textContent ?? "").trim().toLowerCase();
        if (text === "create link" || text === "copy link" || text.startsWith("create link") || text.startsWith("copy link")) {
            return item;
        }
    }
    return null;
};

const createIconSpan = (shape: string, width = "18px", height = "18px"): HTMLSpanElement => {
    const span = document.createElement("span");
    span.setAttribute("data-slot", "standard-icon");
    span.setAttribute("data-shape", shape);
    span.style.width = width;
    span.style.height = height;
    span.style.display = "inline-block";
    span.style.flexShrink = "0";
    span.style.backgroundColor = "currentColor";
    span.style.maskImage = `url("./src/assets/icons/standard/${shape}.svg")`;
    span.style.maskSize = "contain";
    span.style.maskRepeat = "no-repeat";
    span.style.maskPosition = "center";
    return span;
};

const matchNativeMenuItemMetrics = (item: HTMLElement, icon: HTMLSpanElement, template: HTMLElement | null): void => {
    if (!template) return;
    const cs = getComputedStyle(template);
    if (cs.fontSize) item.style.fontSize = cs.fontSize;
    if (cs.fontWeight) item.style.fontWeight = cs.fontWeight;
    if (cs.lineHeight) item.style.lineHeight = cs.lineHeight;
    if (cs.fontFamily) item.style.fontFamily = cs.fontFamily;
    if (cs.padding) item.style.padding = cs.padding;
    if (cs.gap && cs.gap !== "normal") item.style.gap = cs.gap;
    if (cs.minHeight && cs.minHeight !== "0px") item.style.minHeight = cs.minHeight;
    if (cs.height && cs.height !== "auto") item.style.height = cs.height;

    const nativeIcon = template.querySelector<HTMLElement>('[data-slot="standard-icon"], svg');
    if (nativeIcon) {
        const iconCs = getComputedStyle(nativeIcon);
        if (iconCs.width && iconCs.width !== "auto" && iconCs.width !== "0px") icon.style.width = iconCs.width;
        if (iconCs.height && iconCs.height !== "auto" && iconCs.height !== "0px") icon.style.height = iconCs.height;
    }
};

export const createShareDropdownController = (config: ShareDropdownControllerOptions): ShareDropdownController => {
    let feedbackTimer: number | undefined;
    let activeDefaultId: string | "native" = resolveInitialDefault(config.storageKey, config.initialDefaultId);
    let capturePointerDown: ((event: PointerEvent) => void) | undefined;
    let captureSwallow: ((event: Event) => void) | undefined;
    let observedPrimaryBtn: HTMLButtonElement | null = null;
    let primaryBtnObserver: MutationObserver | undefined;
    let primaryResyncRaf: number | undefined;
    let applyingPrimary = false;
    const ownActionIds = new Set(config.actions.map(action => action.id));

    const getActionById = (id: string | "native"): CustomShareAction | undefined =>
        id === "native" ? undefined : config.actions.find(action => action.id === id);

    const closeAllPopovers = (): void => {
        document.querySelectorAll<HTMLElement>(".mepluh-share-popover").forEach(el => el.remove());
        document.querySelectorAll<HTMLElement>('.mepluh-share-dots[data-open="true"]').forEach(el => {
            el.removeAttribute("data-open");
        });
    };

    const restorePrimaryButton = (btn: HTMLButtonElement): void => {
        if (!btn.hasAttribute(PRIMARY_ACTION_ATTR)) return;
        btn.removeAttribute(PRIMARY_ACTION_ATTR);
        delete btn.dataset.mepluhPrimarySig;
        delete btn.dataset.mepluhFeedbackActive;
        const origLabel = btn.dataset.mepluhOrigLabel;
        const origIcon = btn.dataset.mepluhOrigIcon;
        delete btn.dataset.mepluhOrigLabel;
        delete btn.dataset.mepluhOrigIcon;
        const icon = btn.querySelector<HTMLElement>('[data-slot="standard-icon"]');
        if (icon) {
            icon.style.removeProperty("mask-image");
            if (origIcon) icon.setAttribute("data-shape", origIcon);
        }
        if (origLabel) {
            for (const node of Array.from(btn.childNodes)) {
                if (node.nodeType === Node.TEXT_NODE && (node.nodeValue ?? "").trim().length > 0) {
                    node.nodeValue = origLabel;
                    break;
                }
            }
        }
    };

    const watchPrimaryButton = (btn: HTMLButtonElement): void => {
        if (observedPrimaryBtn === btn) return;
        primaryBtnObserver?.disconnect();
        observedPrimaryBtn = btn;
        primaryBtnObserver = new MutationObserver(() => {
            if (applyingPrimary) return;
            if (primaryResyncRaf !== undefined) return;
            primaryResyncRaf = requestAnimationFrame(() => {
                primaryResyncRaf = undefined;
                sync();
            });
        });
        primaryBtnObserver.observe(btn, {
            childList: true,
            subtree: true,
            characterData: true,
            attributes: true,
            attributeFilter: ["data-shape", "style"]
        });
    };

    const applyPrimaryButton = (btn: HTMLButtonElement, action: CustomShareAction, labelOverride?: string): void => {
        watchPrimaryButton(btn);
        if (btn.dataset.mepluhFeedbackActive === "true") return;
        if (!btn.hasAttribute(PRIMARY_ACTION_ATTR)) {
            btn.dataset.mepluhOrigLabel = getButtonText(btn);
            const icon = btn.querySelector<HTMLElement>('[data-slot="standard-icon"]');
            btn.dataset.mepluhOrigIcon = icon?.getAttribute("data-shape") ?? "post";
        }
        const label = labelOverride ?? action.label;
        const icon = btn.querySelector<HTMLElement>('[data-slot="standard-icon"]');
        const iconMismatch =
            icon !== null &&
            (icon.getAttribute("data-shape") !== action.iconShape || !icon.style.maskImage.includes(`/standard/${action.iconShape}.svg`));
        const needsUpdate = btn.getAttribute(PRIMARY_ACTION_ATTR) !== action.id || getButtonText(btn) !== label || iconMismatch;

        if (needsUpdate) {
            applyingPrimary = true;
            try {
                btn.setAttribute(PRIMARY_ACTION_ATTR, action.id);
                btn.dataset.mepluhPrimarySig = `${action.id}:${label}`;
                setButtonDisplay(btn, label, action.iconShape);
            } finally {
                applyingPrimary = false;
            }
        }
    };

    const closeShareMenu = (): void => {
        if (!findShareMenu()) return;
        const group = findShareButtonGroup();
        if (group) group.chevron.click();
    };

    const triggerNativeLink = (): void => {
        const existingMenu = findShareMenu();
        if (existingMenu) {
            const linkItem = findNativeLinkItem(existingMenu);
            if (linkItem) {
                linkItem.click();
                return;
            }
        }

        const group = findShareButtonGroup();
        if (!group) return;
        group.chevron.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0 }));
        group.chevron.click();

        let attempts = 0;
        const tryClick = (): void => {
            attempts++;
            const menu = findShareMenu();
            if (menu) {
                const linkItem = findNativeLinkItem(menu);
                if (linkItem) {
                    linkItem.click();
                    return;
                }
            }
            if (attempts < 12) requestAnimationFrame(tryClick);
        };
        requestAnimationFrame(tryClick);
    };

    const makeFeedbackSetter = (btn: HTMLButtonElement | null, action: CustomShareAction) => {
        return (label: string, icon: "copy" | "check"): void => {
            if (!btn || !btn.isConnected || btn.getAttribute(PRIMARY_ACTION_ATTR) !== action.id) return;
            btn.dataset.mepluhFeedbackActive = "true";
            setButtonDisplay(btn, label, icon);
            if (feedbackTimer !== undefined) window.clearTimeout(feedbackTimer);
            feedbackTimer = window.setTimeout(() => {
                delete btn.dataset.mepluhFeedbackActive;
                if (btn.isConnected && btn.getAttribute(PRIMARY_ACTION_ATTR) === action.id) {
                    const restoreLabel = (action.isNativeLink ? lastObservedNativeLinkLabel : undefined) ?? action.label;
                    setButtonDisplay(btn, restoreLabel, action.iconShape);
                }
            }, 1500);
        };
    };

    const stopBubble = (e: Event): void => {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
    };

    const openPopoverForDots = (dots: HTMLButtonElement): void => {
        const currentActionId = dots.dataset.actionId;
        if (!currentActionId || !ownActionIds.has(currentActionId)) return;

        const alreadyOpen = dots.getAttribute("data-open") === "true";
        closeAllPopovers();
        if (alreadyOpen) return;

        dots.setAttribute("data-open", "true");
        const rect = dots.getBoundingClientRect();
        const popover = document.createElement("button");
        popover.type = "button";
        popover.className = "mepluh-share-popover";
        popover.setAttribute(SET_DEFAULT_BTN_ATTR, currentActionId);
        popover.textContent = "Set as default";
        popover.style.top = `${Math.round(rect.top + rect.height / 2)}px`;
        popover.style.left = `${Math.round(rect.left - 8)}px`;
        popover.style.transform = "translate(-100%, -50%)";

        (document.body ?? document.documentElement).appendChild(popover);
    };

    const attachSetDefaultDots = (host: HTMLElement, actionId: string): void => {
        const existing = host.querySelector<HTMLButtonElement>(":scope > .mepluh-share-dots");
        if (existing) {
            existing.dataset.actionId = actionId;
            return;
        }

        const dots = document.createElement("button");
        dots.type = "button";
        dots.className = "mepluh-share-dots";
        dots.dataset.actionId = actionId;
        dots.title = "More options";
        dots.setAttribute("aria-label", "More options");
        dots.innerHTML = DOTS_SVG;

        host.appendChild(dots);
    };

    const getCleanItemLabel = (item: HTMLElement): string => {
        const clone = item.cloneNode(true) as HTMLElement;
        clone.querySelectorAll(".mepluh-share-dots, .mepluh-share-popover").forEach(el => el.remove());
        return (clone.textContent ?? "").trim();
    };

    let lastObservedNativeLinkLabel: string | undefined;

    const syncMenu = (menu: HTMLElement): void => {
        const ownIds = new Set(config.actions.map(a => a.id));
        // Clean up any custom items belonging to a different media type
        menu.querySelectorAll<HTMLElement>(`[${MENU_ITEM_ATTR}]`).forEach(el => {
            const id = el.getAttribute(MENU_ITEM_ATTR);
            if (id && !ownIds.has(id)) el.remove();
        });

        const activeAction = getActionById(activeDefaultId);
        if (activeAction) {
            menu.setAttribute(OVERRIDE_ACTIVE_ATTR, "true");
        } else {
            menu.removeAttribute(OVERRIDE_ACTIVE_ATTR);
        }

        // Enhance native Create Link / Copy Link item with Set as default + consistent link icon
        const linkAction = config.actions.find(action => action.isNativeLink);
        const nativeLinkItem = findNativeLinkItem(menu);
        if (linkAction && nativeLinkItem) {
            const observed = getCleanItemLabel(nativeLinkItem);
            if (observed) lastObservedNativeLinkLabel = observed;
            nativeLinkItem.setAttribute(ENHANCED_LINK_ATTR, linkAction.id);
            const linkIcon = nativeLinkItem.querySelector<HTMLElement>('[data-slot="standard-icon"]');
            if (linkIcon && linkIcon.getAttribute("data-shape") !== linkAction.iconShape) {
                linkIcon.setAttribute("data-shape", linkAction.iconShape);
                linkIcon.style.maskImage = `url("./src/assets/icons/standard/${linkAction.iconShape}.svg")`;
            }
            if (activeDefaultId === linkAction.id) {
                nativeLinkItem.setAttribute(ACTIVE_DEFAULT_ATTR, "true");
            } else {
                nativeLinkItem.removeAttribute(ACTIVE_DEFAULT_ATTR);
            }
            attachSetDefaultDots(nativeLinkItem, linkAction.id);
        }

        // Inject custom menu items (non-nativeLink actions) right after Create Link / Copy Link row
        const customActions = config.actions.filter(action => !action.isNativeLink);
        const nativeTemplate = nativeLinkItem ?? menu.querySelector<HTMLElement>(`[role="menuitem"]:not([${MENU_ITEM_ATTR}])`);
        let anchor: Element | null = nativeTemplate;
        if (anchor && anchor.parentElement && anchor.parentElement !== menu && anchor.parentElement.parentElement === menu) {
            anchor = anchor.parentElement;
        }

        for (const action of customActions) {
            let item = menu.querySelector<HTMLElement>(`[${MENU_ITEM_ATTR}="${action.id}"]`);
            if (!item) {
                item = document.createElement("div");
                item.setAttribute("role", "menuitem");
                item.tabIndex = 0;
                item.className = "mepluh-share-item";
                item.setAttribute(MENU_ITEM_ATTR, action.id);
                const iconSpan = createIconSpan(action.iconShape);
                item.appendChild(iconSpan);
                const textSpan = document.createElement("span");
                textSpan.textContent = action.label;
                item.appendChild(textSpan);
                matchNativeMenuItemMetrics(item, iconSpan, nativeTemplate);

                item.addEventListener("click", event => {
                    const target = event.target as Element | null;
                    if (target?.closest(".mepluh-share-dots") || target?.closest(".mepluh-share-popover")) return;
                    event.preventDefault();
                    event.stopPropagation();
                    closeAllPopovers();
                    const group = findShareButtonGroup();
                    void action.execute({
                        triggerNativeLink,
                        setFeedback: makeFeedbackSetter(group?.primary ?? null, action)
                    });
                    // Close dropdown cleanly without dispatching Escape (which could close the clip viewer)
                    closeShareMenu();
                });

                if (anchor?.parentElement === menu) {
                    anchor.insertAdjacentElement("afterend", item);
                } else {
                    menu.prepend(item);
                }
            }

            if (activeDefaultId === action.id) {
                item.setAttribute(ACTIVE_DEFAULT_ATTR, "true");
            } else {
                item.removeAttribute(ACTIVE_DEFAULT_ATTR);
            }

            attachSetDefaultDots(item, action.id);
            anchor = item;
        }
    };

    const sync = (): void => {
        injectShareStyles();
        const isActive = config.isActiveMedia();
        const group = findShareButtonGroup();

        if (!isActive) {
            // Only restore buttons owned by THIS controller's actions
            if (group) {
                const currentId = group.primary.getAttribute(PRIMARY_ACTION_ATTR);
                if (currentId && config.actions.some(a => a.id === currentId)) {
                    restorePrimaryButton(group.primary);
                }
            }
            return;
        }

        const menu = findShareMenu();
        if (menu) {
            syncMenu(menu);
        } else {
            closeAllPopovers();
        }

        const activeAction = getActionById(activeDefaultId);
        if (group) {
            if (activeAction) {
                const labelOverride = activeAction.isNativeLink ? lastObservedNativeLinkLabel : undefined;
                applyPrimaryButton(group.primary, activeAction, labelOverride);
            } else {
                const currentId = group.primary.getAttribute(PRIMARY_ACTION_ATTR);
                if (currentId && config.actions.some(a => a.id === currentId)) {
                    restorePrimaryButton(group.primary);
                }
            }
        }
    };

    const isOwnOverlayControl = (target: Element | null): boolean => {
        if (!target) return false;
        const dots = target.closest<HTMLButtonElement>(".mepluh-share-dots");
        if (dots?.dataset.actionId && ownActionIds.has(dots.dataset.actionId)) return true;
        const popover = target.closest<HTMLButtonElement>(`[${SET_DEFAULT_BTN_ATTR}]`);
        const popId = popover?.getAttribute(SET_DEFAULT_BTN_ATTR);
        return Boolean(popId && ownActionIds.has(popId));
    };

    capturePointerDown = (event: PointerEvent): void => {
        if (!config.isActiveMedia()) return;
        const target = event.target instanceof Element ? event.target : null;
        if (!target) return;

        // 1. Handle clicks on our own "Set as default" popover BEFORE document/BaseUI outside-press sees it
        const popover = target.closest<HTMLButtonElement>(`[${SET_DEFAULT_BTN_ATTR}]`);
        if (popover) {
            const actionId = popover.getAttribute(SET_DEFAULT_BTN_ATTR);
            if (actionId && ownActionIds.has(actionId)) {
                stopBubble(event);
                activeDefaultId = actionId;
                writeSavedDefault(config.storageKey, actionId);
                closeAllPopovers();
                sync();
            }
            return;
        }

        // 2. Handle clicks on our own kebab (⋮) button BEFORE menuitem / BaseUI sees it
        const dots = target.closest<HTMLButtonElement>(".mepluh-share-dots");
        if (dots) {
            if (dots.dataset.actionId && ownActionIds.has(dots.dataset.actionId)) {
                stopBubble(event);
                openPopoverForDots(dots);
            }
            return;
        }

        // 3. Clicking elsewhere closes our custom popover
        closeAllPopovers();

        // 4. Detect Medal's native "Set as default" button press
        const clickable = target.closest("button, [role='menuitem'], div");
        if (clickable && (clickable.textContent ?? "").trim().toLowerCase() === "set as default") {
            activeDefaultId = "native";
            writeSavedDefault(config.storageKey, "native");
            const group = findShareButtonGroup();
            if (group) restorePrimaryButton(group.primary);
            const menu = findShareMenu();
            if (menu) {
                menu.removeAttribute(OVERRIDE_ACTIVE_ATTR);
                menu.querySelectorAll(`[${ACTIVE_DEFAULT_ATTR}]`).forEach(el => el.removeAttribute(ACTIVE_DEFAULT_ATTR));
            }
        }
    };

    captureSwallow = (event: Event): void => {
        if (!config.isActiveMedia()) return;
        const target = event.target instanceof Element ? event.target : null;
        if (isOwnOverlayControl(target)) {
            stopBubble(event);
        }
    };

    window.addEventListener("pointerdown", capturePointerDown, true);
    window.addEventListener("mousedown", captureSwallow, true);
    window.addEventListener("pointerup", captureSwallow, true);
    window.addEventListener("mouseup", captureSwallow, true);
    window.addEventListener("click", captureSwallow, true);

    const handlePrimaryClick = (event: MouseEvent): boolean => {
        if (!config.isActiveMedia()) return false;
        const target = event.target instanceof Element ? event.target : null;
        const primary = target?.closest<HTMLButtonElement>(`button[${PRIMARY_ACTION_ATTR}]`);
        if (!primary) return false;

        const actionId = primary.getAttribute(PRIMARY_ACTION_ATTR);
        const action = config.actions.find(a => a.id === actionId);
        if (!action) return false;

        event.preventDefault();
        event.stopImmediatePropagation();
        void action.execute({
            triggerNativeLink,
            setFeedback: makeFeedbackSetter(primary, action)
        });
        return true;
    };

    const handlePointerEvent = (event: PointerEvent): boolean => {
        if (!config.isActiveMedia()) return false;
        const target = event.target instanceof Element ? event.target : null;
        const primary = target?.closest<HTMLButtonElement>(`button[${PRIMARY_ACTION_ATTR}]`);
        if (!primary) return false;
        const actionId = primary.getAttribute(PRIMARY_ACTION_ATTR);
        if (!config.actions.some(a => a.id === actionId)) return false;

        event.stopImmediatePropagation();
        return true;
    };

    const destroy = (): void => {
        if (feedbackTimer !== undefined) {
            window.clearTimeout(feedbackTimer);
            feedbackTimer = undefined;
        }
        if (primaryResyncRaf !== undefined) {
            cancelAnimationFrame(primaryResyncRaf);
            primaryResyncRaf = undefined;
        }
        primaryBtnObserver?.disconnect();
        primaryBtnObserver = undefined;
        observedPrimaryBtn = null;
        if (capturePointerDown) {
            window.removeEventListener("pointerdown", capturePointerDown, true);
            capturePointerDown = undefined;
        }
        if (captureSwallow) {
            window.removeEventListener("mousedown", captureSwallow, true);
            window.removeEventListener("pointerup", captureSwallow, true);
            window.removeEventListener("mouseup", captureSwallow, true);
            window.removeEventListener("click", captureSwallow, true);
            captureSwallow = undefined;
        }
        closeAllPopovers();
        for (const action of config.actions) {
            document.querySelectorAll(`[${MENU_ITEM_ATTR}="${action.id}"]`).forEach(el => el.remove());
            document.querySelectorAll<HTMLElement>(`[${ENHANCED_LINK_ATTR}="${action.id}"]`).forEach(el => {
                el.removeAttribute(ENHANCED_LINK_ATTR);
                el.removeAttribute(ACTIVE_DEFAULT_ATTR);
                el.querySelectorAll(":scope > .mepluh-share-dots").forEach(dot => dot.remove());
            });
            document.querySelectorAll<HTMLButtonElement>(`button[${PRIMARY_ACTION_ATTR}="${action.id}"]`).forEach(btn => restorePrimaryButton(btn));
        }
    };

    return { sync, handlePrimaryClick, handlePointerEvent, destroy };
};
