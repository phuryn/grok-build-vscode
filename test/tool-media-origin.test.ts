import { describe, expect, it, vi } from "vitest";
import { AcpClient } from "../src/acp";
import type { MediaRef } from "../src/acp-dispatch";
import { ClaudeBackend } from "../src/claude-backend";
import { CodexBackend } from "../src/codex-backend";
import { GrokSidebar } from "../src/sidebar";
import { Session } from "../src/session";

const pixels = { type: "image", mimeType: "image/png", data: "AAAA" };

function capture(provider: "claude" | "grok" | "codex") {
  const backend = provider === "claude" ? new ClaudeBackend() : provider === "codex" ? new CodexBackend() : undefined;
  const client = new AcpClient({ cliPath: "unused", cwd: "/workspace", backend, log() {} });
  const session = new Session();
  const emit = vi.fn();
  const sidebar = Object.assign(Object.create(GrokSidebar.prototype), { emit });
  const media: MediaRef[] = [];
  client.on("mediaContent", (ref: MediaRef) => {
    media.push(ref);
    void sidebar.postGeneratedMedia(ref, session, session.gen);
  });
  return { media, emit, update(frame: object) { (client as any).routeUpdate(frame, undefined); } };
}

describe("media origin at the host", () => {
  it.each(["claude", "grok", "codex"] as const)("forwards %s tool images with their call id and message images without one", provider => {
    const h = capture(provider);
    h.update({ sessionUpdate: "tool_call_update", toolCallId: "read-screenshot", title: "Read image", content: [{ type: "content", content: pixels }] });
    h.update({ sessionUpdate: "agent_message_chunk", content: pixels });
    const original = { type: "media", media: "image", src: "data:image/png;base64,AAAA" };
    expect(h.emit.mock.calls.map(([, frame]) => frame)).toEqual([
      { ...original, toolCallId: "read-screenshot" }, original,
    ]);
  });

  it.each([
    ["grok", "Imagine: A garden", "fetch"],
    ["grok", "Imagine-video: A garden", "fetch"],
    ["codex", "Image generation", "other"],
  ] as const)("classifies %s %s even on a later update with only pixels", (provider, title, kind) => {
    const h = capture(provider);
    h.update({ sessionUpdate: "tool_call", toolCallId: "generate", title, kind });
    h.update({ sessionUpdate: "tool_call_update", toolCallId: "generate", status: "completed", content: [pixels] });
    expect(h.media).toEqual([{ media: "image", kind: "data", mimeType: "image/png", data: "AAAA" }]);
  });
});
