import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { zip, type Entry } from "./fixtures/zip-archive";
import { afterEach, describe, expect, it } from "vitest";
import { extractZipFile } from "../src/zip-extract";

const roots: string[] = [];
async function tempRoot(): Promise<string> {
  const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), "grok-agy-managed-test-"));
  roots.push(root);
  return root;
}
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => fs.promises.rm(root, { recursive: true, force: true })));
});


describe("zip extraction", () => {
  async function extract(entries: Entry[]): Promise<{ root: string; files: string[] }> {
    const root = await tempRoot();
    const file = path.join(root, "a.zip");
    await fs.promises.writeFile(file, zip(entries));
    const files = await extractZipFile(file, path.join(root, "out"));
    return { root, files };
  }

  it("streams stored and deflated entries, directories and empty files", async () => {
    const { root, files } = await extract([
      { name: "dir/" },
      { name: "dir/stored.txt", body: Buffer.from("stored"), method: 0 },
      { name: "deflated.bin", body: Buffer.alloc(200_000, 7) },
      { name: "empty.txt" },
    ]);
    expect(files.map((file) => path.relative(path.join(root, "out"), file).replace(/\\/g, "/")).sort())
      .toEqual(["deflated.bin", "dir/stored.txt", "empty.txt"]);
    expect(fs.readFileSync(path.join(root, "out", "dir", "stored.txt"), "utf8")).toBe("stored");
    expect(fs.readFileSync(path.join(root, "out", "deflated.bin")).equals(Buffer.alloc(200_000, 7))).toBe(true);
  });

  it("refuses entries that would land outside the destination", async () => {
    await expect(extract([{ name: "../evil.txt", body: Buffer.from("x") }])).rejects.toThrow(/Unsafe/);
    await expect(extract([{ name: "/abs.txt", body: Buffer.from("x") }])).rejects.toThrow(/Unsafe/);
  });

  it("refuses what the pinned archives never use", async () => {
    await expect(extract([{ name: "a", body: Buffer.from("x"), flags: 1 }])).rejects.toThrow(/Encrypted/);
    await expect(extract([{ name: "a", body: Buffer.from("x"), zip64: true }])).rejects.toThrow(/ZIP64/);
    const root = await tempRoot();
    const file = path.join(root, "not.zip");
    await fs.promises.writeFile(file, "not a zip at all, just some text that is long enough");
    await expect(extractZipFile(file, path.join(root, "out"))).rejects.toThrow(/Not a zip/);
  });
});

