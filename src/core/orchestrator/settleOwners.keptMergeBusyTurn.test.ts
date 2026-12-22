/**
 * A kept merge approval that held back because its crewmate was mid-turn.
 * A model check of the settle lock found it could be stranded in five steps:
 * the crewmate is mid-turn; the approval of pull request X runs, sees the
 * crewmate working and sends nothing; a merge of pull request Y waits for
 * the turn's end; the turn ends and Y's merge takes the task's settle; Y
 * finishes and nothing runs X's approval again. The model's callers were a
 * simplified copy, so this case plays the five steps on the real ones: X
 * merges after Y's merge finished, and the two merges never go out at once.
 * It drives a real CrewSupervisor through the crew harness
 * (tests/helpers/crewHarness.ts) over the kept merge fixture's real project
 * folder (tests/helpers/crewHarnessGit.ts), with a GitHub stand-in for each
 * pull request's project.
 */

import type { MergeReview } from "@shared/mergeReview";
import { describe, expect, it, vi } from "vitest";
import { fakeCrewTimersEachTest, tick } from "../../../tests/helpers/crewHarness";
import {
  APPROVED,
  approved,
  KeptForge,
  repairTurn,
} from "../../../tests/helpers/crewHarnessGit";
import { deferred } from "../../../tests/helpers/deferred";
import { seedDelivery } from "../../../tests/helpers/taskDelivery";

// This file chains real git and is not about the utility-QoS clamp, so what
// the product spawns runs at this run's own priority (tests/helpers/unclampedQos.ts).
vi.mock("../utilityQos", async (importOriginal) =>
  (await import("../../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);

fakeCrewTimersEachTest();

const OTHER = "https://github.com/o/other.git";

describe("a kept merge approval that held back while its crewmate worked", () => {
  it("merges after the merge that waited for the turn's end, and never beside it", async () => {
    // X is a pull request in another project, approved by the captain's
    // click on its merge card; Y is the task's own pull request.
    const x = new KeptForge();
    const h = await approved({ forgeFor: (repo, own) => (repo?.origin === OTHER ? x : own) });
    const y = h.forge;
    const { repo } = await h.repos.setup({ kind: "init", name: "other-meter" });
    h.repos.configure(repo.id, { origin: OTHER, delivery: "direct-pr" });
    x.referencedBranch = "fm/task-other-meter";
    const read = x.pull.bind(x);
    x.pull = async (number) => ({ ...(await read(number)), headRepo: "o/other" });
    const review: MergeReview = {
      id: "review-other-meter",
      repoId: repo.id,
      kind: "github",
      host: "github.com",
      owner: "o",
      name: "other",
      number: 7,
      headSha: APPROVED,
      base: "main",
      branch: "fm/task-other-meter",
      method: "squash",
      title: "fix: ship the other meter",
      at: Date.now(),
    };
    seedDelivery(h.tasks, h.taskId, { mergeReviews: [review], checkTarget: review, prNumber: 7 });
    await repairTurn(h, async () => {
      await h.emit("Merge the other meter");
    });
    const xCard = h.cards().find((card) => card.title === "Merge the other meter");
    if (!xCard) throw new Error("The fixture needs the other project's merge card.");
    seedDelivery(h.tasks, h.taskId, {
      checkTarget: undefined,
      prNumber: 7,
      prUrl: "https://github.com/o/r/pull/7",
    });

    // Each merge request a host takes, in order, and the most out at once.
    const order: string[] = [];
    let out = 0;
    let mostOut = 0;
    const yOut = deferred<void>();
    const yAnswers = deferred<void>();
    for (const [name, forge] of [
      ["X", x],
      ["Y", y],
    ] as const) {
      forge.beforeLeaving = async () => {
        out += 1;
        mostOut = Math.max(mostOut, out);
        order.push(`${name} out`);
        if (name === "Y") {
          yOut.resolve();
          await yAnswers.promise;
        }
      };
      const putIn = forge.putIn.bind(forge);
      forge.putIn = async (...args) => {
        try {
          return await putIn(...args);
        } finally {
          out -= 1;
          order.push(`${name} answered`);
        }
      };
    }

    // X's checks are red at the click, so the captain's approval stands and waits.
    x.states = ["failure"];
    h.supervisor.cardActions.act(xCard.id, "merge");
    await vi.waitFor(() =>
      expect(h.authorization()).toMatchObject({ status: "standing", waiting: { on: "checks" } }),
    );
    // The click made X the task's current change; its crewmate's check_change
    // makes the task's own pull request current again.
    seedDelivery(h.tasks, h.taskId, { checkTarget: undefined });
    expect(order).toEqual([]);

    // 1. The crewmate is mid-turn.
    await h.supervisor.steer.steerCrewmate(h.taskId, "label the meter's dial");
    await tick();
    expect(h.supervisor.settling.locks.working(h.taskId)).toBe(true);

    // 2. X's checks pass and its approval runs, as the check watch runs it:
    // it sees the crewmate working and sends nothing.
    x.states = ["success"];
    await h.supervisor.settling.kept.runMergeAuthorization(h.taskId);
    await tick();
    expect(order).toEqual([]);
    expect(h.authorization()?.status).toBe("standing");

    // 3. A merge of Y, the settle every merge of the task's own change goes
    // through, waits for the turn's end holding the task's settle.
    const yMerge = h.supervisor.settling.settle.settleTaskGuarded(
      h.taskId,
      "merge-pr",
      undefined,
      "captain",
      false,
      undefined,
      "continue",
    );
    await tick();
    expect(h.tasks.get(h.taskId)?.pendingSettle).toMatchObject({ mode: "merge-pr" });
    expect(h.supervisor.settling.locks.holder(h.taskId)).toBe("merge-pr");

    // 4. The turn ends: Y's merge takes the settle and its request goes out,
    // and X's request does not while Y's is out.
    h.crewmate.finishPrompt();
    await yOut.promise;
    await tick();
    expect(order).toEqual(["Y out"]);

    // 5. Y's merge finishes. Its crewmate hears it in a new turn, so X's
    // approval holds back again and sends nothing while that turn runs.
    yAnswers.resolve();
    await expect(yMerge).resolves.toMatchObject({ ok: true });
    await tick();
    expect(y.merges).toEqual([APPROVED]);
    expect(h.crewmate.promptCalls.at(-1)).toContain("your merge card merged #7");
    expect(h.supervisor.settling.locks.working(h.taskId)).toBe(true);
    expect(order).toEqual(["Y out", "Y answered"]);

    // That turn ends, and X's approval merges X with no click.
    h.crewmate.finishPrompt();
    await vi.waitFor(() => expect(x.merges).toEqual([APPROVED]));
    expect(order).toEqual(["Y out", "Y answered", "X out", "X answered"]);
    expect(mostOut).toBe(1);
  });
});
