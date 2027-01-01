// DOM-level test of the ask_user_question card — drives the REAL shipped
// media/chat.js inside a happy-dom window, dispatches the `questionRequest`
// message sidebar.ts posts, clicks the rendered options, and asserts on the
// postMessage payload that goes back to the host (which becomes grok's
// { outcome: "accepted", answers } reply — issue #12).
//
// Covers the webview logic a pure unit test can't:
//   - single question + single-select resolves on one click (no Submit needed)
//   - multi-select toggles + a Submit gated on having a selection
//   - multiple questions keep Submit disabled until every one is answered
//   - "Skip" posts questionCancel
import { describe, it, expect } from "vitest";
import { bootWebview, dispatch, click, type Posted } from "./webview-harness";

const SINGLE = {
  id: 3,
  questions: [{
    question: "Pick one?",
    options: [
      { label: "Option A", description: "first" },
      { label: "Option B", description: "second" },
    ],
    multiSelect: false,
  }],
};

describe("question card (real chat.js in a DOM)", () => {
  it("keeps a Claude enum choice that sounds like a custom answer selectable", () => {
    const { window, posted, doc } = bootWebview();
    dispatch(window, { type: "session", sessionId: "claude", provider: "claude", models: [] });
    dispatch(window, { type: "questionRequest", req: { id: 8, questions: [{
      key: "question_0", question: "Which layer?", multiSelect: true,
      options: [{ label: "API" }, { label: "None of the above" }],
    }] } });
    const [api, none, other] = doc.querySelectorAll(".question-option");
    click(window, api);
    click(window, none);
    expect(api.classList.contains("selected")).toBe(true);
    expect(none.classList.contains("selected")).toBe(true);
    expect((doc.querySelector(".question-other-input") as HTMLElement).hidden).toBe(true);
    expect(other.textContent).toBe("Other");
    click(window, doc.querySelector(".card-actions .primary")!);
    const answer = posted.find(msg => msg.type === "questionAnswer");
    expect(answer?.vibeAnswers).toEqual({ question_0: ["API", "None of the above"] });
  });
  it("replays one Claude card and keeps the accepted answer across a linked snapshot", () => {
    const { window, doc } = bootWebview({ remote: true });
    dispatch(window, { type: "session", sessionId: "claude", provider: "claude", models: [] });
    const tool = { toolCallId: "ask", kind: "other", title: "Pick one?", status: "pending",
      rawInput: { questions: SINGLE.questions }, _meta: { claudeCode: { toolName: "AskUserQuestion" } } };
    dispatch(window, { type: "historyReplay", active: true });
    dispatch(window, { type: "historyBatch", messages: [
      { type: "toolCall", call: tool },
      { type: "questionRequest", questionKey: "live", req: { ...SINGLE, toolCallId: "ask", sessionId: "claude" } },
      { type: "questionResolved", requestId: SINGLE.id, outcome: "accepted", answers: { "Pick one?": "Option B" } },
    ] });
    dispatch(window, { type: "historyReplay", active: false });
    expect(doc.querySelectorAll(".card.question")).toHaveLength(1);
    expect(doc.querySelector(".question-answer")?.textContent).toBe("✓ Option B");
    expect(doc.querySelector(".card.question .card-title")?.textContent).toBe("You answered");
  });

  // Opening a Grok chat from an alert replays the tool call and the open request.
  const grokAsk = () => {
    const h = bootWebview({ remote: true });
    dispatch(h.window, { type: "session", sessionId: "grok", provider: "grok", models: [] });
    const tool = { toolCallId: "ask", title: "ask_user_question", status: "pending", rawInput: { questions: SINGLE.questions } };
    const request = { type: "questionRequest", questionKey: "live", req: { ...SINGLE, toolCallId: "ask", sessionId: "grok" } };
    const accepted = { type: "questionResolved", requestId: SINGLE.id, outcome: "accepted" };
    const result = { type: "toolCallUpdate", call: { toolCallId: "ask", status: "completed", content: [{ type: "content",
      content: { type: "text", text: 'User has answered your questions: "Pick one?"="Option B". You can now continue.' } }] } };
    const replay = (...messages: unknown[]) => {
      dispatch(h.window, { type: "historyReplay", active: true });
      dispatch(h.window, { type: "historyBatch", messages: [{ type: "toolCall", call: tool }, ...messages] });
      dispatch(h.window, { type: "historyReplay", active: false });
    };
    const cards = () => [...h.doc.querySelectorAll(".card.question")].map((card) => [
      card.querySelector(".card-title")!.textContent, card.querySelector(".question-answer")?.textContent]);
    return { ...h, request, accepted, result, replay, cards };
  };

  it("replays an open Grok question as one card, and answering it keeps one", () => {
    const h = grokAsk();
    h.replay(h.request);
    expect(h.cards()).toEqual([["Grok is asking", undefined]]);
    click(h.window, h.doc.querySelectorAll(".question-option")[1]);
    dispatch(h.window, h.accepted);
    dispatch(h.window, h.result);
    expect(h.cards()).toEqual([["You answered", "✓ Option B"]]);
  });

  it("replays an answered Grok question as one card with its answer", () => {
    const h = grokAsk();
    h.replay(h.request, h.accepted, h.result);
    expect(h.cards()).toEqual([["You answered", "✓ Option B"]]);
  });

  it("shows an answer that happens to say declined to answer", () => {
    const h = grokAsk();
    h.replay(h.request, h.accepted, { type: "toolCallUpdate", call: { toolCallId: "ask", status: "completed", content: [{ type: "content",
      content: { type: "text", text: 'User has answered your questions: "Pick one?"="They declined to answer". You can now continue.' } }] } });
    expect(h.cards()).toEqual([["You answered", "✓ They declined to answer"]]);
  });

  const declined = { type: "toolCallUpdate", call: { toolCallId: "ask", status: "completed", content: [{ type: "content",
    content: { type: "text", text: "User declined to answer the questions. Continue with the task" } }] } };

  it("replays a skipped Grok question as one skipped card", () => {
    const h = grokAsk();
    h.replay(h.request, h.accepted, declined);
    expect(h.cards()).toEqual([["Skipped", undefined]]);
  });

  it("reopens a skipped Grok question from its tool call alone as skipped", () => {
    const h = grokAsk();
    h.replay(declined);
    expect(h.cards()).toEqual([["Skipped", undefined]]);
  });

  it.each([["before", true], ["after", false]])("keeps a typed answer when Grok times out, result %s the closure", (_, first) => {
    const h = grokAsk();
    h.replay(h.request);
    const options = h.doc.querySelectorAll(".question-option");
    click(h.window, options[options.length - 1]);
    const field = h.doc.querySelector(".card.question textarea") as HTMLTextAreaElement;
    field.value = "my typed answer";
    field.dispatchEvent(new h.window.Event("input", { bubbles: true }));
    const closed = { type: "questionResolved", requestId: SINGLE.id, outcome: "closed" };
    for (const msg of first ? [declined, closed] : [closed, declined]) dispatch(h.window, msg);
    click(h.window, h.doc.querySelector(".question-recover")!);
    expect((h.doc.querySelector("#input") as HTMLTextAreaElement).value).toContain("my typed answer");
  });

  it("replays a skipped Vibe question as one skipped card", () => {
    const { window, doc } = bootWebview({ remote: true });
    dispatch(window, { type: "providerState", providers: [{ id: "vibe", connected: true }] });
    dispatch(window, { type: "session", sessionId: "vibe", provider: "vibe", currentModelId: "m", models: [{ modelId: "m", name: "M", provider: "vibe" }] });
    const call = { toolCallId: "ask", title: "Ask", rawInput: { questions: SINGLE.questions }, _meta: { effect_kind: "user_question" } };
    dispatch(window, { type: "historyReplay", active: true });
    dispatch(window, { type: "historyBatch", messages: [
      { type: "toolCall", call },
      { type: "questionRequest", questionKey: "live", req: { ...SINGLE, toolCallId: "ask", sessionId: "vibe" } },
      { type: "questionResolved", requestId: SINGLE.id, outcome: "accepted" },
      { type: "toolCallUpdate", call: { ...call, status: "completed", rawOutput: { answers: [], cancelled: true } } },
    ] });
    dispatch(window, { type: "historyReplay", active: false });
    expect([...doc.querySelectorAll(".card.question .card-title")].map((el) => el.textContent)).toEqual(["Skipped"]);
  });

  it("renders the question text and its options", () => {
    const { window, doc } = bootWebview();
    dispatch(window, { type: "questionRequest", req: SINGLE });

    const card = doc.querySelector(".card.question");
    expect(card).not.toBeNull();
    expect(card!.querySelector(".question-text")!.textContent).toBe("Pick one?");
    const labels = [...card!.querySelectorAll(".question-option .question-option-label")].map((b) => b.textContent);
    expect(labels).toEqual(["Option A", "Option B", "Other"]);
    expect(card!.querySelector(".question-option-desc")!.textContent).toBe("first");
  });

  it("single-select with one question resolves on a single click and shows the chosen answer", () => {
    const { window, posted, doc } = bootWebview();
    dispatch(window, { type: "questionRequest", req: SINGLE });

    expect(doc.querySelector(".card.question .card-actions")?.hasAttribute("hidden")).toBe(true);
    expect(doc.querySelector(".card.question .question-other-input")?.hasAttribute("hidden")).toBe(true);
    const optB = [...doc.querySelectorAll(".card.question .question-option")]
      .find((b) => b.textContent!.includes("Option B")) as HTMLButtonElement;
    click(window, optB);

    expect(posted).toEqual([{
      type: "questionAnswer",
      requestId: 3,
      answers: { "Pick one?": "Option B" },
      annotations: {},
    }]);
    const card = doc.querySelector(".card.question")!;
    expect(card.classList.contains("resolved")).toBe(true);
    // Collapses to a clear answered state: heading flips, options gone, the
    // chosen label shown (the original gap — single-select gave no feedback).
    expect(card.querySelector(".card-title")!.textContent).toBe("Submitted");
    expect(card.querySelector(".question-text")!.textContent).toBe("Pick one?");
    expect(card.querySelector(".question-answer")!.textContent).toBe("✓ Option B");
    expect(card.querySelectorAll(".question-option")).toHaveLength(0);
    expect(card.querySelector(".question-skip")).toBeNull();
  });

  it("multi-select toggles options and gates Submit on having a selection", () => {
    const { window, posted, doc } = bootWebview();
    dispatch(window, {
      type: "questionRequest",
      req: { id: 4, questions: [{ question: "Which?", options: [{ label: "A" }, { label: "B" }, { label: "C" }], multiSelect: true }] },
    });

    const card = doc.querySelector(".card.question")!;
    const submit = [...card.querySelectorAll(".card-actions button")]
      .find((b) => b.textContent === "Submit") as HTMLButtonElement;
    expect(submit.parentElement?.hidden).toBe(false);
    expect(submit.disabled).toBe(true); // nothing chosen yet

    const opts = [...card.querySelectorAll(".question-option")] as HTMLButtonElement[];
    click(window, opts[0]); // A
    click(window, opts[2]); // C
    expect(opts[0].classList.contains("selected")).toBe(true);
    expect(submit.disabled).toBe(false);
    click(window, opts[0]); // toggle A back off
    expect(opts[0].classList.contains("selected")).toBe(false);

    click(window, submit);
    expect(posted).toEqual([{
      type: "questionAnswer",
      requestId: 4,
      answers: { "Which?": "C" },
      annotations: {},
    }]);
  });

  it("multiple questions keep Submit disabled until all are answered", () => {
    const { window, posted, doc } = bootWebview();
    dispatch(window, {
      type: "questionRequest",
      req: {
        id: 5,
        questions: [
          { question: "Q1", options: [{ label: "1a" }, { label: "1b" }] },
          { question: "Q2", options: [{ label: "2a" }, { label: "2b" }] },
        ],
      },
    });

    const card = doc.querySelector(".card.question")!;
    const blocks = [...card.querySelectorAll(".question-block")];
    const submit = [...card.querySelectorAll(".card-actions button")]
      .find((b) => b.textContent === "Submit") as HTMLButtonElement;

    click(window, blocks[0].querySelector(".question-option") as HTMLButtonElement); // Q1 → 1a
    expect(submit.disabled).toBe(true); // Q2 still unanswered
    click(window, blocks[1].querySelectorAll(".question-option")[1] as HTMLButtonElement); // Q2 → 2b
    expect(submit.disabled).toBe(false);

    click(window, submit);
    expect(posted[0]).toEqual({
      type: "questionAnswer",
      requestId: 5,
      answers: { Q1: "1a", Q2: "2b" },
      annotations: {},
    });
  });

  it("'Other' opens a text field and sends the typed answer instead of the literal label", () => {
    const { window, posted, doc } = bootWebview();
    dispatch(window, {
      type: "questionRequest",
      req: {
        id: 6,
        questions: [{
          question: "What should I do?",
          options: [{ label: "Proceed" }, { label: "Other", description: "Type a different instruction" }],
          multiSelect: false,
        }],
      },
    });

    const card = doc.querySelector(".card.question")!;
    expect([...card.querySelectorAll(".question-option .question-option-label")]
      .filter((label) => label.textContent?.trim().toLowerCase() === "other"))
      .toHaveLength(1);
    const other = [...card.querySelectorAll(".question-option")]
      .find((b) => b.textContent!.includes("Other")) as HTMLButtonElement;
    click(window, other);
    const custom = card.querySelector(".question-other-input") as HTMLInputElement;
    const submit = [...card.querySelectorAll(".card-actions button")]
      .find((b) => b.textContent === "Submit") as HTMLButtonElement;
    expect(custom.hidden).toBe(false);
    expect(doc.activeElement).toBe(custom);
    expect(submit.disabled).toBe(true);

    custom.value = "Use the existing API instead";
    custom.dispatchEvent(new window.Event("input", { bubbles: true }));
    expect(submit.disabled).toBe(false);
    click(window, submit);

    expect(posted).toContainEqual({
      type: "questionAnswer",
      requestId: 6,
      answers: { "What should I do?": "Use the existing API instead" },
      annotations: {},
    });
    expect(card.querySelector(".question-answer")!.textContent)
      .toContain("Use the existing API instead");
  });

  it("adds one free-text 'Other' when the request does not provide one", () => {
    const { window, posted, doc } = bootWebview();
    dispatch(window, {
      type: "questionRequest",
      req: {
        id: 7,
        questions: [{
          question: "What should I do?",
          options: [{ label: "Proceed" }],
          multiSelect: false,
        }],
      },
    });

    const card = doc.querySelector(".card.question")!;
    const labels = [...card.querySelectorAll(".question-option .question-option-label")]
      .map((label) => label.textContent);
    expect(labels).toEqual(["Proceed", "Other"]);

    const other = [...card.querySelectorAll(".question-option")]
      .find((button) => button.textContent!.includes("Other")) as HTMLButtonElement;
    click(window, other);
    const custom = card.querySelector(".question-other-input") as HTMLInputElement;
    custom.value = "Use the existing API instead";
    custom.dispatchEvent(new window.Event("input", { bubbles: true }));
    click(window, card.querySelector(".card-actions .primary") as HTMLButtonElement);

    expect(posted).toContainEqual({
      type: "questionAnswer",
      requestId: 7,
      answers: { "What should I do?": "Use the existing API instead" },
      annotations: {},
    });
  });

  it("'Skip' posts questionCancel and collapses to a skipped state", () => {
    const { window, posted, doc } = bootWebview();
    dispatch(window, { type: "questionRequest", req: SINGLE });

    const skip = doc.querySelector(".card.question .question-skip") as HTMLButtonElement;
    click(window, skip);

    expect(posted).toEqual([{ type: "questionCancel", requestId: 3 }]);
    const card = doc.querySelector(".card.question")!;
    expect(card.classList.contains("resolved")).toBe(true);
    expect(card.querySelector(".card-title")!.textContent).toBe("Skipped");
    expect(card.querySelector(".question-answer")!.textContent).toBe("(skipped)");
  });
});

