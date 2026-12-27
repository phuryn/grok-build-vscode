import * as fs from "node:fs";
import * as path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { TextDecoder, parseEnv } from "node:util";
import { FILE_PREVIEW_MAX_BYTES, resolveTreePath, type TreeRoot } from "./file-tree";
import { isEnvFileName, resolveContentPath } from "./env-path";
import { ENV_NAME, MAX_ENV_VALUE_LENGTH, type EnvChange, type EnvEntry, type EnvListing, type EnvEntryRequest } from "./env-file-request";
import { DEFAULT_SECRET_FILE, isSecretEnvPath, TEMP_SECRET_NAME } from "./chat-secret-request";
import { gitEnv } from "./git-run";

// The client can detect a stale version without getting a hash it can use to
// check guesses about the file's contents. A host restart invalidates old lists.
const revisionKey = randomBytes(32);
const CHANGED = "This file changed. Refresh it before trying again.";
const UNSUPPORTED = "Some lines could not be read safely. Open the file in your editor to make changes.";

interface Assignment extends EnvEntry {
  start: number;
  end: number;
  nameStart: number;
  valueStart: number;
  valueEnd: number;
  commentAt?: number;
  value: string;
}

function parseAssignments(text: string): { entries: Assignment[]; editable: boolean } {
  const entries: Assignment[] = [];
  const blank = /[ \t]*(?:#[^\r\n]*)?(?:\r\n|\n|$)/y;
  const prefix = /[ \t]*(?:export[ \t]+)?([\w.-]+)[ \t]*=/dy;
  const endOfLine = /[ \t]*(#[^\r\n]*)?(?:\r\n|\n|$)/dy;
  let start = text.startsWith("\ufeff") ? 1 : 0;
  let editable = true;
  while (start < text.length) {
    blank.lastIndex = start;
    const skipped = blank.exec(text);
    if (skipped?.[0]) { start = blank.lastIndex; continue; }
    prefix.lastIndex = start;
    const match = prefix.exec(text);
    // Stop at the first ambiguous line. A later assignment-looking line could
    // be inside an unrecognized multiline value and must not become a name.
    if (!match || entries.length >= 4096) { editable = false; break; }
    const afterEquals = prefix.lastIndex;
    const leadingSpace = /^[ \t]*/.exec(text.slice(afterEquals))![0].length;
    let valueStart = afterEquals + leadingSpace;
    let valueEnd = valueStart;
    const quote = text[valueStart];
    let value: string;
    if (quote === "'" || quote === '"' || quote === "`") {
      let end = text.indexOf(quote, valueStart + 1);
      while (end !== -1 && text[end - 1] === "\\") {
        // Parsers disagree about a backslash before a quote at the end of a
        // line. Do not treat subsequent lines as names if they could be value text.
        if (/^[ \t]*(?:#|\r?\n|$)/.test(text.slice(end + 1))) { end = -1; break; }
        end = text.indexOf(quote, end + 1);
      }
      if (end === -1) { editable = false; break; }
      valueEnd = end + 1;
      value = text.slice(valueStart + 1, end).replace(/\r\n/g, "\n");
      if (quote === '"') value = value.replace(/\\n/g, "\n").replace(/\\r/g, "\r");
    } else {
      const raw = /^[^#\r\n]*/.exec(text.slice(valueStart))![0];
      value = raw.trimEnd();
      valueEnd += value.length;
      if (!value) valueStart = valueEnd = afterEquals;
    }
    endOfLine.lastIndex = valueEnd;
    const suffix = endOfLine.exec(text);
    if (!suffix || value.includes("\0")) { editable = false; break; }
    const name = match[1];
    entries.push({ id: entries.length, name, empty: value.length === 0, value, start,
      end: endOfLine.lastIndex, nameStart: match.indices![1][0], valueStart, valueEnd,
      commentAt: suffix.indices?.[1]?.[0] });
    start = endOfLine.lastIndex;
  }
  return { entries, editable };
}

/** Use literal text, trying a delimiter that does not occur in the value. */
function encodeValue(value: string, eol: string): string | undefined {
  if (/[\r\0]/.test(value) || Buffer.from(value, "utf8").toString("utf8") !== value) return undefined;
  if (value === "") return "";
  const lines = value.replace(/\n/g, eol);
  const options = [
    ...(value === value.trim() && !/^["'`]|[#\n]/.test(value) ? [value] : []),
    ...["'", '"'].filter(quote => !value.endsWith("\\") && !value.includes(quote) && (quote !== '"' || !/\\[nr]/.test(value)))
      .map(quote => quote + lines + quote),
  ];
  return options.find(encoded => parseEnv(`KEY=${encoded}`).KEY === value);
}

function identity(file: string, stat: fs.BigIntStats): string {
  return `${file}\0${stat.dev}:${stat.ino}:${stat.mode}:${stat.uid}:${stat.gid}:${stat.mtimeNs}:${stat.ctimeNs}`;
}

function targetEnv(root: TreeRoot, relPath: string): string | undefined {
  const resolved = resolveTreePath(root, relPath);
  if (!resolved.ok) return undefined;
  const real = resolveContentPath(resolved.absPath).path;
  const rechecked = resolveTreePath(root, real);
  if (typeof root === "string" && !rechecked.ok) {
    // A symlink in the workspace root itself can give it a different spelling.
    if (!resolveTreePath(fs.realpathSync.native(root), real).ok) return undefined;
  }
  return isEnvFileName(real) ? real : undefined;
}

function snapshot(root: TreeRoot, relPath: string) {
  const file = targetEnv(root, relPath);
  if (!file) return undefined;
  const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0));
  try {
    const stat = fs.fstatSync(fd, { bigint: true });
    if (!stat.isFile() || stat.nlink !== 1n || stat.size > BigInt(FILE_PREVIEW_MAX_BYTES)) return undefined;
    const bytes = Buffer.alloc(Number(stat.size));
    if (fs.readSync(fd, bytes, 0, bytes.length, 0) !== bytes.length ||
        identity(file, fs.fstatSync(fd, { bigint: true })) !== identity(file, stat)) return undefined;
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    const revision = createHmac("sha256", revisionKey).update(identity(file, stat)).update(bytes).digest("hex");
    return { file, stat, text, revision, ...parseAssignments(text) };
  } finally { fs.closeSync(fd); }
}

function listing(file: NonNullable<ReturnType<typeof snapshot>>): EnvListing {
  return { entries: file.entries.map(({ id, name, empty }) => ({ id, name, empty })),
    revision: file.revision, editable: file.editable };
}

type Failure = { ok: false; reason: string };
export type EnvFilePreview = { ok: true; kind: "env"; relPath: string; env: EnvListing } | Failure;
export type EnvEntryResult = { ok: true; env: EnvListing } | { ok: true; value: string } | Failure;

/** Undefined means the ordinary file viewer should handle this path. */
export function readEnvFilePreview(root: TreeRoot, relPath: string): EnvFilePreview | undefined {
  try {
    const file = snapshot(root, relPath);
    if (file) return { ok: true, kind: "env", relPath, env: listing(file) };
    const resolved = resolveTreePath(root, relPath);
    if (!isEnvFileName(relPath) && !(resolved.ok && isEnvFileName(resolveContentPath(resolved.absPath).path))) return;
  } catch {
    if (!isEnvFileName(relPath)) return; // the ordinary reader still checks the canonical name
  }
  return { ok: false, reason: "Could not read the environment file safely." };
}

function updatedText(text: string, entries: Assignment[], change: EnvChange): string | Failure {
  const eol = /\r?\n/.exec(text)?.[0] ?? "\n";
  const endsWithEol = text.endsWith("\n");
  const row = change.action === "add" ? undefined : entries[change.id];
  if (change.action !== "add" && !row) return { ok: false, reason: CHANGED };
  if (change.action === "add" || change.action === "rename") {
    if (!ENV_NAME.test(change.name)) return { ok: false, reason: "Use letters, digits and underscores, starting with a letter or underscore." };
    if (entries.some(entry => entry !== row && entry.name === change.name)) {
      return { ok: false, reason: "A key with that name already exists." };
    }
  }
  switch (change.action) {
    case "remove": {
      if (row!.commentAt !== undefined) {
        const endOfIndent = row!.start + /^[ \t]*/.exec(text.slice(row!.start))![0].length;
        return text.slice(0, endOfIndent) + text.slice(row!.commentAt);
      }
      // When the final assignment has no newline, its preceding separator is
      // part of the removed row, keeping the previous line's new EOF as it was.
      const from = row!.end === text.length && !endsWithEol
        ? row!.start - (/\r?\n$/.exec(text.slice(0, row!.start))?.[0].length ?? 0) : row!.start;
      return text.slice(0, from) + text.slice(row!.end);
    }
    case "rename": return text.slice(0, row!.nameStart) + change.name + text.slice(row!.nameStart + row!.name.length);
    case "add":
    case "replace": {
      if (change.action === "replace" && !change.value && row!.value) {
        return { ok: false, reason: "This value cannot be saved as typed in an environment file." };
      }
      const encoded = encodeValue(change.value, eol);
      if (encoded === undefined) return { ok: false, reason: "This value cannot be saved as typed in an environment file." };
      if (change.action === "replace") return text.slice(0, row!.valueStart) + encoded + text.slice(row!.valueEnd);
      const separator = !endsWithEol && text.replace(/^\ufeff/, "") ? eol : "";
      return text + separator + change.name + "=" + encoded + (endsWithEol ? eol : "");
    }
  }
}

function copyWindowsPermissions(from: string, to: string): void {
  const windows = process.env.SystemRoot || "C:\\Windows";
  // PowerShell alone can take several seconds to start on a busy PC.
  execFileSync(path.join(windows, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"), [
    "-NoProfile", "-NonInteractive", "-Command",
    "$ErrorActionPreference='Stop'; Set-Acl -LiteralPath $env:AFK_ENV_TEMP -AclObject (Get-Acl -LiteralPath $env:AFK_ENV_SOURCE)",
  ], { env: { ...process.env, AFK_ENV_TEMP: to, AFK_ENV_SOURCE: from }, windowsHide: true, stdio: "ignore", timeout: 15_000 });
}

/** Reveal is for a trusted local renderer. All mutation results contain names only. */
export function useEnvEntry(root: TreeRoot, request: EnvEntryRequest, local: boolean): EnvEntryResult {
  if (!local && request.action === "reveal") return { ok: false, reason: "Values can only be shown on this computer." };
  let temp: string | undefined;
  try {
    const file = snapshot(root, request.relPath);
    if (!file || file.revision !== request.revision) return { ok: false, reason: CHANGED };
    if (request.action === "reveal") {
      const row = file.entries[request.id];
      return row ? { ok: true, value: row.value } : { ok: false, reason: CHANGED };
    }
    if (!file.editable) return { ok: false, reason: UNSUPPORTED };
    const next = updatedText(file.text, file.entries, request);
    if (typeof next !== "string") return next;
    if (next === file.text) return { ok: true, env: listing(file) };
    if (Buffer.byteLength(next) > FILE_PREVIEW_MAX_BYTES || !parseAssignments(next).editable) {
      return { ok: false, reason: "This change would make the environment file unreadable." };
    }
    // The temp is itself protected by the file viewer even if a process dies
    // before rename. Its permissions are restrictive before writing any bytes.
    const candidate = path.join(path.dirname(file.file), `.env.afk-${randomUUID()}.tmp`);
    const fd = fs.openSync(candidate, "wx", 0o600);
    temp = candidate;
    try {
      if (process.platform === "win32") copyWindowsPermissions(file.file, temp);
      else {
        // The system copy preserves ACLs on the platforms that support them.
        // Keep the exclusive temp descriptor and replace the copied bytes.
        execFileSync("/bin/cp", ["-p", file.file, temp], { stdio: "ignore", timeout: 5000 });
        fs.ftruncateSync(fd, 0);
      }
      fs.writeFileSync(fd, next, "utf8");
      if (process.platform !== "win32") {
        const created = fs.fstatSync(fd, { bigint: true });
        if (created.uid !== file.stat.uid || created.gid !== file.stat.gid) fs.fchownSync(fd, Number(file.stat.uid), Number(file.stat.gid));
        fs.fchmodSync(fd, Number(file.stat.mode & 0o7777n));
      }
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    if (snapshot(root, request.relPath)?.revision !== file.revision) return { ok: false, reason: CHANGED };
    fs.renameSync(temp, file.file);
    temp = undefined;
    const saved = snapshot(root, request.relPath);
    return saved ? { ok: true, env: listing(saved) } : { ok: false, reason: "The change was saved. Refresh the file to see its keys." };
  } catch {
    return { ok: false, reason: "Could not safely update the environment file." };
  } finally {
    if (temp) { try { fs.unlinkSync(temp); } catch { /* an orphan remains protected */ } }
  }
}

function secretEnvTarget(cwd: string, relPath: string): { root: string; file: string; exists: boolean } | undefined {
  if (!isSecretEnvPath(relPath)) return;
  const root = fs.realpathSync.native(cwd);
  const target = resolveTreePath(root, relPath);
  if (!target.ok) return;
  const file = target.absPath;
  const parent = path.dirname(file);
  if (path.relative(parent, fs.realpathSync.native(parent)) || !fs.statSync(parent).isDirectory()) return;
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (stat && (!stat.isFile() || stat.nlink !== 1 || path.relative(file, fs.realpathSync.native(file)))) return;
  return { root, file, exists: !!stat };
}

export function secretEnvFiles(cwd: string, selected = DEFAULT_SECRET_FILE): string[] {
  const dir = isSecretEnvPath(selected) ? path.posix.dirname(selected) : ".";
  const files = new Set([DEFAULT_SECRET_FILE]);
  for (const folder of new Set([".", dir])) {
    try {
      const sample = secretEnvTarget(cwd, path.posix.join(folder, DEFAULT_SECRET_FILE));
      if (!sample) continue;
      for (const entry of fs.readdirSync(path.dirname(sample.file), { withFileTypes: true })) {
        const relative = path.posix.join(folder, entry.name);
        if (entry.isFile() && isSecretEnvPath(relative)) files.add(relative);
        if (files.size >= 100) break;
      }
    } catch { /* the default is still available */ }
  }
  return [...files].sort();
}

export function canWriteSecretEnvPath(cwd: string, file: string): boolean {
  try { return !!secretEnvTarget(cwd, file); } catch { return false; }
}

/** A folder outside Git has nothing to commit; any other doubt asks the person. */
function couldBeCommitted(file: string): boolean {
  const git = (...args: string[]) => spawnSync("git", args, {
    cwd: path.dirname(file), env: gitEnv(process.env, true), windowsHide: true, stdio: "ignore", timeout: 5000,
  });
  if (git("check-ignore", "-q", "--", path.basename(file)).status === 0) return false;
  const inside = git("rev-parse", "--is-inside-work-tree");
  return inside.status === 0 || !!inside.signal;
}

export type SaveSecretResult =
  | { status: "saved"; name?: string }
  | { status: "git-warning" }
  | { status: "exists"; revision: string }
  | { status: "failed"; reason: string };

export function saveChatSecret(cwd: string, input: {
  file: string; name: string; value: string; revision?: string; acceptGit?: boolean; autoName?: true;
}): SaveSecretResult {
  const { file, value } = input;
  let { name } = input;
  const failed = (reason: string): SaveSecretResult => ({ status: "failed", reason });
  try {
    const target = secretEnvTarget(cwd, file);
    if (!target || !ENV_NAME.test(name) || !value || value.length > MAX_ENV_VALUE_LENGTH) {
      return failed("Check the secret name and environment file in this conversation’s folder.");
    }
    const before = target.exists ? snapshot(target.root, file) : undefined;
    if (target.exists && !before?.editable) return failed(UNSUPPORTED);
    if (input.autoName) {
      const start = TEMP_SECRET_NAME.exec(name);
      if (!start) return failed("Check the secret name and environment file in this conversation’s folder.");
      const used = new Map<string, Assignment | undefined>();
      for (const entry of before?.entries ?? []) {
        const key = entry.name.toUpperCase();
        used.set(key, used.has(key) ? undefined : entry);
      }
      if (before) {
        const effective = parseEnv(before.text);
        for (const entry of used.values()) {
          if (entry?.value === value && TEMP_SECRET_NAME.test(entry.name) && effective[entry.name] === value) {
            return { status: "saved", name: entry.name };
          }
        }
      }
      for (let i = Number(start[1]); used.has(name);) name = `TEMP_KEY_${++i}`;
    }
    const matches = before?.entries.filter(entry => entry.name === name) ?? [];
    if (matches.length > 1) return failed("This name appears more than once in the file. Choose a different name.");
    const existing = matches[0];
    if (existing?.value === value && parseEnv(before!.text)[name] === value) return { status: "saved" };
    if (!input.acceptGit && couldBeCommitted(target.file)) return { status: "git-warning" };
    if (existing && before?.revision !== input.revision) return { status: "exists", revision: before!.revision };
    const change: EnvChange = existing ? { action: "replace", id: existing.id, value } : { action: "add", name, value };
    const next = updatedText(before?.text ?? "", before?.entries ?? [], change);
    if (typeof next !== "string") return failed(next.reason);
    const parsed = parseAssignments(next);
    if (Buffer.byteLength(next) > FILE_PREVIEW_MAX_BYTES || !parsed.editable ||
        parsed.entries.find(entry => entry.name === name)?.value !== value || parseEnv(next)[name] !== value) {
      return failed("This value cannot be saved as typed in an environment file.");
    }
    const checked = secretEnvTarget(cwd, file);
    if (!checked || checked.file !== target.file || checked.exists !== target.exists) return failed(CHANGED);
    if (before) {
      const result = useEnvEntry(target.root, { relPath: file, revision: before.revision, ...change }, false);
      if (!result.ok) return failed(result.reason);
    } else {
      const fd = fs.openSync(target.file, fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_WRONLY |
        (fs.constants.O_NOFOLLOW ?? 0), 0o600);
      const created = fs.fstatSync(fd, { bigint: true });
      try {
        fs.writeFileSync(fd, next, "utf8");
        fs.fsyncSync(fd);
      } catch {
        fs.closeSync(fd);
        const partial = fs.lstatSync(target.file, { bigint: true, throwIfNoEntry: false });
        if (partial?.isFile() && partial.ino === created.ino && partial.dev === created.dev) fs.unlinkSync(target.file);
        return failed("Could not safely save the secret. Check the file and try again.");
      }
      fs.closeSync(fd);
    }
    const saved = secretEnvTarget(cwd, file) && snapshot(target.root, file);
    return saved && saved.entries.find(entry => entry.name === name)?.value === value && parseEnv(saved.text)[name] === value
      ? { status: "saved", ...(name !== input.name && { name }) } : failed("Could not verify the saved value. Try again.");
  } catch {
    return failed("Could not safely save the secret. Check the file and try again.");
  }
}
