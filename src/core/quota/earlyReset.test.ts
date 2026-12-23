import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import type { QuotaProviderView } from "@shared/quota";
import { describe, expect, it } from "vitest";
import type { AccountChange, AccountNow, Reach } from "../computers/computers";
import { earlyResets } from "./earlyReset";
import { buildWindow } from "./pace";
import { pushedProviderViews } from "./pushedQuota";

/**
 * Intent: the captain's ask of December 2026: "when a quota reading shows a
 * limit has reset earlier than it said, restart the work that limit stopped."
 * The accounts and times are the case it came from: setup-token accounts on
 * work computers refused on a Tuesday evening for a weekly limit that "resets
 * Dec 28 at 4pm", while the home's own sign-in for the same login read 98%
 * left an hour later.
 */

const MINUTE = 60_000;
const STOPPED = Date.parse("2026-12-23T03:01:53Z");
const NAMED_RESET = Date.parse("2026-12-29T00:00:00Z");
const LOGIN = "builder@example.com";

type Side = { reach: Reach; takes: boolean; accounts: AccountNow[]; rows: QuotaProviderView[] };

/** An account signed in to `LOGIN` in its own right, read by the allowance sensor. */
function signedIn(id: string, over: Partial<AccountNow> = {}): AccountNow {
  return {
    id,
    providerId: CLAUDE_PROVIDER_ID,
    label: id,
    enabled: true,
    kind: "subscription_oauth",
    onTerminalLogin: false,
    onAccess: false,
    spent: false,
    identity: LOGIN,
    ...over,
  };
}

/** A setup-token account for `LOGIN`, stopped by the weekly limit. */
function held(id: string, over: Partial<AccountNow> = {}): AccountNow {
  const { identity: _none, ...account } = signedIn(id);
  return {
    ...account,
    onAccess: true,
    spent: true,
    tokenLogin: LOGIN,
    spentHold: { since: STOPPED, resetsAt: NAMED_RESET },
    ...over,
  };
}

/** A sensed row: the session and weekly windows, each with its percent left. */
function sensed(
  accountId: string,
  measuredAt: number,
  left: { session?: number; week?: number },
  over: Partial<QuotaProviderView> = {},
): QuotaProviderView {
  const window = (id: string, label: string, percentRemaining: number, resetsAtMs: number) =>
    buildWindow({ id, label, percentRemaining, resetsAtMs, now: measuredAt });
  return {
    provider: "claude",
    label: "Claude",
    accountId,
    accountLabel: accountId,
    status: "ok",
    stale: false,
    measuredAt,
    windows: [
      ...(left.session === undefined
        ? []
        : [window("five_hour", "session", left.session, measuredAt + 280 * MINUTE)]),
      ...(left.week === undefined
        ? []
        : [window("seven_day", "weekly", left.week, measuredAt + 7 * 24 * 60 * MINUTE)]),
    ],
    ...over,
  };
}

/** The held token account's own row: its refused turn's word, and nothing measured. */
function refusedRow(accountId: string, at: number): QuotaProviderView {
  const [row] = pushedProviderViews(
    [{ accountId, accountLabel: accountId, quotaId: "claude", providerLabel: "Claude" }],
    () => [
      {
        windowId: "seven_day",
        status: "rejected",
        utilization: 1,
        resetsAt: NAMED_RESET,
        at: STOPPED,
      },
    ],
    at,
  );
  if (!row) throw new Error("No row was made.");
  return row;
}

/** The home (null) and one work computer, with every order sent to either. */
function fleet(options: { at?: number; on?: boolean } = {}) {
  let now = options.at ?? STOPPED + 60 * MINUTE;
  let refuse: string | undefined;
  const sent: { computer: string | null; change: AccountChange }[] = [];
  const sides = new Map<string | null, Side>([
    [null, { reach: "here", takes: true, accounts: [signedIn("mine")], rows: [] }],
    [
      "mini",
      {
        reach: "in-reach",
        takes: true,
        accounts: [held("token")],
        rows: [refusedRow("token", now)],
      },
    ],
  ]);
  const side = (id: string | null) => {
    const found = sides.get(id);
    if (!found) throw new Error(`No computer ${id}.`);
    return found;
  };
  const early = earlyResets({
    computers: {
      ids: () => [...sides.keys()].filter((id): id is string => id !== null),
      at: (id) => ({
        id,
        reach: () => side(id).reach,
        supports: () => side(id).takes,
        signIns: {
          now: () => ({
            // Made anew at each call, as each real computer makes its own.
            accounts: side(id).accounts.map((account) => ({ ...account })),
            allowance: {
              generatedAt: new Date(now).toISOString(),
              fetchedAt: now,
              providers: side(id).rows,
            },
          }),
          set: async (change: AccountChange) => {
            sent.push({ computer: id, change });
            if (refuse === id) throw new Error("The connection closed.");
            if (change.kind !== "limit-reset") return;
            // The computer ends that hold and says so.
            side(id).accounts = side(id).accounts.map((account) => {
              if (account.id !== change.accountId) return account;
              const { spentHold: _ended, ...rest } = account;
              return { ...rest, spent: false };
            });
          },
        } as never,
      }),
    },
    on: () => options.on ?? true,
    now: () => now,
  });
  return {
    side,
    sides,
    sent,
    read: early.read,
    now: () => now,
    pass: (ms: number) => {
      now += ms;
    },
    failFor: (id: string | undefined) => {
      refuse = id;
    },
  };
}

