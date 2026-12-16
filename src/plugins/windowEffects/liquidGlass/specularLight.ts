export class SpecularLight {
    private frame = 0;
    private pointer: { readonly x: number; readonly y: number } | undefined;
    private lastApplied: { readonly x: number; readonly y: number } | undefined;

    public constructor(private readonly surfaces: () => Iterable<HTMLElement>) {}

    public start(): void {
        window.addEventListener("pointermove", this.onPointerMove, { passive: true });
    }

    public stop(): void {
        window.removeEventListener("pointermove", this.onPointerMove);
        cancelAnimationFrame(this.frame);
        this.frame = 0;
        document.documentElement.style.removeProperty("--lg-win-x");
        document.documentElement.style.removeProperty("--lg-win-y");
    }

    public illuminate(element: HTMLElement): void {
        if (!this.pointer) return;
        const bounds = element.getBoundingClientRect();
        if (bounds.width === 0 || bounds.height === 0) return;
        element.style.setProperty("--lg-light-x", `${((this.pointer.x - bounds.left) / bounds.width) * 100}%`);
        element.style.setProperty("--lg-light-y", `${((this.pointer.y - bounds.top) / bounds.height) * 100}%`);
    }

    private readonly onPointerMove = (event: PointerEvent): void => {
        const x = event.clientX;
        const y = event.clientY;
        if (this.lastApplied && Math.abs(x - this.lastApplied.x) < 2 && Math.abs(y - this.lastApplied.y) < 2) {
            return;
        }
        this.pointer = { x, y };
        if (this.frame) return;
        this.frame = requestAnimationFrame(() => {
            this.frame = 0;
            const ptr = this.pointer;
            if (!ptr) return;
            this.lastApplied = ptr;

            const vw = window.innerWidth;
            const vh = window.innerHeight;
            if (vw > 0 && vh > 0) {
                document.documentElement.style.setProperty("--lg-win-x", `${(ptr.x / vw) * 100}%`);
                document.documentElement.style.setProperty("--lg-win-y", `${(ptr.y / vh) * 100}%`);
            }

            // Read all visible bounding rects in one pass before writing styles to avoid layout thrashing
            const updates: Array<{ readonly el: HTMLElement; readonly lx: string; readonly ly: string }> = [];
            for (const el of this.surfaces()) {
                const b = el.getBoundingClientRect();
                if (b.width === 0 || b.height === 0 || b.bottom < 0 || b.top > vh || b.right < 0 || b.left > vw) {
                    continue;
                }
                updates.push({
                    el,
                    lx: `${(((ptr.x - b.left) / b.width) * 100).toFixed(1)}%`,
                    ly: `${(((ptr.y - b.top) / b.height) * 100).toFixed(1)}%`
                });
            }
            for (const { el, lx, ly } of updates) {
                el.style.setProperty("--lg-light-x", lx);
                el.style.setProperty("--lg-light-y", ly);
            }
        });
    };
}
