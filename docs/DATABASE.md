# Database and files

[Back to the README](../README.md)

## Local setup

Accounts, data, photos and files all live in Supabase. Day-to-day work runs against a local copy in Docker, so testing never touches the real project. Requires Docker Desktop with WSL integration turned on.

```bash
npm run db:start                 # first run downloads images; prints the API URL and publishable key
cp .env.example .env.local       # paste the publishable key and Google client ID and secret
npm run dev
```

Local Studio (a dashboard for the local database) runs at http://127.0.0.1:54323. Emails never really send locally: confirmation emails land in the local inbox at http://127.0.0.1:54324.

Auth settings (redirect URLs, email confirmation, Google) live in `supabase/config.toml`, and the confirmation email is `supabase/templates/confirmation.html`. Restart with `npm run db:stop && npm run db:start` after changing either.

The `supabase/` folder holds the local config, the table changes (`migrations/`, one file per table, run in name order), local sample data (`seed.sql`), and access-rule tests (`tests/`).

## Tables and access rules

Every table and access rule is a migration file, so the database is rebuilt the same way everywhere. Don't change the hosted project's tables in its dashboard.

Local is safe to experiment with. Change anything in local Studio, then `npm run db:reset` puts it back exactly as the migrations describe. To keep a change made in Studio, first run `npx supabase db diff -f <name>`: it writes the change into a new migration.

After a reset, two test logins exist (password `password123`):

| Login | Sees |
| --- | --- |
| `test@rookpilot.dev` | Elm Street house, which they own |
| `partner@rookpilot.dev` | Owns Mom's house, and is a member of Elm Street house (so the app shows only Mom's house) |

Access rules, in short: each person in a building is an `owner` or a `member`. Owners can see and change everything in the building, and a building always keeps at least one owner. Members (who will only see their own chores) can see just the building, its rooms, and who else is in it; they can't change them. Pros (the `contacts` table) belong to whoever added them; other owners see a pro only where they're tagged on that building's work or history. The app and the assistant load only the buildings you own.

## Files

Two private Storage buckets. A file's folders decide who can reach it, with the same rules as the tables:

| Bucket | Path | Who |
| --- | --- | --- |
| `contact-photos` | `<owner id>/<contact id>/<file>.jpg` | Whoever added the pro, plus owners of buildings where they're tagged |
| `attachments` | `<building id>/<attachment id>/<file name>` | Owners of the building |

Files show through links that expire after an hour (`hooks/use-signed-url.ts`). Each attachment also has a row in `attachments` with its name, type, and size. Deleting something deletes its files too: the database removes the rows, and the app removes the stored files (`lib/data/remote.ts`). Pros' photos are shrunk to 256px and big photos to 2400px before upload. Attachments can be photos or PDFs up to 25 MB.

## Hosted project

To connect the CLI to the hosted project once per machine:

```bash
npx supabase login
npx supabase link --project-ref <project-id>    # the ID in your dashboard URL
```

Code connects through `lib/supabase/`: `client.ts` in Client Components, `server.ts` in Server Components and Server Actions. `proxy.ts` at the root keeps the login fresh on every request and decides who can open which pages (`lib/supabase/routes.ts`).

## Reminder emails

Each person turns reminders on in Settings → Reminders; they're off until then. They pick any of three: due within a week, due today, and overdue. Reminders cover active timers, plus projects in progress and unfinished repairs that have a planned date, in buildings the person owns.

1. A scheduled job calls the `send-reminders` edge function (`supabase/functions/send-reminders/`) once for each kind of reminder: `7_days`, `today` or `overdue`. The schedule itself isn't in this repo.
2. Each run first calls `fill_chore_turns()`, which keeps every repeating chore's dates 8 weeks ahead. If that fails, it's logged and the reminders still go out.
3. `reminders_due()` in the database works out who should hear about what, using each person's own time zone.
4. The function records each email in `notification_log` before sending it, so running a job twice doesn't send it twice. If sending fails, the record is removed and the next run tries again. If Gmail gives no clear answer, the record stays, so nobody gets the same reminder twice.

## Chore emails

Whoever a chore date is assigned to, member or owner, gets one email on the day it's due and one if it goes overdue (within 7 days). No week-ahead email, and no grouping: each date is its own email. They come from the same `send-reminders` jobs (`today` and `overdue`) and `reminders_due()`, as kind `chore`, logged in `notification_log` by `chore_turn_id`.

