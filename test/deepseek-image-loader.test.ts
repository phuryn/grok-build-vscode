import { describe, expect, it, vi } from "vitest";
import { load } from "../resources/deepseek/image-acp-loader.mjs";

const url = "file:///synthetic/node_modules/@deepseek-ai/dsh-acp/lib/index.js";
// Match the two initialize anchors from the pinned distribution. Deliberately
// keep the configured default out of the fake model catalog, as dsh can do.
const source = `
let imagePromptEnabled = false;
async function initialize() {
  imagePromptEnabled = await supportsAcpImagePrompts(ctx, config.provider, config.model);
  return { agentCapabilities: { promptCapabilities: { image: imagePromptEnabled } }, authMethods: [] };
}
function newSession() { return config.model; }
return { initialized: await initialize(), defaultModel: newSession() };
`;

describe("pinned DeepSeek initialize loader", () => {
  it("negotiates from dsh's available routes and attachment admission while retaining an unlisted default", async () => {
    const result = await load(url, {}, async () => ({ format: "module", source }));
    const run = new Function("ctx", "config", "supportsAcpImagePrompts", `return (async () => { ${result.source} })()`);
    const models = [{ id: "text" }, { id: "declared-vision", inputModalities: ["text", "image"] },
      { id: "unavailable-vision", inputModalities: ["image"] }];
    const ctx = { get: () => ({ listProviders: () => [{ id: "synthetic" }], listModels: async () => models }) };
    const config = { provider: "synthetic", model: "unlisted-default" };
    const supports = vi.fn(async (_ctx, _provider, model) => model === "declared-vision");
    const { initialized, defaultModel } = await run(ctx, config, supports);
    expect(initialized.agentCapabilities.promptCapabilities.image).toBe(true);
    expect(initialized._meta["afkpilot/imageModels"]).toEqual(['["synthetic","declared-vision"]']);
    expect(defaultModel).toBe("unlisted-default");
    expect(supports.mock.calls.map(call => call[2])).toEqual(["unlisted-default", "declared-vision", "unavailable-vision"]);
    const withoutAttachments = await run(ctx, config, async () => false);
    expect(withoutAttachments.initialized.agentCapabilities.promptCapabilities.image).toBe(false);
    expect(withoutAttachments.initialized._meta["afkpilot/imageModels"]).toEqual([]);
    expect(withoutAttachments.defaultModel).toBe("unlisted-default");
  });

  it("leaves a different module or a changed bridge untouched", async () => {
    const original = { format: "module", source };
    expect(await load("file:///synthetic/other/index.js", {}, async () => original)).toBe(original);
    const changed = { format: "module", source: source.replace("authMethods: []", "authMethods: methods") };
    expect(await load(url, {}, async () => changed)).toBe(changed);
  });
});
