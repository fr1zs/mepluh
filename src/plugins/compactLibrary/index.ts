import { styles } from "@renderer/styleRegistry";
import { definePlugin } from "@shared/plugin";

const STYLE_ID = "plugin:CompactLibrary:css";

const CARD_MIN_WIDTHS: Readonly<Record<string, string>> = {
    default: "338px",
    cozy: "290px",
    compact: "250px",
    ultra: "195px"
};

const nudgeLayout = (): void => {
    requestAnimationFrame(() => {
        window.dispatchEvent(new Event("resize"));
    });
};

const buildCss = (options: {
    readonly cardSize: string;
    readonly fullWidth: boolean;
    readonly tighterSpacing: boolean;
    readonly hideCardFooter: boolean;
}): string => {
    const minWidth = CARD_MIN_WIDTHS[options.cardSize] ?? CARD_MIN_WIDTHS.compact;
    const rules: string[] = [
        `:root, :host, [data-scroll-container="1"] {`,
        `    --library-card-min: ${minWidth} !important;`,
        ...(options.fullWidth ? [`    --library-content-max-width: 100% !important;`] : []),
        `}`
    ];

    if (options.tighterSpacing) {
        rules.push(`
[data-scroll-container="1"] [aria-hidden="true"].invisible.grid {
    gap: 8px !important;
}
[data-scroll-container="1"] [data-index][data-group] {
    gap: 8px !important;
    padding-bottom: 8px !important;
}
[data-scroll-container="1"] [data-header-group] > div {
    padding-top: 6px !important;
    padding-bottom: 6px !important;
}
[data-library-item] [data-testid="library-card"] + div:not(.absolute):not([data-select-id]) > div:first-child {
    height: auto !important;
    padding: 6px 8px !important;
}
[data-library-item] [data-testid="library-card"] + div:not(.absolute):not([data-select-id]) > div:last-child {
    height: 36px !important;
    padding-inline: 8px !important;
}`);
    }

    if (options.hideCardFooter) {
        rules.push(`
[data-library-item] [data-testid="library-card"] + div:not(.absolute):not([data-select-id]) {
    display: none !important;
}
[data-library-item] [data-testid="library-card"] {
    border-radius: 6px !important;
}`);
    }

    return rules.join("\n");
};

export default definePlugin({
    name: "CompactLibrary",
    description: "Fits more clips on screen in your Library with smaller cards, tighter spacing, and optional full-width or thumbnail-only mode.",
    category: "Appearance",
    enabledByDefault: false,
    options: {
        cardSize: {
            type: "select",
            label: "Card density",
            description: "Minimum width per clip card (smaller cards fit more clips per row).",
            default: "compact",
            choices: [
                { value: "cozy", label: "Cozy (290px)" },
                { value: "compact", label: "Compact (250px)" },
                { value: "ultra", label: "Ultra Compact (195px)" },
                { value: "default", label: "Medal Default (338px)" }
            ]
        },
        fullWidth: {
            type: "boolean",
            label: "Full-width library",
            description: "Let the library grid expand across wide and ultrawide screens.",
            default: true
        },
        tighterSpacing: {
            type: "boolean",
            label: "Tighter grid spacing",
            description: "Reduce gaps and padding between clip cards and date headers.",
            default: true
        },
        hideCardFooter: {
            type: "boolean",
            label: "Thumbnail-only cards",
            description: "Hide the title and date footer below each clip thumbnail.",
            default: false
        }
    },
    start({ options }) {
        styles.set(STYLE_ID, buildCss(options));
        nudgeLayout();
    },
    stop() {
        styles.delete(STYLE_ID);
        nudgeLayout();
    }
});
