import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AcpProvider } from "../src/acp-backend";
import { SkillPacks } from "../src/skill-packs";
import { readDelegationGuide } from "../src/delegation-guide";
import * as cliProcess from "../src/cli-process";

vi.mock("node:fs/promises", async (importOriginal) => ({ ...(await importOriginal<typeof fs>()) }));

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

  function host(source = fixture, deepSeekAgentsHome?: string, claudeCli?: string, agents = () => connected) {
    return new SkillPacks({
      home, bundle: source, connected: agents, claudeCli: () => claudeCli,
      codexHome: path.join(home, ".codex"), claudeConfig: path.join(home, ".claude"),
      changed, log, deepSeekAgentsHome,
    });
  }

  const ledger = () => path.join(home, ".grok/client-state/skill-packs/installed.json");
  const marketplace = () => path.join(path.dirname(ledger()), "claude-marketplace");
  const pluginsFile = () => path.join(home, ".claude/plugins/installed_plugins.json");
  const ownMarket = "afk-pilot-product-engineering";
  const ownProduct = "product@" + ownMarket;
  let version: string;
  type Plugins = Record<string, { scope: string; version?: string; installPath?: string }[]>;
  async function putPlugins(plugins: Plugins) {
    await fs.mkdir(path.dirname(pluginsFile()), { recursive: true });
    await fs.writeFile(pluginsFile(), JSON.stringify({ plugins }));
  }

  function fakeClaude(plugins: Plugins = {}, fail: (args: readonly string[]) => void = () => {}) {
    const knownFile = () => path.join(path.dirname(pluginsFile()), "known_marketplaces.json");
    const calls = vi.spyOn(cliProcess, "execGrokCli").mockImplementation(async (_cli, args, options) => {
      expect(options.timeout).toBe(90_000);
      fail(args);
      const [, command, id, name] = args;
      if (command === "marketplace") {
        await fs.mkdir(path.dirname(knownFile()), { recursive: true });
        if (id === "add") await fs.writeFile(knownFile(), JSON.stringify({
          [ownMarket]: { source: { source: "directory", path: name } },
        }));
        if (id === "remove") await fs.writeFile(knownFile(), "{}");
      } else {
        const otherScopes = (plugins[id] ?? []).filter(entry => entry.scope !== "user");
        if (command === "uninstall") plugins[id] = otherScopes;
        else {
          const pack = id.split("@")[0];
          const catalog = JSON.parse(await fs.readFile(path.join(marketplace(), ".claude-plugin/marketplace.json"), "utf8"));
          const source = path.join(marketplace(), catalog.plugins.find((item: { name: string }) => item.name === pack).source);
          const { version } = JSON.parse(await fs.readFile(path.join(source, ".claude-plugin/plugin.json"), "utf8"));
          const cache = path.join(path.dirname(pluginsFile()), "cache", ownMarket, pack, version);
          if (await fs.stat(cache).catch(() => undefined)) throw new Error("Cache already exists");
          await fs.cp(source, cache, { recursive: true });
          plugins[id] = [...otherScopes, { scope: "user", version, installPath: cache }];
        }
        await putPlugins(plugins);
      }
      return { stdout: "", stderr: "" };
    });
    return { calls, knownFile, host: (source = fixture) => host(source, undefined, "fake-claude.exe") };
  }

  beforeAll(async () => {
    fixture = await fs.mkdtemp(path.join(os.tmpdir(), "afk-packs-fixture-"));
    const manifest = JSON.parse(await fs.readFile(path.join(bundle, "manifest.json"), "utf8"));
    version = manifest.tag.slice(1);
    await fs.writeFile(path.join(fixture, "manifest.json"), JSON.stringify(manifest));
    for (const [pack, skills] of Object.entries(manifest.packs) as [string, string[]][]) {
      for (const name of skills) {
        const dir = path.join(fixture, pack, "skills", name);
        await fs.mkdir(dir, { recursive: true });
        await fs.writeFile(path.join(dir, "SKILL.md"), name + "\n");
      }
      const metadata = path.join(fixture, pack, ".claude-plugin");
      await fs.mkdir(metadata, { recursive: true });
      await fs.writeFile(path.join(metadata, "plugin.json"), JSON.stringify({ name: pack }));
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

  it("retries removal after an unreadable owned file and preserves a folder with an unexpected entry", async () => {
    await app.set(["product"]);
    const locked = path.join(home, shared, skill);
    const changedFolder = path.join(home, shared, "growth-loops");
    const unexpected = path.join(changedFolder, "link");
    await fs.symlink(path.dirname(locked), unexpected, "junction");
    const readFile = fs.readFile;
    const read = vi.spyOn(fs, "readFile").mockImplementation((...args: Parameters<typeof fs.readFile>) =>
      args[0] === locked ? Promise.reject(Object.assign(new Error("locked"), { code: "EBUSY" })) : readFile(...args));
    await app.set([]);
    expect(await fs.stat(locked)).toBeDefined();
    expect(app.status()!.failures).toContainEqual({ provider: "grok", reason: "write" });
    read.mockRestore();
    await host().refresh();
    await expect(fs.stat(locked)).rejects.toMatchObject({ code: "ENOENT" });
    expect((await fs.lstat(unexpected)).isSymbolicLink()).toBe(true);
  });

  it("steps around a person's own folder it cannot read", async () => {
    const theirs = path.join(home, shared, skill);
    await fs.mkdir(path.dirname(theirs), { recursive: true });
    await fs.writeFile(theirs, "Mine");
    const readFile = fs.readFile;
    vi.spyOn(fs, "readFile").mockImplementation((...args: Parameters<typeof fs.readFile>) =>
      args[0] === theirs ? Promise.reject(Object.assign(new Error("denied"), { code: "EACCES" })) : readFile(...args));
    await app.set(["product"]);
    expect(await fs.readdir(path.join(home, shared))).toHaveLength(app.status()!.packs.find(pack => pack.id === "product")!.count);
    expect(app.status()!.failures.every(failure => failure.reason === "existing")).toBe(true);
    vi.restoreAllMocks();
    expect(await fs.readFile(theirs, "utf8")).toBe("Mine");
  });

  it("exchanges skills inside a linked folder, whatever disk or parent it has", async () => {
    const root = path.join(home, shared);
    const remote = path.join(home, "other-disk");
    const resolved = path.join(remote, "skills");
    await fs.mkdir(path.dirname(root), { recursive: true });
    await fs.mkdir(resolved, { recursive: true });
    await fs.symlink(resolved, root, "junction");
    await app.set(["product"]);
    const rename = fs.rename;
    const inside = (file: unknown) => String(file).startsWith(root + path.sep);
    const exchange = vi.spyOn(fs, "rename").mockImplementation((from, to) => inside(from) === inside(to)
      ? rename(from, to) : Promise.reject(Object.assign(new Error("other filesystem"), { code: "EXDEV" })));
    await app.set([]);
    expect(exchange.mock.calls.some(([from]) => inside(from))).toBe(true);
    expect(await fs.readdir(resolved)).toEqual([]);
    expect(await fs.readdir(remote)).toEqual(["skills"]);
  });

  it("derives availability for each host and rechecks an earlier connection with only one ledger write", async () => {
    connected = ["grok"];
    await app.set(["product"]);
    const other = host(fixture, undefined, undefined, () => []);
    expect(other.status()!.available).toBe(false);
    await other.refresh();
    expect(app.status()!.available).toBe(true);
    const rename = vi.spyOn(fs, "rename");
    await app.refresh();
    expect(rename.mock.calls.filter(([, to]) => to === ledger())).toHaveLength(1);
    expect(JSON.parse(await fs.readFile(ledger(), "utf8"))).toMatchObject({ checked: expect.any(String) });
    expect(JSON.parse(await fs.readFile(ledger(), "utf8"))).not.toHaveProperty("available");
    rename.mockClear();
    await app.refresh();
    expect(rename).not.toHaveBeenCalled();
    expect(await fs.stat(path.join(home, shared, skill))).toBeDefined();
  });

  it("removes marketplace installs discovered in Claude even with only a legacy ledger, then adds again", async () => {
    connected = ["claude"];
    const plugins: Plugins = { [ownProduct]: [{ scope: "user", version }] };
    await putPlugins(plugins);
    const claude = fakeClaude(plugins);
    await fs.mkdir(marketplace(), { recursive: true });
    await fs.writeFile(claude.knownFile(), JSON.stringify({ [ownMarket]: { source: { source: "directory", path: marketplace() } } }));
    await fs.writeFile(ledger(), JSON.stringify({
      tag: "v" + version, selected: ["product"], checked: ["old"], folders: {}, claude: {}, failures: [], available: true,
    }));
    await claude.host().set([]);
    expect(plugins[ownProduct]).toEqual([]);
    expect(claude.calls.mock.calls.map(([, args]) => args.slice(1, 3))).toEqual([
      ["uninstall", ownProduct], ["marketplace", "remove"],
    ]);
    await expect(fs.stat(marketplace())).rejects.toMatchObject({ code: "ENOENT" });
    const oldCache = path.join(home, ".claude/plugins/cache", ownMarket, "product", version);
    await fs.mkdir(oldCache, { recursive: true });
    await claude.host().set(["product"]);
    expect(plugins[ownProduct][0]).toMatchObject({ scope: "user", version });
    expect(claude.host().status()!.failures).toEqual([]);
    expect(JSON.parse(await fs.readFile(ledger(), "utf8"))).not.toHaveProperty("claude");
  });

  it("removes an empty Claude marketplace and its copies even from the app without Claude connected", async () => {
    connected = ["claude"];
    const plugins: Plugins = {};
    const claude = fakeClaude(plugins);
    await claude.host().set(["product"]);
    const installedCache = plugins[ownProduct][0].installPath!;
    connected = ["grok"];
    claude.calls.mockClear();
    await claude.host().refresh();
    expect(plugins[ownProduct]).toHaveLength(1);
    expect(claude.calls).not.toHaveBeenCalled();
    await claude.host().set([]);
    expect(plugins[ownProduct]).toEqual([]);
    expect(JSON.parse(await fs.readFile(claude.knownFile(), "utf8"))).toEqual({});
    await expect(fs.stat(marketplace())).rejects.toMatchObject({ code: "ENOENT" });
    await expect(fs.stat(installedCache)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("leaves a same-named Claude marketplace from another source alone", async () => {
    connected = ["claude"];
    const claude = fakeClaude();
    await fs.mkdir(path.dirname(claude.knownFile()), { recursive: true });
    const foreign = { [ownMarket]: { source: { source: "directory", path: path.join(home, "their-market") } } };
    await fs.writeFile(claude.knownFile(), JSON.stringify(foreign));
    await claude.host().set(["product"]);
    expect(claude.host().status()!.failures).toEqual([{ provider: "claude", reason: "existing" }]);
    await claude.host().set([]);
    expect(claude.calls).not.toHaveBeenCalled();
    expect(JSON.parse(await fs.readFile(claude.knownFile(), "utf8"))).toEqual(foreign);
  });

  it("installs for Claude alongside project and local plugins and offers delegation outside their projects", async () => {
    connected = ["claude"];
    const plugins = {
      "product@product-engineering": [{ scope: "project" }, { scope: "local" }],
      "agent-teams@product-engineering": [{ scope: "project" }, { scope: "local" }],
    };
    await putPlugins(plugins);
    const claude = fakeClaude(plugins).host();
    expect(await claude.hasDelegationSkill("claude")).toBe(false);
    await claude.set(["product"]);
    expect(await fs.readFile(pluginsFile(), "utf8")).toContain(ownProduct);
    plugins["product@product-engineering"].push({ scope: "user" });
    plugins["agent-teams@product-engineering"].push({ scope: "user" });
    await putPlugins(plugins);
    expect(await claude.hasDelegationSkill("claude")).toBe(true);
    await claude.set(["product"]);
    expect(plugins["product@product-engineering"]).toHaveLength(3);
    expect(await fs.readFile(pluginsFile(), "utf8")).not.toContain('"scope":"user","version"');
  });

  it("retries a timed-out Claude pack even when another was installed without a ledger record", async () => {
    connected = ["claude"];
    const plugins: Plugins = { [ownProduct]: [{ scope: "user", version }] };
    await putPlugins(plugins);
    const shipping = "ai-shipping@" + ownMarket;
    let timeout = true;
    const claude = fakeClaude(plugins, ([, command, id]) => {
      if (command === "install" && id === shipping && timeout) throw new Error("timed out");
    });
    await claude.host().set(["product", "ai-shipping"]);
    expect(claude.host().status()!.failures).toEqual([{ provider: "claude", reason: "write" }]);
    timeout = false;
    await claude.host().refresh();
    expect(plugins[shipping]).toHaveLength(1);
    expect(claude.host().status()!.failures).toEqual([]);
    claude.calls.mockClear();
    await claude.host().refresh();
    expect(claude.calls).not.toHaveBeenCalled();
  });

  it("recovers a Claude installation whose result could not be read and updates it with the newer app", async () => {
    connected = ["claude"];
    const plugins: Plugins = {};
    let unreadable = false;
    const claude = fakeClaude(plugins, ([, command]) => { if (command === "install") unreadable = true; });
    const readFile = fs.readFile;
    const read = vi.spyOn(fs, "readFile").mockImplementation((...args: Parameters<typeof fs.readFile>) =>
      args[0] === pluginsFile() && unreadable ? Promise.reject(Object.assign(new Error("locked"), { code: "EBUSY" })) : readFile(...args));
    await claude.host().set(["product"]);
    expect(plugins[ownProduct]).toHaveLength(1);
    expect(claude.host().status()!.failures).toEqual([{ provider: "claude", reason: "write" }]);
    read.mockRestore();
    claude.calls.mockClear();
    await claude.host().refresh();
    expect(claude.host().status()!.failures).toEqual([]);
    expect(claude.calls).not.toHaveBeenCalled();
    const later = path.join(home, "later");
    await fs.cp(fixture, later, { recursive: true });
    const manifestFile = path.join(later, "manifest.json");
    await fs.writeFile(manifestFile, JSON.stringify({ ...JSON.parse(await fs.readFile(manifestFile, "utf8")), tag: "v999.0.0" }));
    await claude.host(later).refresh();
    expect(plugins[ownProduct][0].version).toBe("999.0.0");
    expect(claude.calls.mock.calls.some(([, args]) => args[1] === "update")).toBe(true);
    await claude.host().refresh();
    expect(plugins[ownProduct][0].version).toBe("999.0.0");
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
