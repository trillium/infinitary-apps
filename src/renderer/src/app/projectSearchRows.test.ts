import * as m from "@shared/i18n/messages.generated";
import { projectPillsOf } from "@shared/projectFocus";
import { describe, expect, it } from "vitest";
import { projectSearchRows } from "./projectSearchRows";

// The captain's ask: "an easier way to filter by project - my desired way would be a VSCode fuzzy
// search eg command K 'filter by project <name>'".

const project = (id: string, key: string, name: string) => ({
  id,
  key,
  name,
  repo: { name: `o/${name}`, delivery: "direct-pr" as const, autonomy: false },
  archived: false,
});

const pills = projectPillsOf({
  projects: [
    project("p-iris", "IRIS", "iris-notes-finder"),
    project("p-inf", "INF", "infinitary"),
    project("p-web", "WEB", "website"),
    project("p-lab", "LAB", "quota-lab"),
  ],
  tasks: [],
});

const allProjects = { pills, shown: true, focus: null };

describe("command search's projects", () => {
  it("lists only the named project for 'filter by project <name>'", () => {
    expect(projectSearchRows(allProjects, "filter by project website")).toEqual([
      {
        projectId: "p-web",
        label: m.commandProjectFocusOn({ name: "website" }),
        context: "WEB",
        refusal: null,
      },
    ]);
  });

  it("finds a project by its name's letters in order, closer matches first", () => {
    expect(
      projectSearchRows(allProjects, "filter by project qlab").map((row) => row.projectId),
    ).toEqual(["p-lab"]);
    // "inf" is a piece of infinitary, but only letters in order in iris-notes-finder.
    expect(
      projectSearchRows(allProjects, "filter by project inf").map((row) => row.projectId),
    ).toEqual(["p-inf", "p-iris"]);
  });

  // The window's own focus stays listed but runs nothing, as a first mate shown now does in the same search.
  it("refuses the focused project's row and keeps the others choosable", () => {
    const websiteFocused = { pills, shown: true, focus: "p-web" };
    expect(
      projectSearchRows(websiteFocused, "filter by project").map((row) => [
        row.projectId,
        row.refusal,
      ]),
    ).toEqual([
      ["p-iris", null],
      ["p-inf", null],
      ["p-web", m.refuseProjectFocusedNow()],
      ["p-lab", null],
    ]);
  });
});
