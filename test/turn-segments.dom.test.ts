import { afterEach, describe, expect, it } from "vitest";
import { bootWebview, dispatch, type Harness, type Posted } from './webview-harness';

const open: Harness[] = [];
afterEach(() => {
  for (const h of open.splice(0)) h.window.close();
});

function chat(surface: string) {
  const h = bootWebview({
    remote: surface === "phone", vscode: surface === "vscode",
    beforeScripts: w => {
      if (surface === "phone") w.localStorage.setItem("grok.remote.expandDiffCard", "true");
    },
  });
  open.push(h);
  const emit = (msg: Posted) => dispatch(h.window, msg);
  emit({ type: "appPurpose", value: "coding" });
  if (surface !== "phone") emit({ type: "expandDiffCard", value: true });
  const history = (active: boolean) => emit({ type: "historyReplay", active });
  const edit = (id: string, name: string) => {
    emit({ type: "toolCall", call: { toolCallId: id, kind: "edit", title: "Edit " + name } });
    emit({
      type: "toolCallUpdate", call: {
        toolCallId: id, status: "completed", content: [
          { type: "diff", path: name, oldText: "old", newText: "new" },
        ]
      }
    });
  };
  const titles = () => [...h.doc.querySelectorAll(".turn-diff-summary-title")].map(el => el.textContent);
  const fileNames = () => [...h.doc.querySelectorAll(".turn-diff-file-path")].map(el => el.getAttribute("title")).sort();
  const prompt = () => {
    emit({ type: "userMessage", text: "Look through the notes" });
    emit({ type: "agentStart" });
  };
  return { emit, edit, history, titles, fileNames, prompt, doc: h.doc, posted: h.posted };
}

