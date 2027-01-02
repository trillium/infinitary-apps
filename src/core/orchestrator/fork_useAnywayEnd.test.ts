import { describe, expect, it, vi } from "vitest";
import { notes, runtimeKind, setupWithFlagship } from "../../../tests/helpers/firstmateFlagship";
import { type FakeSession, fakeClockEachTest, tick } from "../../../tests/helpers/firstmateHarness";
import { anywayStore } from "../routing/fork_useAnyway";
import { openInMemoryDatabase } from "../storage/db";
import { SettingsStore } from "../storage/settingsStore";

/**
 * FORK-1915 (docs/use-when.md, "Use anyway"): the first mate's card offers
 * one click to use an account its Use when rule holds anyway until that
 * account's next reset, from the captain's ask for a way to prove to the
 * first mate that an account it is not taking still has inference left. At
 * that reset the first mate's use ends too, and a pass pressed for a task
 * never carries it on. Real parts: the agent, its seat and ladder, the
 * Flagship and its card, and the home's record of passes. Stand-ins: the
 * home's account pick (Work's rule holds it for the first mate except while
 * the first mate's pass holds), the model sessions and the clock.
 */

fakeClockEachTest();

const PERSONAL = "acct_personal";
const WORK = "acct_work";
const PAUSE_CARD = "card-fm-no-headroom";

function setupHeld() {
  // Work's five-hour session resets an hour from now: the pass ends there.
  const resetsAt = Date.now() + 60 * 60_000;
  const passes = anywayStore(new SettingsStore(openInMemoryDatabase()));
  const passUntil = (id: string) => passes.passUntil(id, "firstmate", Date.now());
  const t = setupWithFlagship({
    accounts: [
      { id: PERSONAL, providerId: "openai-codex", label: "Personal", enabled: true },
      { id: WORK, providerId: "openai-codex", label: "Work", enabled: true, resetsAt },
    ],
    rules: {
      rulesAllow: (id) => id !== WORK || passUntil(id) !== undefined,
      ruleHold: (id) =>
        id === WORK && passUntil(id) === undefined ? { by: "say", agents: 0 } : undefined,
      anyway: {
        offerOn: () => true,
        pass: (id, until) => passes.setPass(id, "firstmate", until, Date.now()),
        passUntil,
        seatMove: passes.seatMove,
        setSeatMove: passes.setSeatMove,
      },
    },
  });
  t.setHeadroom(PERSONAL, 60);
  t.setHeadroom(WORK, 40);
  return { t, resetsAt, passes };
}

/** The seat's newest session answers the turn it holds. */
async function answered(t: ReturnType<typeof setupWithFlagship>): Promise<void> {
  (t.sessions.at(-1) as FakeSession).resolveNextPrompt();
  await tick();
}

/** Personal runs dry, the card offers Use anyway on Work, and the captain presses it. */
async function usedAnyway(t: ReturnType<typeof setupWithFlagship>): Promise<void> {
  await t.agent.converse("first");
  expect(t.agent.boundAccount()).toBe(PERSONAL);
  await answered(t);
  t.setHeadroom(PERSONAL, 0);
  await t.agent.converse("second");
  await tick();
  const card = t.cards().find((entry) => entry.id === PAUSE_CARD);
  expect(card?.actions.find((action) => action.default)?.id).toBe("use-anyway");
  t.supervisor.cardActions.act(PAUSE_CARD, "use-anyway");
  await tick();
  expect(t.agent.boundAccount()).toBe(WORK);
  expect((t.sessions.at(-1) as FakeSession).prompts.at(-1)).toContain("second");
  await answered(t);
}

describe("the first mate's Use anyway at the account's reset", () => {
  it("stays on the account until its reset, then goes back to its own account once that has room", async () => {
    const { t, resetsAt } = setupHeld();
    await usedAnyway(t);

    await t.agent.converse("before the reset");
    await tick();
    expect(t.agent.boundAccount()).toBe(WORK);
    expect((t.sessions.at(-1) as FakeSession).prompts.at(-1)).toContain("before the reset");
    await answered(t);

    // Personal's allowance came back by the time Work's session reset.
    vi.setSystemTime(resetsAt + 60_000);
    t.setHeadroom(PERSONAL, 60);
    await t.agent.converse("after the reset");
    await tick();
    expect(t.settings.getFirstmateAccount()).toBe(PERSONAL);
    expect(runtimeKind(t.specs.at(-1))).toBe(`runtime-${PERSONAL}`);
    expect(notes(t.events)).toContain(
      "Your first mate moved to Personal - Work has reset, and its Use when rule holds it again.",
    );
    expect((t.sessions.at(-1) as FakeSession).prompts.at(-1)).toContain("after the reset");
  });

  it("with its own account still spent at the reset, pauses and offers Use anyway again", async () => {
    const { t, resetsAt } = setupHeld();
    await usedAnyway(t);
    const onWork = t.sessions.at(-1) as FakeSession;

    // Work's reading now names its next session's reset.
    vi.setSystemTime(resetsAt + 60_000);
    t.account(WORK).resetsAt = resetsAt + 5 * 60 * 60_000;
    await t.agent.converse("after the reset");
    await tick();
    expect(t.settings.getFirstmateAccount()).toBe(PERSONAL);
    expect(onWork.prompts.some((prompt) => prompt.includes("after the reset"))).toBe(false);
    const card = t.cards().find((entry) => entry.id === PAUSE_CARD);
    expect(card?.actions.find((action) => action.default)?.id).toBe("use-anyway");
  });

  it("a pass pressed for a task after the reset does not carry the first mate's use on", async () => {
    const { t, resetsAt, passes } = setupHeld();
    await usedAnyway(t);

    // Before the first mate's next turn, a task's record uses Work anyway until its next reset.
    vi.setSystemTime(resetsAt + 60_000);
    passes.setPass(WORK, { taskId: "held-start" }, resetsAt + 5 * 60 * 60_000, Date.now());
    t.setHeadroom(PERSONAL, 60);
    await t.agent.converse("after the reset");
    await tick();
    expect(t.settings.getFirstmateAccount()).toBe(PERSONAL);
    expect((t.sessions.at(-1) as FakeSession).prompts.at(-1)).toContain("after the reset");
  });
});
