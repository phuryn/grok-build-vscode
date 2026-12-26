import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AcpProvider } from "../src/acp-backend";
import { SkillPacks } from "../src/skill-packs";
import { readDelegationGuide } from "../src/delegation-guide";

const bundle = path.resolve("resources/skill-packs");
const shared = ".agents/skills";
const skill = "beachhead-segment/SKILL.md";

async function fileNames(root: string, dir = root): Promise<string[]> {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  return (await Promise.all(entries.map(entry => {
    const file = path.join(dir, entry.name);
    return entry.isDirectory() ? fileNames(root, file) : path.relative(root, file).split(path.sep).join("/");
  }))).flat();
}

it("keeps the release manifest, complete skill directories, references and licence in sync", async () => {
  const manifest = JSON.parse(await fs.readFile(path.join(bundle, "manifest.json"), "utf8"));
  const hash = createHash("sha256");
  for (const file of (await fileNames(bundle)).sort()) {
    if (file === "manifest.json") continue;
    const digest = createHash("sha256").update(await fs.readFile(path.join(bundle, file))).digest("hex");
    hash.update(file + "\0" + digest + "\n");
  }
  expect(manifest.tag).toMatch(/^v\d+\.\d+\.\d+$/);
  expect(manifest.commit).toMatch(/^[a-f0-9]{40}$/);
  expect(hash.digest("hex")).toBe(manifest.contentHash);
  expect(await fs.readFile(path.join(bundle, "LICENSE.md"), "utf8")).toContain("MIT License");
  for (const [pack, skills] of Object.entries(manifest.packs) as [string, string[]][]) {
    const dir = path.join(bundle, pack, "skills");
    expect((await fs.readdir(dir)).sort()).toEqual(skills);
    for (const name of skills) await expect(fs.stat(path.join(dir, name, "SKILL.md"))).resolves.toBeDefined();
  }
  expect(manifest.delegation.references).toEqual((await fs.readdir(path.join(bundle, "agent-teams/skills/delegation/references"))).sort());
});

it("reads the guide and a listed reference without resolving arbitrary names", async () => {
  const guide = path.join(bundle, "agent-teams/skills/delegation");
  const { text } = await readDelegationGuide(bundle, {});
  expect(text.startsWith(await fs.readFile(path.join(guide, "SKILL.md"), "utf8"))).toBe(true);
  expect(text).toContain("folder, for its scripts: " + guide);
  expect(await readDelegationGuide(bundle, { reference: "brief-template.md" })).toEqual({
    text: await fs.readFile(path.join(guide, "references/brief-template.md"), "utf8"),
  });
  for (const reference of ["../SKILL.md", "unknown.md", 42, ""]) {
    expect(await readDelegationGuide(bundle, { reference })).toMatchObject({ isError: true });
  }
});

