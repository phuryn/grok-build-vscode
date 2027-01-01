import { once } from "node:events";
import { WebSocketServer } from "ws";
import { expect, it, vi } from "vitest";
import { RemoteUplink } from "../src/remote-uplink";

it("reconnects when a real relay goes silent without closing the socket", async () => {
  const relay = new WebSocketServer({ host: "127.0.0.1", port: 0 });
  await once(relay, "listening");
  const address = relay.address();
  if (!address || typeof address === "string") throw new Error("Missing test port");
  let disconnected!: () => void;
  const closed = new Promise<void>(resolve => { disconnected = resolve; });
  const uplink = new RemoteUplink({
    relayUrl: `ws://127.0.0.1:${address.port}`, token: "fixture",
    auth: { authorizedCwds: () => [], scopeCwdForClient: () => undefined, sameCwd: () => false },
    snapshot: () => [], onClientMessage: () => {}, log: () => {},
    onStatusChanged: () => { if (!uplink.deviceId) disconnected(); },
  });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    const first = once(relay, "connection");
    uplink.start();
    const [peer] = await first;
    await once(peer, "message"); // hello
    peer.send('{"t":"self","deviceId":"desk"}');
    peer.ping();
    await once(peer, "pong");
    expect(uplink.deviceId).toBe("desk");
    // Let the deadline fire with a real ping waiting in the socket buffer.
    peer.ping();
    vi.advanceTimersByTime(90_000);
    await once(peer, "pong");
    expect(uplink.connected).toBe(true);
    vi.advanceTimersByTime(91_000);
    expect(uplink.connected).toBe(false);
    await closed;
    expect(uplink.deviceId).toBeUndefined();
    const retry = once(relay, "connection");
    vi.advanceTimersByTime(1_000);
    const [replacement] = await retry;
    expect(JSON.parse(String((await once(replacement, "message"))[0])).t).toBe("hello");
  } finally {
    vi.useRealTimers();
    uplink.dispose();
    for (const peer of relay.clients) peer.terminate();
    relay.close();
  }
});
