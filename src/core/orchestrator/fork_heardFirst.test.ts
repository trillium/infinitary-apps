import type { DecisionAnswer } from "@shared/decisions";
import { expect, it } from "vitest";
import { fakeCrewmate, setup } from "../../../tests/helpers/crewHarness";
import { readingsNone } from "../../../tests/helpers/mergeReadings";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import type { ComputerCopiesSide } from "../computers/copies";
import { nativeServing } from "../decisions/decisionModel";
import type { MergeDirection } from "../decisions/mergeQuestion";
import type { MergeWords } from "../decisions/mergeWords";
import { DecisionStore } from "../storage/decisionStore";
import { seedTask } from "../tasks/seedTask";
import { seedProject } from "../workspace/seedProject";
import { MergeDirections } from "./mergeDirections";

/**
 * Intent: the maintainer's ask that a fork change whose checks and review passed merges by itself
 * under the directions they were heard giving, and that a direction only on which sign-in reaches
 * GitHub, recorded without their words, no longer leaves that merge to them. It held 45 offers on
 * 37 tasks, 30 of them after its words were changed to say it never decides who approves a merge.
 */

const HEAD = "5d41402abc4b2a76b9719d911017c592ae0b7d21";

const everyChange: MergeDirection = {
  id: "d-meter-all",
  text: "In meter, every change merges on its own once its checks pass, without asking me.",
  revision: 6,
  origin: "captain-turn",
  heard: { from: "turn" },
  scope: "meter",
};
const signIn: MergeDirection = {
  id: "d-sign-in",
  text: "Reach the code host only through each computer's own command-line sign-in, never the app's. This covers reading checks, pushing and merging. It never decides who approves a merge.",
  revision: 6,
  origin: "captain-turn",
  scope: "everywhere",
};
const billing: MergeDirection = {
  id: "d-meter-billing",
  text: "In meter, a change to billing asks me before it merges.",
  revision: 1,
  origin: "captain-turn",
  heard: { from: "turn" },
  scope: "meter",
};

const card = {
  title: "The meter export writes dates as the utility reads them",
  body: "<p>The export's dates now follow the utility's format.</p>",
};

/** Offers one finished change under `directions`; `answer` is the model's, by the directions it was served. */
function offering(
  directions: MergeDirection[],
  words: Record<string, MergeWords>,
  answer: (served: string[]) => string,
) {
  const h = setup(fakeCrewmate());
  const project = seedProject(h.db, {
    id: "meter",
    name: "meter",
    path: scratchDir("infinitary-meter-"),
    origin: "https://github.com/octo/meter.git",
    delivery: "direct-pr",
    autonomy: true,
  });
  const ledger = new DecisionStore(h.db);
  const merge = new MergeDirections(
    {
      ...h,
      copiesOf: () =>
        ({
          fileStats: async () => [
            { path: "src/export/format.ts", status: "M", added: 4, deleted: 1 },
          ],
        }) as unknown as ComputerCopiesSide,
    },
    {
      ledger,
      words: () => "Fix the meter export's date format.",
      directions: () => directions,
      models: {
        allowsUse: () => true,
        switchMark: () => 0,
        decide: async (_caller, state, questions): Promise<Record<string, DecisionAnswer>> => {
          const read = state.facts.direction;
          const id = read ? String(JSON.parse(String(read)).id).slice("d:".length) : "";
          const reading = readingsNone(questions, words[id]);
          if (reading) return reading;
          const served = JSON.parse(String(state.facts.applicable_directions)) as { id: string }[];
          const version = nativeServing(questions, "meter-decision-model").versions.merge ?? "";
          return {
            merge: { value: answer(served.map((d) => d.id)), outcome: "answered", version },
          };
        },
      },
    },
  );
  const task = seedTask(h.tasks, {
    id: "export-format",
    title: "Fix the meter export's date format",
    status: "running",
    repoId: project.id,
    branch: "inf/export-format",
  });
  h.tasks.delivery.recordChangeEvidence(task.id, { headSha: HEAD });
  const record = h.tasks.get(task.id);
  if (!record) throw new Error("No task export-format");
  return { ledger, merge, record, offer: () => merge.offer(record, undefined, card) };
}

/** As the real answers went: the sign-in direction is named whenever the question offers it. */
const prefersTheAsk = (served: string[]) =>
  served.includes("d:d-sign-in") ? "ask:d:d-sign-in" : "merge:d:d-meter-all";

it.each<MergeWords>(["nothing", "permits", "asks", "bans-some", "permits-bans-some", "unsure"])(
  "merges under a heard direction when the one nobody heard reads as %s about merging",
  async (said) => {
    const at = offering(
      [everyChange, signIn],
      { "d-meter-all": "permits", "d-sign-in": said },
      prefersTheAsk,
    );
    expect((await at.offer())?.choice).toBe("merge:d:d-meter-all");
    expect(at.merge.current(at.record, undefined, HEAD)).toMatchObject({
      choice: "merge:d:d-meter-all",
      direction: { id: "d-meter-all", revision: 6 },
    });
  },
);

it("leaves the merge to the person when a direction nobody heard forbids every merge", async () => {
  const at = offering(
    [everyChange, signIn],
    { "d-meter-all": "permits", "d-sign-in": "bans-all" },
    prefersTheAsk,
  );
  expect((await at.offer())?.choice).toBe("ask:d:d-sign-in");
});

it("leaves the merge to the person under a direction nobody heard where the heard ones settle nothing", async () => {
  const at = offering(
    [everyChange, signIn],
    { "d-meter-all": "permits", "d-sign-in": "asks" },
    (served) => (served.includes("d:d-sign-in") ? "ask:d:d-sign-in" : "none"),
  );
  expect((await at.offer())?.choice).toBe("ask:d:d-sign-in");
});

it("leaves the merge to the person when another heard direction asks about the change", async () => {
  const at = offering(
    [everyChange, billing, signIn],
    { "d-meter-all": "permits", "d-meter-billing": "asks", "d-sign-in": "nothing" },
    (served) => (served.includes("d:d-sign-in") ? "merge:d:d-meter-all" : "ask:d:d-meter-billing"),
  );
  expect((await at.offer())?.choice).toBe("ask:d:d-meter-billing");
});

it("asks again about an unchanged card an earlier build left to the person", async () => {
  const at = offering(
    [everyChange, signIn],
    { "d-meter-all": "permits", "d-sign-in": "nothing" },
    prefersTheAsk,
  );
  const now = await at.offer();
  const target = at.merge.ledgerTarget(at.record);
  if (!now || !target) throw new Error("The offer recorded no answer");
  const { row: _row, ...kept } = now;
  at.ledger.recordMerge(at.record.id, target, Date.now(), {
    ...kept,
    version: "merge15+reading11+words1",
    choice: "ask:d:d-sign-in",
    direction: { id: signIn.id, revision: signIn.revision, words: signIn.text },
  });
  expect(at.merge.current(at.record, undefined, HEAD)).toMatchObject({ choice: "ask:d:d-sign-in" });

  expect((await at.offer())?.choice).toBe("merge:d:d-meter-all");
});
