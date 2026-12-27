import { readFileSync } from "node:fs";
import { Window } from "happy-dom";
import { expect, it, vi } from "vitest";

function openEnv() {
  const window = new Window() as any;
  for (const script of ["webview-helpers.js", "env-file.js"]) {
    window.eval(readFileSync(new URL("../media/" + script, import.meta.url), "utf8"));
  }
  const host = window.document.createElement("main") as HTMLElement;
  window.document.body.append(host);
  const entries = [{ id: 0, name: "FIRST", empty: false }, { id: 1, name: "SECOND", empty: false }];
  const request = vi.fn(async (change: { action: string }) => change.action === "reveal"
    ? { ok: true, value: ["demo", "existing"].join("-") }
    : { ok: true, env: { entries: [entries[0], { ...entries[1], name: "SECOND_RENAMED" }], editable: true, revision: "next" } });
  window.GrokEnvFile.render(host, {
    local: true, relPath: ".env.local", listing: { entries, editable: true, revision: "first" }, request,
  });
  const button = (focus: string) => host.querySelector<HTMLButtonElement>(`[data-focus="${focus}"]`)!;
  const field = () => host.querySelector<HTMLInputElement>(".gfp-env-value-input")!;
  const submit = (form: Element) => form.dispatchEvent(new window.Event("submit", { cancelable: true }));
  return { host, button, field, submit, request, window };
}

it("keeps an unfinished replacement while another row is revealed and renamed", async () => {
  const { host, button, field, submit, window } = openEnv();
  button("replace-0").click();
  const replacement = ["demo", "replacement"].join("-");
  field().value = replacement;
  button("eye-1").click();
  await vi.waitFor(() => expect(button("eye-1").getAttribute("aria-label")).toBe("Hide value"));
  expect(field().value === replacement).toBe(true);
  expect(field().type).toBe("password");
  expect(host.textContent?.includes(["demo", "existing"].join("-"))).toBe(true);
  button("more-1").click();
  [...host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(item => item.textContent === "Rename")!.click();
  const rename = host.querySelector<HTMLInputElement>(".gfp-env-edit input:not([type=password])")!;
  rename.value = "SECOND_RENAMED";
  rename.dispatchEvent(new window.Event("input"));
  submit(rename.closest("form")!);
  await vi.waitFor(() => expect(host.textContent).toContain("SECOND_RENAMED"));
  expect(field().value === replacement).toBe(true);
});

it("does not submit an empty replacement over a filled row", () => {
  const { button, field, submit, request } = openEnv();
  button("replace-0").click();
  submit(field().closest("form")!);
  expect(request).not.toHaveBeenCalled();
});

it("holds a multi-line value aside and leaves a copied line break out", () => {
  const { button, field, submit, request, window } = openEnv();
  button("replace-0").click();
  const paste = (text: string) => {
    const event = new window.Event("paste", { cancelable: true });
    event.clipboardData = { getData: () => text };
    field().dispatchEvent(event);
    return event.defaultPrevented;
  };
  expect(paste("one line\r\n")).toBe(false);
  expect(paste("first\nsecond\n")).toBe(true);
  submit(field().closest("form")!);
  expect(request).toHaveBeenCalledWith(expect.objectContaining({ value: "first\nsecond" }));
});
