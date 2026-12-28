/**
 * FORK-1954 (filed from the error sweep SCR-3328): app_change's own `from`
 * and `task`, which cite the captain's words for an act, cite a direction's
 * too. A direction change citing them is heard there or refused naming
 * `value.from`, and is never saved silently unheard, as five revisions of a
 * Keep everywhere were. Each case drives the first mate's own app_change
 * with the real card stack and Crewmate tab, and reads the saved direction
 * back from Knowledge, as `directionsHeard.test.ts` does for a citation in
 * the value.
 */

import { CREWMATE_TAB_VIA } from "@shared/provenance";
import { describe, expect, it } from "vitest";
import {
  bindDirections,
  fakeClockEachTest,
  setup,
  tick,
  toolsOf,
} from "../../../tests/helpers/firstmateHarness";
import type { KnowledgeService } from "../knowledge/knowledgeService";

fakeClockEachTest();

type Harness = ReturnType<typeof setup>;

/** The first mate's app_change on the direction line with its citation beside the value. */
async function directionBeside(
  h: Harness,
  value: Record<string, unknown>,
  beside: { from?: string; task?: string },
  evidence: string,
) {
  const result = await toolsOf(h.specs)
    .get("app_change")
    ?.execute(`direction-${String(value.id)}`, {
      action: "direction",
      value,
      evidence,
      ...beside,
    });
  return result?.content[0]?.text ?? "";
}

function readDirection(knowledge: KnowledgeService, id: string) {
  const read = knowledge.directions.read({ id });
  if (read.state !== "ready") throw new Error(`No direction ${id}: ${read.state}`);
  return read.direction;
}

/** The correction offer the incident's captain answered, with its two Keeps and their reaches. */
function correctionOffer(h: Harness): string {
  const id = h.supervisor.addFirstmateCard({
    title: "Keep this for future work?",
    body: "<p>Keep this instruction for your first mate only?</p>",
    actions: [
      { id: "just-this-time", label: "Just this time", declines: true },
      { id: "keep-other", label: "Keep everywhere" },
      { id: "keep", label: "Keep for your first mate only", default: true },
    ],
  });
  const reaches: Record<string, string> = { keep: "captain", "keep-other": "everywhere" };
  h.supervisor.cards.setKeepReach((cardId, actionId) =>
    cardId === id ? (reaches[actionId] ?? null) : undefined,
  );
  return id;
}

const REFUSED = "Direction refused: nothing was saved.";

