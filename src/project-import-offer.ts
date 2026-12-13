import { randomUUID } from "node:crypto";
import type { HostMsg, WebviewMsg } from "./protocol";
import {
  PROJECT_IMPORT_WINDOW_MS, projectImportCandidates, readProjectImportDecisions,
  type ProjectImportDecisions, type ProjectImportProvider, type ProjectImportScan,
} from "./project-import";
import { normalizeRepoPath } from "./sessions";
import { pathsEqual } from "./worktree";

type OfferMessage = Extract<HostMsg, { type: "projectImportOffer" }>;
type Offer = NonNullable<OfferMessage["offer"]>;
export type ProjectImportAction = Extract<WebviewMsg, {
  type: "openProjectImport" | "addImportedProjects" | "dismissProjectImport";
}>;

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
  post(message: OfferMessage): void;
  reportError(): void;
}

/** Owns the cached offer and the snapshot of what the person is reviewing. */
export class ProjectImportOffers {
  private cache?: ProjectImportScan;
  private timer?: ReturnType<typeof setTimeout>;
  private ready = false;
  private stopped = false;
  private deciding = false;
  private offer: Offer | null = null;
  private published?: string;
  private publishedProviders?: string;

  constructor(private readonly host: OfferHost) {}

  resetView(): void {
    this.ready = false;
    this.offer = null;
    this.published = undefined;
    this.publishedProviders = undefined;
  }

  viewReady(subscribed: boolean): void {
    if (this.stopped) return;
    this.resetView();
    this.ready = subscribed;
    this.publish();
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
    if (!this.ready || !this.cache) return;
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

  async handle(action: ProjectImportAction): Promise<void> {
    this.providersChanged();
    const offer = this.offer;
    if (!this.ready || this.deciding || !offer || offer.id !== action.offerId) return;
    if (action.type === "openProjectImport") {
      if (offer.reviewing) return;
      this.publish();
      if (this.offer !== offer) return;
      offer.reviewing = true;
      this.host.post({ type: "projectImportOffer", offer });
      return;
    }
    if (!offer.reviewing) return;
    const ids = action.type === "addImportedProjects" ? new Set(action.projectIds) : new Set<string>();
    const chosen = offer.projects.filter(({ id }) => ids.has(id));
    if (chosen.length !== ids.size || (action.type === "addImportedProjects" && !chosen.length)) return;

    this.deciding = true;
    const now = this.host.now();
    try {
      const wasEmpty = !this.host.openFolders().length;
      const decisions = this.decisions(now);
      decisions.firstRunDecided = true;
      for (const project of offer.projects) {
        const key = normalizeRepoPath(project.path);
        decisions.decidedAt[key] = Math.max(decisions.decidedAt[key] ?? 0, now);
      }
      await this.host.writeDecisions(decisions);
      this.offer = null;
      this.published = undefined;
      for (const project of chosen) {
        if (this.stopped || project.last < this.host.now() - PROJECT_IMPORT_WINDOW_MS
          || !(await this.host.verifyRoot(project.path))) continue;
        if (this.stopped || !this.host.listableProviders().some(provider => project.byProvider[provider])) continue;
        const openFolders = this.host.openFolders();
        if (openFolders.some((cwd) => pathsEqual(cwd, project.path))) continue;
        const key = normalizeRepoPath(project.path);
        const latest = this.decisions(this.host.now()).decidedAt[key];
        if (latest === undefined || latest > now) continue;
        try { await this.host.addFolder(project.path, wasEmpty && !openFolders.length); } catch { this.host.reportError(); }
      }
    } finally {
      this.deciding = false;
      this.publish();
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

  private publish(providers?: readonly ProjectImportProvider[]): void {
    if (!this.ready || !this.cache || this.deciding) return;
    const listable = providers ?? this.host.listableProviders();
    const providersKey = listable.join(",");
    if (this.offer?.reviewing && this.publishedProviders === providersKey) return;
    this.publishedProviders = providersKey;
    const now = this.host.now();
    const decisions = this.decisions(now);
    const mode = decisions.firstRunDecided ? "later" : "first";
    const projects = projectImportCandidates(this.cache, this.host.openFolders(), decisions, now, new Set(listable));
    const key = JSON.stringify({ mode, projects });
    if (this.published === key) return;
    this.published = key;
    this.offer = projects.length ? {
      id: randomUUID(), mode, reviewing: false,
      projects: projects.map((project) => ({ ...project, id: randomUUID() })),
    } : null;
    this.host.post({ type: "projectImportOffer", offer: this.offer });
  }
}
