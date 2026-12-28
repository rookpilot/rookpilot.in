# rookpilot.in

The Rookpilot web app: where you set up your building, see what's due, and chat with Rookpilot.

**Status: phase 2 in progress.** Accounts are real (email or Google), everything you add or change is saved to Supabase, and photos and files are kept in Supabase Storage.

## Run it

Requires Node 20.9 or newer (developed on Node 24).

```bash
npm install
npm run dev          # http://localhost:3000
```

| Script | What it does |
| --- | --- |
| `npm run dev` | Dev server with hot reload |
| `npm run build` | Production build |
| `npm start` | Serve the production build |
| `npm test` | Unit tests (Vitest) |
| `npm run test:watch` | Unit tests in watch mode |
| `npm run typecheck` | TypeScript check |
| `npm run lint` | ESLint |
| `npm run db:start` | Start local Supabase in Docker |
| `npm run db:stop` | Stop local Supabase |
| `npm run db:status` | Show local Supabase URLs and keys |
| `npm run db:reset` | Rebuild the local database from the migrations and seed data |
| `npm run db:test` | Test the database access rules and save functions, then run every kind of save through the app's code (needs local Supabase with seed data) |
| `npm run db:types` | Regenerate `lib/supabase/database.types.ts` after changing tables |
| `npm run agent:graph` | Compile the chat agent's graph and write `agent-graph.html` to see it drawn (`&& explorer.exe agent-graph.html` to open it from WSL) |

## Supabase

Phase 2 moves data to Supabase. Day-to-day work runs against a local copy in Docker, so testing never touches the real project. Requires Docker Desktop with WSL integration turned on.

```bash
npm run db:start                 # first run downloads images; prints the API URL and publishable key
cp .env.example .env.local       # paste the publishable key and Google client ID and secret
npm run dev
```

Local Studio (a dashboard for the local database) runs at http://127.0.0.1:54323. Emails never really send locally: confirmation emails land in the local inbox at http://127.0.0.1:54324.

Auth settings (redirect URLs, email confirmation, Google) live in `supabase/config.toml`, and the confirmation email is `supabase/templates/confirmation.html`. Restart with `npm run db:stop && npm run db:start` after changing either.

The `supabase/` folder holds the local config, the table changes (`migrations/`, one file per table, run in name order), local sample data (`seed.sql`), and access-rule tests (`tests/`).

### Database

Every table and access rule is a migration file, so the database is rebuilt the same way everywhere. Don't change the hosted project's tables in its dashboard.

Local is safe to experiment with. Change anything in local Studio, then `npm run db:reset` puts it back exactly as the migrations describe. To keep a change made in Studio, first run `npx supabase db diff -f <name>`: it writes the change into a new migration.

After a reset, two test logins exist (password `password123`):

| Login | Sees |
| --- | --- |
| `test@rookpilot.dev` | Elm Street house, which they own |
| `partner@rookpilot.dev` | Owns Mom's house, and is a member of Elm Street house (so the app shows only Mom's house) |

Access rules, in short: each person in a building is an `owner` or a `member`. Owners can see and change everything in the building, and a building always keeps at least one owner. Members (who will only see their own chores) can see just the building, its rooms, and who else is in it; they can't change them. Contacts belong to whoever added them; other owners see a contact only where it's tagged on that building's work or history. The app and the assistant load only the buildings you own.

### Files

Two private Storage buckets. A file's folders decide who can reach it, with the same rules as the tables:

| Bucket | Path | Who |
| --- | --- | --- |
| `contact-photos` | `<owner id>/<contact id>/<file>.jpg` | Whoever added the contact, plus owners of buildings where it's tagged |
| `attachments` | `<building id>/<attachment id>/<file name>` | Owners of the building |

Files show through links that expire after an hour (`hooks/use-signed-url.ts`). Each attachment also has a row in `attachments` with its name, type, and size. Deleting something deletes its files too: the database removes the rows, and the app removes the stored files (`lib/data/remote.ts`). Contact photos are shrunk to 256px and big photos to 2400px before upload. Attachments can be photos or PDFs up to 25 MB.

### Hosted project

To connect the CLI to the hosted project once per machine:

```bash
npx supabase login
npx supabase link --project-ref <project-id>    # the ID in your dashboard URL
```

