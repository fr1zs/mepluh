import { normalizeHexColor } from "@shared/themes";
import { medalUi } from "../../medal/components";
import type { ThemeManager } from "../../themeManager";

interface AccentColorDialogProps {
    readonly themes: ThemeManager;
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
}

interface Hsv {
    readonly h: number; // 0..360
    readonly s: number; // 0..1
    readonly v: number; // 0..1
}

const PRESETS = [
    { name: "Medal Red", hex: "#f5455c" },
    { name: "Rose", hex: "#fb7185" },
    { name: "Orange", hex: "#f97316" },
    { name: "Amber", hex: "#f59e0b" },
    { name: "Emerald", hex: "#10b981" },
    { name: "Teal", hex: "#14b8a6" },
    { name: "Sky", hex: "#38bdf8" },
    { name: "Blue", hex: "#3b82f6" },
    { name: "Indigo", hex: "#6366f1" },
    { name: "Mauve", hex: "#cba6f7" },
    { name: "Pink", hex: "#ec4899" },
    { name: "Silver", hex: "#e5e7eb" }
] as const;

const DEFAULT_FALLBACK = "#f5455c";

const clamp = (value: number, min: number, max: number): number => Math.min(Math.max(value, min), max);

const hexToHsv = (hex: string): Hsv => {
    const clean = hex.replace("#", "");
    const r = Number.parseInt(clean.slice(0, 2), 16) / 255;
    const g = Number.parseInt(clean.slice(2, 4), 16) / 255;
    const b = Number.parseInt(clean.slice(4, 6), 16) / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const d = max - min;
    let h = 0;
    if (d !== 0) {
        if (max === r) h = ((g - b) / d) % 6;
        else if (max === g) h = (b - r) / d + 2;
        else h = (r - g) / d + 4;
        h = Math.round(h * 60);
        if (h < 0) h += 360;
    }
    const s = max === 0 ? 0 : d / max;
    return { h, s, v: max };
};

const hsvToHex = ({ h, s, v }: Hsv): string => {
    const hue = ((h % 360) + 360) % 360;
    const c = v * s;
    const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
    const m = v - c;
    let r = 0;
    let g = 0;
    let b = 0;
    if (hue < 60) [r, g, b] = [c, x, 0];
    else if (hue < 120) [r, g, b] = [x, c, 0];
    else if (hue < 180) [r, g, b] = [0, c, x];
    else if (hue < 240) [r, g, b] = [0, x, c];
    else if (hue < 300) [r, g, b] = [x, 0, c];
    else [r, g, b] = [c, 0, x];
    const toByte = (n: number): string => Math.round(clamp(n + m, 0, 1) * 255).toString(16).padStart(2, "0");
    return `#${toByte(r)}${toByte(g)}${toByte(b)}`;
};

const readCurrentBrandHex = (): string => {
    try {
        const probe = document.createElement("span");
        probe.style.color = "var(--color-brand-primary-500)";
        probe.style.display = "none";
        document.body?.appendChild(probe);
        const resolved = getComputedStyle(probe).color;
        probe.remove();

        const canvas = document.createElement("canvas");
        canvas.width = 1;
        canvas.height = 1;
        const ctx = canvas.getContext("2d");
        if (ctx && resolved) {
            ctx.clearRect(0, 0, 1, 1);
            ctx.fillStyle = resolved;
            ctx.fillRect(0, 0, 1, 1);
            const data = ctx.getImageData(0, 0, 1, 1).data;
            if ((data[3] ?? 0) > 0) {
                const toHex = (n: number): string => n.toString(16).padStart(2, "0");
                return `#${toHex(data[0] ?? 245)}${toHex(data[1] ?? 69)}${toHex(data[2] ?? 92)}`;
            }
        }
    } catch {
        // Fallback
    }
    return DEFAULT_FALLBACK;
};

