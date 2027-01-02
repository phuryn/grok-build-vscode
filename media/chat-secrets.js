(function () {
  "use strict";

  const defaultFile = ".env.local";
  const namePattern = /^[A-Za-z_]\w{0,255}$/;
  const pathPattern = /^(?:[\p{L}\p{N}_. -]+\/)*\.env(?:\.[\w-]+)*$/iu;
  const outcomePattern = /^<afk-secret-result id="([\w-]+)" name="([A-Za-z_]\w{0,255})" file="([^"<>\r\n]+)" status="(saved|declined)"\/>\r?\n/;
  const savedPattern = /<afk-chat-secret name="([A-Za-z_]\w{0,255})" file="([^"<>\r\n]+)" length="(\d{1,3})">[^<>\r\n]+<\/afk-chat-secret>/g;
  const tempNamePattern = /^TEMP_KEY_([1-9]\d*)$/;
  const assignment = /^(?:export[ \t]+)?([A-Za-z_]\w*)[ \t]*=[ \t]*(["']?)$/;
  const lineStart = (text, start) => start ? text.lastIndexOf("\n", start - 1) + 1 : 0;
  const parseOutcome = text => {
    const match = outcomePattern.exec(text);
    return match && { id: match[1], name: match[2], file: match[3], status: match[4] };
  };
  const l10nKey = key => key;
  const saveErrors = new Set([
    l10nKey("Check the secret name and environment file in this chat’s folder."),
    l10nKey("This name appears more than once in the file. Choose a different name."),
    l10nKey("Could not verify the saved value. Try again."),
    l10nKey("Could not safely save the secret. Check the file and try again."),
    l10nKey("This chat changed. Check where the secret should go and try again."),
    l10nKey("This request has already closed."),
    l10nKey("Some lines could not be read safely. Open the file in your editor to make changes."),
    l10nKey("This value cannot be saved as typed in an environment file."),
    l10nKey("This file changed. Refresh it before trying again."),
    l10nKey("Could not safely update the environment file."),
  ]);
  const note = (mask, { name, file }) =>
    `<afk-chat-secret name="${name}" file="${file}" length="${mask.length}">` + (tempNamePattern.test(name)
      ? "Rename the variable in place to a fitting name by editing only its name. Never read, print, or copy its value. Ask what the key is for if the conversation does not say."
      : "Read this value by name from the file. Never print or copy the value elsewhere.") + "</afk-chat-secret>";

  function node(tag, className, value) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (value) element.textContent = value;
    return element;
  }

  function create(options) {
    const { input, composer, messages, l10n, post, uid, confirm, id, draftId = id, draftReady = () => true, cardSession = draftId,
      encrypted, connecting, hostOnline, startWorktree,
      agent, computer, onEdit, addCard, cardTitle, lockIcon, checkIcon } = options;
    const { scan, visiblyHidden, maskSuffix } = globalThis.GrokChatSecretFormats;
    const entries = new Map();
    const dismissed = new Map();
    const requests = new Map();
    const cards = new Map();
    let activeCards;
    let strip;
    let list;
    let status;
    let receipt;
    let notice = "";
    let editing;
    let rendered = "";
    let attempt = 0;
    const encryptionNotice = () => connecting?.() ? l10n("Reconnecting. You can save this once connected.") : l10n("Encrypt this chat to save secrets.");
    const onlineNotice = () => l10n("The computer is offline. Try again when it reconnects.");
    const worktreeNotice = () => l10n("This send would create a new checkout. Choose the current folder, or open the new worktree before saving the key.");
    const unavailable = () => !encrypted() ? encryptionNotice() : !hostOnline() ? onlineNotice() : "";

    function current(distinct = false, text = input.value, draft = draftId()) {
      const seen = distinct ? new Set() : null;
      return [...text.matchAll(visiblyHidden)].flatMap(match => {
        const label = match[0];
        const entry = entries.get(label) ?? [...entries.values()].find(candidate => label.endsWith(candidate.mask));
        if (entry && entry.draft === draft) {
          if (seen?.has(entry)) return [];
          seen?.add(entry);
          return [{ entry, start: match.index + label.length - entry.mask.length }];
        }
        return [{ entry: { mask: label }, start: match.index }];
      });
    }

    function bookkeep() {
      if (!draftReady()) return;
      // Editing or undoing an uncommitted mask must not resurrect its value.
      const active = new Set(current().map(({ entry }) => entry));
      for (const [label, entry] of entries) {
        if (entry.draft === draftId() && !active.has(entry)) entries.delete(label);
      }
      if (!input.value) dismissed.delete(draftId());
    }

    function moveDraft(from, to) {
      if (from === to) return;
      for (const entry of entries.values()) {
        if (entry.draft === from) entry.draft = to;
      }
      if (dismissed.has(from)) {
        dismissed.set(to, new Set([...(dismissed.get(to) ?? []), ...dismissed.get(from)]));
        dismissed.delete(from);
      }
    }

    function unusedLabel(label, reserved) {
      const base = label.replace(maskSuffix, "");
      for (let i = 2; entries.has(label) || reserved.has(label); i++) {
        label = base + "(" + i + ")••••";
      }
      return label;
    }

    function request(action, sessionId = id()) {
      if (!sessionId) return Promise.resolve({ status: "failed", reason: l10n("Wait for the chat to open, then try again.") });
      return new Promise(resolve => {
        const requestId = uid();
        const timeout = setTimeout(() => {
          requests.delete(requestId);
          resolve({ status: "failed", reason: l10n("The computer didn’t confirm the save. Try again.") });
        }, 20_000); // Longer than the host's own limit for a save.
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

    async function save(entry, session, stillCurrent, onSaved) {
      if (!namePattern.test(entry.name) || !pathPattern.test(entry.file)) {
        return l10n("Enter a variable name and a relative environment file, such as .env.local.");
      }
      const { file, value, cardId, automatic } = entry;
      let { name } = entry;
      let acceptGit;
      let revision;
      while (stillCurrent()) {
        const result = await request({ action: "save", name, file, value, cardId, acceptGit, revision,
          ...(automatic && { autoName: true }) }, session);
        if (result.status === "saved") {
          onSaved?.(automatic && tempNamePattern.test(result.name) ? result.name : name);
          return "";
        }
        if (!stillCurrent()) return l10n("The secret details changed. Try again.");
        if (result.status === "git-warning") {
          if (!await confirm({
            title: l10n("This file could be committed"),
            body: l10n("Git doesn’t ignore {0}, so it could be committed.", file),
            confirmLabel: l10n("Save anyway"),
          })) return l10n("The key wasn’t saved.");
          acceptGit = true;
        } else if (result.status === "exists") {
          // An older host can ignore autoName. Never send it a replacement revision.
          if (automatic) { name = "TEMP_KEY_" + (Number(tempNamePattern.exec(name)[1]) + 1); continue; }
          if (!await confirm({
            title: l10n("Replace the existing value?"),
            body: l10n("{0} already has a value in {1}. Saving will replace it.", name, file),
            confirmLabel: l10n("Replace value"),
          })) return l10n("The key wasn’t replaced.");
          revision = result.revision;
        } else {
          const key = result.reason === "Check the secret name and environment file in this conversation’s folder."
            ? "Check the secret name and environment file in this chat’s folder."
            : result.reason === "This conversation changed. Check where the secret should go and try again."
              ? "This chat changed. Check where the secret should go and try again." : result.reason;
          return saveErrors.has(key) ? l10n(key) : key || l10n("Could not save the key. Try again.");
        }
      }
      return l10n("The secret details changed. Try again.");
    }

    function remove(index, undoGuess = false) {
      const target = current(true)[index];
      if (undoGuess) {
        const values = dismissed.get(draftId()) ?? new Set();
        values.add(target.entry.value);
        dismissed.set(draftId(), values);
      }
      for (const { start, entry } of current().reverse()) {
        if (start === target.start || entry === target.entry) input.setRangeText(undoGuess ? entry.raw : "", start, start + entry.mask.length, "end");
      }
      notice = "";
      onEdit();
      input.focus();
    }

    function edit(entry) {
      const row = node("div", "secret-strip-fields");
      const fields = node("div", "secret-destination-fields");
      const name = field(fields, l10n("Name"), entry.name);
      const file = field(fields, l10n("File"), entry.file, [defaultFile]);
      name.oninput = () => { entry.name = name.value.trim(); entry.automatic = false; };
      file.oninput = () => { entry.file = file.value.trim().replaceAll("\\", "/"); };
      row.append(fields, button(l10n("Done"), () => {
        editing = undefined;
        render(entry);
      }));
      // Keep the heading and the editor in place while the destination is typed.
      editing = { entry, row, file: entry.file };
      notice = "";
      render();
      row.scrollIntoView?.({ block: "nearest" });
      name.focus({ preventScroll: true });
    }

    function render(focusEntry) {
      const active = current(true);
      const editIndex = active.findIndex(({ entry }) => entry === editing?.entry && !entry.saved);
      if (editIndex === -1) editing = undefined;
      if (!active.length) { strip?.remove(); strip = list = status = undefined; rendered = ""; return; }
      if (!strip) {
        strip = node("section", "secret-strip");
        strip.setAttribute("aria-label", l10n("Hidden keys"));
        list = node("div", "secret-strip-list");
        status = node("div", "secret-copy secret-strip-copy");
        status.setAttribute("role", "status");
        strip.append(list, status);
        composer.prepend(strip);
      }
      const pending = active.some(({ entry }) => !entry.saved);
      const copy = active.some(({ entry }) => !entry.saved && entry.value === undefined)
        ? l10n("The hidden key is no longer available. Paste it again or remove the mask.")
        : (startWorktree() ? worktreeNotice() : pending && unavailable()) || notice || (pending
          ? active.length === 1 ? l10n("Saved when you send. {0} gets only the name.", agent())
            : l10n("Saved when you send. {0} gets only the names.", agent())
          : "");
      if (status.textContent !== copy) status.textContent = copy;
      const groupFile = entry => entry === editing?.entry ? editing.file : entry.file;
      const signature = JSON.stringify([draftId(), editIndex, active.map(({ entry }) =>
        [entry.mask, groupFile(entry), entry === editing?.entry ? null : entry.name, entry.saved])]);
      if (signature === rendered) return;
      rendered = signature;
      const scroll = list.scrollTop;
      const focused = document.activeElement;
      const groups = new Map();
      let focusButton;
      active.forEach(({ entry }, index) => {
        const file = groupFile(entry);
        if (!groups.has(file)) {
          const group = node("div");
          const heading = node("h3", "secret-strip-label");
          const lock = node("span", "secret-icon");
          lock.setAttribute("aria-hidden", "true");
          lock.innerHTML = lockIcon;
          heading.append(lock, node("span", "", file || l10n("Key missing")));
          group.append(heading);
          groups.set(file, group);
        }
        const group = groups.get(file);
        if (index === editIndex) { group.append(editing.row); return; }
        const row = node("div", "secret-strip-row");
        const key = node("div");
        if (entry.name) key.append(node("code", "", entry.name));
        key.append(node("code", "secret-copy", entry.mask));
        const actions = node("div", "secret-strip-actions");
        if (!entry.saved && entry.value !== undefined) {
          const change = button(l10n("Change"), () => edit(entry));
          if (entry === focusEntry) focusButton = change;
          actions.append(change);
          if (entry.guessed) {
            key.append(node("div", "secret-copy", l10n("Possible key")));
            actions.append(button(l10n("Not a key"), () => remove(index, true)));
          }
        }
        const clear = button("×", () => remove(index));
        clear.className = "secret-strip-remove";
        clear.setAttribute("aria-label", entry.name ? l10n("Remove key {0}", entry.name) : l10n("Remove key"));
        actions.append(clear);
        row.append(key, actions);
        group.append(row);
      });
      list.replaceChildren(...groups.values());
      list.scrollTop = scroll;
      if (editing?.row.contains(focused)) focused.focus({ preventScroll: true });
      focusButton?.focus();
    }

    // Named assignments keep separate destinations. All other copies use the
    // first destination for their value, including entries from earlier edits.
    function maskChanges(text, found, active, ignored) {
      const byValue = new Map();
      const byRaw = new Map();
      const byStart = new Map();
      function register(item, name) {
        if (!byValue.has(item.value)) byValue.set(item.value, new Map());
        const destinations = byValue.get(item.value);
        const key = name ?? destinations.keys().next().value;
        if (!destinations.has(key)) destinations.set(key, item);
        byRaw.set(item.raw, destinations);
        byRaw.set(item.value, destinations);
        return destinations.get(key);
      }
      for (const { entry } of active) {
        if (entry.value !== undefined && !ignored?.has(entry.value)) register(entry, entry.assignedName ?? entry.name);
      }
      for (const item of found) if (item.assignedName) byStart.set(item.start, register(item, item.name));
      for (const item of found) if (!item.assignedName) byStart.set(item.start, register(item));
      const pending = [...new Set(found.map(item => byStart.get(item.start)))].filter(item => item.start !== undefined);
      const copies = [];
      for (const [raw, destinations] of byRaw) {
        const first = destinations.values().next().value;
        for (let start = text.indexOf(raw); start !== -1; start = text.indexOf(raw, start + 1)) {
          const item = byStart.get(start);
          copies.push({ start, end: start + raw.length, item: item?.value === first.value ? item : first });
        }
      }
      let end = 0;
      const edits = copies.sort((a, b) => a.start - b.start || b.end - a.end).flatMap(copy => {
        if (copy.end <= end) return [];
        const edit = { ...copy, start: Math.max(end, copy.start) };
        end = copy.end;
        return [edit];
      });
      return { pending, edits };
    }

    function maskedText(text, edits) {
      let safe = "";
      let pos = 0;
      for (const { start, end, item } of edits) {
        safe += text.slice(pos, start) + item.mask;
        pos = end;
      }
      return safe + text.slice(pos);
    }

    function safeDraft(text, draft = draftId()) {
      const ignored = dismissed.get(draft);
      const found = scan(text).filter(item => !item.guessed || !ignored?.has(item.value));
      if (!found.length && !entries.size) return text;
      const active = current(false, text, draft);
      if (!found.length && !active.length) return text;
      const { pending, edits } = maskChanges(text, found, active, ignored);
      const reserved = new Set(active.map(({ entry }) => entry.mask));
      for (const item of pending) {
        item.mask = unusedLabel(item.mask, reserved);
        reserved.add(item.mask);
      }
      return maskedText(text, edits);
    }

    function paste(text, long, range) {
      const start = range?.start ?? input.selectionStart;
      const end = range?.end ?? input.selectionEnd;
      const before = !long && input.value.slice(lineStart(input.value, start), start);
      const prefix = before && assignment.test(before.trim()) ? before : "";
      const after = prefix ? input.value.slice(end).split("\n", 1)[0] : "";
      const draft = draftId();
      const ignored = dismissed.get(draft);
      const found = scan(prefix + text + after)
        .filter(item => item.start >= prefix.length && item.end <= prefix.length + text.length && (!item.guessed || !ignored?.has(item.value)))
        .map(item => ({ ...item, start: item.start - prefix.length, end: item.end - prefix.length }));
      // A name that says it is a key outranks an earlier "Not a key".
      for (const item of found) if (!item.guessed) ignored?.delete(item.value);
      const active = current();
      const { pending, edits } = maskChanges(text, found, active, ignored);
      if (!edits.length) return false;
      receipt?.element.remove();
      receipt = undefined;
      const open = activeCards && activeCards === cardSession()
        ? [...cards.values()].filter(card => card.open && card.empty() && card.element.isConnected && !card.element.closest("[hidden]")) : [];
      // Two cards for the same name ask about different files, so the person picks one.
      const named = open.filter(card => card.suggestedName() === found[0]?.name);
      if (!long && !range?.review && !prefix && open.length && named.length < 2 && pending.length === 1 && found.length === 1 &&
          !found[0].guessed && text.trim() === found[0].raw) {
        (named[0] ?? open.at(-1)).put(found[0].value);
        if (range) { input.setRangeText("", range.start, range.end, "end"); onEdit(); }
        return true;
      }
      const reserved = new Set(active.map(({ entry }) => entry.mask));
      const selectedNames = new Set([...active.map(({ entry }) => entry.name),
        ...found.filter(item => item.assignedName).map(item => item.name)]);
      let tempName = 0;
      const items = found.map(item => {
        const start = lineStart(text, item.start);
        const prefix = item.assignedName && assignment.exec(text.slice(start, item.start).trim());
        return { item, prefix, start: prefix ? start : item.start,
          end: item.end + Number(!!prefix?.[2] && text[item.end] === prefix[2]) };
      });
      const onlyKeys = items.length > 0 && items.every(({ start }, i) => !text.slice(items[i - 1]?.end ?? 0, start).trim()) &&
        !text.slice(items.at(-1).end).trim();
      const byItem = new Map(items.map(span => [span.item, span]));
      const unique = pending.map(item => byItem.get(item));
      const recovering = !range?.review && !long && !prefix && edits.every(({ item }) => pending.includes(item)) &&
        (onlyKeys || (items.length === 1 && items[0].prefix)) ?
        unique.map(({ item, prefix }) => {
          const matches = active.filter(({ entry, start }) => entry.value === undefined && !entry.saved &&
            entry.mask.replace(maskSuffix, "••••") === item.mask &&
            (!prefix || assignment.exec(input.value.slice(lineStart(input.value, start), start).trim())?.[1] === item.name));
          return matches.every(({ entry }) => entry.mask === matches[0].entry.mask) ? matches[0] : undefined;
        }) : [];
      const recover = recovering.length > 0 && recovering.every(Boolean) &&
        new Set(recovering.map(({ entry }) => entry.mask)).size === unique.length;
      const restored = new Map();
      for (const [i, item] of pending.entries()) {
        const missing = recover ? recovering[i].entry.mask : undefined;
        if (missing) reserved.delete(missing);
        const label = unusedLabel(missing?.replace(/•{4,}$/, "••••") ?? item.mask, reserved);
        let name = item.name;
        if (!name) do { name = "TEMP_KEY_" + ++tempName; } while (selectedNames.has(name));
        else if (!item.assignedName) for (let i = 2; selectedNames.has(name); i++) name = item.name + "_" + i;
        selectedNames.add(name);
        const entry = { draft, mask: label, name, file: defaultFile, value: item.value, raw: item.raw,
          assignedName: item.assignedName ? item.name : undefined, guessed: item.guessed, automatic: !item.name };
        entries.set(label, entry);
        item.mask = label;
        if (missing) restored.set(missing, label);
      }
      const safe = maskedText(text, edits);
      if (recover && range) input.setRangeText("", range.start, range.end, "preserve");
      const recoveredStart = start => range && start >= range.end ? start - text.length : start;
      if (recover && onlyKeys) {
        for (const { entry, start } of active.reverse()) {
          const label = restored.get(entry.mask);
          if (label && label !== entry.mask) input.setRangeText(label, recoveredStart(start), recoveredStart(start) + entry.mask.length, "preserve");
        }
      } else if (recover) {
        const { entry } = recovering[0];
        const start = recoveredStart(recovering[0].start);
        const end = start + entry.mask.length;
        const line = lineStart(input.value, start);
        const quote = assignment.exec(input.value.slice(line, start).trim())?.[2];
        input.setRangeText(safe, line, end + (quote === input.value[end] ? 1 : 0), "end");
      } else if (range?.review) {
        const collapsed = input.selectionStart === input.selectionEnd;
        for (const { start, end, item } of edits.reverse()) input.setRangeText(item.mask, range.start + start, range.start + end, "preserve");
        if (collapsed) input.setSelectionRange(input.selectionEnd, input.selectionEnd);
      } else {
        input.setRangeText(long ? [...new Set(edits.map(({ item }) => item.mask))].join(" ") : safe, start, end, "end");
      }
      notice = "";
      onEdit();
      return long ? safe : true;
    }

    const detect = (start = 0, end = input.value.length, review = true) =>
      paste(input.value.slice(start, end), false, { start, end, review });

    // A paste made before the computer said what it can do is hidden at once. One
    // too old to save keys gets the text back as it was pasted.
    function release() {
      for (const { entry, start } of current().reverse()) {
        if (!entry.saved && entry.raw !== undefined) input.setRangeText(entry.raw, start, start + entry.mask.length, "preserve");
      }
      onEdit();
    }

    function gate(resume, detectDraft = true) {
      if (detectDraft && detect()) return true;
      const active = current();
      const draft = draftId();
      if (!active.length) return false;
      if (startWorktree() || active.some(({ entry }) => entry.value === undefined && !entry.saved)) { render(); return true; }
      if (active.every(({ entry }) => entry.saved)) return false;
      if (unavailable()) { render(); return true; }
      const session = id();
      if (draft && draft !== session) return true;
      const text = input.value;
      const selectedAgent = agent();
      const job = ++attempt;
      const stillCurrent = () => job === attempt && session === id() && draft === draftId() &&
        selectedAgent === agent() && text === input.value && !startWorktree();
      void (async () => {
        const destinations = new Map();
        for (const { entry } of active) {
          const target = JSON.stringify([entry.file, entry.name]);
          if (destinations.has(target) && destinations.get(target) !== entry) {
            notice = l10n("Choose a different name or file for each key.");
            render();
            return;
          }
          destinations.set(target, entry);
        }
        const saved = [...destinations.values()].sort((a, b) => Number(!!a.automatic) - Number(!!b.automatic));
        for (const entry of saved) {
          if (entry.saved) continue;
          const { name, file, automatic } = entry;
          const unchanged = () => stillCurrent() && name === entry.name && file === entry.file && automatic === entry.automatic;
          let selectedName;
          const error = await save(entry, session, unchanged, name => { selectedName = name; });
          if (!unchanged()) return;
          if (error) { notice = error; render(); return; }
          entry.name = selectedName;
          // A later save or submission can fail while this mask is still in the draft.
          entry.saved = true;
        }
        if (stillCurrent()) {
          notice = "";
          receipt?.element.remove();
          const element = node("div", "secret-save-receipt", saved.length === 1
            ? l10n("{0} saved in {1}", saved[0].name, saved[0].file) : l10n("Keys saved in their environment files."));
          element.setAttribute("role", "status");
          composer.before(element);
          receipt = { element, session };
          setTimeout(() => element.remove(), 6000);
          resume();
        }
      })();
      return true;
    }

    function wire(text) {
      const owned = new Map(current().map(({ entry }) => [entry.mask, entry]));
      return text.replace(visiblyHidden, label => {
        const entry = owned.get(label) ?? [...owned.values()].find(candidate => label.endsWith(candidate.mask));
        return entry?.saved ? label + note(entry.mask, entry) : label;
      });
    }

    function restore(wire) {
      const reserved = new Set([...input.value.matchAll(visiblyHidden)].map(match => match[0]));
      const restored = new Map();
      let text = "";
      let pos = 0;
      for (const match of wire.matchAll(savedPattern)) {
        const start = match.index - Number(match[3]);
        const mask = wire.slice(start, match.index);
        if (start < pos || !/^[\w.-]+(?:\(\d{1,3}\))?•{4,}$/.test(mask)) continue;
        const [, name, file] = match;
        const key = JSON.stringify([mask, name, file]);
        let label = restored.get(key);
        if (!label) {
          const draft = draftId();
          const existing = entries.get(mask);
          const same = !reserved.has(mask) && existing?.saved && existing.draft === draft && existing.name === name && existing.file === file;
          label = same ? mask : unusedLabel(mask, reserved);
          if (!same) entries.set(label, { draft, name, file, mask: label, saved: true });
          restored.set(key, label);
          reserved.add(label);
        }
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
        if (!next || (!multiline && !next.includes("\n"))) return;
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
      return { element: el, open: true, put, refresh, empty: () => !secret(), suggestedName: () => name.value, set(next) {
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
      paste, detect, safeDraft, release, gate, wire, restore, sync, showOutcome, moveDraft,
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
