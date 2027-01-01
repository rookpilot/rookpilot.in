import * as z from "zod";
import { emailListError, inviteAll, MAX_INVITES_AT_ONCE, outcomeMessage, parseEmailList, type InviteOutcome } from "@/features/people/invite-batch";
import { ROLE_DESCRIPTIONS } from "@/features/invites/invites";
import { defineTool } from "./define";
import { count } from "./records";

// People: who logs in to the building, owners and members, and the invites waiting to be used.
// Not pros (contacts.ts), who are hired and don't log in.
//
// Inviting uses the People tab's own code (invite-batch.ts and the invite API), so both say the
// same things. An invite's token is its link: nothing here ever returns it.

export const listPeople = defineTool({
  name: "list_people",
  kind: "read",
  description: "List who's in the building (owners and members, who log in) and the invites not used yet. Not pros: use list_contacts for the people they hire.",
  input: z.object({}),
  run: async (_input, ctx) => {
    const people = ctx.data.people.filter((p) => p.buildingId === ctx.building.id);
    // People are only loaded for buildings the person owns.
    if (people.length === 0) return { note: "Only the building's owners can see who's in it." };
    // An owned building always has an email for its owners, so none at all means they didn't load.
    const emailsLoaded = people.some((p) => ctx.data.emails[p.userId]);
    const invites = ctx.data.invites?.filter((i) => i.buildingId === ctx.building.id);
    return {
      people: people.map((p) => ({
        name: p.name,
        ...(emailsLoaded && { email: ctx.data.emails[p.userId] ?? "" }),
        role: p.role,
        ...(p.userId === ctx.data.userId && { is_you: true }),
      })),
      ...(!emailsLoaded && { emails_note: "Their emails couldn't be loaded just now." }),
      ...(invites
        ? {
            invites: invites.map((i) => ({
              email: i.email,
              role: i.role,
              expires_on: i.expiresAt.slice(0, 10),
              // Day by day: an invite counts as open through the day it expires.
              expired: i.expiresAt.slice(0, 10) < ctx.today,
              emailed: i.emailedAt !== null,
            })),
          }
        : { invites_note: "The invites couldn't be loaded just now, so it isn't known who's waiting to join." }),
    };
  },
});

const roleField = z
  .enum(["member", "owner"])
  .default("member")
  .describe(`member: ${ROLE_DESCRIPTIONS.member} owner: ${ROLE_DESCRIPTIONS.owner} Use owner only when the person says so.`);

export const invitePeople = defineTool({
  name: "invite_people",
  kind: "write",
  change: "new",
  // It emails someone and gives them access, so the person always checks it first.
  alwaysAsk: true,
  description: `Invite people to log in to the building: each gets an email with a link to join. Up to ${MAX_INVITES_AT_ONCE} at once. Only with addresses the person gave you. Not for pros: use create_contact for them.`,
  input: z.object({
    emails: z.string().min(1).describe("The email addresses, separated by commas."),
    role: roleField,
  }),
  // Role is a list of two, so the card shows it as a select.
  choices: async () => ({
    role: {
      options: [
        { value: "member", label: "Member" },
        { value: "owner", label: "Owner" },
      ],
      editable: true,
    },
  }),
  run: async (input, ctx) => {
    const list = parseEmailList(input.emails);
    // A bad address (maybe from an edit on the card) stops the whole batch before anything is sent.
    const problem = emailListError(list);
    if (problem) throw new Error(`${problem} Nothing was sent.`);

    const outcomes = await inviteAll(
      list.emails.map((email) => ({ email })),
      ctx.inviteSteps(input.role),
    );
    const results = outcomes.map((o) => ({ email: o.email, result: resultFor(o) }));
    const invited = outcomes.filter((o) => o.status === "sent" || o.status === "not_sent").length;
    // Nobody got an invite: a failed step, with the reason for each address.
    if (invited === 0) throw new Error(`No one was invited. ${results.map((r) => `${r.email}: ${r.result}`).join(" ")}`);
    return { invited: count(invited, "person", "people"), role: input.role, results };
  },
});

/** One address's result in plain words. Never the invite itself: it holds the link. */
function resultFor(outcome: InviteOutcome): string {
  const message = outcomeMessage(outcome);
  return outcome.status === "not_sent" ? `${message} The link is in the People tab, under Waiting to join.` : message;
}
