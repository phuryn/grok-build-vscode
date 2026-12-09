# Grok unified (2.x) conversation history (#241)

## What changed

- `src/sessions.ts` reads `GROK_HOME/agent-host/sessions/<id>/meta.json` and merges its visible rows with the legacy disk catalog. `discoverRepos` finds projects from the workspace path, and `indexWellFormedSessions` includes unified rows when desktop seeds its first set of projects. Legacy indexing still uses the activity files and reads summaries for the requested page.
- `src/sidebar.ts` uses that catalog for project pages, search, Recent, pins, and the conversation title. Unified titles refresh even when the activity timestamp stays the same. The existing Recent send and open rules and project membership rules still apply. Listing works with Grok stopped.
- `findSessionCatalogCwd` matches unified metadata against currently trusted folders before handing the trusted cwd to the existing ACP `session/load`. A stale cached cwd, a recorded worktree binding, or a duplicate legacy directory cannot authorize a unified conversation in a different folder.
- Delete and Clear all invoke `grok sessions delete <id>` through the configured CLI with the resolved Grok home. Single delete waits for the live writer to exit. Clear all keeps protected sessions and continues after an individual refusal. Host metadata is removed after successful deletion. Legacy directories still use the existing filesystem deletion code.
- `test/grok-agent-host-history.test.ts` exercises both platform path spellings, cold rail and pin reads, mixed stores, trust checks, title refresh, malformed metadata, and the configured fake CLI. The error strings are in the English and Simplified Chinese bundles.

## Decisions and limits

- The first `workspacePaths` entry owns the row. The measured session had one path. POSIX metadata was exercised with fixtures. The live probe supplied in the brief used Windows.
- A unified id takes precedence when both stores contain it. Delete removes a matching legacy copy in the same folder after the CLI succeeds. A legacy copy in a different folder stays in that folder. Records with missing or malformed metadata are skipped and logged once per folder. A later scan can pick up repaired metadata.
- Archived unified sessions stay hidden and Clear all preserves them. Whether the Grok TUI hides them is not checked.
- Unified metadata has no verified message count or empty-transcript signal. Automatic empty-session cleanup stays on the legacy store, so abandoned unified drafts can remain until explicitly cleared. Legacy plan, workflow, generated-media and context-file paths keep their existing scope. AFK Pilot uses its saved names and the title in unified metadata.
- The reader follows the host's resolved Grok home, including `grok.homeDirectory` and the host's `GROK_HOME`. A `GROK_HOME` set solely in a project's dotenv file remains outside the shared catalog, as with legacy history.
- Clear all makes one CLI call per eligible unified id, in order. Interleaved deletes and reopens from separate windows, and a shutdown in the middle of a delete, are not handled. Lease refusals surface as errors.

The existing Recent list uses host activity state to choose conversations before reading the catalog. On VS Code, the Projects rail also uses the chosen-folder set for display, while discovery provides the wider catalog used by project selection and authorization.

## Measured format (Grok 2.0.15, Windows, 2026-12-09)

`grok --version` prints `grok 2.0.15 (f5c6f2a85b5a, public 1.0.106) [unified]`; a version starting with `2.` is the
unified CLI. A conversation created over ACP left `<grokHome>/agent-host/sessions/<id>/` with `meta.json`,
`session.sqlite` (a key/value store, deliberately not read) and small marker files. `meta.json`:

```json
{"schemaVersion":1,"sessionId":"<id>","origin":"host-native","createdAtMs":1796809073441,"updatedAtMs":1796809079017,"title":"<generated title>","isArchived":false,"workspacePaths":["C:\\path\\to\\project"],"latestRootBlobIdHex":"<hex>"}
```

On 2.x, ACP `session/list`, `session/resume` and `session/load` all accept these ids; `session/load` replays the
history, which is how AFK Pilot reopens a Grok conversation. `grok sessions delete <id>` removes one.
