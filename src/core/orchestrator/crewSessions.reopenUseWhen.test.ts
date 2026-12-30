/**
 * A reopen on a computer that runs work while one account there is skipped by
 * its Use when rule and every other is spent (docs/use-when.md, "When nothing
 * is allowed"; FORK-1722): the real CrewSupervisor over the real account
 * selectors and Router, with that computer's opens and turns stood in.
 */
import type { AccountUseWhen } from "@shared/accountUseWhen";
import { USE_WHEN_SPENT_WAIT } from "@shared/placement";
import type { ComputerSignIns } from "@shared/signIns";
import { expect, it, vi } from "vitest";
import {
  accountRules,
  computerSelectors,
  homeAttachment,
} from "../../../tests/helpers/accountSelectors";
import {
  fakeCrewmate,
  fakeCrewTimersEachTest,
  reboot,
  setup,
  tick,
} from "../../../tests/helpers/crewHarness";
import {
  opus,
  realRouting,
  servedThere,
  sol,
  startedOnSol,
} from "../../../tests/helpers/leftModelWorld";
import { PI_CONTROL_PROFILE } from "../pi/controlProfile";
import type { CrewMachines } from "../placed/crewMachines";
import { accountKey } from "../placed/placedAccounts";
import type { Router } from "../routing/router";
import type { SessionSpec } from "../session/session";
import { DecisionStore } from "../storage/decisionStore";
import type { CrewmateSpec } from "./crewSession";
import { ModelWaitError } from "./moveErrors";

fakeCrewTimersEachTest();

const MINI = "mini";
const ONLY_WHEN_SAID: AccountUseWhen = { use: "say", when: [] };

/**
 * The task on the Mac mini's account "mine", and what that computer and its accounts say now: two
 * Codex accounts, whose allowance left is `percent`, and a Claude one with room.
 */
async function taskOnMini() {
  const crewmate = fakeCrewmate({ model: sol });
  const h = setup(crewmate, { realRouter: realRouting([sol]).make });
  const taskId = await startedOnSol(h, crewmate);
  h.tasks.placement.setDevice(taskId, MINI);
  const rules: Record<string, AccountUseWhen> = {};
  const percent: Record<string, number> = { mine: 60, other: 80 };
  const signIns = (): ComputerSignIns => ({
    providers: [],
    accounts: ["mine", "other", "claude"].map((id) => ({
      id,
      providerId: id === "claude" ? opus.provider : sol.provider,
      kind: "subscription_oauth" as const,
      label: id,
      enabled: true,
      connected: true,
      pinned: false,
      createdAt: 1,
    })),
    quota: {
      generatedAt: new Date().toISOString(),
      fetchedAt: Date.now(),
      providers: Object.entries({ ...percent, claude: 90 }).map(
        ([accountId, percentRemaining]) => ({
          provider: accountId === "claude" ? "claude" : "codex",
          label: accountId === "claude" ? "Claude" : "Codex",
          accountId,
          accountLabel: accountId,
          status: "ok" as const,
          stale: false,
          windows: [{ id: "weekly", label: "weekly", percentRemaining, windowSeconds: 604_800 }],
        }),
      ),
    },
  });
  // The account of the conversation held there, which stays held when this Mac lets go of it. An
  // open that only reattaches keeps it on that account, whatever account it names
  // (`reattach-only-open.md`). Named none, a new one binds an account with allowance by that
  // computer's own pick, which reads no Use when rule (`bindHere`).
  let bound: string | undefined = "mine";
  let inTurnThere = false;
  const opened: ReturnType<typeof fakeCrewmate>[] = [];
  const open = vi.fn(async (spec: SessionSpec) => {
    if (spec.shape.turns !== "rolling" || !spec.shape.record.reattach)
      bound = spec.binding.accountId ?? Object.keys(percent).find((id) => (percent[id] ?? 0) > 0);
    const session = fakeCrewmate({ model: sol });
    if (inTurnThere) {
      void session.prompt("the turn it was in");
      // One in a turn there says so to whoever follows it (`PlacedSession.subscribe`).
      const { subscribe } = session;
      session.subscribe = (listener) => {
        const stop = subscribe(listener);
        listener({ type: "continuation_started" });
        return stop;
      };
    }
    opened.push(session);
    return session;
  });
  const machines = {
    computers: () => [MINI],
    folders: () => ({ work: "/work/wt", sessions: "/work/sessions" }),
    factories: () => ({ pi: { backend: "pi" as const, controlProfile: PI_CONTROL_PROFILE, open } }),
    ready: () => true,
    reattachOnly: () => true,
    nameOf: () => "Mac mini",
    placeOf: () => ({ where: "on Mac mini", name: "Mac mini" }),
    servingAccount: () => bound,
    accountOf: () => (bound ? accountKey(MINI, bound) : undefined),
    signInsOf: async () => signIns(),
    cutOffOf: () => undefined,
    knows: () => false,
    // No pick there takes an account, so the pool names none for the model (`crewAccount`).
    served: async () => servedThere({ available: [sol], accounts: new Map() }),
  } as unknown as CrewMachines;
  const accounts = homeAttachment(
    computerSelectors(() => signIns(), {
      decisions: new DecisionStore(h.db),
      useWhen: accountRules(rules),
    }),
  );
  const notes: string[] = [];
  const relaunched = reboot(h, vi.fn(), {
    router: h.router as unknown as Router,
    machines,
    accounts,
    specs: [] as CrewmateSpec[],
    broadcastEvent: (event) => {
      if (event.type === "firstmate_note" && event.taskId === taskId) notes.push(event.text);
    },
  });
  const passes = async (count: number) => {
    for (let pass = 0; pass < count; pass += 1) {
      vi.setSystemTime(Date.now() + 60_000);
      await relaunched.watch.sweepTaskLane(taskId, Date.now());
      await tick();
    }
  };
  const { inbox, tasks, db } = h;
  return {
    taskId,
    relaunched,
    rules,
    percent,
    open,
    opened,
    heldOn: () => bound,
    startTurnThere: () => {
      inTurnThere = true;
    },
    endTurnThere: () => {
      inTurnThere = false;
      opened.at(-1)?.settle();
      opened.at(-1)?.emit({ type: "continuation_ended" });
    },
    notes,
    passes,
    inbox,
    tasks,
    db,
  };
}