const ENDED_ON_MINI = {
  computer: "mini",
  change: { kind: "limit-reset", accountId: "token", since: STOPPED },
};

describe("a limit that reset before the time its provider named", () => {
  it("ends the hold on a work computer once the home reads the same login with room", async () => {
    const at = fleet();
    at.side(null).rows = [sensed("mine", at.now(), { session: 100, week: 98 })];
    await at.read();
    expect(at.sent).toEqual([ENDED_ON_MINI]);
    // The hold is gone there, so the next reading has nothing to end.
    await at.read();
    expect(at.sent).toHaveLength(1);
  });

  it("ends a hold on the home from a reading on a work computer", async () => {
    const at = fleet();
    at.side(null).accounts = [held("token")];
    at.side("mini").accounts = [signedIn("theirs")];
    at.side("mini").rows = [sensed("theirs", at.now(), { session: 100, week: 81 })];
    await at.read();
    expect(at.sent.map((order) => order.computer)).toEqual([null]);
  });

  it("matches an account whose login is not known yet by the setup-token file both computers hold", async () => {
    const at = fleet();
    const { tokenLogin: _unread, ...unread } = held("token");
    at.side("mini").accounts = [unread];
    at.side(null).accounts = [signedIn("token", { onAccess: true })];
    at.side(null).rows = [sensed("token", at.now(), { session: 100, week: 98 })];
    await at.read();
    expect(at.sent).toEqual([ENDED_ON_MINI]);
  });

  it("asks only about the window that was spent, where the held account's row names it", async () => {
    const at = fleet();
    at.side(null).rows = [sensed("mine", at.now(), { week: 98 })];
    await at.read();
    expect(at.sent).toEqual([ENDED_ON_MINI]);
  });

  it.each<[string, (at: ReturnType<typeof fleet>) => void]>([
    [
      "taken within ten minutes of the stop",
      (at) => {
        at.pass(-51 * MINUTE);
        at.side(null).rows = [sensed("mine", at.now(), { session: 100, week: 98 })];
      },
    ],
    [
      "older than half an hour",
      (at) => {
        at.side(null).rows = [sensed("mine", at.now() - 31 * MINUTE, { session: 100, week: 98 })];
      },
    ],
    [
      "that failed, kept from an earlier one",
      (at) => {
        at.side(null).rows = [
          sensed("mine", at.now(), { session: 100, week: 98 }, { stale: true }),
        ];
      },
    ],
    [
      "of another login",
      (at) => {
        at.side(null).accounts = [signedIn("mine", { identity: "someone@example.com" })];
        at.side(null).rows = [sensed("mine", at.now(), { session: 100, week: 98 })];
      },
    ],
    [
      "of the same login in another organization",
      (at) => {
        at.side("mini").accounts = [held("token", { organization: "Studio" })];
        at.side(null).accounts = [signedIn("mine", { organization: "Personal" })];
        at.side(null).rows = [sensed("mine", at.now(), { session: 100, week: 98 })];
      },
    ],
    [
      "that still shows the week nearly spent",
      (at) => {
        at.side(null).rows = [sensed("mine", at.now(), { session: 100, week: 10 })];
      },
    ],
    [
      "that leaves the spent window out",
      (at) => {
        at.side(null).rows = [sensed("mine", at.now(), { session: 100 })];
      },
    ],
    [
      "with room in the week and none in the session",
      (at) => {
        at.side(null).rows = [sensed("mine", at.now(), { session: 0, week: 98 })];
      },
    ],
    [
      "of an account that is itself held",
      (at) => {
        at.side(null).accounts = [
          signedIn("mine", { spent: true, spentHold: { since: STOPPED, resetsAt: NAMED_RESET } }),
        ];
        at.side(null).rows = [sensed("mine", at.now(), { session: 100, week: 98 })];
      },
    ],
    [
      "with no measured time, made of an account's own turns",
      (at) => {
        const { measuredAt: _none, ...row } = sensed("mine", at.now(), { session: 100, week: 98 });
        at.side(null).rows = [row];
      },
    ],
  ])("leaves the hold after a reading %s", async (_which, arrange) => {
    const at = fleet();
    arrange(at);
    await at.read();
    expect(at.sent).toEqual([]);
  });

  it("leaves every hold until its named reset while the switch is off", async () => {
    const at = fleet({ on: false });
    at.side(null).rows = [sensed("mine", at.now(), { session: 100, week: 98 })];
    await at.read();
    expect(at.sent).toEqual([]);
  });
});

