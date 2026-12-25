// Checks every Medal chunk/export (including semantic definition checks) and plugin patch against the installed Medal build.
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

const findDefinition = (source: string, local: string, maxLen = 420): string | null => {
    const escaped = local.replace(/[$]/g, "\\$");
    const patterns = [
        new RegExp(`(?:^|[;},\\s])(?:async\\s+)?function\\s*\\*?\\s*${escaped}\\s*\\(`),
        new RegExp(`(?:const|let|var)\\s+${escaped}\\s*=`),
        new RegExp(`[,;]\\s*${escaped}\\s*=`),
        new RegExp(`(?:^|[;},\\s])class\\s+${escaped}\\s*(?:extends\\s|\\{)`)
    ];
    for (const pattern of patterns) {
        const match = pattern.exec(source);
        if (match) {
            return source
                .slice(match.index, match.index + maxLen)
                .replace(/\s+/g, " ")
                .trim();
        }
    }
    return null;
};

const snippet = (source: string, local: string): string => findDefinition(source, local, 240) ?? "(definition not found)";

// Semantic fingerprints for each mapped export so silent export-letter shifts are caught immediately.
const EXPECTATIONS: Readonly<Record<string, RegExp>> = {
    React: /t\.exports\s*=|createElement|useState/,
    runtime: /t\.exports\s*=|jsx/,
    toast: /toastOptions|customIcon|variant/,
    changeGame: /category_id/,
    Page: /max-w-5xl|flex-col/,
    Section: /bg-second-layer|header/,
    SectionTitle: /font-bold|text-foreground-0/,
    Label: /useContext|font-medium/,
    Description: /text-foreground-300/,
    Handler: /shrink-0|typeof\s+\w+\s*==\s*["']function["']/,
    ErrorText: /text-danger-500/,
    Header: /max-w-sm|text-center/,
    Row: /stackOnMobile|useId/,
    SubSection: /rounded-lg\s+border|title/,
    Switch: /onCheckedChange|aria-label/,
    Textarea: /data-slot["']?\s*:\s*["']textarea["']/,
    Button: /handleTrackEvent|nativeButton|data-slot["']?\s*:\s*["']button["']/,
    Notice: /bg-neutral-900|text-foreground-300/,
    Icon: /basePath|standard-icon|shape/,
    Badge: /defaultTagName["']?\s*:\s*["']span["']|badge/,
    Separator: /data-slot["']?\s*:\s*["']separator["']/,
    EmptyState: /subtext|compact/,
    Skeleton: /animate-pulse/,
    InputGroup: /data-slot["']?\s*:\s*["']input-group["']/,
    InputGroupInput: /data-slot["']?\s*:\s*["']input-group-input["']/,
    InputGroupAddon: /data-slot["']?\s*:\s*["']input-group-addon["']/,
    Select: /data-slot["']?\s*:\s*["']select["']/,
    SelectTrigger: /data-slot["']?\s*:\s*["']select-trigger["']/,
    SelectValue: /data-slot["']?\s*:\s*["']select-value["']/,
    SelectContent: /alignItemWithTrigger|select-content/,
    SelectItem: /data-slot["']?\s*:\s*["']select-item["']/,
    Tabs: /data-slot["']?\s*:\s*["']tabs["']/,
    TabsList: /data-slot["']?\s*:\s*["']tabs-list["']/,
    TabsTrigger: /data-slot["']?\s*:\s*["']tabs-trigger["']/,
    Dialog: /dismissible|escape-key|dialog/,
    DialogContent: /showCloseButton|hideOverlay|dialog-content/,
    DialogHeader: /data-slot["']?\s*:\s*["']dialog-header["']/,
    DialogFooter: /data-slot["']?\s*:\s*["']dialog-footer["']/,
    DialogTitle: /data-slot["']?\s*:\s*["']dialog-title["']/,
    DialogDescription: /data-slot["']?\s*:\s*["']dialog-description["']/,
    Tooltip: /delayDuration|bypass/,
    TooltipTrigger: /data-slot["']?\s*:\s*["']tooltip-trigger["']/,
    TooltipContent: /collisionPadding|sideOffset|tooltip-content/
};

const archive = await pickArchive();
const medalVersion = await readAsarFile(archive, "package.json")
    .then(buf => String((JSON.parse(buf.toString("utf8")) as Record<string, unknown>).version ?? "unknown"))
    .catch(() => "unknown");

const lines: string[] = [];
const emit = (line = ""): void => {
    lines.push(line);
    console.log(line);
};

emit(`Reading ${archive} (Medal ${medalVersion})`);
emit();

const files = await listAsarFiles(archive);
const chunkFiles = files.filter(file => /(^|\/)chunks\/renderer-[^/]+\.js$/.test(file));
emit(`Found ${chunkFiles.length} renderer chunks inside the archive.`);
emit();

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

let brokenMappings = 0;
let suspectMappings = 0;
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
    if (!found) {
        brokenMappings++;
        emit(`MISSING EXPORT ${label}: chunk "${chunk}" has no export "${name}".`);
        const expected = EXPECTATIONS[label];
        if (expected) {
            const candidate = exports.find(info => {
                const def = findDefinition(source, info.local);
                return def !== null && expected.test(def);
            });
            if (candidate) {
                emit(`    likely replacement: "${candidate.exported}" -> ${snippet(source, candidate.local)}`);
                continue;
            }
        }
        if (reportedChunks.has(chunk)) continue;
        reportedChunks.add(chunk);
        if (exports.length <= 40) {
            emit(`    exports actually present in ${chunk}:`);
            for (const info of exports) emit(`      ${info.exported}  =  ${snippet(source, info.local)}`);
        }
        continue;
    }

    const expected = EXPECTATIONS[label];
    if (expected) {
        const def = findDefinition(source, found.local);
        if (!def || !expected.test(def)) {
            suspectMappings++;
            emit(`SUSPECT EXPORT ${label}: "${chunk}#${name}" (${found.local}) does not match expected signature ${expected}.`);
            emit(`    actual definition: ${def ?? "(definition not found)"}`);
            const candidate = exports.find(info => {
                const alt = findDefinition(source, info.local);
                return alt !== null && expected.test(alt);
            });
            if (candidate) {
                emit(`    likely replacement: "${candidate.exported}" -> ${snippet(source, candidate.local)}`);
            }
        }
    }
}
if (brokenMappings === 0 && suspectMappings === 0) {
    emit(`All ${sources.length} UI chunk/export mappings resolved and verified.`);
}

