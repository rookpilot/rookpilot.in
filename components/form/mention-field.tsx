"use client";

import { useId, useRef, useState } from "react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { matchNames, mentionAt, removeMention, type Mention } from "@/lib/mentions";
import { cn } from "@/lib/utils";

export interface MentionOption {
  id: string;
  name: string;
}

interface MentionFieldProps extends Omit<React.ComponentProps<typeof Input>, "id" | "value" | "onChange"> {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: MentionOption[];
  /** Called with the picked person. The "@name" is already gone from the text. */
  onPick: (option: MentionOption) => void;
  hint?: string;
}

/**
 * A text field where typing "@" suggests people. Arrow keys move, Enter or a click picks,
 * Escape closes the suggestions (and not the dialog around it).
 */
export function MentionField({ label, value, onChange, options, onPick, hint, className, ...inputProps }: MentionFieldProps) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [mention, setMention] = useState<Mention | null>(null);
  const [active, setActive] = useState(0);
  // Escape hides the suggestions until the next "@".
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);

  const matches = mention ? matchNames(options, mention.query) : [];
  const open = mention !== null && matches.length > 0 && dismissedAt !== mention.start;
  const listId = `${id}-people`;

  function track(text: string, caret: number | null) {
    const next = caret === null ? null : mentionAt(text, caret);
    if (next?.start !== mention?.start || next?.query !== mention?.query) setActive(0);
    setMention(next);
  }

  function pick(option: MentionOption) {
    const el = input.current;
    if (!mention || !el) return;
    const { text, caret } = removeMention(value, mention, el.selectionStart ?? value.length);
    onChange(text);
    onPick(option);
    setMention(null);
    requestAnimationFrame(() => el.setSelectionRange(caret, caret));
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (!open) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((i) => (i + step + matches.length) % matches.length);
    } else if (event.key === "Enter") {
      // Picks the person instead of sending the form.
      event.preventDefault();
      pick(matches[active]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      setDismissedAt(mention.start);
    }
  }

  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        <Input
          ref={input}
          id={id}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-activedescendant={open ? `${listId}-${active}` : undefined}
          aria-describedby={hint ? `${id}-hint` : undefined}
          data-suggestions-open={open}
          autoComplete="off"
          className="h-10"
          value={value}
          onChange={(event) => {
            onChange(event.target.value);
            track(event.target.value, event.target.selectionStart);
          }}
          onSelect={(event) => track(event.currentTarget.value, event.currentTarget.selectionStart)}
          onKeyDown={onKeyDown}
          onBlur={() => setMention(null)}
          {...inputProps}
        />
        {open && (
          <ul
            id={listId}
            role="listbox"
            aria-label="People"
            className="absolute top-full right-0 left-0 z-10 mt-1 overflow-hidden rounded-md border bg-popover py-1 shadow-md"
          >
            {matches.map((option, index) => (
              <li
                key={option.id}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={index === active}
                // Keeps focus in the field, so the blur doesn't close the list first.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => pick(option)}
                className={cn("cursor-pointer px-3 py-1.5 text-sm", index === active && "bg-accent text-accent-foreground")}
              >
                @{option.name}
              </li>
            ))}
          </ul>
        )}
      </div>
      {hint && (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
    </div>
  );
}
