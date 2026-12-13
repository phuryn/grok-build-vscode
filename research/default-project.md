# Desktop first-run default project

A first launch with no `workspaceRoots` must still be a working chat. The
project question is not asked.

## Provision (`provisionDefaultProjectDir`)

`ensureWorkspaceRoot` in `src/desktop/electron-host.ts` runs **before**
`GrokSidebar` is constructed (`src/desktop/main.ts`).

1. Make a valid `--workspace=` folder active and retain the other open folders.
2. With saved open folders, restore the active project.
3. On a new profile, create and open the default folder. After chat setup, the
   import review offers recent projects for the person to choose.
4. Once initialized, leave an empty open set empty. The persisted
   `discoverySeedCompleted` key also covers profiles created by older builds.

Default location, in order:

1. `~/AFK Pilot/My First Project` (`preferredDefaultProjectPath` +
   `desktopUserHomeDir` — USERPROFILE on Windows, HOME elsewhere). Not
   TCC-protected on macOS. The **root** and the **first project** are separate
   now: the root contains every project, the first-run folder is one inside it.
   A machine that already has `~/Grok Build` keeps that as its root
   (`shouldUseLegacyRoot`), and nothing is moved. An existing symlink or
   junction at the first-run path is REFUSED rather than adopted — it would
   become the authorized workspace and canonical file authorization resolves to
   the link's target.
2. `app.getPath("userData")` (`fallbackDefaultProjectPath`) when creating (1)
   fails for any reason. Silent. The profile is already writable.

A project is just a folder. No `git init`. The row is ordinary: visible in
the rail, removable, never re-created, never a hidden catch-all.

## Empty open set (`presentEmptyProjectState`)

`workspaceRoot()` still returns `""` on desktop when nothing is open. An
unauthorized cwd is still refused.

When `startSession` has no folder to start in, or the user closes the last
folder, the host emits `setBusy: false` plus `onboarding` `no-project`. That
replaces the HTML-default "Starting" spinner. Chat send and New session stay
blocked until a folder is added.

See `#116`.
