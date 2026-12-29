import { ANTIGRAVITY_PROVIDER_ID } from "@shared/antigravity";
import * as m from "@shared/i18n/messages.generated";
import { describe, expect, it } from "vitest";
import { ClaudeAccountCards, TOKEN_PATH_WAIT_MS } from "./claudeAccountCards";

type Card = {
  id: string;
  title: string;
  body?: string;
  actions?: { id: string; label?: string; default?: boolean; effect?: unknown }[];
};

function world(
  options: {
    tokens?: boolean;
    tokenElsewhere?: (id: string) => string | undefined;
    mints?: boolean;
    /** Saved setup tokens still to try, by account id. A stand-in id, never a token. */
    saved?: Record<string, { id: string; refused: boolean }[]>;
    tried?: string[];
  } = {},
) {
  const clock = { now: 1_000_000 };
  const state = {
    accounts: [
      { id: "acct_max", label: "alex@example.com", enabled: true },
      { id: "acct_seat", label: "alex@work.example", enabled: true },
    ],
    terminal: new Set<string>(),
    access: new Set<string>(),
    spent: new Set<string>(),
    waiting: new Map<string, { id: string; title: string; project: string | null }[]>(),
    /** The account with room for one project's work off another, by `from:project`. */
    room: new Map<string, string>(),
    organizations: { acct_max: "Alex's Individual Org" } as Record<string, string>,
    up: new Map<string, Card>(),
    withdrawn: [] as string[],
  };
  const cards = new ClaudeAccountCards({
    accounts: () => state.accounts,
    organization: (id) => state.organizations[id],
    onTerminalLogin: (id) => state.terminal.has(id),
    onAccess: (id) => state.access.has(id),
    ...(options.tokens ? { adoptsSetupTokens: () => true } : {}),
    ...(options.mints ? { mintsSetupTokens: () => true } : {}),
    ...(options.tokenElsewhere ? { tokenElsewhere: options.tokenElsewhere } : {}),
    ...(options.saved
      ? {
          holdsSignInCardOff: (id: string) =>
            (options.saved?.[id] ?? []).some((token) => !token.refused),
          nextSavedToken: (id: string) =>
            (options.saved?.[id] ?? []).find((token) => !token.refused)?.id,
          trySavedToken: (id: string, tokenId: string) => {
            options.tried?.push(`${id}:${tokenId}`);
          },
        }
      : {}),
    now: () => clock.now,
    spent: (id) => state.spent.has(id),
    waitingOn: (id) => state.waiting.get(id) ?? [],
    roomElsewhere: (from, project) => state.room.get(`${from}:${project}`),
    cards: {
      raiseHostCard: (card) => {
        state.up.set(card.id, card as Card);
      },
      withdrawHostCard: (id) => {
        state.up.delete(id);
        state.withdrawn.push(id);
      },
    },
  });
  return { state, cards, clock };
}

