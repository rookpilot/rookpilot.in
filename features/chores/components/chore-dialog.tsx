"use client";

import { Pause, Play, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";

import { DialogForm, FormDialog } from "@/components/form/form-dialog";
import { FormField } from "@/components/form/form-field";
import { MentionField, type MentionFieldHandle } from "@/components/form/mention-field";
import { SelectField } from "@/components/form/select-field";
import { TextareaField } from "@/components/form/textarea-field";
import { FilterChips } from "@/components/segmented-control";
import { Button } from "@/components/ui/button";
import { isValidRepeat, type Chore, type Person } from "@/lib/domain/chore";
import type { ISODate, Space } from "@/lib/domain/models";
import { PEOPLE_PATH } from "@/features/people/routes";

import type { ChoreForm } from "../actions";
import { RepeatFields, repeatDraft, repeatFromDraft } from "./repeat-fields";

interface ChoreDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Edit this one; leave out to add a new one. */
  chore?: Chore;
  /** Who a new chore is for at first, like the person it was opened for on the People tab. */
  defaultAssigneeId?: string | null;
  people: Person[];
  /** The signed-in person, marked "(you)" in the pickers. */
  userId: string | null;
  rooms: Space[];
  today: ISODate;
  onSave: (form: ChoreForm) => void;
  onSetActive: (active: boolean) => void;
  onDelete: () => void;
}

/** Adding or changing a chore. */
export function ChoreDialog({ open, onOpenChange, onSave, onSetActive, onDelete, ...props }: ChoreDialogProps) {
  const close = (run: () => void) => () => {
    run();
    onOpenChange(false);
  };
  return (
    <FormDialog open={open} onOpenChange={onOpenChange}>
      <ChoreFormBody
        {...props}
        onSave={(form) => close(() => onSave(form))()}
        onSetActive={(active) => close(() => onSetActive(active))()}
        onDelete={close(onDelete)}
        onLeave={() => onOpenChange(false)}
      />
    </FormDialog>
  );
}

const NOBODY = "none";

interface ChoreFormBodyProps extends Omit<ChoreDialogProps, "open" | "onOpenChange"> {
  /** Closes the dialog when following a link out of it, so it isn't left open on the hidden page. */
  onLeave: () => void;
}

function ChoreFormBody({ chore, defaultAssigneeId, people, userId, rooms, today, onSave, onSetActive, onDelete, onLeave }: ChoreFormBodyProps) {
  const [title, setTitle] = useState(chore?.title ?? "");
  const [assigneeId, setAssigneeId] = useState((chore ? chore.assigneeId : defaultAssigneeId) ?? NOBODY);
  const [startsOn, setStartsOn] = useState(chore?.startsOn ?? today);
  const [repeat, setRepeat] = useState(() => repeatDraft(chore?.repeat, chore?.startsOn ?? today));
  const [spaceId, setSpaceId] = useState(chore?.spaceId ?? "");
  const [notes, setNotes] = useState(chore?.notes ?? "");

  const rule = repeatFromDraft(repeat);
  const canSubmit = title.trim().length > 0 && /^\d{4}-\d{2}-\d{2}$/.test(startsOn) && isValidRepeat(rule);
  const mentions = useRef<MentionFieldHandle>(null);
  // Real names for matching what's typed; "(you)" is only a label.
  const options = people.map((p) => ({ id: p.userId, name: p.name, label: p.userId === userId ? `${p.name} (you)` : undefined }));

  return (
    <DialogForm
      title={chore ? "Edit chore" : "Add a chore"}
      description={chore ? undefined : "Type @ in the title to assign it to someone."}
      submitLabel={chore ? "Save" : "Add chore"}
      canSubmit={canSubmit}
      onSubmit={() => {
        // A name typed after @ but not picked yet, like "Take out trash @Maya", still counts.
        const typed = mentions.current?.resolve();
        const assignee = typed ? typed.option.id : assigneeId;
        onSave({
          title: typed ? typed.text : title,
          notes,
          spaceId: spaceId || null,
          assigneeId: assignee === NOBODY ? null : assignee,
          repeat: rule,
          startsOn,
          active: chore?.active ?? true,
        });
      }}
    >
      <MentionField
        label="Title"
        placeholder="Take out trash @Maya"
        value={title}
        onChange={setTitle}
        options={options}
        onPick={(person) => setAssigneeId(person.id)}
        handle={mentions}
        autoFocus
      />

      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-medium" aria-hidden="true">
          Assigned to
        </span>
        <FilterChips
          label="Assigned to"
          value={assigneeId}
          options={[...options.map((o) => ({ value: o.id, label: `@${o.label ?? o.name}` })), { value: NOBODY, label: "No one yet" }]}
          onChange={(value) => {
            // The last choice wins, so an "@name" typed earlier no longer counts.
            setAssigneeId(value);
            mentions.current?.dismissAll();
          }}
        />
        {people.length <= 1 && (
          <p className="text-xs text-muted-foreground">
            To give chores to others,{" "}
            <Link href={PEOPLE_PATH} onClick={onLeave} className="font-medium text-foreground underline underline-offset-4 hover:text-primary">
              invite them from People
            </Link>
            .
          </p>
        )}
      </div>

      <RepeatFields draft={repeat} onChange={setRepeat} />

      <FormField
        label={repeat.kind === "once" ? "Due" : "Starts"}
        type="date"
        value={startsOn}
        onChange={(e) => setStartsOn(e.target.value)}
        error={startsOn ? undefined : "Pick a date."}
      />

      <SelectField label="Room (optional)" value={spaceId} onChange={(e) => setSpaceId(e.target.value)}>
        <option value="">No room</option>
        {rooms.map((room) => (
          <option key={room.id} value={room.id}>
            {room.name}
          </option>
        ))}
      </SelectField>

      <TextareaField label="Notes" optional rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />

      {chore && (
        <div className="flex flex-wrap gap-2 border-t pt-4">
          <Button type="button" variant="outline" size="sm" onClick={() => onSetActive(!chore.active)}>
            {chore.active ? <Pause data-icon="inline-start" /> : <Play data-icon="inline-start" />}
            {chore.active ? "Pause chore" : "Resume chore"}
          </Button>
          <Button type="button" variant="ghost" size="sm" className="text-destructive hover:text-destructive" onClick={onDelete}>
            <Trash2 data-icon="inline-start" />
            Delete chore
          </Button>
        </div>
      )}
    </DialogForm>
  );
}
