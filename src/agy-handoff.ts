export const AGY_HANDOFF_MARKER = "[AFK Pilot: earlier conversation]";
export const HANDOFF_FOOTER = "[AFK Pilot: end of earlier conversation]";

export function isAgyHandoff(text: unknown): boolean {
  return typeof text === "string" && text.startsWith(AGY_HANDOFF_MARKER);
}

/** ACP can replay the handoff block on its own or join it to the authored text. */
export function stripPromptHandoff(text: string): string {
  if (!isAgyHandoff(text)) return text;
  const end = text.indexOf("\n" + HANDOFF_FOOTER);
  return end < 0 ? "" : text.slice(end + 1 + HANDOFF_FOOTER.length).replace(/^\r?\n(?:\r?\n)?/, "");
}
