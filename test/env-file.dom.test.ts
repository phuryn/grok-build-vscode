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
  const entries = ["FIRST", "SECOND", "THIRD"].map((name, id) => ({ id, name, empty: false }));
  const request = vi.fn(async (change: { action: string }) => change.action === "reveal"
    ? { ok: true, value: ["demo", "existing"].join("-") }
    : { ok: true, env: { entries: change.action === "remove"
      ? entries.slice(1).map((entry, id) => ({ ...entry, id }))
      : entries.map(entry => entry.id === 1 ? { ...entry, name: "SECOND_RENAMED" } : entry),
      editable: true, revision: "next" } });
  window.GrokEnvFile.render(host, {
    local: true, relPath: ".env.local", listing: { entries, editable: true, revision: "first" }, request,
    confirm: async () => "remove",
  });
  const button = (focus: string) => host.querySelector<HTMLButtonElement>(`[data-focus="${focus}"]`)!;
  const field = () => host.querySelector<HTMLInputElement>(".gfp-env-value-input")!;
  const submit = (form: Element) => form.dispatchEvent(new window.Event("submit", { cancelable: true }));
  return { host, button, field, submit, request, window };
}

it.each([true, false])("uses the shared menu treatment on a coarse touch pointer (%s)", touch => {
  const { host, button, window } = openEnv();
  window.matchMedia = () => ({ matches: touch });
  button("more-0").click();
  expect(host.querySelector("[role=menu]")?.classList.contains("gfp-touch-menu")).toBe(touch);
});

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

it("normalizes CRLF inside a multi-line value and leaves copied edge breaks out", () => {
  const { button, field, submit, request, window } = openEnv();
  button("replace-0").click();
  const paste = (text: string) => {
    const event = new window.Event("paste", { cancelable: true });
    event.clipboardData = { getData: () => text };
    field().dispatchEvent(event);
    return event.defaultPrevented;
  };
  expect(paste("one line\r\n")).toBe(false);
  expect(paste("\r\nfirst\r\nsecond\r\n")).toBe(true);
  submit(field().closest("form")!);
  expect(request.mock.calls.some(([change]) => (change as { value?: string }).value === "first\nsecond")).toBe(true);
});

it("keeps a single-line correction pasted over a held multi-line value", () => {
  const { button, field, submit, request, window } = openEnv();
  button("replace-0").click();
  const paste = (text: string) => {
    const event = new window.Event("paste", { cancelable: true });
    event.clipboardData = { getData: () => text };
    field().dispatchEvent(event);
    return event.defaultPrevented;
  };
  expect(paste("first\nsecond")).toBe(true);
  field().select();
  if (!paste("corrected\r\n")) {
    field().value = "corrected";
    field().dispatchEvent(new window.Event("input"));
  }
  submit(field().closest("form")!);
  expect(request.mock.calls.some(([change]) => (change as { value?: string }).value === "corrected")).toBe(true);
});

it("keeps other unfinished forms when removing an earlier row", async () => {
  const { host, button } = openEnv();
  button("replace-2").click();
  button("replace-1").click();
  const forms = [...host.querySelectorAll<HTMLInputElement>(".gfp-env-value-input")];
  forms[0].value = ["demo", "second"].join("-");
  forms[1].value = ["demo", "third"].join("-");
  button("more-0").click();
  [...host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(item => item.textContent === "Remove")!.click();
  await vi.waitFor(() => expect(host.textContent?.includes("FIRST")).toBe(false));
  expect([...host.querySelectorAll(".gfp-env-value-input")].every((field, id) => field === forms[id])).toBe(true);
  expect(host.querySelectorAll(".gfp-env-value-input")).toHaveLength(2);
});
