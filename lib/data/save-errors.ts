/** The database's own words when it refuses to leave a building without an owner; otherwise a general message. */
export function saveErrorMessage(error: unknown): string {
  const { code, message } = (error ?? {}) as { code?: unknown; message?: unknown };
  if (code === "P0001" && typeof message === "string" && message.startsWith("A building needs at least one owner")) {
    return `${message} Showing what's saved.`;
  }
  return "Couldn't save that change. Showing what's saved.";
}
