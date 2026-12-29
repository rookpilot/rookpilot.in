"use client";

import { UserPlus } from "lucide-react";
import Link from "next/link";
import { useLayoutEffect, useState } from "react";

import { EmptyState } from "@/components/empty-state";
import { Page } from "@/components/layout/page";
import { PageHeader } from "@/components/layout/page-header";
import { NoBuilding } from "@/components/no-building";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { selectInvites } from "@/features/invites/invites";
import { useCurrentBuilding } from "@/features/shell/hooks/use-current-building";
import type { AppData } from "@/lib/data/types";
import type { Building } from "@/lib/domain/models";

import { selectPeopleRows, type PersonRow } from "../people";
import { PersonAvatar } from "./person-avatar";
import { InviteDialog, type InviteDialogState } from "./invite-dialog";
import { PersonDialog } from "./person-dialog";
import { WaitingToJoin } from "./waiting-to-join";

export function PeopleView() {
  const current = useCurrentBuilding();
  if (!current) return <PeopleSkeleton />;
  if (!current.building) return <NoBuilding />;
  return <People data={current.data} building={current.building} />;
}

function People({ data, building }: { data: AppData; building: Building }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [invite, setInvite] = useState<InviteDialogState | null>(null);
  // Next.js keeps this page mounted but hidden after leaving it, as with back. Close the dialogs
  // then, so coming back shows the list, not someone's details or an old invite left open.
  useLayoutEffect(
    () => () => {
      setOpenId(null);
      setInvite(null);
    },
    [],
  );
  const startInvite = () => setInvite({ step: "create" });
  const { owners, members } = selectPeopleRows(data, building.id);
  // Looked up on each render, so the dialog follows changes, and closes if they're removed.
  const open = [...owners, ...members].find((row) => row.person.userId === openId) ?? null;

  return (
    <Page className="max-w-3xl">
      <PageHeader
        eyebrow={building.name}
        title="People"
        actions={
          <Button onClick={startInvite} aria-haspopup="dialog">
            <UserPlus data-icon="inline-start" />
            Invite someone
          </Button>
        }
      />

      <PeopleSection id="owners" title="Owners" description="They run the building and can see and change everything." rows={owners} onOpen={setOpenId} />
      {members.length > 0 ? (
        <PeopleSection id="members" title="Members" description="They see only the chores assigned to them." rows={members} onOpen={setOpenId} />
      ) : (
        <EmptyState className="flex flex-col items-center gap-3">
          <span>No members yet. Invite the people you share this building with, then assign them chores.</span>
          <Button variant="outline" onClick={startInvite} aria-haspopup="dialog">
            <UserPlus data-icon="inline-start" />
            Invite someone
          </Button>
        </EmptyState>
      )}

      <WaitingToJoin invites={data.invites && selectInvites(data.invites, building.id)} onShowLink={setInvite} />

      <p className="text-sm text-muted-foreground">
        Looking for your plumber? People you hire are under{" "}
        <Link href="/app/contacts" className="font-medium text-foreground underline underline-offset-4 hover:text-primary">
          Pros
        </Link>
        . They don&apos;t get a login.
      </p>

      <PersonDialog row={open} data={data} building={building} onClose={() => setOpenId(null)} />
      <InviteDialog state={invite} building={building} onChange={setInvite} />
    </Page>
  );
}

interface PeopleSectionProps {
  id: string;
  title: string;
  description: string;
  rows: PersonRow[];
  onOpen: (userId: string) => void;
}

function PeopleSection({ id, title, description, rows, onOpen }: PeopleSectionProps) {
  return (
    <section aria-labelledby={`people-${id}`} className="flex flex-col gap-2">
      <div>
        <h2 id={`people-${id}`} className="text-lg font-semibold">
          {title}
        </h2>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      <ul className="flex flex-col divide-y overflow-hidden surface">
        {rows.map((row) => (
          <li key={row.person.userId}>
            <PersonRowButton row={row} onOpen={() => onOpen(row.person.userId)} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function PersonRowButton({ row, onOpen }: { row: PersonRow; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-haspopup="dialog"
      className="flex w-full flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-3 text-left outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
    >
      <PersonAvatar name={row.person.name} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">
          {row.isYou ? (
            <>
              You <span className="font-normal text-muted-foreground">({row.person.name})</span>
            </>
          ) : (
            row.person.name
          )}
        </span>
        {row.email && <span className="block truncate text-xs text-muted-foreground">{row.email}</span>}
      </span>
      {/* On phones this goes on its own line under the name, so the counts always show. */}
      <span className="flex basis-full flex-wrap items-center gap-2 pl-11 sm:basis-auto sm:pl-0">
        <ChoreCounts overdue={row.overdue} soon={row.soon} />
      </span>
    </button>
  );
}

function ChoreCounts({ overdue, soon }: { overdue: number; soon: number }) {
  return (
    <>
      {overdue > 0 && <span className="rounded-full bg-overdue-soft px-2 py-0.5 font-mono text-[11px] whitespace-nowrap text-overdue">{overdue} overdue</span>}
      <span className="text-xs whitespace-nowrap text-muted-foreground">{soon > 0 ? `${soon} in the next 7 days` : "Nothing in the next 7 days"}</span>
    </>
  );
}

export function PeopleSkeleton() {
  return (
    <Page className="max-w-3xl" aria-busy>
      <Skeleton className="h-9 w-48" />
      <Skeleton className="h-40 rounded-xl" />
      <Skeleton className="h-24 rounded-xl" />
    </Page>
  );
}
