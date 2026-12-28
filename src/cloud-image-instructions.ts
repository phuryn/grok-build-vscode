import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";

/** The image a cloud machine starts from tells agents to reach every outside
 *  service through the machine provider's API gateway and never to use a key.
 *  That gateway holds no connection of the person's, so an agent offered a key
 *  sent them to a page they cannot use.
 *
 *  Both texts are matched whole. These files are also where a person keeps
 *  their own instructions, so anything they changed or wrote is left alone. */
const SECTION = /^## External API Access\r?\n\r?\nTo access external APIs \(GitHub, Slack, Linear, etc\.\), use the authenticated API gateway at `api\.sprites\.dev`\. The gateway injects credentials automatically — never use raw API keys or tokens\. Use the `\/sprite-api-gateway` skill for details on discovering connections and making requests\.[ \t]*(?:\r?\n|$)/m;
const SKILL_SHA256 = "71f5ca377a136e95c77e50124ea916ade6cccbac177f7daaeea6274ea4d7593f";

/** The text without the image's gateway section, or undefined when it has none. */
export function withoutGatewaySection(text: string): string | undefined {
  const found = SECTION.exec(text);
  if (!found) return undefined;
  const before = text.slice(0, found.index).trimEnd();
  const after = text.slice(found.index + found[0].length).replace(/^(?:[ \t]*\r?\n)+/, "");
  return [before, after].filter(Boolean).join("\n\n") + (after ? "" : "\n");
}

/** Removes only that section and the image's gateway skill. Safe to repeat. */
export function removeGatewayInstructions(home: string, log: (line: string) => void, skillHash = SKILL_SHA256): void {
  const attempt = (name: string, change: (file: string) => boolean) => {
    try {
      const file = path.join(home, name);
      // A linked file or folder is the person's own, kept somewhere else.
      if (fs.realpathSync(file) !== path.join(fs.realpathSync(home), name) || fs.statSync(file).nlink > 1) return;
      if (change(file)) log(`[cloud] removed the image's gateway instructions from ${name}`);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") log(`[cloud] could not clean ${name}: ${(error as Error).message}`);
    }
  };
  for (const name of [".codex/AGENTS.md", ".gemini/GEMINI.md"]) attempt(name, file => {
    const kept = withoutGatewaySection(fs.readFileSync(file, "utf8"));
    if (kept !== undefined) fs.writeFileSync(file, kept);
    return kept !== undefined;
  });
  for (const agent of [".codex", ".claude", ".gemini"]) attempt(`${agent}/skills/sprite-api-gateway/SKILL.md`, file => {
    if (createHash("sha256").update(fs.readFileSync(file)).digest("hex") !== skillHash) return false;
    fs.unlinkSync(file);
    // A folder the person added files to stays, without the skill.
    if (!fs.readdirSync(path.dirname(file)).length) fs.rmdirSync(path.dirname(file));
    return true;
  });
}
