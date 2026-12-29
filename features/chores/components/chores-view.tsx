"use client";

import { Plus } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useLayoutEffect, useState } from "react";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { EmptyState } from "@/components/empty-state";
import { Page } from "@/components/layout/page";
import { PageHeader } from "@/components/layout/page-header";
import { NoBuilding } from "@/components/no-building";
import { FilterChips, SegmentedControl } from "@/components/segmented-control";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { CalendarNav } from "@/features/schedule/components/calendar-nav";
import { CalendarLegend, type LegendKey } from "@/features/schedule/components/event-chip";
import { MonthCalendar } from "@/features/schedule/components/month-calendar";
import { WeekCalendar } from "@/features/schedule/components/week-calendar";
import type { CalendarEvent } from "@/features/schedule/events";
import { useCurrentBuilding } from "@/features/shell/hooks/use-current-building";
import { useCalendarView } from "@/hooks/use-calendar-view";
import { visibleRange, type CalendarView } from "@/lib/calendar";
import { selectSpaces } from "@/lib/data/selectors";
import type { AppData } from "@/lib/data/types";
import type { Chore } from "@/lib/domain/chore";
import type { Building } from "@/lib/domain/models";

import { createChoreActions } from "../actions";
import { groupTurns, selectChoreEvents, selectChores, selectPeople, selectTurns, type PersonFilter, type TurnEntry } from "../events";
import { CHORES_PATH, choresHrefWith, readChoresParams, urlAddDialog } from "../routes";
import { AllChores } from "./all-chores";
import { ChoreDialog } from "./chore-dialog";
import { ChoreList } from "./chore-list";
import { TurnDialog } from "./turn-dialog";

const VIEWS: { value: CalendarView; label: string }[] = [
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
  { value: "list", label: "List" },
];

const LEGEND: LegendKey[] = [
  { label: "Overdue", tone: "overdue" },
  { label: "Today", tone: "due_soon" },
  { label: "Upcoming", tone: "ok" },
  { label: "Done (struck through)", tone: "done" },
  { label: "Nobody assigned", tone: "work" },
];

export function ChoresView() {
  const current = useCurrentBuilding();
  if (!current) return <ChoresSkeleton />;
  if (!current.building) return <NoBuilding />;
  return <Chores data={current.data} building={current.building} />;
}

type Editing = { mode: "add" } | { mode: "edit"; choreId: string } | null;

