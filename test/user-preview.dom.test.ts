import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bootWebview, click, dispatch, type Harness } from "./webview-harness";

const opened: Harness[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const h of opened.splice(0)) h.window.happyDOM.abort();
});

// happy-dom has no layout. Supply layout pixels, keeping the real message
// renderer, history window, host events, attachment parsers and focus handling.
function transcript(options: { nativeLh?: boolean; noObserver?: boolean; translated?: boolean } = {}) {
  let resize: () => void;
  let width = 400;
  const h = bootWebview({
    strings: options.translated ? { "Show more": "显示更多", "Show less": "收起" } : undefined,
    beforeScripts(w) {
      const css = w.CSS;
      css.supports = (property, value) => property === "height" && value === "1lh" && !!options.nativeLh;
      Object.defineProperty(w, "CSS", { value: css });
      const messages = w.document.getElementById("messages")!;
      Object.defineProperty(messages, "clientWidth", { get: () => width });
      class Observer {
        constructor(private callback: () => void) {}
        observe(target: Element) {
          if (target.id === "messages") resize = this.callback;
        }
        unobserve() {}
        disconnect() {}
      }
      Object.defineProperty(w, "ResizeObserver", { value: options.noObserver ? undefined : Observer });
    },
  });
  opened.push(h);
  const { window, doc } = h;
  return {
    ...h,
    frame: () => new Promise<void>((done) => window.requestAnimationFrame(() => done())),
    resize(next: number) {
      width = next;
      if (options.noObserver) window.dispatchEvent(new window.Event("resize"));
      else resize();
    },
    prompt: () => doc.querySelector<HTMLElement>("#messages .msg.user")!,
    replay(...chunks: string[]) {
      dispatch(window, { type: "historyReplay", active: true });
      for (const text of chunks) dispatch(window, { type: "userMessageChunk", text });
      dispatch(window, { type: "historyReplay", active: false });
    },
  };
}

function measure(el: HTMLElement, height: number, lh = "20px") {
  const body = el.querySelector<HTMLElement>(".body")!;
  body.style.lineHeight = lh;
  Object.defineProperty(body, "scrollHeight", { configurable: true, value: height });
  return body;
}

function toggle(el: HTMLElement, expanded: boolean) {
  const buttons = el.querySelectorAll<HTMLButtonElement>(".msg-expand-btn, .msg-collapse-btn");
  expect(buttons).toHaveLength(1);
  const button = buttons[0];
  expect(button.className).toBe(expanded ? "msg-collapse-btn" : "msg-expand-btn");
  expect(button.type).toBe("button");
  expect(button.getAttribute("aria-expanded")).toBe(String(expanded));
  expect(el.classList.contains("collapsible")).toBe(!expanded);
  expect(el.dataset.userExpanded).toBe(expanded ? "1" : undefined);
  return button;
}

function expectFull(el: HTMLElement) {
  expect(el.classList.contains("collapsible")).toBe(false);
  expect(el.dataset.userExpanded).toBeUndefined();
  expect(el.querySelector(".msg-expand-btn, .msg-collapse-btn")).toBeNull();
  expect(el.querySelector<HTMLElement>(".msg-bubble")!.style.getPropertyValue("--user-preview-lh")).toBe("");
  expect(el.querySelector<HTMLElement>(".body")!.style.getPropertyValue("--user-preview-max-height")).toBe("");
}

const context = "<vscode-context>\nAttached file: src/main.ts\n</vscode-context>\n\n";

