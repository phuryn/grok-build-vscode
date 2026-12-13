import { randomUUID } from "node:crypto";
import type { HostMsg, ProjectImportAction } from "./protocol";
import {
  PROJECT_IMPORT_WINDOW_MS, projectImportCandidates, readProjectImportDecisions,
  type ProjectImportDecisions, type ProjectImportProvider, type ProjectImportScan,
} from "./project-import";
import { normalizeRepoPath } from "./sessions";
import { pathsEqual } from "./worktree";

type OfferMessage = Extract<HostMsg, { type: "projectImportOffer" }>;
type Offer = NonNullable<OfferMessage["offer"]>;
type Recent = Pick<Offer, "id" | "projects" | "reviewing">;

const START_DELAY_MS = 1_000;
const REFRESH_INTERVAL_MS = 3 * 60_000;

interface OfferHost {
  now(): number;
  scan(): Promise<ProjectImportScan>;
  openFolders(): string[];
  listableProviders(): readonly ProjectImportProvider[];
  readDecisions(): unknown;
  writeDecisions(decisions: ProjectImportDecisions): PromiseLike<void>;
  addFolder(cwd: string, activate: boolean): Promise<void>;
  verifyRoot(cwd: string): Promise<boolean>;
  post(message: OfferMessage, local: boolean, remote: boolean): void;
  reportError(): void;
}

/** Owns the cached offer and the snapshot of what the person is reviewing. */
export class ProjectImportOffers {
  private cache?: ProjectImportScan;
  private timer?: ReturnType<typeof setTimeout>;
  private localSubscribed = false;
  private stopped = false;
  private deciding = false;
  private offer: Offer | null = null;
  private recent: Recent | null = null;
  private offerKey?: string;
  private recentKey?: string;
  private publishedProviders?: string;

  constructor(private readonly host: OfferHost) {}

  resetView(): void {
    this.localSubscribed = false;
  }

  viewReady(subscribed: boolean): void {
    if (this.stopped) return;
    this.localSubscribed = subscribed;
    if (subscribed) this.post(false);
    if (!this.timer) this.schedule(START_DELAY_MS);
  }

  dispose(): void {
    this.stopped = true;
    this.resetView();
    clearTimeout(this.timer);
  }

  workspaceChanged(): void {
    this.publish();
  }

  providersChanged(): void {
    if (!this.cache) return;
    const providers = this.host.listableProviders();
    if (providers.join(",") !== this.publishedProviders) this.publish(providers);
  }

  async removed(cwd: string): Promise<void> {
    const now = this.host.now();
    const decisions = this.decisions(now);
    decisions.decidedAt[normalizeRepoPath(cwd)] = now;
    try { await this.host.writeDecisions(decisions); } catch { this.host.reportError(); }
    this.publish();
  }

