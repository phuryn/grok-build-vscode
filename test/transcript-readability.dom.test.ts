import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { normalizeClaudeUpdate } from "../src/claude-backend";
import { routeSessionUpdate } from "../src/acp-dispatch";
// @ts-expect-error The same untyped helper is used by the webview.
import { exportSessionMarkdown, TOOL_LABEL_MAX } from "../media/webview-helpers.js";
import { bootWebview, click, dispatch } from "./webview-harness";

const shellFrames = readFileSync(new URL("./fixtures/shell-purpose-frames.jsonl", import.meta.url), "utf8")
  .trim().split("\n").map(line => JSON.parse(line));
const cases = [
  ["claude", "List files in the current folder", "Get-ChildItem"],
  ["grok", "Wait briefly and print a marker", "Start-Sleep 2; echo done"],
  ["muse", "List files in current folder", "Get-ChildItem"],
  ["deepseek", "Print the current date", "Get-Date"],
  ["agy", "Print current date", "Get-Date"],
  ["codex", "git status --short", "git status --short"],
];

describe("command purpose in the transcript", () => {
  it.each(cases)("names the running %s command in the group header", (provider, purpose, shellCommand) => {
    const h = bootWebview({ remote: true });
    for (const { call } of shellFrames.filter(frame => frame.provider === provider && frame.call.status !== "completed")) {
      const routed = routeSessionUpdate(provider === "claude" ? normalizeClaudeUpdate(call).update : call);
      if (routed?.event !== "toolCall" && routed?.event !== "toolCallUpdate") throw new Error("Expected tool frame");
      dispatch(h.window, { type: routed.event, call: routed.payload });
    }
    const group = h.doc.querySelector(".tool-group.in-progress")!;
    const header = group.querySelector(".tool-group-header")!;
    const expected = provider === "codex" ? shellCommand : purpose;
    expect(group.querySelector(".tool-group-label")?.textContent).toBe(expected);
    click(h.window, header);
    expect(group.classList.contains("expanded")).toBe(true);
    expect(group.querySelector(".tool-group-label")?.textContent).toBe(expected);
    expect(group.querySelector(".tool-item-label")?.textContent).toBe(purpose);
    h.window.close();
  });

  it("keeps the newest active command in the header through other command updates", () => {
    const h = bootWebview();
    const command = (id: string, description?: string) => dispatch(h.window, { type: "toolCall", call: {
      toolCallId: id, title: "Bash", kind: "execute", status: "in_progress", rawInput: { command: "echo test", description },
    } });
    const label = () => h.doc.querySelector(".tool-group-label")?.textContent;
    command("first", "Read the release procedure");
    const long = "List the headings " + "from the testing documentation ".repeat(12) + "before release";
    command("second", long);
    expect(label()).toHaveLength(TOOL_LABEL_MAX);
    expect(label()).toBe(h.doc.querySelectorAll(".tool-item-label")[1].textContent);
    dispatch(h.window, { type: "toolCallUpdate", call: { toolCallId: "first", status: "in_progress" } });
    expect(label()).toHaveLength(TOOL_LABEL_MAX);
    dispatch(h.window, { type: "toolCallUpdate", call: { toolCallId: "second", status: "completed" } });
    expect(label()).toBe("Read the release procedure");
    command("third");
    expect(label()).toBe("echo test");
    h.window.close();
  });

  it("keeps the previous name while a new command has not named itself", () => {
    const h = bootWebview();
    const label = () => h.doc.querySelector(".tool-group-label")?.textContent;
    const seen: string[] = [];
    const record = () => { const text = label(); if (text && seen.at(-1) !== text) seen.push(text); };
    dispatch(h.window, { type: "toolCall", call: { toolCallId: "first", title: "Bash", kind: "execute", status: "in_progress",
      rawInput: { command: "cat CLAUDE.md", description: "Read the release procedure" } } });
    record();
    dispatch(h.window, { type: "toolCallUpdate", call: { toolCallId: "first", status: "completed" } });
    record();
    // Claude's next command arrives with an empty input, then names itself.
    dispatch(h.window, { type: "toolCall", call: { toolCallId: "second", title: "Bash", kind: "execute", status: "pending", rawInput: {} } });
    record();
    dispatch(h.window, { type: "toolCallUpdate", call: { toolCallId: "second", status: "in_progress",
      rawInput: { command: "rg '^#' TESTS.md", description: "List headings of the testing docs" } } });
    record();
    expect(seen).toEqual(["Read the release procedure", "List headings of the testing docs"]);
    h.window.close();
  });

  it("shows an undescribed command in the step, with whitespace collapsed and both ends visible", () => {
    const h = bootWebview({ remote: true });
    const command = "npm   run\n" + "build-for-release-".repeat(5) + " -- --watch";
    dispatch(h.window, { type: "toolCall", call: { toolCallId: "cmd", kind: "execute", title: command,
      status: "in_progress", rawInput: { command } } });
    const group = h.doc.querySelector(".tool-group")!;
    click(h.window, group.querySelector(".tool-group-header")!);
    const label = group.querySelector<HTMLElement>(".tool-item-label")!;
    expect(label.textContent).toBe(group.querySelector(".tool-group-label")?.textContent);
    expect(label.textContent).toHaveLength(TOOL_LABEL_MAX);
    expect(label.textContent).toMatch(/^npm run .*….* -- --watch$/);
    expect(label.title).toBe(command.replace(/\s+/g, " "));
    dispatch(h.window, { type: "toolCallUpdate", call: { toolCallId: "cmd", status: "completed", rawOutput: "Done" } });
    dispatch(h.window, { type: "messageChunk", text: "Done" });
    const row = h.doc.querySelector<HTMLElement>(".tool-flat")!;
    expect(row.querySelector(".tool-label")?.textContent).toBe(label.textContent);
    click(h.window, row);
    expect(row.querySelector(".tool-cmd")?.textContent).toBe(command);
    h.window.close();
  });

  it("uses a late background purpose in both the running header and the row", () => {
    const h = bootWebview();
    dispatch(h.window, { type: "toolCall", call: { toolCallId: "background", kind: "execute", title: "Run command",
      status: "in_progress", rawInput: { command: "npm run dev" } } });
    const header = () => h.doc.querySelector(".tool-group-running-title")?.textContent;
    expect(header()).toBe("npm run dev");
    dispatch(h.window, { type: "backgroundCommands", commands: [{ toolCallId: "background", status: "running",
      elapsedMs: 1000, purpose: "Keep the development server running" }] });
    expect(header()).toBe("Keep the development server running");
    expect(h.doc.querySelector(".tool-item-label")?.textContent).toBe(header());
    h.window.close();
  });

  it("shows the command on a Claude approval whose title is its purpose", () => {
    const h = bootWebview({ remote: true });
    const command = "Get-ChildItem -LiteralPath 'C:/workspace'";
    const description = "List the project files";
    dispatch(h.window, { type: "permissionRequest", req: {
      id: 1,
      toolCall: { toolCallId: "claude-approval", title: description, name: "PowerShell", kind: "other", rawInput: { command, description } },
      options: [{ optionId: "approve", kind: "allow_once", name: "Allow once" }],
    } });
    expect(h.doc.querySelector(".permission .card-title")?.textContent).toBe(command);
  });

  it.each(cases)("renders %s through updates, with the full command in details and in export", (provider, label, command) => {
    const h = bootWebview();
    const frames = shellFrames.filter(frame => frame.provider === provider).map(({ call }) => {
      const update = provider === "claude" ? normalizeClaudeUpdate(call).update : call;
      const routed = routeSessionUpdate(update);
      if (routed?.event !== "toolCall" && routed?.event !== "toolCallUpdate") throw new Error("Expected tool frame");
      return { type: routed.event, call: routed.payload };
    });
    for (const [index, frame] of frames.entries()) {
      dispatch(h.window, frame);
      if (provider === "grok" || index === frames.length - 1) {
        expect(h.doc.querySelector(".tool-item-label")?.textContent, `frame ${index + 1}`).toBe(label);
      }
    }
    dispatch(h.window, { type: "messageChunk", text: "Done" });
    const row = h.doc.querySelector<HTMLElement>(".tool-flat")!;
    expect(row.querySelector(".tool-label")?.textContent).toBe(label);
    click(h.window, row);
    expect(row.querySelector<HTMLElement>(".tool-item-details")?.hidden).toBe(false);
    expect(row.querySelector(".tool-cmd")?.textContent).toBe(command);
    const md = exportSessionMarkdown([{ type: "historyBatch", messages: frames }]);
    expect(md).toContain(provider === "codex" ? "- Run `git status`" : `- ${label}`);
    expect(md).toContain(`\n${command}\n`);
  });

  it("keeps the replayed group summary, non-shell titles, and literal text in a capped label", () => {
    const h = bootWebview({ remote: true });
    const purpose = `<img src=x onerror=alert(1)> ${"a".repeat(150)}`;
    const claude = shellFrames.filter(frame => frame.provider === "claude").map(({ call }) => ({
      type: call.sessionUpdate === "tool_call" ? "toolCall" : "toolCallUpdate",
      call,
    }));
    dispatch(h.window, { type: "historyReplay", active: true });
    dispatch(h.window, { type: "historyBatch", messages: [
      ...claude,
      { type: "toolCall", call: { toolCallId: "read", kind: "read", title: "Read", rawInput: { path: "/workspace/a.txt", description: "Read something else" } } },
      { type: "toolCall", call: { toolCallId: "long", kind: "execute", title: "Run pwd", rawInput: { command: "pwd", description: purpose } } },
      { type: "messageChunk", text: "Done" },
    ] });
    dispatch(h.window, { type: "historyReplay", active: false });
    const group = h.doc.querySelector(".tool-group")!;
    expect(group.querySelector(".tool-group-label")?.textContent).toBe("Explored 1 item, ran 2 commands");
    click(h.window, group.querySelector(".tool-group-header")!);
    const labels = group.querySelectorAll<HTMLElement>(".tool-item-label");
    expect(labels[0].textContent).toBe("List files in the current folder");
    expect(labels[1].textContent).toBe("Read a.txt");
    expect(labels[2].textContent).toHaveLength(TOOL_LABEL_MAX);
    expect(labels[2].title).toBe(purpose);
    expect(labels[2].querySelector("img")).toBeNull();
    expect(exportSessionMarkdown([{ type: "toolCall", call: { kind: "execute", rawInput: { command: "pwd", description: "Print <x> and [y]" } } }]))
      .toContain("- Print \\<x\\> and \\[y\\]");
  });
});

