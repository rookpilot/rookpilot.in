import type { SupabaseClient } from "@supabase/supabase-js";
import { toISODate } from "@/lib/dates";
import type { ISODate } from "@/lib/domain/models";
import type { GoogleService } from "@/lib/google/scopes";
import type { ConfirmMode } from "./confirm";
import type { Database } from "@/lib/supabase/database.types";

/** Passed in by the app every time the graph runs. Never chosen by Claude. */
export type AgentContext = {
  /** The signed-in person's current building. Every tool reads and changes only this one. */
  buildingId: string;
  /** The signed-in person's Supabase client, so the access rules decide what the tools can see and change. */
  supabase: SupabaseClient<Database>;
  /** How often the person wants to confirm changes. Defaults to "sometimes". */
  confirmMode?: ConfirmMode;
  /** The person's date, from their browser. Defaults to the server's. */
  today?: ISODate;
  /** The signed-in person's id. Read from the session when missing. */
  userId?: string;
  /** Which Google apps the person has connected. Decides which Google tools the agent gets. */
  google?: GoogleServices;
};

/** Which Google apps are connected (and not expired). */
export type GoogleServices = Record<GoogleService, boolean>;

export const NO_GOOGLE: GoogleServices = { calendar: false, gmail: false };

export function googleServices(context: Partial<AgentContext> | undefined): GoogleServices {
  return { ...NO_GOOGLE, ...context?.google };
}

export function today(context: Partial<AgentContext> | undefined): ISODate {
  return context?.today ?? toISODate(new Date());
}
