import { expect, vi } from "vitest";
import { INTERNAL_PROVIDERS } from "../src/acp-backend";
import type { HostMsg } from "../src/protocol";
import { RemoteClientState } from "../src/remote-client-state";
import type { Session } from "../src/session";
import { GrokSidebar } from "../src/sidebar";

// Keep the host replay methods, routing, remote transforms and scope checks real.
// Replace the provider, catalog, voice service and surface transports.
export function replayHost(session: Session) {
  const local: HostMsg[] = [];
  const remote: HostMsg[] = [];
  const editor: HostMsg[] = [];
  const root = process.cwd();
  const sessions = (activeId?: string | null): HostMsg => ({
    type: "sessions", entries: [], activeId, dots: {}, offset: 0, total: 0, hasMore: false, nextOffset: 0, query: "",
  });
  const clients = new RemoteClientState<Session>(root);
  clients.ready("viewer");
  clients.setActive("viewer", session);
  const tab = { session, binding: 1, ready: true, panel: {
    title: "chat", webview: { postMessage: (m: HostMsg) => editor.push(m) },
  } };
  const sidebar = Object.assign(Object.create(GrokSidebar.prototype), {
    focused: session, host: { appendLine: vi.fn() },
    state: { get: (_key: string, fallback: unknown) => fallback },
    view: { webview: { postMessage: (m: HostMsg) => local.push(m) } },
    editorChats: new Set([tab]), editorDrafts: new Map(), editorChatTitle: () => "chat",
    postEditorVoiceConfigured: vi.fn(), postLocalVoiceBusy: vi.fn(), dotForId: () => "working",
    refreshImplicitChip: vi.fn(), localPreviewChips: () => [], localizeHistoryMessage: (m: HostMsg) => m,
    stopSplitSidebarVoice: vi.fn(), touch: vi.fn(), markRead: vi.fn(), refreshWorkflowCompletions: vi.fn(),
    restorePersistedDraft: vi.fn(), postMode: vi.fn(), postRepoCatalog: vi.fn(),
    postSessionsList: () => local.push(sessions(session.activeSessionId)),
    sessionCwd: () => root, workspaceRoot: () => root, authorizedSessionCwds: () => [root],
    isAuthorizedCwd: (cwd: string) => cwd === root, resolveLocalRepoTarget: () => undefined,
    sessionDisplayName: () => "chat", remoteWorktreeOptions: () => undefined,
    remoteClients: clients, remoteSessionFor: (id: string) => clients.active(id),
    uplink: { broadcastTo: (ids: string[], m: HostMsg) => {
      expect(ids).toEqual(["viewer"]);
      remote.push(m);
    } },
    localRepoCatalogEntries: () => [],
    buildInitialStateMsg: () => ({ type: "initialState", steerByDefault: true, capabilities: { remoteSteering: true } }),
    providerStateMessage: () => ({
      type: "providerState", providers: INTERNAL_PROVIDERS.map(id => ({ id, connected: true })),
    }),
    githubStateMessage: () => ({ type: "githubState" }),
    mcpConnectorsMessage: () => ({ type: "mcpConnectors" }), mcpConnectorAuthorizationMessage: () => undefined,
    mcpServersMessage: () => ({ type: "mcpServers", servers: [] }), welcomeTipsMessage: () => ({ type: "welcomeTips" }),
    modelPinsMessage: () => ({ type: "modelPins" }), projectSetupMessage: () => ({ type: "projectSetup" }),
    githubProjectSetupExtra: () => ({}), defaultProviderForProject: () => "grok", remoteVoice: new Map(),
    voiceBackendState: () => ({}), rememberVoiceConfigured: vi.fn(), seedPostedVoiceConfigured: vi.fn(),
    voiceConfiguredMsg: () => ({ type: "voiceConfigured", configured: false }),
    buildRemoteReposMsg: () => ({ type: "repos", entries: [] }),
    remoteActiveSessionId: (id: string) => clients.active(id)?.activeSessionId,
    buildSessionsList: (_cwd: string, _opts: unknown, id: string | null) => sessions(id),
    buildPinnedSessions: () => ({}), buildRecentSessions: () => ({}),
  });
  return { sidebar, session, tab, clients, local, remote, editor };
}
