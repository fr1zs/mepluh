import { app, webContents, type WebContents } from "electron";
import type { Logger } from "@shared/logger";
import { isOverlayFile } from "@shared/windows";

export class OverlayThemeSync {
    private currentCss = "";
    private readonly insertedKeys = new Map<number, string>();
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

    private async applyTo(contents: WebContents): Promise<void> {
        if (contents.isDestroyed()) return;
        const id = contents.id;
        const previousKey = this.insertedKeys.get(id);
        if (previousKey) {
            this.insertedKeys.delete(id);
            await contents.removeInsertedCSS(previousKey).catch(() => undefined);
        }

        if (!this.currentCss.trim()) return;
        try {
            const key = await contents.insertCSS(this.currentCss);
            if (!contents.isDestroyed()) this.insertedKeys.set(id, key);
        } catch (error) {
            this.log.warn("Failed to apply overlay theme CSS", error);
        }
    }
}
