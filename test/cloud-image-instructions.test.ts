import { afterEach, beforeEach, expect, it } from "vitest";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { removeGatewayInstructions, withoutGatewaySection } from "../src/cloud-image-instructions";

const kept = "# Sprite Environment\n\nUse the `/sprite` skill.\n\n## Quick Reference\n\n- **Services**: `sprite-env services --help`\n";
const section = "\n## External API Access\n\nTo access external APIs (GitHub, Slack, Linear, etc.), use the authenticated API gateway at `api.sprites.dev`. The gateway injects credentials automatically — never use raw API keys or tokens. Use the `/sprite-api-gateway` skill for details on discovering connections and making requests.";
const skill = "Use https://api.sprites.dev/v1/gateway/list";
const hash = createHash("sha256").update(skill).digest("hex");
let home: string;
beforeEach(() => { home = fs.mkdtempSync(path.join(os.tmpdir(), "cloud-image-")); });
afterEach(() => fs.rmSync(home, { recursive: true, force: true }));
const put = (name: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(home, name)), { recursive: true });
  fs.writeFileSync(path.join(home, name), text);
};
const read = (name: string) => fs.readFileSync(path.join(home, name), "utf8");

it("drops only the image's gateway section, wherever it stands", () => {
  expect(withoutGatewaySection(kept + section)).toBe(kept);
  expect(withoutGatewaySection(kept + section + "\n\n## My rules\n\nUse tabs.\n")).toBe(kept + "\n## My rules\n\nUse tabs.\n");
  expect(withoutGatewaySection(kept + section + "\n\n### My rules\n\nUse tabs.\n")).toBe(kept + "\n### My rules\n\nUse tabs.\n");
  expect(withoutGatewaySection(kept + section + "\nCall me first.\n")).toBe(kept + "\nCall me first.\n");
  expect(withoutGatewaySection(kept + section + " Unless I say so.\n")).toBeUndefined();
  expect(withoutGatewaySection(kept)).toBeUndefined();
  expect(withoutGatewaySection("## External API Access\n\nAsk me first.\n")).toBeUndefined();
});

it("cleans a machine once and keeps what the person added", () => {
  const lines: string[] = [];
  put(".codex/AGENTS.md", kept + section);
  put(".gemini/GEMINI.md", kept + section);
  put(".codex/skills/sprite/SKILL.md", "services");
  put(".codex/skills/sprite-api-gateway/SKILL.md", skill);
  put(".claude/skills/sprite-api-gateway/SKILL.md", skill);
  put(".claude/skills/sprite-api-gateway/notes.md", "mine");
  removeGatewayInstructions(home, line => lines.push(line), hash);
  expect([read(".codex/AGENTS.md"), read(".gemini/GEMINI.md")]).toEqual([kept, kept]);
  expect(fs.existsSync(path.join(home, ".codex/skills/sprite-api-gateway"))).toBe(false);
  expect(fs.readdirSync(path.join(home, ".claude/skills/sprite-api-gateway"))).toEqual(["notes.md"]);
  expect(read(".codex/skills/sprite/SKILL.md")).toBe("services");
  expect(lines).toHaveLength(4);
  removeGatewayInstructions(home, line => lines.push(line), hash);
  expect(lines).toHaveLength(4);
});

it("leaves a skill the person changed and anything linked from elsewhere", () => {
  const lines: string[] = [];
  put(".codex/skills/sprite-api-gateway/SKILL.md", skill + "\nMine.");
  put("dotfiles/AGENTS.md", kept + section);
  fs.mkdirSync(path.join(home, ".gemini"), { recursive: true });
  fs.linkSync(path.join(home, "dotfiles/AGENTS.md"), path.join(home, ".gemini/GEMINI.md"));
  put("dotfiles/gateway/SKILL.md", skill);
  fs.mkdirSync(path.join(home, ".gemini/skills"), { recursive: true });
  fs.symlinkSync(path.join(home, "dotfiles/gateway"), path.join(home, ".gemini/skills/sprite-api-gateway"), "junction");
  fs.mkdirSync(path.join(home, ".claude"));
  fs.symlinkSync(path.join(home, "dotfiles"), path.join(home, ".claude/skills"), "junction");
  removeGatewayInstructions(home, line => lines.push(line), hash);
  expect(lines).toEqual([]);
  expect(read(".codex/skills/sprite-api-gateway/SKILL.md")).toBe(skill + "\nMine.");
  expect([read("dotfiles/AGENTS.md"), read("dotfiles/gateway/SKILL.md")]).toEqual([kept + section, skill]);
});
