import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { helperApprovalStatus, resetHelperApprovals } from "../src/helper-consent";
import { GrokSidebar } from "../src/sidebar";
import { Session } from "../src/session";

describe("reset subagent approvals", () => {
  it("refreshes approvals on the General settings request after another window grants one", async () => {
    const root = mkdtempSync(join(tmpdir(), "helper-reset-"));
    try {
      const session = new Session();
      const sidebar = Object.assign(Object.create(GrokSidebar.prototype), {
        focused: session, helperRoot: root, host: { workspaceRoot: () => root },
        skillPacks: { status: () => ({}), refresh: vi.fn() },
        post: vi.fn(),
      });
      mkdirSync(join(root, "consent"));
      writeFileSync(join(root, "consent", "a".repeat(64)), "");
      await sidebar.onMessage({ type: "getSkillPacks" }, "local");
      expect(sidebar.post).toHaveBeenCalledWith({ type: "helperApprovals", value: { hasApprovals: true } });
    } finally { rmSync(root, { force: true, recursive: true }); }
  });
  it("only removes consent markers and is safe to repeat", () => {
    const root = mkdtempSync(join(tmpdir(), "helper-reset-"));
    try {
      expect(helperApprovalStatus(root)).toEqual({ hasApprovals: false });
      const marker = "a".repeat(64);
      for (const folder of ["consent", "denied", "sessions"]) {
        mkdirSync(join(root, folder));
        writeFileSync(join(root, folder, marker), "");
      }
      const other = join(root, "consent", "other");
      writeFileSync(other, "keep");
      expect(helperApprovalStatus(root)).toEqual({ hasApprovals: true });
      expect(resetHelperApprovals(root)).toEqual({ hasApprovals: false, outcome: "reset" });
      expect(existsSync(join(root, "consent", marker))).toBe(false);
      expect(existsSync(join(root, "denied", marker))).toBe(true);
      expect(existsSync(join(root, "sessions", marker))).toBe(true);
      expect(existsSync(other)).toBe(true);
      expect(resetHelperApprovals(root)).toEqual({ hasApprovals: false, outcome: "reset" });
    } finally {
      rmSync(root, { force: true, recursive: true });
    }
  });

  it("reports failure when the consent path cannot be read as a directory", () => {
    const root = mkdtempSync(join(tmpdir(), "helper-reset-"));
    try {
      writeFileSync(join(root, "consent"), "invalid");
      expect(helperApprovalStatus(root)).toEqual({ hasApprovals: false, outcome: "readFailed" });
      expect(resetHelperApprovals(root)).toEqual({ hasApprovals: true, outcome: "resetFailed" });
    } finally {
      rmSync(root, { force: true, recursive: true });
    }
  });
});
