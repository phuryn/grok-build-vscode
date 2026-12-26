import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import type { HelperCard } from "./agent-helpers";
import { writeFileAtomic } from "./desktop/safe-secrets";

export const HELPER_APP_CLOSED = "The app closed while it was working. Its branch is kept.";

interface SavedCard {
  turn: number;
  offset?: number;
  tool?: string;
  frame: HelperCard;
}

/** One replaceable record per card. The provider owns the rest of the transcript. */
export class HelperCardHistory {
  constructor(private readonly root: string, private readonly log: (message: string) => void) {}

  private directory(id: string): string {
    return path.join(this.root, createHash("sha256").update(id).digest("hex"));
  }

  private read(file: string): SavedCard | undefined {
    try {
      const card = JSON.parse(fs.readFileSync(file, "utf8")) as SavedCard;
      if (card.frame?.snapshot?._meta?.afkPilotHelper === true) return card;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") this.log("[helpers] Could not read a saved helper card.");
    }
  }

  save(id: string, frame: HelperCard, turn: number, tool?: string, offset?: number, replaceOnly = false): void {
    const file = path.join(this.directory(id), frame.snapshot.toolCallId + ".json");
    // The card stays at its launch even when it reports in another turn.
    const { stopToken, ...snapshot } = frame.snapshot;
    try {
      if (replaceOnly && !fs.existsSync(file)) return;
      fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
      writeFileAtomic(file, JSON.stringify({
        turn, tool, offset,
        frame: { type: frame.type, snapshot },
      }));
    } catch {
      this.log("[helpers] Could not save a helper card.");
    }
  }

  load(id: string): SavedCard[] {
    try {
      const directory = this.directory(id);
      return fs.readdirSync(directory).filter(name => /^[a-f0-9-]+\.json$/.test(name))
        .flatMap(name => {
          const card = this.read(path.join(directory, name));
          if (!card) return [];
          const snapshot = card.frame.snapshot;
          if (snapshot.status === "in_progress") {
            const helper = snapshot._meta?.helperCard;
            snapshot.status = "cancelled";
            snapshot.stopAvailable = false;
            snapshot._meta = { ...snapshot._meta, helperCard: {
              ...helper, state: "stopped",
              reason: helper?.state === "asked the person" ? "The permission request was closed." : HELPER_APP_CLOSED,
            } };
          }
          return [card];
        }).sort((a, b) => a.turn - b.turn
          || (a.offset ?? 0) - (b.offset ?? 0)
          || Number(a.frame.snapshot._meta?.startedAt) - Number(b.frame.snapshot._meta?.startedAt));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") this.log("[helpers] Could not restore helper cards.");
      return [];
    }
  }

  truncate(id: string, surviving: number): string[] {
    const directory = this.directory(id);
    const removed: string[] = [];
    try {
      for (const name of fs.readdirSync(directory)) {
        if (!/^[a-f0-9-]+\.json$/.test(name)) continue;
        const file = path.join(directory, name);
        const card = this.read(file);
        if (card && card.turn > surviving) {
          removed.push(card.frame.snapshot.toolCallId);
          fs.unlinkSync(file);
        }
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") this.log("[helpers] Could not truncate saved helper cards.");
    }
    return removed;
  }

  remove(id: string): void {
    try {
      const directory = this.directory(id);
      for (const file of fs.readdirSync(directory)) fs.unlinkSync(path.join(directory, file));
      fs.rmdirSync(directory);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") this.log("[helpers] Could not remove saved helper cards.");
    }
  }
}
