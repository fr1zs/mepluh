import { app, webContents, type WebContents } from "electron";
import type { Logger } from "@shared/logger";
import { isOverlayFile } from "@shared/windows";

export class OverlayThemeSync {
    private currentCss = "";
    private readonly insertedKeys = new Map<number, string>();
    private readonly applyQueue = new Map<number, Promise<void>>();
    private readonly tracked = new Set<number>();

    public constructor(private readonly log: Logger) {}

    public start(): void {
        const attach = (contents: WebContents): void => {
            if (contents.isDestroyed() || this.tracked.has(contents.id)) return;
            this.tracked.add(contents.id);

            const syncIfOverlay = (): void => {
                if (contents.isDestroyed() || !isOverlayFile(contents.getURL())) return;
                void this.applyTo(contents);
            };

            contents.on("dom-ready", syncIfOverlay);
            contents.on("did-finish-load", syncIfOverlay);
            contents.once("destroyed", () => {
                this.tracked.delete(contents.id);
                this.insertedKeys.delete(contents.id);
                this.applyQueue.delete(contents.id);
            });

            syncIfOverlay();
        };

        app.on("web-contents-created", (_event, contents) => attach(contents));
        webContents.getAllWebContents().forEach(attach);
    }

    public async updateCss(css: string): Promise<void> {
        if (css === this.currentCss) return;
        this.currentCss = css;

        const targets = webContents.getAllWebContents().filter(contents => !contents.isDestroyed() && isOverlayFile(contents.getURL()));
        await Promise.all(targets.map(contents => this.applyTo(contents)));
    }

    private applyTo(contents: WebContents): Promise<void> {
        const id = contents.id;
        const previous = this.applyQueue.get(id) ?? Promise.resolve();
        const next = previous
            .catch(() => undefined)
            .then(() => this.applyNow(contents))
            .finally(() => {
                if (this.applyQueue.get(id) === next) this.applyQueue.delete(id);
            });
        this.applyQueue.set(id, next);
        return next;
    }

    private async applyNow(contents: WebContents): Promise<void> {
        if (contents.isDestroyed()) return;
        const id = contents.id;
        const previousKey = this.insertedKeys.get(id);
        if (previousKey) {
            this.insertedKeys.delete(id);
            await contents.removeInsertedCSS(previousKey).catch(() => undefined);
        }

        const css = this.currentCss;
        if (!css.trim() || contents.isDestroyed()) return;
        try {
            const key = await contents.insertCSS(css);
            if (!contents.isDestroyed()) this.insertedKeys.set(id, key);
        } catch (error) {
            this.log.warn("Failed to apply overlay theme CSS", error);
        }
    }
}