const waitLine = `"Read the project": ${USE_WHEN_SPENT_WAIT.words}`;

it("lets an open conversation go for its account's rule and waits once, opening nothing while the other accounts are spent, then carries on by itself", async () => {
  const world = await taskOnMini();
  const { taskId, relaunched, rules, percent, open, opened, notes, passes } = world;
  await relaunched.steer.steerCrewmate(taskId, "open it");
  await tick();
  expect(open).toHaveBeenCalledTimes(1);
  opened[0]?.finishPrompt();
  await tick();

  rules[accountKey(MINI, "mine")] = ONLY_WHEN_SAID;
  percent.other = 0;
  await relaunched.steer.steerCrewmate(taskId, "carry on");
  await tick();
  await passes(4);
  expect(open).toHaveBeenCalledTimes(1);
  expect(notes).toEqual([waitLine]);
  expect(world.inbox.allFor(taskId).map((row) => row.text)).toContainEqual(
    expect.stringContaining("carry on"),
  );

  // The other account's allowance resets. The conversation held there is still on the skipped
  // account, so it opens anew on the other one, takes the words, and stays open on it.
  percent.other = 100;
  await passes(1);
  expect(world.heldOn()).toBe("other");
  expect(opened.at(-1)?.promptCalls.join("\n")).toContain("carry on");
  const opens = open.mock.calls.length;
  await passes(3);
  expect(open).toHaveBeenCalledTimes(opens);
  expect(notes.filter((note) => note.includes("moved to"))).toHaveLength(1);
  await relaunched.disposeAll();
});

it("keeps a conversation still in a turn there on the account a rule now skips", async () => {
  // docs/use-when.md, "A task already running": it moves at its next turn, never in the middle of one.
  const world = await taskOnMini();
  const { taskId, relaunched, rules, open, opened, notes } = world;
  world.startTurnThere();
  rules[accountKey(MINI, "mine")] = ONLY_WHEN_SAID;
  await relaunched.steer.steerCrewmate(taskId, "carry on");
  await tick();
  expect(open).toHaveBeenCalledTimes(1);
  expect(world.heldOn()).toBe("mine");
  expect(opened[0]?.disposed).toBe(false);
  expect(world.inbox.allFor(taskId).map((row) => row.text)).toContainEqual(
    expect.stringContaining("carry on"),
  );
  expect(notes.filter((note) => note.includes("moved to"))).toEqual([]);
  await relaunched.disposeAll();
});

