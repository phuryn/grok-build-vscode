import { randomUUID } from "node:crypto";
import { createKeyPair, derivePeerSession, open, seal } from "./remote-e2e";
import { MAX_PEER_ENVELOPE_BYTES, type PeerHost, type RelayFrame, type UplinkFrame } from "./remote-frames";

type PeerControl = Extract<RelayFrame, { t: "peer-roster" | "peer-message" | "peer-unavailable" }>;
type PeerSend = Extract<UplinkFrame, { t: "peer-send" }>;
export type PeerRequestResult = { kind: "reply"; value: unknown } | { kind: "unavailable" } | { kind: "timeout" };
export type PeerIngress = (from: PeerHost, id: string, request: unknown) => unknown;

interface PeerState {
  host: PeerHost;
  keys?: ReturnType<typeof derivePeerSession>;
  received: number;
}

interface PendingRequest {
  to: string;
  finish: (result: PeerRequestResult) => void;
}

/** Transport for a single uplink. An empty roster also establishes relay support. */
export class RemotePeerConnection {
  private readonly pair = createKeyPair();
  readonly publicKey = this.pair.getPublicKey("base64url", "uncompressed");
  private roster?: Map<string, PeerState>;
  private readonly pending = new Map<string, PendingRequest>();
  // One counter for this public key, including peers that leave and rejoin the roster.
  private sent = 0;
  private closed = false;

  constructor(
    private readonly deviceId: () => string | undefined,
    private readonly write: (frame: PeerSend) => boolean,
    private readonly ingress: PeerIngress,
  ) {}

  peers(): PeerHost[] {
    const self = this.deviceId();
    return self && this.roster ? [...this.roster.values()].map(({ host }) => host).filter(host => host.deviceId !== self) : [];
  }

  request(to: string, request: object, timeoutMs: number, id: string = randomUUID()): Promise<PeerRequestResult> {
    if (this.pending.has(id)) return Promise.resolve({ kind: "unavailable" });
    return new Promise(resolve => {
      const finish = (result: PeerRequestResult) => {
        clearTimeout(timer);
        this.pending.delete(id);
        resolve(result);
      };
      const timer = setTimeout(() => finish({ kind: "timeout" }), timeoutMs);
      this.pending.set(id, { to, finish });
      if (!this.send(to, id, { id, request })) finish({ kind: "unavailable" });
    });
  }

  accept(frame: PeerControl): void {
    if (this.closed) return;
    if (frame.t === "peer-roster") {
      this.roster = new Map(frame.peers.map(host => {
        const prior = this.roster?.get(host.deviceId);
        const state = prior?.host.key === host.key ? { ...prior, host } : { host, received: 0 };
        return [host.deviceId, state];
      }));
      return;
    }
    if (!this.roster) return;
    if (frame.t === "peer-unavailable") {
      this.pending.get(frame.id)?.finish({ kind: "unavailable" });
      return;
    }

    try {
      const transport = this.transport(frame.from);
      if (!transport) return;
      const { peer, keys } = transport;
      const { n, c } = JSON.parse(frame.envelope);
      if (!Number.isSafeInteger(n) || n <= peer.received || typeof c !== "string") return;
      const plaintext = open(keys.receiveKey, n, c);
      peer.received = n;
      const inner = JSON.parse(plaintext);
      if (inner?.id !== frame.id) return;
      if (Object.hasOwn(inner, "reply")) {
        const pending = this.pending.get(frame.id);
        if (pending?.to === frame.from) pending.finish({ kind: "reply", value: inner.reply });
      } else if (Object.hasOwn(inner, "request")) {
        const reply = this.ingress(peer.host, frame.id, inner.request);
        if (reply !== undefined) this.send(frame.from, frame.id, { id: frame.id, reply });
      }
    } catch {
      // Invalid key or sealed frame. Nothing reaches an agent or the browser path.
    }
  }

  close(): void {
    this.closed = true;
    this.roster = undefined;
    // A previous write may have reached the destination before this link went away.
    for (const pending of this.pending.values()) pending.finish({ kind: "timeout" });
  }

  private transport(id: string) {
    const self = this.deviceId();
    const peer = this.roster?.get(id);
    if (!peer || !self || id === self) return;
    const keys = peer.keys ??= derivePeerSession(this.pair, self, id, peer.host.key);
    return { peer, keys };
  }

  private send(to: string, id: string, inner: object): boolean {
    try {
      const transport = this.transport(to);
      if (!transport) return false;
      const n = ++this.sent;
      const envelope = JSON.stringify({ n, c: seal(transport.keys.sendKey, n, inner) });
      return envelope.length <= MAX_PEER_ENVELOPE_BYTES && this.write({ t: "peer-send", to, id, envelope });
    } catch {
      return false;
    }
  }
}