// The captain's claude-folder answer: an account connected before the update
// keeps the Terminal's login until one sign-in the app asks for on a card.
describe("the card asking an older Claude account to sign in once more", () => {
  it("asks once for an account still on the Terminal's login, and withdraws once it has its own folder", () => {
    const { state, cards } = world();
    state.terminal.add("acct_max");
    cards.sync();
    const card = state.up.get("card-claude-own-folder-acct_max");
    expect(card?.title).toBe("Sign in to alex@example.com once more");
    // The approved plan: it names the row's email and organization, so the
    // captain signs in as the same person.
    expect(card?.body).toContain("Sign in as alex@example.com in Alex&#39;s Individual Org");
    expect(card?.actions?.[0]?.effect).toEqual({
      kind: "host",
      op: "restore-account",
      arg: "acct_max",
    });
    // Put away by the captain, it is not raised again while nothing changed.
    state.up.clear();
    cards.sync();
    expect(state.up.size).toBe(0);
    state.terminal.delete("acct_max");
    cards.sync();
    expect(state.withdrawn).toContain("card-claude-own-folder-acct_max");
  });

  // The card is the only way to that sign-in, so a sign-in that leaves the
  // account on the Terminal's login must raise it again.
  it("asks again after a sign-in that left the account on the Terminal's login", () => {
    const { state, cards } = world();
    state.terminal.add("acct_max");
    cards.sync();
    // The card's click answers it; the sign-in it starts is refused.
    state.up.clear();
    cards.signInEnded("acct_max");
    expect(state.up.get("card-claude-own-folder-acct_max")?.title).toBe(
      "Sign in to alex@example.com once more",
    );
    // The next sign-in moves it: the card goes, and is not raised again.
    state.terminal.delete("acct_max");
    cards.signInEnded("acct_max");
    expect(state.up.has("card-claude-own-folder-acct_max")).toBe(false);
    expect(state.withdrawn).toContain("card-claude-own-folder-acct_max");
  });

  // INA-437 / card-setup-token-choice: a Mac that adopts setup-token files
  // offers Use a setup token beside Sign in, with no host effect.
  it("offers Use a setup token beside Sign in only where token files are adopted, and Antigravity never", () => {
    const withTokens = world({ tokens: true, mints: true });
    withTokens.state.terminal.add("acct_max");
    (
      withTokens.state.accounts as {
        id: string;
        label: string;
        enabled: boolean;
        providerId?: string;
      }[]
    ).push({
      id: "acct_agy",
      label: "Antigravity",
      enabled: true,
      providerId: ANTIGRAVITY_PROVIDER_ID,
    });
    withTokens.state.terminal.add("acct_agy");
    withTokens.cards.sync();
    const actions = withTokens.state.up.get("card-claude-own-folder-acct_max")?.actions ?? [];
    expect(actions.map((a) => [a.id, a.label, a.default === true, a.effect])).toEqual([
      ["sign-in", "Sign in", true, { kind: "host", op: "restore-account", arg: "acct_max" }],
      [
        "use-setup-token",
        "Use a setup token",
        false,
        { kind: "host", op: "mint-setup-token", arg: "acct_max" },
      ],
    ]);
    expect(withTokens.state.up.get("card-antigravity-own-folder-acct_agy")?.actions).toHaveLength(
      1,
    );

    const without = world();
    without.state.terminal.add("acct_max");
    without.cards.sync();
    expect(without.state.up.get("card-claude-own-folder-acct_max")?.actions).toHaveLength(1);
  });

  // The captain's pick on INA-437's path-ended card: the host brings it back after a wait.
  it("brings the card back after the wait when the chosen token path left the account on the Terminal's login", () => {
    const { state, cards, clock } = world({ tokens: true });
    state.terminal.add("acct_max");
    cards.sync();
    state.up.clear();
    cards.tokenChosen("acct_max");
    clock.now += TOKEN_PATH_WAIT_MS - 1;
    cards.sync();
    expect(state.up.size).toBe(0);
    clock.now += 1;
    cards.sync();
    expect(state.up.has("card-claude-own-folder-acct_max")).toBe(true);
  });

  it("does not bring the card back once the account has moved", () => {
    const { state, cards, clock } = world({ tokens: true });
    state.terminal.add("acct_max");
    cards.sync();
    state.up.clear();
    cards.tokenChosen("acct_max");
    state.terminal.delete("acct_max");
    cards.sync();
    clock.now += TOKEN_PATH_WAIT_MS * 2;
    cards.sync();
    expect(state.up.size).toBe(0);
  });

  // INA-445 (setup-token-mint-on-work): the card's token click copies a token another
  // computer already holds for this login, and with none makes one here.
  it("names the computer that holds a token for the login, and makes one here when none does", () => {
    const from = world({ tokens: true, tokenElsewhere: () => "Mac studio" });
    from.state.terminal.add("acct_max");
    from.cards.sync();
    const copy = from.state.up.get("card-claude-own-folder-acct_max")?.actions?.[1];
    expect(copy?.label).toBe(m.cardClaudeOwnFolderUseTokenFrom({ who: "Mac studio" }));
    expect(copy?.effect).toEqual({ kind: "host", op: "use-setup-token", arg: "acct_max" });

    const none = world({ tokens: true, mints: true, tokenElsewhere: () => undefined });
    none.state.terminal.add("acct_max");
    none.cards.sync();
    const make = none.state.up.get("card-claude-own-folder-acct_max")?.actions?.[1];
    expect(make?.label).toBe("Use a setup token");
    expect(make?.effect).toEqual({ kind: "host", op: "mint-setup-token", arg: "acct_max" });
  });

  // Review of INA-445: a computer that cannot make a token keeps the first mate's copy path.
  it("keeps Use a setup token on the first mate's path where the computer cannot make a token", () => {
    const cannot = world({ tokens: true, tokenElsewhere: () => undefined });
    cannot.state.terminal.add("acct_max");
    cannot.cards.sync();
    const action = cannot.state.up.get("card-claude-own-folder-acct_max")?.actions?.[1];
    expect(action?.effect).toEqual({ kind: "host", op: "use-setup-token", arg: "acct_max" });
  });

  // A mint that ends with no token must return the card, as a refused sign-in does.
  it("asks again when a setup-token path ends with the account still on the Terminal's login", () => {
    const { state, cards, clock } = world({ tokens: true });
    state.terminal.add("acct_max");
    cards.sync();
    state.up.clear();
    cards.tokenChosen("acct_max");
    cards.tokenPathEnded("acct_max");
    expect(state.up.has("card-claude-own-folder-acct_max")).toBe(true);
    // The wait it started is over: it does not raise the card a second time later.
    state.up.clear();
    clock.now += TOKEN_PATH_WAIT_MS * 2;
    cards.sync();
    expect(state.up.size).toBe(0);
    // An account that moved is not asked.
    state.terminal.delete("acct_max");
    cards.tokenPathEnded("acct_max");
    expect(state.up.size).toBe(0);
  });

  // The captain's words (setup-token-first): try a saved setup token before
  // the once-more card, and raise the card only when every saved token is refused.
  it("tries a saved setup token before the sign-in card, and asks only when every one is refused", () => {
    const tried: string[] = [];
    const saved = {
      acct_max: [
        { id: "home:ada", refused: false },
        { id: "mini:other", refused: false },
      ],
    };
    const held = world({ saved, tried });
    held.state.terminal.add("acct_max");
    held.cards.sync();
    expect(held.state.up.has("card-claude-own-folder-acct_max")).toBe(false);
    expect(tried).toEqual(["acct_max:home:ada"]);

    for (const token of saved.acct_max?.slice(0, 1) ?? []) token.refused = true;
    held.cards.signInEnded("acct_max");
    expect(held.state.up.has("card-claude-own-folder-acct_max")).toBe(false);
    expect(tried).toEqual(["acct_max:home:ada", "acct_max:mini:other"]);

    for (const token of saved.acct_max?.slice(1, 2) ?? []) token.refused = true;
    held.cards.signInEnded("acct_max");
    expect(held.state.up.get("card-claude-own-folder-acct_max")?.title).toBe(
      "Sign in to alex@example.com once more",
    );
    expect(held.state.up.get("card-claude-own-folder-acct_max")?.actions?.[0]?.default).toBe(true);
  });

  // A card raised before a restart, or by the build before this one, is not one this
  // instance remembers raising; the captain's words still say it goes once a saved token is tried.
  it("withdraws a once-more card that was already up when a saved token is still to try", () => {
    const tried: string[] = [];
    const { state, cards } = world({
      saved: { acct_max: [{ id: "home:ada", refused: false }] },
      tried,
    });
    state.up.set("card-claude-own-folder-acct_max", {
      id: "card-claude-own-folder-acct_max",
      title: "Sign in",
    });
    state.terminal.add("acct_max");
    cards.sync();
    expect(state.up.has("card-claude-own-folder-acct_max")).toBe(false);
    expect(state.withdrawn).toContain("card-claude-own-folder-acct_max");
    expect(tried).toEqual(["acct_max:home:ada"]);
  });

  it("never asks an account that runs on access set up for Claude Code", () => {
    const { state, cards } = world();
    state.terminal.add("acct_max");
    state.access.add("acct_max");
    cards.sync();
    expect(state.up.size).toBe(0);
  });

  it("asks an Antigravity account on the Terminal's sign-in once, and withdraws once it moves", () => {
    const { state, cards } = world();
    (state.accounts as { id: string; label: string; enabled: boolean; providerId?: string }[]).push(
      {
        id: "acct_agy",
        label: "Antigravity",
        enabled: true,
        providerId: ANTIGRAVITY_PROVIDER_ID,
      },
    );
    state.terminal.add("acct_agy");
    cards.sync();
    const card = state.up.get("card-antigravity-own-folder-acct_agy");
    expect(card?.title).toBe("Sign in to Antigravity once more");
    expect(card?.body).toContain("Each Antigravity account now keeps its own folder");
    expect(card?.actions?.[0]?.effect).toEqual({
      kind: "host",
      op: "restore-account",
      arg: "acct_agy",
    });
    state.terminal.delete("acct_agy");
    cards.sync();
    expect(state.withdrawn).toContain("card-antigravity-own-folder-acct_agy");
  });
});

