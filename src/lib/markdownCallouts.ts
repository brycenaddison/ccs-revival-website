/**
 * Obsidian-compatible Markdown callouts (`> [!note] Optional title`).
 *
 * Dependency-free so both the browser Markdown pipeline and the Node SEO scripts share one
 * source of truth for canonical types, aliases, tones and plain-text excerpt stripping.
 */

export type CalloutType =
  | "note"
  | "abstract"
  | "info"
  | "todo"
  | "tip"
  | "success"
  | "question"
  | "warning"
  | "failure"
  | "danger"
  | "bug"
  | "example"
  | "quote";

export type CalloutTone =
  | "blue"
  | "teal"
  | "green"
  | "orange"
  | "red"
  | "purple"
  | "neutral";

export type CalloutFold = "none" | "open" | "closed";

export interface CalloutDefinition {
  type: CalloutType;
  label: string;
  aliases: readonly string[];
  tone: CalloutTone;
}

export const CALLOUT_TYPES: readonly CalloutDefinition[] = [
  { type: "note", label: "Note", aliases: [], tone: "blue" },
  { type: "abstract", label: "Abstract", aliases: ["summary", "tldr"], tone: "teal" },
  { type: "info", label: "Info", aliases: [], tone: "blue" },
  { type: "todo", label: "Todo", aliases: [], tone: "blue" },
  { type: "tip", label: "Tip", aliases: ["hint", "important"], tone: "teal" },
  { type: "success", label: "Success", aliases: ["check", "done"], tone: "green" },
  { type: "question", label: "Question", aliases: ["help", "faq"], tone: "orange" },
  { type: "warning", label: "Warning", aliases: ["caution", "attention"], tone: "orange" },
  { type: "failure", label: "Failure", aliases: ["fail", "missing"], tone: "red" },
  { type: "danger", label: "Danger", aliases: ["error"], tone: "red" },
  { type: "bug", label: "Bug", aliases: [], tone: "red" },
  { type: "example", label: "Example", aliases: [], tone: "purple" },
  { type: "quote", label: "Quote", aliases: ["cite"], tone: "neutral" },
];

const BY_NAME = new Map<string, CalloutDefinition>();
for (const def of CALLOUT_TYPES) {
  BY_NAME.set(def.type, def);
  for (const alias of def.aliases) BY_NAME.set(alias, def);
}

const SPECIAL_TITLES: Record<string, string> = {
  tldr: "TL;DR",
  faq: "FAQ",
};

export interface ResolvedCallout {
  type: CalloutType;
  tone: CalloutTone;
  defaultTitle: string;
}

/** Resolve any `[!type]` identifier to its canonical style and default title; unknown types fall back to `note`. */
export function resolveCallout(rawType: string): ResolvedCallout {
  const key = rawType.toLowerCase();
  const def = BY_NAME.get(key) ?? CALLOUT_TYPES[0];
  const defaultTitle =
    SPECIAL_TITLES[key] ?? (key ? key[0].toUpperCase() + key.slice(1) : def.label);
  return { type: def.type, tone: def.tone, defaultTitle };
}

/** Matches a callout header marker at the start of a blockquote line so excerpts keep only the title and body. */
export const CALLOUT_EXCERPT_MARKER =
  /(^|\n)(?:[ \t]*>[ \t]*)+\[![a-zA-Z0-9_-]+\][+-]?(?=[ \t\r\n]|$)[ \t]*/g;
