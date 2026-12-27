import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { parseEnv } from "node:util";
import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readEnvFilePreview, useEnvEntry } from "../src/env-file";
import { isEnvFileName } from "../src/env-path";
import { readTreeFile, writeTreeFile, type TreePathFs } from "../src/file-tree";
import { readGitFileDiff } from "../src/git-run";
import { allowFromRemote, mayDeliverRemoteHostMsg } from "../src/remote-policy";
import { parseRemoteWebviewMsg } from "../src/remote-frames";
import { parseWebviewMsg } from "../src/desktop/webview-msg-validate";

const dotenv = createRequire(import.meta.url)("dotenv") as { parse: (source: string) => Record<string, string> };
const dummy = "fixture-value";

describe("environment files", () => {
  let root: string;
  const file = ".env.local";
  const write = (source: string, dest = file) => fs.writeFileSync(path.join(root, dest), source, { mode: 0o640 });
  const read = () => fs.readFileSync(path.join(root, file), "utf8");
  function list(relPath = file) {
    const result = readEnvFilePreview(root, relPath);
    if (!result?.ok) throw new Error("Expected a key list");
    expect(JSON.stringify(result).includes(dummy)).toBe(false);
    return result.env;
  }
  beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), "afk-env-test-")); });
  afterEach(() => fs.rmSync(root, { force: true, recursive: true }));

  it("routes protected .env spellings to names or a refusal and keeps samples readable", async () => {
    write(`FIRST=${dummy}\nEMPTY=`, file);
    for (const sample of [".env.example", ".env.local.sample", ".env.template", ".env.dist"]) {
      write("FIRST=\n", sample);
      expect(readEnvFilePreview(root, sample)).toBeUndefined();
      expect(readTreeFile(root, sample).ok).toBe(true);
    }
    write(`FIRST=${dummy}`, ".ENV");
    write("regular text", "notes.txt");
    for (const name of [file, `./${file}`, ".ENV"]) {
      expect(list(name).entries[0].name).toBe("FIRST");
      expect(readTreeFile(root, name).ok).toBe(false);
      expect(writeTreeFile(root, name, "", { size: 0, mtimeMs: 0 }, {}).ok).toBe(false);
    }
    expect(isEnvFileName("x\\.ENV.local:stream")).toBe(true);
    expect(readTreeFile(root, "notes.txt").ok).toBe(true);
    const spawn = vi.fn();
    for (const [name, options] of [[".ENV", {}],
      ["notes.txt", { origPath: file }], [".env.deleted", { baselineBlob: "z" }]] as const) {
      expect((await readGitFileDiff(root, name, { io: { execFile: spawn as never }, ...options })).ok).toBe(false);
    }
    expect(spawn).not.toHaveBeenCalled();
  });

  it("checks the canonical target before opening a symlink with an ordinary name", async () => {
    write(`KEY=${dummy}`);
    const alias = path.join(root, "preview.md");
    const source = path.join(root, file);
    try { fs.symlinkSync(source, alias, "file"); } catch (error) {
      if (process.platform !== "win32" || (error as NodeJS.ErrnoException).code !== "EPERM") throw error;
      const pathFs: TreePathFs = {
        realpathSync: p => fs.realpathSync.native(p === alias ? source : p),
        statSync: p => fs.statSync(p === alias ? source : p),
        existsSync: fs.existsSync, readdirSync: fs.readdirSync,
      };
      const readBytes = vi.fn();
      expect(readTreeFile(root, "preview.md", process.platform, pathFs, readBytes).ok).toBe(false);
      expect(readBytes).not.toHaveBeenCalled();
      return;
    }
    expect(list("preview.md").entries.map(entry => entry.name)).toEqual(["KEY"]);
    expect(readTreeFile(root, "preview.md").ok).toBe(false);
    expect((await readGitFileDiff(root, "preview.md", { untracked: true })).ok).toBe(false);
  });

  it("refuses to edit a hard-linked environment file, and still opens ordinary hard-linked files", () => {
    write(`KEY=${dummy}`);
    fs.linkSync(path.join(root, file), path.join(root, "linked.txt"));
    expect(readEnvFilePreview(root, file)?.ok).toBe(false);
    // Package managers hard-link ordinary files, and backup~1 is an ordinary name.
    fs.writeFileSync(path.join(root, "backup~1.txt"), "plain");
    fs.linkSync(path.join(root, "backup~1.txt"), path.join(root, "copy.txt"));
    expect(readTreeFile(root, "backup~1.txt").ok).toBe(true);
    expect(readTreeFile(root, "copy.txt").ok).toBe(true);
  });

  it("preserves neighboring bytes, empty values, duplicate positions, mode, BOM and CRLF", () => {
    const before = `\ufeff# header\r\n\r\nexport KEY = ${dummy}   # keep\r\nKEY='second\r\nOTHER=quoted'\r\nEMPTY= # blank\r\nTAIL=last`;
    write(before);
    const mode = fs.statSync(path.join(root, file)).mode;
    const old = list();
    expect(old.entries.map(({ name, empty }) => [name, empty])).toEqual([["KEY", false], ["KEY", false], ["EMPTY", true], ["TAIL", false]]);
    const result = useEnvEntry(root, { action: "replace", id: 0, value: "new", relPath: file, revision: old.revision }, false);
    expect(result.ok).toBe(true);
    expect(JSON.stringify(result).includes(dummy)).toBe(false);
    expect(read() === before.replace(dummy, "new")).toBe(true);
    expect(fs.statSync(path.join(root, file)).mode).toBe(mode);
    expect(fs.readdirSync(root)).toEqual([file]);
    const request = { relPath: file, revision: list().revision, action: "reveal", id: 1 } as const;
    expect(useEnvEntry(root, request, false).ok).toBe(false);
    const reveal = useEnvEntry(root, request, true);
    expect(reveal.ok && "value" in reveal && reveal.value === "second\nOTHER=quoted").toBe(true);
  });

  it("round-trips literal values through Node and dotenv, with LF and CRLF files", () => {
    for (const eol of ["\n", "\r\n"]) {
      for (const value of ["  blank edges  ", "x#y", `x'y`, `x"y`, `x'"y`, `$HOME \\path`, "x\\n\ny\n#z"]) {
        write(`KEY=${dummy}${eol}`);
        const request = { action: "replace", id: 0, value, relPath: file, revision: list().revision } as const;
        expect(useEnvEntry(root, request, false).ok).toBe(true);
        const source = read();
        expect(source.endsWith(eol)).toBe(true);
        expect(parseEnv(source).KEY === value).toBe(true);
        expect(dotenv.parse(source).KEY === value).toBe(true);
      }
    }
  }, 30_000);

  it("rejects an empty replacement over a filled row and allows a new empty key", () => {
    const before = "KEY=" + dummy;
    write(before);
    const parcel = { relPath: file, revision: list().revision };
    expect(useEnvEntry(root, { ...parcel, action: "replace", id: 0, value: "" }, false).ok).toBe(false);
    expect(read() === before).toBe(true);
    expect(useEnvEntry(root, { ...parcel, action: "add", name: "NEW_KEY", value: "" }, false).ok).toBe(true);
    expect(list().entries.map(({ name, empty }) => [name, empty])).toEqual([["KEY", false], ["NEW_KEY", true]]);
  });

  it("renames and removes only the chosen duplicate, keeps the comment, and appends without adding an EOF newline", () => {
    write(`KEY=${dummy} # keep\nKEY=second`);
    const mutate = (change: { action: "rename"; id: number; name: string } | { action: "remove"; id: number } |
        { action: "add"; name: string; value: string }) => useEnvEntry(root, { ...change, relPath: file, revision: list().revision }, false);
    expect(mutate({ action: "rename", id: 1, name: "OTHER" }).ok).toBe(true);
    expect(read() === `KEY=${dummy} # keep\nOTHER=second`).toBe(true);
    expect(mutate({ action: "add", name: "KEY", value: "x" }).ok).toBe(false);
    expect(mutate({ action: "remove", id: 0 }).ok).toBe(true);
    expect(mutate({ action: "add", name: "NEW", value: "x" }).ok).toBe(true);
    expect(read() === "# keep\nOTHER=second\nNEW=x").toBe(true);
    expect(mutate({ action: "remove", id: 1 }).ok).toBe(true);
    expect(read() === "# keep\nOTHER=second").toBe(true);
  });

  it("refuses stale, ambiguous, and unrepresentable writes without changing bytes", () => {
    write(`KEY=${dummy}\n`);
    const revision = list().revision;
    const newer = `KEY=${dummy.toUpperCase()}\n`;
    write(newer);
    expect(useEnvEntry(root, { action: "replace", value: "new", id: 0, relPath: file, revision }, false).ok).toBe(false);
    expect(useEnvEntry(root, { action: "replace", value: "x\ry", id: 0, relPath: file, revision: list().revision }, false).ok).toBe(false);
    expect(read() === newer).toBe(true);
    const broken = `KEY=${dummy}\nINVALID="unfinished\nLOOKS_LIKE_A_NAME=value`;
    write(broken);
    expect(list().entries.map(entry => entry.name)).toEqual(["KEY"]);
    expect(list().editable).toBe(false);
    expect(useEnvEntry(root, { action: "remove", id: 0, relPath: file, revision: list().revision }, false).ok).toBe(false);
    expect(read() === broken).toBe(true);
  });

  it("keeps assignment-shaped lines private after an ambiguous closing quote", () => {
    write(`FIRST=${dummy}\nAMBIGUOUS='text\\'\nSECRET_LIKE_A_NAME=value\n'`);
    const result = list();
    expect(result.entries.length).toBe(1);
    expect(result.entries[0].name).toBe("FIRST");
    expect(result.editable).toBe(false);
  });

  it("validates local and remote messages and suppresses local value replies at the remote boundary", () => {
    write(`KEY=${dummy}`);
    const base = { cwd: root, requestId: "env-test", relPath: file, revision: list().revision, id: 0 };
    const reveal = { ...base, type: "revealEnvEntry", action: "reveal" } as const;
    const change = { ...base, type: "changeEnvEntry", action: "replace", value: dummy } as const;
    expect(parseWebviewMsg(reveal)?.type).toBe("revealEnvEntry");
    expect(parseRemoteWebviewMsg(reveal)).toBeNull();
    expect(parseRemoteWebviewMsg({ ...change, id: -1 }) === null).toBe(true);
    expect(parseRemoteWebviewMsg(change)?.type).toBe("changeEnvEntry");
    expect(allowFromRemote(change.type, "propose")).toBe(true);
    expect(allowFromRemote(reveal.type, "full")).toBe(false);
    expect(mayDeliverRemoteHostMsg({ type: "envEntryValue", ...base, ok: true, value: dummy }, [root], root, (a, b) => a === b)).toBe(false);
  });
});
