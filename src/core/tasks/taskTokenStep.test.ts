import { describe, expect, it } from "vitest";
import { taskProtocolFixture } from "../../../tests/helpers/taskProtocol";
import { seedTask } from "./seedTask";

/**
 * SCR-120's approved plan, part pool-engine: when a turn's Claude token ran
 * out and the turn went again on the next one, the person sees one line in the
 * feed, on the task whose turn it was.
 */
describe("a turn sent again on the next Claude token", () => {
  it("puts one feed line on the task's timeline", () => {
    const { tasks } = taskProtocolFixture();
    seedTask(tasks, { id: "builder", title: "Build", status: "active" });
    tasks.turns.tokenStepped("builder");
    const lines = tasks.timeline("builder").filter((event) => event.text.includes("next token"));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ kind: "status", feed: true });
  });
});
