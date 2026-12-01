import { createECDH } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createKeyPair, deriveHostSession, derivePeerSession, open, seal } from "../src/remote-e2e";
import vectors from "./fixtures/e2e-v1-vectors.json";

const host = createECDH("prime256v1");
host.setPrivateKey(Buffer.from(vectors.host.privateJwk.d, "base64url"));
const session = deriveHostSession(host, vectors.client.publicKey);

describe("E2E v1 wire vectors", () => {
  it("derives both directional keys and k from the host's private JWK scalar", () => {
    expect(session.hostPublicKey).toBe(vectors.host.publicKey);
    expect(session.c2hKey.toString("hex")).toBe(vectors.c2hKeyHex);
    expect(session.h2cKey.toString("hex")).toBe(vectors.h2cKeyHex);
    expect(session.k).toBe(vectors.k);
  });

  it.each(vectors.samples.filter(({ direction }) => direction === "c2h"))(
    "opens the browser sample at n=$n",
    ({ n, c, inner }) => {
      expect(open(session.c2hKey, n, c)).toBe(JSON.stringify(inner));
    },
  );

  it.each(vectors.samples.filter(({ direction }) => direction === "h2c"))(
    "reproduces the host sample at n=$n",
    ({ n, c, inner }) => {
      expect(seal(session.h2cKey, n, inner)).toBe(c);
    },
  );
});

it("seals between peer hosts with directional keys bound to both device IDs and a separate context", () => {
  const desk = createKeyPair();
  const cloud = createKeyPair();
  const deskKey = desk.getPublicKey("base64url", "uncompressed");
  const cloudKey = cloud.getPublicKey("base64url", "uncompressed");
  const outgoing = derivePeerSession(desk, "desk", "cloud", cloudKey);
  const incoming = derivePeerSession(cloud, "cloud", "desk", deskKey);
  const inner = { id: "request", request: { type: "deliver", text: "sealed prompt" } };
  const ciphertext = seal(outgoing.sendKey, 1, inner);
  expect(open(incoming.receiveKey, 1, ciphertext)).toBe(JSON.stringify(inner));
  expect(open(outgoing.receiveKey, 1, seal(incoming.sendKey, 1, { reply: "queued" }))).toBe('{"reply":"queued"}');
  for (const key of [
    incoming.sendKey,
    derivePeerSession(cloud, "cloud-elsewhere", "desk", deskKey).receiveKey,
    derivePeerSession(cloud, "cloud", "desk-elsewhere", deskKey).receiveKey,
    deriveHostSession(cloud, deskKey).c2hKey,
  ]) expect(() => open(key, 1, ciphertext)).toThrow();
  expect(() => open(incoming.receiveKey, 2, ciphertext)).toThrow();
});
