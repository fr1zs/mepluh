import { chunkMarker } from "@shared/chunkPatches";
import { definePlugin } from "@shared/plugin";

export default definePlugin({
    name: "NoPromotions",
    description: "Drops Medal's promotional campaigns: sponsored library cards, promo announcements, notifications and banners.",
    category: "Privacy",
    enabledByDefault: true,
    patches: [
        {
            find: 'application:"electron"',
            replacement: { match: /(\{)promotionalCtas:\i(,Cookie:\i,application:"electron")/, replace: "$1promotionalCtas:{}$2" }
        },
        {
            find: chunkMarker("renderer-LibraryClips"),
            replacement: { match: /sponsorCard:\i(?=[,}])/g, replace: "sponsorCard:null" }
        }
    ]
});
