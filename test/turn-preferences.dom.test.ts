import { afterEach, describe, expect, it } from "vitest";
import { bootWebview, dispatch, type Harness, type Posted } from './webview-harness';

const views: Harness[] = [];
afterEach(() => { for (const v of views.splice(0)) v.window.close(); });

function setup(surface: string, expand: boolean, show?: boolean) {
  const phone = surface === "phone";
  const v = bootWebview({
    remote: phone, vscode: surface === "vscode", beforeScripts: w => {
      if (phone) {
        w.localStorage.setItem("grok.remote.expandDiffCard", String(expand));
        if (show !== undefined) w.localStorage.setItem("grok.remote.showTurnDiffSummary", String(show));
      }
    }
  });
  views.push(v);
  const send = (msg: Posted) => dispatch(v.window, msg);
  const host = {
    type: "initialState", appPurpose: "coding", cwd: "/demo",
    expandDiffCard: phone ? !expand : expand,
    ...(phone ? { showTurnDiffSummary: !(show ?? expand) } : show === undefined ? {} : { showTurnDiffSummary: show }),
  };
  send(host);
  // Only the browser's own settings apply on the phone, even after reconnect.
  if (phone) {
    send({ type: "showTurnDiffSummary", value: !(show ?? expand) });
    send({ type: "expandDiffCard", value: !expand });
    send(host);
  }
  const edit = (id: string) => {
    const path = id + ".ts";
    send({ type: "userMessage", text: "Change " + path });
    send({ type: "agentStart" });
    send({ type: "toolCall", call: { toolCallId: id, kind: "edit", title: "Edit " + path } });
    send({
      type: "toolCallUpdate", call: {
        toolCallId: id, status: "completed", content: [
          { type: "diff", path, oldText: "before", newText: "after" },
        ]
      }
    });
  };
  const visible = () => v.doc.body.classList.contains("hide-turn-diff-summary") ? [] :
    [...v.doc.querySelectorAll("#messages .turn-diff-summary")].filter(el => !el.closest('[hidden],[aria-hidden="true"]'));
  return { send, edit, visible, v };
}

describe.each(["vscode", "desktop", "phone"])("Completed edit summary on %s", surface => {
  for (const [expand, show] of [[true, undefined], [false, undefined], [true, false], [false, true]] as const) {
    it("resolves expand=" + expand + " show=" + show + " at turn end", () => {
      const { send, edit, visible } = setup(surface, expand, show);
      edit("a");
      send({ type: "agentEnd" });
      const count = (show ?? expand) ? 1 : 0;
      expect(visible()).toHaveLength(count);
      if (count) expect(visible()[0].querySelector(".turn-diff-summary-header")?.getAttribute("aria-expanded")).toBe(String(expand));
    });
  }
  it("keeps a completed edit out of Knowledge work", () => {
    const { send, edit, visible } = setup(surface, true, true);
    send({ type: "appPurpose", value: "knowledge" });
    edit("a");
    send({ type: "agentEnd" });
    expect(visible()).toHaveLength(0);
  });
  it("keeps two real prompts separate through repeated terminal events", () => {
    const { send, edit, visible } = setup(surface, true, true);
    edit("one");
    send({ type: "agentEnd", stopped: true });
    send({ type: "agentEnd" });
    const first = visible()[0];
    expect(first?.querySelector(".turn-diff-file-path")?.getAttribute("title")).toBe("one.ts");
    edit("two");
    expect.soft(visible()).toHaveLength(1);
    send({ type: "agentEnd" });
    expect(visible()).toHaveLength(2);
    expect(visible()[0]).toBe(first);
    expect(visible()[1].querySelector(".turn-diff-file-path")?.getAttribute("title")).toBe("two.ts");
  });
});
