export const GLASS_VARIANTS = [
    { value: "regular", label: "Regular (adaptive, legible)" },
    { value: "clear", label: "Clear (maximum transparency)" }
] as const;

export type GlassVariant = (typeof GLASS_VARIANTS)[number]["value"];

export const SURFACE_OPACITY_CHOICES = [
    { value: "off", label: "Off (keep theme background)" },
    { value: "ultra-clear", label: "Ultra Clear (12%)" },
    { value: "light", label: "Light (22%)" },
    { value: "medium", label: "Balanced (36%)" },
    { value: "frosted", label: "Frosted (52%)" },
    { value: "heavy", label: "Heavy (68%)" }
] as const;

export const BLUR_STRENGTH_CHOICES = [
    { value: "none", label: "None (0px)" },
    { value: "subtle", label: "Subtle (8px)" },
    { value: "medium", label: "Medium (18px)" },
    { value: "strong", label: "Strong (28px)" },
    { value: "ultra", label: "Ultra (40px)" }
] as const;

export const TINT_COLOR_CHOICES = [
    { value: "neutral", label: "Neutral (pure dark gray)" },
    { value: "obsidian", label: "Obsidian (deep black)" },
    { value: "midnight", label: "Midnight (cool slate)" },
    { value: "warm", label: "Warm Charcoal" },
    { value: "frost", label: "Light Frost" }
] as const;

export const DROPDOWN_OPACITY_CHOICES = [
    { value: "translucent", label: "Translucent (68%)" },
    { value: "balanced", label: "Balanced (80%)" },
    { value: "high", label: "High Readability (92%)" },
    { value: "solid", label: "Nearly Solid (97%)" }
] as const;

export const CLIP_BACKDROP_DIM_CHOICES = [
    { value: "minimal", label: "Minimal (15%)" },
    { value: "light", label: "Light (30%)" },
    { value: "medium", label: "Medium (50%)" },
    { value: "dark", label: "Dark (72%)" }
] as const;

export const OUTLINE_INTENSITY_CHOICES = [
    { value: "off", label: "Off" },
    { value: "subtle", label: "Subtle" },
    { value: "medium", label: "Medium" },
    { value: "bright", label: "Bright" }
] as const;

export interface VariantTuning {
    readonly blur: number;
    readonly saturation: number;
    readonly tint: string;
    readonly surfaceTint: string;
    readonly elevatedTint: string;
    readonly dispersion: number;
    readonly rimOpacity: number;
}

export interface GlassConfig {
    readonly variant: GlassVariant;
    readonly transparencyOff: boolean;
    readonly rgb: string;
    readonly elevatedRgb: string;
    readonly tintAlpha: number;
    readonly surfaceAlpha: number;
    readonly elevatedAlpha: number;
    readonly blurPx: number;
    readonly saturationPct: number;
    readonly dropdownAlpha: number;
    readonly clipBackdropAlpha: number;
    readonly clipPanelAlpha: number;
    readonly controlsAlpha: number;
    readonly rimOpacity: number;
    readonly rimBaseOpacity: number;
    readonly showOutlines: boolean;
    readonly windowOutline: boolean;
    readonly cardOutlines: boolean;
    readonly sidebarOutlines: boolean;
    readonly mouseTracking: boolean;
}

export const VARIANT_TUNING: Readonly<Record<GlassVariant, VariantTuning>> = {
    regular: {
        blur: 2.4,
        saturation: 1.5,
        tint: "rgb(18 18 18 / 0.28)",
        surfaceTint: "rgb(18 18 18 / 0.36)",
        elevatedTint: "rgb(26 26 26 / 0.48)",
        dispersion: 0.035,
        rimOpacity: 0.65
    },
    clear: {
        blur: 1.2,
        saturation: 1.3,
        tint: "rgb(18 18 18 / 0.12)",
        surfaceTint: "rgb(18 18 18 / 0.16)",
        elevatedTint: "rgb(26 26 26 / 0.28)",
        dispersion: 0.05,
        rimOpacity: 0.85
    }
};

