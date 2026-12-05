import type { GraphNode } from "@langchain/langgraph";
import { googleServices, type AgentContext } from "../context";
import { callClaude } from "../llm";
import { agentSystemPrompt } from "../prompts";
import type { AgentState } from "../state";
import { toolDefinitions } from "../tools";

// The agent: the graph's only Claude call. It sees the whole conversation and every tool,
// and either replies or asks to use tools. After tools run, the graph comes back here.

const DECLINED = "Sorry, I can't help with that one.";

export const agentNode: GraphNode<typeof AgentState, Partial<AgentContext>> = async (state, config) => {
  // The prompt has no per-request values, so it caches well and saved chats keep working. Each
  // message the person sends carries today's date instead (personMessage in state.ts).
  // Google tools (and their prompt section) only when the person has connected that app.
  const google = googleServices(config.context);
  const response = await callClaude({ system: agentSystemPrompt(google), messages: state.messages, tools: toolDefinitions(google) });
  // Keep every content block (text, thinking, tool calls): later calls send them back as is.
  const content = response.stop_reason === "refusal" ? DECLINED : response.content;
  return { messages: [{ role: "assistant", content }] };
};
