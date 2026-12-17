import { definePlugin } from "@shared/plugin";

export default definePlugin({
    name: "AutoReinject",
    description: "Automatically re-injects Mepluh in a progress window whenever Medal applies an update (including on restart or startup).",
    category: "Core",
    enabledByDefault: true,
    mainPatches: [
        {
            find: ".waitExitThenApplyUpdate(",
            replacement: {
                match: /(\i)\.waitExitThenApplyUpdate\(/,
                replace: "$self?.onBeforeMedalUpdate?.(),$1.waitExitThenApplyUpdate("
            }
        }
    ]
});
