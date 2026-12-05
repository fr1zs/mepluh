import { definePlugin } from "@shared/plugin";

export default definePlugin({
    name: "AutoReinject",
    description: "Automatically re-injects Mepluh in a progress window right after you click Install now to update Medal.",
    category: "Core",
    enabledByDefault: true,
    mainPatches: [
        {
            find: "Quitting to apply update for reason:",
            replacement: {
                match: /if\((\i\?\.installUpdate)&&(\i\.applyUpdate\(\))\)\{/,
                replace: "if($1&&$2){$self?.onBeforeMedalUpdate?.();"
            }
        }
    ]
});
