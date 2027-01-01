import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { buildEmail, GmailError, gmailError, sendWithGmail } from "@/supabase/functions/_shared/email/gmail";

import { encryptToken } from "./crypto";
import { sendGmail } from "./gmail";
import { SERVICE_SCOPES } from "./scopes";
import { jsonResponse, stubGoogleEnv } from "./testEnv";
import { clearGoogleTokenCache } from "./tokens";

const message = { subject: "Kitchen leak", text: "Hi Sam,\nCan you come Tuesday?" };
const decode = (value: string) => Buffer.from(value, "base64").toString("utf8");
/** The email Gmail was given in one fetch call. */
const sentEmail = (call: unknown[]) => Buffer.from(JSON.parse((call[1] as { body: string }).body).raw, "base64url").toString("utf8");

function reasonOf(run: () => unknown) {
  try {
    run();
  } catch (error) {
    return error instanceof GmailError ? error.reason : error;
  }
  return "nothing thrown";
}

describe("buildEmail", () => {
  it("makes a plain text email", () => {
    const [head, body] = buildEmail(" sam@example.com ", message).split("\r\n\r\n");
    expect(head.split("\r\n")).toEqual([
      "To: sam@example.com",
      "Subject: Kitchen leak",
      "MIME-Version: 1.0",
      'Content-Type: text/plain; charset="UTF-8"',
      "Content-Transfer-Encoding: base64",
    ]);
    expect(decode(body)).toBe("Hi Sam,\r\nCan you come Tuesday?");
  });

  it("sends both versions when there's HTML, plain text first", () => {
    const email = buildEmail("sam@example.com", { ...message, html: "<p>Hi Sam 👋</p>" });
    const boundary = /boundary="([^"]+)"/.exec(email)![1];
    const parts = email.split(`--${boundary}`);
    expect(parts).toHaveLength(4);
    expect(parts[1]).toContain("text/plain");
    expect(parts[2]).toContain("text/html");
    expect(decode(parts[2].split("\r\n\r\n")[1])).toBe("<p>Hi Sam 👋</p>");
    expect(parts[3]).toBe("--\r\n");
  });

  it("keeps accents and emoji in a long subject", () => {
    const subject = "Reparación del techo 🏠 ".repeat(8).trim();
    const header = /Subject: ([\s\S]*?)\r\nMIME/.exec(buildEmail("sam@example.com", { ...message, subject }))![1];
    const words = header.split("\r\n ");
    expect(words.every((w) => w.length <= 75)).toBe(true);
    expect(words.map((w) => decode(/^=\?UTF-8\?B\?(.+)\?=$/.exec(w)![1])).join("")).toBe(subject);
  });

  it("refuses an address that isn't exactly one address", () => {
    for (const to of ["", "sam", "a@example.com, b@example.com", "a@example.com;b@example.com", "Sam <sam@example.com>", "sam@example.com\r\nBcc: x@example.com", "sam @example.com", "a@b@c.com"]) {
      expect(reasonOf(() => buildEmail(to, message)), to).toBe("invalid");
    }
  });

  it("refuses a subject that adds lines, and an empty subject or message", () => {
    expect(reasonOf(() => buildEmail("sam@example.com", { ...message, subject: "Hi\r\nBcc: x@example.com" }))).toBe("invalid");
    expect(reasonOf(() => buildEmail("sam@example.com", { ...message, subject: "Hi\nthere" }))).toBe("invalid");
    expect(reasonOf(() => buildEmail("sam@example.com", { ...message, subject: "  " }))).toBe("invalid");
    expect(reasonOf(() => buildEmail("sam@example.com", { ...message, text: "\n" }))).toBe("invalid");
  });
});

