import type { GoogleServices } from "../context";
import { createCalendarEvent, deleteCalendarEvent, listCalendarEvents, listCalendarsTool, updateCalendarEvent } from "./calendar";
import type { AgentTool } from "./define";
import { createContact, deleteContact, listContacts, updateContact } from "./contacts";
import { sendEmail } from "./email";
import { listHistory } from "./history";
import { createItem, deleteItem, listItems, updateItem } from "./items";
import { invitePeople, listPeople } from "./people";
import { createRoom, deleteRoom, listRooms, updateRoom } from "./rooms";
import { completeSchedule, createSchedule, deleteSchedule, listSchedules, updateSchedule } from "./schedules";
import { createWork, deleteWork, listWork, updateWork } from "./work";

export type { ToolKind } from "../confirm";
export type { AgentTool, ToolContext } from "./define";

/** Every tool the agent has. Basic create/read/update/delete over each tab of the app, and inviting people. */
export const TOOLS: AgentTool[] = [
  // Projects & repairs
  listWork,
  createWork,
  updateWork,
  deleteWork,
  // Schedule & reminders
  listSchedules,
  createSchedule,
  updateSchedule,
  completeSchedule,
  deleteSchedule,
  // People (who log in) and invites
  listPeople,
  invitePeople,
  // Contacts
  listContacts,
  createContact,
  updateContact,
  deleteContact,
  // Rooms
  listRooms,
  createRoom,
  updateRoom,
  deleteRoom,
  // Items
  listItems,
  createItem,
  updateItem,
  deleteItem,
  // History
  listHistory,
];

/** Google Calendar tools. Only offered when the person has connected Google Calendar. */
export const CALENDAR_TOOLS: AgentTool[] = [listCalendarsTool, listCalendarEvents, createCalendarEvent, updateCalendarEvent, deleteCalendarEvent];

/** Only offered when the person has connected Gmail. */
export const GMAIL_TOOLS: AgentTool[] = [sendEmail];

const ALL_TOOLS = [...TOOLS, ...CALENDAR_TOOLS, ...GMAIL_TOOLS];

/** The tools this person's agent gets: every app tool, plus the Google ones they've connected. */
export function toolsFor(google: GoogleServices): AgentTool[] {
  return ALL_TOOLS.filter((tool) => !tool.requires || google[tool.requires]);
}

/**
 * What's sent to Claude on an agent call. Same order every time, so it caches well (one cached
 * set per mix of connected Google apps).
 */
export function toolDefinitions(google: GoogleServices) {
  return toolsFor(google).map((tool) => tool.definition);
}

/** Any tool by name, connected or not. The tools node checks the person has it before running it. */
export function findTool(name: string): AgentTool | undefined {
  return ALL_TOOLS.find((tool) => tool.name === name);
}
