import { styles } from "@renderer/styleRegistry";
import { GlassSurface } from "./glassSurface";
import { SpecularLight } from "./specularLight";
import { glassStyles } from "./styles";
import { buildGlassSelector } from "./targets";
import type { GlassConfig } from "./variants";

const STYLE_ID = "plugin:WindowEffects:liquid-glass";

export class LiquidGlass {
    private readonly surfaces = new Map<HTMLElement, GlassSurface>();
    private readonly light = new SpecularLight(() => this.surfaces.keys());
    private readonly mutations = new MutationObserver(records => {
        if (records.some(r => r.addedNodes.length > 0 || r.removedNodes.length > 0)) {
            this.scheduleScan();
        }
    });
    private readonly selector: string;
    private scanFrame = 0;

    public constructor(private readonly config: GlassConfig) {
        this.selector = buildGlassSelector(config);
    }

    public mount(): void {
        styles.set(STYLE_ID, glassStyles(this.config));
        if (this.config.mouseTracking) this.light.start();
        this.mutations.observe(document.body, { childList: true, subtree: true });
        this.scan();
    }

    public unmount(): void {
        this.mutations.disconnect();
        cancelAnimationFrame(this.scanFrame);
        this.scanFrame = 0;
        this.light.stop();
        this.surfaces.forEach(surface => surface.detach());
        this.surfaces.clear();
        styles.delete(STYLE_ID);
    }

    private scheduleScan(): void {
        if (this.scanFrame) return;
        this.scanFrame = requestAnimationFrame(() => {
            this.scanFrame = 0;
            this.scan();
        });
    }

    private scan(): void {
        const current = new Set(document.querySelectorAll<HTMLElement>(this.selector));
        this.surfaces.forEach((surface, element) => {
            if (current.has(element) && element.isConnected) return;
            surface.detach();
            this.surfaces.delete(element);
        });
        current.forEach(element => {
            if (this.surfaces.has(element)) return;
            const surface = new GlassSurface(element);
            this.surfaces.set(element, surface);
            surface.attach();
            if (this.config.mouseTracking) this.light.illuminate(element);
        });
    }
}