describe("gmailError", () => {
  it("says what each refusal means", () => {
    const because = (reason: string) => ({ error: { message: "No", errors: [{ reason }] } });
    expect(gmailError(401, null).reason).toBe("reconnect");
    expect(gmailError(403, because("insufficientPermissions")).reason).toBe("reconnect");
    expect(gmailError(403, { error: { details: [{ reason: "ACCESS_TOKEN_SCOPE_INSUFFICIENT" }] } }).reason).toBe("reconnect");
    expect(gmailError(403, because("userRateLimitExceeded")).reason).toBe("limit");
    expect(gmailError(429, null).reason).toBe("limit");
    expect(gmailError(403, because("domainPolicy")).reason).toBe("refused");
    expect(gmailError(400, because("invalidArgument")).reason).toBe("refused");
    expect(gmailError(503, null).reason).toBe("unknown");
  });
});

describe("sending", () => {
  const fetchMock = vi.fn();
  type Client = Parameters<typeof sendGmail>[0];
  const client = (scopes: string[], status = "connected") =>
    ({
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { refresh_token_enc: encryptToken("1//r"), scopes, status }, error: null }) }) }) }),
    }) as unknown as Client;
  const connected = () => client([SERVICE_SCOPES.gmail]);
  const gmailCalls = () => fetchMock.mock.calls.filter(([url]) => String(url).includes("gmail.googleapis.com"));
  /** Google's token answer, then these answers from Gmail. */
  function gmailAnswers(...answers: (Response | Error)[]) {
    fetchMock.mockImplementation(async (url) => {
      if (!String(url).includes("gmail.googleapis.com")) return jsonResponse({ access_token: "ya29.abc", expires_in: 3599, scope: SERVICE_SCOPES.gmail });
      const answer = answers.shift();
      if (!answer) throw new Error("Gmail was called too many times");
      if (answer instanceof Error) throw answer;
      return answer;
    });
  }

  beforeEach(() => {
    stubGoogleEnv();
    clearGoogleTokenCache();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("sends each person their own email, and a repeated address once", async () => {
    gmailAnswers(jsonResponse({ id: "m1" }), jsonResponse({ id: "m2" }));
    const results = await sendGmail(connected(), "user-1", { ...message, to: ["sam@example.com", "SAM@example.com ", "lee@example.com"] });
    expect(results.map((r) => r.sent && r.id)).toEqual(["m1", "m2"]);
    const emails = gmailCalls().map(sentEmail);
    expect(emails).toHaveLength(2);
    expect(emails[0]).not.toContain("lee@example.com");
    expect(emails[1]).not.toMatch(/sam@example\.com/i);
    expect(gmailCalls()[0][1].headers.Authorization).toBe("Bearer ya29.abc");
  });

  it("carries on after one bad address", async () => {
    gmailAnswers(jsonResponse({ id: "m1" }));
    const results = await sendGmail(connected(), "user-1", { ...message, to: ["not an address", "lee@example.com"] });
    expect(results).toEqual([
      { to: "not an address", sent: false, reason: "invalid" },
      { to: "lee@example.com", sent: true, id: "m1" },
    ]);
  });

  it("sends nothing when Gmail isn't connected, expired, or only has the old draft permission", async () => {
    gmailAnswers();
    const old = "https://www.googleapis.com/auth/gmail.compose";
    for (const supabase of [client([SERVICE_SCOPES.calendar]), client([SERVICE_SCOPES.gmail], "expired"), client([old])]) {
      expect(await sendGmail(supabase, "user-1", { ...message, to: ["sam@example.com"] })).toEqual([{ to: "sam@example.com", sent: false, reason: "not_connected" }]);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("stops at a limit instead of trying the rest", async () => {
    gmailAnswers(jsonResponse({}, 429));
    const results = await sendGmail(connected(), "user-1", { ...message, to: ["a@example.com", "b@example.com"] });
    expect(results.map((r) => !r.sent && r.reason)).toEqual(["limit", "limit"]);
    expect(gmailCalls()).toHaveLength(1);
  });

  it("never retries when it's unclear whether the email went out", async () => {
    for (const answer of [new TypeError("fetch failed"), jsonResponse({}, 503)]) {
      fetchMock.mockClear();
      gmailAnswers(answer);
      await expect(sendWithGmail("token", "sam@example.com", message)).rejects.toMatchObject({ reason: "unknown" });
      expect(gmailCalls()).toHaveLength(1);
    }
  });
});
