import { definePlugin } from "@shared/plugin";
import { parseOverrides, type FlagMap } from "./overrides";

let overrides: FlagMap = {};

export default definePlugin({
    name: "FeatureFlags",
    description: "Overrides Medal's LaunchDarkly feature flags in both the Redux store and the runtime flag cache.",
    category: "Experimental",
    enabledByDefault: false,
    options: {
        overrides: {
            type: "text",
            label: "Flag overrides",
            description: 'JSON object merged over the remote flags, e.g. {"ads-enabled": false}',
            default: "{}"
        }
    },
    patches: [
        {
            find: "launchDarklyFlags:()=>",
            replacement: {
                match: /(\[\i\]\(\i,(\i)\)\{)(?=return\(0,\i\.default\)\(\i,\2\.flags\))/,
                replace: "$1$2={...$2,flags:$self.apply($2.flags)};"
            }
        },
        {
            find: 'runtimeState.getSync("ldFlags")))',
            replacement: {
                match: /(getSync\("ldFlags"\)\)\);(?:var|const|let) \i=\(\)=>(\i),\i=)\((\i),(\i)\)=>\2\[\3\]\?\?\4/,
                replace: "$1($3,$4)=>$self.apply($2)[$3]??$4"
            }
        }
    ],
    apply: (flags: FlagMap): FlagMap => ({ ...flags, ...overrides }),
    start({ options, log }) {
        try {
            overrides = parseOverrides(options.overrides);
            log.info("Active overrides", overrides);
        } catch (error) {
            log.error("Ignoring invalid overrides", error);
        }
    },
    stop() {
        overrides = {};
    }
});