Code connects through `lib/supabase/`: `client.ts` in Client Components, `server.ts` in Server Components and Server Actions. `proxy.ts` at the root keeps the login fresh on every request and decides who can open which pages (`lib/supabase/routes.ts`).

## Agent

The chat agent is a LangGraph graph in `lib/agent/`: one Claude call (`claude-opus-5-5`) with tools, looping until it has an answer. It runs on the server only, so the API key never reaches the browser.

```
START → agent ──(no tool calls)──→ END
          ├──(only reads)──→ tools ──→ agent
          └──(any change)──→ human_review ──→ tools ──→ agent
```

- **agent** sees the whole conversation and every tool, and either replies or asks to use tools.
- **tools** runs the tool calls and sends the results back to the agent.
- **human_review** is the confirm card: it shows the change Claude wants to make so the person can confirm it, edit its fields, or cancel it. Whether a change gets a card depends on the person's level (rarely, sometimes, always), the type of change, and whether Claude guessed anything (see the table in `confirm.ts`). Deletes and guesses always get one. Each person picks their level in Settings → Chat; it's saved as `profiles.confirm_mode` and read on the server for every message. The graph pauses with `interrupt()` and the app resumes it with the decisions. A checkpointer saves the paused state per conversation (`thread_id`).

The app passes `{ buildingId, supabase, confirmMode, today }` in the graph's runtime context. `supabase` is the signed-in person's client, so the access rules still decide what the agent can see and change. Claude never chooses the building, and a tool given an id from another building returns an error.

The 22 tools in `lib/agent/tools/` are basic create/read/update/delete over each tab. Each one is a zod schema plus a kind (read, write, delete). Each round of tool calls loads the person's data once (`loadAppData`). Changes are saved with the same code as the app's buttons (`persist`), so a delete removes the same things it would in the app. Dates the person leaves out are filled in from today. For example, a schedule that repeats every 3 months is first due 3 months from today, and a project marked done is finished today.

| File | Job |
| --- | --- |
| `llm.ts` | The one place that calls Claude (`callClaude()`), traced in LangSmith when tracing is on |
| `state.ts` | The shared state: the conversation, and the confirm card answers |
| `context.ts` | What the app passes in each run |
| `confirm.ts` | When to show the confirm card: the person's level, the type of change, and whether Claude guessed |
| `nodes/` | `agent.ts` (with the system prompt), `tools.ts`, `humanReview.ts` |
| `tools/` | One file per table, `define.ts` for the shared shape, `records.ts` for lookups and what Claude sees, `context.ts` to load data and save changes, `index.ts` for the full list |
| `graph.ts` | Wires the nodes and compiles the graph |
| `chat.ts` | What the chat calls: checks the person and their input, runs the graph, and streams events: a step for each tool, then a reply, the confirm card, or an error |

The chat reaches the agent through `POST /api/chat` (`app/api/chat/route.ts`), which streams those events one JSON object per line, so the chat shows each step ("Checking your repairs…") as it happens. Each request checks the person is signed in and can see the building, because the route can be called directly. Conversations are tied to the person, so nobody can pick up someone else's.

Saved chats live in two places (migration `chats`). `public.chats` is the list of each person's chats, private to them: a chat is added on its first message, titled with that message, and moved to the top on each one after. The `agent` schema holds LangGraph's memory of each conversation, under the thread id `<user id>:<chat id>`. Only the server reads it (`checkpointer.ts`, over `DATABASE_URL`), and the API doesn't expose it. Without `DATABASE_URL`, chats are kept in memory and lost on restart. Deleting a chat deletes its memory.

Past chats: the docked chat's history button shows them, and full-screen chat swaps the app's sidebar for them. Opening one calls `GET /api/chat`, which rebuilds it from that memory (`transcript.ts`): messages, the tools Rookpilot used, its replies, and a card still waiting.

`npm run agent:graph` compiles the graph and writes `agent-graph.html` with the diagram. To see runs in LangSmith, also set `LANGSMITH_TRACING=true` and `LANGSMITH_API_KEY` (see `.env.example`). Tests replace Claude with a fake and Supabase with a made-up building (`tools/fakeContext.ts`), so they're free.

## Routes

