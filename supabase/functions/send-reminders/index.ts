// supabase/functions/send-reminders/index.ts
// One reminder job. Each cron entry calls it with its milestone:
//   {"milestone": "7_days"} | {"milestone": "today"} | {"milestone": "overdue"}
// Every run first keeps repeating chores' dates 8 weeks ahead (fill_chore_turns), then sends.

// Types for the Supabase edge runtime (Deno.env, etc.) in your editor.
import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "npm:@supabase/server@1";
import { gmailSenders } from "../_shared/google/senders.ts";
import { sendMessage, type SendResult } from "../_shared/reminders/send.ts";
import { isMilestone, type DueReminder } from "../_shared/reminders/types.ts";

export default {
  // auth: "secret" = only callers with the project's secret key (the cron job).
  fetch: withSupabase({ auth: "secret" }, async (req, ctx) => {
    const { milestone } = await req.json().catch(() => ({}));
    if (!isMilestone(milestone)) {
      return Response.json({ error: "Send {\"milestone\": \"7_days\" | \"today\" | \"overdue\"}" }, { status: 400 });
    }

    // Repeating chores only have dates 8 weeks ahead of when they were saved: add the missing
    // ones. A failure here mustn't stop the reminders, so it's only logged.
    let filled: number | null = null;
    try {
      const fill = await ctx.supabaseAdmin.rpc("fill_chore_turns");
      if (fill.error) console.error("Filling chore dates failed", fill.error.message);
      else filled = fill.data as number;
    } catch (error) {
      console.error("Filling chore dates failed", error);
    }

    // findDue: the database works out who should hear about what (built in PR R1).
    const { data, error } = await ctx.supabaseAdmin.rpc("reminders_due", { p_milestone: milestone });
    if (error) return Response.json({ error: error.message }, { status: 500 });
    const due = (data ?? []) as DueReminder[];

    const results: SendResult[] = [];
    const senders = gmailSenders(ctx.supabaseAdmin);
    for (const reminder of due) results.push(...(await sendMessage(ctx.supabaseAdmin, senders, milestone, reminder)));

    const failed = results.filter((r) => !r.ok);
    if (failed.length > 0) console.error("Reminders that failed", failed);
    return Response.json({
      milestone,
      found: due.length,
      sent: results.filter((r) => r.ok && !r.skipped).length,
      skipped: results.filter((r) => r.skipped).length,
      failed: failed.length,
      chore_dates_added: filled,
    });
  }),
};
