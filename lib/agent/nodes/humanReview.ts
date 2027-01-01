import { interrupt, type GraphNode } from "@langchain/langgraph";
import { confirmMode, needsConfirmation, type ToolKind } from "../confirm";
import type { AgentContext } from "../context";
import { pendingToolCalls, type AgentState, type Decision } from "../state";
import { findTool } from "../tools";
import { loadToolContext } from "../tools/context";
import type { Choices } from "../tools/define";

// human_review: the confirm card. Shows the person the change Claude wants to make, with its
// fields, so they can confirm it, edit the fields, or cancel it. Not a Claude call.
//
// Every write and delete comes through here. Whether a change gets a card depends on the
// person's level (rarely, sometimes, always), the type of change, whether Claude guessed
// anything, and whether the tool always asks (see confirm.ts). Changes that don't need a card are confirmed right away, and if
// none need one, the graph doesn't pause.
//
// interrupt() is LangGraph's human-in-the-loop pause: it saves the graph's state and stops.
// The app resumes it with new Command({ resume: { [toolCallId]: decision } }). On resume this
// node runs again from the top, and interrupt() returns those decisions.

/** One change waiting for the person's OK. This is what the confirm card shows. */
export type PendingChange = {
  toolCallId: string;
  tool: string;
  kind: Exclude<ToolKind, "read">;
  input: Record<string, unknown>;
  /** What else goes with it, like the items in a room being deleted. */
  effects?: string;
  /** The record's name, for records the app doesn't have (like a Google Calendar event). */
  record?: string;
  /** Fields picked from a list the app doesn't have, like which calendar. Shown as names, some switchable. */
  choices?: Choices;
};

export type Decisions = Record<string, Decision>;

export const humanReviewNode: GraphNode<typeof AgentState, Partial<AgentContext>> = async (state, config) => {
  const confirmed: Decisions = {};
  const changes: PendingChange[] = [];

  for (const call of pendingToolCalls(state.messages)) {
    const tool = findTool(call.name);
    const kind = tool?.kind;
    if (!tool || (kind !== "write" && kind !== "delete")) continue;
    const { guessed, ...input } = call.input as Record<string, unknown>;
    if (needsConfirmation(confirmMode(config.context), tool.change(input), guessed === true, tool.alwaysAsk)) {
      changes.push({ toolCallId: call.id, tool: call.name, kind, input });
    } else {
      confirmed[call.id] = { action: "confirm" };
    }
  }

  if (changes.length === 0) return { decisions: confirmed };
  await addEffects(changes, config.context);
  const answers = interrupt<PendingChange[], Decisions>(changes);
  return { decisions: { ...confirmed, ...answers } };
};

/**
 * Fills in what else each delete takes with it, and the names of records the app doesn't have
 * (like calendar events), so the card can say so.
 */
async function addEffects(changes: PendingChange[], context: Partial<AgentContext> | undefined) {
  const described = changes.filter((change) => {
    const tool = findTool(change.tool);
    return tool?.effects || tool?.record || tool?.choices;
  });
  if (described.length === 0) return;
  const toolContext = await loadToolContext(context);
  await Promise.all(
    described.map(async (change) => {
      const tool = findTool(change.tool)!;
      try {
        // The card's input has `guessed` taken off, but a write tool's schema still needs it.
        const input = tool.parse(change.kind === "write" ? { ...change.input, guessed: false } : change.input);
        const [effects, record, choices] = await Promise.all([tool.effects?.(input, toolContext), tool.record?.(input, toolContext), tool.choices?.(input, toolContext)]);
        if (effects) change.effects = effects;
        if (record) change.record = record;
        if (choices && Object.keys(choices).length > 0) change.choices = choices;
      } catch {
        // Bad input: the tools node sends the error back to Claude, so the card just shows the change.
      }
    }),
  );
}