describe("question resolution and answer recovery on every chat surface", () => {
  const draft = "First paragraph.\n\n- one\n- two";
  function prepare(surface = "vscode") {
    const h = bootWebview({
      vscode: surface === "vscode", remote: surface === "remote",
      beforeScripts: (window) => { if (surface === "desktop") (window as any).grokDesktopShell = true; },
    });
    dispatch(h.window, { type: "questionRequest", req: SINGLE });
    const card = h.doc.querySelector(".card.question")!;
    click(h.window, [...card.querySelectorAll(".question-option")].find((b) => b.textContent === "Other")!);
    const field = card.querySelector("textarea") as HTMLTextAreaElement;
    field.value = draft;
    field.dispatchEvent(new h.window.Event("input", { bubbles: true }));
    return { ...h, card };
  }

  it("works against an old host that never acknowledges Submit", () => {
    const { window, doc, posted, card } = prepare();
    click(window, card.querySelector(".primary")!);
    expect(card.querySelector(".card-title")!.textContent).toBe("Submitted");
    expect(card.querySelector(".question-answer")!.textContent).toContain(draft);
    expect(card.querySelector("textarea")).toBeNull();
    expect(posted.filter((m: any) => m.type === "questionAnswer")).toHaveLength(1);
    const composer = doc.querySelector("#input") as HTMLTextAreaElement;
    composer.value = "My next message";
    composer.dispatchEvent(new window.Event("input", { bubbles: true }));
    expect((doc.querySelector("#send-btn") as HTMLButtonElement).disabled).toBe(false);
  });

  it.each(["vscode", "remote", "desktop"])("recovers stale answers inside chat and appends without sending (%s)", (surface) => {
    const { window, doc, posted, card } = prepare(surface);
    const composer = doc.querySelector("#input") as HTMLTextAreaElement;
    composer.value = "  Existing draft\n";
    click(window, card.querySelector(".primary")!);
    dispatch(window, { type: "questionResolved", requestId: 3, outcome: "stale" });
    dispatch(window, { type: "questionResolved", requestId: 3, outcome: "stale" });
    expect(card.querySelector(".card-title")!.textContent).toBe("Question is no longer open");
    const answer = card.querySelector(".question-answer")!;
    expect(answer.textContent).toContain(draft);
    const range = doc.createRange();
    range.selectNodeContents(answer);
    window.getSelection()!.addRange(range);
    expect(window.getSelection()!.toString()).toContain(draft);
    expect(card.querySelectorAll(".question-recover")).toHaveLength(1);
    const before = posted.length;
    click(window, card.querySelector(".question-recover")!);
    expect(composer.value).toBe("  Existing draft\n\n\nPick one?\n" + draft);
    expect(posted.slice(before).some((m: any) => m.type === "send" || m.type === "questionAnswer")).toBe(false);
  });

  it.each(["closed", "accepted"])("preserves an unsent draft when the request is %s elsewhere", (outcome) => {
    const { window, card, posted } = prepare();
    dispatch(window, { type: "questionResolved", requestId: 3, outcome });
    expect(card.querySelector(".card-title")!.textContent).toBe("Question is no longer open");
    expect(card.querySelector(".question-answer")!.textContent).toContain(draft);
    expect(card.querySelector(".question-recover")).not.toBeNull();
    expect(card.querySelectorAll("textarea, .question-option, .question-skip")).toHaveLength(0);
    expect(posted.filter((m: any) => m.type === "questionAnswer")).toEqual([]);
  });

  it("refines Submitted on acceptance, but stale is terminal and never erases text", () => {
    const { window, card } = prepare();
    click(window, card.querySelector(".primary")!);
    dispatch(window, { type: "questionResolved", requestId: 3, outcome: "accepted" });
    expect(card.querySelector(".card-title")!.textContent).toBe("You answered");
    dispatch(window, { type: "questionResolved", requestId: 3, outcome: "stale" });
    dispatch(window, { type: "questionResolved", requestId: 3, outcome: "accepted" });
    expect(card.querySelector(".card-title")!.textContent).toBe("Question is no longer open");
    expect(card.querySelectorAll(".question-answer")).toHaveLength(1);
    expect(card.querySelector(".question-answer")!.textContent).toContain(draft);
  });

  it("recovers each answer with its question, including a deselected Other draft", () => {
    const { window, doc, posted } = bootWebview();
    dispatch(window, { type: "questionRequest", req: { id: "many", questions: [
      { question: "First?", multiSelect: true, options: [{ label: "A" }] },
      { question: "Second?", options: [{ label: "B" }] },
    ] } });
    const blocks = [...doc.querySelectorAll(".question-block")];
    const other = blocks[0].querySelectorAll(".question-option")[1];
    click(window, other);
    const field = blocks[0].querySelector("textarea") as HTMLTextAreaElement;
    field.value = draft;
    field.dispatchEvent(new window.Event("input", { bubbles: true }));
    click(window, other); // Hide the field without deleting the typed text.
    click(window, blocks[1].querySelector(".question-option")!);
    dispatch(window, { type: "questionResolved", requestId: "many", outcome: "closed" });
    click(window, doc.querySelector(".question-recover")!);
    expect((doc.querySelector("#input") as HTMLTextAreaElement).value)
      .toBe("First?\n" + draft + "\n\nSecond?\nB");
    expect(posted.some((m: any) => m.type === "send" || m.type === "questionAnswer")).toBe(false);
  });

  it("labels a retained unselected draft separately from the submitted answer", () => {
    const { window, card, posted } = prepare();
    click(window, card.querySelector(".question-option")!); // A submits instead of Other.
    expect(posted.find((m: any) => m.type === "questionAnswer")!.answers).toEqual({ "Pick one?": "Option A" });
    expect([...card.querySelectorAll(".question-answer")].map((el) => el.textContent))
      .toEqual(["✓ Option A", "Draft: " + draft]);
  });

  it("holds resolution with the question during buffered replay", () => {
    const { window, doc } = bootWebview();
    dispatch(window, { type: "historyReplay", active: true });
    dispatch(window, { type: "questionRequest", req: SINGLE });
    dispatch(window, { type: "questionResolved", requestId: 3, outcome: "closed" });
    dispatch(window, { type: "historyReplay", active: false });
    expect(doc.querySelector(".card.question .card-title")!.textContent).toBe("Question is no longer open");
    expect(doc.querySelector(".card.question .question-option")).toBeNull();
  });
});

