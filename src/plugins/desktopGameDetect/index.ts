import { definePlugin } from "@shared/plugin";

const CONFIGURE_ID = "mepluh-desktop-game-detect-configure";
const WARNING_ID = "mepluh-desktop-game-detect-warning";
const SETTINGS_DOT_ID = "mepluh-desktop-game-detect-settings-dot";
const CONFIGURED_STORAGE_KEY = "mepluh-desktop-game-detect-configured";
const HIDE_BANNER_STORAGE_KEY = "mepluh-desktop-game-detect-hide-banner";
const SETTINGS_EVENT_NAME = "mepluh:desktop-game-detect-settings";

const ORANGE_STYLE = {
    backgroundColor: "rgba(249, 115, 22, 0.16)",
    borderColor: "rgba(249, 115, 22, 0.5)",
    color: "#fb923c"
} as const;

const GREEN_STYLE = {
    backgroundColor: "rgba(16, 185, 129, 0.16)",
    borderColor: "rgba(16, 185, 129, 0.45)",
    color: "#34d399"
} as const;

interface DetectedSettings {
    readonly monitorSelected: boolean;
    readonly monitorValue: string;
    readonly appStartOn: boolean;
    readonly switchOnGameLaunchOff: boolean;
}

type UiState = "configured" | "unconfigured";

let rafId: number | undefined;
let uiObserver: MutationObserver | undefined;
let sectionObserver: MutationObserver | undefined;
let observedSection: HTMLElement | null = null;
let settingsEventHandler: ((event: Event) => void) | undefined;
let visibilityHandler: (() => void) | undefined;
let lastStoreScanAt = 0;
let currentState: UiState = "unconfigured";
let latestAutoSettings: DetectedSettings | null = null;

const applyStyle = (el: HTMLElement, style: Record<string, string>): void => {
    for (const [key, value] of Object.entries(style)) {
        if ((el.style as unknown as Record<string, string>)[key] !== value) {
            (el.style as unknown as Record<string, string>)[key] = value;
        }
    }
};

const readSavedConfigured = (): boolean => {
    try {
        return window.localStorage?.getItem(CONFIGURED_STORAGE_KEY) === "1";
    } catch {
        return false;
    }
};

const writeSavedConfigured = (value: boolean): void => {
    try {
        if (value) {
            window.localStorage?.setItem(CONFIGURED_STORAGE_KEY, "1");
        } else {
            window.localStorage?.removeItem(CONFIGURED_STORAGE_KEY);
        }
    } catch {
        // Ignore storage restrictions
    }
};

const readHideBanner = (): boolean => {
    try {
        return window.localStorage?.getItem(HIDE_BANNER_STORAGE_KEY) === "1";
    } catch {
        return false;
    }
};

const writeHideBanner = (value: boolean): void => {
    try {
        if (value) {
            window.localStorage?.setItem(HIDE_BANNER_STORAGE_KEY, "1");
        } else {
            window.localStorage?.removeItem(HIDE_BANNER_STORAGE_KEY);
        }
    } catch {
        // Ignore storage restrictions
    }
};

const isUpdateDotActive = (): boolean => {
    try {
        return Boolean(window.MepluhNative?.isUpdateAvailable?.());
    } catch {
        return false;
    }
};

