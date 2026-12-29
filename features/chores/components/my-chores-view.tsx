"use client";

import { format } from "date-fns";
import { RotateCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { EmptyState } from "@/components/empty-state";
import { PageLoading } from "@/components/page-loading";
import { SegmentedControl } from "@/components/segmented-control";
import { Button } from "@/components/ui/button";
import { CalendarNav } from "@/features/schedule/components/calendar-nav";
import { CalendarLegend, type LegendKey } from "@/features/schedule/components/event-chip";
import { MonthCalendar } from "@/features/schedule/components/month-calendar";
import { WeekCalendar } from "@/features/schedule/components/week-calendar";
import type { CalendarEvent } from "@/features/schedule/events";
import { useSaveTimeZone } from "@/features/settings/hooks/use-save-time-zone";
import { useCalendarView } from "@/hooks/use-calendar-view";
import { reloadAppDataFresh } from "@/lib/data/store";
import { visibleRange } from "@/lib/calendar";
import { formatShortDate, fromISODate } from "@/lib/dates";
import type { ISODate } from "@/lib/domain/models";
import { MY_CHORES_PATH } from "@/lib/supabase/routes";

import { useMyChores } from "../hooks/use-my-chores";
import { groupNow, handOffChoices, nameIn, nextUp, selectMyEvents, selectMyTurns, type MyTurn } from "../my-chores";
import type { MyChoresData } from "../my-chores-load";
import type { MyChoresStore } from "../my-chores-store";
import { myChoresArrival, type Roles } from "../routes";
import { MyChoresHeader } from "./my-chores-header";
import { MyTurnCard } from "./my-turn-card";
import { MyTurnDialog } from "./my-turn-dialog";

const VIEWS = [
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
] as const;

/** Only colors that can show here: every date is the person's own, so none is unassigned. */
const LEGEND: LegendKey[] = [
  { label: "Overdue", tone: "overdue" },
  { label: "Today", tone: "due_soon" },
  { label: "Upcoming", tone: "ok" },
  { label: "Done (struck through)", tone: "done" },
];

/** /my-chores: a member's own chores, with Done, Undo and handing a date to someone else. */
export function MyChoresView() {
  const router = useRouter();
  const { snapshot, store } = useMyChores();
  // For chore emails: their own "today", if they have no time zone saved yet. In the background.
  useSaveTimeZone();
  const { status, data, today } = snapshot;
  const roles: Roles =
    status === "failed" && !data
      ? { status: "failed" }
      : data
        ? { status: "ready", ownsBuilding: data.ownsBuilding, memberSomewhere: data.buildings.length > 0 }
        : { status: "loading" };
  const arrival = myChoresArrival(roles);
  const redirect = "redirect" in arrival ? arrival.redirect : null;

  useEffect(() => {
    if (!redirect) return;
    // The owner app must decide from data at least as new as this, or changed roles could loop.
    reloadAppDataFresh();
    router.replace(redirect);
  }, [redirect, router]);

  if (!arrival.show) return <PageLoading label="Loading your chores" />;

  return (
    <>
      <MyChoresHeader ownsBuilding={data?.ownsBuilding ?? false} />
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 px-4 py-6 sm:py-8">
        {data ? (
          <MyChores data={data} today={today} store={store} />
        ) : (
          <div className="flex flex-col items-center gap-3 py-16 text-center" role="alert">
            <h1 className="text-xl font-bold">Couldn&apos;t load your chores</h1>
            <p className="text-sm text-muted-foreground">Check your connection and try again.</p>
            <Button className="h-11" onClick={() => void store.load()}>
              <RotateCw data-icon="inline-start" />
              Try again
            </Button>
          </div>
        )}
      </main>
    </>
  );
}

function MyChores({ data, today, store }: { data: MyChoresData; today: ISODate; store: MyChoresStore }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const turns = selectMyTurns(data);
  const now = groupNow(turns, today);
  const next = nextUp(turns, today);
  const manyBuildings = data.buildings.length > 1;
  const me = data.people.find((p) => p.userId === data.userId && p.name !== "Someone")?.name;
  const open = turns.find((t) => t.turn.id === openId) ?? null;
  const handedBy = (entry: MyTurn) => (entry.turn.handedFrom ? nameIn(data, entry.turn.buildingId, entry.turn.handedFrom) : null);

  function done(entry: MyTurn) {
    if (!store.complete(entry.turn.id)) return;
    toast.success(`${entry.chore.title} is done`, { action: { label: "Undo", onClick: () => store.reopen(entry.turn.id) } });
  }
  const undo = (entry: MyTurn) => store.reopen(entry.turn.id);
  function handOff(entry: MyTurn, to: { userId: string; name: string }) {
    if (store.handOff(entry.turn.id, to.userId)) toast.success(`Handed to ${to.name}`);
  }

  const subtitle = [format(fromISODate(today), "EEEE, MMMM d"), !manyBuildings && data.buildings[0]?.name].filter(Boolean).join(" · ");
  const heading = now.left > 0 ? `${now.left} ${now.left === 1 ? "chore" : "chores"} to do` : "All done for today";

  const cards = (entries: MyTurn[]) =>
    entries.map((entry) => (
      <MyTurnCard
        key={entry.turn.id}
        entry={entry}
        today={today}
        handedBy={handedBy(entry)}
        showBuilding={manyBuildings}
        onOpen={() => setOpenId(entry.turn.id)}
        onDone={() => done(entry)}
        onUndo={() => undo(entry)}
      />
    ));

  return (
    <>
      <div>
        <p className="text-sm text-muted-foreground">{subtitle}</p>
        <h1 className="font-heading text-2xl font-bold sm:text-3xl">{turns.length === 0 ? (me ? `Hi, ${me}` : "My chores") : me ? `${heading}, ${me}` : heading}</h1>
      </div>

      {turns.length === 0 ? (
        <EmptyState>No chores yet. They&apos;ll show up here when someone assigns you one.</EmptyState>
      ) : (
        <>
          {now.overdue.length + now.today.length > 0 ? (
            <div className="flex flex-col gap-5">
              {now.overdue.length > 0 && <CardGroup id="overdue" label="Overdue">{cards(now.overdue)}</CardGroup>}
              {now.today.length > 0 && <CardGroup id="today" label="Today">{cards(now.today)}</CardGroup>}
            </div>
          ) : (
            <EmptyState className="text-base">
              Nothing due today. Enjoy it!
              {next && (
                <span className="mt-1 block text-sm">
                  Next up:{" "}
                  <button type="button" className="font-medium text-foreground underline underline-offset-4" onClick={() => setOpenId(next.turn.id)}>
                    {next.chore.title}
                  </button>
                  , {formatShortDate(next.turn.dueOn, today)}
                </span>
              )}
            </EmptyState>
          )}

          <MyCalendar turns={turns} today={today} onOpen={(event) => event.type === "chore" && setOpenId(event.turn.id)} />
        </>
      )}

      <MyTurnDialog
        entry={open}
        today={today}
        handedBy={open ? handedBy(open) : null}
        others={open ? handOffChoices(data, open.turn.buildingId) : []}
        showBuilding={manyBuildings}
        onClose={() => setOpenId(null)}
        onDone={() => open && done(open)}
        onUndo={() => open && undo(open)}
        onHandOff={(person) => open && handOff(open, person)}
      />
    </>
  );
}

function CardGroup({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={`my-chores-${id}`} className="flex flex-col gap-2">
      <h2 id={`my-chores-${id}`} className="group-label">
        {label}
      </h2>
      <ul className="flex flex-col gap-2">{children}</ul>
    </section>
  );
}

function MyCalendar({ turns, today, onOpen }: { turns: MyTurn[]; today: ISODate; onOpen: (event: CalendarEvent) => void }) {
  const calendar = useCalendarView({ path: MY_CHORES_PATH, storageKey: "rookpilot.my-chores.view", defaultView: "week", today });
  // This page has no list view: a ?view=list link shows the week.
  const view = calendar.view === "month" ? "month" : "week";
  const { from, to } = visibleRange(view, calendar.anchor);
  const events = selectMyEvents(turns, today, from, to);

  return (
    <section aria-labelledby="my-calendar" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="my-calendar" className="text-lg font-bold">
          My calendar
        </h2>
        <SegmentedControl label="Calendar view" value={view} options={VIEWS} onChange={calendar.setView} />
      </div>
      <CalendarNav view={view} anchor={calendar.anchor} today={today} goTo={calendar.goTo} />
      {view === "week" ? (
        <WeekCalendar anchor={calendar.anchor} today={today} events={events} onOpen={onOpen} />
      ) : (
        <MonthCalendar anchor={calendar.anchor} today={today} events={events} onOpen={onOpen} onShowDay={calendar.showWeek} />
      )}
      <CalendarLegend keys={LEGEND} />
    </section>
  );
}