describe("a direction citing the captain's words beside its value", () => {
  it("hears a Keep everywhere cited in app_change's own from, at that Keep's reach", async () => {
    const h = setup({ silent: true });
    const knowledge = h.knowledge as KnowledgeService;
    bindDirections(h.agent, knowledge);
    const offer = correctionOffer(h);
    h.supervisor.cardActions.act(offer, "keep-other", "chrome");
    await tick();
    const text =
      "Compile the sources and show the measurements; do not make the captain the judge.";

    const answer = JSON.parse(
      await directionBeside(
        h,
        { op: "add", id: "measurements", scope: "everywhere", text },
        { from: offer },
        "The captain pressed Keep everywhere.",
      ),
    );

    expect(answer.notice).toBeUndefined();
    expect(answer.answer).toMatchObject({
      id: "d:measurements",
      revision: 1,
      heard: { from: "card", card: offer },
    });
    expect(readDirection(knowledge, "measurements")).toMatchObject({
      scope: "everywhere",
      text,
      heard: { from: "card", card: offer, title: "Keep this for future work?" },
      history: [{ revision: 1, heard: { from: "card", card: offer } }],
    });
  });

  it("hears words typed this turn, and a task's Crewmate tab with task beside the value too", async () => {
    const h = setup({
      silent: true,
      seedTasks: [
        {
          id: "t-journeys",
          title: "Run the journeys",
          status: "idle",
          sessionFile: "/tmp/t-j.jsonl",
        },
      ],
    });
    const knowledge = h.knowledge as KnowledgeService;
    bindDirections(h.agent, knowledge);
    const key = h.tasks.get("t-journeys")?.key ?? "t-journeys";
    expect(
      (
        await h.supervisor.steer.steerFromCrewmateTab(
          "t-journeys",
          "From now on run every journey before a merge.",
        )
      ).ok,
    ).toBe(true);
    await h.agent.converse("From now on, squash-merge every pull request.");

    await directionBeside(
      h,
      { op: "add", id: "squash", text: "Squash-merge every pull request." },
      { from: "turn" },
      "The captain said it in this turn.",
    );
    await directionBeside(
      h,
      { op: "add", id: "journeys", text: "Run every journey before a merge." },
      { from: CREWMATE_TAB_VIA, task: key },
      "The captain typed it in the task's Crewmate tab.",
    );

    expect(readDirection(knowledge, "squash").heard).toEqual({ from: "turn" });
    expect(readDirection(knowledge, "journeys").heard).toEqual({
      from: "crewmate-tab",
      task: key,
    });
  });

  it("refuses a citation beside the value that the record does not hold, or task alone, and saves nothing", async () => {
    const h = setup({
      silent: true,
      seedTasks: [
        { id: "t-quiet", title: "A quiet task", status: "idle", sessionFile: "/tmp/t-q.jsonl" },
      ],
    });
    const knowledge = h.knowledge as KnowledgeService;
    bindDirections(h.agent, knowledge);
    const key = h.tasks.get("t-quiet")?.key ?? "t-quiet";
    const silent = correctionOffer(h);
    await h.agent.converse("hello");
    const attempts = [
      [{ from: "card-nope" }, `${REFUSED} There is no card "card-nope"`],
      [
        { from: silent },
        `${REFUSED} The record holds no words of the captain's on card "Keep this for future work?"`,
      ],
      [
        { from: CREWMATE_TAB_VIA, task: key },
        `${REFUSED} The record holds no words the captain typed in ${key}'s Crewmate tab.`,
      ],
      [{ from: CREWMATE_TAB_VIA }, `${REFUSED} crewmate-tab names a task's words`],
      [{ task: key }, `${REFUSED} task names a task only beside from.`],
    ] as const;
    for (const [beside, refusal] of attempts) {
      expect(
        await directionBeside(
          h,
          { op: "add", id: "kept-rule", text: "Keep the rule." },
          beside,
          "Cited words that are not there.",
        ),
      ).toContain(refusal);
      expect(knowledge.directions.read({ id: "kept-rule" })).toEqual({ state: "missing" });
    }
  });

  it("refuses a citation beside the value that disagrees with the value's, naming value.from, and saves nothing", async () => {
    const h = setup({ silent: true });
    const knowledge = h.knowledge as KnowledgeService;
    bindDirections(h.agent, knowledge);
    const offer = correctionOffer(h);
    h.supervisor.cardActions.act(offer, "keep-other", "chrome");
    await tick();
    const rule = { op: "add", id: "reviews", scope: "everywhere", text: "Review every change." };

    expect(
      await directionBeside(
        h,
        { ...rule, from: offer },
        { from: "turn" },
        "Two citations for one change.",
      ),
    ).toBe(
      `${REFUSED} value.from is "${offer}" but app_change's own from is "turn": give the captain's words once, as value.from (and value.task for crewmate-tab or standing), or beside value alone.`,
    );
    expect(
      await directionBeside(
        h,
        { ...rule, from: CREWMATE_TAB_VIA, task: "FORK-1" },
        { task: "FORK-2" },
        "Two tasks for one citation.",
      ),
    ).toBe(
      `${REFUSED} value.task is "FORK-1" but app_change's own task is "FORK-2": give the captain's words once, as value.from (and value.task for crewmate-tab or standing), or beside value alone.`,
    );
    expect(knowledge.directions.read({ id: "reviews" })).toEqual({ state: "missing" });

    // The same citation in both places is one citation, and hears the change.
    await directionBeside(h, { ...rule, from: offer }, { from: offer }, "The same card twice.");
    expect(readDirection(knowledge, "reviews").heard).toMatchObject({ from: "card", card: offer });
  });
});