const extractSettingsFromObject = (source: unknown, depth = 0): DetectedSettings | null => {
    if (!source || typeof source !== "object" || depth > 4) return null;
    const record = source as Record<string, unknown>;

    const hasAppStart =
        typeof record.screenRecordingOnAppStart === "boolean" ||
        typeof record.autoStartScreenRecording === "boolean" ||
        typeof record.startScreenRecordingOnLaunch === "boolean";
    const hasSwitchLaunch =
        typeof record.switchToGameRecordingOnGameLaunch === "boolean" ||
        typeof record.switchToGameRecording === "boolean" ||
        typeof record.autoSwitchToGameRecording === "boolean";

    if (hasAppStart || hasSwitchLaunch) {
        const appStartOn = Boolean(
            record.screenRecordingOnAppStart ??
                record.autoStartScreenRecording ??
                record.startScreenRecordingOnLaunch ??
                false
        );
        const switchRaw =
            record.switchToGameRecordingOnGameLaunch ??
            record.switchToGameRecording ??
            record.autoSwitchToGameRecording ??
            true;
        const switchOnGameLaunchOff = !Boolean(switchRaw);

        const monitorRaw =
            record.screenRecordingMonitor ??
            record.monitorSelection ??
            record.selectedMonitor ??
            record.displayId ??
            record.monitor ??
            "";
        const monitorValue = String(monitorRaw ?? "").trim();
        const monitorSelected =
            monitorValue.length > 0 &&
            monitorValue.toLowerCase() !== "none" &&
            !monitorValue.toLowerCase().startsWith("select");

        return {
            monitorSelected,
            monitorValue,
            appStartOn,
            switchOnGameLaunchOff
        };
    }

    for (const key of ["settings", "screenRecording", "recording", "config", "state", "data"]) {
        if (key in record) {
            const nested = extractSettingsFromObject(record[key], depth + 1);
            if (nested) return nested;
        }
    }

    return null;
};

const scanGlobalStoresForSettings = (): DetectedSettings | null => {
    try {
        const win = window as unknown as Record<string, unknown>;
        for (const key of Object.keys(win)) {
            if (!/setting|record|store|state|medal/i.test(key)) continue;
            const candidate = win[key];
            if (!candidate || typeof candidate !== "object") continue;

            const direct = extractSettingsFromObject(candidate);
            if (direct) return direct;

            const getter = (candidate as { getState?: () => unknown }).getState;
            if (typeof getter === "function") {
                const fromStore = extractSettingsFromObject(getter());
                if (fromStore) return fromStore;
            }
        }
    } catch {
        // Ignore restricted globals
    }
    return null;
};

const getDomSettingStates = (): DetectedSettings | null => {
    const monitorInput = document.querySelector("#monitor-selection input") as HTMLInputElement | null;
    const monitorLabel = document.querySelector('#monitor-selection [data-slot="select-value"]')?.textContent?.trim() ?? "";
    const startSwitch = document.querySelector('#screen-recording-on-app-start [role="switch"]');
    const launchSwitch = document.querySelector('#switch-to-game-recording-on-game-launch [role="switch"]');
    if (!startSwitch || !launchSwitch) return null;

    const monitorValue = monitorInput?.value?.trim() || monitorLabel;
    const monitorSelected =
        monitorValue.length > 0 &&
        monitorValue.toLowerCase() !== "none" &&
        !monitorLabel.toLowerCase().startsWith("select");

    return {
        monitorSelected,
        monitorValue,
        appStartOn: startSwitch.getAttribute("aria-checked") === "true",
        switchOnGameLaunchOff: launchSwitch.getAttribute("aria-checked") === "false"
    };
};

const getSettingStates = (): DetectedSettings | null => {
    const domSettings = getDomSettingStates();
    if (domSettings) {
        latestAutoSettings = domSettings;
        return domSettings;
    }

    if (latestAutoSettings !== null || readSavedConfigured()) {
        return latestAutoSettings;
    }

    const now = Date.now();
    if (now - lastStoreScanAt >= 2000) {
        lastStoreScanAt = now;
        const storeSettings = scanGlobalStoresForSettings();
        if (storeSettings) {
            latestAutoSettings = storeSettings;
            return storeSettings;
        }
    }

    return latestAutoSettings;
};

const formatStepStatus = (completed: boolean | null, labelHtml: string): string => {
    if (completed === true) {
        return `<div><span style="color:#34d399;font-weight:700;">✓</span> ${labelHtml}</div>`;
    }
    if (completed === false) {
        return `<div><span style="color:#f87171;font-weight:700;">✗</span> ${labelHtml}</div>`;
    }
    return `<div>• ${labelHtml}</div>`;
};

