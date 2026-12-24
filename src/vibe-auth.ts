import type { DeviceLoginCallbacks, DeviceLoginHandle } from "./device-login-run";

export const VIBE_AUTH_METHOD = "browser-auth-delegated";
interface VibeAuthClient {
  start(): Promise<void>;
  authenticate(method: string, timeoutMs: number, meta: Record<string, unknown>): Promise<any>;
  authStatus(): Promise<any>;
  dispose(): Promise<void>;
}
export interface VibeAuthStatus {
  authenticated: boolean;
  signOutAvailable: boolean;
}
export async function vibeAuthStatus(client: Pick<VibeAuthClient, "authStatus">): Promise<VibeAuthStatus> {
  const result = await client.authStatus();
  if (typeof result?.authenticated !== "boolean" || typeof result?.signOutAvailable !== "boolean") {
    throw new Error("Mistral Vibe returned an invalid sign-in status.");
  }
  return { authenticated: result.authenticated, signOutAvailable: result.signOutAvailable };
}

/** The same initialized ACP process owns start, complete and status. */
export function runVibeSignIn(client: VibeAuthClient, callbacks: DeviceLoginCallbacks, openBrowser?: (url: string) => unknown): DeviceLoginHandle {
  let settled = false;
  let expiry: ReturnType<typeof setTimeout> | undefined;
  const settle = (result: Parameters<DeviceLoginCallbacks["onDone"]>[0]) => {
    if (settled) return;
    settled = true;
    clearTimeout(expiry);
    callbacks.onDone(result);
    void client.dispose().catch(() => undefined);
  };
  void (async () => {
    try {
      await client.start();
      if (settled) return;
      if ((await vibeAuthStatus(client)).authenticated) {
        settle({ ok: true, output: "" });
        return;
      }
      if (settled) return;
      const start = await client.authenticate(VIBE_AUTH_METHOD, 25_000, { action: "start" });
      if (settled) return;
      const attempt = start?._meta?.[VIBE_AUTH_METHOD];
      const remaining = Date.parse(attempt?.expiresAt) - Date.now();
      // The complete address carries the code, so a phone only has to confirm it.
      const url = attempt?.flow === "device" ? attempt.verificationUriComplete ?? attempt.verificationUri ?? attempt.signInUrl : attempt?.signInUrl;
      if (typeof attempt?.attemptId !== "string" || typeof url !== "string" || new URL(url).protocol !== "https:"
          || !Number.isFinite(remaining) || remaining <= 0 || !["browser", "device"].includes(attempt.flow)
          || attempt.flow === "device" && typeof attempt.userCode !== "string") throw new Error("Invalid sign-in response.");
      expiry = setTimeout(() => settle({ ok: false, failure: "expired", output: "" }), remaining);
      expiry.unref?.();
      callbacks.onPrompt({ url, ...(attempt.flow === "device" ? { code: attempt.userCode } : {}) });
      if (settled) return;
      if (attempt.flow === "browser" && openBrowser) await openBrowser(url);
      if (settled) return;
      await client.authenticate(VIBE_AUTH_METHOD, remaining + 1000, { action: "complete", attemptId: attempt.attemptId });
      if (!settled && (await vibeAuthStatus(client)).authenticated) settle({ ok: true, output: "" });
      else if (!settled) settle({ ok: false, failure: "failed", output: "" });
    } catch {
      // RPC errors and stderr can contain OAuth material.
      settle({ ok: false, failure: "failed", output: "" });
    } finally { await client.dispose().catch(() => undefined); }
  })();
  return { cancel: () => settle({ ok: false, cancelled: true, output: "" }), submitCode: () => false };
}
