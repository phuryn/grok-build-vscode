(function () {
  "use strict";

  const defaultFile = ".env.local";
  const namePattern = /^[A-Za-z_]\w{0,255}$/;
  const pathPattern = /^(?:[\p{L}\p{N}_. -]+\/)*\.env(?:\.[\w-]+)*$/iu;
  const outcomePattern = /^<afk-secret-result id="([\w-]+)" name="([A-Za-z_]\w{0,255})" file="([^"<>\r\n]+)" status="(saved|declined)"\/>\r?\n/;
  const savedPattern = /<afk-chat-secret name="([A-Za-z_]\w{0,255})" file="([^"<>\r\n]+)" length="(\d{1,3})">Read this value by name from the file\. Never print or copy the value elsewhere\.<\/afk-chat-secret>/g;
  const parseOutcome = text => {
    const match = outcomePattern.exec(text);
    return match && { id: match[1], name: match[2], file: match[3], status: match[4] };
  };
  const l10nKey = key => key;
  const saveErrors = new Set([
    l10nKey("Check the secret name and environment file in this conversation’s folder."),
    l10nKey("This name appears more than once in the file. Choose a different name."),
    l10nKey("Could not verify the saved value. Try again."),
    l10nKey("Could not safely save the secret. Check the file and try again."),
    l10nKey("This conversation changed. Check where the secret should go and try again."),
    l10nKey("This request has already closed."),
    l10nKey("Some lines could not be read safely. Open the file in your editor to make changes."),
    l10nKey("This value cannot be saved as typed in an environment file."),
    l10nKey("This file changed. Refresh it before trying again."),
    l10nKey("Could not safely update the environment file."),
  ]);
  const note = (mask, { name, file }) =>
    `<afk-chat-secret name="${name}" file="${file}" length="${mask.length}">Read this value by name from the file. Never print or copy the value elsewhere.</afk-chat-secret>`;

  function node(tag, className, value) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (value) element.textContent = value;
    return element;
  }

  function create(options) {
    const { input, composer, messages, l10n, post, uid, confirm, id, draftId = id, draftReady = () => true,
      encrypted, hostOnline, startWorktree,
      agent, computer, onEdit, stageText, addCard, cardTitle, lockIcon, checkIcon } = options;
    const { scan, visiblyHidden } = globalThis.GrokChatSecretFormats;
    const entries = new Map();
    const batches = new Set();
    const requests = new Map();
    const cards = new Map();
    let activeCards;
    let strip;
    let receipt;
    let notice = "";
    let editing = false;
    let rendered = "";
    let attempt = 0;
    let tempName = 0;
    const encryptionNotice = () => l10n("Encrypt this chat to save secrets.");
    const onlineNotice = () => l10n("The computer is offline. Try again when it reconnects.");
    const worktreeNotice = () => l10n("This send would create a new checkout. Choose the current folder, or open the new worktree before saving the key.");
    const unavailable = () => !encrypted() ? encryptionNotice() : !hostOnline() ? onlineNotice() : "";

    function current() {
      return [...input.value.matchAll(visiblyHidden)].map(match => {
        const label = match[0];
        const entry = entries.get(label) ?? [...entries.values()].find(candidate => label.endsWith(candidate.mask));
        if (entry && entry.draft === draftId()) return { entry, start: match.index + label.length - entry.mask.length };
        return { entry: { mask: label }, start: match.index };
      });
    }

    function bookkeep() {
      if (!draftReady()) return;
      // Editing or undoing an uncommitted mask must not resurrect its value.
      const active = new Set(current().map(({ entry }) => entry));
      for (const [label, entry] of entries) {
        if (entry.draft === draftId() && !active.has(entry)) entries.delete(label);
      }
      for (const batch of batches) {
        if (batch.draft === draftId() && !batch.detached && !batch.slots.some(({ label }) => entries.has(label))) {
          batches.delete(batch);
        }
      }
    }

    function moveDraft(from, to) {
      for (const entry of entries.values()) if (entry.draft === from) entry.draft = to;
      for (const batch of batches) if (batch.draft === from) batch.draft = to;
    }

    function hasAttachment() {
      return [...batches].some(batch => batch.draft === draftId());
    }

    function unusedLabel(label) {
      while (entries.has(label)) label += "•";
      return label;
    }

    function request(action, sessionId = id()) {
      if (!sessionId) return Promise.resolve({ status: "failed", reason: l10n("Wait for the conversation to open, then try again.") });
      return new Promise(resolve => {
        const requestId = uid();
        const timeout = setTimeout(() => {
          requests.delete(requestId);
          resolve({ status: "failed", reason: l10n("The computer didn’t confirm the save. Try again.") });
        }, 8000);
        const finish = message => {
          clearTimeout(timeout);
          requests.delete(requestId);
          resolve(message);
        };
        requests.set(requestId, finish);
        try {
          if (post({ type: "chatSecretAction", requestId, sessionId, ...action }) !== false) return;
        } catch { /* a closed view can refuse the live request */ }
        finish({ status: "failed", reason: unavailable() || onlineNotice() });
      });
    }

    function button(label, fn, primary = false) {
      const el = node("button", primary ? "primary" : "", label);
      el.type = "button";
      el.onclick = fn;
      return el;
    }

    function field(parent, label, initial, suggestions) {
      const wrap = node("label", "secret-field");
      wrap.append(node("span", "", label));
      const control = node("input", "confirm-input");
      control.autocomplete = "off";
      control.spellcheck = false;
      control.value = initial;
      wrap.append(control);
      parent.append(wrap);
      if (suggestions) {
        const list = node("datalist");
        list.id = "secret-files-" + uid();
        const fill = files => list.replaceChildren(...files.map(file => {
          const option = node("option");
          option.value = file;
          return option;
        }));
        control.setAttribute("list", list.id);
        wrap.append(list);
        fill(suggestions);
        control.addEventListener("focus", async () => {
          if (!hostOnline()) return;
          const result = await request({ action: "files", ...(pathPattern.test(control.value) ? { file: control.value } : {}) });
          if (result.status === "files") fill(result.files);
        });
      }
      return control;
    }

    async function save(entry, session, stillCurrent) {
      if (!namePattern.test(entry.name) || !pathPattern.test(entry.file)) {
        return l10n("Enter a variable name and a relative environment file, such as .env.local.");
      }
      const { name, file, value, cardId } = entry;
      let acceptGit;
      let revision;
      while (stillCurrent()) {
        const result = await request({ action: "save", name, file, value, cardId, acceptGit, revision }, session);
        if (result.status === "saved") return "";
        if (!stillCurrent()) return l10n("The secret details changed. Try again.");
        if (result.status === "git-warning") {
          if (!await confirm({
            title: l10n("This file could be committed"),
            body: l10n("Git doesn’t ignore {0}, so it could be committed.", file),
            confirmLabel: l10n("Save anyway"),
          })) return l10n("The key wasn’t saved.");
          acceptGit = true;
        } else if (result.status === "exists") {
          if (!await confirm({
            title: l10n("Replace the existing value?"),
            body: l10n("{0} already has a value in {1}. Saving will replace it.", name, file),
            confirmLabel: l10n("Replace value"),
          })) return l10n("The key wasn’t replaced.");
          revision = result.revision;
        } else {
          const key = result.reason;
          return saveErrors.has(key) ? l10n(key) : key || l10n("Could not save the key. Try again.");
        }
      }
      return l10n("The secret details changed. Try again.");
    }

    function remove(item) {
      const { start, entry } = current().find(row => row.entry === item.entry || row.entry.mask === item.entry.mask) ?? item;
      input.setRangeText("", start, start + entry.mask.length, "end");
      entries.delete(entry.mask);
      if (entry.batch && !current().some(row => row.entry.batch === entry.batch)) entry.batch.detached = true;
      notice = "";
      onEdit();
      input.focus();
    }

    function render() {
      const active = current();
      const condition = active.some(({ entry }) => entry.value === undefined && !entry.saved)
        ? l10n("The hidden key is no longer available. Paste it again or remove the mask.")
        : startWorktree() && active.some(({ entry }) => !entry.asText) ? worktreeNotice()
          : active.every(({ entry }) => entry.asText || entry.saved) ? "" : unavailable();
      const signature = JSON.stringify([active.map(({ entry }) => [entry.mask, entry.name, entry.file, entry.asText, entry.saved]),
        notice, condition, editing, agent()]);
      if (signature === rendered) return;
      rendered = signature;
      if (!active.length && !(notice && hasAttachment())) { strip?.remove(); strip = undefined; return; }
      if (!strip) {
        strip = node("section", "secret-strip");
        strip.setAttribute("aria-label", l10n("Hidden keys"));
        composer.prepend(strip);
      }
      strip.replaceChildren();
      const line = node("div", "secret-strip-label");
      const lock = node("span", "secret-icon");
      lock.setAttribute("aria-hidden", "true");
      lock.innerHTML = lockIcon;
      line.append(lock);
      line.append(node("strong", "", active.length === 1 ? l10n("Key hidden") : l10n("Keys hidden")));
      for (const { entry } of active) line.append(node("span", "chat-secret-tag", entry.mask));
      if (active.length) strip.append(line);
      const controls = node("div", "secret-strip-actions");
      const pending = active.filter(({ entry }) => entry.value !== undefined && !entry.asText);
      if (pending.length && !condition) {
        for (const { entry } of pending) {
          strip.append(node("div", "secret-copy", l10n("When you send, it’s saved as {0} in {1}. {2} gets only the name.", entry.name, entry.file, agent())));
        }
      }
      if (active.some(({ entry }) => entry.asText)) {
        strip.append(node("div", "secret-copy", l10n("The selected keys will be sent as text.")));
      }
      if (condition || notice) {
        const status = node("div", "secret-copy", condition || notice);
        status.setAttribute("role", "status");
        strip.append(status);
      }
      if (pending.length) {
        const change = button(editing ? l10n("Done") : l10n("Change name or file"), () => {
          editing = !editing;
          notice = "";
          render();
          (editing ? strip.querySelector("input") : strip.querySelector(".secret-strip-actions button"))?.focus();
        });
        change.setAttribute("aria-expanded", String(editing));
        controls.append(change, button(l10n("Send it as text"), async () => {
          const owned = id();
          if (!await confirm({
            title: l10n("Send the key as text?"),
            body: l10n("{0} and its provider will see the key in this conversation.", agent()),
            confirmLabel: l10n("Send it as text"),
          }) || id() !== owned) return;
          for (const { entry } of pending) entry.asText = true;
          editing = false;
          render();
          input.focus();
        }));
      }
      strip.append(controls);
      if (editing || condition) {
        for (const item of active) {
          const { entry } = item;
          const fields = node("div", "secret-strip-fields");
          fields.setAttribute("role", "group");
          fields.setAttribute("aria-label", entry.mask);
          if (editing && pending.some(row => row.entry === entry)) {
            const name = field(fields, l10n("Name"), entry.name);
            const file = field(fields, l10n("File"), entry.file, [defaultFile]);
            name.oninput = () => { entry.name = name.value.trim(); };
            file.oninput = () => { entry.file = file.value.trim().replaceAll("\\", "/"); };
          }
          fields.append(button(active.length === 1 ? l10n("Remove key") : l10n("Remove {0}", entry.mask), () => remove(item)));
          strip.append(fields);
        }
      }
    }

    function paste(text, long) {
      const found = scan(text);
      if (!found.length) return false;
      receipt?.element.remove();
      receipt = undefined;
      const open = [...cards.values()].filter(card => card.open && card.element.isConnected);
      if (open.length && found.length === 1 && text.trim() === found[0].raw) {
        (open.find(card => card.suggestedName() === found[0].name) ?? open.at(-1)).put(found[0].value);
        return true;
      }
      const draft = draftId();
      const batch = long ? { draft, text: "", slots: [] } : undefined;
      const replacing = current().filter(({ entry }) => entry.value === undefined && !entry.saved);
      const selectedNames = new Set(current().map(({ entry }) => entry.name));
      const recovered = [];
      let safe = "";
      let pos = 0;
      const labels = [];
      for (const item of found) {
        const recovering = replacing.find(candidate => candidate.entry.mask.startsWith(item.mask) &&
          !recovered.some(row => row.entry === candidate.entry));
        const label = unusedLabel(recovering?.entry.mask ?? item.mask);
        const suggested = item.name || "TEMP_KEY_" + ++tempName;
        let name = suggested;
        if (!item.assignedName) for (let i = 2; selectedNames.has(name); i++) name = suggested + "_" + i;
        selectedNames.add(name);
        const entry = { draft, mask: label, name, file: defaultFile, value: item.value, raw: item.raw, batch };
        entries.set(label, entry);
        labels.push(label);
        safe += text.slice(pos, item.start);
        batch?.slots.push({ start: safe.length, end: safe.length + label.length, label });
        safe += label;
        pos = item.end;
        if (recovering) {
          const before = text.slice(0, item.start).split(/\r?\n/).at(-1);
          const sameAssignment = item.assignedName && before.trimStart().startsWith(item.name) &&
            input.value.slice(0, recovering.start).endsWith(before);
          recovered.push({ ...recovering, assignmentLength: sameAssignment ? before.length : 0 });
        }
      }
      // For a long paste keep the protected attachment in memory until its keys
      // have been saved. The draft keeps only its masks, as for a short paste.
      if (batch) {
        batch.text = safe + text.slice(pos);
        batches.add(batch);
      }
      const onlyRecoveredKey = !batch && recovered.length === 1 && found.length === 1 &&
        !text.slice(pos).trim() && (!text.slice(0, found[0].start).trim() || recovered[0].assignmentLength > 0);
      if (onlyRecoveredKey) {
        const { start, entry } = recovered[0];
        input.setRangeText(labels[0], start, start + entry.mask.length, "end");
      } else {
        for (const { start, entry, assignmentLength } of recovered.sort((a, b) => b.start - a.start)) {
          input.setRangeText("", start - assignmentLength, start + entry.mask.length, "preserve");
        }
        input.setRangeText(batch ? labels.join(" ") : safe + text.slice(pos), input.selectionStart, input.selectionEnd, "end");
      }
      notice = "";
      onEdit();
      return true;
    }

    function gate(resume) {
      const active = current();
      const draft = draftId();
      const attachments = [...batches].filter(batch => batch.draft === draft);
      if (!active.length && !attachments.length) return false;
      if (active.some(({ entry }) => entry.value === undefined && !entry.saved)) { render(); return true; }
      const protectedPaste = active.some(({ entry }) => !entry.asText);
      if (startWorktree() && protectedPaste) { render(); return true; }
      if (!attachments.length && active.every(({ entry }) => entry.saved || entry.asText)) return false;
      const needsSave = active.some(({ entry }) => !entry.saved && !entry.asText);
      if ((needsSave && unavailable()) || !hostOnline()) {
        notice = !hostOnline() ? onlineNotice() : unavailable();
        render();
        return true;
      }
      const session = id();
      if (draft && draft !== session) return true;
      const text = input.value;
      const job = ++attempt;
      const stillCurrent = () => job === attempt && draft === draftId() && session === id() && text === input.value &&
        (!protectedPaste || !startWorktree());
      void (async () => {
        const destinations = new Map();
        for (const { entry } of active) {
          if (entry.asText) continue;
          const target = JSON.stringify([entry.file, entry.name]);
          if (destinations.has(target) && destinations.get(target) !== entry) {
            notice = l10n("Choose a different name or file for each key.");
            render();
            return;
          }
          destinations.set(target, entry);
        }
        for (const { entry } of active) {
          if (entry.saved || entry.asText) continue;
          const { name, file } = entry;
          const unchanged = () => stillCurrent() && name === entry.name && file === entry.file && !entry.asText;
          const error = await save(entry, session, unchanged);
          if (!unchanged()) return;
          if (error) { notice = error; render(); return; }
          entry.saved = true;
          delete entry.value;
          delete entry.raw;
        }
        for (const batch of attachments) {
          let body = "";
          let pos = 0;
          for (const { start, end, label } of batch.slots) {
            const entry = active.find(row => row.entry.batch === batch && row.entry.mask === label)?.entry;
            body += batch.text.slice(pos, start) + (entry ? label : "");
            pos = end;
          }
          body += batch.text.slice(pos);
          if (!body) { batches.delete(batch); continue; }
          batch.staging ??= stageText(body, session).finally(() => { delete batch.staging; });
          const staged = await batch.staging;
          if (staged) batches.delete(batch);
          if (!stillCurrent()) return;
          if (!staged) { notice = l10n("Could not attach the pasted text. Press Send to try again."); render(); return; }
        }
        if (stillCurrent()) {
          notice = "";
          const saved = [...destinations.values()];
          if (saved.length) {
            receipt?.element.remove();
            const name = saved[0].name;
            const file = saved[0].file;
            const element = node("div", "secret-save-receipt", saved.length === 1
              ? l10n("{0} saved in {1}", name, file) : l10n("Keys saved in their environment files."));
            element.setAttribute("role", "status");
            composer.before(element);
            receipt = { element, session };
            setTimeout(() => element.remove(), 6000);
          }
          resume();
        }
      })();
      return true;
    }

    function wire(text) {
      const owned = new Map(current().map(({ entry }) => [entry.mask, entry]));
      return text.replace(visiblyHidden, label => {
        const entry = owned.get(label) ?? [...owned.values()].find(candidate => label.endsWith(candidate.mask));
        if (!entry) return label;
        const prefix = label.slice(0, -entry.mask.length);
        if (entry.asText) return prefix + entry.raw;
        return entry.saved ? label + note(entry.mask, entry) : label;
      });
    }

    function restore(wire) {
      let text = "";
      let pos = 0;
      for (const match of wire.matchAll(savedPattern)) {
        const start = match.index - Number(match[3]);
        const mask = wire.slice(start, match.index);
        if (start < pos || !/^[\w.-]+•{4,}$/.test(mask)) continue;
        const draft = draftId();
        const [, name, file] = match;
        const existing = entries.get(mask);
        const same = existing?.saved && existing.draft === draft && existing.name === name && existing.file === file;
        const label = same ? mask : unusedLabel(mask);
        if (!same) entries.set(label, { draft, name, file, mask: label, saved: true });
        text += wire.slice(pos, start) + label + note(label, { name, file });
        pos = match.index + match[0].length;
      }
      return text + wire.slice(pos);
    }

    function showOutcome(outcome, asTurn = false) {
      const existing = cards.get(outcome.id);
      const el = existing?.element?.isConnected ? existing.element : node("div");
      const focus = el.contains(document.activeElement);
      el.className = "card question resolved secret-card";
      el.replaceChildren();
      const title = cardTitle(el, outcome.status === "saved"
        ? l10n("{0} saved in {1}", outcome.name, outcome.file)
        : l10n("{0} wasn’t given", outcome.name));
      if (outcome.status === "saved") {
        const check = node("span", "secret-icon");
        check.setAttribute("aria-hidden", "true");
        check.innerHTML = checkIcon;
        title.prepend(check);
      }
      el.tabIndex = -1;
      el.setAttribute("role", "status");
      if (!asTurn) cards.set(outcome.id, { element: el, open: false });
      else cards.delete(outcome.id);
      const turn = asTurn && el.isConnected ? node("div") : el;
      if (asTurn) {
        turn.classList.add("agent-message-turn");
        turn.hidden = turn !== el;
      }
      if (!turn.isConnected) addCard(turn);
      if (focus) el.focus();
      return turn;
    }

    function openCard(card, session) {
      const el = node("form", "card question secret-card");
      const title = cardTitle(el, l10n("{0} needs a secret", agent()));
      title.id = "secret-title-" + card.id;
      el.setAttribute("aria-labelledby", title.id);
      const body = node("div", "question-block secret-card-fields");
      body.append(node("div", "secret-copy", l10n("{0} says: {1}", agent(), card.reason)));
      const destination = node("div", "secret-destination-fields");
      const name = field(destination, l10n("Name"), card.name);
      const file = field(destination, l10n("File"), card.file, card.files);
      body.append(destination);
      const value = field(body, l10n("Value"), "");
      value.type = "password";
      value.autocomplete = "new-password";
      value.placeholder = l10n("Paste the key");
      // A password field drops line breaks, so a multi-line key is held here
      // and the field shows only its dots.
      let multiline = "";
      const secret = () => multiline || value.value;
      const copy = node("div", "secret-copy secret-card-note");
      const lock = node("span", "secret-icon");
      lock.setAttribute("aria-hidden", "true");
      lock.innerHTML = lockIcon;
      copy.append(lock, node("span", "", l10n("Goes to the file on {0}, not to the chat. {1} is told only that it was saved.", computer(), agent())));
      const status = node("div", "secret-copy");
      status.setAttribute("role", "status");
      body.append(copy, status);
      el.append(body);
      const actions = node("div", "card-actions");
      let action = 0;
      const saveButton = button(l10n("Save secret"), null, true);
      saveButton.type = "submit";
      const refresh = (error = "") => {
        saveButton.disabled = !encrypted() || !secret();
        status.textContent = error || unavailable();
      };
      function put(next) {
        const text = next.trim();
        if (text.length > 65536) { refresh(l10n("This value is too long to save.")); return; }
        multiline = text.includes("\n") ? text : "";
        value.value = multiline ? "•".repeat(24) : text;
        refresh();
      }
      value.addEventListener("paste", event => {
        const next = event.clipboardData?.getData("text/plain").replace(/\r\n/g, "\n").trim();
        if (!next?.includes("\n")) return;
        event.preventDefault();
        put(next);
      });
      for (const field of [name, file]) field.addEventListener("paste", event => {
        const text = event.clipboardData?.getData("text/plain");
        const found = text && scan(text);
        if (found?.length !== 1 || found[0].raw !== text.trim()) return;
        event.preventDefault();
        put(found[0].value);
        value.focus();
      });
      value.addEventListener("input", () => {
        if (multiline) { multiline = ""; value.value = ""; }
        refresh();
      });
      const decline = button(l10n("Don’t give it"), async () => {
        const result = await request({ action: "decline", cardId: card.id }, session);
        if (result.status !== "declined" && el.isConnected) refresh(result.reason);
      });
      actions.append(saveButton, decline);
      el.append(actions);
      el.onsubmit = async event => {
        event.preventDefault();
        const typed = secret().trim();
        if (!encrypted() || !typed) return;
        const next = ++action;
        const entry = { name: name.value.trim(), file: file.value.trim().replaceAll("\\", "/"), value: typed, cardId: card.id };
        const error = await save(entry, session, () => next === action && el.isConnected && session === id() &&
          name.value.trim() === entry.name && file.value.trim().replaceAll("\\", "/") === entry.file && secret().trim() === entry.value);
        if (el.isConnected && error) refresh(error);
      };
      refresh();
      return { element: el, open: true, put, refresh, suggestedName: () => name.value, set(next) {
        if (card.reason !== next.reason) body.firstChild.textContent = l10n("{0} says: {1}", agent(), next.reason);
        if (file.value === card.file) file.value = next.file;
        card = next;
      } };
    }

    function sync(message) {
      const session = message.sessionId;
      if (session !== id()) return;
      activeCards = session;
      const present = new Set(message.cards.map(card => card.id));
      for (const [key, card] of cards) {
        if (!present.has(key)) { card.element.remove(); cards.delete(key); }
      }
      for (const card of message.cards) {
        if (card.status !== "open") { showOutcome(card); continue; }
        const old = cards.get(card.id);
        if (old?.open && messages.contains(old.element)) { old.set(card); continue; }
        const added = openCard(card, session);
        cards.set(card.id, added);
        addCard(added.element);
      }
    }

    return {
      paste, gate, wire, restore, sync, showOutcome, moveDraft, hasAttachment,
      result: message => requests.get(message.requestId)?.(message),
      refresh() {
        if (receipt && receipt.session !== id()) {
          receipt.element.remove();
          receipt = undefined;
        }
        if (activeCards && activeCards !== id()) {
          for (const card of cards.values()) card.element.remove();
          cards.clear();
        }
        bookkeep();
        render();
        for (const card of cards.values()) if (card.open) card.refresh();
      },
    };
  }

  globalThis.GrokChatSecrets = { create, parseOutcome };
})();