const buildBannerHtml = (settings: DetectedSettings | null, state: UiState): string => {
    const monitorOk = state === "configured" ? true : settings ? settings.monitorSelected : null;
    const appStartOk = state === "configured" ? true : settings ? settings.appStartOn : null;
    const switchOffOk = state === "configured" ? true : settings ? settings.switchOnGameLaunchOff : null;
    const headingText =
        state === "configured" ? "DesktopGameDetect is configured." : "For DesktopGameDetect to work properly:";

    return [
        `<div><strong>${headingText}</strong></div>`,
        formatStepStatus(monitorOk, "Select a monitor under &quot;Monitor Selection&quot;"),
        formatStepStatus(appStartOk, "Turn <strong>ON</strong> &quot;Screen Recording On App Start&quot;"),
        formatStepStatus(switchOffOk, "Turn <strong>OFF</strong> &quot;Switch To Game Recording On Game Launch&quot;"),
        "<div>( This makes Medal desktop record instead of game record, while still categorizing under the running game )</div>"
    ].join("");
};

const resolveUiState = (settings: DetectedSettings | null): UiState => {
    if (!settings) {
        return readSavedConfigured() ? "configured" : currentState;
    }

    const isConfigured = settings.monitorSelected && settings.appStartOn && settings.switchOnGameLaunchOff;
    writeSavedConfigured(isConfigured);
    currentState = isConfigured ? "configured" : "unconfigured";
    return currentState;
};

const getStyleForState = (state: UiState) => (state === "configured" ? GREEN_STYLE : ORANGE_STYLE);

const ensureBoxStructure = (box: HTMLDivElement): { body: HTMLDivElement; toggleRow: HTMLLabelElement; checkbox: HTMLInputElement } => {
    let body = box.querySelector("[data-mepluh-body]") as HTMLDivElement | null;
    if (!body) {
        body = document.createElement("div");
        body.setAttribute("data-mepluh-body", "1");
        body.className = "flex flex-col gap-1";
        box.appendChild(body);
    }

    let toggleRow = box.querySelector("[data-mepluh-toggle-row]") as HTMLLabelElement | null;
    if (!toggleRow) {
        toggleRow = document.createElement("label");
        toggleRow.setAttribute("data-mepluh-toggle-row", "1");
        toggleRow.className = "mt-1 flex cursor-pointer items-center gap-2 text-xs font-normal opacity-90 select-none";

        const input = document.createElement("input");
        input.type = "checkbox";
        input.className = "cursor-pointer";
        input.addEventListener("change", () => {
            writeHideBanner(input.checked);
            runUiSync();
        });

        const text = document.createElement("span");
        text.textContent = "Keep my current settings and hide the banner";

        toggleRow.append(input, text);
        box.appendChild(toggleRow);
    }

    const checkbox = toggleRow.querySelector('input[type="checkbox"]') as HTMLInputElement;
    return { body, toggleRow, checkbox };
};

const syncSectionObserver = (section: HTMLElement | null): void => {
    if (section === observedSection) return;
    sectionObserver?.disconnect();
    sectionObserver = undefined;
    observedSection = section;
    if (!section) return;
    sectionObserver = new MutationObserver(scheduleUiSync);
    sectionObserver.observe(section, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["aria-checked", "value", "data-state"]
    });
};

