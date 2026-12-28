import { Pencil } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { AppData } from "@/lib/data/types";
import { describeRepeat, type Chore } from "@/lib/domain/chore";

import { personName } from "../events";

interface AllChoresProps {
  chores: Chore[];
  data: AppData;
  onEdit: (chore: Chore) => void;
}

/** Every chore in the building: who has it, how often, and where. */
export function AllChores({ chores, data, onEdit }: AllChoresProps) {
  const rooms = new Map(data.spaces.map((s) => [s.id, s.name]));
  return (
    <section aria-labelledby="all-chores" className="flex flex-col gap-2">
      <h2 id="all-chores" className="text-lg font-bold">
        All chores
      </h2>
      <ul className="flex flex-col divide-y overflow-hidden surface">
        {chores.map((chore) => (
          <li key={chore.id} className="flex items-center gap-3 px-4 py-2.5">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{chore.title}</span>
              <span className="block truncate text-xs text-muted-foreground">
                {[personName(data, chore.buildingId, chore.assigneeId), describeRepeat(chore.repeat), chore.spaceId && rooms.get(chore.spaceId)]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </span>
            {!chore.active && <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">Paused</span>}
            <Button variant="ghost" size="sm" aria-label={`Edit ${chore.title}`} onClick={() => onEdit(chore)}>
              <Pencil data-icon="inline-start" />
              Edit
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
