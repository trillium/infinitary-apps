import { describe, expect, it } from "vitest";
import { openInMemoryDatabase } from "../storage/db";
import { ProjectStagesService } from "./service";
import { StageLinker } from "./stageLinker";
import { ProjectStagesStore } from "./store";

/**
 * FORK-1027 part 1: a new task of a project with a goal gets the gate or
 * stage the decision model names, as tags do; a link the captain or the first
 * mate set stays theirs, and a project with no goal costs no request.
 */
type Answer = { outcome: "answered"; value: string } | { outcome: "abstained" };

function setup(answer: Answer) {
  const project = { id: "proj-barterboo", name: "barterboo-posters", archivedAt: null };
  const service = new ProjectStagesService({
    store: new ProjectStagesStore(openInMemoryDatabase()),
    projects: { get: () => project, list: () => [project] },
    repoDirs: () => [],
    taskProject: (taskId) => (taskId.startsWith("BAP-") ? project.id : undefined),
    now: () => 1_000,
  });
  const asked: string[] = [];
  const tasks = {
    get: (id: string) =>
      ({
        id,
        projectId: project.id,
        title: "Check saved data survives an update",
        kind: "work",
      }) as never,
  };
  const linker = new StageLinker({
    tasks,
    service,
    goalOf: () => "Make the saved data survive",
    models: {
      allowsUse: () => true,
      decide: async (
        request: { taskId?: string },
        _state: unknown,
        questions: Record<string, unknown>,
      ) => {
        asked.push(request.taskId ?? "");
        expect(Object.keys((questions.link as { criteria: object }).criteria)).toContain(
          "saved-data-survives",
        );
        return { link: answer } as never;
      },
    },
  });
  const created = (taskId: string) => ({ events: [{ kind: "created", taskId }] }) as never;
  const setGoal = () =>
    service.change(
      { op: "goal", projectId: project.id, stage: "beta", words: "Open to real people" },
      { setter: "firstmate" },
    );
  return { service, linker, asked, created, setGoal };
}

describe("the stage linker", () => {
  it("links a new task to the gate the model names", async () => {
    const { service, linker, created, setGoal } = setup({
      outcome: "answered",
      value: "saved-data-survives",
    });
    await setGoal();
    linker.heard(created("BAP-1"));
    await linker.idle();
    expect(service.linkOf("BAP-1")).toEqual({ gate: "saved-data-survives", setter: "decision" });
  });

  it("links an aim stage, and links nothing when the model abstains or says none", async () => {
    const aim = setup({ outcome: "answered", value: "aim:beta" });
    await aim.setGoal();
    aim.linker.heard(aim.created("BAP-1"));
    await aim.linker.idle();
    expect(aim.service.linkOf("BAP-1")).toEqual({ aim: "beta", setter: "decision" });
    const none = setup({ outcome: "answered", value: "none" });
    await none.setGoal();
    none.linker.heard(none.created("BAP-1"));
    await none.linker.idle();
    expect(none.service.linkOf("BAP-1")).toBeUndefined();
  });

  it("drops a gate the project lacks, and asks nothing of a project without a goal", async () => {
    const lacking = setup({ outcome: "answered", value: "not-a-gate" });
    await lacking.setGoal();
    lacking.linker.heard(lacking.created("BAP-1"));
    await lacking.linker.idle();
    expect(lacking.service.linkOf("BAP-1")).toBeUndefined();
    const goalless = setup({ outcome: "answered", value: "saved-data-survives" });
    goalless.linker.heard(goalless.created("BAP-1"));
    await goalless.linker.idle();
    expect(goalless.asked).toEqual([]);
  });

  it("leaves a link the captain set alone, without asking", async () => {
    const { service, linker, asked, created, setGoal } = setup({
      outcome: "answered",
      value: "aim:beta",
    });
    await setGoal();
    await service.change(
      { op: "link", taskId: "BAP-1", gate: "saved-data-survives" },
      { setter: "captain" },
    );
    linker.heard(created("BAP-1"));
    await linker.idle();
    expect(asked).toEqual([]);
    expect(service.linkOf("BAP-1")).toEqual({ gate: "saved-data-survives", setter: "captain" });
  });
});