describe("question drafts across transcript replay", () => {
  const text = "  My unfinished answer\nnext line";
  const request = {
    type: "questionRequest", questionKey: "request-one",
    req: { ...SINGLE, sessionId: "chat", toolCallId: "call", questions: [{ ...SINGLE.questions[0], multiSelect: true }] },
  };

  function prepare(frame = request, ...beforeQuestion: Posted[]) {
    const h = bootWebview({ remote: true });
    const card = () => [...h.doc.querySelectorAll(".card.question")].at(-1)!;
    const field = () => card().querySelector("textarea") as HTMLTextAreaElement;
    const replay = (sessionId: string, ...frames: Posted[]) => {
      dispatch(h.window, { type: "clearMessages" });
      dispatch(h.window, { type: "session", sessionId, provider: "grok", models: [] });
      dispatch(h.window, { type: "historyReplay", active: true });
      for (const msg of frames) dispatch(h.window, msg);
      dispatch(h.window, { type: "historyReplay", active: false });
    };
    replay(frame.req.sessionId, ...beforeQuestion, frame);
    const options = card().querySelectorAll(".question-option");
    click(h.window, options[0]);
    click(h.window, options[2]);
    field().value = text;
    field().dispatchEvent(new h.window.Event("input", { bubbles: true }));
    const picks = () => [...card().querySelectorAll(".question-option.selected .question-option-label")].map(el => el.textContent);
    return { ...h, card, field, replay, picks };
  }

  it("replays picks and exact text only for the same conversation and request", () => {
    const h = prepare();
    h.replay("another", { ...request, req: { ...request.req, sessionId: "another" } });
    expect(h.picks()).toEqual([]);
    expect(h.field().value).toBe("");
    h.replay("chat", request);
    expect(h.picks()).toEqual(["Option A", "Other"]);
    expect(h.field().value).toBe(text);
    expect(h.field().hidden).toBe(false);
    expect((h.card().querySelector(".primary") as HTMLButtonElement).disabled).toBe(false);
    h.replay("chat", { ...request, questionKey: "replacement-request" });
    expect(h.picks()).toEqual([]);
    expect(h.field().value).toBe("");
  });

  it("uses the previous host's tool-call identity when it is available", () => {
    const legacy = { ...request, questionKey: "" };
    const h = prepare(legacy);
    h.replay("chat", legacy);
    expect(h.field().value).toBe(text);
    h.replay("chat", { ...legacy, req: { ...legacy.req, toolCallId: "different-call" } });
    expect(h.field().value).toBe("");
  });

  it("uses the previous host's turn identity when a question has only a request number", () => {
    const legacy = { ...request, questionKey: "", req: { ...request.req, toolCallId: "" } };
    const turn = { type: "turnDiffBaseline", turnId: "first-turn", cwd: "/work" };
    const h = prepare(legacy, turn);
    h.replay("chat", turn, legacy);
    expect(h.field().value).toBe(text);
    h.replay("chat", { ...turn, turnId: "after-restart" }, legacy);
    expect(h.field().value).toBe("");
  });

  it("keeps unsent text when the question closed while the page was away, until it is used", () => {
    const h = prepare();
    const closed = { type: "questionResolved", requestId: request.req.id, outcome: "closed" };
    for (let i = 0; i < 2; i++) {
      h.replay("chat", request, closed);
      expect(h.card().querySelector(".question-option")).toBeNull();
      expect((h.card().querySelector(".question-recover") as HTMLButtonElement).disabled).toBe(false);
    }
    click(h.window, h.card().querySelector(".question-recover")!);
    expect((h.doc.querySelector("#input") as HTMLTextAreaElement).value).toContain(text);
    h.replay("chat", request, closed);
    expect((h.card().querySelector(".question-recover") as HTMLButtonElement).disabled).toBe(true);
  });

  it.each(["submit", "skip", "accepted elsewhere", "omitted from replay"])(
    "clears the draft after %s", (action) => {
      const h = prepare();
      const resolved = { type: "questionResolved", requestId: request.req.id, outcome: "accepted" };
      if (action === "submit" || action === "skip") {
        click(h.window, h.card().querySelector(action === "submit" ? ".primary" : ".question-skip")!);
      } else if (action === "accepted elsewhere") {
        h.replay("chat", request, resolved);
        expect(h.card().textContent).not.toContain("unfinished answer");
      } else {
        h.replay("chat");
      }
      h.replay("chat", request);
      expect(h.picks()).toEqual([]);
      expect(h.field().value).toBe("");
    },
  );
});

