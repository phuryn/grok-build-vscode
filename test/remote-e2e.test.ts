import { createECDH } from "node:crypto";
import { describe, expect, it } from "vitest";
import { deriveHostSession, open, seal } from "../src/remote-e2e";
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
