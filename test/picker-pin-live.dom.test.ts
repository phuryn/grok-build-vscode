import { expect, it } from "vitest";
import { bootWebview, click, dispatch } from './webview-harness';

for (const surface of ["desktop", "vscode", "remote"]) {
  it(`keeps both copies of a pinned selection current in the open ${surface} picker`, async () => {
    const { window, doc, posted } = bootWebview({ remote: surface === "remote", vscode: surface === "vscode" });
    try {
      const first = { provider: "agy", modelId: "gemini-4-neon", name: "Gemini 4 Neon" };
      const models = [first, { provider: "agy", modelId: "gemini-4-carbon", name: "Gemini 4 Carbon" }];
      const advertise = (pinned: boolean) => dispatch(window, {
        type: "modelPins", pins: pinned ? [{ provider: first.provider, modelId: first.modelId, pinnedAt: 1 }] : [],
      });
      const names = () => [...doc.querySelectorAll(".model-picker-list .model-picker-name")].map(el => el.textContent);
      const toggle = () => click(window, doc.querySelector('.model-picker-pin[data-model-pin="agy:gemini-4-neon"]')!);
      const check = (pinned: boolean) => {
        expect(doc.getElementById("gear-popover")!.hidden).toBe(false);
        expect(names()).toEqual(pinned ? [first.name, first.name, models[1].name] : models.map(m => m.name));
        expect(doc.querySelectorAll(".model-picker-row.active")).toHaveLength(pinned ? 2 : 1);
        const pins = [...doc.querySelectorAll('.model-picker-pin[data-model-pin="agy:gemini-4-neon"]')];
        expect(pins.map(el => el.getAttribute("aria-pressed"))).toEqual(pinned ? ["true", "true"] : ["false"]);
      };
      dispatch(window, { type: "providerState", providers: [{ id: "agy", connected: true }] });
      advertise(false);
      dispatch(window, { type: "session", sessionId: "test", provider: "agy", currentModelId: first.modelId, models });
      click(window, doc.getElementById("gear-btn")!);
      check(false);
      toggle();
      check(true);
      advertise(true);
      check(true);
      const catalog = () => doc.querySelector<HTMLButtonElement>('.model-picker-option:not([data-pinned]) .model-picker-row')!;
      catalog().focus();
      click(window, catalog());
      expect(doc.activeElement === catalog()).toBe(true);
      check(true);
      toggle();
      check(false);
      advertise(true); // Host refused the unpin.
      check(true);
      advertise(false); // Another surface removed the pin.
      check(false);
      expect(posted.filter(m => m.type === "toggleModelPin").map(m => m.pinned)).toEqual([true, false]);
    } finally {
      await window.happyDOM.close();
    }
  });
}
