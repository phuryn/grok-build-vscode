import { describe, expect, it } from "vitest";
// @ts-expect-error Plain JS shared with the webview.
import { USER_PREVIEW_COLLAPSED_LINES, USER_PREVIEW_MIN_HIDDEN_LINES, shouldCollapseUserMessage } from "../media/webview-helpers.js";

describe("sent prompt preview threshold", () => {
  it("shows five lines only when at least three would be hidden", () => {
    expect(USER_PREVIEW_COLLAPSED_LINES).toBe(5);
    expect(USER_PREVIEW_MIN_HIDDEN_LINES).toBe(3);
    expect(shouldCollapseUserMessage(149, 20)).toBe(false);
    expect(shouldCollapseUserMessage(150, 20)).toBe(true);
    expect(shouldCollapseUserMessage(110, 20, 4, 2)).toBe(true);
    expect(shouldCollapseUserMessage(110, 20, 4, 3)).toBe(false);
  });

  it.each([0.85, 1, 1.25])("survives fractional line heights and rounded scrollHeight at %sx", (scale) => {
    const lh = 13 * 1.45 * scale;
    for (let lines = 1; lines <= 12; lines++) {
      for (let error = -3; error <= 3; error++) {
        expect(shouldCollapseUserMessage(Math.round(lines * lh) + error, lh)).toBe(lines >= 8);
      }
    }
  });

  it("ignores empty or invalid layout measurements", () => {
    for (const invalid of [NaN, Infinity, -Infinity, 0, -1, undefined, "20"]) {
      expect(shouldCollapseUserMessage(invalid, 20)).toBe(false);
      expect(shouldCollapseUserMessage(200, invalid)).toBe(false);
    }
  });
});
