import { mkdtemp, rm, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { lastCodexTurn } from "../src/codex-turn";

let dir: string, file: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "codex-turn-"));
  file = join(dir, "rollout-chat.jsonl");
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const turn = JSON.stringify({ type: "turn_context", payload: { model: "custom/模型", effort: "medium" } });

it.each([1, 128 * 1024 - 20, 128 * 1024, 600_000, 9 * 1024 * 1024])("finds the last turn across %i trailing bytes", async length => {
  await writeFile(file, [turn, "x".repeat(length), '{"type":"turn_context"', ""].join("\r\n"));
  expect(await lastCodexTurn("chat", file)).toEqual({ modelId: "custom/模型", effort: "medium" });
});

it("keeps the adapter's answer when the last turn is beyond the tail budget", async () => {
  await writeFile(file, turn + "\n");
  await truncate(file, 64 * 1024 * 1024 + 1024);
  expect(await lastCodexTurn("chat", file)).toBeUndefined();
});

it("ignores missing files, read errors and quoted or nested lookalikes", async () => {
  expect(await lastCodexTurn("chat", file)).toBeUndefined();
  expect(await lastCodexTurn("chat", dir)).toBeUndefined();
  await writeFile(file, JSON.stringify({ type: "response_item", payload: { text: turn, nested: JSON.parse(turn) } }));
  expect(await lastCodexTurn("chat", file)).toBeUndefined();
});