describe.each(["live", "replay"])("%s sent prompts", (path) => {
  it.each([3, 7, 8, 12])("measures %i lines independently of attached files", async (lines) => {
    const h = transcript();
    const text = Array.from({ length: lines }, (_, n) => `Line ${n + 1}`).join("\n");
    if (path === "live") dispatch(h.window, { type: "userMessage", text, chips: [{ relPath: "src/main.ts" }] });
    else h.replay(context + text.slice(0, 5), text.slice(5));
    const el = h.prompt();
    const body = measure(el, lines * 20);
    await h.frame();
    expect(body.querySelectorAll("br")).toHaveLength(lines - 1);
    expect(body.querySelector(".msg-chips")).toBeNull();
    const chips = el.querySelectorAll(".msg-bubble > .msg-chips");
    expect(chips).toHaveLength(1);
    expect(chips[0].previousElementSibling).toBe(body);
    expect(chips[0].querySelectorAll(".msg-chip")).toHaveLength(1);
    expect(chips[0].textContent).toContain("main.ts");
    if (lines <= 7) return expectFull(el);

    expect(body.style.getPropertyValue("--user-preview-max-height")).toBe("100px");
    const more = toggle(el, false);
    expect(more.textContent).toBe("Show more");
    expect(chips[0].nextElementSibling).toBe(more);
    more.focus();
    const pointer = { bubbles: true, pointerId: 1, pointerType: "touch", isPrimary: true };
    const tap = (button: HTMLElement) => {
      button.dispatchEvent(new h.window.PointerEvent("pointerdown", pointer) as any);
      button.dispatchEvent(new h.window.PointerEvent("pointerup", pointer) as any);
      button.dispatchEvent(new h.window.MouseEvent("click", { bubbles: true, detail: 1 }) as any);
      expect(el.classList.contains("message-actions-revealed")).toBe(false);
    };
    tap(more);
    const less = toggle(el, true);
    expect(less.textContent).toBe("Show less");
    expect(h.doc.activeElement).toBe(less);
    expect(chips[0].nextElementSibling).toBe(less);
    tap(less);
    expect(h.doc.activeElement).toBe(toggle(el, false));
  });

  it("uses rendered height for mixed Markdown and preserves text direction", async () => {
    const h = transcript({ nativeLh: true });
    const text = "مرحبا\n\n- أول\n- ثان\n\n> مثال\n\n```js\nconst n = 1;\n```";
    if (path === "live") dispatch(h.window, { type: "userMessage", text });
    else h.replay(text);
    const el = h.prompt();
    const body = measure(el, 142);
    await h.frame();
    expectFull(el);
    expect(body.querySelector("ul[dir=auto] li[dir=auto]")?.textContent).toContain("أول");
    expect(body.querySelector("blockquote[dir=auto]")?.textContent).toContain("مثال");
    expect(body.querySelector("pre code")?.textContent).toContain("const n = 1;");
    body.style.setProperty("--user-preview-max-height", "75px");
    measure(el, 158);
    h.resize(320);
    await h.frame();
    toggle(el, false);
    expect(body.style.getPropertyValue("--user-preview-max-height")).toBe("");
  });
});

