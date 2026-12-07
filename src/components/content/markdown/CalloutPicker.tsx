import { useId, useState } from "react";
import { CALLOUT_TYPES, type CalloutFold, type CalloutType } from "@/lib/markdownCallouts";
import { cn } from "@/lib/cn";
import { CALLOUT_ICONS } from "./calloutIcons";
import type { CalloutSpec } from "./commands";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

const FOLD_OPTIONS: readonly { value: CalloutFold; label: string }[] = [
  { value: "none", label: "Static" },
  { value: "open", label: "Expanded (+)" },
  { value: "closed", label: "Collapsed (-)" },
];

/** Shared by the toolbar and context menu through the editor's insertion popover. */
export function CalloutPicker({ onInsert, onCancel }: {
  onInsert: (spec: CalloutSpec) => void;
  onCancel: () => void;
}) {
  const [type, setType] = useState<CalloutType>("note");
  const [title, setTitle] = useState("");
  const [fold, setFold] = useState<CalloutFold>("none");
  const titleId = useId();
  const current = CALLOUT_TYPES.find(item => item.type === type) ?? CALLOUT_TYPES[0];

  function submit() {
    onInsert({ type, title, fold });
  }

  return (
    <div
      className="space-y-3"
      onKeyDown={event => {
        if (event.key === "Enter" && !event.nativeEvent.isComposing && event.target instanceof HTMLInputElement) {
          event.preventDefault();
          submit();
        }
      }}
    >
      <p className="font-semibold text-text-bright">Insert callout</p>

      <div>
        <span className="mb-1.5 block text-xs text-text-secondary">Type</span>
        <div role="group" aria-label="Callout type" className="grid grid-cols-2 gap-1">
          {CALLOUT_TYPES.map(def => {
            const Icon = CALLOUT_ICONS[def.type];
            const selected = def.type === type;
            return (
              <button
                key={def.type}
                type="button"
                data-callout-tone={def.tone}
                aria-pressed={selected}
                onClick={() => setType(def.type)}
                className={cn(
                  "flex min-w-0 cursor-pointer items-center gap-1.5 rounded-sm border px-2 py-1 text-left text-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                  selected
                    ? "border-brand bg-brand/15 text-text-bright"
                    : "border-border bg-bg3 text-text hover:bg-bg-input",
                )}
              >
                <Icon size={13} className="shrink-0 text-[var(--callout-color)]" aria-hidden="true" />
                <span className="min-w-0 truncate">{def.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <label htmlFor={titleId} className="mb-1 block text-xs text-text-secondary">
          Title (optional)
        </label>
        <Input
          id={titleId}
          value={title}
          onChange={event => setTitle(event.target.value)}
          placeholder={`Default (${current.label})`}
        />
      </div>

      <div>
        <span className="mb-1.5 block text-xs text-text-secondary">Behavior</span>
        <ToggleGroup
          type="single"
          variant="outline"
          size="xs"
          spacing={1}
          value={fold}
          onValueChange={next => { if (next) setFold(next as CalloutFold); }}
          aria-label="Callout collapse behavior"
          className="w-full"
        >
          {FOLD_OPTIONS.map(option => (
            <ToggleGroupItem key={option.value} value={option.value} className="flex-1 text-[11px]">
              {option.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>

      <div className="flex gap-2">
        <Button type="button" onClick={submit}>Insert callout</Button>
        <Button variant="outline" type="button" onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  );
}