describe.each(["vscode", "desktop", "phone"])("Turn chronology on %s", surface => {
  it.each([false, true])("batches consecutive tools below a correction (pending above=%s)", pending => {
    const { emit, prompt, doc } = chat(surface);
    const start = (id: string) => emit({ type: "toolCall", call: {
      kind: "read", title: "Read " + id, toolCallId: id, status: "in_progress",
    } });
    const finish = (id: string) => emit({ type: "toolCallUpdate", call: { toolCallId: id, status: "completed" } });
    prompt();
    if (pending) start("before");
    emit({ type: "userMessage", text: "Check more files", steer: true });
    start("one");
    finish("one");
    start("two");
    const group = doc.querySelector(".user[data-steer] ~ .tool-group.in-progress");
    expect(group?.querySelectorAll(".tool-item")).toHaveLength(2);
    if (pending) finish("before");
    expect(group?.isConnected).toBe(true);
    finish("two");
    emit({ type: "agentEnd" });
    expect(doc.querySelectorAll(".user[data-steer] ~ .tool-flat")).toHaveLength(0);
    expect(group?.querySelector(".tool-group-label")?.textContent).toContain("2");
  });

  it.each(["<system-reminder>Background task</system-reminder>", "[Plan cancelled]"])(
    "keeps replies on opposite sides of a hidden event separate on replay (%s)", text => {
      const { history, emit, doc, edit, titles } = chat(surface);
      history(true);
      emit({ type: "userMessageChunk", text: "Review", startsMessage: true });
      edit("a", "before.ts");
      emit({ type: "messageChunk", text: "Before" });
      emit({ type: "userMessageChunk", text, startsMessage: true });
      emit({ type: "messageChunk", text: "After" });
      edit("b", "after.ts");
      history(false);
      const replies = [...doc.querySelectorAll(".msg.agent > .body")].map(el => el.textContent);
      expect(replies).toEqual(["Before", "After"]);
      expect(doc.querySelectorAll(".msg.user")).toHaveLength(1);
      expect(titles()).toEqual(["Changed 2 files"]);
    });

  it("keeps running jobs on their own sides of the correction", () => {
    const { emit, prompt, doc } = chat(surface);
    const start = (id: string) => emit({
      type: "toolCall", call: {
        toolCallId: id, status: "in_progress",
        kind: "execute", title: "Run checks", rawInput: { variant: "Bash", command: "npm test", is_background: false }
      }
    });
    const finish = (id: string) => emit({ type: "toolCallUpdate", call: { toolCallId: id, status: "completed" } });
    // Both commands have the same title and command string. Inspect DOM order
    // and completion, without relying on what a flattened row looks like.
    const order = () => [...doc.querySelectorAll("#messages .tool-group,#messages .tool-flat,#messages .user[data-steer]")].map(el =>
      el.matches(".user") ? "correction" : el.matches(".in-progress") ? "running" : "done");
    prompt();
    start("left");
    expect(order()).toEqual(["running"]);
    emit({ type: "userMessage", text: "Check the examples too", steer: true });
    expect(order()).toEqual(["running", "correction"]);
    start("right");
    const before = order();
    finish("right");
    const secondDone = order();
    finish("left");
    const bothDone = order();
    expect.soft(before).toEqual(["running", "correction", "running"]);
    expect.soft(secondDone).toEqual(["running", "correction", "done"]);
    expect.soft(bothDone).toEqual(["done", "correction", "done"]);
    emit({ type: "agentEnd" });
    expect(order()).toEqual(["done", "correction", "done"]);
  });

  it("groups a split historical interjection before deciding where the turn ends", () => {
    const { history, emit, edit, titles, fileNames, doc } = chat(surface);
    history(true);
    emit({ type: "userMessageChunk", text: "Edit the notes", startsMessage: true });
    edit("a", "first.ts");
    emit({ type: "historyBatch", messages: [{ type: "userMessageChunk", text: "The user sent a message ", startsMessage: true }] });
    emit({ type: "userMessageChunk", text: "while you were working:\n<user_query>Also examples</user_query>" });
    edit("b", "second.ts");
    const interim = titles();
    emit({ type: "subagentUpdate", update: { sessionUpdate: "turn_completed" } });
    history(false);
    expect(doc.querySelectorAll(".user[data-steer]")).toHaveLength(1);
    expect(doc.getElementById("messages")!.textContent).toContain("Also examples");
    expect.soft(interim).toEqual([]);
    expect.soft(titles()).toEqual(["Changed 2 files"]);
    expect(fileNames()).toEqual(["first.ts", "second.ts"]);
  });

  it("survives nested replay of a still-busy turn until cancellation", () => {
    const { history, prompt, emit, edit, titles, fileNames } = chat(surface);
    history(true);
    history(true);
    prompt();
    edit("a", "first.ts");
    history(false);
    emit({ type: "setBusy", value: true, locked: false });
    history(false);
    const mid = titles();
    edit("b", "second.ts");
    emit({ type: "agentEnd", stopped: true });
    expect.soft(mid).toEqual([]);
    expect(titles()).toEqual(["Changed 2 files"]);
    expect(fileNames()).toEqual(["first.ts", "second.ts"]);
  });

  it("control — ordinary separate turns keep separate edits", () => {
    const { prompt, edit, emit, titles, fileNames } = chat(surface);
    for (const id of ["one", "two"]) {
      prompt();
      edit(id, id + ".ts");
      emit({ type: "agentEnd" });
    }
    expect(titles()).toEqual(["Changed 1 file", "Changed 1 file"]);
    expect(fileNames()).toEqual(["one.ts", "two.ts"]);
  });

  it("keeps a late first result and its file link in the completed turn", () => {
    const { emit, prompt, edit, doc, titles, posted } = chat(surface);
    prompt();
    emit({ type: "turnDiffBaseline", turnId: "earlier", cwd: "/repo" });
    emit({ type: "toolCall", call: { toolCallId: "slow", kind: "edit", title: "Edit slow.ts" } });
    emit({ type: "messageChunk", text: "First reply" });
    emit({ type: "agentEnd" });
    prompt();
    emit({ type: "turnDiffBaseline", turnId: "later", cwd: "/repo" });
    edit("fast", "fast.ts");
    const result = (newText: string) => emit({
      type: "toolCallUpdate", call: {
        toolCallId: "slow", status: "completed", content: [{ type: "diff", path: "slow.ts", oldText: "old", newText }],
      }
    });
    result("a");
    expect(titles()).toEqual(["Changed 1 file"]);
    const card = doc.querySelector(".turn-diff-summary")!;
    expect(card.nextElementSibling?.classList.contains("user")).toBe(true);
    emit({ type: "agentEnd" });
    result("a\nb");
    expect(titles()).toEqual(["Changed 1 file", "Changed 1 file"]);
    expect(doc.querySelector(".turn-diff-summary")).toBe(card);
    expect(card.querySelector(".diff-stat-add")?.textContent).toBe("+2");
    const files = [...doc.querySelectorAll<HTMLButtonElement>(".turn-diff-file")];
    expect(files.map(el => el.querySelector(".turn-diff-file-path")?.getAttribute("title"))).toEqual(["slow.ts", "fast.ts"]);
    files[0].click();
    expect(posted.at(-1)).toMatchObject({ type: "turnFileDiff", turnId: "earlier", path: "slow.ts" });
  });

  it.each([{ type: "agentError", text: "Stopped" }, { type: "exit", code: 1 }, { type: "userMessage", text: "Next" }])(
    "settles on $type even without agentEnd", terminal => {
      const { prompt, emit, edit, titles } = chat(surface);
      prompt();
      edit("e", "change.ts");
      emit({ type: "promptComplete" });
      expect(titles()).toEqual([]);
      emit(terminal);
      expect(titles()).toEqual(["Changed 1 file"]);
    });

  it("keeps the footer hidden across repeated corrections and attaches duration to the final segment", () => {
    const { emit, prompt, doc } = chat(surface);
    prompt();
    for (const name of ["first", "second"]) {
      emit({ type: "thoughtChunk", text: name + " thought" });
      emit({ type: "messageChunk", text: name + " reply" });
      emit({ type: "userMessage", text: name + " correction", steer: true });
      expect(doc.querySelector<HTMLElement>(".msg.agent .msg-actions")?.hidden).toBe(true);
    }
    emit({ type: "messageChunk", text: "final reply" });
    emit({ type: "agentEnd", durationMs: 4000 });
    const text = doc.getElementById("messages")!.textContent!;
    const order = ["first thought", "first reply", "first correction", "second thought", "second reply", "second correction", "final reply"]
      .map(str => text.indexOf(str));
    expect(order.every(n => n >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(doc.querySelectorAll(".msg.agent .msg-actions")).toHaveLength(1);
    expect(doc.querySelector(".msg.agent .msg-duration")?.textContent).toContain("4s");
  });
});
