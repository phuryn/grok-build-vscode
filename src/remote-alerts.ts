import { hasLiveDelegatedWork } from "./remote-delegated-work";
import type { AlertFrame, AlertReason } from "./remote-frames";
import type { Session } from "./session";

type Request = { reason: AlertReason; id: string | number };
interface Pending {
  kind: AlertFrame["kind"];
  requests: Request[];
  resume?: () => void;
}
const pending = new WeakMap<Session, Pending>();

/** Recheck just the cards offered by live parent events. Another card may
 * belong to a child or replay. Secrets outlive the turn that requested them. */
function waitingFor(session: Session, event: Pending): AlertReason | undefined {
  return event.requests.find(({ reason, id }) => {
    if (reason === "question") return session.pendingQuestions.has(id);
    if (reason === "secret") return session.chatSecrets?.cards.get(String(id))?.status === "open";
    return session.pendingPermissions.has(id) || (reason === "plan" && session.pendingExitPlans.has(id));
  })?.reason;
}

export function retireAlert(session: Session): void {
  pending.delete(session);
}

export function alertAnswerChanged(session: Session): void {
  const event = pending.get(session);
  if (event?.kind === "needs" && !waitingFor(session, event)) retireAlert(session);
}

/** An idle parent can still own a live child. Only a completion already
 * armed by the parent's turn end can be released by a child update. */
export function alertWorkChanged(session: Session): void {
  pending.get(session)?.resume?.();
}

export function offerAlert(
  session: Session,
  offer: "finished" | "failed" | Request,
  visible: () => boolean,
  hasFollowUp: () => boolean,
  reference: () => Promise<string | undefined>,
  send: (frame: AlertFrame) => void,
): void {
  const id = session.activeSessionId;
  const agent = session.provider;
  const turn = session.turnToken;
  const eligible = () => id && id === session.activeSessionId && agent === session.provider && !session.deleted
    && !session.replaying && !session.suppressContent && !session.priming && !turn?.stopRequested;
  if (!eligible()) return;
  const previous = pending.get(session);
  if (typeof offer === "object" && previous?.kind === "needs") {
    previous.requests.push(offer);
    return;
  }
  const kind = typeof offer === "object" ? "needs" : offer;
  const waiting = () => session.pendingQuestions.size || session.pendingPermissions.size || session.pendingExitPlans.size
    || (session.chatSecrets && session.chatSecrets.sessionId === id && [...session.chatSecrets.cards.values()].some(card => card.status === "open"));
  if (kind === "finished" && (waiting() || session.queuedSends.length || hasFollowUp())) return;
  const event: Pending = { kind, requests: typeof offer === "object" ? [offer] : [] };
  pending.set(session, event);
  const busy = () => session.client?.hasRunningBackgroundCommand?.() || session.client?.hasPendingBackgroundReply?.()
    || hasLiveDelegatedWork(session.buffer);

  function ready(): boolean {
    if (pending.get(session) !== event || !eligible()) return false;
    if (kind === "needs" && !waitingFor(session, event)) return false;
    if (kind !== "needs" && session.turnToken) return false;
    if (kind === "finished") {
      if (session.queuedSends.length || session.queuedSendCommit || hasFollowUp() || waiting()) return false;
      if (busy()) {
        event.resume = schedule;
        return false;
      }
    }
    return !visible();
  }

  async function deliver(): Promise<void> {
    if (!ready()) return;
    const ref = await reference();
    if (!ref || !ready()) return;
    if (kind === "needs") {
      const reason = waitingFor(session, event);
      if (reason) send({ t: "alert", agent, ref, kind, reason });
    } else {
      retireAlert(session);
      send({ t: "alert", agent, ref, kind });
    }
  }

  function schedule(): void {
    event.resume = undefined;
    if (visible()) {
      // Watching the parent finish does not mean watching its last child finish.
      if (kind === "finished" && busy()) event.resume = schedule;
      return;
    }
    // Let quick answers, queued sends and automatic follow-ups settle first.
    setTimeout(() => void deliver().catch(() => { /* a failed local write cannot block a turn */ }), 1200).unref?.();
  }
  schedule();
}
