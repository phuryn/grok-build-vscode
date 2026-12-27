import * as fs from "node:fs";
import * as path from "node:path";

export interface HelperApprovalStatus {
  hasApprovals: boolean;
  outcome?: "reset" | "resetFailed" | "readFailed";
}

function consentMarkers(root: string): string[] {
  const directory = path.join(root, "consent");
  try {
    if (!fs.lstatSync(directory).isDirectory()) throw new Error("Expected a consent directory");
    return fs.readdirSync(directory, { withFileTypes: true })
      .filter(entry => entry.isFile() && /^[a-f0-9]{64}$/.test(entry.name))
      .map(entry => path.join(directory, entry.name));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

export function helperApprovalStatus(root: string): HelperApprovalStatus {
  try {
    return { hasApprovals: consentMarkers(root).length > 0 };
  } catch {
    return { hasApprovals: false, outcome: "readFailed" };
  }
}

export function resetHelperApprovals(root: string): HelperApprovalStatus {
  try {
    for (const file of consentMarkers(root)) fs.rmSync(file, { force: true });
    const remaining = helperApprovalStatus(root);
    if (remaining.outcome || remaining.hasApprovals) return { ...remaining, outcome: "resetFailed" };
    return { hasApprovals: false, outcome: "reset" };
  } catch {
    return { hasApprovals: true, outcome: "resetFailed" };
  }
}