  async handle(action: ProjectImportAction, origin: "local" | "remote" = "local"): Promise<void> {
    this.providersChanged();
    if (this.stopped || (origin === "local" && !this.localSubscribed) || this.deciding) return;
    const recent = this.recent?.id === action.offerId;
    const review = recent ? this.recent : this.offer;
    if (!review || review.id !== action.offerId) return;
    if (action.type === "openProjectImport") {
      if (review.reviewing) return;
      this.publish();
      if ((recent ? this.recent : this.offer) !== review) return;
      if (this.offer) this.offer.reviewing = false;
      if (this.recent) this.recent.reviewing = false;
      review.reviewing = true;
      this.post();
      return;
    }
    if (!review.reviewing) return;
    if (action.type === "cancelProjectImport") {
      review.reviewing = false;
      if (origin === "local" && !recent && this.offer?.mode === "first" && action.firstRunCard) {
        this.deciding = true;
        try {
          const decisions = this.decisions(this.host.now());
          await this.host.writeDecisions({ ...decisions, firstRunCardClosed: true });
        } catch { this.host.reportError(); }
        finally { this.deciding = false; }
      }
      this.publish(undefined, true);
      return;
    }
    if (recent && action.type === "dismissProjectImport") return;
    const ids = action.type === "addImportedProjects" ? new Set(action.projectIds) : new Set<string>();
    const chosen = review.projects.filter(({ id }) => ids.has(id));
    if (chosen.length !== ids.size || (action.type === "addImportedProjects" && !chosen.length)) return;

    this.deciding = true;
    const now = this.host.now();
    try {
      const startFirstChat = origin === "local" && !this.host.openFolders().length;
      const decisions = this.decisions(now);
      decisions.firstRunDecided = true;
      for (const project of recent ? chosen : review.projects) {
        const key = normalizeRepoPath(project.path);
        decisions.decidedAt[key] = Math.max(decisions.decidedAt[key] ?? 0, now);
      }
      await this.host.writeDecisions(decisions);
      review.reviewing = false;
      for (const project of chosen) {
        if (this.stopped || project.last < this.host.now() - PROJECT_IMPORT_WINDOW_MS
          || !(await this.host.verifyRoot(project.path))) continue;
        if (this.stopped || !this.host.listableProviders().some(provider => project.byProvider[provider])) continue;
        const openFolders = this.host.openFolders();
        if (openFolders.some((cwd) => pathsEqual(cwd, project.path))) continue;
        const key = normalizeRepoPath(project.path);
        const latest = this.decisions(this.host.now()).decidedAt[key];
        if (latest === undefined || latest > now) continue;
        try { await this.host.addFolder(project.path, startFirstChat && !openFolders.length); } catch { this.host.reportError(); }
      }
    } finally {
      this.deciding = false;
      this.publish(undefined, true);
    }
  }

  private decisions(now: number): ProjectImportDecisions {
    return readProjectImportDecisions(this.host.readDecisions(), now);
  }

  private schedule(delay: number): void {
    this.timer = setTimeout(async () => {
      try {
        this.cache = await this.host.scan();
        this.publish();
      } catch {
        this.host.reportError();
      } finally {
        if (!this.stopped) this.schedule(REFRESH_INTERVAL_MS);
      }
    }, delay);
    this.timer.unref();
  }

  private publish(providers?: readonly ProjectImportProvider[], force = false): void {
    if (this.stopped || !this.cache || this.deciding) return;
    const listable = providers ?? this.host.listableProviders();
    const providersKey = listable.join(",");
    if ((this.offer?.reviewing || this.recent?.reviewing) && this.publishedProviders === providersKey) return;
    this.publishedProviders = providersKey;
    const now = this.host.now();
    const decisions = this.decisions(now);
    const mode = decisions.firstRunDecided ? "later" : "first";
    const openFolders = this.host.openFolders();
    const roster = new Set(listable);
    const projects = projectImportCandidates(this.cache, openFolders, decisions, now, roster);
    const all = Object.keys(decisions.decidedAt).length
      ? projectImportCandidates(this.cache, openFolders, { ...decisions, decidedAt: {} }, now, roster)
      : projects;
    const key = JSON.stringify({ mode, firstRunCardClosed: decisions.firstRunCardClosed, projects });
    const recentKey = JSON.stringify(all);
    if (!force && this.offerKey === key && this.recentKey === recentKey) return;
    if (this.offerKey !== key) {
      this.offerKey = key;
      this.offer = projects.length ? {
        id: randomUUID(), mode, reviewing: false, firstRunCardClosed: decisions.firstRunCardClosed,
        projects: projects.map((project) => ({ ...project, id: randomUUID() })),
      } : null;
    }
    if (this.recentKey !== recentKey) {
      this.recentKey = recentKey;
      this.recent = all.length ? {
        id: randomUUID(), reviewing: false,
        projects: all.map((project) => ({ ...project, id: randomUUID() })),
      } : null;
    }
    this.post();
  }

  currentMessage(): OfferMessage | undefined {
    if (this.stopped || this.offerKey === undefined) return;
    const recent = this.recent;
    return { type: "projectImportOffer", offer: this.offer, recent: recent && {
      id: recent.id, count: recent.projects.length, ...(recent.reviewing ? { projects: recent.projects } : {}),
    } };
  }

  private post(remote = true): void {
    const message = this.currentMessage();
    if (message) this.host.post(message, this.localSubscribed, remote);
  }
}
