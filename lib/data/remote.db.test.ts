import { readFileSync } from "node:fs";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { toISODate } from "@/lib/dates";
import type { Database, Json } from "@/lib/supabase/database.types";
import { getItemTemplate } from "@/lib/templates/items";

import { loadMyChores } from "@/features/chores/my-chores-load";
import { acceptInvite, createInvite } from "@/features/invites/api";
import { inviteErrorKey } from "@/features/invites/invites";

import { buildItems } from "./builders";
import { attachmentPath, contactPhotoPath, uploadFile, type Bucket } from "./files";
import { dataReducer, type DataAction } from "./reducer";
import { choreToRow } from "./rows";
import { loadAppData, persist } from "./remote";
import type { AppData } from "./types";

/*
 * Runs every kind of change through the real save code against local Supabase, then
 * reloads and checks the database matches what the screen showed.
 * Needs local Supabase with the seed data: run with `npm run db:test`.
 */

const enabled = process.env.SUPABASE_DB_TESTS === "1";

function localEnv() {
  const env = Object.fromEntries(
    readFileSync(".env.local", "utf8")
      .split("\n")
      .filter((line) => line.includes("=") && !line.startsWith("#"))
      .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]),
  );
  return { url: env.NEXT_PUBLIC_SUPABASE_URL, key: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY };
}

const today = "2026-11-05";
const id = () => crypto.randomUUID();
const byId = <T extends { id: string }>(list: T[]) => [...list].sort((a, b) => a.id.localeCompare(b.id));

/** The parts of the data that belong to one building, plus one contact, in a stable order. */
function slice(data: AppData, buildingId: string, contactId: string) {
  const items = data.items.filter((i) => i.buildingId === buildingId);
  const itemIds = new Set(items.map((i) => i.id));
  return {
    buildings: data.buildings.filter((b) => b.id === buildingId),
    spaces: byId(data.spaces.filter((s) => s.buildingId === buildingId)),
    items: byId(items),
    schedules: byId(data.schedules.filter((s) => itemIds.has(s.itemId))),
    logs: byId(data.logs.filter((l) => l.buildingId === buildingId)).map((l) => ({ ...l, contactIds: [...l.contactIds].sort() })),
    work: byId(data.work.filter((w) => w.buildingId === buildingId)).map((w) => ({ ...w, contactIds: [...w.contactIds].sort() })),
    contacts: data.contacts.filter((c) => c.id === contactId),
  };
}

