# Development

[Back to the README](../README.md)

To get the app running, start with [Local Development](../README.md#local-development).

## Scripts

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
| `/app/history` | Everything finished, filterable by type, room, and pro |
| `/app/projects`, `/app/repairs` | One shared list, detail, and form. `?id=` opens one. |
| `/app/contacts` | Pros: people you hire, with photo, Instagram, and what they helped with. `?id=` opens one. |
| `/app/settings` | Edit or delete the building, switch buildings, chat confirm level, Google connections, reminders, theme |

## Shortcuts

| Keys | What it does |
| --- | --- |
| ⌘K / Ctrl+K | Search: jump to a tab, item, pro, or building |
| ⌘J / Ctrl+J | Open or close the Rookpilot chat |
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
lib/domain/           Types and helpers for buildings, rooms, schedules, pros (contact.ts), projects and repairs
lib/templates/        Starter room and item catalogs
lib/scheduling.ts     Due dates: next due, overdue / due soon, labels, what Mark done does
lib/calendar.ts       Week and month grid math
lib/data/             Store, reducer, selectors, and Supabase load/save (sample data is only used by tests)
lib/agent/            The chat agent (LangGraph), see AGENT.md
lib/google/           Connecting Google, and the Calendar API
lib/supabase/         Supabase clients, login redirects, generated table types
supabase/             Migrations, seed data, database tests, and the reminders function
scripts/              Command-line scripts (agent-graph.ts)
```

Components read data through `useAppData()`. Changes go through each feature's `actions.ts` (for example `features/work/actions.ts`), which fill in ids and dates and call `dispatch()` in `lib/data/store.ts`. The store loads everything the signed-in person can see (`lib/data/remote.ts`), shows each change right away through the reducer, then saves it in the background, one change at a time. If a save fails, a toast says so and the data reloads. Saves that touch several tables (onboarding, adding items, Mark done, saving a project or repair) go through database functions, so they save completely or not at all. `lib/data/rows.ts` converts between database rows and the app's types.

Each feature keeps React out of its logic. For example, onboarding has a pure reducer (`state.ts`), pure validation and totals (`selectors.ts`), one hook that wires them together (`hooks/use-onboarding.ts`), and components that only render. Logic files have tests next to them (`*.test.ts`).

## Look and feel

The look is plain, like Clavr: neutral grays with a near-black accent (near-white in dark mode), Bricolage Grotesque headings, Public Sans text, and JetBrains Mono labels. Color is saved for meaning: overdue, due soon, done, and projects and repairs. Every color is a token in `app/globals.css`, with a dark set under `.dark`, so components never hard-code colors. Shared pieces carry the style: the `surface` utility for soft cards, `SegmentedControl` and `FilterChips`, `selectableRow` for list → detail rows, and the `eyebrow` and `group-label` utilities.

## Next.js notes

This project uses Next.js 16 with Cache Components on. Visited pages stay mounted in the background, so component state survives navigation. Forms that should start fresh need to reset their own state before navigating away; see `useAuthForm` and `useOnboarding`.

## Wording

The app says "Pros" for the people you hire. The code, the `contacts` table and the `/app/contacts` link still say "contacts".
