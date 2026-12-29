import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import type { QuotaProviderView } from "@shared/quota";
import { describe, expect, it } from "vitest";
import { ACCOUNT_A, ACCOUNT_B } from "../../../tests/helpers/policyAnswer";
import type { AccountChange, AccountNow, Reach } from "../computers/computers";
import { earlyResets } from "./earlyReset";
import { buildWindow } from "./pace";
import { parseClaudeUsage } from "./providers/claude";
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

/** What a token's row says when the client named its login by ids alone. */
const DIGITS = "Claude account 3b1f2c4d";
const ELSEWHERE = { account: ACCOUNT_A.account, organization: ACCOUNT_B.organization };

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
    loginIds: ACCOUNT_A,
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

/** The same row from a computer whose version says no ids, or whose login is not read yet. */
function withoutIds({ loginIds: _ids, ...account }: AccountNow): AccountNow {
  return account;
}

/** The same row before anything told the app who its login is. */
function notRead({ identity: _email, tokenLogin: _login, ...account }: AccountNow): AccountNow {
  return account;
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

/** A sensed row as Claude's usage answer lists the limits now: percent used, a model's weekly by its name. */
function listed(
  accountId: string,
  measuredAt: number,
  used: { session: number; week: number; models: { id?: string; name: string; used: number }[] },
): QuotaProviderView {
  const resets_at = new Date(measuredAt + 6 * 24 * 60 * MINUTE).toISOString();
  const { windows } = parseClaudeUsage(
    {
      limits: [
        { kind: "session", group: "session", percent: used.session, resets_at },
        { kind: "weekly_all", group: "weekly", percent: used.week, resets_at },
        ...used.models.map((model) => ({
          kind: "weekly_scoped",
          group: "weekly",
          percent: model.used,
          resets_at,
          scope: { model: { id: model.id ?? null, display_name: model.name } },
        })),
      ],
    },
    measuredAt,
  );
  return { ...sensed(accountId, measuredAt, {}), windows };
}

/** The held token account's own row: its turns' words, the last one refused, and nothing measured. */
function refusedRow(
  accountId: string,
  at: number,
  windowId = "seven_day",
  ...allowed: { windowId: string; utilization: number }[]
): QuotaProviderView {
  const [row] = pushedProviderViews(
    [{ accountId, accountLabel: accountId, quotaId: "claude", providerLabel: "Claude" }],
    () => [
      { windowId, status: "rejected", utilization: 1, resetsAt: NAMED_RESET, at: STOPPED },
      ...allowed.map((window) => ({
        ...window,
        status: "allowed" as const,
        resetsAt: NAMED_RESET,
        at: STOPPED - MINUTE,
      })),
    ],
    at,
  );
  if (!row) throw new Error("No row was made.");
  return row;
}

/** The held token account's own row after its computer restarted, before any new turn. */
function restartedRow(accountId: string, at: number): QuotaProviderView {
  const [row] = pushedProviderViews(
    [{ accountId, accountLabel: accountId, quotaId: "claude", providerLabel: "Claude" }],
    () => [],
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

  it.each<[string, { stopped: AccountNow; read: AccountNow }]>([
    [
      "its ids, for a token whose login has no email",
      { stopped: held("token", { tokenLogin: DIGITS }), read: signedIn("mine") },
    ],
    [
      "its email, where one computer says no ids",
      {
        stopped: withoutIds(held("token", { tokenLogin: "Builder@Example.com" })),
        read: signedIn("mine"),
      },
    ],
    [
      "the setup-token file both computers hold, while its login is not read",
      {
        stopped: withoutIds(notRead(held("token"))),
        read: withoutIds(notRead(signedIn("token", { onAccess: true }))),
      },
    ],
  ])("knows the login by %s", async (_how, { stopped, read }) => {
    const at = fleet();
    at.side("mini").accounts = [stopped];
    at.side(null).accounts = [read];
    at.side(null).rows = [sensed(read.id, at.now(), { session: 100, week: 98 })];
    await at.read();
    expect(at.sent).toEqual([ENDED_ON_MINI]);
  });

  it("asks only about the window that was spent, where the held account's row names it", async () => {
    const at = fleet();
    at.side(null).rows = [sensed("mine", at.now(), { week: 98 })];
    await at.read();
    expect(at.sent).toEqual([ENDED_ON_MINI]);
  });

  // The case of December 23, 2026: a work computer keeps the hold across a restart and not
  // its turns' words, and Claude's usage answer listed the week and no session.
  it("ends a weekly hold whose row names no window, from a reading that shows no session", async () => {
    const at = fleet();
    at.side("mini").rows = [restartedRow("token", at.now())];
    at.side(null).rows = [sensed("mine", at.now(), { week: 75 })];
    await at.read();
    expect(at.sent).toEqual([ENDED_ON_MINI]);
  });

  it("asks about the session too, where a hold whose row names no window ends within one", async () => {
    const at = fleet();
    const hold = { since: STOPPED, resetsAt: STOPPED + 5 * 60 * MINUTE };
    at.side("mini").accounts = [held("token", { spentHold: hold })];
    at.side("mini").rows = [restartedRow("token", at.now())];
    at.side(null).rows = [sensed("mine", at.now(), { week: 75 })];
    await at.read();
    expect(at.sent).toEqual([]);
    at.side(null).rows = [sensed("mine", at.now(), { session: 100, week: 75 })];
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
        at.side(null).accounts = [
          signedIn("mine", { identity: "someone@example.com", loginIds: ACCOUNT_B }),
        ];
        at.side(null).rows = [sensed("mine", at.now(), { session: 100, week: 98 })];
      },
    ],
    [
      "of the same email in another organization, by their ids",
      (at) => {
        at.side(null).accounts = [signedIn("mine", { loginIds: ELSEWHERE })];
        at.side(null).rows = [sensed("mine", at.now(), { session: 100, week: 98 })];
      },
    ],
    [
      "of the same email in another organization, by their names",
      (at) => {
        const { tokenLogin: _none, ...stopped } = held("theirs", {
          identity: LOGIN,
          onAccess: false,
          organization: "Studio",
        });
        at.side("mini").accounts = [withoutIds(stopped)];
        at.side(null).accounts = [signedIn("mine", { organization: "Personal" })];
        at.side(null).rows = [sensed("mine", at.now(), { session: 100, week: 98 })];
      },
    ],
    [
      "of another token whose login shows the same digits",
      (at) => {
        const shown = { tokenLogin: DIGITS };
        const { identity: _none, ...other } = signedIn("other", { ...shown, onAccess: true });
        at.side("mini").accounts = [withoutIds(held("token", shown))];
        at.side(null).accounts = [withoutIds(other)];
        at.side(null).rows = [sensed("other", at.now(), { session: 100, week: 98 })];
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

  const FABLE = "seven_day_overage_included";
  it.each<[string, { refused: string; used: Parameters<typeof listed>[2]; ends: boolean }]>([
    [
      "the week back, and another model's own weekly nearly spent",
      {
        refused: "seven_day",
        used: { session: 0, week: 2, models: [{ name: "Opus", used: 96 }] },
        ends: true,
      },
    ],
    [
      "Opus's weekly back by its name",
      {
        refused: "seven_day_opus",
        used: { session: 0, week: 40, models: [{ name: "Opus", used: 2 }] },
        ends: true,
      },
    ],
    [
      "Opus's weekly back by its model id",
      {
        refused: "seven_day_opus",
        used: { session: 0, week: 40, models: [{ id: "claude-opus-5", name: "Opus 5", used: 2 }] },
        ends: true,
      },
    ],
    [
      "Opus's weekly still nearly spent",
      {
        refused: "seven_day_opus",
        used: { session: 0, week: 40, models: [{ name: "Opus", used: 96 }] },
        ends: false,
      },
    ],
    [
      "Opus's weekly left out",
      {
        refused: "seven_day_opus",
        used: { session: 0, week: 40, models: [{ name: "Fable", used: 2 }] },
        ends: false,
      },
    ],
    // The client names a refusal by Fable's weekly "seven_day_overage_included", never the model.
    [
      "Fable's weekly back",
      {
        refused: FABLE,
        used: { session: 0, week: 40, models: [{ name: "Fable", used: 2 }] },
        ends: true,
      },
    ],
    [
      "Fable's weekly still nearly spent",
      {
        refused: FABLE,
        used: { session: 0, week: 40, models: [{ name: "Fable", used: 96 }] },
        ends: false,
      },
    ],
  ])("a reading with %s", async (_what, { refused, used, ends }) => {
    const at = fleet();
    at.side("mini").rows = [refusedRow("token", at.now(), refused)];
    at.side(null).rows = [listed("mine", at.now(), used)];
    await at.read();
    expect(at.sent).toEqual(ends ? [ENDED_ON_MINI] : []);
  });

  it("asks nothing about a model's weekly the held row shows with room, though it resets with the week", async () => {
    const at = fleet();
    at.side("mini").rows = [
      refusedRow("token", at.now(), "seven_day", { windowId: "seven_day_opus", utilization: 0.4 }),
    ];
    at.side(null).rows = [sensed("mine", at.now(), { session: 100, week: 98 })];
    await at.read();
    expect(at.sent).toEqual([ENDED_ON_MINI]);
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

  it("believes room only from the account that read the limit spent, when two of one email disagree", async () => {
    const at = fleet();
    // Two organizations behind one email, which only their ids would tell apart.
    const stopped = (since: number) =>
      withoutIds(held("token", { spentHold: { since, resetsAt: NAMED_RESET } }));
    at.side("mini").accounts = [stopped(STOPPED)];
    at.side(null).accounts = [signedIn("mine"), signedIn("second", { loginIds: ELSEWHERE })];
    const read = async (mine: number, second: number) => {
      at.pass(15 * MINUTE);
      at.side(null).rows = [
        // Each account is read at a moment of its own, so either's room can be the newer word.
        sensed("mine", at.now() - 5 * MINUTE, { session: 100, week: mine }),
        sensed("second", at.now(), { session: 100, week: second }),
      ];
      await at.read();
    };
    await read(0, 98);
    expect(at.sent).toHaveLength(1);

    at.side("mini").accounts = [stopped(at.now())];
    for (let reading = 0; reading < 4; reading++) await read(0, 98);
    expect(at.sent).toHaveLength(1);

    await read(98, 98);
    expect(at.sent).toHaveLength(2);
  });

  it.each<[string, { session: number; week?: number }]>([
    ["a spent session", { session: 0, week: 98 }],
    ["a reading that leaves the week out", { session: 60 }],
  ])("takes %s for no word on the week that was refused", async (_what, said) => {
    const at = fleet();
    const read = async (left: { session: number; week?: number }) => {
      at.pass(15 * MINUTE);
      at.side(null).rows = [sensed("mine", at.now(), left)];
      await at.read();
    };
    await read({ session: 100, week: 98 });
    at.side("mini").accounts = [
      held("token", { spentHold: { since: at.now(), resetsAt: NAMED_RESET } }),
    ];
    await read(said);
    await read({ session: 100, week: 98 });
    expect(at.sent).toHaveLength(1);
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

    // Try again ends the home's own hold, and its numbers still trail the refusal.
    at.pass(15 * MINUTE);
    at.side(null).accounts = [signedIn("mine")];
    at.side(null).rows = [sensed("mine", at.now(), { session: 100, week: 98 })];
    await at.read();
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