describe.skipIf(!enabled)("saving to Supabase", () => {
  let supabase: SupabaseClient<Database>;
  let state: AppData;
  const buildingId = id();
  const contactId = id();

  async function apply(action: DataAction) {
    const before = state;
    state = dataReducer(state, action);
    await persist(supabase, action, before);
  }

  beforeAll(async () => {
    const { url, key } = localEnv();
    supabase = createClient<Database>(url, key, { auth: { persistSession: false } });
    const { error } = await supabase.auth.signInWithPassword({ email: "test@rookpilot.dev", password: "password123" });
    if (error) throw new Error(`Sign in as the seed user failed (run npm run db:reset?): ${error.message}`);
    state = { ...(await loadAppData(supabase, today)), currentBuildingId: null };
  });

  afterAll(async () => {
    await supabase.from("buildings").delete().eq("id", buildingId);
    await supabase.from("contacts").delete().eq("id", contactId);
  });

  it("loads the seed user's buildings", () => {
    expect(state.buildings.map((b) => b.name)).toContain("Elm Street house");
  });

  it("saves every kind of change, and a reload matches the screen", async () => {
    const kitchen = id();
    const garage = id();

    await apply({
      type: "addBuilding",
      building: {
        id: buildingId,
        name: "Save test house",
        type: "house",
        address: { line1: "1 Test Way", line2: "", city: "Portland", region: "OR", postalCode: "97201", country: "US" },
        beds: 2,
        baths: 1,
        yearBuilt: null,
        sqft: null,
        hemisphere: "north",
      },
      spaces: [{ id: kitchen, buildingId, name: "Kitchen", kind: "kitchen" }],
      items: [],
      schedules: [],
    });
    await apply({ type: "updateBuilding", id: buildingId, patch: { name: "Save test home", sqft: 900 } });
    await apply({ type: "addSpace", space: { id: garage, buildingId, name: "Garage", kind: "garage" } });
    await apply({ type: "updateSpace", id: garage, patch: { name: "Big garage", kind: "garage" } });

    const created = buildItems(
      { buildingId, spaceId: kitchen, name: "Fridge filter", template: getItemTemplate("fridge_filter") ?? null, count: 2, installedOn: null, hemisphere: "north", today },
      id,
    );
    await apply({ type: "addItems", ...created });
    const [first, second] = created.items;
    await apply({ type: "updateItem", id: first.id, patch: { brand: "Acme", installedOn: "2026-01-02" } });

    const extra = { id: id(), itemId: first.id, title: "Check seal", repeat: { kind: "seasonal" as const, seasons: ["spring" as const] }, lastDoneOn: null, nextDueOn: "2027-03-01", active: true };
    await apply({ type: "addSchedule", schedule: extra });
    await apply({ type: "updateSchedule", id: extra.id, patch: { active: false } });

    await apply({
      type: "addContact",
      contact: { id: contactId, name: "Save test plumber", company: "", trade: "Plumber", phone: "", email: "", instagram: "", photoPath: null, whyWeLikeThem: "" },
    });
    await apply({ type: "updateContact", id: contactId, patch: { phone: "(503) 555-0100" } });

    const timer = created.schedules.find((s) => s.itemId === first.id)!;
    await apply({
      type: "completeSchedules",
      completions: [
        {
          log: { id: id(), buildingId, itemId: first.id, scheduleId: timer.id, title: timer.title, doneOn: today, note: "Swapped it", cost: 39.99, contactIds: [contactId] },
          lastDoneOn: today,
          nextDueOn: "2027-05-05",
        },
      ],
    });

    const repair = id();
    await apply({
      type: "addWork",
      work: {
        id: repair, buildingId, kind: "repair", title: "Drip", status: "open", spaceId: kitchen, itemId: second.id, performedBy: "hired",
        cost: null, budget: null, startedOn: today, plannedOn: null, finishedOn: null, notes: "", contactIds: [contactId],
      },
    });
    await apply({ type: "updateWork", id: repair, patch: { status: "fixed", finishedOn: today } });
    // Moving the item to the garage takes its repair along.
    await apply({ type: "updateItem", id: second.id, patch: { spaceId: garage } });

    const reloaded = { ...(await loadAppData(supabase, today)), currentBuildingId: null };
    expect(slice(reloaded, buildingId, contactId)).toEqual(slice(state, buildingId, contactId));
  });

  it("saves deletes, and the database removes or unlinks what depended on them", async () => {
    const repair = state.work.find((w) => w.buildingId === buildingId)!;
    await apply({ type: "updateWork", id: repair.id, patch: { contactIds: [] } });
    await apply({ type: "deleteSchedule", id: state.schedules.find((s) => s.title === "Check seal")!.id });
    await apply({ type: "deleteItem", id: repair.itemId! });
    await apply({ type: "deleteSpace", id: state.spaces.find((s) => s.buildingId === buildingId && s.name === "Big garage")!.id });
    await apply({ type: "deleteContact", id: contactId });

    let reloaded = { ...(await loadAppData(supabase, today)), currentBuildingId: null };
    expect(slice(reloaded, buildingId, contactId)).toEqual(slice(state, buildingId, contactId));

    await apply({ type: "deleteBuilding", id: buildingId });
    reloaded = { ...(await loadAppData(supabase, today)), currentBuildingId: null };
    expect(reloaded.buildings.some((b) => b.id === buildingId)).toBe(false);
    expect(reloaded.items.some((i) => i.buildingId === buildingId)).toBe(false);
  });
});

