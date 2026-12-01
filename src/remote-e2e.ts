import { createCipheriv, createDecipheriv, createECDH, createHash, hkdfSync, type ECDH } from "node:crypto";

export const E2E_PUBLIC_KEY_RE = /^[A-Za-z0-9_-]{87}$/;
const TAG_BYTES = 16;

export function createKeyPair(): ECDH {
  const pair = createECDH("prime256v1");
  pair.generateKeys();
  return pair;
}

function deriveKeys(pair: ECDH, publicKey: string, info: string): Buffer {
  if (!E2E_PUBLIC_KEY_RE.test(publicKey)) throw new Error("Invalid E2E public key");
  const point = Buffer.from(publicKey, "base64url");
  if (point.length !== 65 || point[0] !== 4) throw new Error("Invalid E2E public key");
  return Buffer.from(hkdfSync("sha256", pair.computeSecret(point), Buffer.alloc(0), info, 64));
}

export function deriveHostSession(host: ECDH, clientPublicKey: string) {
  const hostPublicKey = host.getPublicKey("base64url", "uncompressed");
  const info = `afkpilot-e2e-v1|${clientPublicKey}|${hostPublicKey}`;
  const keys = deriveKeys(host, clientPublicKey, info);
  return {
    hostPublicKey,
    k: createHash("sha256").update(info).digest().subarray(0, 12).toString("base64url"),
    c2hKey: keys.subarray(0, 32),
    h2cKey: keys.subarray(32, 64),
  };
}

export function derivePeerSession(pair: ECDH, deviceId: string, peerId: string, peerKey: string) {
  if (deviceId === peerId) throw new Error("Invalid E2E peer");
  const own = [deviceId, pair.getPublicKey("base64url", "uncompressed")];
  const other = [peerId, peerKey];
  const first = deviceId < peerId;
  const info = "afkpilot-peer-v1|" + JSON.stringify(first ? [own, other] : [other, own]);
  const keys = deriveKeys(pair, peerKey, info);
  const lowToHigh = keys.subarray(0, 32);
  const highToLow = keys.subarray(32, 64);
  return { sendKey: first ? lowToHigh : highToLow, receiveKey: first ? highToLow : lowToHigh };
}

function nonce(n: number): Buffer {
  if (!Number.isSafeInteger(n) || n <= 0) throw new RangeError("Invalid E2E counter");
  const iv = Buffer.alloc(12);
  iv.writeBigUInt64BE(BigInt(n), 4);
  return iv;
}

export function seal(key: Buffer, n: number, inner: unknown): string {
  const cipher = createCipheriv("aes-256-gcm", key, nonce(n), { authTagLength: TAG_BYTES });
  return Buffer.concat([
    cipher.update(JSON.stringify(inner), "utf8"), cipher.final(), cipher.getAuthTag(),
  ]).toString("base64");
}

/** Authenticate and decrypt. The caller advances the counter before parsing JSON. */
export function open(key: Buffer, n: number, c: string): string {
  const bytes = Buffer.from(c, "base64");
  if (bytes.length < TAG_BYTES || bytes.toString("base64") !== c) throw new Error("Invalid E2E ciphertext");
  const tagOffset = bytes.length - TAG_BYTES;
  const decipher = createDecipheriv("aes-256-gcm", key, nonce(n), { authTagLength: TAG_BYTES });
  decipher.setAuthTag(bytes.subarray(tagOffset));
  return Buffer.concat([decipher.update(bytes.subarray(0, tagOffset)), decipher.final()]).toString("utf8");
}