describe("sent prompt remeasurement", () => {
  it("updates replay chips when the last chunk changes a trailing image tag into text", async () => {
    const h = transcript();
    h.replay("First\n\n[Image #1]", "\n\nLast");
    await h.frame();
    expect(h.prompt().querySelector(".msg-chips")).toBeNull();
    expect(h.prompt().querySelector(".body")!.textContent).toContain("[Image #1]");
  });

  it("measures replay and prepended history after insertion, before restoring scroll anchors", () => {
    const h = transcript();
    vi.spyOn(h.window.HTMLElement.prototype, "scrollHeight", "get")
      .mockImplementation(function (this: HTMLElement) {
        return this.isConnected && this.classList.contains("body") ? 200 : 0;
      });
    const page = h.window as typeof h.window & {
      __grokHistoryWindow: number; __grokHistory: { expandMore(): boolean };
    };
    page.__grokHistoryWindow = 1;
    dispatch(page, { type: "historyReplay", active: true });
    for (const text of ["Earlier", "Latest"]) {
      dispatch(page, { type: "userMessageChunk", text, startsMessage: true });
    }
    dispatch(page, { type: "historyReplay", active: false });
    const latest = h.prompt();
    expect(latest.querySelector(".body")!.textContent).toBe("Latest");
    click(page, toggle(latest, false));
    expect(page.__grokHistory.expandMore()).toBe(true);
    expect(h.prompt().querySelector(".body")!.textContent).toBe("Earlier");
    toggle(h.prompt(), false);
    toggle(latest, true);
  });

  it("rechecks wrapping on chatFontScale changes without scaling layout heights twice", async () => {
    const h = transcript({ translated: true });
    dispatch(h.window, { type: "userMessage", text: "One long wrapped paragraph" });
    const el = h.prompt();
    measure(el, 140);
    await h.frame();
    expectFull(el);
    for (const [value, height] of [[1.25, 159], [1, 180], [0.85, 141]]) {
      measure(el, height);
      dispatch(h.window, { type: "fontScale", value });
      await h.frame();
      expect(h.doc.body.style.getPropertyValue("--chat-zoom")).toBe(String(value));
      if (value === 1.25) {
        const more = toggle(el, false);
        expect(more.textContent).toBe("显示更多");
        click(h.window, more);
      }
      if (value === 0.85) expectFull(el);
      else expect(toggle(el, true).textContent).toBe("收起");
    }
  });

  it.each([false, true])("only remeasures on a width change (window fallback %s)", async (noObserver) => {
    const h = transcript({ noObserver });
    dispatch(h.window, { type: "userMessage", text: "Wrapped text" });
    const el = h.prompt();
    const body = measure(el, 140);
    await h.frame();
    expectFull(el);
    measure(el, 210, "normal");
    body.style.fontSize = "16px";
    h.resize(400);
    await h.frame();
    expectFull(el);
    h.resize(360);
    await h.frame();
    expect(body.style.getPropertyValue("--user-preview-max-height")).toBe("116px");
    click(h.window, toggle(el, false));
    const less = toggle(el, true);
    h.resize(320);
    await h.frame();
    expect(toggle(el, true)).toBe(less);
    expect(h.doc.activeElement).toBe(less);
    measure(el, 120);
    h.resize(720);
    await h.frame();
    expectFull(el);
    measure(el, 160);
    h.resize(360);
    await h.frame();
    toggle(el, false);
    expect(body.style.getPropertyValue("--user-preview-max-height")).toBe("100px");
    measure(el, 140);
    h.resize(720);
    await h.frame();
    expectFull(el);
  });

  it("preserves explicit expansion when the scrollport hides at width 0 and later returns", async () => {
    const h = transcript();
    dispatch(h.window, { type: "userMessage", text: "Long prompt\n".repeat(12) });
    const el = h.prompt();
    measure(el, 240);
    await h.frame();
    click(h.window, toggle(el, false));
    toggle(el, true);

    // Hide the pane (maximized file panel / hidden sidebar): layout collapses to 0.
    measure(el, 0);
    h.resize(0);
    dispatch(h.window, { type: "fontScale", value: 1.25 });
    await h.frame();
    expect(el.dataset.userExpanded).toBe("1");

    // Visible again: prompt stays expanded instead of re-collapsing.
    measure(el, 240);
    h.resize(400);
    await h.frame();
    toggle(el, true);
  });

  it("preserves expansion while hidden even for non-text DOM content like thematic breaks", async () => {
    const h = transcript();
    dispatch(h.window, { type: "userMessage", text: "---\n\n---\n\n---" });
    const el = h.prompt();
    const body = measure(el, 240);
    expect((body.textContent || "").trim()).toBe("");
    expect(body.childElementCount).toBeGreaterThan(0);
    await h.frame();
    click(h.window, toggle(el, false));
    toggle(el, true);

    measure(el, 0);
    dispatch(h.window, { type: "fontScale", value: 1.25 });
    await h.frame();
    expect(el.dataset.userExpanded).toBe("1");
  });

  it("moves focus without scrolling on Show more and does not snap to bottom on the next frame while pinned", async () => {
    const h = transcript();
    const messages = h.doc.getElementById("messages")!;
    let scrollH = 1200;
    Object.defineProperty(messages, "clientHeight", { configurable: true, get: () => 400 });
    Object.defineProperty(messages, "scrollHeight", { configurable: true, get: () => scrollH });
    dispatch(h.window, { type: "userMessage", text: "Line\n".repeat(20) });
    const el = h.prompt();
    measure(el, 400);
    await h.frame();
    // Reader is pinned at the bottom before clicking Show more.
    messages.scrollTop = 800;
    scrollH = 2000;
    const focusCalls: Array<unknown> = [];
    const scrollCalls: Array<unknown> = [];
    const origFocus = h.window.HTMLElement.prototype.focus;
    vi.spyOn(h.window.HTMLElement.prototype, "focus").mockImplementation(function (this: HTMLElement, opts?: FocusOptions) {
      focusCalls.push(opts);
      return origFocus.call(this, opts);
    });
    vi.spyOn(h.window.HTMLElement.prototype, "scrollIntoView").mockImplementation((arg?: unknown) => {
      scrollCalls.push(arg);
    });

    click(h.window, toggle(el, false));
    expect(focusCalls.at(-1)).toEqual({ preventScroll: true });
    expect(scrollCalls).toHaveLength(0);
    expect(messages.classList.contains("stick-to-bottom")).toBe(false);
    await h.frame();
    await h.frame();
    expect(messages.scrollTop).toBe(800);

    // Collapsing back to bottom height (scrollH=1200, clientH=400, scrollTop=800 -> dist=0)
    // re-pins cleanly without leaving stick-to-bottom cleared.
    scrollH = 1200;
    click(h.window, toggle(el, true));
    expect(focusCalls.at(-1)).toEqual({ preventScroll: true });
    expect(scrollCalls).toEqual([{ block: "nearest", inline: "nearest" }]);
    expect(messages.classList.contains("stick-to-bottom")).toBe(true);
  });

  it("coalesces multiple scheduled user previews into a single animation frame", async () => {
    const h = transcript();
    const rafSpy = vi.spyOn(h.window, "requestAnimationFrame");
    dispatch(h.window, { type: "userMessage", text: "Prompt A\n".repeat(10) });
    dispatch(h.window, { type: "userMessage", text: "Prompt B\n".repeat(10) });
    dispatch(h.window, { type: "userMessage", text: "Prompt C\n".repeat(10) });
    expect(rafSpy).toHaveBeenCalledTimes(1);
    for (const el of h.doc.querySelectorAll<HTMLElement>("#messages .msg.user")) measure(el, 200);
    await h.frame();
    expect(h.doc.querySelectorAll("#messages .msg.user.collapsible")).toHaveLength(3);
  });
});