describe.skipIf(!enabled)("files in Supabase Storage", () => {
  const elm = "b0000000-0000-0000-0000-000000000001";
  const moms = "b0000000-0000-0000-0000-000000000002";
  const dana = "c0000000-0000-0000-0000-000000000001"; // test's contact, tagged on Elm Street's repair
  const priya = "c0000000-0000-0000-0000-000000000002"; // test's contact, not tagged anywhere
  const ownerId = "11111111-1111-1111-1111-111111111111";
  const partnerId = "22222222-2222-2222-2222-222222222222"; // a member of Elm Street, and owner of Mom's house
  const file = () => new Blob(["%PDF-1.4 test"], { type: "application/pdf" });
  const photo = () => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: "image/jpeg" });

  let owner: SupabaseClient<Database>;
  let partner: SupabaseClient<Database>;
  let state: AppData;
  const uploaded: { bucket: Bucket; path: string; client: () => SupabaseClient<Database> }[] = [];

  async function signIn(email: string) {
    const { url, key } = localEnv();
    const client = createClient<Database>(url, key, { auth: { persistSession: false } });
    const { error } = await client.auth.signInWithPassword({ email, password: "password123" });
    if (error) throw new Error(`Sign in as ${email} failed (run npm run db:reset?): ${error.message}`);
    return client;
  }

  async function put(client: SupabaseClient<Database>, bucket: Bucket, path: string, blob: Blob) {
    await uploadFile(client, bucket, path, blob, blob.type);
    uploaded.push({ bucket, path, client: () => client });
  }

  const canRead = async (client: SupabaseClient<Database>, bucket: Bucket, path: string) =>
    !(await client.storage.from(bucket).download(path)).error;

  beforeAll(async () => {
    owner = await signIn("test@rookpilot.dev");
    partner = await signIn("partner@rookpilot.dev");
    state = { ...(await loadAppData(owner, today)), currentBuildingId: null };
  });

  afterAll(async () => {
    for (const { bucket, path, client } of uploaded) await client().storage.from(bucket).remove([path]);
  });

  /** Makes partner a second owner of Elm Street for `run`, then a member again. */
  async function asSecondOwner(run: () => Promise<void>) {
    const setRole = async (role: "owner" | "member") => {
      const { error } = await owner.from("building_members").update({ role }).eq("building_id", elm).eq("user_id", partnerId);
      if (error) throw error;
    };
    await setRole("owner");
    try {
      await run();
    } finally {
      await setRole("member");
    }
  }

  it("loads the emails of everyone in the buildings the person owns, and nobody else's", async () => {
    expect(state.emails).toMatchObject({ [ownerId]: "test@rookpilot.dev", [partnerId]: "partner@rookpilot.dev" });
    // Partner owns Mom's house alone and is only a member of Elm Street, so sees just their own.
    const data = await loadAppData(partner, today);
    expect(data.emails).toEqual({ [partnerId]: "partner@rookpilot.dev" });
  });

  it("changes a role through the save code, and refuses to leave a building without an owner", async () => {
    const setRole = (client: SupabaseClient<Database>, userId: string, role: "owner" | "member") =>
      persist(client, { type: "setPersonRole", buildingId: elm, userId, role }, state);
    await setRole(owner, partnerId, "owner");
    try {
      expect((await loadAppData(partner, today)).buildings.map((b) => b.id).sort()).toEqual([elm, moms].sort());
    } finally {
      await setRole(owner, partnerId, "member");
    }
    expect((await loadAppData(partner, today)).buildings.map((b) => b.id)).toEqual([moms]);
    await expect(setRole(owner, ownerId, "member")).rejects.toMatchObject({ code: "P0001" });
  });

  it("counts a change the access rules skip as failed, so the screen reloads", async () => {
    // Partner is only a member of Elm Street: the rules let the delete through but change nothing.
    await expect(persist(partner, { type: "removePerson", buildingId: elm, userId: ownerId }, state)).rejects.toThrow("Nothing was changed");
    await expect(persist(partner, { type: "setPersonRole", buildingId: elm, userId: partnerId, role: "owner" }, state)).rejects.toThrow("Nothing was changed");
  });

  it("loads only the buildings the person owns, not ones they're a member of", async () => {
    const data = await loadAppData(partner, today);
    expect(data.buildings.map((b) => b.id)).toEqual([moms]);
    expect(new Set(data.spaces.map((s) => s.buildingId))).toEqual(new Set([moms]));
    expect(data.items.every((i) => i.buildingId === moms)).toBe(true);
  });

  it("shares a building's files with its owners only", async () => {
    const elmFile = attachmentPath(elm, id(), "Garage receipt.pdf");
    const momsFile = attachmentPath(moms, id(), "Furnace manual.pdf");
    await put(owner, "attachments", elmFile, file());
    await put(partner, "attachments", momsFile, file());

    expect(await canRead(partner, "attachments", elmFile)).toBe(false);
    await expect(uploadFile(partner, "attachments", attachmentPath(elm, id(), "member.pdf"), file(), "application/pdf")).rejects.toThrow();
    expect(await canRead(owner, "attachments", momsFile)).toBe(false);
    await expect(uploadFile(owner, "attachments", attachmentPath(moms, id(), "sneaky.pdf"), file(), "application/pdf")).rejects.toThrow();
    await asSecondOwner(async () => {
      expect(await canRead(partner, "attachments", elmFile)).toBe(true);
    });
  });

  it("shows a contact's photo only to owners of a building where it's tagged", async () => {
    const danaPhoto = contactPhotoPath(ownerId, dana, id());
    const priyaPhoto = contactPhotoPath(ownerId, priya, id());
    await put(owner, "contact-photos", danaPhoto, photo());
    await put(owner, "contact-photos", priyaPhoto, photo());

    expect(await canRead(partner, "contact-photos", danaPhoto)).toBe(false);
    await asSecondOwner(async () => {
      expect(await canRead(partner, "contact-photos", danaPhoto)).toBe(true);
      expect(await canRead(partner, "contact-photos", priyaPhoto)).toBe(false);
      await expect(uploadFile(partner, "contact-photos", contactPhotoPath(ownerId, dana, id()), photo(), "image/jpeg")).rejects.toThrow();
    });
  });

  it("saves a file's row, and deleting it removes the stored file", async () => {
    const item = state.items.find((i) => i.buildingId === elm)!;
    const attachmentId = id();
    const storagePath = attachmentPath(elm, attachmentId, "filter.pdf");
    await uploadFile(owner, "attachments", storagePath, file(), "application/pdf");
    const attachment = { id: attachmentId, buildingId: elm, itemId: item.id, workId: null, logEntryId: null, kind: "manual" as const, storagePath, fileName: "filter.pdf", contentType: "application/pdf", sizeBytes: 13 };

    let before = state;
    state = dataReducer(state, { type: "addAttachment", attachment });
    await persist(owner, { type: "addAttachment", attachment }, before);
    before = state;
    state = dataReducer(state, { type: "updateAttachment", id: attachmentId, patch: { fileName: "Filter manual.pdf" } });
    await persist(owner, { type: "updateAttachment", id: attachmentId, patch: { fileName: "Filter manual.pdf" } }, before);

    const reloaded = await loadAppData(owner, today);
    expect(reloaded.attachments.find((a) => a.id === attachmentId)).toEqual({ ...attachment, fileName: "Filter manual.pdf" });

    before = state;
    state = dataReducer(state, { type: "deleteAttachment", id: attachmentId });
    await persist(owner, { type: "deleteAttachment", id: attachmentId }, before);
    expect(await canRead(owner, "attachments", storagePath)).toBe(false);
    expect((await loadAppData(owner, today)).attachments.some((a) => a.id === attachmentId)).toBe(false);
  });
});

