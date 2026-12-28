import { ChevronLeft, ChevronRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { rangeLabel, shiftAnchor, type CalendarView } from "@/lib/calendar";
import type { ISODate } from "@/lib/domain/models";

interface CalendarNavProps {
  view: Exclude<CalendarView, "list">;
  anchor: ISODate;
  today: ISODate;
  goTo: (date: ISODate) => void;
}

/** Previous, Today, Next, and the week or month showing. */
export function CalendarNav({ view, anchor, today, goTo }: CalendarNavProps) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex items-center gap-1">
        <Button variant="outline" size="icon-sm" aria-label={`Previous ${view}`} onClick={() => goTo(shiftAnchor(view, anchor, -1))}>
          <ChevronLeft />
        </Button>
        <Button variant="outline" size="sm" onClick={() => goTo(today)}>
          Today
        </Button>
        <Button variant="outline" size="icon-sm" aria-label={`Next ${view}`} onClick={() => goTo(shiftAnchor(view, anchor, 1))}>
          <ChevronRight />
        </Button>
      </div>
      <h2 className="text-lg font-bold" aria-live="polite">
        {rangeLabel(view, anchor)}
      </h2>
    </div>
  );
}
