export interface EnvEntry {
  id: number;
  name: string;
  empty: boolean;
}

export interface EnvListing {
  entries: EnvEntry[];
  revision: string;
  editable: boolean;
}

export type EnvChange =
  | { action: "replace"; id: number; value: string }
  | { action: "add"; name: string; value: string }
  | { action: "rename"; id: number; name: string }
  | { action: "remove"; id: number };

export type EnvEntryRequest = { relPath: string; revision: string } & (EnvChange | { action: "reveal"; id: number });

export const MAX_ENV_VALUE_LENGTH = 64 * 1024;
export const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,255}$/;

export function envActionUsesValue(action: EnvEntryRequest["action"]): boolean {
  return action === "add" || action === "replace";
}

export function parseEnvEntryRequest(raw: unknown): EnvEntryRequest | null {
  if (!raw || typeof raw !== "object") return null;
  const { relPath, revision, action, id, name, value } = raw as Record<string, unknown>;
  if (typeof relPath !== "string" || !relPath || relPath.length > 4096 || relPath.includes("\0") ||
      typeof revision !== "string" || !/^[a-f0-9]{64}$/.test(revision)) return null;
  const base = { relPath, revision };
  const validId = typeof id === "number" && Number.isSafeInteger(id) && id >= 0;
  const validName = typeof name === "string" && ENV_NAME.test(name);
  const validValue = typeof value === "string" && value.length <= MAX_ENV_VALUE_LENGTH;
  switch (action) {
    case "reveal":
    case "remove": return validId ? { ...base, action, id } : null;
    case "replace": return validId && validValue ? { ...base, action, id, value } : null;
    case "add": return validName && validValue ? { ...base, action, name, value } : null;
    case "rename": return validId && validName ? { ...base, action, id, name } : null;
    default: return null;
  }
}
