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
2. `reminders_due()` in the database works out who should hear about what, using each person's own time zone.
3. The function records each email in `notification_log` before sending it through Resend, so running a job twice doesn't send it twice. If sending fails, the record is removed and the next run tries again.

The function needs a `RESEND_API_KEY` secret. `APP_URL` is the address its links open (`http://localhost:3000` if not set). `REMINDERS_FROM` sets the sender. Without it, emails come from Resend's test address, which only reaches the Resend account owner's own inbox.