export const AccentColorDialog = ({ themes, open, onOpenChange }: AccentColorDialogProps) => {
    const { React, components } = medalUi();
    const { Dialog, DialogContent, DialogTitle, DialogDescription, DialogFooter, Button } = components;

    const initialHex = themes.accentColor ?? readCurrentBrandHex();
    const [hsv, setHsv] = React.useState<Hsv>(() => hexToHsv(initialHex));
    const [hexText, setHexText] = React.useState<string>(initialHex.toUpperCase());
    const [hasCustom, setHasCustom] = React.useState<boolean>(Boolean(themes.accentColor));

    const svRef = React.useRef<HTMLDivElement | null>(null);
    const hueRef = React.useRef<HTMLDivElement | null>(null);
    const hsvRef = React.useRef<Hsv>(hsv);
    hsvRef.current = hsv;
    const wasOpenRef = React.useRef<boolean>(false);
    const dragCleanupRef = React.useRef<(() => void) | null>(null);

    React.useEffect(() => () => {
        dragCleanupRef.current?.();
        dragCleanupRef.current = null;
    }, []);

    React.useEffect(() => {
        const justOpened = open && !wasOpenRef.current;
        wasOpenRef.current = open;
        if (!open) {
            dragCleanupRef.current?.();
            dragCleanupRef.current = null;
            return;
        }
        const startHex = themes.accentColor ?? readCurrentBrandHex();
        setHasCustom(Boolean(themes.accentColor));
        // Preserve the user's current hue when they commit an achromatic color (white/black/gray)
        if (!justOpened && themes.accentColor && themes.accentColor.toLowerCase() === hsvToHex(hsvRef.current).toLowerCase()) {
            return;
        }
        setHsv(hexToHsv(startHex));
        setHexText(startHex.toUpperCase());
    }, [open, themes.accentColor]);

    const applyLive = (next: Hsv): string => {
        const hex = hsvToHex(next);
        setHsv(next);
        setHexText(hex.toUpperCase());
        setHasCustom(true);
        themes.previewAccentColor(hex);
        return hex;
    };

    const commitHex = (hex: string): void => {
        void themes.setAccentColor(hex);
    };

    const updateSvFromPointer = (clientX: number, clientY: number): string | null => {
        const rect = svRef.current?.getBoundingClientRect();
        if (!rect || rect.width <= 0 || rect.height <= 0) return null;
        const s = clamp((clientX - rect.left) / rect.width, 0, 1);
        const v = clamp(1 - (clientY - rect.top) / rect.height, 0, 1);
        return applyLive({ h: hsvRef.current.h, s, v });
    };

    const updateHueFromPointer = (clientX: number): string | null => {
        const rect = hueRef.current?.getBoundingClientRect();
        if (!rect || rect.width <= 0) return null;
        const h = Math.round(clamp((clientX - rect.left) / rect.width, 0, 1) * 359);
        return applyLive({ h, s: hsvRef.current.s, v: hsvRef.current.v });
    };

    const startDrag = (
        event: { pointerId: number; currentTarget: EventTarget | null; clientX: number; clientY: number; preventDefault(): void },
        update: (x: number, y: number) => string | null
    ): void => {
        event.preventDefault();
        dragCleanupRef.current?.();
        const el = event.currentTarget as HTMLElement | null;
        try {
            el?.setPointerCapture?.(event.pointerId);
        } catch {
            // Pointer capture may fail for synthetic events
        }
        let latest = update(event.clientX, event.clientY);

        const onMove = (moveEvent: PointerEvent): void => {
            latest = update(moveEvent.clientX, moveEvent.clientY) ?? latest;
        };
        const cleanup = (): void => {
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onUp);
            window.removeEventListener("pointercancel", onUp);
            try {
                if (el?.hasPointerCapture?.(event.pointerId)) el.releasePointerCapture(event.pointerId);
            } catch {
                // Ignore
            }
            if (dragCleanupRef.current === cleanup) dragCleanupRef.current = null;
        };
        const onUp = (): void => {
            cleanup();
            if (latest) commitHex(latest);
        };
        dragCleanupRef.current = cleanup;
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
        window.addEventListener("pointercancel", onUp);
    };

    const handleHexInput = (raw: string): void => {
        const cleaned = raw.startsWith("#") ? raw : `#${raw}`;
        setHexText(cleaned.toUpperCase());
        const valid = normalizeHexColor(cleaned);
        if (valid) {
            setHsv(hexToHsv(valid));
            setHasCustom(true);
            themes.previewAccentColor(valid);
            commitHex(valid);
        }
    };

    const handlePreset = (hex: string): void => {
        const parsed = hexToHsv(hex);
        setHsv(parsed);
        setHexText(hex.toUpperCase());
        setHasCustom(true);
        themes.previewAccentColor(hex);
        commitHex(hex);
    };

    const handleReset = (): void => {
        setHasCustom(false);
        void themes.setAccentColor(undefined).then(() => {
            const fallback = readCurrentBrandHex();
            setHsv(hexToHsv(fallback));
            setHexText(fallback.toUpperCase());
        });
    };

    const currentHex = hsvToHex(hsv);

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent style={{ maxWidth: 440 }}>
                <div className="flex flex-col gap-1 pe-8">
                    <DialogTitle className="m-0 text-xl">Custom Accent Color</DialogTitle>
                    <DialogDescription>Override the primary accent color across Medal and any active theme.</DialogDescription>
                </div>

                <div className="flex flex-col gap-4 rounded-lg bg-third-layer p-4">
                    {/* 2D Saturation / Brightness canvas */}
                    <div
                        ref={svRef}
                        onPointerDown={(e: { pointerId: number; currentTarget: EventTarget | null; clientX: number; clientY: number; preventDefault(): void }) =>
                            startDrag(e, updateSvFromPointer)
                        }
                        style={{
                            position: "relative",
                            width: "100%",
                            height: "170px",
                            borderRadius: "10px",
                            backgroundColor: `hsl(${hsv.h}, 100%, 50%)`,
                            backgroundImage: "linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent)",
                            cursor: "crosshair",
                            userSelect: "none",
                            touchAction: "none",
                            border: "1px solid rgba(255, 255, 255, 0.12)"
                        }}
                    >
                        <div
                            style={{
                                position: "absolute",
                                left: `${hsv.s * 100}%`,
                                top: `${(1 - hsv.v) * 100}%`,
                                width: "16px",
                                height: "16px",
                                borderRadius: "999px",
                                border: "2px solid #ffffff",
                                backgroundColor: currentHex,
                                boxShadow: "0 1px 4px rgba(0, 0, 0, 0.65)",
                                transform: "translate(-50%, -50%)",
                                pointerEvents: "none"
                            }}
                        />
                    </div>

                    {/* Hue slider */}
                    <div
                        ref={hueRef}
                        onPointerDown={(e: { pointerId: number; currentTarget: EventTarget | null; clientX: number; clientY: number; preventDefault(): void }) =>
                            startDrag(e, x => updateHueFromPointer(x))
                        }
                        style={{
                            position: "relative",
                            width: "100%",
                            height: "14px",
                            borderRadius: "999px",
                            background: "linear-gradient(to right, #ff0000 0%, #ffff00 17%, #00ff00 33%, #00ffff 50%, #0000ff 67%, #ff00ff 83%, #ff0000 100%)",
                            cursor: "pointer",
                            userSelect: "none",
                            touchAction: "none",
                            border: "1px solid rgba(255, 255, 255, 0.12)"
                        }}
                    >
                        <div
                            style={{
                                position: "absolute",
                                left: `${(hsv.h / 359) * 100}%`,
                                top: "50%",
                                width: "18px",
                                height: "18px",
                                borderRadius: "999px",
                                border: "2px solid #ffffff",
                                backgroundColor: `hsl(${hsv.h}, 100%, 50%)`,
                                boxShadow: "0 1px 4px rgba(0, 0, 0, 0.65)",
                                transform: "translate(-50%, -50%)",
                                pointerEvents: "none"
                            }}
                        />
                    </div>

                    {/* Swatch + Hex input */}
                    <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                        <div
                            style={{
                                width: "36px",
                                height: "36px",
                                borderRadius: "8px",
                                backgroundColor: currentHex,
                                border: "1px solid rgba(255, 255, 255, 0.2)",
                                flexShrink: 0
                            }}
                        />
                        <input
                            type="text"
                            value={hexText}
                            maxLength={7}
                            spellCheck={false}
                            aria-label="Hex color code"
                            onChange={(e: { currentTarget: EventTarget | null }) => handleHexInput((e.currentTarget as HTMLInputElement).value)}
                            style={{
                                flex: 1,
                                height: "36px",
                                borderRadius: "8px",
                                padding: "0 12px",
                                fontFamily: "monospace",
                                fontSize: "14px",
                                color: "var(--color-foreground-0, #ffffff)",
                                backgroundColor: "var(--color-second-layer, #141418)",
                                border: "1px solid rgba(255, 255, 255, 0.14)",
                                outline: "none"
                            }}
                        />
                    </div>

                    {/* Curated presets */}
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(6, minmax(0, 1fr))", gap: "8px" }}>
                        {PRESETS.map(preset => {
                            const selected = hasCustom && currentHex.toLowerCase() === preset.hex.toLowerCase();
                            return (
                                <button
                                    key={preset.hex}
                                    type="button"
                                    title={preset.name}
                                    aria-label={preset.name}
                                    onClick={() => handlePreset(preset.hex)}
                                    style={{
                                        height: "28px",
                                        borderRadius: "8px",
                                        backgroundColor: preset.hex,
                                        border: selected ? "2px solid #ffffff" : "1px solid rgba(255, 255, 255, 0.16)",
                                        boxShadow: selected ? "0 0 0 2px rgba(0, 0, 0, 0.45)" : "none",
                                        cursor: "pointer"
                                    }}
                                />
                            );
                        })}
                    </div>
                </div>

                <DialogFooter>
                    {hasCustom && (
                        <Button variant="secondary" size="md" onClick={handleReset}>
                            Reset to Default
                        </Button>
                    )}
                    <Button variant="brand" size="md" onClick={() => onOpenChange(false)}>
                        Done
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
};
