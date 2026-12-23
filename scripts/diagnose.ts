// Checks every Medal chunk/export and plugin patch against the Medal build you have installed.
// Usage: bun run diagnose [--medal <Medal root>] [--asar <path to a Medal app asar>]
import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { listAsarFiles, readAsarFile } from "../src/installer/asar";
import { resolveLocations } from "../src/installer/locations";
import { STUB_MARKER } from "../src/installer/stub";
import { plugins } from "../src/plugins";
import { componentSources, factorySources, toastSource, type Source } from "../src/renderer/medal/components";
import { changeGameSource } from "../src/renderer/settings/clips/medalClips";
import { IDENTIFIER_PATTERN, IDENTIFIER_TOKEN } from "../src/shared/constants";
import type { Patch } from "../src/shared/plugin";
import { SourcePatcher, type PatchRealm } from "../src/shared/patcher";
import { isOverlayFile } from "../src/shared/windows";

const flag = (name: string): string | undefined => {
    const index = process.argv.indexOf(name);
    return index >= 0 ? process.argv[index + 1] : undefined;
};

const pickArchive = async (): Promise<string> => {
    const explicit = flag("--asar");
    if (explicit) return explicit;
    const { entry, relocated } = resolveLocations(flag("--medal"));
    if (!existsSync(entry.archive)) return relocated.archive;
    const isStub = await readAsarFile(entry.archive, "package.json")
        .then(buf => (JSON.parse(buf.toString("utf8")) as Record<string, unknown>)[STUB_MARKER] === true)
        .catch(() => false);
    // Only read _app.asar when app.asar is currently our stub; if Medal just updated over app.asar, read the new app.asar.
    return isStub && existsSync(relocated.archive) ? relocated.archive : entry.archive;
};

interface ExportInfo {
    readonly exported: string;
    readonly local: string;
}

const parseExports = (source: string): ExportInfo[] => {
    const blocks = [...source.matchAll(/export\s*\{([^}]*)\}/g)];
    const infos: ExportInfo[] = [];
    for (const block of blocks) {
        for (const part of (block[1] ?? "").split(",")) {
            const [local, , exported] = part.trim().split(/\s+/);
            if (local) infos.push({ local, exported: exported ?? local });
        }
    }
    return infos;
};

const snippet = (source: string, local: string): string => {
    const escaped = local.replace(/[$]/g, "\\$");
    const match = new RegExp(`(?:function\\s*\\*?\\s*${escaped}\\s*\\(|(?:const|let|var)\\s+${escaped}\\s*=|class\\s+${escaped}\\b)`).exec(source);
    if (!match) return "(definition not found)";
    return source
        .slice(match.index, match.index + 260)
        .replace(/\s+/g, " ")
        .trim();
};

const archive = await pickArchive();
console.log(`Reading ${archive}\n`);
const files = await listAsarFiles(archive);
const chunkFiles = files.filter(file => /(^|\/)chunks\/renderer-[^/]+\.js$/.test(file));
console.log(`Found ${chunkFiles.length} renderer chunks inside the archive.\n`);

const byBase = new Map(chunkFiles.map(file => [file.split("/").pop()!.replace(/\.js$/, ""), file]));
const rendererEntry = files.find(file => /(^|\/)renderer\.min\.js$/.test(file));
if (rendererEntry) byBase.set("renderer.min", rendererEntry);
const cache = new Map<string, string>();
const load = async (file: string): Promise<string> => {
    const hit = cache.get(file);
    if (hit !== undefined) return hit;
    const text = (await readAsarFile(archive, file)).toString("utf8");
    cache.set(file, text);
    return text;
};

const sources: [string, Source][] = [
    ...Object.entries(factorySources).map(([key, source]) => [key, source] as [string, Source]),
    ["toast", toastSource],
    ["changeGame", changeGameSource],
    ...Object.entries(componentSources).map(([key, source]) => [key, source as Source] as [string, Source])
];

const lines: string[] = [];
const emit = (line = ""): void => {
    lines.push(line);
    console.log(line);
};

let brokenMappings = 0;
const reportedChunks = new Set<string>();

