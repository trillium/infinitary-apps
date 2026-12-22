/**
 * A Careful builder's report that declares its committed version ready for
 * review starts the independent review as Review carefully does; without the
 * declaration, or with a stop, a check-back or a wait beside it, the first
 * mate is woken as before (the captain's intent for the finish-declared-requests
 * part). Each case drives a real CrewSupervisor through the crew harness with
 * a stand-in for what git answers of the task branch.
 */
import { describe, expect, it, vi } from "vitest";
import {
  endTurn,
  fakeCrewmate,
  fakeCrewTimersEachTest,
  intentOf,
  type SetupExtras,
  setup,
  tick,
} from "../../../tests/helpers/crewHarness";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import type { ReportDeclaration } from "../tasks/taskTurns";
import { seedProject } from "../workspace/seedProject";

fakeCrewTimersEachTest();

const REPORT =
  "Intent: the meter test passes. What changed: the test awaits the flush. Verified: pnpm test. Risk: low. Not done: nothing. The fix is committed.";
const HEAD = "9c2e4b1a7d3f5e6c8b0a1d2e3f4a5b6c7d8e9f01";

async function builder(
  rigor: "reviewed" | "standard" = "reviewed",
  extras: Pick<SetupExtras, "crewFinishesDeclared"> = {},
) {
  const crewmate = fakeCrewmate();
  const h = setup(crewmate, extras);
  seedProject(h.db, {
    id: "meterlab",
    name: "Meterlab",
    path: scratchDir("inf-declared-review-"),
    origin: "https://github.com/octo/meterlab.git",
    delivery: "queue-pr",
  });
  const { taskId } = await h.supervisor.intake.commission({
    title: "Fix the meter test",
    intent: intentOf("fix the meter test"),
    repoId: "meterlab",
    shape: { rigor_ask: rigor },
  });
  await tick();
  vi.mocked(h.workspace.taskWorkStatus).mockResolvedValue({ dirty: false, unlandedCommits: 1 });
  vi.mocked(h.workspace.branchHead).mockResolvedValue(HEAD);
  const report = async (declared: ReportDeclaration) => {
    const onReport = h.specs.at(-1)?.onReport;
    if (!onReport) throw new Error("Missing production report callback");
    await onReport(REPORT, "Committed", declared);
    await endTurn(crewmate, taskId);
  };
  const reviews = () =>
    h.tasks.graph.children(taskId).filter((child) => child.shape?.kind === "review");
  const lastSort = () => h.sorts.filter((sort) => sort.taskId === taskId).at(-1);
  return { h, taskId, report, reviews, lastSort };
}

describe("a report that declares its version ready for review", () => {
  it("starts the review at the committed version and wakes the first mate for nothing", async () => {
    const b = await builder();
    await b.report({ readyForReview: true });
    expect(b.reviews()).toHaveLength(1);
    // The report that started its review is sorted to no wake at all.
    expect(b.lastSort()).toBeUndefined();
    const notes = b.h.tasks.timeline(b.taskId).map((event) => event.text);
    expect(notes.some((text) => text.includes(`of version ${HEAD.slice(0, 7)}`))).toBe(true);
  });

  it("wakes the first mate as before when the report declares nothing", async () => {
    const b = await builder();
    await b.report({});
    expect(b.reviews()).toHaveLength(0);
    expect(b.lastSort()).toMatchObject({ rule: "careful-unreviewed", verdict: "captain" });
  });

  it.each([
    [
      "a stop",
      {
        stop: {
          why: "The project asks before review.",
          until: "the captain says go",
          owner: "captain" as const,
        },
      },
    ],
    ["a check-back", { checkBack: { minutes: 20, waitingFor: "the meter suite" } }],
    ["a wait on the captain", { wait: { reason: "Which unit should the meter show?" } }],
    ["a finish", { finished: true }],
  ])("starts no review beside %s", async (_name, extra) => {
    const b = await builder();
    await b.report({ readyForReview: true, ...extra });
    expect(b.reviews()).toHaveLength(0);
  });

  it("starts no review while a decision card of the task is open, and wakes the first mate as before", async () => {
    const b = await builder();
    const { ladder } = b.h.supervisor as unknown as {
      ladder: { witnesses(taskId: string, now: number): object };
    };
    const real = ladder.witnesses.bind(ladder);
    vi.spyOn(ladder, "witnesses").mockImplementation((taskId, now) => ({
      ...real(taskId, now),
      decisionCardOpen: true,
    }));
    await b.report({ readyForReview: true });
    expect(b.reviews()).toHaveLength(0);
    expect(b.lastSort()).toMatchObject({ rule: "careful-unreviewed" });
  });

  // The fork's crew-finishes-declared switch, off: the report is sorted as before.
  it("starts no review and wakes the first mate as before when the switch is off", async () => {
    const b = await builder("reviewed", { crewFinishesDeclared: () => false });
    await b.report({ readyForReview: true });
    expect(b.reviews()).toHaveLength(0);
    expect(b.lastSort()).toMatchObject({ rule: "careful-unreviewed", verdict: "captain" });
  });

  it("starts no review for work that is not Careful", async () => {
    const b = await builder("standard");
    await b.report({ readyForReview: true });
    expect(b.reviews()).toHaveLength(0);
  });
});