describe.skipIf(!enabled)("chores in Supabase", () => {
  const elm = "b0000000-0000-0000-0000-000000000001";
  const partnerId = "22222222-2222-2222-2222-222222222222"; // a member of Elm Street, and owner of Mom's house
  const choreId = id();
  // The person's own date, as the app sends it.
  const browserToday = toISODate(new Date());

  let owner: SupabaseClient<Database>;
  let partner: SupabaseClient<Database>;
  let state: AppData;

  async function signIn(email: string) {
    const { url, key } = localEnv();
    const client = createClient<Database>(url, key, { auth: { persistSession: false } });
    const { error } = await client.auth.signInWithPassword({ email, password: "password123" });
    if (error) throw new Error(`Sign in as ${email} failed (run npm run db:reset?): ${error.message}`);
    return client;
  }

  async function apply(action: DataAction) {
    const before = state;
    state = dataReducer(state, action);
    await persist(owner, action, before);
  }

  const reload = async () => {
    state = { ...(await loadAppData(owner, browserToday)), currentBuildingId: elm };
  };
  const turnsOf = (data: AppData) => data.choreTurns.filter((t) => t.choreId === choreId);

  beforeAll(async () => {
    owner = await signIn("test@rookpilot.dev");
    partner = await signIn("partner@rookpilot.dev");
    await reload();
  });

  afterAll(async () => {
    await owner.from("chores").delete().eq("id", choreId);
  });

  it("loads the people in the owner's buildings, with names", () => {
    expect(state.userId).toBe("11111111-1111-1111-1111-111111111111");
    // test owns Elm Street; partner and member are members there.
    expect(state.people.filter((p) => p.buildingId === elm).map((p) => p.role).sort()).toEqual(["member", "member", "owner"]);
    expect(state.people.every((p) => p.name.length > 0)).toBe(true);
  });

  it("saves a chore, then a reload has its dates", async () => {
    await apply({
      type: "saveChore",
      chore: { id: choreId, buildingId: elm, title: "Test chore", notes: "", spaceId: null, assigneeId: partnerId, repeat: { kind: "days", count: 7 }, startsOn: browserToday, active: true },
      today: browserToday,
    });
    expect(turnsOf(state)).toEqual([]);
    await reload();
    expect(state.chores.find((c) => c.id === choreId)).toMatchObject({ title: "Test chore", assigneeId: partnerId });
    expect(turnsOf(state)).toHaveLength(9);
    expect(turnsOf(state).every((t) => t.assigneeId === partnerId)).toBe(true);
  });

  it("finishes and hands off a date, and a reload matches the screen", async () => {
    const [first, second] = turnsOf(state);
    await apply({ type: "completeChoreTurn", id: first.id, doneAt: new Date().toISOString(), doneBy: state.userId! });
    await apply({ type: "handOffChoreTurn", id: second.id, toUserId: state.userId });
    const screen = turnsOf(state);
    await reload();
    const saved = turnsOf(state);
    expect(saved.find((t) => t.id === first.id)).toMatchObject({ doneBy: state.userId });
    expect(saved.find((t) => t.id === first.id)?.doneAt).not.toBeNull();
    const handed = (list: typeof saved) => list.find((t) => t.id === second.id);
    expect(handed(saved)).toMatchObject({ assigneeId: handed(screen)!.assigneeId, handedFrom: partnerId, reassigned: true });
  });

  it("doesn't load a building's chores for someone who is only a member there", async () => {
    // The member can read their own dates there, but the owner app only loads buildings they own.
    const { data: own } = await partner.from("chore_turns").select("id").eq("chore_id", choreId);
    expect(own?.length).toBeGreaterThan(0);
    const data = await loadAppData(partner, browserToday);
    expect(data.chores.some((c) => c.buildingId === elm)).toBe(false);
    expect(data.choreTurns.some((t) => t.buildingId === elm)).toBe(false);
    expect(data.people.some((p) => p.buildingId === elm)).toBe(false);
  });

  it("deletes a chore with its dates", async () => {
    await apply({ type: "deleteChore", id: choreId });
    await reload();
    expect(state.chores.some((c) => c.id === choreId)).toBe(false);
    expect(turnsOf(state)).toEqual([]);
  });
});

