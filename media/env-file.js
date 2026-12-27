(function (root) {
  "use strict";

  const l10n = (key, ...args) => root.GrokWebviewHelpers.l10n(key, ...args);
  const l10nKey = key => key;
  const changed = l10nKey("This file changed. Refresh it before trying again.");
  const badName = l10nKey("Use letters, digits and underscores, starting with a letter or underscore.");
  const needsEncryption = l10nKey("Encrypt this chat to add or replace values.");
  const reconnecting = l10nKey("Reconnecting. Try again in a moment.");
  const errorKeys = [changed, badName, needsEncryption, reconnecting,
    l10nKey("A key with that name already exists."),
    l10nKey("This value cannot be saved as typed in an environment file."),
    l10nKey("This change would make the environment file unreadable."),
    l10nKey("The change was saved. Refresh the file to see its keys."),
    l10nKey("Could not safely update the environment file."),
    l10nKey("Could not copy to the clipboard."),
    l10nKey("Could not finish the key change. Try again."),
  ];
  const namePattern = /^[A-Za-z_][A-Za-z0-9_]{0,255}$/;
  const icons = {
    lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
    eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
    eyeOff: '<path d="m3 3 18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9 5.5a11 11 0 0 1 3-.5c6 0 10 7 10 7a20 20 0 0 1-3 3.6M6 7.5A20 20 0 0 0 2 12s4 7 10 7a11 11 0 0 0 4-.8"/>',
    more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
    rename: '<path d="m13 6 5 5M4 20l5-1 11-11a2 2 0 0 0-4-4L5 15z"/>',
    remove: '<path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
  };

  function isEnvPath(file) {
    const name = String(file || "").split(/[\\/]/).at(-1)?.split(":", 1)[0].replace(/[. ]+$/, "") || "";
    return /^\.env(?:\.|$)/i.test(name) && !/\.(?:example|sample|template|dist)$/i.test(name);
  }

  function paintIcon(element, icon) {
    element.insertAdjacentHTML("afterbegin", '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + icons[icon] + '</svg>');
  }

  function render(host, opts) {
    const doc = host.ownerDocument;
    const main = doc.createElement("div");
    main.className = "gfp-env";
    host.classList.add("gfp-env-body");
    host.replaceChildren(main);
    const local = opts.local === true;
    let listing = opts.listing;
    const forms = new Map();
    let shown;
    let revealSequence = 0;
    let notice = "";
    let activeMenu;

    function element(tag, cls, label) {
      const el = doc.createElement(tag);
      if (cls) el.className = cls;
      if (label) el.textContent = label;
      return el;
    }

    function button(label, cls, action, icon, iconOnly = false) {
      const el = element("button", cls, iconOnly ? "" : label);
      el.type = "button";
      if (iconOnly) { el.setAttribute("aria-label", label); el.title = label; }
      if (icon) paintIcon(el, icon);
      if (action) el.addEventListener("click", action);
      return el;
    }

    function canWrite() { return listing?.editable && typeof opts.request === "function"; }
    function canSendValue() { return canWrite() && (local || opts.encrypted?.() === true); }
    function hideValue() { shown = undefined; revealSequence++; }

    async function request(change) {
      try { return await opts.request({ ...change, revision: listing.revision, relPath: opts.relPath }); }
      catch { return { ok: false }; }
    }

    function failure(result) {
      const key = errorKeys.find(key => key === result.reason);
      notice = key ? l10n(key) : result.reason || l10n("Could not finish the key change. Try again.");
      const status = main.querySelector("[role=status]");
      status.textContent = notice;
      if (opts.refresh && result.reason === changed) {
        status.append(" ", button(l10n("Refresh"), "gfp-changes-secondary", opts.refresh));
      }
    }

    function finish(result, restoreFocus, removed) {
      if (!main.isConnected) return;
      if (!result.ok || !result.env) { failure(result); return; }
      listing = result.env;
      opts.onListing?.(listing);
      if (removed !== undefined) {
        const previous = [...forms];
        forms.clear();
        for (const [id, form] of previous) {
          if (id === removed) continue;
          if (id !== null && id > removed) {
            form.entry = listing.entries[id - 1];
            forms.set(id - 1, form);
          } else forms.set(id, form);
        }
      }
      hideValue();
      notice = l10n("Key change saved.");
      paint(restoreFocus);
    }

    async function reveal(entry, forClipboard) {
      if (!local || !opts.request) return;
      if (!forClipboard && shown?.id === entry.id) { hideValue(); paint("eye-" + entry.id); return; }
      const seq = ++revealSequence;
      const result = await request({ action: "reveal", id: entry.id });
      if (seq !== revealSequence || !main.isConnected) return;
      if (!result.ok || typeof result.value !== "string") { failure(result); return; }
      if (forClipboard) { await copy(result.value); return; }
      shown = { id: entry.id, value: result.value };
      paint("eye-" + entry.id);
    }

    async function copy(value) {
      try { await root.navigator.clipboard.writeText(value); }
      catch { failure({ reason: "Could not copy to the clipboard." }); }
    }

    async function remove(entry) {
      const revision = listing.revision;
      const confirmed = await opts.confirm({
        title: l10n("Remove {0}?", entry.name),
        body: l10n("This removes the key from {0} and deletes any value it has. You can’t undo this.", opts.relPath.split(/[\\/]/).at(-1)),
        actions: [{ id: "remove", label: l10n("Remove"), danger: true }],
      });
      if (!main.isConnected) return;
      if (confirmed !== "remove") {
        main.querySelector(`[data-focus="more-${entry.id}"]`)?.focus();
        return;
      }
      if (listing.revision !== revision) { failure({ reason: changed }); return; }
      finish(await request({ action: "remove", id: entry.id }), "add", entry.id);
    }

    function showMenu(anchor, entry) {
      if (activeMenu?.anchor === anchor) { activeMenu.close(true); return; }
      activeMenu?.close(false);
      const menu = element("div", "gfp-menu gfp-env-menu");
      if (root.matchMedia?.("(hover: none) and (pointer: coarse)").matches) menu.classList.add("gfp-touch-menu");
      menu.setAttribute("popover", "auto");
      menu.setAttribute("role", "menu");
      function close(restore) {
        menu.remove();
        if (activeMenu?.anchor === anchor) activeMenu = undefined;
        anchor.setAttribute("aria-expanded", "false");
        if (restore) anchor.focus({ preventScroll: true });
      }
      function item(label, icon, run, disabled, danger) {
        const el = button(label, "gfp-menu-item" + (danger ? " danger" : ""), () => {
          close(true);
          void run();
        }, icon);
        el.disabled = !!disabled;
        el.tabIndex = -1;
        el.setAttribute("role", "menuitem");
        menu.append(el);
      }
      if (local && !entry.empty && opts.request) item(l10n("Copy value"), "copy", () => reveal(entry, true));
      item(l10n("Copy name"), "copy", () => copy(entry.name));
      item(l10n("Rename"), "rename", () => startEdit("rename", entry), !canWrite());
      item(l10n("Remove"), "remove", () => remove(entry), !canWrite(), true);
      const items = [...menu.querySelectorAll("button:not(:disabled)")];
      menu.addEventListener("keydown", event => {
        const index = items.indexOf(doc.activeElement);
        if (event.key === "Escape" || event.key === "Tab") {
          if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); }
          close(true);
          return;
        }
        const next = { ArrowDown: (index + 1) % items.length, ArrowUp: (index + items.length - 1) % items.length,
          Home: 0, End: items.length - 1 }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        items[next].focus();
      });
      menu.addEventListener("toggle", event => { if (event.newState === "closed") close(false); });
      main.append(menu);
      activeMenu = { anchor, close };
      anchor.setAttribute("aria-expanded", "true");
      menu.showPopover();
      const rect = anchor.getBoundingClientRect();
      menu.style.left = Math.max(4, rect.right - menu.offsetWidth) + "px";
      menu.style.top = (rect.bottom + menu.offsetHeight <= root.innerHeight ? rect.bottom + 4
        : Math.max(4, rect.top - menu.offsetHeight - 4)) + "px";
      items[0].focus();
    }

    function startEdit(action, entry) {
      hideValue();
      const form = { entry };
      form.element = editForm(action, form);
      forms.set(entry?.id ?? null, form);
      notice = "";
      paint();
      form.element.querySelector("input").focus();
    }

    function editForm(action, form) {
      const { entry } = form;
      const editing = element("form", "gfp-env-row gfp-env-edit");
      const nameLabel = action === "replace" ? null : element("label", "", l10n("Key name"));
      const name = element("input", "confirm-input");
      const valueLabel = action === "rename" ? null : element("label", "", l10n("New value"));
      const value = element("input", "confirm-input gfp-env-value-input");
      value.type = "password";
      name.autocomplete = "off";
      value.autocomplete = "new-password";
      name.spellcheck = value.spellcheck = false;
      name.maxLength = 256;
      value.maxLength = 65536;
      let multiline = "";
      const enteredValue = () => multiline || value.value;
      value.addEventListener("paste", event => {
        // A copied line often brings its line break, which isn't part of the value.
        const pasted = event.clipboardData?.getData("text/plain").replace(/\r\n/g, "\n").replace(/^[\r\n]+|[\r\n]+$/g, "");
        if (!pasted || (!multiline && !/[\r\n]/.test(pasted))) return;
        event.preventDefault();
        const previous = enteredValue();
        const start = multiline ? 0 : value.selectionStart;
        const end = multiline ? previous.length : value.selectionEnd;
        const next = previous.slice(0, start) + pasted + previous.slice(end);
        if (next.length > value.maxLength) {
          failure({ reason: "This value cannot be saved as typed in an environment file." });
          return;
        }
        multiline = /[\r\n]/.test(next) ? next : "";
        value.value = multiline ? "•".repeat(24) : next;
      });
      value.addEventListener("input", () => {
        if (multiline) { multiline = ""; value.value = ""; }
      });
      if (entry) editing.append(element("div", "gfp-env-name", entry.name));
      if (nameLabel) {
        name.value = entry?.name ?? "";
        name.required = true;
        nameLabel.append(name);
        editing.append(nameLabel);
      }
      if (valueLabel) {
        value.required = action === "replace";
        valueLabel.append(value);
        editing.append(valueLabel);
      }
      const close = () => forms.delete(form.entry?.id ?? null);
      const cancel = () => {
        close();
        notice = "";
        paint(entry ? (action === "rename" ? "more-" : "replace-") + form.entry.id : "add");
      };
      const actions = element("div", "gfp-env-form-actions");
      const submit = button(action === "rename" ? l10n("Rename") : action === "add" ? l10n("Add a key") :
        entry.empty ? l10n("Add value") : l10n("Replace value"), "gfp-changes-primary");
      submit.type = "submit";
      actions.append(button(l10n("Cancel"), "gfp-changes-secondary", cancel), submit);
      editing.append(actions);
      editing.addEventListener("keydown", event => {
        if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); cancel(); }
      });
      editing.addEventListener("submit", async event => {
        event.preventDefault();
        if (!canWrite() || (valueLabel && !canSendValue())) { failure({ reason: opts.connecting?.() ? reconnecting : needsEncryption }); return; }
        if (nameLabel && !namePattern.test(name.value)) {
          failure({ reason: badName });
          name.focus();
          return;
        }
        const id = form.entry?.id;
        const replacement = enteredValue();
        if (action === "replace" && !replacement) { value.focus(); return; }
        const change = { action, ...(entry && { id }), ...(nameLabel && { name: name.value }),
          ...(valueLabel && { value: replacement }) };
        const result = await request(change);
        if (!main.isConnected) return;
        if (result.ok && editing.isConnected && enteredValue() === replacement && (!nameLabel || name.value === change.name)) close();
        finish(result, action === "add" ? "add" : "replace-" + id);
      });
      return editing;
    }

    function privacyNote() {
      const desk = opts.hostName?.() || l10n("your computer");
      if (local) return l10n("Values are hidden. Only this computer can show one.");
      return opts.encrypted?.() ? l10n("Values stay on {0}. From here you can replace one, not read it.", desk)
        : opts.connecting?.() ? l10n("Values stay on {0}. Reconnecting. You can add or replace values once connected.", desk)
        : l10n("Values stay on {0}. Encrypt this chat to add or replace values.", desk);
    }

    function paint(focus) {
      activeMenu?.close(false);
      main.replaceChildren();
      const note = element("div", "gfp-env-note");
      paintIcon(note, "lock");
      note.append(element("span", "", listing ? privacyNote() : l10n("Update the app on your computer to manage this file here.")));
      main.append(note);
      if (!listing) return;
      if (!listing.editable) main.append(element("div", "gfp-env-note", l10n("Some lines could not be read safely. Open the file in your editor to make changes.")));
      const status = element("div", "gfp-env-status", notice);
      status.setAttribute("role", "status");
      main.append(status);
      if (!listing.entries.length && !forms.size) main.append(element("div", "gfp-env-note", l10n("No keys yet")));
      for (const entry of listing.entries) {
        const form = forms.get(entry.id);
        if (form) { main.append(form.element); continue; }
        const row = element("div", "gfp-env-row");
        const open = shown?.id === entry.id;
        row.append(element("div", "gfp-env-name", entry.name),
          element("div", "gfp-env-value", open ? shown.value : entry.empty ? l10n("No value yet") : "••••••••"));
        if (!open && !entry.empty) row.lastChild.setAttribute("aria-label", l10n("Value hidden"));
        const actions = element("div", "gfp-env-actions");
        if (local && !entry.empty && opts.request) {
          const eye = button(open ? l10n("Hide value") : l10n("Show value"), "gfp-icon-button", () => reveal(entry, false), open ? "eyeOff" : "eye", true);
          eye.dataset.focus = "eye-" + entry.id;
          actions.append(eye);
        }
        const replace = button(entry.empty ? l10n("Add value") : l10n("Replace"), "gfp-changes-secondary", () => startEdit("replace", entry));
        replace.disabled = !canSendValue();
        replace.dataset.focus = "replace-" + entry.id;
        replace.dataset.envWrite = "";
        const menu = button(l10n("More for {0}", entry.name), "gfp-icon-button", () => showMenu(menu, entry), "more", true);
        menu.setAttribute("aria-haspopup", "menu");
        menu.setAttribute("aria-expanded", "false");
        menu.dataset.focus = "more-" + entry.id;
        actions.append(replace, menu);
        row.append(actions);
        main.append(row);
      }
      const addForm = forms.get(null);
      if (addForm) main.append(addForm.element);
      const footer = element("div", "gfp-env-footer");
      const add = button(l10n("Add a key"), "gfp-changes-secondary", () => startEdit("add"), "plus");
      add.disabled = !canSendValue();
      add.dataset.focus = "add";
      add.dataset.envWrite = "";
      if (!addForm) footer.append(add);
      main.append(footer);
      if (focus) main.querySelector(`[data-focus="${focus}"]`)?.focus();
    }

    paint();
    return {
      editing: () => forms.size > 0,
      clear() {
        hideValue();
        forms.clear();
        paint();
      },
      encryptionChanged() {
        if (!listing || !main.isConnected || local) return;
        main.querySelector(".gfp-env-note span").textContent = privacyNote();
        for (const control of main.querySelectorAll("[data-env-write], .gfp-env-edit:has(.gfp-env-value-input) button[type=submit]")) {
          control.disabled = !canSendValue();
        }
      },
    };
  }

  root.GrokEnvFile = { isEnvPath, render };
})(globalThis);