const runUiSync = (): void => {
    rafId = undefined;
    if (document.hidden) return;

    try {
        const section = document.getElementById("screen-recording-section");
        syncSectionObserver(section);

        const settings = getSettingStates();
        const state = resolveUiState(settings);
        const hidden = readHideBanner();
        const hideSidebarBanner = state === "unconfigured" && hidden;
        const dgdNeedsDot = state === "unconfigured" && !hidden;
        const updateNeedsDot = isUpdateDotActive();
        const activeStyle = getStyleForState(state);
        const badgeText = state === "configured" ? "✓" : "Configure";

        const settingsIcons = document.querySelectorAll('span[data-shape="settings-filled"]');
        for (const iconEl of settingsIcons) {
            if (iconEl.closest('[data-slot="tab-page"]')) continue;
            const container = iconEl.closest("div.grid.place-content-center") as HTMLElement | null;
            if (!container) continue;
            container.style.position = "relative";

            let dot = container.querySelector('[data-mepluh-settings-dot="true"]') as HTMLElement | null;
            if (!dot) {
                dot = container.querySelector(`#${SETTINGS_DOT_ID}`) as HTMLElement | null;
            }

            if (dgdNeedsDot || updateNeedsDot) {
                if (!dot) {
                    dot = document.createElement("span");
                    dot.id = SETTINGS_DOT_ID;
                    dot.setAttribute("data-mepluh-settings-dot", "true");
                    container.appendChild(dot);
                }
                dot.className = "pointer-events-none absolute top-1 right-1 size-2 rounded-full";
                dot.style.display = "block";
                dot.style.width = "8px";
                dot.style.height = "8px";
                dot.style.backgroundColor = ORANGE_STYLE.color;
                dot.style.border = "none";
            } else if (dot) {
                dot.style.display = "none";
            }
        }

        const settingsContainer = document.querySelector('[data-testid="settings-page-container"]');
        if (settingsContainer) {
            const navItems = settingsContainer.querySelectorAll("div.cursor-pointer.rounded-lg.px-4.py-1\\.5");
            for (const el of navItems) {
                const label = Array.from(el.childNodes)
                    .filter(node => node.nodeType === Node.TEXT_NODE)
                    .map(node => node.textContent ?? "")
                    .join("")
                    .trim();

                if (label === "Screen Recording") {
                    let badge = el.querySelector(`#${CONFIGURE_ID}`) as HTMLElement | null;
                    if (!badge) {
                        badge = document.createElement("span");
                        badge.id = CONFIGURE_ID;
                        badge.className = "ml-auto inline-flex shrink-0 items-center rounded-md border px-2 py-0.5 font-semibold leading-none";
                        badge.style.fontSize = "11px";
                        el.appendChild(badge);
                    }
                    badge.style.display = hideSidebarBanner ? "none" : "inline-flex";
                    if (!hideSidebarBanner) {
                        applyStyle(badge, activeStyle);
                        if (badge.textContent !== badgeText) {
                            badge.textContent = badgeText;
                        }
                    }
                }
            }
        }

        if (section && section.parentElement) {
            const parent = section.parentElement;
            let box = document.getElementById(WARNING_ID) as HTMLDivElement | null;
            if (!box) {
                box = document.createElement("div");
                box.id = WARNING_ID;
                box.className = "mt-3 flex w-full flex-col gap-2 rounded-lg border px-4 py-3 text-sm font-medium leading-relaxed";
            }
            if (box.parentElement !== parent || box.previousElementSibling !== section) {
                parent.insertBefore(box, section.nextSibling);
            }

            box.style.display = "flex";
            applyStyle(box, activeStyle);

            const { body, toggleRow, checkbox } = ensureBoxStructure(box);
            const nextBodyHtml = buildBannerHtml(settings, state);
            if (body.innerHTML !== nextBodyHtml) {
                body.innerHTML = nextBodyHtml;
            }

            const showToggle = state === "unconfigured";
            toggleRow.style.display = showToggle ? "flex" : "none";
            if (showToggle && checkbox.checked !== hidden) {
                checkbox.checked = hidden;
            }
        }
    } catch {
        // Ignore transient DOM states during route transitions
    }
};

const scheduleUiSync = (): void => {
    if (document.hidden || rafId !== undefined) return;
    rafId = requestAnimationFrame(runUiSync);
};