// The captain's claude-midtask answer: work whose account ran out waits for
// the reset, and the app offers the move on a card.
describe("the card offering to move waiting Claude work", () => {
  it("offers the move to the account with room, naming the work, and goes when the account serves again", () => {
    const { state, cards } = world();
    state.accounts.push({ id: "acct_pro", label: "alex+pro@example.com", enabled: true });
    state.spent.add("acct_max");
    state.waiting.set("acct_max", [
      { id: "t-fix-the-login-timeout", title: "Fix the login timeout", project: "site" },
    ]);
    state.room.set("acct_max:site", "acct_pro");
    cards.sync();
    const card = state.up.get("card-claude-switch-acct_max");
    expect(card?.title).toBe("Move waiting Claude work to alex+pro@example.com?");
    expect(card?.body).toContain("Fix the login timeout");
    expect(card?.actions?.map((action) => action.id)).toEqual(["move", "keep-waiting"]);
    expect(card?.actions?.[0]?.effect).toEqual({
      kind: "host",
      op: "switch-claude-account",
      arg: "acct_max:acct_pro:t-fix-the-login-timeout",
    });
    // Put away by the captain, it is not raised again while the work still waits.
    state.up.clear();
    cards.sync();
    expect(state.up.size).toBe(0);
    state.spent.delete("acct_max");
    cards.sync();
    expect(state.withdrawn).toContain("card-claude-switch-acct_max");
  });

  // The captain's ask (docs/subscriptions-tab.md, "Use on"): no click
  // crosses a limit, so the card's Move names the work it shows, and an
  // offer whose account or work changed is raised again or withdrawn.
  it("raises the card again when the work it offers changes, and withdraws it once no account has room", () => {
    const { state, cards } = world();
    state.accounts.push({ id: "acct_pro", label: "alex+pro@example.com", enabled: true });
    state.spent.add("acct_max");
    state.waiting.set("acct_max", [
      { id: "t-login", title: "Fix the login timeout", project: "site" },
    ]);
    state.room.set("acct_max:site", "acct_pro");
    cards.sync();
    const arg = () => state.up.get("card-claude-switch-acct_max")?.actions?.[0]?.effect;
    expect(arg()).toMatchObject({ arg: "acct_max:acct_pro:t-login" });

    state.waiting.set("acct_max", [
      { id: "t-login", title: "Fix the login timeout", project: "site" },
      { id: "t-footer", title: "Update the footer", project: "site" },
    ]);
    cards.sync();
    expect(arg()).toMatchObject({ arg: "acct_max:acct_pro:t-login,t-footer" });
    expect(state.up.get("card-claude-switch-acct_max")?.body).toContain("Update the footer");

    state.room.delete("acct_max:site");
    cards.sync();
    expect(state.up.has("card-claude-switch-acct_max")).toBe(false);
    expect(state.withdrawn).toEqual(["card-claude-switch-acct_max"]);
  });

  // The captain's ask (docs/subscriptions-tab.md, "Use on"): each task's
  // project reads its own room, so the card offers the account that takes
  // the most of the work and names only the work it takes.
  it("offers the account that takes the most waiting work, naming only that work", () => {
    const { state, cards } = world();
    state.accounts.push({ id: "acct_pro", label: "alex+pro@example.com", enabled: true });
    state.spent.add("acct_max");
    state.waiting.set("acct_max", [
      { id: "t-fix-the-login-timeout", title: "Fix the login timeout", project: "acme" },
      { id: "t-write-the-release-notes", title: "Write the release notes", project: "site" },
      { id: "t-update-the-footer", title: "Update the footer", project: "site" },
    ]);
    state.room.set("acct_max:acme", "acct_seat");
    state.room.set("acct_max:site", "acct_pro");
    cards.sync();
    const card = state.up.get("card-claude-switch-acct_max");
    expect(card?.title).toBe("Move waiting Claude work to alex+pro@example.com?");
    expect(card?.body).toContain("Write the release notes");
    expect(card?.body).toContain("Update the footer");
    expect(card?.body).not.toContain("Fix the login timeout");
  });

  it("offers nothing while no other account has room, or nothing waits", () => {
    const { state, cards } = world();
    state.spent.add("acct_max");
    state.waiting.set("acct_max", [
      { id: "t-fix-the-login-timeout", title: "Fix the login timeout", project: "site" },
    ]);
    cards.sync();
    expect(state.up.size).toBe(0);
    state.waiting.clear();
    state.room.set("acct_max:site", "acct_seat");
    cards.sync();
    expect(state.up.size).toBe(0);
  });

  // INF-9071 part 1: generalized one-active switch card for Antigravity across
  // healthy (no card), spent, paused, and paused-to-removed transitions.
  it("raises accurate Make active switch cards for spent, paused, and removed one-active accounts, and none while neither spent nor paused", () => {
    const up = new Map<string, Card>();
    const withdrawn: string[] = [];
    const spent = new Set<string>();
    let accounts = [
      { id: "acct_ag1", label: "Personal", enabled: true, providerId: ANTIGRAVITY_PROVIDER_ID },
      { id: "acct_ag2", label: "Work", enabled: true, providerId: ANTIGRAVITY_PROVIDER_ID },
    ];
    let removedWaiting: {
      from: string;
      providerId: string;
      tasks: { id: string; title: string; project: string | null }[];
    }[] = [];
    const cards = new ClaudeAccountCards({
      accounts: () => accounts,
      organization: () => undefined,
      onTerminalLogin: () => false,
      onAccess: () => false,
      spent: (id) => spent.has(id),
      waitingOn: (id) =>
        id === "acct_ag1"
          ? [{ id: "t-build", title: "Build the settings view", project: "site" }]
          : [],
      roomElsewhere: (from) => (from === "acct_ag1" ? "acct_ag2" : undefined),
      removedWaiting: () => removedWaiting,
      cards: {
        raiseHostCard: (card) => {
          up.set(card.id, card);
        },
        withdrawHostCard: (id) => {
          up.delete(id);
          withdrawn.push(id);
        },
      },
    });
    // Enabled, unspent active account: no switch card.
    cards.sync();
    expect(up.size).toBe(0);

    // Spent active account (no_headroom): raises "Make Work the active Antigravity account?".
    spent.add("acct_ag1");
    cards.sync();
    const spentCard = up.get("card-claude-switch-acct_ag1");
    expect(spentCard?.title).toBe("Make Work the active Antigravity account?");
    expect(spentCard?.body).toContain("ran out of allowance");
    expect(spentCard?.body).toContain("Build the settings view");
    expect(spentCard?.body).toContain("start a new conversation");
    expect(spentCard?.actions?.map((a) => [a.id, a.label, a.default ?? false])).toEqual([
      ["move", "Make Work active", true],
      ["keep-waiting", "Keep waiting", false],
    ]);

    // Once active account serves again, card withdraws.
    spent.delete("acct_ag1");
    cards.sync();
    expect(up.size).toBe(0);
    expect(withdrawn).toEqual(["card-claude-switch-acct_ag1"]);

    // Paused active account: raises card with paused wording (not "ran out of allowance").
    accounts = [
      { id: "acct_ag1", label: "Personal", enabled: false, providerId: ANTIGRAVITY_PROVIDER_ID },
      { id: "acct_ag2", label: "Work", enabled: true, providerId: ANTIGRAVITY_PROVIDER_ID },
    ];
    cards.sync();
    const pausedCard = up.get("card-claude-switch-acct_ag1");
    expect(pausedCard?.title).toBe("Make Work the active Antigravity account?");
    expect(pausedCard?.body).toContain("Personal is paused, so this work is waiting:");
    expect(pausedCard?.body).not.toContain("ran out of allowance");

    // Removed active account with the SAME waiting task: reason change in offerKey
    // re-raises the card with removed wording in place of the paused wording.
    accounts = [
      { id: "acct_ag2", label: "Work", enabled: true, providerId: ANTIGRAVITY_PROVIDER_ID },
    ];
    removedWaiting = [
      {
        from: "acct_ag1",
        providerId: ANTIGRAVITY_PROVIDER_ID,
        tasks: [{ id: "t-build", title: "Build the settings view", project: "site" }],
      },
    ];
    cards.sync();
    const removedCard = up.get("card-claude-switch-acct_ag1");
    expect(removedCard?.title).toBe("Make Work the active Antigravity account?");
    expect(removedCard?.body).toContain(
      "The active Antigravity account was removed, so this work is waiting:",
    );
    expect(removedCard?.body).not.toContain("is paused");
  });

  // INF-9078 captain choice (resumed-none-active): whenever work waits on a
  // one-active provider with no active account (e.g. after pausing and resuming
  // the only account), raise the switch card offering any account with room,
  // including the resumed one, and withdraw once an account is active again.
  it("raises a Make active card when work waits with no active one-active account, including a resumed sole account", () => {
    const up = new Map<string, Card>();
    const withdrawn: [string, string][] = [];
    let activeId: string | undefined;
    let enabled = false;
    const cards = new ClaudeAccountCards({
      accounts: () => [
        { id: "acct_ag1", label: "Personal", enabled, providerId: ANTIGRAVITY_PROVIDER_ID },
      ],
      organization: () => undefined,
      onTerminalLogin: () => false,
      onAccess: () => false,
      spent: () => false,
      activeAccount: () => activeId,
      waitingOn: (id) =>
        id === "acct_ag1"
          ? [{ id: "t-build", title: "Build the settings view", project: "site" }]
          : [],
      roomElsewhere: (from, _project, opts) => {
        if (!enabled) return undefined;
        return opts?.includeSelf || from !== "acct_ag1" ? "acct_ag1" : undefined;
      },
      cards: {
        raiseHostCard: (card) => {
          up.set(card.id, card);
        },
        withdrawHostCard: (id, reason) => {
          up.delete(id);
          withdrawn.push([id, reason]);
        },
      },
    });
    // While paused and sole account, no account has room -> no card.
    cards.sync();
    expect(up.size).toBe(0);

    // Captain resumes the sole account (still none active): one per-provider card offers Personal itself,
    // and its room line says waiting work carries on there (never "Moved tasks start a new conversation").
    enabled = true;
    cards.sync();
    expect(up.size).toBe(1);
    const card = up.get(`card-claude-switch-${ANTIGRAVITY_PROVIDER_ID}`);
    expect(card?.title).toBe("Make Personal the active Antigravity account?");
    expect(card?.body).toContain("No Antigravity account is active, so this work is waiting:");
    expect(card?.body).toContain("Build the settings view");
    expect(card?.body).toContain("Waiting work carries on there.");
    expect(card?.body).not.toContain("start a new conversation");
    expect(card?.actions?.map((a) => [a.id, a.label, a.default ?? false])).toEqual([
      ["move", "Make Personal active", true],
      ["keep-waiting", "Keep waiting", false],
    ]);

    // Once Personal becomes active again, the card withdraws with "Nothing waits on it now."
    activeId = "acct_ag1";
    cards.sync();
    expect(up.size).toBe(0);
    expect(withdrawn).toEqual([
      [`card-claude-switch-${ANTIGRAVITY_PROVIDER_ID}`, m.cardClaudeSwitchNothingWaits()],
    ]);
  });
});