function Chores({ data, building }: { data: AppData; building: Building }) {
  const { view, anchor, setView, goTo, showWeek } = useCalendarView({ path: CHORES_PATH, storageKey: "rookpilot.chores.view", defaultView: "week", today: data.today });
  const router = useRouter();
  const params = useSearchParams();
  const [openTurnId, setOpenTurnId] = useState<string | null>(null);
  const [editingState, setEditing] = useState<Editing>(null);
  const [deleting, setDeleting] = useState<Chore | null>(null);
  // The URL whose add dialog was just closed, so it stays closed until the URL catches up.
  const [closedAddAt, setClosedAddAt] = useState<string | null>(null);

  // Next.js keeps this page mounted but hidden after leaving it. Dialogs are passing moments, so
  // close them when it's hidden: coming back shows the page itself, not a dialog left open.
  useLayoutEffect(
    () => () => {
      setOpenTurnId(null);
      setEditing(null);
      setDeleting(null);
      setClosedAddAt(null);
    },
    [],
  );

  const actions = createChoreActions(data, building);
  const people = selectPeople(data, building.id);
  // Whose dates show, and whether to open "Add a chore", come from the URL (see routes.ts).
  const fromUrl = readChoresParams(params, people);
  const filter: PersonFilter = fromUrl.filter;
  const setFilter = (next: PersonFilter) => router.replace(choresHrefWith(params, { filter: next }), { scroll: false });
  const urlAdd = urlAddDialog(fromUrl.adding, params.toString(), closedAddAt);
  if (urlAdd.closedAt !== closedAddAt) setClosedAddAt(urlAdd.closedAt);
  const addingFromUrl = urlAdd.open;
  const editing: Editing = editingState ?? (addingFromUrl ? { mode: "add" } : null);

  const chores = selectChores(data, building.id);
  const turns = selectTurns(data, building.id, filter);
  // Looked up on each render, so the dialog shows changes as soon as they're made.
  const openEntry = selectTurns(data, building.id).find((e) => e.turn.id === openTurnId) ?? null;
  const editingChore = editing?.mode === "edit" ? chores.find((c) => c.id === editing.choreId) : undefined;
  const addFor = !editingState && addingFromUrl ? fromUrl.addFor : null;

  function closeEditing() {
    setEditing(null);
    if (fromUrl.adding) {
      setClosedAddAt(params.toString());
      router.replace(choresHrefWith(params, { adding: false }), { scroll: false });
    }
  }

  const filters = [
    { value: "all", label: "Everyone" },
    ...people.map((p) => ({ value: p.userId, label: p.userId === data.userId ? "You" : p.name })),
    { value: "none", label: "Unassigned" },
  ];

  function openEvent(event: CalendarEvent) {
    if (event.type === "chore") setOpenTurnId(event.turn.id);
  }

  const done = (entry: TurnEntry) => actions.complete(entry.turn);

  return (
    <Page className="max-w-7xl">
      <PageHeader
        eyebrow={building.name}
        title="Chores"
        description="One-time and repeating chores, and who does each date."
        actions={
          <Button onClick={() => setEditing({ mode: "add" })}>
            <Plus data-icon="inline-start" />
            Add chore
          </Button>
        }
      />

      {chores.length === 0 ? (
        <EmptyState>
          <div className="flex flex-col items-center gap-3">
            <p>No chores yet. Add one, like taking out the trash every Tuesday.</p>
            <Button onClick={() => setEditing({ mode: "add" })}>
              <Plus data-icon="inline-start" />
              Add chore
            </Button>
          </div>
        </EmptyState>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <FilterChips label="Show chores for" value={filter} options={filters} onChange={setFilter} />
            <SegmentedControl label="View" value={view} options={VIEWS} onChange={setView} />
          </div>

          {view === "list" ? (
            <ChoreList groups={groupTurns(turns, data.today)} data={data} onOpen={(entry) => setOpenTurnId(entry.turn.id)} onDone={done} />
          ) : (
            <div className="flex flex-col gap-3">
              <CalendarNav view={view} anchor={anchor} today={data.today} goTo={goTo} />
              {(() => {
                const { from, to } = visibleRange(view, anchor);
                const events = selectChoreEvents(data, building.id, filter, from, to);
                return view === "week" ? (
                  <WeekCalendar anchor={anchor} today={data.today} events={events} onOpen={openEvent} />
                ) : (
                  <MonthCalendar anchor={anchor} today={data.today} events={events} onOpen={openEvent} onShowDay={showWeek} />
                );
              })()}
              <CalendarLegend keys={LEGEND} />
            </div>
          )}

          <AllChores chores={chores} data={data} onEdit={(chore) => setEditing({ mode: "edit", choreId: chore.id })} />
        </>
      )}

      <TurnDialog
        entry={openEntry}
        data={data}
        people={people}
        onClose={() => setOpenTurnId(null)}
        onComplete={() => openEntry && actions.complete(openEntry.turn)}
        onReopen={() => openEntry && actions.reopen(openEntry.turn)}
        onHandOff={(to) => openEntry && actions.handOff(openEntry.turn, to)}
        onEdit={() => openEntry && setEditing({ mode: "edit", choreId: openEntry.chore.id })}
      />
      <ChoreDialog
        // A new key per chore, so the form starts fresh.
        key={editingChore?.id ?? `new:${addFor ?? ""}`}
        open={editing !== null}
        onOpenChange={(open) => !open && closeEditing()}
        chore={editingChore}
        defaultAssigneeId={addFor}
        people={people}
        userId={data.userId}
        rooms={selectSpaces(data, building.id)}
        today={data.today}
        onSave={(form) => actions.save(form, editingChore)}
        onSetActive={(active) => editingChore && actions.setActive(editingChore, active)}
        onDelete={() => editingChore && setDeleting(editingChore)}
      />
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={`Delete ${deleting?.title ?? "chore"}?`}
        description="This deletes the chore and all its dates, including its history of who did what."
        confirmLabel="Delete chore"
        onConfirm={() => {
          if (deleting) actions.remove(deleting.id);
          setDeleting(null);
        }}
      />
    </Page>
  );
}

export function ChoresSkeleton() {
  return (
    <Page className="max-w-7xl" aria-busy>
      <Skeleton className="h-9 w-48" />
      <Skeleton className="h-96 rounded-xl" />
    </Page>
  );
}
