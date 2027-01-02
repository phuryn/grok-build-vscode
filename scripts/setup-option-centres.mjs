import assert from "node:assert/strict";

// Measure the first fragment, since long choices and project paths wrap.
export async function checkOptionCentres(card) {
  const offsets = await card.evaluate((card) => {
    const zoom = document.body.style.getPropertyValue("--chat-zoom");
    const original = card.style.fontSize;
    const labels = [...card.querySelectorAll(".question-option-label")].filter(el => el.getClientRects().length);
    const results = [];
    // Both fixtures use a desktop palette with a fixed base size. Exercise
    // the phone's 16px base too, and an enlarged editor font.
    for (const size of [original, "16px", "20px"]) {
      card.style.fontSize = size;
      for (const scale of [0.6, 0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 2, 3]) {
        document.body.style.setProperty("--chat-zoom", String(scale));
        for (const label of labels) {
          const input = label.closest("label").querySelector("input").getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(label.firstChild);
          const line = range.getClientRects()[0];
          const delta = input.y + input.height / 2 - (line.y + line.height / 2);
          results.push({ size, scale, delta, label: label.firstChild.textContent.trim() });
        }
      }
    }
    card.style.fontSize = original;
    document.body.style.setProperty("--chat-zoom", zoom);
    return results;
  });
  assert.ok(offsets.length);
  // Line leading and glyph boxes round to different physical pixels.
  const worst = offsets.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))[0];
  assert.ok(Math.abs(worst.delta) <= 1, `Control above or below the first line: ${JSON.stringify(worst)}`);
}