describe.skipIf(!enabled)("my chores in Supabase", () => {
  const elm = "b0000000-0000-0000-0000-000000000001";
  const moms = "b0000000-0000-0000-0000-000000000002";
  const ownerId = "11111111-1111-1111-1111-111111111111"; // owns Elm Street
  const partnerId = "22222222-2222-2222-2222-222222222222"; // a member of Elm Street, and owner of Mom's house
  const memberId = "33333333-3333-3333-3333-333333333333"; // only a member of Elm Street
  const elmChore = id(); // partner's, at Elm Street
  const memberChore = id(); // member's, at Elm Street
  const momsChore = id(); // partner's own, at Mom's house
  const browserToday = toISODate(new Date());

  let owner: SupabaseClient<Database>;
  let partner: SupabaseClient<Database>;
  let member: SupabaseClient<Database>;

  async function signIn(email: string) {
    const { url, key } = localEnv();
    const client = createClient<Database>(url, key, { auth: { persistSession: false } });
    const { error } = await client.auth.signInWithPassword({ email, password: "password123" });
    if (error) throw new Error(`Sign in as ${email} failed (run npm run db:reset?): ${error.message}`);
    return client;
  }

  /** A weekly chore, saved by the building's owner. */
  async function saveChore(client: SupabaseClient<Database>, choreId: string, buildingId: string, assigneeId: string) {
    const chore = { id: choreId, buildingId, title: "My chores test", notes: "", spaceId: null, assigneeId, repeat: { kind: "days" as const, count: 7 }, startsOn: browserToday, active: true };
    const { error } = await client.rpc("save_chore", { chore: choreToRow(chore) as Json, p_today: browserToday });
    if (error) throw error;
  }

  beforeAll(async () => {
    owner = await signIn("test@rookpilot.dev");
    partner = await signIn("partner@rookpilot.dev");
    member = await signIn("member@rookpilot.dev");
    await saveChore(owner, elmChore, elm, partnerId);
    await saveChore(owner, memberChore, elm, memberId);
    await saveChore(partner, momsChore, moms, partnerId);
  });

  afterAll(async () => {
    await owner.from("chores").delete().in("id", [elmChore, memberChore]);
    await partner.from("chores").delete().eq("id", momsChore);
  });

  it("gives a member only their own dates, in the buildings where they're a member", async () => {
    const data = (await loadMyChores(member, browserToday))!;
    expect(data).toMatchObject({ userId: memberId, ownsBuilding: false });
    expect(data.buildings.map((b) => b.id)).toEqual([elm]);
    expect(data.turns.length).toBeGreaterThan(0);
    expect(data.turns.every((t) => t.assigneeId === memberId && t.buildingId === elm)).toBe(true);
    expect(data.turns.some((t) => t.choreId === memberChore)).toBe(true);
    expect(data.turns.some((t) => t.choreId === elmChore)).toBe(false);
    expect(data.chores.some((c) => c.id === elmChore)).toBe(false);
    expect(new Set(data.people.map((p) => p.userId))).toEqual(new Set([ownerId, partnerId, memberId]));
  });

  it("gives nothing from buildings the person owns, though they can read every date there", async () => {
    const { data: all } = await owner.from("chore_turns").select("id").eq("building_id", elm);
    expect(all?.length).toBeGreaterThan(0);
    const data = (await loadMyChores(owner, browserToday))!;
    expect(data).toMatchObject({ userId: ownerId, ownsBuilding: true, buildings: [], chores: [], turns: [], people: [] });
  });

  it("gives someone who is both only their chores in the member building", async () => {
    const data = (await loadMyChores(partner, browserToday))!;
    expect(data.ownsBuilding).toBe(true);
    expect(data.buildings.map((b) => b.id)).toEqual([elm]);
    expect(data.turns.some((t) => t.choreId === elmChore)).toBe(true);
    expect(data.turns.some((t) => t.choreId === momsChore || t.buildingId === moms)).toBe(false);
    expect(data.turns.some((t) => t.choreId === memberChore)).toBe(false);
    expect(data.chores.every((c) => c.buildingId === elm)).toBe(true);
    expect(data.turns.every((t) => t.assigneeId === partnerId)).toBe(true);
    expect(data.people.every((p) => p.buildingId === elm)).toBe(true);
  });

  it("moves a handed-off date from the giver's list to the receiver's", async () => {
    const before = (await loadMyChores(partner, browserToday))!;
    const date = before.turns.find((t) => t.choreId === elmChore && !t.doneAt)!;
    const { error } = await partner.rpc("hand_off_chore", { turn_id: date.id, to_user: memberId });
    if (error) throw error;
    const giver = (await loadMyChores(partner, browserToday))!;
    const receiver = (await loadMyChores(member, browserToday))!;
    expect(giver.turns.some((t) => t.id === date.id)).toBe(false);
    expect(receiver.turns.find((t) => t.id === date.id)).toMatchObject({ assigneeId: memberId, handedFrom: partnerId, reassigned: true });
    expect(receiver.chores.some((c) => c.id === elmChore)).toBe(true);
  });
});

