import type { IssuedInvite } from "@/features/invites/api";
import { dataReducer, type DataAction } from "@/lib/data/reducer";
import type { AppData } from "@/lib/data/types";
import type { BuildingRole } from "@/lib/domain/chore";
import type { Building } from "@/lib/domain/models";
import type { OutgoingEmail, SendResult } from "@/lib/google/gmail";
import type { GoogleService } from "@/lib/google/scopes";
import { NO_GOOGLE, type GoogleServices } from "../context";
import type { ToolContext } from "./define";

// A tool context with a small made-up building, for tests. Changes go through the app's
// reducer instead of Supabase, and are kept in `saved` so tests can check them. Invites are
// made up too, kept in `invited`, each with a secret token tests can look for.

const building = (id: string, name: string): Building => ({
  id,
  name,
  type: "house",
  address: { line1: "", line2: "", city: "", region: "", postalCode: "", country: "" },
  beds: null,
  baths: null,
  yearBuilt: null,
  sqft: null,
  hemisphere: "north",
});

export function fakeData(): AppData {
  return {
    buildings: [building("b1", "Home"), building("b2", "Someone else's")],
    spaces: [
      { id: "kitchen", buildingId: "b1", name: "Kitchen", kind: "kitchen" },
      { id: "yard", buildingId: "b1", name: "Backyard", kind: "garden" },
      { id: "other-room", buildingId: "b2", name: "Their kitchen", kind: "kitchen" },
    ],
    items: [
      { id: "furnace", buildingId: "b1", spaceId: "kitchen", name: "Furnace", templateKey: null, brand: "", model: "", installedOn: "2020-01-15", notes: "" },
      { id: "other-item", buildingId: "b2", spaceId: "other-room", name: "Their fridge", templateKey: null, brand: "", model: "", installedOn: null, notes: "" },
    ],
    schedules: [
      { id: "filter", itemId: "furnace", title: "Replace filter", repeat: { kind: "interval", count: 3, unit: "month" }, lastDoneOn: "2026-09-01", nextDueOn: "2026-12-01", active: true },
      { id: "other-schedule", itemId: "other-item", title: "Clean coils", repeat: { kind: "interval", count: 1, unit: "year" }, lastDoneOn: null, nextDueOn: "2026-11-25", active: true },
    ],
    logs: [
      { id: "log1", buildingId: "b1", itemId: "furnace", scheduleId: "filter", title: "Replace filter", doneOn: "2026-09-01", note: "", cost: 20, contactIds: ["sam"] },
    ],
    work: [
      { id: "deck", buildingId: "b1", kind: "project", title: "Old deck", status: "idea", spaceId: "yard", itemId: null, performedBy: "diy", cost: null, budget: null, startedOn: null, plannedOn: null, finishedOn: null, notes: "", contactIds: [] },
      { id: "faucet", buildingId: "b1", kind: "repair", title: "Furnace noise", status: "open", spaceId: "kitchen", itemId: "furnace", performedBy: "hired", cost: null, budget: null, startedOn: "2026-11-01", plannedOn: null, finishedOn: null, notes: "", contactIds: ["sam"] },
      { id: "other-work", buildingId: "b2", kind: "project", title: "Their patio", status: "idea", spaceId: null, itemId: null, performedBy: "diy", cost: null, budget: null, startedOn: null, plannedOn: null, finishedOn: null, notes: "", contactIds: [] },
    ],
    contacts: [
      { id: "sam", name: "Sam Rivera", company: "Rivera Plumbing", trade: "plumber", phone: "555-0100", email: "", instagram: "", photoPath: null, whyWeLikeThem: "Fast" },
    ],
    attachments: [],
    chores: [],
    choreTurns: [],
    people: [
      { buildingId: "b1", userId: "user-1", name: "Pat", role: "owner" },
      { buildingId: "b1", userId: "user-2", name: "Lee", role: "member" },
    ],
    userId: "user-1",
    emails: { "user-1": "pat@example.com", "user-2": "lee@example.com" },
    invites: [
      { id: "inv-1", buildingId: "b1", email: "kim@example.com", role: "member", token: "secret-token-kim", invitedBy: "user-1", createdAt: "2026-11-18T10:00:00Z", expiresAt: "2026-11-25T10:00:00Z", emailedAt: "2026-11-18T10:00:05Z" },
      { id: "inv-2", buildingId: "b1", email: "old@example.com", role: "owner", token: "secret-token-old", invitedBy: "user-1", createdAt: "2026-11-01T10:00:00Z", expiresAt: "2026-11-08T10:00:00Z", emailedAt: null },
      { id: "inv-3", buildingId: "b2", email: "theirs@example.com", role: "member", token: "secret-token-theirs", invitedBy: "user-9", createdAt: "2026-11-18T10:00:00Z", expiresAt: "2026-11-25T10:00:00Z", emailedAt: null },
    ],
    memberOf: [],
    currentBuildingId: "b1",
    today: "2026-11-20",
  };
}

/** The made-up invite token for an address, so tests can check it never shows. */
export const fakeToken = (email: string) => `secret-token-for-${email}`;

/** `google` says which Google apps are connected (none by default). */
export function fakeToolContext(google: Partial<GoogleServices> = {}): ToolContext & { saved: DataAction[]; invited: { email: string; role: BuildingRole }[]; emailed: OutgoingEmail[] } {
  const data = fakeData();
  const context = {
    building: data.buildings[0],
    today: data.today,
    data,
    saved: [] as DataAction[],
    invited: [] as { email: string; role: BuildingRole }[],
    emailed: [] as OutgoingEmail[],
    async save(action: DataAction) {
      context.saved.push(action);
      context.data = dataReducer(context.data, action);
    },
    google: { ...NO_GOOGLE, ...google },
    // A made-up token for each connected app.
    googleToken: async (service: GoogleService) => (context.google[service] ? `token-${service}` : null),
    // Every email goes out.
    sendEmail: async (email: OutgoingEmail): Promise<SendResult[]> => {
      context.emailed.push(email);
      return email.to.map((to) => ({ to, sent: true, id: `mail-${to}` }));
    },
    // Every invite is made and emailed. Tests swap this out for refusals and failed emails.
    inviteSteps: (role: BuildingRole) => ({
      create: async (email: string): Promise<IssuedInvite> => {
        context.invited.push({ email, role });
        return { id: `invite-${email}`, email, role, token: fakeToken(email), expiresAt: "2026-11-27T00:00:00Z" };
      },
      send: async () => undefined,
    }),
  };
  return context;
}
