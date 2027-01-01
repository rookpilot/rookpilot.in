import { createInvite, sendInviteEmail } from "@/features/invites/api";
import { dataReducer } from "@/lib/data/reducer";
import { loadAppData, persist } from "@/lib/data/remote";
import { sendGmail } from "@/lib/google/gmail";
import { getGoogleAccessToken } from "@/lib/google/tokens";
import { googleServices, today, type AgentContext } from "../context";
import type { ToolContext } from "./define";

/**
 * Loads everything the person can see, once per round of tool calls. Changes are saved with
 * the app's own save code (persist), then applied to `data` so the next tool call sees them.
 */
export async function loadToolContext(context: Partial<AgentContext> | undefined): Promise<ToolContext> {
  const { buildingId, supabase } = context ?? {};
  if (!buildingId || !supabase) throw new Error("Run the agent with { context: { buildingId, supabase } }.");

  const date = today(context);
  const data = { ...(await loadAppData(supabase, date)), currentBuildingId: buildingId };
  const building = data.buildings.find((b) => b.id === buildingId);
  if (!building) throw new Error(`Building ${buildingId} wasn't found, or this person can't see it.`);

  const google = googleServices(context);
  const userId = async () => context?.userId ?? (await supabase.auth.getClaims()).data?.claims?.sub;
  const tools: ToolContext = {
    building,
    today: date,
    data,
    async save(action) {
      await persist(supabase, action, tools.data);
      tools.data = dataReducer(tools.data, action);
    },
    google,
    async googleToken(service) {
      if (!google[service]) return null;
      const id = await userId();
      return id ? getGoogleAccessToken(supabase, id, service) : null;
    },
    async sendEmail(email) {
      const id = google.gmail ? await userId() : undefined;
      return id ? sendGmail(supabase, id, email) : email.to.map((to) => ({ to, sent: false, reason: "not_connected" }));
    },
    // The People tab's own calls, as the signed-in person, so the database's owner check applies.
    // Bound to this building: a tool can't pick another one.
    inviteSteps: (role) => ({
      create: (email) => createInvite(supabase, building.id, email, role),
      send: (inviteId) => sendInviteEmail(supabase, inviteId),
    }),
  };
  return tools;
}
