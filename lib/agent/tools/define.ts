import { betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import * as z from "zod";
import type { InviteSteps } from "@/features/people/invite-batch";
import type { DataAction } from "@/lib/data/reducer";
import type { AppData } from "@/lib/data/types";
import type { BuildingRole } from "@/lib/domain/chore";
import type { Building, ISODate } from "@/lib/domain/models";
import type { OutgoingEmail, SendResult } from "@/lib/google/gmail";
import type { GoogleService } from "@/lib/google/scopes";
import type { ChangeType, ToolKind } from "../confirm";
import type { GoogleServices } from "../context";
import type { Tool } from "../llm";

// Every agent tool is made with defineTool(), so they all have the same shape.

/** What a tool gets besides its input. Filled in by the graph, never chosen by Claude (see context.ts). */
export type ToolContext = {
  /** The person's current building. Tools only read and change records in this one. */
  building: Building;
  today: ISODate;
  /** Everything the person can see. Kept up to date as the tools save changes. */
  data: AppData;
  /** Saves one change with the app's own save code, the same way the app's buttons do. */
  save: (action: DataAction) => Promise<void>;
  /** Which Google apps the person has connected. */
  google: GoogleServices;
  /** A fresh Google access token for one app, or null if it isn't connected (anymore). Never shown to Claude. */
  googleToken: (service: GoogleService) => Promise<string | null>;
  /** Sends from the person's own Gmail. Only for emails they've approved. */
  sendEmail: (email: OutgoingEmail) => Promise<SendResult[]>;
  /**
   * Creates and emails invites to `building` with this role, with the People tab's own code.
   * The database decides who may invite. The invites it returns hold their link: never show it to Claude.
   */
  inviteSteps: (role: BuildingRole) => InviteSteps;
};

export type AgentTool = {
  name: string;
  /** read, write, or delete. Decides whether the change can need the confirm card. */
  kind: ToolKind;
  /** What gets sent to Claude: name, description, and the input's JSON schema. */
  definition: Tool;
  /** For writes and deletes: what this change does, which decides whether it gets a card (see confirm.ts). */
  change: (input: Record<string, unknown>) => ChangeType;
  /** Always show the confirm card, at every level (see confirm.ts). */
  alwaysAsk?: boolean;
  /** Checks Claude's input against the schema and drops guessed. Throws if it doesn't match. */
  parse: (input: unknown) => unknown;
  run: (input: unknown, context: ToolContext) => Promise<unknown>;
  /** For deletes: what else goes with the record, shown on the confirm card. */
  effects?: (input: unknown, context: ToolContext) => Effect;
  /** For records outside the app (like calendar events): the record's name for the confirm card. */
  record?: (input: unknown, context: ToolContext) => Promise<string | undefined>;
  /** Fields whose value is one of a list the app doesn't have (like the person's calendars), for the confirm card. */
  choices?: (input: unknown, context: ToolContext) => Promise<Choices>;
  /** Only offered to Claude when this Google app is connected. */
  requires?: GoogleService;
};

/** One option for a field on the confirm card. `aliases` are other values that mean this option. */
export type Choice = { value: string; label: string; aliases?: string[] };

/** Per field: its options, and whether the person can switch it on the card. */
export type Choices = Record<string, { options: Choice[]; editable: boolean }>;

type Effect = string | undefined | Promise<string | undefined>;

/**
 * Added to every write tool. Claude says whether it filled anything in, and a guess always gets
 * the confirm card (see confirm.ts). Deletes always get a card, so they don't have this field.
 */
const guessed = z
  .boolean()
  .describe("true if you filled in anything the person didn't say and you couldn't look up, like picking a room, a date, or a name for them. false if every value came from the person or a list tool.");

export function defineTool<Input extends z.ZodObject>(options: {
  name: string;
  kind: ToolKind;
  /**
   * For writes: what the change does. Defaults to "new" for create_ tools and "edit" for the rest.
   * Quick actions, like marking something done, say so here.
   */
  change?: Exclude<ChangeType, "delete"> | ((input: Record<string, unknown>) => Exclude<ChangeType, "delete">);
  /** For changes that reach other people or give access, like inviting someone: always show the card. */
  alwaysAsk?: boolean;
  /** Claude reads this to decide when to call the tool, so say what it's for and when to use it. */
  description: string;
  input: Input;
  run: (input: z.infer<Input>, context: ToolContext) => Promise<unknown>;
  effects?: (input: z.infer<Input>, context: ToolContext) => Effect;
  record?: (input: z.infer<Input>, context: ToolContext) => Promise<string | undefined>;
  choices?: (input: z.infer<Input>, context: ToolContext) => Promise<Choices>;
  requires?: GoogleService;
}): AgentTool {
  const { name, kind, description, input, run, effects, record, choices, requires, alwaysAsk } = options;
  const schema = kind === "write" ? input.extend({ guessed }) : input;
  const change = options.change ?? (name.startsWith("create_") ? "new" : "edit");

  // betaZodTool converts the zod schema to the JSON schema the API expects. We run tools
  // ourselves in the tools node, so only the schema is used.
  const converted = betaZodTool({ name, description, inputSchema: schema, run: () => "" });
  // Its return type covers every kind of tool, but a zod tool is always a custom one.
  const { input_schema } = converted as unknown as Tool;

  return {
    name,
    kind,
    definition: { name, description, input_schema },
    change: (args) => (kind === "delete" ? "delete" : typeof change === "function" ? change(args) : change),
    parse: (value) => {
      const parsed = schema.parse(value) as Record<string, unknown>;
      delete parsed.guessed;
      return parsed;
    },
    run: (args, context) => run(args as z.infer<Input>, context),
    ...(effects && { effects: (args: unknown, context: ToolContext) => effects(args as z.infer<Input>, context) }),
    ...(record && { record: (args: unknown, context: ToolContext) => record(args as z.infer<Input>, context) }),
    ...(choices && { choices: (args: unknown, context: ToolContext) => choices(args as z.infer<Input>, context) }),
    ...(requires && { requires }),
    ...(alwaysAsk && { alwaysAsk }),
  };
}

// Field types the tools share.

export const id = (what: string) => z.string().describe(`The ${what}'s id. Look it up with a list tool first.`);

export const date = (what: string) => z.iso.date().describe(`${what}, as YYYY-MM-DD.`);