const TINT_RGB: Readonly<Record<string, readonly [base: string, elevated: string]>> = {
    neutral: ["18 18 18", "26 26 26"],
    obsidian: ["8 8 8", "16 16 16"],
    midnight: ["16 20 28", "24 30 42"],
    warm: ["24 21 19", "34 30 27"],
    frost: ["42 42 46", "56 56 62"]
};

const SURFACE_ALPHA: Readonly<Record<string, number>> = {
    "ultra-clear": 0.12,
    light: 0.22,
    medium: 0.36,
    frosted: 0.52,
    heavy: 0.68
};

const BLUR_PX: Readonly<Record<string, number>> = {
    none: 0,
    subtle: 8,
    medium: 18,
    strong: 28,
    ultra: 40
};

const DROPDOWN_ALPHA: Readonly<Record<string, number>> = {
    translucent: 0.68,
    balanced: 0.8,
    high: 0.92,
    solid: 0.97
};

const CLIP_DIM_ALPHA: Readonly<Record<string, number>> = {
    minimal: 0.15,
    light: 0.3,
    medium: 0.5,
    dark: 0.72
};

const OUTLINE_LEVELS: Readonly<Record<string, readonly [peak: number, base: number]>> = {
    off: [0, 0],
    subtle: [0.35, 0.1],
    medium: [0.65, 0.18],
    bright: [0.9, 0.28]
};

export const isGlassVariant = (value: string): value is GlassVariant => GLASS_VARIANTS.some(variant => variant.value === value);

export interface GlassOptionsInput {
    readonly material: string;
    readonly surfaceOpacity: string;
    readonly blurStrength: string;
    readonly tintColor: string;
    readonly outlineIntensity: string;
    readonly mouseTracking: boolean;
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

export const resolveGlassConfig = (options: GlassOptionsInput): GlassConfig => {
    const transparencyOff = options.surfaceOpacity === "off";
    const [rgb, elevatedRgb] = TINT_RGB[options.tintColor] ?? TINT_RGB.neutral!;
    const baseSurfaceAlpha = transparencyOff ? 1 : (SURFACE_ALPHA[options.surfaceOpacity] ?? 0.36);
    const materialScale = options.material === "mica" ? 0.65 : options.material === "tabbed" ? 0.85 : 1;
    const surfaceAlpha = transparencyOff ? 1 : Number(clamp01(baseSurfaceAlpha * materialScale).toFixed(2));
    const variant: GlassVariant = !transparencyOff && surfaceAlpha <= 0.22 ? "clear" : "regular";
    const titlebarScale = options.material === "tabbed" ? 1.15 : options.material === "mica" ? 0.45 : 0.78;
    const tintAlpha = Number(clamp01(surfaceAlpha * titlebarScale).toFixed(2));
    const elevatedAlpha = Number(clamp01(surfaceAlpha + (options.material === "tabbed" ? 0.2 : 0.14)).toFixed(2));
    const rawBlur = BLUR_PX[options.blurStrength] ?? 18;
    const blurPx = options.material === "mica" || options.material === "tabbed" ? Math.round(rawBlur * 0.5) : rawBlur;
    const [rimOpacity, rimBaseOpacity] = OUTLINE_LEVELS[options.outlineIntensity] ?? OUTLINE_LEVELS.medium!;

    return {
        variant,
        transparencyOff,
        rgb,
        elevatedRgb,
        tintAlpha,
        surfaceAlpha,
        elevatedAlpha,
        blurPx,
        saturationPct: options.material === "acrylic" ? 160 : variant === "clear" ? 130 : 145,
        dropdownAlpha: variant === "clear" ? 0.84 : 0.92,
        clipBackdropAlpha: variant === "clear" ? 0.22 : 0.32,
        clipPanelAlpha: Number(clamp01(Math.max(surfaceAlpha + 0.28, 0.54)).toFixed(2)),
        controlsAlpha: Number(clamp01(Math.max(surfaceAlpha + 0.34, 0.62)).toFixed(2)),
        rimOpacity,
        rimBaseOpacity,
        showOutlines: rimOpacity > 0,
        windowOutline: rimOpacity > 0,
        cardOutlines: true,
        sidebarOutlines: true,
        mouseTracking: options.mouseTracking
    };
};
