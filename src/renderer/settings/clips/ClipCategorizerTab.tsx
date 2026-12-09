import type { GameCategoryOption } from "@shared/ipc";
import { importExport } from "../../medal/chunks";
import { medalUi } from "../../medal/components";
import type { Component } from "../../medal/types";
import type { SettingsContext } from "../context";
import { useAsync } from "../hooks";
import { TabPage } from "../ui/TabPage";
import {
    getMedalAuthHeader,
    loadScreenRecordingClips,
    notifyClipsChanged,
    repairGameCounts,
    toFileUrl,
    updateClipCategoryInMedal,
    type ScreenRecordingClip
} from "./medalClips";

const SEARCH_DEBOUNCE_MS = 250;

const CLIP_GRID_STYLE = {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))",
    gap: "12px"
} as const;

const formatDate = (timestampMs: number): string => {
    try {
        return new Date(timestampMs).toLocaleString(undefined, {
            year: "numeric",
            month: "short",
            day: "numeric",
            hour: "2-digit",
            minute: "2-digit"
        });
    } catch {
        return "";
    }
};

const compactName = (gameName: string): string =>
    gameName
        .replace(/[<>:"/\\|?*\x00-\x1f]/g, "")
        .replace(/[^a-zA-Z0-9]/g, "");

interface GamePickerProps {
    readonly selectedGame: GameCategoryOption | null;
    readonly onSelectGame: (game: GameCategoryOption | null) => void;
}

const GamePickerSection = ({ selectedGame, onSelectGame }: GamePickerProps) => {
    const { React, components } = medalUi();
    const { Section, SectionTitle, InputGroup, InputGroupInput, InputGroupAddon, Icon, Button, Description, ErrorText } = components;
    const [query, setQuery] = React.useState("");
    const [results, setResults] = React.useState<readonly GameCategoryOption[]>([]);
    const [searching, setSearching] = React.useState(false);
    const [searchError, setSearchError] = React.useState<string | null>(null);

    React.useEffect(() => {
        const trimmed = query.trim();
        if (!trimmed) {
            setResults([]);
            setSearching(false);
            setSearchError(null);
            return;
        }

        let active = true;
        setSearching(true);
        setSearchError(null);

        const timer = window.setTimeout(() => {
            void (async () => {
                try {
                    const authHeader = await getMedalAuthHeader();
                    const items = await MepluhNative.clips.searchGames(trimmed, authHeader);
                    if (!active) return;
                    setResults(items);
                    setSearching(false);
                } catch (error) {
                    if (!active) return;
                    setSearchError(error instanceof Error ? error.message : String(error));
                    setSearching(false);
                }
            })();
        }, SEARCH_DEBOUNCE_MS);

        return () => {
            active = false;
            window.clearTimeout(timer);
        };
    }, [query]);

    const handleKeyDown = (event: { readonly key: string; preventDefault(): void }): void => {
        if (event.key === "Enter" && results.length > 0) {
            event.preventDefault();
            onSelectGame(results[0]!);
        }
    };

    const clearSelection = (): void => {
        setQuery("");
        setResults([]);
        setSearchError(null);
        onSelectGame(null);
    };

    const header = (
        <div className="flex items-center justify-between gap-3">
            <SectionTitle>1. Select game</SectionTitle>
        </div>
    );

    const topMatch = results[0] ?? null;

    return (
        <Section header={header}>
            {selectedGame ? (
                <div className="flex items-center justify-between gap-3 py-1">
                    <div className="flex items-center gap-2.5">
                        <span className="text-base font-semibold" style={{ fontSize: 16 }}>
                            Game selected:
                        </span>
                        <span
                            style={{
                                fontSize: 15,
                                fontWeight: 600,
                                padding: "3px 10px",
                                borderRadius: 9999,
                                backgroundColor: "rgba(16, 185, 129, 0.16)",
                                border: "1px solid rgba(16, 185, 129, 0.45)",
                                color: "#34d399"
                            }}
                        >
                            {selectedGame.categoryName}
                        </span>
                    </div>
                    <Button variant="ghost" size="md" onClick={clearSelection}>
                        <Icon shape="close" size={16} />
                    </Button>
                </div>
            ) : (
                <div className="flex flex-col gap-3">
                    <div onKeyDown={handleKeyDown}>
                        <InputGroup>
                            <InputGroupAddon align="inline-start">
                                <Icon shape="search" size={16} />
                            </InputGroupAddon>
                            <InputGroupInput
                                value={query}
                                onChange={event => setQuery(event.target.value)}
                                placeholder="Search a game (e.g. Valorant, Overwatch, Minecraft)..."
                            />
                        </InputGroup>
                    </div>

                    {searching && <Description>Searching Medal games...</Description>}
                    {searchError && <ErrorText>{searchError}</ErrorText>}

                    {!searching && query.trim().length > 0 && results.length === 0 && !searchError && (
                        <Description>No games found for "{query.trim()}".</Description>
                    )}

                    {topMatch && !searching && (
                        <Description>
                            Did you mean "{topMatch.categoryName}"? Press Enter to select.
                        </Description>
                    )}

                    {results.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                            {results.map((game, index) => (
                                <Button
                                    key={game.categoryId}
                                    variant={index === 0 ? "primary" : "secondary"}
                                    size="sm"
                                    onClick={() => onSelectGame(game)}
                                >
                                    {game.categoryName}
                                </Button>
                            ))}
                        </div>
                    )}
                </div>
            )}
        </Section>
    );
};

interface ClipCardProps {
    readonly clip: ScreenRecordingClip;
    readonly checked: boolean;
    readonly disabled: boolean;
    readonly onToggle: (id: string) => void;
    readonly onPreview: (clip: ScreenRecordingClip) => void;
}

const ClipCard = ({ clip, checked, disabled, onToggle, onPreview }: ClipCardProps) => {
    const { components } = medalUi();
    const { Label, Description, Icon } = components;

    return (
        <div
            onClick={() => onPreview(clip)}
            style={{
                boxSizing: "border-box",
                cursor: "pointer",
                borderRadius: 10,
                overflow: "hidden",
                border: checked ? "2px solid #ffffff" : "2px solid rgba(255, 255, 255, 0.08)",
                backgroundColor: checked ? "rgba(255, 255, 255, 0.1)" : "rgba(255, 255, 255, 0.03)",
                display: "flex",
                flexDirection: "column",
                transition: "border-color 120ms ease, background-color 120ms ease"
            }}
        >
            <div style={{ position: "relative", aspectRatio: "16 / 9", width: "100%", backgroundColor: "#000" }}>
                {clip.thumbnailPath ? (
                    <img
                        src={toFileUrl(clip.thumbnailPath)}
                        alt={clip.title}
                        loading="lazy"
                        decoding="async"
                        style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                    />
                ) : (
                    <div className="flex h-full w-full items-center justify-center">
                        <Icon shape="video" size={28} />
                    </div>
                )}

                <div
                    onClick={(event: { stopPropagation(): void }) => {
                        event.stopPropagation();
                        if (!disabled) onToggle(clip.localContentId);
                    }}
                    style={{
                        position: "absolute",
                        top: 8,
                        left: 8,
                        padding: "4px",
                        borderRadius: 6,
                        backgroundColor: "rgba(0, 0, 0, 0.65)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        cursor: disabled ? "default" : "pointer"
                    }}
                >
                    <input
                        type="checkbox"
                        checked={checked}
                        disabled={disabled}
                        onChange={() => onToggle(clip.localContentId)}
                        onClick={(event: { stopPropagation(): void }) => event.stopPropagation()}
                        style={{ width: 16, height: 16, cursor: disabled ? "default" : "pointer", accentColor: "#ffffff", margin: 0 }}
                    />
                </div>

                {clip.isVideo && (
                    <div
                        style={{
                            position: "absolute",
                            right: 8,
                            bottom: 8,
                            padding: "4px 6px",
                            borderRadius: 6,
                            backgroundColor: "rgba(0, 0, 0, 0.65)",
                            display: "flex",
                            alignItems: "center",
                            gap: 4
                        }}
                    >
                        <Icon shape="play" size={14} />
                    </div>
                )}
            </div>

            <div className="flex flex-col gap-1 p-2.5">
                <Label className="truncate">{clip.title}</Label>
                <Description className="truncate">{formatDate(clip.createdAtMs)}</Description>
            </div>
        </div>
    );
};

interface ClipPreviewDialogProps {
    readonly clip: ScreenRecordingClip | null;
    readonly checked: boolean;
    readonly onClose: () => void;
    readonly onToggleSelect: (id: string) => void;
}

interface MedalPlayerProps {
    readonly localFileUrl: string;
    readonly content: {
        readonly contentId: string;
        readonly contentTitle: string;
        readonly contentUrl: string;
        readonly contentUrlThumbnail?: string;
    };
    readonly videoOpts?: {
        readonly autoplay?: boolean;
        readonly controls?: boolean;
        readonly loop?: boolean;
        readonly controlsToHide?: readonly string[];
        readonly outlink?: string;
    };
    readonly staticControlBar?: boolean;
    readonly sendTelemetry?: boolean;
    readonly showUser?: boolean;
    readonly showPlayIcon?: boolean;
    readonly wrapperStyle?: Record<string, string | number>;
    readonly videoContainerStyle?: Record<string, string | number>;
    readonly videoStyle?: Record<string, string | number>;
}

const PREVIEW_PLAYER_ID = "mepluh-clip-preview-player";

const PREVIEW_FULLSCREEN_CSS = `
[role="dialog"]:has(#${PREVIEW_PLAYER_ID}[data-window-fs="true"]),
[role="dialog"]:has(#${PREVIEW_PLAYER_ID} [data-mepluh-video-window-fs="true"]),
[data-slot="dialog-content"]:has(#${PREVIEW_PLAYER_ID}[data-window-fs="true"]),
[data-slot="dialog-content"]:has(#${PREVIEW_PLAYER_ID} [data-mepluh-video-window-fs="true"]) {
    transform: none !important;
    translate: none !important;
    scale: none !important;
    inset: 0 !important;
    top: 0 !important;
    left: 0 !important;
    width: 100vw !important;
    max-width: 100vw !important;
    height: 100vh !important;
    max-height: 100vh !important;
    padding: 0 !important;
    margin: 0 !important;
    border: none !important;
    border-radius: 0 !important;
}
#${PREVIEW_PLAYER_ID}[data-window-fs="true"] {
    position: fixed !important;
    inset: 0 !important;
    width: 100vw !important;
    height: 100vh !important;
    max-height: 100vh !important;
    aspect-ratio: auto !important;
    border-radius: 0 !important;
    z-index: 99999 !important;
}
`;

const FULLSCREEN_TARGET_SELECTOR =
    '.full-screen, [title*="Fullscreen"], [title*="fullscreen"], [aria-label*="Fullscreen"], [aria-label*="fullscreen"], [data-shape="controls-maximize"], [data-shape="controls-minimize"]';

const isFullscreenControlClick = (target: EventTarget | null): boolean => {
    if (!(target instanceof Element)) return false;
    return Boolean(target.closest(FULLSCREEN_TARGET_SELECTOR));
};

const ClipPreviewDialog = ({ clip, checked, onClose, onToggleSelect }: ClipPreviewDialogProps) => {
    const { React, components } = medalUi();
    const { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, Button, Description } = components;
    const [MedalPlayer, setMedalPlayer] = React.useState<Component<MedalPlayerProps> | null>(null);
    const [isWindowFullscreen, setIsWindowFullscreen] = React.useState(false);

    React.useEffect(() => {
        let active = true;
        importExport("renderer-MedalPlayerSettings", "t")
            .then(player => {
                if (active) setMedalPlayer(() => player as Component<MedalPlayerProps>);
            })
            .catch(() => {
                // Fall back to standard HTML5 video element
            });
        return () => {
            active = false;
        };
    }, []);

    React.useEffect(() => {
        setIsWindowFullscreen(false);
    }, [clip?.localContentId]);

    React.useEffect(() => {
        if (!isWindowFullscreen) return;
        const onKeyDown = (event: KeyboardEvent): void => {
            if (event.key === "Escape") {
                event.preventDefault();
                event.stopImmediatePropagation();
                setIsWindowFullscreen(false);
            }
        };
        window.addEventListener("keydown", onKeyDown, true);
        return () => window.removeEventListener("keydown", onKeyDown, true);
    }, [isWindowFullscreen]);

    return (
        <Dialog
            open={clip !== null}
            onOpenChange={open => {
                if (!open) {
                    setIsWindowFullscreen(false);
                    onClose();
                }
            }}
        >
            <DialogContent className="max-w-3xl">
                <style>{PREVIEW_FULLSCREEN_CSS}</style>
                {clip && (
                    <>
                        <DialogHeader>
                            <DialogTitle>{clip.title}</DialogTitle>
                        </DialogHeader>
                        <div className="flex flex-col gap-3">
                            {clip.isVideo ? (
                                MedalPlayer ? (
                                    <div
                                        id={PREVIEW_PLAYER_ID}
                                        data-window-fs={isWindowFullscreen ? "true" : "false"}
                                        onClickCapture={(event: { target: EventTarget | null; defaultPrevented: boolean; preventDefault(): void; stopPropagation(): void }) => {
                                            if (!event.defaultPrevented && isFullscreenControlClick(event.target)) {
                                                event.preventDefault();
                                                event.stopPropagation();
                                                setIsWindowFullscreen(prev => !prev);
                                            }
                                        }}
                                        style={{
                                            width: "100%",
                                            aspectRatio: "16 / 9",
                                            maxHeight: "60vh",
                                            borderRadius: 8,
                                            overflow: "hidden",
                                            backgroundColor: "#000"
                                        }}
                                    >
                                        <MedalPlayer
                                            key={clip.localContentId}
                                            localFileUrl={toFileUrl(clip.filePath)}
                                            content={{
                                                contentId: clip.localContentId,
                                                contentTitle: clip.title,
                                                contentUrl: toFileUrl(clip.filePath),
                                                ...(clip.thumbnailPath ? { contentUrlThumbnail: toFileUrl(clip.thumbnailPath) } : {})
                                            }}
                                            videoOpts={{
                                                autoplay: true,
                                                controls: true,
                                                loop: true,
                                                controlsToHide: ["medalLogo", "shareScreen"],
                                                outlink: ""
                                            }}
                                            staticControlBar={false}
                                            sendTelemetry={false}
                                            showUser={false}
                                            showPlayIcon={true}
                                            wrapperStyle={{ width: "100%", height: "100%" }}
                                            videoContainerStyle={{ width: "100%", height: "100%" }}
                                            videoStyle={{ width: "100%", height: "100%", objectFit: "contain" }}
                                        />
                                    </div>
                                ) : (
                                    <video
                                        key={clip.localContentId}
                                        src={toFileUrl(clip.filePath)}
                                        controls
                                        autoPlay
                                        style={{
                                            width: "100%",
                                            maxHeight: "60vh",
                                            borderRadius: 8,
                                            backgroundColor: "#000",
                                            outline: "none",
                                            colorScheme: "dark"
                                        }}
                                    />
                                )
                            ) : (
                                <img
                                    src={toFileUrl(clip.filePath)}
                                    alt={clip.title}
                                    style={{
                                        width: "100%",
                                        maxHeight: "60vh",
                                        objectFit: "contain",
                                        borderRadius: 8,
                                        backgroundColor: "#000"
                                    }}
                                />
                            )}
                            <Description>
                                {formatDate(clip.createdAtMs)} · {clip.folderName ? `${clip.folderName}/${clip.fileName}` : clip.fileName}
                            </Description>
                        </div>
                        <DialogFooter>
                            <Button variant={checked ? "secondary" : "brand"} size="md" onClick={() => onToggleSelect(clip.localContentId)}>
                                {checked ? "Deselect clip" : "Select clip"}
                            </Button>
                            <Button variant="ghost" size="md" onClick={onClose}>
                                Close
                            </Button>
                        </DialogFooter>
                    </>
                )}
            </DialogContent>
        </Dialog>
    );
};

interface CategorizerBodyProps {
    readonly clips: readonly ScreenRecordingClip[];
    readonly onRefresh: () => void;
}

const CategorizerBody = ({ clips, onRefresh }: CategorizerBodyProps) => {
    const { React, components, toast } = medalUi();
    const { Section, SectionTitle, Button, Icon, EmptyState, InputGroup, InputGroupInput, InputGroupAddon, Description, Badge } = components;

    const [selectedGame, setSelectedGame] = React.useState<GameCategoryOption | null>(null);
    const [selectedIds, setSelectedIds] = React.useState<ReadonlySet<string>>(() => new Set());
    const [previewClip, setPreviewClip] = React.useState<ScreenRecordingClip | null>(null);
    const [filter, setFilter] = React.useState("");
    const [progress, setProgress] = React.useState<{ readonly done: number; readonly total: number } | null>(null);
    const [repairing, setRepairing] = React.useState(false);

    React.useEffect(() => {
        const validIds = new Set(clips.map(clip => clip.localContentId));
        setSelectedIds(previous => {
            const next = new Set<string>();
            for (const id of previous) {
                if (validIds.has(id)) next.add(id);
            }
            return next;
        });
    }, [clips]);

    const visibleClips = React.useMemo(() => {
        const trimmed = filter.trim().toLowerCase();
        if (!trimmed) return clips;
        return clips.filter(
            clip =>
                clip.title.toLowerCase().includes(trimmed) ||
                clip.fileName.toLowerCase().includes(trimmed) ||
                formatDate(clip.createdAtMs).toLowerCase().includes(trimmed)
        );
    }, [clips, filter]);

    const toggleClip = (id: string): void => {
        setSelectedIds(previous => {
            const next = new Set(previous);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const selectAllVisible = (): void => {
        setSelectedIds(previous => {
            const next = new Set(previous);
            for (const clip of visibleClips) next.add(clip.localContentId);
            return next;
        });
    };

    const clearSelection = (): void => setSelectedIds(new Set());

    const isRunning = progress !== null;
    const selectedClips = clips.filter(clip => selectedIds.has(clip.localContentId));

    const categorizeSelected = async (): Promise<void> => {
        if (!selectedGame || selectedClips.length === 0 || isRunning) return;

        setProgress({ done: 0, total: selectedClips.length });
        let succeeded = 0;
        let failed = 0;
        let lastError = "";

        for (let index = 0; index < selectedClips.length; index++) {
            const clip = selectedClips[index]!;
            try {
                const moved = await MepluhNative.clips.moveClipFile({
                    localContentId: clip.localContentId,
                    filePath: clip.filePath,
                    gameName: selectedGame.categoryName
                });
                await updateClipCategoryInMedal(clip, selectedGame.categoryId, selectedGame.categoryName, moved.newPath);
                succeeded++;
            } catch (error) {
                failed++;
                lastError = error instanceof Error ? error.message : String(error);
            }
            setProgress({ done: index + 1, total: selectedClips.length });
        }

        notifyClipsChanged();
        setProgress(null);
        clearSelection();
        onRefresh();

        if (failed === 0) {
            toast({
                variant: "success",
                title: `Categorized ${succeeded} clip${succeeded === 1 ? "" : "s"}`,
                description: `Moved to ${selectedGame.categoryName} with original dates preserved.`
            });
        } else {
            toast({
                variant: "error",
                title: `Categorized ${succeeded}, failed ${failed}`,
                description: lastError || "Some clips could not be moved."
            });
        }
    };

    const handleRepairCounts = async (): Promise<void> => {
        if (repairing || isRunning) return;
        setRepairing(true);
        try {
            const repaired = await repairGameCounts();
            toast({
                variant: "success",
                title: repaired > 0 ? `Repaired ${repaired} clip${repaired === 1 ? "" : "s"}` : "Game counts are already up to date",
                ...(repaired > 0 ? { description: "Your Library game count should now match your games." } : {})
            });
        } catch (error) {
            toast({
                variant: "error",
                title: "Failed to repair game count",
                description: error instanceof Error ? error.message : String(error)
            });
        } finally {
            setRepairing(false);
        }
    };

    const clipsHeader = (
        <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
                <SectionTitle>2. Select clips</SectionTitle>
                <Badge variant="secondary">{clips.length}</Badge>
            </div>
            <div className="flex items-center gap-2">
                <Button variant="secondary" size="sm" disabled={isRunning || visibleClips.length === 0} onClick={selectAllVisible}>
                    Select all ({visibleClips.length})
                </Button>
                <Button variant="ghost" size="sm" disabled={isRunning || selectedIds.size === 0} onClick={clearSelection}>
                    Clear
                </Button>
                <Button variant="secondary" size="sm" disabled={isRunning} onClick={onRefresh}>
                    <Icon shape="refresh" size={14} />
                    Refresh
                </Button>
            </div>
        </div>
    );

    const compactGame = selectedGame ? compactName(selectedGame.categoryName) : "";

    const categorizeHeader = (
        <div className="flex flex-wrap items-center justify-between gap-3">
            <SectionTitle>Categorize</SectionTitle>
            <div className="flex items-center gap-2">
                <Button variant="secondary" size="sm" disabled={isRunning || repairing} onClick={() => void handleRepairCounts()}>
                    {repairing ? "Repairing..." : "Repair game count"}
                </Button>
                <Button
                    variant="brand"
                    size="md"
                    disabled={!selectedGame || selectedClips.length === 0 || isRunning}
                    onClick={() => void categorizeSelected()}
                >
                    {progress ? `Categorizing ${progress.done} / ${progress.total}...` : `Categorize Selected (${selectedClips.length})`}
                </Button>
            </div>
        </div>
    );

    return (
        <>
            <Section header={categorizeHeader}>
                <Description>
                    {selectedGame
                        ? `${selectedClips.length} clip${selectedClips.length === 1 ? "" : "s"} selected → ${selectedGame.categoryName}/MedalTV${compactGame || "Game"}...`
                        : "Pick a game and select the clips below, then click Categorize."}
                </Description>
            </Section>

            <GamePickerSection selectedGame={selectedGame} onSelectGame={setSelectedGame} />

            <Section header={clipsHeader}>
                <div className="flex flex-col gap-3">
                    {clips.length > 0 && (
                        <InputGroup>
                            <InputGroupAddon align="inline-start">
                                <Icon shape="search" size={16} />
                            </InputGroupAddon>
                            <InputGroupInput
                                value={filter}
                                onChange={event => setFilter(event.target.value)}
                                placeholder="Filter clips by filename or date..."
                            />
                        </InputGroup>
                    )}

                    {visibleClips.length === 0 ? (
                        <EmptyState
                            compact
                            icon={<Icon shape="video" />}
                            header={clips.length === 0 ? "No Screen Recording clips found" : "No matching clips"}
                            subtext={
                                clips.length === 0
                                    ? "All your local Screen Recording clips are already categorized."
                                    : "Try a different search filter."
                            }
                        />
                    ) : (
                        <div style={CLIP_GRID_STYLE}>
                            {visibleClips.map(clip => (
                                <ClipCard
                                    key={clip.localContentId}
                                    clip={clip}
                                    checked={selectedIds.has(clip.localContentId)}
                                    disabled={isRunning}
                                    onToggle={toggleClip}
                                    onPreview={setPreviewClip}
                                />
                            ))}
                        </div>
                    )}
                </div>
            </Section>

            <ClipPreviewDialog
                clip={previewClip}
                checked={previewClip ? selectedIds.has(previewClip.localContentId) : false}
                onClose={() => setPreviewClip(null)}
                onToggleSelect={toggleClip}
            />
        </>
    );
};

export const createClipCategorizerTab = (_context: SettingsContext) => () => {
    const { Skeleton, ErrorText } = medalUi().components;
    const [clipsState, refresh] = useAsync(() => loadScreenRecordingClips(), []);

    return (
        <TabPage
            icon="video"
            title="Clip Categorizer"
            description="Move old Screen Recording clips into their game folders, rename them like DesktopGameDetect, and update their game in Medal while keeping all dates intact."
        >
            {clipsState.status === "loading" && <Skeleton className="h-64 w-full" />}
            {clipsState.status === "error" && <ErrorText>{clipsState.error}</ErrorText>}
            {clipsState.status === "ready" && <CategorizerBody clips={clipsState.value} onRefresh={refresh} />}
        </TabPage>
    );
};
