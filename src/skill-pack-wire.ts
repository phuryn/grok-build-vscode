import type { AcpProvider } from "./acp-backend";

export interface SkillPackFailure {
  provider?: AcpProvider;
  reason: "existing" | "plugin" | "unavailable" | "location" | "write";
}

/** Receiving this state also advertises support for setSkillPacks. */
export interface SkillPackStatus {
  packs: { id: string; count: number }[];
  selected: string[];
  failures: SkillPackFailure[];
  available: boolean;
  busy?: "adding" | "removing";
}

export function parseSkillPackSelection(value: unknown): string[] | undefined {
  return Array.isArray(value) && value.length <= 32
    && value.every(id => typeof id === "string" && id.length <= 80) ? value : undefined;
}
