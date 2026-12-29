import { FunctionsFetchError, FunctionsHttpError } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import { InviteEmailError, sendInviteEmail } from "./api";

/** A client whose send-invite function answers with `result`. */
function clientAnswering(result: { data: unknown; error: unknown }) {
  const calls: unknown[] = [];
  const client = { functions: { invoke: async (name: string, options: unknown) => (calls.push([name, options]), result) } };
  return { client: client as unknown as Parameters<typeof sendInviteEmail>[0], calls };
}

const httpError = (status: number, body: unknown) =>
  new FunctionsHttpError(new Response(typeof body === "string" ? body : JSON.stringify(body), { status }));

async function failure(promise: Promise<unknown>): Promise<InviteEmailError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof InviteEmailError) return error;
    throw error;
  }
  throw new Error("Expected it to fail");
}

describe("sendInviteEmail", () => {
  it("sends only the invite id, and resolves once it was sent", async () => {
    const { client, calls } = clientAnswering({ data: { sent: true, emailedAt: "2026-12-29T10:00:00Z" }, error: null });
    expect(await sendInviteEmail(client, "invite-1")).toEqual({ emailedAt: "2026-12-29T10:00:00Z" });
    expect(calls).toEqual([["send-invite", { body: { inviteId: "invite-1" } }]]);
  });

  it("passes on the function's refusals", async () => {
    const tooSoon = clientAnswering({ data: null, error: httpError(429, { code: "email_too_soon", error: "Wait a minute." }) });
    expect(await failure(sendInviteEmail(tooSoon.client, "i"))).toMatchObject({ hint: "email_too_soon", message: "Wait a minute." });
    const limit = clientAnswering({ data: null, error: httpError(429, { code: "email_limit_reached", error: "50." }) });
    expect((await failure(sendInviteEmail(limit.client, "i"))).hint).toBe("email_limit_reached");
    const expired = clientAnswering({ data: null, error: httpError(410, { code: "invite_expired", error: "Expired." }) });
    expect((await failure(sendInviteEmail(expired.client, "i"))).hint).toBe("email_link_expired");
  });

  it("fails plainly when the function is missing, down or answers oddly", async () => {
    for (const result of [
      { data: null, error: httpError(404, "Function not found") },
      { data: null, error: httpError(500, { code: "something_new", error: "?" }) },
      { data: null, error: new FunctionsFetchError(new TypeError("Failed to fetch")) },
      { data: { sent: false }, error: null },
      { data: "ok", error: null },
    ]) {
      expect((await failure(sendInviteEmail(clientAnswering(result).client, "i"))).hint).toBe("email_failed");
    }
  });
});
