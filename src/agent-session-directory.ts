import { randomUUID } from "node:crypto";
import { posix, win32 } from "node:path";

export interface AgentSessionRow {
  handle: string;
  title: string;
  harness: string;
  project: string;
  machine: string;
  state: "working" | "waiting for you" | "idle";
}

export interface AgentSessionCandidate<T> {
  session: T;
  /** Present only for a live conversation with a ready client. */
  sessionId?: string;
  lifetime?: object;
  title?: string;
  harness: string;
  projectLabel?: string;
  projectCwd: string;
  turnToken?: object;
  waiting: boolean;
  readOnly?: boolean;
}

export function cleanAgentLabel(value: string | undefined, fallback: string): string {
  const text = value?.replace(/[\p{Cc}\p{Cf}]/gu, " ").trim();
  // Titles and project labels can come from the provider or the user. Reject
  // path-shaped labels, including paths embedded in otherwise readable titles.
  if (!text || /[a-z]:[\\/]|\\\\|(?:^|[^\w./-])\/\S/i.test(text)) return fallback;
  // Cut, then trim again: a cut at a space would leave one, and the renderer
  // only recognizes a received message whose labels carry no outer spaces.
  return text.slice(0, 100).trimEnd();
}

export class AgentSessionDirectory<T extends object> {
  private readonly handles = new WeakMap<T, { sessionId: string; lifetime?: object; handle: string }>();

  constructor(private readonly newHandle: () => string = randomUUID) {}

  list(candidates: Iterable<AgentSessionCandidate<T>>, machineLabel: string): Array<{ session: T; row: AgentSessionRow; readOnly?: boolean }> {
    const live: Array<{ session: T; row: AgentSessionRow; readOnly?: boolean }> = [];
    for (const candidate of candidates) {
      const { session, sessionId } = candidate;
      if (!sessionId) continue;
      let identity = this.handles.get(session);
      if (identity?.sessionId !== sessionId || identity.lifetime !== candidate.lifetime) {
        identity = { sessionId, lifetime: candidate.lifetime, handle: this.newHandle() };
        this.handles.set(session, identity);
      }
      const basename = win32.basename(posix.basename(candidate.projectCwd));
      live.push({
        session,
        readOnly: candidate.readOnly,
        row: {
          handle: identity.handle,
          title: cleanAgentLabel(candidate.title, "New session"),
          harness: candidate.harness,
          project: cleanAgentLabel(candidate.projectLabel, cleanAgentLabel(basename, "No project")),
          machine: cleanAgentLabel(machineLabel, "This host"),
          state: candidate.waiting ? "waiting for you" : candidate.turnToken ? "working" : "idle",
        },
      });
    }
    return live;
  }
}
