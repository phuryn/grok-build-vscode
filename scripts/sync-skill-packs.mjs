import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = "phuryn/product-engineering";
const packs = ["product", "ai-shipping", "app-stack", "agent-harness", "work-humanizer"];
const delegation = "agent-teams/skills/delegation";
const output = fileURLToPath(new URL("../resources/skill-packs", import.meta.url));

async function files(dir, prefix = "") {
  const result = [];
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const name = prefix + entry.name;
    if (entry.isDirectory()) result.push(...await files(path.join(dir, entry.name), name + "/"));
    else if (entry.isFile()) result.push(name);
    else throw new Error("Unexpected entry in release: " + name);
  }
  return result;
}

async function sync() {
  const [requested, ...extra] = process.argv.slice(2);
  if (extra.length) throw new Error("Usage: node scripts/sync-skill-packs.mjs [tag]");
  const tag = requested || JSON.parse(execFileSync("gh", ["api", "repos/" + repo + "/releases/latest"], { encoding: "utf8", timeout: 60_000 })).tag_name;
  if (!/^v\d+\.\d+\.\d+$/.test(tag)) throw new Error("Unsupported release tag: " + tag);

  const temp = await fs.mkdtemp(path.join(os.tmpdir(), "afk-skill-packs-"));
  const git = (cwd, ...args) => execFileSync("git", ["-C", cwd, ...args], { timeout: 90_000, maxBuffer: 32 * 1024 * 1024 });
  try {
    // An explicit tag can be verified and generated offline from a read-only clone.
    const local = requested && process.env.AFK_SKILL_PACKS_CLONE;
    const source = local || temp;
    if (!local) {
      git(source, "init", "--quiet");
      git(source, "fetch", "--quiet", "--depth=1", "https://github.com/" + repo + ".git", "refs/tags/" + tag + ":refs/tags/" + tag);
    }
    const ref = "refs/tags/" + tag;
    const commit = git(source, "rev-parse", ref + "^{commit}").toString().trim();
    const tree = path.join(temp, "tree");
    await fs.mkdir(tree);
    const archive = git(source, "archive", "--format=tar", commit, "LICENSE.md",
      ...packs.flatMap(pack => [pack + "/skills", pack + "/.claude-plugin/plugin.json"]), delegation);
    execFileSync("tar", ["-xf", "-"], { cwd: tree, input: archive, timeout: 60_000 });

    const hash = createHash("sha256");
    for (const name of (await files(tree)).sort()) {
      const digest = createHash("sha256").update(await fs.readFile(path.join(tree, name))).digest("hex");
      hash.update(name + "\0" + digest + "\n");
    }
    const manifest = {
      tag, commit, contentHash: hash.digest("hex"),
      packs: Object.fromEntries(await Promise.all(packs.map(async pack => {
        const skills = (await fs.readdir(path.join(tree, pack, "skills"))).sort();
        for (const skill of skills) await fs.access(path.join(tree, pack, "skills", skill, "SKILL.md"));
        return [pack, skills];
      }))),
      delegation: {
        references: (await fs.readdir(path.join(tree, delegation, "references"))).sort(),
      },
    };
    await fs.writeFile(path.join(tree, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
    await fs.rm(output, { recursive: true, force: true });
    await fs.cp(tree, output, { recursive: true });
    console.log("Bundled Product Engineering " + tag + " (" + commit + ")");
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
  }
}

sync().catch(error => {
  console.error("Could not sync the Product Engineering release. Restore access to " + repo + " and rerun. " + error.message);
  process.exitCode = 1;
});