describe("question card — resume restore (replayed tool_call)", () => {
  // On resume, grok replays ask_user_question as a tool_call (carrying the
  // questions in rawInput) + a completed tool_call_update (carrying the answer
  // text). We rebuild a read-only "You answered" card from that — no separate
  // persistence — and never show the generic tool chip for it.
  const replayQuestion = (window: Window, posted?: unknown[]) => {
    dispatch(window, { type: "historyReplay", active: true });
    dispatch(window, {
      type: "toolCall",
      call: {
        toolCallId: "c1",
        title: "ask_user_question",
        rawInput: { questions: [{ question: "Pick one?", options: [{ label: "Option A" }, { label: "Option B" }] }] },
      },
    });
    dispatch(window, {
      type: "toolCallUpdate",
      call: {
        toolCallId: "c1",
        status: "completed",
        content: [{ type: "content", content: { type: "text", text: 'User has answered your questions: "Pick one?"="Option A". You can now continue.' } }],
      },
    });
    dispatch(window, { type: "historyReplay", active: false });
  };

  it("rebuilds a read-only answered card with the question and chosen answer", () => {
    const { window, doc } = bootWebview();
    replayQuestion(window);

    const card = doc.querySelector(".card.question.resolved")!;
    expect(card).not.toBeNull();
    expect(card.querySelector(".card-title")!.textContent).toBe("You answered");
    expect(card.querySelector(".question-text")!.textContent).toBe("Pick one?");
    expect(card.querySelector(".question-answer")!.textContent).toBe("✓ Option A");
  });

  it("does not render the generic tool chip for the replayed question", () => {
    const { window, doc } = bootWebview();
    replayQuestion(window);

    // The question shows as a question card, not a tool group labelled ask_user_question.
    expect(doc.querySelectorAll(".card.question")).toHaveLength(1);
    expect(doc.body.textContent).not.toMatch(/Running ask_user_question/);
  });

  // The cursor/composer agent names the tool `AskQuestion`, uses `prompt`
  // instead of `question`, option `id`s, capitalized status, and a different
  // result format. Restore must handle that schema too (mapping ids → labels).
  it("restores a cursor/composer-agent (AskQuestion) session, mapping option ids to labels", () => {
    const { window, doc } = bootWebview();
    dispatch(window, { type: "historyReplay", active: true });
    dispatch(window, {
      type: "toolCall",
      call: {
        toolCallId: "c2",
        title: "AskQuestion",
        rawInput: {
          title: "Quick test",
          questions: [{
            id: "detective",
            prompt: "Which fictional detective would you trust to debug at 3 a.m.?",
            options: [{ id: "poirot", label: "Hercule Poirot" }, { id: "holmes", label: "Sherlock Holmes" }],
          }],
        },
      },
    });
    dispatch(window, {
      type: "toolCallUpdate",
      call: {
        toolCallId: "c2",
        status: "Completed",
        content: [{ type: "content", content: { type: "text", text: "User questions responses:\nQuestion detective: Selected option(s) poirot" } }],
      },
    });
    dispatch(window, { type: "historyReplay", active: false });

    const card = doc.querySelector(".card.question.resolved")!;
    expect(card.querySelector(".question-text")!.textContent).toBe("Which fictional detective would you trust to debug at 3 a.m.?");
    expect(card.querySelector(".question-answer")!.textContent).toBe("✓ Hercule Poirot");
  });

  // On replay, grok relabels the tool_call's title to the display form
  // "Ask: <question>" (NOT the tool name). Detection must still catch it — via
  // rawInput.questions if present, else by parsing the "Ask:" title.
  it("restores a replayed call whose title was relabelled to 'Ask: <question>' (rawInput present)", () => {
    const { window, doc } = bootWebview();
    dispatch(window, { type: "historyReplay", active: true });
    dispatch(window, {
      type: "toolCall",
      call: {
        toolCallId: "c3",
        title: "Ask: If you had to eat only one food forever, which?",
        rawInput: { questions: [{ question: "If you had to eat only one food forever, which?", options: [{ label: "Pizza" }, { label: "Sushi" }] }] },
      },
    });
    dispatch(window, {
      type: "toolCallUpdate",
      call: { toolCallId: "c3", title: "Ask: If you had to eat only one food forever, which?" },
    });
    dispatch(window, {
      type: "toolCallUpdate",
      call: {
        toolCallId: "c3",
        status: "completed",
        content: [{ type: "content", content: { type: "text", text: 'User has answered your questions: "If you had to eat only one food forever, which?"="Pizza". You can now continue.' } }],
      },
    });
    dispatch(window, { type: "historyReplay", active: false });

    expect(doc.querySelectorAll(".tool-group")).toHaveLength(0); // no generic "Ask:" chip
    const card = doc.querySelector(".card.question.resolved")!;
    expect(card.querySelector(".question-text")!.textContent).toBe("If you had to eat only one food forever, which?");
    expect(card.querySelector(".question-answer")!.textContent).toBe("✓ Pizza");
  });

  it("restores from the 'Ask: <question>' title alone when rawInput.questions didn't survive", () => {
    const { window, doc } = bootWebview();
    dispatch(window, { type: "historyReplay", active: true });
    dispatch(window, {
      type: "toolCall",
      call: { toolCallId: "c4", title: "Ask: Pick a number?" },
    });
    dispatch(window, {
      type: "toolCallUpdate",
      call: {
        toolCallId: "c4",
        status: "completed",
        content: [{ type: "content", content: { type: "text", text: 'User has answered your questions: "Pick a number?"="Seven". You can now continue.' } }],
      },
    });
    dispatch(window, { type: "historyReplay", active: false });

    expect(doc.querySelectorAll(".tool-group")).toHaveLength(0);
    const card = doc.querySelector(".card.question.resolved")!;
    expect(card.querySelector(".question-text")!.textContent).toBe("Pick a number?");
    expect(card.querySelector(".question-answer")!.textContent).toBe("✓ Seven");
  });
});

