import { GLASS_CLASS } from "./styles";

export class GlassSurface {
    public constructor(public readonly element: HTMLElement) {}

    public attach(): void {
        this.element.classList.add(GLASS_CLASS);
        if (getComputedStyle(this.element).position === "static") this.element.setAttribute("data-lg-positioned", "");
    }

    public detach(): void {
        this.element.classList.remove(GLASS_CLASS);
        this.element.removeAttribute("data-lg-positioned");
        this.element.style.removeProperty("--lg-light-x");
        this.element.style.removeProperty("--lg-light-y");
    }
}
