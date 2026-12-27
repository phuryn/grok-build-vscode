import * as fs from "node:fs";
import * as path from "node:path";

/** The image a cloud machine starts from tells agents to reach every outside
 *  service through the machine provider's API gateway and never to use a key.
 *  That gateway holds no connection of the person's, so an agent offered a key
 *  sent them to a page they cannot use. */
const GATEWAY = "api.sprites.dev";

/** The text without the image's gateway section, or undefined when it has none. */
export function withoutGatewaySection(text: string): string | undefined {
  const kept = text.replace(/^## External API Access\r?\n(?:(?!#{1,2} )[^\n]*(?:\n|$))*/gm,
    section => section.includes(GATEWAY) ? "" : section);
  return kept === text ? undefined : kept.trimEnd() + "\n";
}

/** Removes only that section and the image's gateway skill. Safe to repeat. */
export function removeGatewayInstructions(home: string, log: (line: string) => void): void {
  const attempt = (name: string, change: () => boolean) => {
    try { if (change()) log(`[cloud] removed the image's gateway instructions from ${name}`); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") log(`[cloud] could not clean ${name}: ${(error as Error).message}`);
    }
  };
  for (const name of [".codex/AGENTS.md", ".gemini/GEMINI.md"]) attempt(name, () => {
    const file = path.join(home, name);
    const kept = withoutGatewaySection(fs.readFileSync(file, "utf8"));
    if (kept !== undefined) fs.writeFileSync(file, kept);
    return kept !== undefined;
  });
  for (const agent of [".codex", ".claude", ".gemini"]) {
    const name = `${agent}/skills/sprite-api-gateway`;
    attempt(name, () => {
      const file = path.join(home, name, "SKILL.md");
      if (!fs.readFileSync(file, "utf8").includes(GATEWAY)) return false;
      fs.unlinkSync(file);
      // A folder the person added files to stays, without the skill.
      if (!fs.readdirSync(path.dirname(file)).length) fs.rmdirSync(path.dirname(file));
      return true;
    });
  }
}
