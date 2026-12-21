import { HOST_CAPABILITIES } from "../src/protocol";
import { it, expect, vi } from "vitest";
import { makeImageChip } from "../src/chips";
import { MODEL_EFFORT_PREFS_KEY, rememberedModelEffort } from "../src/mode-prefs";
import { bootWebview, dispatch } from "./webview-harness";
import { backends, effortHost } from "./effort-harness";

// Keep the real queue, bound phone parser, renderer echo and adapter code.
// Explicit choices travel from the touch picker through the bound parser.
// Only ACP I/O and external services are replaced.
for (const backend of backends) {
  const cases: { choices: string[], photo?: "restored" | "removed" | "image-only" }[] = [
    { choices: [] }, { choices: ["low"] }, { choices: ["low", "high"] },
  ];
  if (backend.provider === "codex") cases.push(
    { choices: [], photo: "restored" }, { choices: [], photo: "removed" }, { choices: [], photo: "image-only" },
  );
  for (const { choices, photo } of cases) {
    it(backend.provider + " drains one phone queue at " + (choices.join(" then ") || "unchanged effort") + " " + (photo ?? ""), async () => {
      const view = bootWebview({ remote: true });
      try {
        const { session, client, modelId, sessionId, sidebar, remote, receive, values, events, prompts,
          blocksReceived, finish, uninterrupted } = effortHost(backend);
        for (const msg of [
          { type: "initialState", cwd: "/demo", steerByDefault: false, capabilities: HOST_CAPABILITIES },
          sidebar.providerStateMessage(),
          { type: "session", sessionId, provider: backend.provider, currentModelId: modelId, models: client.availableModels },
          { type: "userMessage", text: "working" }, { type: "agentStart" }, { type: "setBusy", value: true, locked: false },
        ]) dispatch(view.window, msg);
        const tap = (selector: string) => {
          const button = view.doc.querySelector<HTMLButtonElement>(selector)!;
          expect(button.disabled).toBe(false);
          view.posted.length = 0;
          for (const type of ["pointerdown", "pointerup"]) button.dispatchEvent(new view.window.PointerEvent(type,
            { bubbles: true, cancelable: true, pointerType: "touch", pointerId: 4, isPrimary: true }) as unknown as Event);
          button.dispatchEvent(new view.window.MouseEvent("click", { bubbles: true, cancelable: true }) as unknown as Event);
          return view.posted.slice();
        };
        const text = photo === "image-only" ? "" : "next";
        const chip = makeImageChip("/demo/example.png", 1, "image/png");
        const image = { index: 1, mimeType: "image/png", data: "AQID" };
        sidebar.readImageChip = vi.fn(async () => image);
        if (photo) {
          session.chips = [chip];
          const item = { type: "queueSend", text, chips: [chip] };
          await receive(item);
          expect(session.queuedSends[0].chips).toEqual([chip]);
          await receive(photo === "removed" ? { type: "clearQueuedSends" } : { type: "clearQueuedSends", restore: true });
          expect(session.queuedSends).toHaveLength(0);
          expect(session.chips).toEqual(photo === "removed" ? [] : [chip]);
          // Identical resubmission. Only a host-owned chip may reach the prompt.
          await receive(item);
        } else await receive({ type: "queueSend", text });
        expect(session.queuedSendRequiresRelay).toBe(true);
        if (choices.length) { tap("#gear-btn"); tap('[data-picker-page="effort"]'); }
        for (const level of choices) {
          const messages = tap('[data-effort="' + level + '"]').filter(m => m.type === "setEffort");
          expect(messages).toHaveLength(1);
          await receive(messages[0]);
          expect(rememberedModelEffort(values[MODEL_EFFORT_PREFS_KEY], backend.provider, modelId)).toBe(level);
        }
        if (choices.length) {
          expect(tap("#gear-btn").filter(m => m.type === "setEffort")).toHaveLength(0);
          dispatch(view.window, { type: "modelChanged", modelId, effort: "high" });
          tap("#gear-btn");
          tap('[data-picker-page="effort"]');
          expect(view.doc.querySelector('[aria-checked="true"][data-effort]')?.getAttribute("data-effort")).toBe(choices.at(-1));
          tap("#gear-btn");
        }
        expect(events).toEqual([]);
        const runningLevel = client.currentReasoningEffort;
        expect(prompts).toEqual([]);
        finish();
        await sidebar.maybeFlushQueuedSends(session);
        const requests = remote.filter(m => m.type === "submitQueuedSend");
        expect(requests).toHaveLength(1);
        dispatch(view.window, requests[0]);
        dispatch(view.window, requests[0]);
        const echoes = view.posted.filter(m => m.type === "send");
        expect(echoes).toHaveLength(1);
        expect(echoes[0].text).toBe(text);
        await receive(echoes[0]);
        await receive(echoes[0]);
        expect(events).toEqual(choices.length ? ["after:" + choices.at(-1), "prompt"] : ["prompt"]);
        expect(prompts).toEqual([choices.at(-1) ?? "high"]);
        expect(session.queuedSends).toHaveLength(0);
        if (photo) {
          const pictures = blocksReceived.filter(b => b.type === "image");
          expect(sidebar.readImageChip).toHaveBeenCalledTimes(photo === "removed" ? 0 : 1);
          expect(pictures).toEqual(photo === "removed" ? [] : [{ type: "image", mimeType: image.mimeType, data: image.data }]);
          if (photo !== "removed") expect(blocksReceived[0].text).toContain("[Image #1]");
        }
        uninterrupted();
        expect(runningLevel).toBe("high");
      } finally { view.window.close(); }
    });
  }
}
