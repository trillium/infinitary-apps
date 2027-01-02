import { existsSync } from "node:fs";
import { join } from "node:path";
import { builtinPanelSource, FORK_FRAME_PANELS } from "@shared/plugins/frameLib";
import { describe, expect, it } from "vitest";
import { FORK_PANEL_DIRS, panelMessagesPath } from "../../../scripts/generate-messages";

const ROOT = join(__dirname, "../../..");

// Intent: the captain's direction that every file the fork adds carries the fork_ prefix
// (.capabilities/fork-prefix-names.md). A panel's id may hold no underscore, so a fork panel's
// folder is `src/panels/fork_<id>/`, and the panel compiler and the message compiler, which each
// keep the rule, must name that one folder.
describe("the fork's own app panel folders", () => {
  it("are src/panels/fork_<id>, on disk under that name alone", () => {
    expect(FORK_FRAME_PANELS).toEqual(["projects"]);
    expect(builtinPanelSource("projects")).toBe("src/panels/fork_projects");
    expect(existsSync(join(ROOT, "src/panels/fork_projects/manifest.json"))).toBe(true);
    expect(existsSync(join(ROOT, "src/panels/projects"))).toBe(false);
  });

  it("compile their words into the folder the panel compiler builds", () => {
    expect(Object.keys(FORK_PANEL_DIRS).sort()).toEqual([...FORK_FRAME_PANELS].sort());
    expect(FORK_PANEL_DIRS.projects).toBe("src/panels/fork_projects");
    expect(panelMessagesPath("projects")).toBe("src/panels/fork_projects/messages.generated.ts");
  });
});
