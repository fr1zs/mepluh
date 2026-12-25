import type { PluginDefinition } from "@shared/plugin";
import arrowSeek from "./arrowSeek";
import autoReinject from "./autoReinject";
import compactLibrary from "./compactLibrary";
import customCss from "./customCss";
import desktopGameDetect from "./desktopGameDetect";
import devTools from "./devTools";
import featureFlags from "./featureFlags";
import hideOnlineFeatures from "./hideOnlineFeatures";
import keepEditsInGameFolder from "./keepEditsInGameFolder";
import noAds from "./noAds";
import noAutoUpdate from "./noAutoUpdate";
import noPromotions from "./noPromotions";
import noTelemetry from "./noTelemetry";
import offlinePlayback from "./offlinePlayback";
import richPresence from "./richPresence";
import screenshotZoom from "./screenshotZoom";
import settings from "./settings";
import startOnClips from "./startOnClips";
import unlockSoundAlerts from "./unlockSoundAlerts";
import videoZoom from "./videoZoom";
import windowEffects from "./windowEffects";

export const plugins: readonly PluginDefinition[] = [
    settings,
    noAds,
    noPromotions,
    hideOnlineFeatures,
    noTelemetry,
    noAutoUpdate,
    autoReinject,
    featureFlags,
    customCss,
    windowEffects,
    compactLibrary,
    richPresence,
    unlockSoundAlerts,
    videoZoom,
    arrowSeek,
    screenshotZoom,
    desktopGameDetect,
    keepEditsInGameFolder,
    offlinePlayback,
    startOnClips,
    devTools
];