describe("skill choices and ownership across hosts", () => {
  let fixture: string;
  let home: string;
  let connected: AcpProvider[];
  let app: SkillPacks;
  const log = vi.fn();
  const changed = vi.fn();

  function host(source = fixture, deepSeekAgentsHome?: string) {
    return new SkillPacks({
      home, bundle: source, connected: () => connected, claudeCli: () => undefined,
      codexHome: path.join(home, ".codex"), claudeConfig: path.join(home, ".claude"),
      changed, log, deepSeekAgentsHome,
    });
  }

  beforeAll(async () => {
    fixture = await fs.mkdtemp(path.join(os.tmpdir(), "afk-packs-fixture-"));
    const manifest = JSON.parse(await fs.readFile(path.join(bundle, "manifest.json"), "utf8"));
    await fs.writeFile(path.join(fixture, "manifest.json"), JSON.stringify(manifest));
    for (const [pack, skills] of Object.entries(manifest.packs) as [string, string[]][]) {
      for (const name of skills) {
        const dir = path.join(fixture, pack, "skills", name);
        await fs.mkdir(dir, { recursive: true });
        await fs.writeFile(path.join(dir, "SKILL.md"), name + "\n");
      }
    }
  });

  afterAll(async () => {
    await fs.rm(fixture, { recursive: true, force: true, maxRetries: 5 });
  });

  beforeEach(async () => {
    home = await fs.mkdtemp(path.join(os.tmpdir(), "afk-packs-test-"));
    connected = ["codex", "grok", "agy", "deepseek", "vibe", "muse"];
    app = host();
    log.mockClear();
    changed.mockClear();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await fs.rm(home, { recursive: true, force: true, maxRetries: 5 });
  });

  it("writes nothing before consent, then adds every pack, changes one choice and removes all", async () => {
    await app.refresh();
    expect(await fs.readdir(home)).toEqual([]);
    const packs = app.status()!.packs;
    const all = packs.map(pack => pack.id);
    await app.set(all);
    expect(await fs.readdir(path.join(home, shared))).toHaveLength(packs.reduce((n, pack) => n + pack.count, 0));
    expect(host().status()).toMatchObject({ selected: all, available: true, failures: [] });
    await expect(fs.access(path.join(home, shared, "delegation"))).rejects.toMatchObject({ code: "ENOENT" });
    await app.set(all.filter(id => id !== "product"));
    await expect(fs.access(path.join(home, shared, skill))).rejects.toMatchObject({ code: "ENOENT" });
    await app.set([]);
    expect(await fs.readdir(path.join(home, shared))).toEqual([]);
    expect(host().status()).toMatchObject({ selected: [], available: false, failures: [] });
  });

  it("chooses just the pack that was offered and ignores unknown ids both alone and mixed in", async () => {
    await app.set(["not-shipped", "product", "product", "../../elsewhere"]);
    await app.set(["not-shipped"]);
    expect(app.status()!.selected).toEqual(["product"]);
    expect(await fs.readdir(path.join(home, shared))).toHaveLength(app.status()!.packs.find(pack => pack.id === "product")!.count);
  });

  it("leaves existing and edited folders in place, including after removing all", async () => {
    const existing = path.join(home, shared, skill);
    const edited = path.join(home, shared, "growth-loops/SKILL.md");
    await fs.mkdir(path.dirname(existing), { recursive: true });
    await fs.writeFile(existing, "My own skill");
    await app.set(["product"]);
    expect(app.status()!.failures).toContainEqual({ provider: "grok", reason: "existing" });
    await fs.appendFile(edited, "my edits");
    await app.set([]);
    expect(await fs.readFile(existing, "utf8")).toBe("My own skill");
    expect(await fs.readFile(edited, "utf8")).toMatch(/my edits$/);
    expect(await fs.readdir(path.join(home, shared))).toHaveLength(2);
  });

  it("refreshes selected packs once, lets an older app choose from the newer bundle, and never downgrades", async () => {
    await app.set(["product"]);
    const later = path.join(home, "new-bundle");
    await fs.cp(fixture, later, { recursive: true });
    const manifestFile = path.join(later, "manifest.json");
    const manifest = JSON.parse(await fs.readFile(manifestFile, "utf8"));
    await fs.writeFile(manifestFile, JSON.stringify({ ...manifest, tag: "v999.0.0" }));
    await fs.appendFile(path.join(later, "product/skills", skill), "\nnew release");
    await host(later).refresh();
    log.mockClear();
    changed.mockClear();
    await host().refresh();
    await host(later).refresh();
    expect(changed).not.toHaveBeenCalled();
    expect(await fs.readFile(path.join(home, shared, skill), "utf8")).toMatch(/new release$/);
    await app.set(["product", "work-humanizer"]);
    expect(await fs.readFile(path.join(home, shared, skill), "utf8")).toMatch(/new release$/);
    expect(app.status()!.selected).toEqual(["product", "work-humanizer"]);
  });

  it("still knows its folders after the disk gives them new numbers", async () => {
    await app.set(["product"]);
    const folder = path.join(home, shared, "beachhead-segment");
    await fs.cp(folder, folder + "-copy", { recursive: true });
    await fs.rm(folder, { recursive: true });
    await fs.rename(folder + "-copy", folder);
    await app.set([]);
    expect(await fs.readdir(path.join(home, shared))).toEqual([]);
    expect(app.status()!.failures).toEqual([]);
  });

  it("unpacks the guide's files once and leaves it out for an agent that has the skill", async () => {
    const files = await app.files();
    expect(files.startsWith(home)).toBe(true);
    expect(await app.files()).toBe(files);
    expect(await fs.readdir(home)).not.toContain(".agents");
    for (const provider of ["claude", "codex", "grok", "vibe"] as const) expect(await app.hasDelegationSkill(provider)).toBe(false);
    await fs.mkdir(path.join(home, ".claude/plugins"), { recursive: true });
    await fs.writeFile(path.join(home, ".claude/plugins/installed_plugins.json"),
      JSON.stringify({ plugins: { "agent-teams@product-engineering": [{ scope: "user" }] } }));
    await fs.mkdir(path.join(home, ".codex/plugins/cache/product-engineering/agent-teams/local/.codex-plugin"), { recursive: true });
    await fs.writeFile(path.join(home, ".codex/plugins/cache/product-engineering/agent-teams/local/.codex-plugin/plugin.json"), "{}");
    await fs.mkdir(path.join(home, shared, "delegation"), { recursive: true });
    expect(await app.hasDelegationSkill("claude")).toBe(true);
    expect(await app.hasDelegationSkill("codex")).toBe(true);
    expect(await app.hasDelegationSkill("vibe")).toBe(false);
    await fs.writeFile(path.join(home, shared, "delegation/SKILL.md"), "Mine");
    expect(await app.hasDelegationSkill("vibe")).toBe(true);
  });

  it("keeps other agents working, remembers a failed agent, and adds a later connection", async () => {
    connected = ["codex", "claude"];
    await app.set(["product"]);
    expect(host().status()).toMatchObject({
      available: true, failures: [{ provider: "claude", reason: "unavailable" }],
    });
    expect(await fs.stat(path.join(home, shared, skill))).toBeDefined();
    const alternate = path.join(home, "alternate-agents");
    connected.push("deepseek");
    await host(fixture, alternate).refresh();
    expect(await fs.stat(path.join(alternate, "skills", skill))).toBeDefined();
  });

  it("leaves the previous release working if a target fails mid-refresh", async () => {
    await app.set(["product"]);
    const installed = path.join(home, shared, skill);
    const old = await fs.readFile(installed, "utf8");
    const later = path.join(home, "broken-bundle");
    await fs.cp(fixture, later, { recursive: true });
    const manifestFile = path.join(later, "manifest.json");
    const manifest = JSON.parse(await fs.readFile(manifestFile, "utf8"));
    await fs.writeFile(manifestFile, JSON.stringify({ ...manifest, tag: "v999.0.0" }));
    await fs.appendFile(path.join(later, "product/skills", skill), "\nnew release");
    await fs.rm(path.join(later, "product/skills/growth-loops"), { recursive: true });
    await host(later).refresh();
    expect(await fs.readFile(installed, "utf8")).toBe(old);
    expect(app.status()!.failures).toContainEqual({ provider: "codex", reason: "write" });
    // The next start tries again, without anyone pressing anything.
    await fs.cp(path.join(fixture, "product/skills/growth-loops"), path.join(home, ".grok/client-state/skill-packs/v999.0.0/product/skills/growth-loops"), { recursive: true });
    await host(later).refresh();
    expect(await fs.readFile(installed, "utf8")).toMatch(/new release$/);
    expect(app.status()!.failures).toEqual([]);
  });

  it("leaves installed Codex plugins alone and explains the shared-folder trade-off", async () => {
    const plugin = path.join(home, ".codex/plugins/cache/product-engineering/product/local");
    await fs.cp(path.join(bundle, "product"), plugin, { recursive: true });
    await app.set(["product", "work-humanizer"]);
    expect(app.status()!.failures).toContainEqual({ provider: "muse", reason: "plugin" });
    expect(app.status()!.failures.some(failure => failure.provider === "codex")).toBe(false);
    await expect(fs.access(path.join(home, shared, skill))).rejects.toMatchObject({ code: "ENOENT" });
    expect(await fs.readdir(path.join(home, shared))).toHaveLength(1);
    await app.set([]);
    expect(await fs.stat(path.join(plugin, "skills", skill))).toBeDefined();
  });
});