emit();
emit("=== Plugin Patches (Dry Run) ===");

const canonicalizeFind = (find: Patch["find"]): RegExp | string =>
    typeof find === "string" ? find : new RegExp(find.source.replaceAll(IDENTIFIER_TOKEN, IDENTIFIER_PATTERN), find.flags);

const matchesFind = (source: string, find: RegExp | string): boolean =>
    typeof find === "string" ? source.includes(find) : find.test(source);

const isAppScript = (file: string): boolean => !/(^|\/)node_modules\//.test(file) && /\.(?:js|mjs)$/i.test(file);
const rendererScripts = files.filter(file => isAppScript(file) && !isOverlayFile(file));
const mainScripts = files.filter(file => !/(^|\/)node_modules\//.test(file) && /\.js$/i.test(file) && !/(^|\/)chunks\/renderer-/.test(file));
const nodeModuleJs = files.filter(file => /(^|\/)node_modules\/.+\.js$/i.test(file));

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

        const singlePatcher = new SourcePatcher(
            [{ ...plugin, patches: realm === "renderer" ? [patch] : [], mainPatches: realm === "main" ? [patch] : [] }],
            realm
        );
        for (const file of hits) {
            const result = singlePatcher.apply(await load(file));
            for (const failure of result.failures) {
                brokenPatches++;
                emit(`FAILED REPLACE [${realm}] ${plugin.name} in ${file}: ${failure.match}`);
            }
        }
    }

    // For main patches, also check that `find` doesn't accidentally match node_modules/ files and fail there at runtime.
    if (realm === "main") {
        for (const file of nodeModuleJs) {
            const source = await load(file);
            for (const { plugin, patch, find } of entries) {
                if (!matchesFind(source, find)) continue;
                const singlePatcher = new SourcePatcher([{ ...plugin, patches: [], mainPatches: [patch] }], "main");
                const result = singlePatcher.apply(source);
                for (const failure of result.failures) {
                    brokenPatches++;
                    emit(`UNINTENDED HIT [main] ${plugin.name} matched ${file} and failed replacement: ${failure.match}`);
                }
            }
        }
    }
};

await checkRealm("main", mainScripts);
await checkRealm("renderer", rendererScripts);

if (brokenPatches === 0) emit(`All ${totalPatches} plugin patches applied cleanly (including node_modules safety check).`);

emit();
const totalIssues = brokenMappings + suspectMappings + brokenPatches;
if (totalIssues === 0) {
    emit("All chunk/export mappings and plugin patches verified. Any crash is likely runtime-related; open Medal, press F12 and send the red console error.");
} else {
    emit(
        `${brokenMappings} missing mapping(s), ${suspectMappings} suspect export(s), and ${brokenPatches} patch issue(s). Send me diagnose-report.txt.`
    );
    process.exitCode = 1;
}

const report = join(process.cwd(), "diagnose-report.txt");
await writeFile(report, lines.join("\n"), "utf8");
console.log(`\nReport written to ${report}`);
