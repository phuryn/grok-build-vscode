// dsh 0.2.1-rc.5 derives its connection-wide image flag from the configured
// default. Derive it from the advertised routes instead, using the bridge's
// own attachment/route check. Keep its default, resume and prompt admission.
// Match the exact pinned distribution. An unmatched future build keeps its
// original behavior and does not advertise AFK's model-specific capability.
const initialize = 'imagePromptEnabled = await supportsAcpImagePrompts(ctx, config.provider, config.model);';
const response = 'authMethods: []';
const replacement = `const imageModels = [];
            if (await supportsAcpImagePrompts(ctx, config.provider, config.model)) {
                imageModels.push(JSON.stringify([config.provider, config.model]));
            }
            const llm = ctx.get("llm");
            if (llm !== void 0) {
                const groups = await Promise.all(llm.listProviders().map(async (provider) => {
                    try {
                        const models = await llm.listModels(provider.id);
                        const candidates = models.filter(model => model.inputModalities?.includes("image"));
                        return await Promise.all(candidates.map(async model =>
                            await supportsAcpImagePrompts(ctx, provider.id, model.id)
                                ? JSON.stringify([provider.id, model.id]) : undefined));
                    } catch { return []; }
                }));
                imageModels.push(...groups.flat().filter(Boolean));
            }
            imagePromptEnabled = imageModels.length > 0;`;

export async function load(url, context, nextLoad) {
    const result = await nextLoad(url, context);
    if (!url.endsWith('/@deepseek-ai/dsh-acp/lib/index.js') || result.format !== 'module' || result.source == null) return result;
    const source = Buffer.from(result.source).toString('utf8');
    if (source.split(initialize).length !== 2 || source.split(response).length !== 2) return result;
    return { ...result, source: source.replace(initialize, replacement)
        .replace(response, `${response}, _meta: { "afkpilot/imageModels": [...new Set(imageModels)] }`) };
}