const startUiWatcher = (): void => {
    scheduleUiSync();
    const target = document.getElementById("root") ?? document.body ?? document.documentElement;
    if (target) {
        uiObserver = new MutationObserver(mutations => {
            if (document.hidden) return;
            for (const mutation of mutations) {
                if (mutation.addedNodes.length > 0 || mutation.removedNodes.length > 0) {
                    scheduleUiSync();
                    return;
                }
            }
        });
        uiObserver.observe(target, {
            childList: true,
            subtree: true
        });
    }

    settingsEventHandler = (event: Event) => {
        const detail = (event as CustomEvent<Partial<DetectedSettings>>).detail;
        if (detail && typeof detail.appStartOn === "boolean" && typeof detail.switchOnGameLaunchOff === "boolean") {
            const monitorValue = String(detail.monitorValue ?? "").trim();
            latestAutoSettings = {
                monitorSelected:
                    typeof detail.monitorSelected === "boolean"
                        ? detail.monitorSelected
                        : monitorValue.length > 0 && monitorValue.toLowerCase() !== "none",
                monitorValue,
                appStartOn: detail.appStartOn,
                switchOnGameLaunchOff: detail.switchOnGameLaunchOff
            };
            scheduleUiSync();
        }
    };
    window.addEventListener(SETTINGS_EVENT_NAME, settingsEventHandler);

    visibilityHandler = () => {
        if (!document.hidden) scheduleUiSync();
    };
    document.addEventListener("visibilitychange", visibilityHandler);
};

const stopUiWatcher = (): void => {
    if (rafId !== undefined) {
        cancelAnimationFrame(rafId);
        rafId = undefined;
    }
    uiObserver?.disconnect();
    uiObserver = undefined;
    sectionObserver?.disconnect();
    sectionObserver = undefined;
    observedSection = null;
    if (settingsEventHandler) {
        window.removeEventListener(SETTINGS_EVENT_NAME, settingsEventHandler);
        settingsEventHandler = undefined;
    }
    if (visibilityHandler) {
        document.removeEventListener("visibilitychange", visibilityHandler);
        visibilityHandler = undefined;
    }
    document.getElementById(CONFIGURE_ID)?.remove();
    document.getElementById(WARNING_ID)?.remove();
    if (!isUpdateDotActive()) {
        document.getElementById(SETTINGS_DOT_ID)?.remove();
    }
};