describe.skipIf(!enabled)("invites in Supabase", () => {
  const buildingId = id(); // a building of the owner's, made for this test
  const memberId = "33333333-3333-3333-3333-333333333333";
  const browserToday = toISODate(new Date());

  let owner: SupabaseClient<Database>;
  let member: SupabaseClient<Database>;

  async function signIn(email: string) {
    const { url, key } = localEnv();
    const client = createClient<Database>(url, key, { auth: { persistSession: false } });
    const { error } = await client.auth.signInWithPassword({ email, password: "password123" });
    if (error) throw new Error(`Sign in as ${email} failed (run npm run db:reset?): ${error.message}`);
    return client;
  }

  beforeAll(async () => {
    owner = await signIn("test@rookpilot.dev");
    member = await signIn("member@rookpilot.dev");
    const { error } = await owner.from("buildings").insert({ id: buildingId, name: "Invite test", type: "house" });
    if (error) throw error;
  });

  afterAll(async () => {
    await owner.from("buildings").delete().eq("id", buildingId);
  });

  it("loads the owner's invites with their data, and joining twice at once adds one row", async () => {
    const invite = await createInvite(owner, buildingId, " Member@RookPilot.dev ", "member");
    expect(invite.email).toBe("member@rookpilot.dev");

    const loaded = await loadAppData(owner, browserToday);
    expect(loaded.invites?.filter((i) => i.buildingId === buildingId).map((i) => i.email)).toEqual(["member@rookpilot.dev"]);
    // The invited person can't read invites, even their own.
    expect((await member.from("building_invites").select("id").eq("building_id", buildingId)).data).toEqual([]);

    const results = await Promise.allSettled([acceptInvite(member, invite.token), acceptInvite(member, invite.token)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const refused = results.find((r) => r.status === "rejected");
    expect(refused && inviteErrorKey(refused.reason)).toBe("invite_not_found");

    const { data: rows } = await owner.from("building_members").select("user_id, role").eq("building_id", buildingId).eq("user_id", memberId);
    expect(rows).toEqual([{ user_id: memberId, role: "member" }]);
    expect((await loadAppData(owner, browserToday)).invites?.filter((i) => i.buildingId === buildingId)).toEqual([]);
  });
});
