import { describe, expect, it, vi } from "vitest";
import { finish } from "../../../tests/helpers/firstmateDeliveryHarness";
import {
  crewCard,
  drained,
  fakeClockEachTest,
  setup,
  toolsOf,
} from "../../../tests/helpers/firstmateHarness";

fakeClockEachTest();

/**
 * Source: FORK-1181's review of FORK-1158's part promised-steps, and the
 * captain's "keep promised next steps as open items". A step promised in a
 * reply that signs a card off or settles it is filed as on a note, and a
 * write on someone else's card that carries `owes` is refused, since it files
 * nothing.
 */
const STEP = {
  title: "Rebuild the Talon runbook card",
  goal: "The Talon runbook card is shown again with the corrected steps.",
};

const decision = {
  title: "The panels plan is already in infinitary-apps",
  body: "<p>Both panels pieces are planned there.</p>",
  answering: true,
  actions: [
    { id: "ok", label: "That's what I meant", default: true },
    { id: "other", label: "I meant other work", declines: true },
  ],
};

async function replyUnderDecision(card: Record<string, unknown>) {
  const f = setup({ silent: true });
  await f.agent.converse("for infinitary-apps repo'");
  const shown = await toolsOf(f.specs, { asWritten: true })
    .get("emit_card")
    ?.execute("c0", { ...card, owes: [] });
  const cardId = shown?.content[0]?.text?.match(/\((card-fm-[^)]+)\)/)?.[1] ?? "";
  await finish(f, "Shown on a card.");
  vi.advanceTimersByTime(60_000);
  f.supervisor.cardActions.replyToCard(cardId, "this card can close now");
  await drained(f.session, 2);
  const asked = f.supervisor.cards.thread(cardId).messages.at(-1)?.id ?? 0;
  const owed = () => f.tasks.list().filter((row) => row.delivery?.owedStep);
  return { ...f, cardId, asked, owed };
}

function tiedToMessage(f: Awaited<ReturnType<typeof replyUnderDecision>>) {
  const [row] = f.owed();
  const replyAsk = f.tasks.capture.listAsks().at(-1)?.id;
  expect(replyAsk).toBeTruthy();
  expect(row?.delivery?.owedStep?.ask).toBe(replyAsk);
  expect(
    f.tasks
      .timeline(row?.id ?? "")
      .some((event) => event.kind === "ask" && event.data?.askId === replyAsk),
  ).toBe(true);
}

describe("steps promised in a reply that ends a card", () => {
  it("files a step promised in a sign-off, ties it to the message and names it in the result", async () => {
    const f = await replyUnderDecision(decision);
    const signed = await toolsOf(f.specs, { asWritten: true })
      .get("emit_card")
      ?.execute("c1", {
        id: f.cardId,
        reply: "Closing it now; one piece is still to build.",
        answers_message: f.asked,
        signs_off: true,
        owes: [STEP],
      });
    const [row] = f.owed();
    expect(f.owed()).toHaveLength(1);
    expect(row?.goal).toBe(STEP.goal);
    tiedToMessage(f);
    expect(signed?.content[0]?.text).toContain(`Filed 1 step as your tasks: ${row?.key}.`);
  });

  it("files a step promised in a reply that settles a decision", async () => {
    const f = await replyUnderDecision({ ...decision, asking: true });
    const settled = await toolsOf(f.specs, { asWritten: true })
      .get("emit_card")
      ?.execute("c1", {
        id: f.cardId,
        reply: "Lighthouse it is; one piece is still to build.",
        answers_message: f.asked,
        settles: "the panels plan lives in infinitary-apps",
        owes: [STEP],
      });
    const [row] = f.owed();
    expect(f.owed()).toHaveLength(1);
    tiedToMessage(f);
    expect(settled?.content[0]?.text).toContain(`Filed 1 step as your tasks: ${row?.key}.`);
  });
});

describe("owes on a write to someone else's card", () => {
  it("is refused with the steps unfiled", async () => {
    const f = setup({
      silent: true,
      seedTasks: [{ id: "t58", title: "Check if PR 58 merged", status: "idle" }],
      seedCards: [crewCard("card-t58-1", "t58", "PR 58 is ready to merge", "Merge it?")],
    });
    await f.agent.converse("what happened to the PR 58 work?");
    const refused = toolsOf(f.specs, { asWritten: true })
      .get("emit_card")
      ?.execute("c1", {
        id: "card-t58-1",
        title: "PR 58 is ready to merge",
        body: "<p>Merge it?</p>",
        owes: [STEP],
      });
    await expect(refused).rejects.toThrow(/owes cannot ride a write on someone else's card/);
    expect(f.tasks.list().filter((row) => row.delivery?.owedStep)).toHaveLength(0);
  });
});
