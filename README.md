<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/brand/logo-dark.png" />
    <img src="public/brand/logo-light.png" alt="Rookpilot" width="320" />
  </picture>
  <p><strong>Your Building, on Autopilot</strong></p>
</div>

Rookpilot is an AI assistant that remembers your building and helps keep it running. It knows your rooms, the things in them, and when each one needs care, and it can log a repair or plan a project when you ask in chat.

This repo is the web app: where you set up your building, see what's due, and chat with Rookpilot.

## The Core Philosophy

A building shouldn't depend on someone remembering when the filter was last changed. Rookpilot keeps that memory for you and does the paperwork. **You stay in charge:** you choose how often it checks with you before changing something, and it always asks before deleting.

## Core Capabilities

### 1. Building Memory
- **Rooms and items:** what you have, where it is, and a timer for anything that needs regular care.
- **Schedule:** everything due, as a list, week, or month.
- **Projects and repairs:** status, costs, dates, and who helped.
- **Pros:** the people you hire, and what they've worked on.
- **History and files:** what got done and when, with photos and PDFs attached.

### 2. An Assistant That Acts
- **Chat that does the work:** ask a question, or tell it to add, change, or finish something.
- **Confirm card:** see a change before it's saved, then confirm, edit, or cancel it. Choose to be asked rarely, sometimes, or always. Deletes and guesses always ask.
- **Saved chats:** pick up any conversation where you left off.

### 3. Reminders
- **Email reminders:** within a week of the due date, on the day, and when something is overdue. You choose which ones you get.
- **More than timers:** projects and repairs with a planned date are covered too.

## Who's Who

- **Owner:** runs the building and can see and change everything. A building can have more than one.
- **Member:** lives or works there. Can see only the building, its rooms, who else is in it, and the chores assigned to them.
- **Pro:** someone you hire, like a plumber. Has no login.

The database enforces these rules, not just the screens.

Chores live in two tables: `chores` (what, how often, who by default) and `chore_turns` (one row per date, kept 8 weeks ahead). Owners save chores with `save_chore()`. The assignee or an owner can finish, reopen, or hand off a single date with `complete_chore()`, `reopen_chore()` and `hand_off_chore()`. Nobody writes to either table directly.

## Coming Next

- **Chores:** one-time or repeating, assigned to someone with an @.
- **My chores:** a phone-friendly page where members see their own chores, finish them, or hand one off.
- **Invites:** bring people into your building from Settings.
- **Chore emails:** a note on the day a chore is due, and another if it's missed.

## Architecture

```
[Web App] (Next.js)
       │
       ├──► Your edits ────────────────────────────────┐
       │                                               │
       ▼                                               │
[Chat Agent] (LangGraph + Claude)                      │
       │                                               │
       ├──► Questions ────────────────────► [Tools] ───┤
       │                                       ▲       │
       └──► Changes ──► [Confirm Card] ────────┘       │
                        (when needed)                  ▼
                                      [Supabase] (access rules)
                                                       │
[Scheduled Job] ──► [Reminders Function] ◄─────────────┘
                             │
                             ▼
                      [Email] (Gmail or Resend)
```

## Integrations

- **Google Calendar:** the assistant can read, add, change, and delete events.
- **Gmail:** sends invites, reminders and chore emails from your address. The assistant can also email your pros, and you approve each one first. It can't read your email.
- **Google sign-in:** log in with Google or with an email and password.

## Technology Stack

- **App:** Next.js 16, React 19, TypeScript, Tailwind CSS v4, shadcn/ui
- **AI:** Claude, LangGraph, LangSmith (optional tracing)
- **Data:** Supabase (Postgres, Auth, Storage, Edge Functions)
- **Email:** Gmail, or Resend when Gmail isn't connected

## Local Development

You need Node 20.9 or newer and Docker.

```bash
# 1. Install dependencies
npm install

# 2. Start a local Supabase (prints the API URL and publishable key)
npm run db:start

# 3. Add your settings: paste in the publishable key,
#    and an Anthropic API key if you want to use the chat
cp .env.example .env.local

# 4. Start the app at http://localhost:3000
npm run dev
```

Log in with the sample account: `test@rookpilot.dev`, password `password123`. It only exists in your local copy.

**More detail:**
- [Development](docs/DEVELOPMENT.md): scripts, pages, shortcuts, and how the code is organized
- [Database and files](docs/DATABASE.md): Supabase, access rules, storage, and reminder emails
- [The chat agent](docs/AGENT.md): how it works, its tools, saved chats, and Google

## License

Copyright © 2026 Rookpilot. All rights reserved. See [LICENSE](LICENSE).
