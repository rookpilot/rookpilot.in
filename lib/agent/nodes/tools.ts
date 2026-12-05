import type Anthropic from "@anthropic-ai/sdk";
import type { GraphNode } from "@langchain/langgraph";
import type { GoogleService } from "@/lib/google/scopes";
import type { AgentContext } from "../context";
import { CALENDAR_NOT_CONNECTED } from "../tools/calendar";
import { pendingToolCalls, type AgentState, type Decision, type ToolCall } from "../state";
import { findTool, type ToolContext } from "../tools";
import { loadToolContext } from "../tools/context";

// tools: runs every tool call in Claude's last message, then the graph goes back to the agent.
// Writes and deletes only get here after human_review, so each one has the person's decision.

type ToolResult = Anthropic.Beta.BetaToolResultBlockParam;

/** When Claude calls a Google tool for an app that isn't connected (say it was turned off mid-chat). */
const NOT_CONNECTED: Record<GoogleService, string> = {
  calendar: CALENDAR_NOT_CONNECTED,
  gmail: "Gmail isn't connected anymore. Ask them to reconnect it in Settings.",
};

/** How a cancelled change's result starts. The saved chat leaves these out (transcript.ts). */
export const CANCELLED = "The person cancelled this change";

export const toolsNode: GraphNode<typeof AgentState, Partial<AgentContext>> = async (state, config) => {
  const context = await loadToolContext(config.context);

  // One at a time, so each call sees the changes the ones before it made.
  const results: ToolResult[] = [];
  for (const call of pendingToolCalls(state.messages)) {
    results.push(await runOne(call, state.decisions[call.id], context));
  }

  // All results go back in one message: the API expects one tool_result for every tool call.
  return { messages: [{ role: "user", content: results }], decisions: {} };
};

async function runOne(call: ToolCall, decision: Decision | undefined, context: ToolContext): Promise<ToolResult> {
  const result = (content: string, is_error = false): ToolResult => ({
    type: "tool_result",
    tool_use_id: call.id,
    content,
    ...(is_error && { is_error }),
  });

  const tool = findTool(call.name);
  if (!tool) return result(`There's no tool called ${call.name}.`, true);
  if (tool.requires && !context.google[tool.requires]) return result(NOT_CONNECTED[tool.requires], true);

  let input = call.input;
  if (tool.kind !== "read") {
    if (!decision) return result("This change wasn't confirmed, so it didn't run.", true);
    if (decision.action === "cancel") {
      return result(`${CANCELLED}${decision.reason ? `: ${decision.reason}` : "."} Nothing was changed.`);
    }
    if (decision.action === "edit") input = { ...(call.input as object), ...decision.input };
  }

  try {
    const output = await tool.run(tool.parse(input), context);
    return result(JSON.stringify(output ?? null));
  } catch (error) {
    // Bad input or a failed save: tell Claude what went wrong so it can fix the call or explain.
    return result(error instanceof Error ? error.message : String(error), true);
  }
}
