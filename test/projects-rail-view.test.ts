/**
 * VS Code projects rail registration + pure section partition.
 */
import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import {
  GROK_PROJECTS_VIEW_ID,
  PANEL_CONTAINER_ID,
  PRIMARY_CONTAINER_ID,
  PROJECTS_CONTAINER_ID,
  SECONDARY_CONTAINER_ID,
} from "../src/view-move";
import {
  partitionRailRepos,
  sameRepoCwd,
} from "../src/projects-rail";
import { manifestLabel } from "../test-support/manifest-nls";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

describe("projects rail view registration", () => {
  const pkg = () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")) as {
      contributes: {
        viewsContainers: { activitybar: { id: string; icon: string }[] };
        views: Record<string, { id: string; type: string; name: string }[]>;
      };
    };
    // View names ship as %key% placeholders; localize before matching on them.
    for (const views of Object.values(manifest.contributes.views)) {
      for (const view of views) view.name = manifestLabel(view.name);
    }
    return manifest;
  };

  it("registers grok.projects in its own activity bar container", () => {
    const containers = pkg().contributes.viewsContainers.activitybar;
    // Container ids without the workbench.view.extension. prefix.
    expect(containers.some((c) => c.id === "grokPrimary")).toBe(true);
    expect(containers.some((c) => c.id === "grokProjects")).toBe(true);
    expect(PRIMARY_CONTAINER_ID).toBe("workbench.view.extension.grokPrimary");
    expect(PROJECTS_CONTAINER_ID).toBe("workbench.view.extension.grokProjects");

    const rail = pkg().contributes.views.grokProjects;
    expect(rail).toBeDefined();
    expect(rail.find((v) => v.id === "grok.projects")).toEqual({
      type: "webview",
      id: "grok.projects",
      name: "Projects",
    });
    expect(GROK_PROJECTS_VIEW_ID).toBe("grok.projects");

    // Chat stays in the secondary container — rail is alongside, not inside.
    const chat = pkg().contributes.views.grokSidebar?.find((v) => v.id === "grok.chat");
    expect(chat).toBeDefined();
    expect(rail.some((v) => v.id === "grok.chat")).toBe(false);
  });

  it("keeps the rail out of every container chat can be moved into", () => {
    // The regression this exists for: the rail shipped inside `grokPrimary`,
    // which moveViewContainerFor("sidebar") also hands the CHAT view. One
    // container for both roles welds them — moving chat drags the rail along,
    // and dragging the rail drags chat. Whatever the move targets are, the
    // rail's container must not be one of them.
    const moveTargets = [PRIMARY_CONTAINER_ID, PANEL_CONTAINER_ID, SECONDARY_CONTAINER_ID];
    expect(moveTargets).not.toContain(PROJECTS_CONTAINER_ID);
    for (const target of moveTargets) {
      const id = target.replace("workbench.view.extension.", "");
      expect(pkg().contributes.views[id]?.some((v) => v.id === "grok.projects") ?? false).toBe(
        false,
      );
    }
  });

  it("gives the rail container a real icon that ships", () => {
    // Both activity-bar containers wear the Grok mark by the owner's choice —
    // the folder glyph that was here briefly read as a file explorer. What still
    // matters is that the icon exists in the package.
    const containers = pkg().contributes.viewsContainers.activitybar;
    const railIcon = containers.find((c) => c.id === "grokProjects")?.icon;
    expect(railIcon).toBeTruthy();
    expect(fs.existsSync(path.join(root, railIcon!))).toBe(true);
  });

  it("extension registers the projects view provider", () => {
    const src = fs.readFileSync(path.join(root, "src", "extension.ts"), "utf8");
    expect(src).toMatch(/GROK_PROJECTS_VIEW_ID/);
    expect(src).toMatch(/resolveProjectsRailView/);
  });
});

describe("partitionRailRepos", () => {
  const repos = [
    { cwd: "/work/zebra", label: "zebra", updatedAt: 90 },
    { cwd: "/work/alpha", label: "alpha", updatedAt: 10 },
    { cwd: "/work/beta", label: "beta", updatedAt: 50 },
  ];

  it("lifts the open folder into current and sorts the rest by name", () => {
    const { current, other } = partitionRailRepos(repos, "/work/beta");
    expect(current?.cwd).toBe("/work/beta");
    expect(other.map((r) => r.label)).toEqual(["alpha", "zebra"]);
  });

  it("treats Windows-style paths as equal for the current match", () => {
    expect(sameRepoCwd("C:\\GitHub\\app", "c:/GitHub/app")).toBe(true);
    const { current } = partitionRailRepos(
      [{ cwd: "C:\\GitHub\\app", label: "app" }],
      "c:/GitHub/app",
    );
    expect(current?.label).toBe("app");
  });

  it("leaves current undefined when the open folder is not in the catalog", () => {
    const { current, other } = partitionRailRepos(repos, "/work/missing");
    expect(current).toBeUndefined();
    expect(other).toHaveLength(3);
  });
});