`/app` and `/onboarding` need an account. Signed-out people are sent to `/login`, and back to where they were going after they log in.

| Route | Page |
| --- | --- |
| `/` | Redirects to `/app` when signed in, `/signup` otherwise |
| `/signup`, `/login` | Auth pages, email or Google. Signing up sends a confirmation email, and its link opens onboarding. Signed-in people go to `/app`. |
| `/auth/confirm`, `/auth/callback` | Finish sign-in from the email link or Google, then redirect |
| `/onboarding` | 5-step wizard, one full screen per step with dots at the bottom: address and type are required; basics, rooms, and items can be skipped. Finishing adds the building. |
| `/app` | Home: overdue, due this week, open repairs, next tasks with Mark done, and work in progress |
| `/app/schedule` | Every timer as a list, week, or month. `?view=` and `?date=`; the last view is remembered. |
| `/app/building` | Rooms, items, timers, and each item's history. `?room=` and `?item=` select what's shown. |
| `/app/history` | Everything finished, filterable by type, room, and contact |
| `/app/projects`, `/app/repairs` | One shared list, detail, and form. `?id=` opens one. |
| `/app/contacts` | People who help, with photo, Instagram, and what they helped with. `?id=` opens one. |
| `/app/settings` | Edit or delete the building, switch buildings, theme |

### Shortcuts

| Keys | What it does |
| --- | --- |
| ⌘K / Ctrl+K | Search: jump to a tab, item, contact, or building |
| ⌘J / Ctrl+J | Open or close the Rookpilot chat (stub reply until phase 3) |
| ⌘B / Ctrl+B | Collapse or expand the sidebar (remembered) |

## Project layout

```
app/                  Routes only. Pages are thin and render a feature.
components/ui/        shadcn/ui primitives
components/form/      Shared form controls (FormField, MoneyField, TextareaField, FormDialog, …)
components/           Shared pieces used by several features (ContactAvatar, HistoryList, EmptyState, …)
hooks/                Hooks not tied to one feature (useSelectedId, useLocalPreference)
components/brand/     Logo
features/<name>/      One folder per feature: components/, hooks/, and plain logic
lib/domain/           Types and helpers for buildings, rooms, schedules, contacts, projects and repairs
lib/templates/        Starter room and item catalogs
lib/scheduling.ts     Due dates: next due, overdue / due soon, labels, what Mark done does
lib/calendar.ts       Week and month grid math
lib/data/             Store, reducer, selectors, and Supabase load/save (sample data is only used by tests)
lib/agent/            The chat agent (LangGraph): llm.ts, state.ts, confirm.ts, nodes/, tools/, graph.ts
scripts/              Command-line scripts (agent-graph.ts)
```

Components read data through `useAppData()`. Changes go through each feature's `actions.ts` (for example `features/work/actions.ts`), which fill in ids and dates and call `dispatch()` in `lib/data/store.ts`. The store loads everything the signed-in person can see (`lib/data/remote.ts`), shows each change right away through the reducer, then saves it in the background, one change at a time. If a save fails, a toast says so and the data reloads. Saves that touch several tables (onboarding, adding items, Mark done, saving a project or repair) go through database functions, so they save completely or not at all. `lib/data/rows.ts` converts between database rows and the app's types.

Each feature keeps React out of its logic. For example, onboarding has a pure reducer (`state.ts`), pure validation and totals (`selectors.ts`), one hook that wires them together (`hooks/use-onboarding.ts`), and components that only render. Logic files have tests next to them (`*.test.ts`).

### Look and feel

The look is plain, like Clavr: neutral grays with a near-black accent (near-white in dark mode), Bricolage Grotesque headings, Public Sans text, and JetBrains Mono labels. Color is saved for meaning: overdue, due soon, done, and projects and repairs. Every color is a token in `app/globals.css`, with a dark set under `.dark`, so components never hard-code colors. Shared pieces carry the style: the `surface` utility for soft cards, `SegmentedControl` and `FilterChips`, `selectableRow` for list → detail rows, and the `eyebrow` and `group-label` utilities.

### Next.js notes

This project uses Next.js 16 with Cache Components on. Visited pages stay mounted in the background, so component state survives navigation. Forms that should start fresh need to reset their own state before navigating away; see `useAuthForm` and `useOnboarding`.