/**
 * #144 — the "Other" answer is a textarea, not a one-line input.
 *
 * The reporter wanted to paste a list or a couple of paragraphs into it and
 * could not read back what they had typed. Everything the single-line input
 * supported has to keep working, which is what the existing cases above
 * cover; these assert the element itself and that a newline survives.
 */
describe("question card: the Other field takes more than one line (#144)", () => {
  const withOther = (requestId: number) => ({
    id: requestId,
    questions: [{
      question: "What should I do?",
      options: [{ label: "Proceed", description: "go" }],
      multiSelect: false,
    }],
  });

  const openOther = (window: any, doc: any) => {
    const card = doc.querySelector(".card.question") as HTMLElement;
    const other = [...card.querySelectorAll(".question-option")]
      .find((b) => b.textContent!.includes("Other")) as HTMLButtonElement;
    click(window, other);
    return card.querySelector(".question-other-input") as HTMLTextAreaElement;
  };

  it("renders a textarea", () => {
    const { window, doc } = bootWebview();
    dispatch(window, { type: "questionRequest", req: withOther(90) });
    expect(openOther(window, doc).tagName).toBe("TEXTAREA");
  });

  it("starts at one row, so it is no heavier than the input it replaced", () => {
    const { window, doc } = bootWebview();
    dispatch(window, { type: "questionRequest", req: withOther(91) });
    // happy-dom hands `rows` back as the raw attribute string.
    expect(Number(openOther(window, doc).rows)).toBe(1);
  });

  it.each([["isComposing", true, 13], ["keyCode 229", false, 229]] as const)("Enter that picks a Chinese candidate sends nothing (%s)", (_name, isComposing, keyCode) => {
    const { window, doc, posted } = bootWebview();
    dispatch(window, { type: "questionRequest", req: withOther(93) });
    const custom = openOther(window, doc);
    custom.value = "半角";
    custom.dispatchEvent(new window.Event("input", { bubbles: true }));
    const enter = (composing: boolean, code: number) => {
      const e = new (window as any).KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, isComposing: composing });
      Object.defineProperty(e, "keyCode", { value: code });
      custom.dispatchEvent(e);
    };
    const answers = () => posted.filter(m => m.type === "questionAnswer");
    enter(isComposing, keyCode);
    expect(answers()).toEqual([]);
    enter(false, 13);
    expect(answers()).toHaveLength(1);
  });

  it("carries a multi-line answer through to the host verbatim", () => {
    const { window, doc, posted } = bootWebview();
    dispatch(window, { type: "questionRequest", req: withOther(92) });
    const custom = openOther(window, doc);
    const answer = "First paragraph.\n\n- one\n- two";
    custom.value = answer;
    custom.dispatchEvent(new window.Event("input", { bubbles: true }));
    const card = doc.querySelector(".card.question") as HTMLElement;
    click(window, card.querySelector(".card-actions .primary") as HTMLButtonElement);

    expect(posted).toContainEqual({
      type: "questionAnswer",
      requestId: 92,
      answers: { "What should I do?": answer },
      annotations: {},
    });
  });
});