emit("=== UI Chunk & Export Mappings ===");
for (const [label, [chunk, name]] of sources) {
    const file = byBase.get(chunk);
    if (!file) {
        brokenMappings++;
        if (reportedChunks.has(chunk)) continue;
        reportedChunks.add(chunk);
        const core = chunk.replace(/^renderer-/, "").replace(/\.\d+$/, "");
        const similar = [...byBase.keys()].filter(base => base.toLowerCase().includes(core.toLowerCase().slice(0, 8)));
        emit(`MISSING CHUNK  ${label}: "${chunk}" does not exist.`);
        emit(`    similar chunk names: ${similar.length ? similar.join(", ") : "(none)"}`);
        continue;
    }
    const source = await load(file);
    const exports = parseExports(source);
    const found = exports.find(info => info.exported === name);
    if (found) continue;
    brokenMappings++;
    emit(`MISSING EXPORT ${label}: chunk "${chunk}" has no export "${name}".`);
    if (reportedChunks.has(chunk)) continue;
    reportedChunks.add(chunk);
    emit(`    exports actually present in ${chunk}:`);
    for (const info of exports) emit(`      ${info.exported}  =  ${snippet(source, info.local)}`);
}
if (brokenMappings === 0) emit(`All ${sources.length} UI chunk/export mappings resolved.`);

emit();
emit("=== Plugin Patches (Dry Run) ===");

const canonicalizeFind = (find: Patch["find"]): RegExp | string =>
    typeof find === "string" ? find : new RegExp(find.source.replaceAll(IDENTIFIER_TOKEN, IDENTIFIER_PATTERN), find.flags);

const matchesFind = (source: string, find: RegExp | string): boolean =>
    typeof find === "string" ? source.includes(find) : find.test(source);

const isAppScript = (file: string): boolean => !/(^|\/)node_modules\//.test(file) && /\.(?:js|mjs)$/i.test(file);
const rendererScripts = files.filter(file => isAppScript(file) && !isOverlayFile(file));
const mainScripts = files.filter(file => !/(^|\/)node_modules\//.test(file) && /\.js$/i.test(file) && !/(^|\/)chunks\/renderer-/.test(file));

let totalPatches = 0;
let brokenPatches = 0;

const checkRealm = async (realm: PatchRealm, candidateFiles: readonly string[]): Promise<void> => {
    const entries = plugins.flatMap(plugin => {
        const list = (realm === "main" ? plugin.mainPatches : plugin.patches) ?? [];
        return list.map(patch => ({ plugin, patch, find: canonicalizeFind(patch.find) }));
    });
    if (entries.length === 0) return;

    const matchedFiles = new Map<number, string[]>();
    for (const file of candidateFiles) {
        const source = await load(file);
        for (let i = 0; i < entries.length; i++) {
            const entry = entries[i]!;
            if (matchesFind(source, entry.find)) {
                const list = matchedFiles.get(i);
                if (list) list.push(file);
                else matchedFiles.set(i, [file]);
            }
        }
    }

    for (let i = 0; i < entries.length; i++) {
        totalPatches++;
        const { plugin, patch } = entries[i]!;
        const hits = matchedFiles.get(i) ?? [];
        if (hits.length === 0) {
            brokenPatches++;
            emit(`MISSING FIND   [${realm}] ${plugin.name}: ${String(patch.find)} matched 0 files.`);
            continue;
        }

        const singlePatcher = new SourcePatcher([{ ...plugin, patches: realm === "renderer" ? [patch] : [], mainPatches: realm === "main" ? [patch] : [] }], realm);
        for (const file of hits) {
            const result = singlePatcher.apply(await load(file));
            for (const failure of result.failures) {
                brokenPatches++;
                emit(`FAILED REPLACE [${realm}] ${plugin.name} in ${file}: ${failure.match}`);
            }
        }
    }
};

await checkRealm("main", mainScripts);
await checkRealm("renderer", rendererScripts);

if (brokenPatches === 0) emit(`All ${totalPatches} plugin patches applied cleanly.`);

emit();
const totalBroken = brokenMappings + brokenPatches;
emit(
    totalBroken === 0
        ? "All chunk/export mappings and plugin patches resolve. Any crash is likely runtime-related; open Medal, press F12 and send the red console error."
        : `${brokenMappings} mapping(s) and ${brokenPatches} patch(es) are out of date. Send me diagnose-report.txt.`
);

const report = join(process.cwd(), "diagnose-report.txt");
await writeFile(report, lines.join("\n"), "utf8");
console.log(`\nReport written to ${report}`);
