import { ENV_NAME, MAX_ENV_VALUE_LENGTH } from "./env-file-request";

export const DEFAULT_SECRET_FILE = ".env.local";
export const SECRET_REASON_MAX = 240;
export const TEMP_SECRET_NAME = /^TEMP_KEY_([1-9]\d{0,8})$/;
const id = (value: unknown): value is string => typeof value === "string" && /^[\w.-]{1,200}$/.test(value);

/** Match a relative environment file, excluding sample files and internal temp files. */
export function isSecretEnvPath(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 512) return false;
  const parts = value.split("/");
  const name = parts.at(-1)!;
  return /^\.env(?:\.[\w-]+)*$/i.test(name)
    && !/\.(?:example|sample|template|dist|defaults?|tmp)(?:\.|$)/i.test(name)
    && !/^\.env\.afk-/i.test(name)
    && parts.every(part => /^[\p{L}\p{N}_. -]+$/u.test(part) && !/[. ]$/.test(part)
      && !/^(?:\.git|node_modules)$/i.test(part));
}

export interface SecretAsk {
  name: string;
  file: string;
  reason: string;
}

export function parseSecretAsk(raw: unknown): SecretAsk | undefined {
  if (!raw || typeof raw !== "object") return;
  const { name, file = DEFAULT_SECRET_FILE, reason } = raw as Record<string, unknown>;
  if (typeof name !== "string" || !ENV_NAME.test(name) || !isSecretEnvPath(file) ||
      typeof reason !== "string" || !reason.trim() || reason.length > SECRET_REASON_MAX ||
      /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(reason)) return;
  return { name, file, reason: reason.trim() };
}

export type SecretViewMessage = { type: "secretViewReady" } | ({
  type: "chatSecretAction";
  sessionId: string;
  requestId: string;
} & (
  | { action: "files"; file?: string }
  | { action: "decline"; cardId: string }
  | { action: "save"; cardId?: string; file: string; name: string; value: string; revision?: string; acceptGit?: boolean; autoName?: true }
));

export function parseChatSecretAction(raw: Record<string, unknown>): SecretViewMessage | null {
  if (raw.type === "secretViewReady") return { type: "secretViewReady" };
  const { requestId, sessionId, action, cardId, file, name, value, revision, acceptGit, autoName } = raw;
  if (!id(requestId) || typeof sessionId !== "string" || !sessionId || sessionId.length > 512) return null;
  const base = { type: "chatSecretAction" as const, requestId, sessionId };
  if (action === "files" && (file === undefined || isSecretEnvPath(file))) return { ...base, action, file };
  if (action === "decline" && id(cardId)) return { ...base, action, cardId };
  if (action !== "save" || (cardId !== undefined && !id(cardId)) || !isSecretEnvPath(file) ||
      typeof name !== "string" || !ENV_NAME.test(name) || typeof value !== "string" ||
      !value || value.length > MAX_ENV_VALUE_LENGTH || (revision !== undefined &&
        (typeof revision !== "string" || !/^[a-f0-9]{64}$/.test(revision))) ||
      (acceptGit !== undefined && typeof acceptGit !== "boolean") ||
      (autoName !== undefined && (autoName !== true || cardId !== undefined || revision !== undefined || !TEMP_SECRET_NAME.test(name)))) return null;
  return { ...base, action, cardId, file, name, value, revision, acceptGit, ...(autoName && { autoName }) };
}

export type SecretOutcome = {
  id: string;
  name: string;
  file: string;
  status: "saved" | "declined";
};

export type SecretCard = SecretOutcome | (SecretAsk & { id: string; status: "open"; files: string[] });
export interface SecretConversation {
  sessionId: string;
  cards: Map<string, SecretCard & { turn: number }>;
  answers: SecretOutcome[];
}

/** This is a host-authored turn, analogous to the helper's final report. */
export function secretOutcomePrompt(outcome: SecretOutcome): string {
  const context = outcome.status === "saved"
    ? `The person saved ${outcome.name} in ${outcome.file}. Read it by name when needed. Never print the value or copy it elsewhere.`
    : `The person chose not to give ${outcome.name}. Continue without it or say what remains undone.`;
  return `<afk-secret-result id="${outcome.id}" name="${outcome.name}" file="${outcome.file}" status="${outcome.status}"/>\n${context}`;
}
