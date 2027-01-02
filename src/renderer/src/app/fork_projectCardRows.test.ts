import * as m from "@shared/i18n/messages.generated";
import { projectPillsOf } from "@shared/projectFocus";
import { describe, expect, it } from "vitest";
import { projectCardRows } from "./fork_projectCardRows";

// Intent (FORK-1282 part 1): command search rows "Open <project>" beside the fork's Focus on
// <project> rows, found by the project's name or key, only while the Projects panel is on.

const project = (id: string, key: string, name: string) => ({
  id,
  key,
  name,
  repo: { name: `o/${name}`, delivery: "direct-pr" as const, autonomy: false },
  archived: false,
});

const task = (projectId: string, id: string) =>
  ({
    id,
    projectId,
    status: "open",
    activity: null,
    startPolicy: "when-ready",
    kind: "work",
  }) as never;

const pills = projectPillsOf({
  projects: [
    project("p-bar", "BAR", "barterboo-posters"),
    project("p-fork", "FORK", "infinitary-apps-fork"),
  ],
  tasks: [task("p-bar", "t1"), task("p-fork", "t2")],
});

describe("command search's project card rows", () => {
  it("lists Open <project> for the project the typed name finds", () => {
    expect(projectCardRows(pills, true, "open barterboo")).toEqual([
      {
        projectId: "p-bar",
        label: m.commandProjectCardOpen({ name: "barterboo-posters" }),
        context: "BAR",
        refusal: null,
        card: true,
      },
    ]);
  });

  it("finds a project by its key and by its name's letters in order", () => {
    expect(projectCardRows(pills, true, "FORK").map((row) => row.projectId)).toEqual(["p-fork"]);
    expect(projectCardRows(pills, true, "open iaf").map((row) => row.projectId)).toEqual([
      "p-fork",
    ]);
  });

  it("lists nothing while the Projects panel is off or the board is unread", () => {
    expect(projectCardRows(pills, false, "open")).toEqual([]);
    expect(projectCardRows(null, true, "open")).toEqual([]);
  });

  it("is offered with a single project too, where Focus on is not", () => {
    const one = projectPillsOf({
      projects: [project("p-bar", "BAR", "barterboo-posters")],
      tasks: [task("p-bar", "t1")],
    });
    expect(projectCardRows(one, true, "open").map((row) => row.projectId)).toEqual(["p-bar"]);
  });
});
