import { readFile } from "node:fs/promises";
import * as path from "node:path";
import type { AgentToolReply } from "./agent-tools";

export async function readDelegationGuide(resources: string, input: Record<string, unknown>): Promise<AgentToolReply> {
  const { references } = JSON.parse(await readFile(path.join(resources, "manifest.json"), "utf8")).delegation as { references: string[] };
  const name = input.reference;
  const guide = path.join(resources, "agent-teams", "skills", "delegation");
  if (name === undefined) {
    const text = await readFile(path.join(guide, "SKILL.md"), "utf8");
    return { text: text + "\nThis skill's folder, for its scripts: " + guide + "\nAvailable reference names: " + references.join(", ") };
  }
  if (typeof name !== "string" || !references.includes(name)) {
    return { text: "Unknown reference. Available names: " + references.join(", "), isError: true };
  }
  return { text: await readFile(path.join(guide, "references", name), "utf8") };
}
