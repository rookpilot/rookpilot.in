import { describe, expect, it } from "vitest";
import { agentSystemPrompt } from "../prompts";
import { needsConfirmation } from "../confirm";
import { fakeToolContext } from "./fakeContext";
import { findTool, toolsFor } from "./index";

// send_email with Gmail faked (see fakeContext.ts).

const tool = findTool("send_email")!;
const email = { to: " sam@example.com ", subject: "Kitchen leak", message: "Hi Sam,\n\nCan you come Tuesday?", guessed: false };
const run = (input: object, ctx = fakeToolContext({ gmail: true })) => tool.run(tool.parse(input), ctx);

describe("send_email", () => {
  it("sends what was approved", async () => {
    const ctx = fakeToolContext({ gmail: true });
    expect(await run(email, ctx)).toEqual({ sent_to: "sam@example.com" });
    expect(ctx.emailed).toEqual([{ to: ["sam@example.com"], subject: "Kitchen leak", text: "Hi Sam,\n\nCan you come Tuesday?" }]);
  });

  it("gets the card at every level", () => {
    for (const mode of ["rarely", "sometimes", "always"] as const) expect(needsConfirmation(mode, tool.change(email), false, tool.alwaysAsk)).toBe(true);
  });

  it("is only offered, and only mentioned as a tool, when Gmail is connected", () => {
    const has = (gmail: boolean) => toolsFor({ calendar: false, gmail }).some((t) => t.name === "send_email");
    expect([has(true), has(false)]).toEqual([true, false]);
    expect(agentSystemPrompt({ calendar: false, gmail: true })).toContain("send_email");
    expect(agentSystemPrompt({ calendar: false, gmail: false })).not.toContain("send_email");
  });

  it("refuses more than one address, or a bad one", async () => {
    for (const to of ["sam", "sam@example.com, lee@example.com"]) {
      const ctx = fakeToolContext({ gmail: true });
      await expect(run({ ...email, to }, ctx)).rejects.toThrow("Nothing was sent");
      expect(ctx.emailed).toEqual([]);
    }
  });

  it("says what happened when it wasn't sent, and never to send again when that's unclear", async () => {
    const ctx = fakeToolContext({ gmail: true });
    ctx.sendEmail = async ({ to }) => [{ to: to[0], sent: false, reason: "not_connected" }];
    await expect(run(email, ctx)).rejects.toThrow("reconnect it in Settings");
    ctx.sendEmail = async ({ to }) => [{ to: to[0], sent: false, reason: "unknown" }];
    await expect(run(email, ctx)).rejects.toThrow("check their Sent folder");
  });
});