describe("the same limit refused again after its hold ended early", () => {
  it("waits until the login has read spent and then room again", async () => {
    const at = fleet();
    const room = () => {
      at.side(null).rows = [sensed("mine", at.now(), { session: 100, week: 98 })];
    };
    room();
    await at.read();
    expect(at.sent).toHaveLength(1);

    // The resumed turn is refused for the same named reset, and every reading still shows room.
    at.pass(5 * MINUTE);
    const again = { since: at.now(), resetsAt: NAMED_RESET };
    at.side("mini").accounts = [held("token", { spentHold: again })];
    for (let reading = 0; reading < 12; reading++) {
      at.pass(15 * MINUTE);
      room();
      await at.read();
    }
    expect(at.sent).toHaveLength(1);

    // The readings catch up with the refusal, then show the limit reset for real.
    at.pass(15 * MINUTE);
    at.side(null).rows = [sensed("mine", at.now(), { session: 60, week: 0 })];
    await at.read();
    expect(at.sent).toHaveLength(1);
    at.pass(15 * MINUTE);
    room();
    await at.read();
    expect(at.sent.map((order) => order.change)).toEqual([
      ENDED_ON_MINI.change,
      { ...ENDED_ON_MINI.change, since: again.since },
    ]);
  });

  it("takes no other held account's 0% for the login read spent", async () => {
    const at = fleet();
    // The home holds its own sign-in for the same limit too: its row reads 0% at every reading.
    const holdOf = (since: number) => ({ since, resetsAt: NAMED_RESET });
    const read = async () => {
      at.side(null).accounts = [
        signedIn("mine", { spent: true, spentHold: holdOf(at.now() - 60 * MINUTE) }),
        signedIn("second"),
      ];
      at.side(null).rows = [
        sensed("mine", at.now(), { session: 100, week: 0 }),
        sensed("second", at.now(), { session: 100, week: 98 }),
      ];
      await at.read();
    };
    const ordersToMini = () => at.sent.filter((order) => order.computer === "mini").length;
    await read();
    expect(ordersToMini()).toBe(1);

    at.pass(5 * MINUTE);
    at.side("mini").accounts = [held("token", { spentHold: holdOf(at.now()) })];
    for (let reading = 0; reading < 4; reading++) {
      at.pass(15 * MINUTE);
      await read();
    }
    expect(ordersToMini()).toBe(1);
  });
});

describe("a computer the order cannot reach", () => {
  it.each<[string, Partial<Side>]>([
    ["out of reach", { reach: "out-of-reach" }],
    ["too old to take it", { takes: false }],
  ])("sends nothing to one %s, and still ends the others' holds", async (_which, state) => {
    const at = fleet();
    Object.assign(at.side("mini"), state);
    at.sides.set("studio", {
      reach: "in-reach",
      takes: true,
      accounts: [held("token")],
      rows: [],
    });
    at.side(null).rows = [sensed("mine", at.now(), { session: 100, week: 98 })];
    await at.read();
    expect(at.sent.map((order) => order.computer)).toEqual(["studio"]);
  });

  it("tries again at the next reading after an order failed, and one failure stops no other", async () => {
    const at = fleet();
    at.sides.set("studio", {
      reach: "in-reach",
      takes: true,
      accounts: [held("token")],
      rows: [],
    });
    at.side(null).rows = [sensed("mine", at.now(), { session: 100, week: 98 })];
    at.failFor("mini");
    await at.read();
    expect(at.sent.map((order) => order.computer)).toEqual(["mini", "studio"]);
    at.failFor(undefined);
    await at.read();
    expect(at.sent.map((order) => order.computer)).toEqual(["mini", "studio", "mini"]);
    expect(at.side("mini").accounts[0]?.spent).toBe(false);
  });
});
