"use client";

import { useId } from "react";

import { FormField } from "@/components/form/form-field";
import { SelectField } from "@/components/form/select-field";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { fromISODate } from "@/lib/dates";
import { REPEAT_KIND_LABELS, REPEAT_LIMITS, WEEKDAY_SHORT, type ChoreRepeat, type ChoreRepeatKind, type Weekday } from "@/lib/domain/chore";

/** What the repeat fields hold while they're being edited. Counts stay text until saved. */
export interface RepeatDraft {
  kind: ChoreRepeatKind;
  days: string;
  weeks: string;
  weekdays: Weekday[];
  monthDay: string;
}

export function repeatDraft(repeat: ChoreRepeat | undefined, startsOn: string): RepeatDraft {
  const startDay = fromISODate(startsOn).getDay() as Weekday;
  return {
    kind: repeat?.kind ?? "weekly",
    days: String(repeat?.kind === "days" ? repeat.count : 3),
    weeks: String(repeat?.kind === "weekly" ? repeat.count : 1),
    weekdays: repeat?.kind === "weekly" ? repeat.weekdays : [startDay],
    monthDay: String(repeat?.kind === "monthly" ? repeat.day : Number(startsOn.slice(8, 10)) || 1),
  };
}

/** The repeat the draft describes. Checked with isValidRepeat before saving. */
export function repeatFromDraft(draft: RepeatDraft): ChoreRepeat {
  switch (draft.kind) {
    case "once":
      return { kind: "once" };
    case "days":
      return { kind: "days", count: Number(draft.days) };
    case "weekly":
      return { kind: "weekly", count: Number(draft.weeks), weekdays: [...draft.weekdays].sort((a, b) => a - b) };
    case "monthly":
      return { kind: "monthly", day: Number(draft.monthDay) };
  }
}

interface RepeatFieldsProps {
  draft: RepeatDraft;
  onChange: (draft: RepeatDraft) => void;
}

/** "Repeats", and the fields that kind of repeat needs. */
export function RepeatFields({ draft, onChange }: RepeatFieldsProps) {
  const weekdaysId = useId();
  const set = (patch: Partial<RepeatDraft>) => onChange({ ...draft, ...patch });
  const outside = (value: string, min: number, max: number) => {
    const n = Number(value);
    return value !== "" && (!Number.isInteger(n) || n < min || n > max);
  };

  return (
    <>
      <SelectField label="Repeats" value={draft.kind} onChange={(e) => set({ kind: e.target.value as ChoreRepeatKind })}>
        {(Object.keys(REPEAT_KIND_LABELS) as ChoreRepeatKind[]).map((kind) => (
          <option key={kind} value={kind}>
            {REPEAT_KIND_LABELS[kind]}
          </option>
        ))}
      </SelectField>

      {draft.kind === "days" && (
        <FormField
          label="Every how many days?"
          type="number"
          inputMode="numeric"
          min={REPEAT_LIMITS.days.min}
          max={REPEAT_LIMITS.days.max}
          value={draft.days}
          onChange={(e) => set({ days: e.target.value })}
          error={outside(draft.days, REPEAT_LIMITS.days.min, REPEAT_LIMITS.days.max) ? `Use a whole number from 1 to ${REPEAT_LIMITS.days.max}.` : undefined}
        />
      )}

      {draft.kind === "weekly" && (
        <>
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium" id={weekdaysId}>
              On
            </span>
            <ToggleGroup
              type="multiple"
              size="sm"
              spacing={1}
              aria-labelledby={weekdaysId}
              value={draft.weekdays.map(String)}
              onValueChange={(values) => set({ weekdays: values.map(Number) as Weekday[] })}
              className="flex-wrap"
            >
              {WEEKDAY_SHORT.map((day, index) => (
                <ToggleGroupItem
                  key={day}
                  value={String(index)}
                  className="h-8 min-w-11 rounded-full border bg-card px-2.5 text-[13px] data-[state=on]:border-foreground/40 data-[state=on]:bg-primary-soft data-[state=on]:font-semibold"
                >
                  {day}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            {draft.weekdays.length === 0 && <p className="text-xs text-destructive">Pick at least one day.</p>}
          </div>
          <FormField
            label="Every how many weeks?"
            type="number"
            inputMode="numeric"
            min={REPEAT_LIMITS.weeks.min}
            max={REPEAT_LIMITS.weeks.max}
            value={draft.weeks}
            onChange={(e) => set({ weeks: e.target.value })}
            error={outside(draft.weeks, REPEAT_LIMITS.weeks.min, REPEAT_LIMITS.weeks.max) ? `Use a whole number from 1 to ${REPEAT_LIMITS.weeks.max}.` : undefined}
          />
        </>
      )}

      {draft.kind === "monthly" && (
        <FormField
          label="Day of the month"
          type="number"
          inputMode="numeric"
          min={REPEAT_LIMITS.monthDay.min}
          max={REPEAT_LIMITS.monthDay.max}
          value={draft.monthDay}
          onChange={(e) => set({ monthDay: e.target.value })}
          hint="Short months use their last day."
          error={outside(draft.monthDay, 1, REPEAT_LIMITS.monthDay.max) ? "Use a day from 1 to 31." : undefined}
        />
      )}
    </>
  );
}
