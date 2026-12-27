(function () {
  "use strict";

  const markerStart = "<afk-chat-mention ";
  const markerPattern = /<afk-chat-mention handle="([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})" length="(\d{1,3})"\/>|<afk-chat-secret name="([A-Za-z_]\w{0,255})" file="([^"<>\r\n]+)" length="(\d{1,3})">Read this value by name from the file\. Never print or copy the value elsewhere\.<\/afk-chat-secret>/g;
  const validHandle = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

  function decodeChatMentions(source) {
    if (!source.includes(markerStart) && !source.includes("<afk-chat-secret ")) return { text: source, mentions: [] };
    const mentions = [];
    const secretTags = [];
    let text = "";
    let next = 0;
    for (const match of source.matchAll(markerPattern)) {
      text += source.slice(next, match.index);
      next = match.index + match[0].length;
      const start = text.length - Number(match[2] ?? match[5]);
      if (match[3]) {
        if (start >= 0 && /^[\w.-]+(?:\(\d{1,3}\))?•{4,}$/.test(text.slice(start))) {
          secretTags.push({ start, end: text.length, name: match[3], file: match[4] });
        }
        continue;
      }
      if (start >= (mentions.at(-1)?.end ?? 0) && text[start] === "@" && !/[\r\n]/.test(text.slice(start))) {
        mentions.push({ start, end: text.length, handle: match[1] });
      }
    }
    return { text: text + source.slice(next), mentions, ...(secretTags.length ? { secretTags } : {}) };
  }

  function encodeChatMentions(text, mentions) {
    let result = "";
    let start = 0;
    for (const mention of mentions) {
      result += text.slice(start, mention.end);
      result += '<afk-chat-mention handle="' + mention.handle + '" length="' + (mention.end - mention.start) + '"/>';
      start = mention.end;
    }
    return result + text.slice(start);
  }

  /** The textarea only holds prose. Moves outside a mention shift its range.
   * Editing inside it removes the association, even for identical titles. */
  class ChatMentionDraft {
    constructor() {
      this.text = "";
      this.mentions = [];
    }

    update(text, edit) {
      if (text === this.text && (!edit || edit.start === edit.end)) return;
      if (this.mentions.length) {
        let start = 0;
        const prefix = Math.min(edit?.start ?? Infinity, text.length, this.text.length);
        while (start < prefix && text[start] === this.text[start]) start++;
        let end = this.text.length;
        let newEnd = text.length;
        const suffix = Math.max(start, edit?.end ?? 0);
        while (end > suffix && newEnd > start && this.text[end - 1] === text[newEnd - 1]) {
          end--;
          newEnd--;
        }
        const delta = newEnd - end;
        this.mentions = this.mentions.flatMap(mention => {
          if (mention.end <= start) return [mention];
          if (mention.start >= end) return [{ ...mention, start: mention.start + delta, end: mention.end + delta }];
          return [];
        });
      }
      this.text = text;
    }

    pick(text, start, replacedEnd, end, handle) {
      this.update(text, { start, end: replacedEnd });
      if (!validHandle.test(handle)) return;
      this.mentions = [...this.mentions.filter(mention => mention.end <= start || mention.start >= end),
        { start, end, handle }].sort((a, b) => a.start - b.start);
    }

    restore(wire) {
      const { text, mentions } = decodeChatMentions(wire);
      this.text = text;
      this.mentions = mentions;
      return text;
    }

    wire(text, trim = false) {
      this.update(text);
      const wire = encodeChatMentions(text, this.mentions);
      return trim ? wire.trim() : wire;
    }

    highlight(escapeHtml) {
      if (!this.mentions.length) return "";
      let html = "";
      let next = 0;
      for (const { start, end } of this.mentions) {
        html += escapeHtml(this.text.slice(next, start)) + '<span class="chat-mention-token">'
          + escapeHtml(this.text.slice(start, end)) + "</span>";
        next = end;
      }
      return html + escapeHtml(this.text.slice(next));
    }
  }

  /** Replace sentinels after Markdown so punctuation in a chat title stays
   * literal and the rest of the user's message keeps normal Markdown. */
  function renderChatMentionText(source, renderMarkdown, escapeHtml, secretTag) {
    const { text, mentions, secretTags = [] } = decodeChatMentions(source);
    if (!mentions.length && !secretTags.length) return renderMarkdown(text);
    let stem = "AFKCHATMENTION";
    while (text.includes(stem)) stem += "X";
    const tags = [];
    let withTokens = "";
    let next = 0;
    for (const mention of [...mentions, ...secretTags].sort((a, b) => a.start - b.start)) {
      if (mention.start < next) continue;
      const token = stem + tags.length + "END";
      withTokens += text.slice(next, mention.start) + token;
      next = mention.end;
      tags.push({ token, label: text.slice(mention.start, mention.end), name: mention.name, file: mention.file });
    }
    const html = renderMarkdown(withTokens + text.slice(next));
    // Work on text nodes so Markdown link destinations or other attributes
    // never receive markup. A mention typed inside code stays readable there.
    const template = document.createElement("template");
    template.innerHTML = html;
    const walker = document.createTreeWalker(template.content, 4);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const node of nodes) {
      if (!node.data.includes(stem)) continue;
      let rendered = escapeHtml(node.data);
      for (const { token, label, name, file } of tags) {
        rendered = rendered.replaceAll(token, () => name && secretTag
          ? secretTag(label, name, file)
          : '<span class="chat-mention-tag">' + escapeHtml(label) + "</span>");
      }
      const piece = document.createElement("template");
      piece.innerHTML = rendered;
      node.replaceWith(piece.content);
    }
    return template.innerHTML;
  }

  function renderMentionRows(popover, rows, selected, pick, logo, l10n) {
    let active;
    popover.replaceChildren();
    let group;
    for (const [index, row] of rows.entries()) {
      const chat = typeof row !== "string";
      if (typeof rows[0] !== "string" && chat !== group) {
        group = chat;
        const label = document.createElement("div");
        label.className = "mention-group";
        label.textContent = chat ? l10n("Chats") : l10n("Files");
        popover.appendChild(label);
      }
      const el = document.createElement("div");
      el.className = "mention-item" + (chat ? " mention-chat" : "") + (index === selected ? " active" : "");
      el.id = "mention-option-" + index;
      el.setAttribute("role", "option");
      el.setAttribute("aria-selected", String(index === selected));
      if (index === selected) active = el;
      const glyph = chat && logo(row.harness);
      if (glyph) {
        const mark = document.createElement("span");
        mark.className = "provider-glyph";
        mark.setAttribute("aria-hidden", "true");
        mark.innerHTML = glyph;
        el.appendChild(mark);
      }
      const cut = chat ? -1 : row.lastIndexOf("/");
      const name = document.createElement("span");
      name.className = "mention-name";
      name.textContent = chat ? row.title : row.slice(cut + 1);
      el.appendChild(name);
      const detail = chat ? [row.project, row.working ? l10n("working") : "", row.machine].filter(Boolean).join(" · ")
        : cut >= 0 ? row.slice(0, cut) : "";
      if (detail) {
        const dir = document.createElement("span");
        dir.className = "mention-dir";
        dir.textContent = detail;
        el.appendChild(dir);
      }
      if (!chat) el.title = row;
      el.onmousedown = event => event.preventDefault();
      el.onclick = () => pick(row);
      popover.appendChild(el);
    }
    active?.scrollIntoView({ block: "nearest" });
    return active?.id;
  }

  const api = { decodeChatMentions, encodeChatMentions, ChatMentionDraft, renderChatMentionText, renderMentionRows };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalThis.GrokChatMentions = api;
})();
