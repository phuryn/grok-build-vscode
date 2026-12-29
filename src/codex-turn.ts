import { open } from "node:fs/promises";
import { codexRolloutPaths } from "./automated-sessions";
import { resolveCodexHome } from "./codex-cli-locator";
import { HIDDEN_EFFORTS } from "./mode-prefs";

// Codex thread IDs are UUIDv7. The creation day (with the locator's timezone
// slack) works on a cold launch even for chats outside Recent's time horizon.
function rolloutFor(id: string): string | undefined {
  const stamp = /^([\da-f]{8})-([\da-f]{4})-7[\da-f]{3}-[\da-f]{4}-[\da-f]{12}$/i.exec(id);
  if (!stamp) return;
  return codexRolloutPaths(resolveCodexHome(), new Set([id]), parseInt(stamp[1] + stamp[2], 16), 0).get(id);
}

// A resume can append thread_settings_applied with the config defaults.
// Only turn_context tells us what ran. Usually one read suffices, but a
// long tool result (including a single huge JSON line) can follow the turn.
export async function lastCodexTurn(id: string, knownPath?: string) {
  const chunk = 128 * 1024;
  const limit = 64 * 1024 * 1024;
  try {
    const file = knownPath ?? rolloutFor(id);
    if (!file) return;
    const fd = await open(file, "r");
    try {
      const { size } = await fd.stat();
      const start = Math.max(0, size - limit);
      const fragments: Buffer[] = [];
      for (let end = size; end > start;) {
        const length = Math.min(chunk, end - start);
        end -= length;
        const buf = Buffer.alloc(length);
        if ((await fd.read(buf, 0, length, end)).bytesRead !== length) return;
        // Join only complete JSONL records, including split UTF-8 characters.
        for (let stop = length; stop > 0;) {
          const from = buf.lastIndexOf(10, stop - 1) + 1;
          const part = buf.subarray(from, stop);
          if (!from && end > 0) {
            fragments.push(part);
            break;
          }
          stop = from - 1;
          const line = fragments.length ? Buffer.concat([part, ...fragments.reverse()]) : part;
          fragments.length = 0;
          if (!line.includes('"turn_context"')) continue;
          let row;
          try { row = JSON.parse(line.toString("utf8")); } catch { continue; }
          if (row?.type !== "turn_context") continue;
          const { model, effort } = row.payload ?? {};
          if (typeof model !== "string" || !model.trim()) return;
          return { modelId: model, effort: typeof effort === "string" && !HIDDEN_EFFORTS.has(effort) ? effort : undefined };
        }
      }
    } finally { await fd.close(); }
  } catch { /* Missing or unreadable history leaves the adapter in charge. */ }
}
