import { describe, expect, it } from "vitest";
import { ruleHeldPauseBody } from "./fork_useAnywayCard";
import { firstmatePauseCard, RECHECK_ALLOWANCE_LABEL } from "./hostCards";

/**
 * FORK-1915 (docs/use-when.md, "Use anyway"): the captain asked for a way to
 * prove to the first mate that an account it is not taking still has
 * inference left: the card said no connected account had allowance while an
 * account had room and its "at most 10 agents" rule, counting 191 tasks, held
 * it. Use anyway is offered behind a Settings switch that ships on (standing
 * direction d:d-3c69tv).
 */

// Monday 2026-12-28, local time: Work's session reset at 1:20 PM.
const SESSION_RESET = new Date(2026, 11, 28, 13, 20).getTime();
const WORK = {
  accountId: "acct-work",
  label: "Work",
  left: 69,
  by: { k: "agents" as const, max: 10 },
  agents: 191,
  until: SESSION_RESET,
};
const SPENT = "Personal has used up its allowance (resets 2:30pm).";
const CHECKED = " Checked at 11:20am, signed in as Personal.";

function pauseCard(offered: boolean) {
  return firstmatePauseCard("card-fm-no-headroom", {
    pause: "no_headroom",
    body: "",
    accountId: "acct-personal",
    providerName: "Claude",
    ...(offered ? { anyway: { accountId: WORK.accountId, until: SESSION_RESET } } : {}),
  });
}

describe("the spent-allowance card when a rule holds an account with room", () => {
  it("names the account, its room and the rule, and says what one click does", () => {
    const body = ruleHeldPauseBody({ spent: SPENT, held: WORK, checked: CHECKED, offered: true });
    expect(body).toBe(
      "Personal has used up its allowance (resets 2:30pm). Work has 69% left, but its Use when rule holds it: at most 10 agents at once, with 191 counted now. Your messages are kept. Checked at 11:20am, signed in as Personal. Use anyway until 1:20pm sets that rule aside for your first mate alone until then, and it answers on Work now.",
    );
  });

  it("still names the rule with Use anyway switched off, and says the wait instead of the click", () => {
    const body = ruleHeldPauseBody({ spent: SPENT, held: WORK, checked: CHECKED, offered: false });
    expect(body).toBe(
      "Personal has used up its allowance (resets 2:30pm). Work has 69% left, but its Use when rule holds it: at most 10 agents at once, with 191 counted now. Your messages are kept. Checked at 11:20am, signed in as Personal. It resumes when an account resets or the rule allows Work.",
    );
  });

  it("leads with Use anyway as its one default, beside Recheck allowance", () => {
    const actions = pauseCard(true).actions;
    expect(actions[0]).toEqual({
      id: "use-anyway",
      label: "Use anyway until 1:20pm",
      variant: "primary",
      default: true,
      effect: { kind: "host", op: "try-again", arg: "use-anyway:acct-work" },
    });
    expect(actions.filter((action) => action.default)).toHaveLength(1);
    expect(actions.find((action) => action.label === RECHECK_ALLOWANCE_LABEL)).toMatchObject({
      variant: "secondary",
      effect: { kind: "host", op: "try-again", arg: "acct-personal" },
    });
  });

  it("offers no Use anyway while the switch is off: Recheck allowance leads as before", () => {
    const actions = pauseCard(false).actions;
    expect(actions.map((action) => action.id)).not.toContain("use-anyway");
    expect(actions.find((action) => action.default)?.label).toBe(RECHECK_ALLOWANCE_LABEL);
  });
});
