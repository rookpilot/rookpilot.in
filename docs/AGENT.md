# The chat agent

[Back to the README](../README.md)

The chat agent is a LangGraph graph in `lib/agent/`: one Claude call (`claude-opus-5-5`) with tools, looping until it has an answer. It runs on the server only, so the API key never reaches the browser.

```
START → agent ──(no tool calls)──→ END
          ├──(only reads)──→ tools ──→ agent
          └──(any change)──→ human_review ──→ tools ──→ agent
```

- **agent** sees the whole conversation and every tool, and either replies or asks to use tools.
- **tools** runs the tool calls and sends the results back to the agent.
- **human_review** is the confirm card: it shows the change Claude wants to make so the person can confirm it, edit its fields, or cancel it. Whether a change gets a card depends on the person's level (rarely, sometimes, always), the type of change, and whether Claude guessed anything (see the table in `confirm.ts`). Deletes, guesses, and tools that always ask (inviting people, emailing a pro) always get one. Each person picks their level in Settings → Chat; it's saved as `profiles.confirm_mode` and read on the server for every message. The graph pauses with `interrupt()` and the app resumes it with the decisions. A checkpointer saves the paused state per conversation (`thread_id`).

The app passes the current building, the signed-in person's Supabase client, their confirm level, today's date, and which Google apps they've connected in the graph's runtime context (`context.ts`). Because it's their own client, the access rules decide what the agent can see and change. Claude never chooses the building, and a tool given an id from another building returns an error.

The agent has 24 tools in `lib/agent/tools/` for the app's own records, plus 5 for Google Calendar and 1 for Gmail that it only gets when the person has connected them. They're basic create/read/update/delete over each tab, plus listing and inviting people (`people.ts`, with the People tab's own invite code). Each one is a zod schema plus a kind (read, write, delete). Each round of tool calls loads the person's data once (`loadAppData`). Changes are saved with the same code as the app's buttons (`persist`), so a delete removes the same things it would in the app. Dates the person leaves out are filled in from today. For example, a schedule that repeats every 3 months is first due 3 months from today, and a project marked done is finished today.

| File | Job |
| --- | --- |
| `llm.ts` | The one place that calls Claude (`callClaude()`), traced in LangSmith when tracing is on |
| `state.ts` | The shared state: the conversation, and the confirm card answers |
| `context.ts` | What the app passes in each run |
| `confirm.ts` | When to show the confirm card: the person's level, the type of change, and whether Claude guessed |
| `prompts.ts` | The system prompts |
| `nodes/` | `agent.ts`, `tools.ts`, `humanReview.ts` |
| `tools/` | One file per table, `define.ts` for the shared shape, `records.ts` for lookups and what Claude sees, `context.ts` to load data and save changes, `index.ts` for the full list |
| `checkpointer.ts` | Where conversations are saved |
| `transcript.ts` | Rebuilds a saved chat for the screen |
| `graph.ts` | Wires the nodes and compiles the graph |
| `chat.ts` | What the chat calls: checks the person and their input, runs the graph, and streams events: a step for each tool, then a reply, the confirm card, or an error |

The chat reaches the agent through `POST /api/chat` (`app/api/chat/route.ts`), which streams those events one JSON object per line, so the chat shows each step ("Checking your repairs…") as it happens. Each request checks the person is signed in and can see the building, because the route can be called directly. Conversations are tied to the person, so nobody can pick up someone else's.

## Saved chats

Saved chats live in two places (migration `chats`). `public.chats` is the list of each person's chats, private to them: a chat is added on its first message, titled with that message, and moved to the top on each one after. The `agent` schema holds LangGraph's memory of each conversation, under the thread id `<user id>:<chat id>`. Only the server reads it (`checkpointer.ts`, over `DATABASE_URL`), and the API doesn't expose it. Without `DATABASE_URL`, chats are kept in memory and lost on restart. Deleting a chat deletes its memory.

Past chats: the docked chat's history button shows them, and full-screen chat swaps the app's sidebar for them. Opening one calls `GET /api/chat`, which rebuilds it from that memory (`transcript.ts`): messages, the tools Rookpilot used, its replies, and a card still waiting.

## Google Calendar and Gmail

People connect Google apps in Settings → Connections. This is separate from signing in with Google. The flow is in `app/api/google/` and `lib/google/`, and it needs `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `GOOGLE_TOKEN_KEY` (see `.env.example`). The saved Google token is encrypted before it reaches the database.

- **Calendar:** the agent can list calendars, and list, create, change and delete events.
- **Gmail:** the agent can email one person at a time with `send_email`, usually a pro. The card always shows the whole email first, and what the person approves is what's sent. Connecting asks only for `gmail.send`: Rookpilot can send, and can't read. App code sends with `sendGmail()` in `lib/google/gmail.ts`; the edge functions send with `sendEmail()` (see [Email settings](DATABASE.md#email-settings)). Both use the same sender. It sends each person their own email and never retries, because Gmail can't drop a repeat.

## Seeing and testing it

`npm run agent:graph` compiles the graph and writes `agent-graph.html` with the diagram. To see runs in LangSmith, also set `LANGSMITH_TRACING=true` and `LANGSMITH_API_KEY` (see `.env.example`). Tests replace Claude with a fake and Supabase with a made-up building (`tools/fakeContext.ts`), so they're free.