const image = (id: string, suffix: string, extra: Record<string, unknown> = {}) => ({
  type: "media", media: "image", toolCallId: id, src: `data:image/png;base64,${suffix}`, ...extra,
});
const read = (id: string) => ({
  type: "toolCall", call: { toolCallId: id, kind: "read", title: "Read", rawInput: { path: `/workspace/${id}.png` } },
});

describe("tool image strips", () => {
  it("keeps a strip in the producing group across live late frames and history replay", () => {
    for (const replay of [false, true]) {
      const h = bootWebview({ remote: replay });
      const first = image("one", "AAAA");
      const frames = [read("one"), first, first, read("two"), image("two", "AAAB"),
        { type: "messageChunk", text: "Compared both screenshots." },
        read("three"), image("one", "AAAC"),
        { type: "messageChunk", text: "Read the third screenshot." }, image("three", "AAAD")];
      if (replay) {
        dispatch(h.window, { type: "historyReplay", active: true });
        dispatch(h.window, { type: "historyBatch", messages: frames });
        dispatch(h.window, { type: "historyReplay", active: false });
      } else for (const frame of frames) dispatch(h.window, frame);
      const group = h.doc.querySelector(".tool-group")!;
      expect(group.querySelector(".tool-group-label")?.textContent).toBe("Explored 2 items");
      expect(group.querySelectorAll(".tool-item")).toHaveLength(2);
      expect(group.querySelectorAll(":scope > .tool-image-strip button")).toHaveLength(3);
      expect(h.doc.querySelectorAll(".tool-flat > .tool-image-strip button")).toHaveLength(1);
      expect(h.doc.querySelector(".generated-image")).toBeNull();
    }
  });

  it("keeps generated and agent-message images between separate tool groups", () => {
    const h = bootWebview();
    for (const [index, title] of ["Imagine: a garden", "Image generation", "Assistant image"].entries()) {
      dispatch(h.window, { type: "toolCall", call: { toolCallId: `gen-${index}`, kind: "other", title } });
      dispatch(h.window, { type: "media", media: "image", src: "data:image/png;base64,AAAA" });
    }
    const steps = h.doc.querySelectorAll("#messages > .tool-flat, #messages > .generated-image");
    expect([...steps].map(el => el.classList.contains("generated-image"))).toEqual([false, true, false, true, false, true]);
  });

  it("opens a path in the editor and uses the viewer for pathless images", () => {
    const h = bootWebview();
    dispatch(h.window, read("one"));
    dispatch(h.window, image("one", "AAAA", { path: "/workspace/one.png" }));
    dispatch(h.window, image("one", "AAAB"));
    const tiles = h.doc.querySelectorAll(".tool-image-tile");
    click(h.window, tiles[0]);
    expect(h.posted).toContainEqual({ type: "openFile", path: "/workspace/one.png" });
    expect(h.doc.querySelector(".image-preview-overlay")).toBeNull();
    click(h.window, tiles[1]);
    expect(h.doc.querySelector(".image-preview-overlay img")?.getAttribute("src")).toContain("AAAB");
  });

  it.each([false, true])("navigates the strip and ignores a late full-image response (remote=%s)", remote => {
    const h = bootWebview({ remote });
    dispatch(h.window, read("one"));
    dispatch(h.window, image("one", "AAAA", { fullId: "first" }));
    dispatch(h.window, image("one", "AAAB", { fullId: "second" }));
    click(h.window, h.doc.querySelector(".tool-image-tile")!);
    const overlay = h.doc.querySelector<HTMLElement>(".image-preview-overlay")!;
    const img = overlay.querySelector("img")!;
    const prev = overlay.querySelector<HTMLButtonElement>(".image-preview-previous")!;
    const next = overlay.querySelector<HTMLButtonElement>(".image-preview-next")!;
    const key = (key: string) => h.doc.dispatchEvent(new h.window.KeyboardEvent("keydown", { key, bubbles: true }));
    expect(prev.disabled).toBe(true);
    if (remote) click(h.window, next);
    else key("ArrowRight");
    expect(next.disabled).toBe(true);
    expect(img.getAttribute("src")).toContain("AAAB");
    if (remote) {
      expect(h.posted.filter(msg => msg.type === "requestImageFull")).toEqual([
        { type: "requestImageFull", fullId: "first" }, { type: "requestImageFull", fullId: "second" },
      ]);
      dispatch(h.window, { type: "imageFull", fullId: "first", src: "data:image/png;base64,LATE" });
      expect(img.getAttribute("src")).toContain("AAAB");
      dispatch(h.window, { type: "imageFull", fullId: "second", src: "data:image/png;base64,FULL" });
      expect(img.getAttribute("src")).toContain("FULL");
      click(h.window, prev);
    } else key("ArrowLeft");
    expect(img.getAttribute("src")).toContain("AAAA");
    key("Escape");
    expect(overlay.hidden).toBe(true);
  });
});
