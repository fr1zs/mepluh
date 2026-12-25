const MODIFIER_CODES = new Set([
    "ShiftLeft",
    "ShiftRight",
    "ControlLeft",
    "ControlRight",
    "AltLeft",
    "AltRight",
    "MetaLeft",
    "MetaRight",
    "OSLeft",
    "OSRight",
    "Unidentified"
]);

const CODE_LABELS: Readonly<Record<string, string>> = {
    ArrowLeft: "←",
    ArrowRight: "→",
    ArrowUp: "↑",
    ArrowDown: "↓",
    Comma: ",",
    Period: ".",
    Slash: "/",
    Backslash: "\\",
    BracketLeft: "[",
    BracketRight: "]",
    Semicolon: ";",
    Quote: "'",
    Backquote: "`",
    Minus: "-",
    Equal: "=",
    Space: "Space",
    Enter: "Enter",
    Tab: "Tab",
    Backspace: "Backspace",
    Delete: "Del",
    Home: "Home",
    End: "End",
    PageUp: "PgUp",
    PageDown: "PgDn"
};

export const serializeKeyEvent = (event: KeyboardEvent): string | null => {
    if (!event.code || MODIFIER_CODES.has(event.code)) return null;
    const parts: string[] = [];
    if (event.ctrlKey) parts.push("Ctrl");
    if (event.altKey) parts.push("Alt");
    if (event.shiftKey) parts.push("Shift");
    if (event.metaKey) parts.push("Meta");
    parts.push(event.code);
    return parts.join("+");
};

export const matchesKeybind = (event: KeyboardEvent, binding: string): boolean => {
    const trimmed = binding.trim();
    if (!trimmed) return false;
    const parts = trimmed.split("+");
    const code = parts.pop();
    if (!code || event.code !== code) return false;
    const mods = new Set(parts);
    return (
        event.ctrlKey === mods.has("Ctrl") &&
        event.altKey === mods.has("Alt") &&
        event.shiftKey === mods.has("Shift") &&
        event.metaKey === mods.has("Meta")
    );
};

export const formatKeybind = (binding: string): string => {
    const trimmed = binding.trim();
    if (!trimmed) return "Unbound";
    const parts = trimmed.split("+");
    const code = parts.pop() ?? "";
    let keyLabel = CODE_LABELS[code];
    if (!keyLabel) {
        if (code.startsWith("Key")) keyLabel = code.slice(3);
        else if (code.startsWith("Digit")) keyLabel = code.slice(5);
        else if (code.startsWith("Numpad")) keyLabel = `Num ${code.slice(6)}`;
        else keyLabel = code;
    }
    return [...parts, keyLabel].join(" + ");
};