it("clamps to five native lines and reveals a tabbable button on focus, hover or touch", () => {
  const css = readFileSync(new URL("../media/chat.css", import.meta.url), "utf8");
  expect(css).toMatch(/\.msg\.user \.msg-bubble\s*\{[^}]*--user-preview-lines: 5;/s);
  expect(css).toMatch(/\.msg\.user \.body\s*\{\s*line-height: 1\.45;/);
  expect(css).toContain("max-height: var(--user-preview-max-height, calc(var(--user-preview-lines) * 1lh))");
  expect(css).toMatch(/\.msg-chips \+ \.msg-expand-btn\s*\{\s*top: calc\(8px \+ var\(--user-preview-lines, 5\) \* var\(--user-preview-lh, 19px\) - 2px\);/);
  expect(css).toMatch(/\.msg\.user\.collapsible \.msg-expand-btn\s*\{\s*display: block;\s*opacity: 0;\s*pointer-events: none;/);
  for (const selector of [".collapsible:hover .msg-expand-btn", ".collapsible:focus-within .msg-expand-btn", ".msg-expand-btn:focus-visible"]) {
    const start = css.indexOf(selector);
    expect(start).toBeGreaterThan(-1);
    expect(css.slice(start, css.indexOf("}", start))).toMatch(/opacity: 1;\s*pointer-events: auto;/);
  }
  expect(css).toMatch(/@media \(hover: none\) \{[^@]*?\.msg\.user\.collapsible \.msg-expand-btn \{ display: block; \}/);
  expect(css).toMatch(/@media \(hover: none\) \{[^@]*?position: static;[^@]*?opacity: 1;\s*pointer-events: auto;/s);
});
