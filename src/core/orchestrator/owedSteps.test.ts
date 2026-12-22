import { describe, expect, it } from "vitest";
import {
  decodeContext,
  fakeClockEachTest,
  setup,
  tick,
  toolsOf,
} from "../../../tests/helpers/firstmateHarness";
import { liveFirstmateTasks } from "../tasks/firstmateTasks";
import { TaskService } from "../tasks/taskService";
import { owedStepId } from "./owedSteps";

fakeClockEachTest();

/**
 * Source: FORK-1158's part promised-steps and the captain's "keep promised
 * next steps as open items". The first mate's note for a captain message
 * lists the steps it still owes in `owes`; the host files each once as a task
 * assigned to the first mate, which a condense and a restart leave open.
 */
const TWO_STEPS = [
  {
    title: "Rebuild the Talon runbook card",
    goal: "The Talon runbook card is shown again with the corrected steps.",
  },
  {
    title: "Tell the captain when the card is up",
    goal: "The captain has a note naming the card once it is shown.",
  },
];
const note = (owes?: { title: string; goal: string }[]) => ({
  id: "talon-answer",
  title: "Talon runbook card is coming",
  body: "<p>I will rebuild the card and tell you when it is up.</p>",
  ...(owes ? { owes } : {}),
});

async function asked() {
  const f = setup({ silent: true });
  await f.agent.converse("please redo the Talon runbook card");
  const askId = f.tasks.capture.listAsks()[0]?.id ?? "";
  const emit = toolsOf(f.specs).get("emit_card");
  if (!emit) throw new Error("No emit_card.");
  const send = async (params: Record<string, unknown>) => {
    try {
      const out = await emit.execute("c", params);
      return out.content[0]?.text ?? "";
    } catch (caught) {
      return caught instanceof Error ? caught.message : String(caught);
    }
  };
  const cardId = (title: string) =>
    f.supervisor.cards.snapshot().find((card) => card.title.length > 0 && card.id.includes(title))
      ?.id ?? "";
  const owed = () => f.tasks.list().filter((row) => row.delivery?.owedStep);
  return { ...f, askId, send, owed, cardId };
}

describe("a note that lists the steps it owes", () => {
  it("files each step once as a task assigned to the first mate, tied to the message and marked", async () => {
    const f = await asked();
    expect(await f.send(note(TWO_STEPS))).toContain("Card shown");
    const rows = f
      .owed()
      .sort((a, b) => (a.delivery?.owedStep?.index ?? 0) - (b.delivery?.owedStep?.index ?? 0));
    expect(rows.map((row) => row.goal)).toEqual(TWO_STEPS.map((step) => step.goal));
    expect(rows.map((row) => row.id)).toEqual([
      owedStepId(f.cardId("talon-answer"), 0),
      owedStepId(f.cardId("talon-answer"), 1),
    ]);
    for (const [index, row] of rows.entries()) {
      expect(row).toMatchObject({
        kind: "work",
        status: "open",
        shape: { doer: "firstmate" },
        delivery: {
          owedStep: {
            ask: f.askId,
            card: f.cardId("talon-answer"),
            index,
            title: TWO_STEPS[index]?.title,
          },
        },
      });
      expect(
        f.tasks
          .timeline(row.id)
          .some((event) => event.kind === "ask" && event.data?.askId === f.askId),
      ).toBe(true);
    }
  });

  it("stays open and listed for the first mate after a restart reads the same record", async () => {
    const f = await asked();
    await f.send(note(TWO_STEPS));
    const reopened = new TaskService({ db: f.db, strict: true });
    expect(liveFirstmateTasks(reopened).map((row) => row.delivery?.owedStep?.title)).toEqual(
      TWO_STEPS.map((step) => step.title),
    );
  });

  it("is listed in the first mate's context for the message it was promised to, as after a condense", async () => {
    const f = await asked();
    await f.send(note(TWO_STEPS));
    const listed = decodeContext(f.agent.buildContextBlock()).firstmate_tasks as Record<
      string,
      unknown
    >[];
    expect(listed.map((row) => [row.title, row.promised_for_message])).toEqual(
      TWO_STEPS.map((step) => [expect.stringContaining(step.title.slice(0, 20)), f.askId]),
    );
  });

  it("files nothing again when the same note is revised", async () => {
    const f = await asked();
    await f.send(note(TWO_STEPS));
    await f.send({
      ...note(TWO_STEPS),
      body: "<p>I will rebuild the card; it takes a few minutes.</p>",
    });
    expect(f.owed()).toHaveLength(2);
  });

  it("files nothing when owes is empty, and refuses nothing", async () => {
    const f = await asked();
    expect(await f.send(note([]))).toContain("Card shown");
    expect(f.owed()).toHaveLength(0);
  });

  it("files nothing while Keep promised steps open is off, and refuses nothing", async () => {
    const f = await asked();
    f.settings.setAppearance({ ...f.settings.getAppearance(), keepPromisedSteps: false });
    expect(await f.send(note())).toContain("Card shown");
    f.settings.setAppearance({ ...f.settings.getAppearance(), keepPromisedSteps: false });
    expect(await f.send({ ...note(TWO_STEPS), id: "second-answer" })).toContain("Card shown");
    expect(f.owed()).toHaveLength(0);
  });
});

describe("a note for a message with no work started that leaves owes out", () => {
  it("is refused once, saying to pass the steps or an empty list, and shows the second time", async () => {
    const f = await asked();
    const first = await f.send(note());
    expect(first).toContain("owes: [{title, goal}]");
    expect(first).toContain("owes: []");
    expect(first).toContain(f.askId);
    expect(f.supervisor.cards.snapshot().some((card) => card.id === f.cardId("talon-answer"))).toBe(
      false,
    );
    expect(await f.send(note())).toContain("Card shown");
    expect(f.owed()).toHaveLength(0);
  });

  it("does not refuse a decision card", async () => {
    const f = await asked();
    const text = await f.send({
      ...note(),
      actions: [
        { id: "go", label: "Go ahead", default: true },
        { id: "wait", label: "Wait" },
      ],
    });
    expect(text).toContain("Card shown");
  });
});

describe("the owed tasks wake the first mate through the ready sweep", () => {
  it("hands each step over once the sweep runs", async () => {
    const f = await asked();
    await f.send(note(TWO_STEPS));
    await tick();
    const handed = f.owed().map((row) => f.tasks.starts.handedToFirstmate(row.id));
    expect(handed).toEqual([true, true]);
  });
});
