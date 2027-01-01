import { Check } from "lucide-react";

import type { BuildingRole } from "@/lib/domain/chore";
import { cn } from "@/lib/utils";

type Tone = "soon" | "plain" | "done";

interface Example {
  title: string;
  detail: string;
  tag: string;
  tone: Tone;
}

/** What the panel shows for each role. Made-up rows, labelled as examples. */
export const INVITE_EXAMPLES: Record<BuildingRole, { heading: string; rows: Example[]; caption: string }> = {
  member: {
    heading: "Your chores, and nothing else to keep track of.",
    rows: [
      { title: "Take out the bins", detail: "Every Tuesday", tag: "Today", tone: "soon" },
      { title: "Water the plants", detail: "Living room", tag: "Thursday", tone: "plain" },
      { title: "Clean the bathroom", detail: "Upstairs", tag: "Done", tone: "done" },
    ],
    caption: "Example chores. Yours show up once you join.",
  },
  owner: {
    heading: "The whole building, in one place.",
    rows: [
      { title: "Furnace filter", detail: "Timer · every 3 months", tag: "In 5 days", tone: "soon" },
      { title: "Leaky kitchen tap", detail: "Repair · plumber booked", tag: "Thursday", tone: "plain" },
      { title: "Take out the bins", detail: "Chore · every Tuesday", tag: "Done", tone: "done" },
    ],
    caption: "Examples. Your building's show up once you join.",
  },
};

const TAG_STYLES: Record<Tone, string> = {
  soon: "bg-due-soon-soft text-due-soon",
  plain: "bg-muted text-muted-foreground",
  done: "bg-ok-soft text-ok",
};

/** The quiet panel beside the invite: a few example rows for the role. Decorative only. */
export function InvitePanel({ role }: { role: BuildingRole }) {
  const { heading, rows, caption } = INVITE_EXAMPLES[role];
  return (
    <div className="flex h-full flex-col justify-center p-10 xl:p-16">
      <div className="flex max-w-md flex-col gap-5">
        <p className="font-heading text-xl font-bold tracking-[-0.01em] text-balance">{heading}</p>
        <ul className="flex flex-col gap-3">
          {rows.map((row) => (
            <li key={row.title} className="flex items-center gap-3 rounded-md border bg-card px-4 py-3">
              <span
                className={cn(
                  "flex size-6 shrink-0 items-center justify-center rounded-full border-2",
                  row.tone === "done" ? "border-ok bg-ok-soft text-ok" : "border-border",
                )}
              >
                {row.tone === "done" && <Check className="size-3.5" strokeWidth={3} />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">{row.title}</span>
                <span className="block truncate text-sm text-muted-foreground">{row.detail}</span>
              </span>
              <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap", TAG_STYLES[row.tone])}>{row.tag}</span>
            </li>
          ))}
        </ul>
        <p className="text-sm text-muted-foreground">{caption}</p>
      </div>
    </div>
  );
}
