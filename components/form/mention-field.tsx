"use client";

import { useId, useImperativeHandle, useRef, useState } from "react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { isMentionStart, matchNames, mentionAt, mentionEndingAt, removeMention, shiftIndex, typedMentions, type Mention } from "@/lib/mentions";
import { cn } from "@/lib/utils";

export interface MentionOption {
  id: string;
  /** The real name, used for matching. */
  name: string;
  /** Shown in the suggestions instead of the name, like "Alex (you)". */
  label?: string;
}

/** What the form around the field can ask it for. */
export interface MentionFieldHandle {
  /** The last typed "@name" that names one person, with the text it leaves. Null if none, or if it would leave the text empty. */
  resolve: () => { text: string; option: MentionOption } | null;
  /** Ignore every "@" typed so far, as when someone is picked another way. */
  dismissAll: () => void;
}

interface MentionFieldProps extends Omit<React.ComponentProps<typeof Input>, "id" | "value" | "onChange" | "ref"> {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: MentionOption[];
  /** Called with the picked person. The "@name" is already gone from the text. */
  onPick: (option: MentionOption) => void;
  handle?: React.Ref<MentionFieldHandle>;
  hint?: string;
}

/**
 * A text field where typing "@" suggests people. Arrow keys move, Enter or a click picks,
 * and a space after a name that fits one person picks them too. Escape closes the
 * suggestions (and not the dialog around it), and leaves that "@" as plain text.
 */
export function MentionField({ label, value, onChange, options, onPick, handle, hint, className, ...inputProps }: MentionFieldProps) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [mention, setMention] = useState<Mention | null>(null);
  const [active, setActive] = useState(0);
  // Where each "@" closed with Escape is. One drops out when its "@" is deleted.
  const [dismissed, setDismissed] = useState<number[]>([]);

  const matches = mention ? matchNames(options, mention.query) : [];
  const open = mention !== null && matches.length > 0 && !dismissed.includes(mention.start);
  const listId = `${id}-people`;

  useImperativeHandle(handle, () => ({
    resolve() {
      const last = typedMentions(value, options, dismissed).at(-1);
      if (!last) return null;
      const { text } = removeMention(value, last.start, last.end);
      return text.trim() ? { text, option: last.person } : null;
    },
    dismissAll() {
      setDismissed(Array.from({ length: value.length }, (_, i) => i).filter((i) => isMentionStart(value, i)));
    },
  }));

  /** Changes the text, keeping the closed "@"s in step with it. */
  function change(next: string) {
    setDismissed((list) =>
      list.flatMap((at) => {
        const moved = shiftIndex(value, next, at);
        return moved !== null && isMentionStart(next, moved) ? [moved] : [];
      }),
    );
    onChange(next);
  }

  function track(text: string, caret: number | null) {
    const next = caret === null ? null : mentionAt(text, caret);
    if (next?.start !== mention?.start || next?.query !== mention?.query) setActive(0);
    setMention(next);
  }

  function pickRange(text: string, start: number, end: number, option: MentionOption) {
    const el = input.current;
    const result = removeMention(text, start, end);
    change(result.text);
    onPick(option);
    setMention(null);
    if (el) requestAnimationFrame(() => el.setSelectionRange(result.caret, result.caret));
  }

  function onInput(event: React.ChangeEvent<HTMLInputElement>) {
    const text = event.target.value;
    const caret = event.target.selectionStart;
    // A space typed right after a name that fits one person picks them.
    if (caret !== null && text.length === value.length + 1 && /\s/.test(text[caret - 1] ?? "")) {
      const typed = mentionEndingAt(text, caret - 1, options);
      // The space comes after the "@", so the "@" is where it was.
      if (typed && !dismissed.includes(typed.start)) {
        pickRange(text, typed.start, typed.end, typed.person);
        return;
      }
    }
    change(text);
    track(text, caret);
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
      pickRange(value, mention.start, input.current?.selectionStart ?? value.length, matches[active]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      setDismissed((list) => [...list, mention.start]);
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
          onChange={onInput}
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
                onClick={() => pickRange(value, mention.start, input.current?.selectionStart ?? value.length, option)}
                className={cn("cursor-pointer px-3 py-1.5 text-sm", index === active && "bg-accent text-accent-foreground")}
              >
                @{option.label ?? option.name}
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