it("follows a turn still running there while every account is held or spent, and waits once it ends", async () => {
  // The app started again while the turn ran there: its events and tool calls need a session here.
  const world = await taskOnMini();
  const { taskId, relaunched, rules, percent, open, opened, notes, passes } = world;
  world.startTurnThere();
  rules[accountKey(MINI, "mine")] = ONLY_WHEN_SAID;
  percent.other = 0;
  await relaunched.adoptPlaced(taskId);
  expect(open).toHaveBeenCalledTimes(1);
  expect(world.heldOn()).toBe("mine");
  expect(opened[0]?.disposed).toBe(false);
  expect(notes).toEqual([]);

  world.endTurnThere();
  await tick();
  await relaunched.steer.steerCrewmate(taskId, "carry on").catch(() => undefined);
  await tick();
  await passes(1);
  const opens = open.mock.calls.length;
  await passes(3);
  expect(open).toHaveBeenCalledTimes(opens);
  expect(world.heldOn()).toBe("mine");
  expect(opened.flatMap((session) => session.promptCalls).join("\n")).not.toContain("carry on");
  expect(notes).toEqual([waitLine]);
  await relaunched.disposeAll();
});

it("opens what that computer asks for when it joined an open of the task's own that ends in the wait", async () => {
  const { taskId, relaunched, rules, percent, open, heldOn, notes } = await taskOnMini();
  rules[accountKey(MINI, "mine")] = ONLY_WHEN_SAID;
  percent.other = 0;
  const forItsWords = relaunched.sessions.resumeTask(taskId, "lane-resume");
  const askedThere = relaunched.adoptPlaced(taskId);
  await expect(forItsWords).rejects.toBeInstanceOf(ModelWaitError);
  await askedThere;
  expect(open).toHaveBeenCalledTimes(1);
  expect(heldOn()).toBe("mine");
  expect(notes).toEqual([waitLine]);
  await relaunched.disposeAll();
});

it("says why once when a task with no open conversation reopens to the same wait", async () => {
  const { taskId, relaunched, rules, percent, open, notes, passes } = await taskOnMini();
  rules[accountKey(MINI, "mine")] = ONLY_WHEN_SAID;
  percent.other = 0;
  await relaunched.steer.steerCrewmate(taskId, "carry on").catch(() => undefined);
  await tick();
  await passes(4);
  expect(open).not.toHaveBeenCalled();
  expect(notes).toEqual([waitLine]);
  await relaunched.disposeAll();
});

it("says the reason of the model a kept conversation reopens on, not of a later repair's model", async () => {
  const world = await taskOnMini();
  const { taskId, relaunched, rules, percent, open, notes, passes, tasks, db } = world;
  // The approved builder rested on Sol, and a later repair routed to Opus, whose account has room.
  const token = tasks.get(taskId)?.sessionFile ?? "";
  expect(token).not.toBe("");
  tasks.turns.setConversations(taskId, {
    builder: { token, level: { model: sol, thinkingLevel: "high" } },
    rested: token,
    lastWorked: "builder",
  });
  new DecisionStore(db).recordRouting({
    taskId,
    provider: opus.provider,
    model: opus.id,
    bucket: "standard",
    rule: "R6",
    served: "standard",
    reasons: [],
  });
  rules[accountKey(MINI, "mine")] = ONLY_WHEN_SAID;
  percent.other = 0;
  await relaunched.steer.steerCrewmate(taskId, "carry on").catch(() => undefined);
  await tick();
  await passes(2);
  expect(open).not.toHaveBeenCalled();
  expect(notes).toEqual([waitLine]);
  await relaunched.disposeAll();
});

it("gives the reason once, on the restart's own line, when a restart cut the task before the same wait", async () => {
  const world = await taskOnMini();
  const { taskId, relaunched, rules, percent, open, notes, passes, inbox, tasks } = world;
  rules[accountKey(MINI, "mine")] = ONLY_WHEN_SAID;
  percent.other = 0;
  inbox.enqueue(taskId, { facts: { kind: "turn-resumed", stopped: "quit" } });
  relaunched.watch.announceCarryOn();
  await passes(4);
  expect(open).not.toHaveBeenCalled();
  expect(notes).toEqual([]);
  const said = tasks.timeline(taskId).filter((event) => event.text.includes("Use when rule"));
  expect(said).toHaveLength(1);
  expect(said[0]?.text).toContain("after the app reopened");
  await relaunched.disposeAll();
});