- On by default, even with no `notification_settings` row. The switch is `chore_emails`, shown as "Email me about my chores" in the My chores menu and in Settings → Reminders. It's separate from building reminders (`email_enabled`, off by default): neither changes the other.
- Nothing for done dates, unassigned dates, paused chores, people without a confirmed email, or people no longer in the building. A date handed over after that day's `today` run gets no `today` email; the overdue one goes to whoever has it then.
- "Today" is the person's own. Without a saved time zone, it's the building's earliest owner's who has saved one, else UTC. Opening My chores or the owner app saves the browser's time zone for someone with no settings row yet (that row has building reminders off and chore emails on). It never changes a saved row.
- The button opens `/my-chores` for members and the Chores tab filtered to themselves (`/app/chores?person=<id>`) for owners. The footer links to where they turn it off: My chores, or Settings for owners.

## Invite emails

Creating an invite on the People tab emails the person their link, through the `send-invite` edge function (`supabase/functions/send-invite/`). The browser calls it with the invite's id and nothing else, as the signed-in owner:

1. `claim_invite_email()` runs as the caller. It checks they own the building and the invite is still open, then records the send in `invite_email_log`. The address, role, link and names all come from the database.
2. The function sends the email, then marks the invite's `emailed_at`, which the People tab shows. If sending fails, the claim is removed so they can try again. Making a new link clears `emailed_at`.

Limits, so it can't be used to send spam: 50 invite emails per sender per 24 hours, and one per address per building per minute. Cancelling an invite doesn't clear the log. If the function isn't deployed or set up, inviting still works with Copy link.

## Email settings

Both functions send through `supabase/functions/_shared/email/send.ts`. Its settings are secrets of the edge functions (locally, a file passed with `--env-file`):

Each email goes out from a person's own Gmail if they've connected it in Settings:

- **Invites:** the owner who sends it.
- **Building reminders:** the person's own, to themselves.
- **Chore emails:** an owner of the building, the earliest one with Gmail connected.

Without a connected Gmail, it goes through Resend. When Google refuses a saved connection, it's marked expired and Home asks the person to reconnect. While the Google project is in testing mode, that happens every 7 days.

| Setting | What it does |
| --- | --- |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_TOKEN_KEY` | Let the functions send from connected Gmail accounts. Use the same values as the app: another `GOOGLE_TOKEN_KEY` can't read the saved connections. Without them, everything goes through Resend. |
| `RESEND_API_KEY` | Sends through Resend when there's no connected Gmail. Without either, nothing is sent and invites fall back to Copy link. |
| `REMINDERS_FROM` | The sender for emails through Resend, like `Rookpilot <hello@rookpilot.in>`. Without it, emails come from Resend's test address, which only reaches the Resend account owner's own inbox. |
| `APP_URL` | The address the emails' links open (`http://localhost:3000` if not set). |
| `LOCAL_MAIL_CATCHER_URL` | Local only, off unless set. Sends every function email to the local inbox instead of Gmail or Resend. Set it to `http://inbucket:8025`. It refuses to send at all against the hosted project. |
| `RESEND_API_URL` | Local only, for tests. Sends Resend's calls to a stub instead. Ignored against the hosted project. |

Until a domain is verified in Resend, it only delivers to the Resend account owner's own address. Inviting anyone else without Gmail connected says to connect it, and the owner can copy the link instead.

To read the emails locally without a Resend domain, put this in `supabase/functions/.env`:

```bash
APP_URL=http://localhost:3000
LOCAL_MAIL_CATCHER_URL=http://inbucket:8025
```

then run `npx supabase functions serve` (it reads that file) and keep it running next to `npm run dev`. The emails land in the local inbox at http://127.0.0.1:54324. To trigger a reminder job by hand, call it with the secret key from `npx supabase status`:

```bash
curl -X POST http://127.0.0.1:54321/functions/v1/send-reminders \
  -H "apikey: <SECRET_KEY>" -H "Content-Type: application/json" -d '{"milestone": "today"}'
```

To test the functions themselves: `SUPABASE_FUNCTION_TESTS=1 npx vitest run supabase/tests/live/send-invite.fn.test.ts supabase/tests/live/send-reminders.fn.test.ts`. They send whatever is due in the whole local database (to the local inbox only). Resend's refusals are tested against a stub the test runs itself: see the top of `supabase/tests/live/send-invite-resend.fn.test.ts`.
