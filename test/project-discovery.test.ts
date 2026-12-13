import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { ConfigStore } from "../src/desktop/config-store";
import { ensureWorkspaceRoot } from "../src/desktop/electron-host";
import { withoutArchiveFields } from "../src/project-discovery";

describe("withoutArchiveFields", () => {
  it("strips archived/archivedAt so the client capability probe is false", () => {
    const stripped = withoutArchiveFields({
      cwd: "/r",
      label: "r",
      available: true,
      pinned: false,
      updatedAt: 1,
      archived: true,
      archivedAt: 99,
    });
    expect(stripped).toEqual({
      cwd: "/r",
      label: "r",
      available: true,
      pinned: false,
      updatedAt: 1,
    });
    expect("archived" in stripped).toBe(false);
    expect(typeof (stripped as { archived?: boolean }).archived).toBe("undefined");
  });
});

describe("desktop workspace initialization", () => {
  let tmp: string;
  let prefsFile: string;

  beforeEach(() => {
    tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "grok-desktop-workspaces-")));
    prefsFile = path.join(tmp, "config.json");
  });

  afterEach(() => {
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it("provisions the default once and keeps the rail empty after removal", () => {
    const store = new ConfigStore(prefsFile);
    const defaultProject = path.join(tmp, "default");
    const provision = vi.fn(() => {
      fs.mkdirSync(defaultProject);
      return defaultProject;
    });
    expect(ensureWorkspaceRoot(store, undefined, provision)).toBe(defaultProject);
    expect(store.getWorkspaceRoots()).toEqual([defaultProject]);
    expect(store.removeWorkspaceRoot(defaultProject)).toBe(true);

    const reopened = new ConfigStore(prefsFile);
    expect(ensureWorkspaceRoot(reopened, undefined, provision)).toBeUndefined();
    expect(reopened.getWorkspaceRoots()).toEqual([]);
    expect(provision).toHaveBeenCalledTimes(1);
  });

  it("keeps an existing open set and records that it has been initialized", () => {
    const existing = fs.mkdtempSync(path.join(tmp, "example-"));
    fs.writeFileSync(prefsFile, JSON.stringify({ workspaceRoot: existing, config: {} }));
    const store = new ConfigStore(prefsFile);
    const provision = vi.fn();

    expect(ensureWorkspaceRoot(store, undefined, provision)).toBe(existing);
    expect(store.getWorkspaceRoots()).toEqual([existing]);
    expect(new ConfigStore(prefsFile).isWorkspaceInitialized()).toBe(true);
    expect(provision).not.toHaveBeenCalled();
  });

  it("keeps an empty profile that already has the legacy initialization flag", () => {
    fs.writeFileSync(prefsFile, JSON.stringify({ discoverySeedCompleted: true, config: {} }));
    const store = new ConfigStore(prefsFile);
    const provision = vi.fn();

    expect(ensureWorkspaceRoot(store, undefined, provision)).toBeUndefined();
    expect(store.getWorkspaceRoots()).toEqual([]);
    expect(provision).not.toHaveBeenCalled();
  });

  it("makes a forced workspace active and preserves the other open folders", () => {
    const existing = fs.mkdtempSync(path.join(tmp, "example-"));
    const forced = fs.mkdtempSync(path.join(tmp, "forced-"));
    const store = new ConfigStore(prefsFile);
    store.setWorkspaceRoot(existing);
    const provision = vi.fn();

    expect(ensureWorkspaceRoot(store, forced, provision)).toBe(forced);
    expect(store.getWorkspaceRoots()).toEqual([forced, existing]);
    expect(new ConfigStore(prefsFile).isWorkspaceInitialized()).toBe(true);
    expect(provision).not.toHaveBeenCalled();
  });
});
