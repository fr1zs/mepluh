import { definePlugin } from "@shared/plugin";
import { styles } from "@renderer/styleRegistry";
import { LiquidGlass } from "./liquidGlass";
import { backdropStyles } from "./liquidGlass/styles";
import {
    BLUR_STRENGTH_CHOICES,
    OUTLINE_INTENSITY_CHOICES,
    resolveGlassConfig,
    SURFACE_OPACITY_CHOICES,
    TINT_COLOR_CHOICES
} from "./liquidGlass/variants";

export const WINDOW_MATERIALS = [
    { value: "liquid-glass", label: "Liquid Glass (frosted + sheen)" },
    { value: "acrylic", label: "Acrylic (frosted blur)" },
    { value: "mica", label: "Mica (wallpaper tint)" },
    { value: "tabbed", label: "Tabbed Mica" }
] as const;

export type WindowMaterial = (typeof WINDOW_MATERIALS)[number]["value"];

export const NATIVE_BACKDROP: Readonly<Record<WindowMaterial, "acrylic" | "mica" | "tabbed">> = {
    "liquid-glass": "acrylic",
    acrylic: "acrylic",
    mica: "mica",
    tabbed: "tabbed"
};

const BACKDROP_STYLE_ID = "plugin:WindowEffects:backdrop";
let liquidGlass: LiquidGlass | undefined;

export default definePlugin({
    name: "WindowEffects",
    description: "Native Windows 11 backdrops (Acrylic, Mica, Tabbed) plus customizable Liquid Glass transparency, blur, tints, and light-reactive outlines.",
    category: "Appearance",
    enabledByDefault: false,
    options: {
        material: {
            type: "select",
            label: "Material",
            description: "The native Windows 11 backdrop behind Medal.",
            default: "liquid-glass",
            choices: WINDOW_MATERIALS
        },
        surfaceOpacity: {
            type: "select",
            label: "Transparency",
            description: "How transparent panels, sidebars, and cards are over the backdrop.",
            default: "medium",
            choices: SURFACE_OPACITY_CHOICES
        },
        blurStrength: {
            type: "select",
            label: "Blur strength",
            description: "Frosted backdrop blur applied to glass panels and controls.",
            default: "medium",
            choices: BLUR_STRENGTH_CHOICES
        },
        tintColor: {
            type: "select",
            label: "Glass tint",
            description: "Color tone of the frosted glass surfaces.",
            default: "neutral",
            choices: TINT_COLOR_CHOICES
        },
        outlineIntensity: {
            type: "select",
            label: "Outline brightness",
            description: "Brightness of the Liquid Glass outlines (or turn them off).",
            default: "medium",
            choices: OUTLINE_INTENSITY_CHOICES
        },
        mouseTracking: {
            type: "boolean",
            label: "Mouse-reactive sheen",
            description: "Shift the glass outline highlight toward your cursor.",
            default: true
        }
    },
    start({ options }) {
        const config = resolveGlassConfig(options);
        const material = options.material as WindowMaterial;
        const nativeMaterial = config.transparencyOff ? "none" : (NATIVE_BACKDROP[material] ?? "acrylic");
        void MepluhNative.setWindowMaterial(nativeMaterial).catch(() => {});

        if (material === "liquid-glass" || config.transparencyOff) {
            styles.delete(BACKDROP_STYLE_ID);
            liquidGlass = new LiquidGlass(config);
            if (document.body) liquidGlass.mount();
            else document.addEventListener("DOMContentLoaded", () => liquidGlass?.mount(), { once: true });
            return;
        }
        styles.set(BACKDROP_STYLE_ID, backdropStyles(config));
    },
    stop() {
        styles.delete(BACKDROP_STYLE_ID);
        liquidGlass?.unmount();
        liquidGlass = undefined;
        void MepluhNative.setWindowMaterial("none").catch(() => {});
    }
});
