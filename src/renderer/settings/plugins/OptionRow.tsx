import { formatKeybind, serializeKeyEvent } from "@shared/keybinds";
import type { KeybindOption, OptionValue, PluginOption, SelectOption } from "@shared/options";
import { medalUi } from "../../medal/components";
import type { MedalNode } from "../../medal/types";

interface OptionRowProps {
    readonly id: string;
    readonly option: PluginOption;
    readonly value: OptionValue;
    readonly onChange: (value: OptionValue) => void;
}

const StringControl = ({ value, onCommit }: { readonly value: string; readonly onCommit: (value: string) => void }) => {
    const { React, components } = medalUi();
    const [draft, setDraft] = React.useState(value);
    React.useEffect(() => setDraft(value), [value]);
    return (
        <components.InputGroup className="w-60">
            <components.InputGroupInput
                value={draft}
                spellCheck={false}
                onChange={event => setDraft(event.target.value)}
                onBlur={() => draft !== value && onCommit(draft)}
            />
        </components.InputGroup>
    );
};

const TextControl = ({ value, onCommit }: { readonly value: string; readonly onCommit: (value: string) => void }) => {
    const { React, components } = medalUi();
    const [draft, setDraft] = React.useState(value);
    React.useEffect(() => setDraft(value), [value]);
    return (
        <components.Textarea
            value={draft}
            rows={5}
            resize="manual"
            spellCheck={false}
            onChange={event => setDraft(event.currentTarget.value)}
            onBlur={() => draft !== value && onCommit(draft)}
        />
    );
};

const SelectControl = ({ option, value, onChange }: { readonly option: SelectOption; readonly value: string; readonly onChange: (value: string) => void }) => {
    const { Handler, Select, SelectTrigger, SelectValue, SelectContent, SelectItem } = medalUi().components;
    const selected = option.choices.find(choice => choice.value === value) ?? option.choices[0];
    return (
        <Handler>
            {labelId => (
                <Select value={value} onValueChange={onChange}>
                    <SelectTrigger className="w-60" aria-label={labelId}>
                        <SelectValue>{selected?.label ?? value}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                        {option.choices.map(choice => (
                            <SelectItem key={choice.value} value={choice.value}>
                                {choice.label}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
            )}
        </Handler>
    );
};

const KeybindControl = ({ option, value, onChange }: { readonly option: KeybindOption; readonly value: string; readonly onChange: (value: string) => void }) => {
    const { React, components } = medalUi();
    const { Button } = components;
    const [recording, setRecording] = React.useState(false);

    React.useEffect(() => {
        if (!recording) return;
        document.documentElement.dataset.mepluhKeybindRecording = "true";
        if (document.activeElement instanceof HTMLElement) {
            document.activeElement.blur();
        }
        const onKeyDown = (event: KeyboardEvent): void => {
            event.preventDefault();
            event.stopPropagation();
            event.stopImmediatePropagation();
            if (event.key === "Escape") {
                setRecording(false);
                return;
            }
            if ((event.key === "Backspace" || event.key === "Delete") && !event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey) {
                onChange("");
                setRecording(false);
                return;
            }
            const serialized = serializeKeyEvent(event);
            if (!serialized) return;
            onChange(serialized);
            setRecording(false);
        };
        const onBlur = (): void => setRecording(false);
        window.addEventListener("keydown", onKeyDown, true);
        window.addEventListener("blur", onBlur);
        return () => {
            delete document.documentElement.dataset.mepluhKeybindRecording;
            window.removeEventListener("keydown", onKeyDown, true);
            window.removeEventListener("blur", onBlur);
        };
    }, [recording, onChange]);

    const isDefault = value === option.default;

    return (
        <div style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
            <Button
                variant={recording ? "brand" : "secondary"}
                size="sm"
                title={recording ? "Press any key combo (Esc to cancel, Backspace to unbind)" : "Click to change hotkey"}
                onClick={() => setRecording(prev => !prev)}
            >
                <span style={{ fontFamily: "monospace", minWidth: "92px", textAlign: "center", display: "inline-block" }}>
                    {recording ? "Press key…" : formatKeybind(value)}
                </span>
            </Button>
            {!isDefault && (
                <Button
                    variant="secondary"
                    size="sm"
                    title={`Reset to ${formatKeybind(option.default)}`}
                    onClick={() => {
                        setRecording(false);
                        onChange(option.default);
                    }}
                >
                    Reset
                </Button>
            )}
        </div>
    );
};

const controlFor = (option: PluginOption, value: OptionValue, onChange: (value: OptionValue) => void): MedalNode => {
    const { Handler, Switch } = medalUi().components;
    switch (option.type) {
        case "boolean":
            return <Handler>{labelId => <Switch aria-labelledby={labelId} checked={value === true} onCheckedChange={onChange} />}</Handler>;
        case "select":
            return <SelectControl option={option} value={String(value)} onChange={onChange} />;
        case "string":
            return <StringControl value={String(value)} onCommit={onChange} />;
        case "text":
            return <TextControl value={String(value)} onCommit={onChange} />;
        case "keybind":
            return <KeybindControl option={option} value={String(value)} onChange={onChange} />;
    }
};

export const OptionRow = ({ id, option, value, onChange }: OptionRowProps) => {
    const { Row, Label, Description } = medalUi().components;
    return <Row id={id} title={<Label>{option.label}</Label>} description={<Description>{option.description}</Description>} handler={controlFor(option, value, onChange)} />;
};