export default definePlugin({
    name: "DesktopGameDetect",
    description: "Categorizes Screen Recording clips under the running game whenever Medal detects a game alongside desktop capture.",
    category: "Experimental",
    enabledByDefault: true,
    start() {
        if (typeof document === "undefined") return;
        if (document.readyState === "loading") {
            document.addEventListener("DOMContentLoaded", startUiWatcher, { once: true });
        } else {
            startUiWatcher();
        }
    },
    stop() {
        if (typeof document === "undefined") return;
        document.removeEventListener("DOMContentLoaded", startUiWatcher);
        stopUiWatcher();
    },
    patches: [
        {
            find: /\{currentGameToDisplay:\i,recorderMode:\i\}/,
            replacement: [
                {
                    match: /(\i)=\(\{currentGameToDisplay:(\i),recorderMode:(\i)\}\)=>\{const\[(\i),(\i)\]=\(0,(\i)\.useState\)\(!1\),\[(\i),(\i)\]=\(0,\6\.useState\)\(null\),\{api:(\i)\}=(\i)\(\),\{currentData:(\i)\}=\9\.useGetCategoryPreviewBySlugQuery\(\2\?\.slug\?\?(\i)\),(\i)=\11\?\.steamGame\?\.libraryHeroUrl\|\|\2\?\.categoryThumbnail,/,
                    replace:
                        "$1=({currentGameToDisplay:$2,recorderMode:$3,bannerCategory:_bc})=>{const[$4,$5]=(0,$6.useState)(!1),[$7,$8]=(0,$6.useState)(null),{api:$9}=$10(),_be=_bc??$2,{currentData:$11}=$9.useGetCategoryPreviewBySlugQuery(_be?.slug??$12),$13=$11?.steamGame?.libraryHeroUrl||_be?.categoryThumbnail,"
                },
                {
                    match: /(currentCategoryId:(\i),currentGameModeId:\i\}\)=>\{[^]*?,(\i)=\i\(\),\{offline:(\i)\}=\i\(\),(\i)=(\i)\("recorder\.state"\)\?\.meta;\(0,(\i)\.useEffect\)\(\(\)=>\{\2&&!\4&&(\i)\(\[\2\]\)\},\[\2,\4\]\);)([^]*?)\(0,(\i)\.jsx\)\((\i),\{currentGameToDisplay:(\i),recorderMode:(\i)\}\)/,
                    replace:
                        '$1const _gs=$6("gameState"),_dg=(String($2)==="4533"||String($2)==="1b7CpvXVSuB")?_gs?.contexts?.find(c=>c?.type==="CATEGORY"&&c.externalId&&String(c.externalId)!=="4533"&&String(c.externalId)!=="1b7CpvXVSuB"):null,_dgId=_dg?.externalId;(0,$7.useEffect)(()=>{_dgId&&!$4&&$8([_dgId])},[_dgId,$4]);const _bc=_dgId?$3[_dgId]??{categoryId:_dgId,categoryName:_dg?.name}:null;$9(0,$10.jsx)($11,{currentGameToDisplay:$12,recorderMode:$13,bannerCategory:$12?_bc:null})'
                }
            ]
        }
    ],
    mainPatches: [
        {
            find: 'emit("gameStateChange",',
            replacement: {
                match: /emit\("gameStateChange",(\i)\)/,
                replace: 'emit("gameStateChange",globalThis.__mepluhGameState=$1)'
            }
        },
        {
            find: "exportStatsDuration:",
            replacement: [
                {
                    match: /async function (\i)\((\i)\)\{const\{createdAt:(\i)=Date\.now\(\),gameCategoryId:/,
                    replace:
                        'async function $1($2){if($2&&(!$2.gameCategoryId||String($2.gameCategoryId)==="4533"||String($2.gameCategoryId)==="1b7CpvXVSuB")){const _g=($2.gameState?.contexts??globalThis.__mepluhGameState?.contexts??[]).find(c=>c?.type==="CATEGORY"&&c.externalId&&String(c.externalId)!=="4533"&&String(c.externalId)!=="1b7CpvXVSuB");if(_g?.externalId)$2={...$2,gameCategoryId:_g.externalId,captionName:_g.name??$2.captionName}}const{createdAt:$3=Date.now(),gameCategoryId:'
                },
                {
                    match: /(let (\i)=\i,(\i)=\i;)(if\(\2&&(\i)!=="session"\|\|\3\)\{const \i=await \i\(\i\.FileRename\);if\(\i\)try\{const \i=await \i\("User",null\),\i=\i\(\i,\{game:\(await (\i)\((\i)\)\)\?\.categoryName\?\?(\i),createdAt:\i,username:\i\?\.userName\}\),\i=await (\i)\((\i)\.default\.join\(\i\.default\.dirname\((\i)\),\i\+\i\.default\.extname\(\i\)\)\);await (\i)\.default\.rename\(\i,)/,
                    replace:
                        '$1if($11&&$5!=="session"&&String($7)!=="4533"&&String($7)!=="1b7CpvXVSuB"){try{const _gn=(await $6($7))?.categoryName??$8,_dir=$10.default.dirname($11),_base=$10.default.basename(_dir).toLowerCase();if(_gn&&(_base==="screen recording"||_base==="screen capture"||_base==="desktop capture")){const _safe=_gn.replace(/[<>:"/\\\\|?*\\x00-\\x1f]/g,"").replace(/\\.+$/,"").trim();if(_safe){const _targetDir=$10.default.join($10.default.dirname(_dir),_safe);await $12.default.mkdir(_targetDir,{recursive:!0});const _compact=_safe.replace(/[^a-zA-Z0-9]/g,""),_origName=$10.default.basename($11),_newName=_compact?_origName.replace(/^MedalTV(?:ScreenRecording|ScreenCapture|DesktopCapture)(?=\\d)/i,"MedalTV"+_compact):_origName;const _dest=await $9($10.default.join(_targetDir,_newName));await $12.default.rename($11,_dest);$11=_dest;$2&&($2=$11);$3&&($3=$11)}}}catch(_e){console.error("[DesktopGameDetect] rename failed:",_e)}}$4'
                }
            ]
        }
    ]
});