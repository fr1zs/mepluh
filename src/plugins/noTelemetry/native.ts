import { defineNative } from "@main/native";
import noTelemetry from ".";

export default defineNative(noTelemetry, {
    blocklist: {
        urls: [
            "*://*.amplitude.com/*",
            "*://*.sentry.io/*",
            "*://sentry.medal.tv/*",
            "*://browser.sentry-cdn.com/*",
            "*://events.launchdarkly.com/*"
        ]
    }
});
