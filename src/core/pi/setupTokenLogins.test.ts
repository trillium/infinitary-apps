import { existsSync, mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as m from "@shared/i18n/messages.generated";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import { describe, expect, it, vi } from "vitest";
import { ACCOUNT_A, ACCOUNT_B } from "../../../tests/helpers/policyAnswer";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { CLAUDE_FOLDER_FILE } from "../claude/claudeAuth";
import type { LoginRead } from "../claude/claudeTokenLoginRead";
import { OWN_FOLDER_PREFIX } from "../claude/claudeTranscript";
import { setupTokenAccountId } from "../claude/setupTokens";
import type { TokenLogin } from "../claude/tokenLogin";
import type { AccountRecord } from "./accountRecord";
import { SetupTokenAccounts, tokenLoginText } from "./setupTokenAccounts";

/**
 * FORK-65's plan: a row keeps the name the captain gives it, shows the login
 * its token signs in as, joins a signed-in account only when that login is
 * the account's, leaves a second file for a served login unused, and a new
 * file waits paused. A file name need not be an email. The client is a
 * stand-in that answers with the login a made-up token is set to have.
 */

const LOGIN = (ids: { account: string; organization: string }): TokenLogin => ({
  ...ids,
  source: "policy",
});

type World = {
  root: string;
  tokens: string;
  terminal: string;
  accounts: AccountRecord[];
  adopted: SetupTokenAccounts;
  /** The adopter of the app's next run, over the same rows and files. */
  restarted: () => SetupTokenAccounts;
  reads: string[];
  /** Whether each read was allowed to start the client, in order. */
  starts: boolean[];
  /** The moment each read was told the file last changed. */
  changed: (number | undefined)[];
  /** The most reads that were open at once. */
  widest: () => number;
  /** A read waits on this while it is set, so a case can look at the state mid-adoption. */
  hold: { until?: Promise<void> };
  /** The adoption's clock, in milliseconds. */
  clock: { at: number };
};

/** What the stand-in client answers; it ran unless a case says it did not start. */
type Answer = Omit<LoginRead, "ran"> & { ran?: boolean };

function world(logins: Record<string, Answer>, existing: AccountRecord[] = []): World {
  const root = scratchDir("setup-token-logins-");
  const tokens = join(root, "tokens");
  const terminal = join(root, ".claude");
  mkdirSync(tokens, { mode: 0o700 });
  mkdirSync(terminal, { mode: 0o700 });
  const accounts = existing;
  const reads: string[] = [];
  const starts: boolean[] = [];
  const ran = new Set<string>();
  const changed: (number | undefined)[] = [];
  let open = 0;
  let widest = 0;
  const hold: { until?: Promise<void> } = {};
  const clock = { at: 1_700_000_000_000 };
  const restarted = () => {
    const adopted = new SetupTokenAccounts({
      accounts: () => accounts,
      live: () => accounts,
      storeDir: (_providerId, id) => join(root, "stores", id),
      forget: (account) => {
        accounts.splice(accounts.indexOf(account), 1);
      },
      save: () => {},
      unread: () => false,
      now: () => clock.at,
    });
    adopted.configure({
      pauseNew: true,
      loginsFile: join(root, "logins.json"),
      read: async (token, configDir, options) => {
        // The client cannot start in a folder that is not there.
        if (!existsSync(configDir)) throw new Error("the client's folder is missing");
        reads.push(token);
        starts.push(options.start);
        changed.push(options.fileChangedAt);
        open += 1;
        widest = Math.max(widest, open);
        await new Promise((resolve) => setTimeout(resolve, 5));
        await hold.until;
        open -= 1;
        // The client keeps its answer in the token's folder, so a read that
        // starts none finds one only where a client has run.
        if (options.start) ran.add(token);
        if (!ran.has(token)) return { turn: false, ran: false };
        const answer = logins[token] ?? { turn: false };
        return { ...answer, ran: answer.ran ?? true };
      },
    });
    return adopted;
  };
  return {
    root,
    tokens,
    terminal,
    accounts,
    adopted: restarted(),
    restarted,
    reads,
    starts,
    changed,
    widest: () => widest,
    hold,
    clock,
  };
}

function file(w: World, name: string, token: string): void {
  writeFileSync(join(w.tokens, `${name}.token`), `${token}\n`, { mode: 0o600 });
}

/** A signed-in account whose own folder names this login, as the client's own login file does. */
function signedIn(w: World, id: string, email: string, ids = ACCOUNT_A): AccountRecord {
  const store = join(w.root, "stores", id);
  const login = join(w.root, `${OWN_FOLDER_PREFIX}${id}`);
  mkdirSync(store, { recursive: true, mode: 0o700 });
  mkdirSync(login, { recursive: true, mode: 0o700 });
  writeFileSync(
    join(login, ".claude.json"),
    JSON.stringify({
      oauthAccount: {
        emailAddress: email,
        accountUuid: ids.account,
        organizationUuid: ids.organization,
      },
    }),
    { mode: 0o600 },
  );
  writeFileSync(
    join(store, CLAUDE_FOLDER_FILE),
    `${JSON.stringify({ version: 1, configDir: login })}\n`,
    { mode: 0o600 },
  );
  const row: AccountRecord = {
    id,
    providerId: CLAUDE_PROVIDER_ID,
    kind: "subscription_oauth",
    label: email,
    enabled: true,
    createdAt: 1,
  };
  w.accounts.push(row);
  return row;
}

describe("a token row's name", () => {
  it("starts as the file name without .token, which need not be an email", async () => {
    const w = world({ "tok-a": { login: LOGIN(ACCOUNT_A), turn: false } });
    file(w, "studio laptop", "tok-a");
    await w.adopted.adopt(w.tokens, w.terminal);
    expect(w.accounts.map((account) => account.label)).toEqual(["studio laptop"]);
    expect(w.accounts[0]?.id).toBe(setupTokenAccountId("studio laptop"));
  });

  it("keeps a name the captain gave it when the folder is adopted again", async () => {
    const w = world({ "tok-a": { login: LOGIN(ACCOUNT_A), turn: false } });
    file(w, "studio laptop", "tok-a");
    await w.adopted.adopt(w.tokens, w.terminal);
    const row = w.accounts[0];
    if (!row) throw new Error("not adopted");
    row.label = "Studio";
    await w.adopted.adopt(w.tokens, w.terminal);
    expect(w.accounts.map((account) => account.label)).toEqual(["Studio"]);
    expect(w.adopted.fileState("studio laptop.token")?.name).toBe("Studio");
  });
});

describe("the login a token row shows", () => {
  it("is named by 'Claude account' and 8 hex digits when no login file names the account", async () => {
    const w = world({ "tok-a": { login: LOGIN(ACCOUNT_A), turn: false } });
    file(w, "work-a", "tok-a");
    await w.adopted.adopt(w.tokens, w.terminal);
    const state = w.adopted.fileState("work-a.token");
    expect(state?.login?.email).toBeUndefined();
    expect(tokenLoginText(state)).toBe(`${m.accountsTokenLoginAccount()} 3b1f2c4d`);
  });

  it("is named by email when a login file on the computer names the same account", async () => {
    const w = world({ "tok-a": { login: LOGIN(ACCOUNT_A), turn: false } });
    signedIn(w, "acct_other", "grace@example.com");
    // The signed-in account is the login's account, so the file joins it.
    file(w, "work-a", "tok-a");
    await w.adopted.adopt(w.tokens, w.terminal);
    expect(w.adopted.fileState("work-a.token")?.login?.email).toBe("grace@example.com");
  });

  it("says when one short turn read it", async () => {
    const w = world({ "tok-a": { login: { ...ACCOUNT_A, source: "turn" }, turn: true } });
    file(w, "work-a", "tok-a");
    await w.adopted.adopt(w.tokens, w.terminal);
    expect(w.adopted.fileState("work-a.token")?.viaTurn).toBe(true);
  });

  it("reads each token once: the next adoption uses the kept login", async () => {
    const w = world({ "tok-a": { login: LOGIN(ACCOUNT_A), turn: false } });
    file(w, "work-a", "tok-a");
    await w.adopted.adopt(w.tokens, w.terminal);
    await w.adopted.adopt(w.tokens, w.terminal);
    expect(w.reads).toEqual(["tok-a"]);
  });

  it("is left unread, and the file still gets its row, when the client says nothing", async () => {
    const w = world({});
    file(w, "work-a", "tok-a");
    await w.adopted.adopt(w.tokens, w.terminal);
    expect(w.accounts).toHaveLength(1);
    expect(w.adopted.fileState("work-a.token")?.login).toBeUndefined();
  });

  it("is checked with the client once: a later adoption of an unread file starts nothing", async () => {
    const w = world({});
    file(w, "work-a", "tok-a");
    await w.adopted.adopt(w.tokens, w.terminal);
    await w.adopted.adopt(w.tokens, w.terminal);
    expect(w.starts).toEqual([true, false]);
  });

  // The captain chose waits of 1, 2, 4 and 8 minutes, then every 15, after each unanswered check.
  it("is checked again after waiting longer each time the client never answered", async () => {
    const w = world({ "tok-a": { turn: false, ran: false } });
    file(w, "work-a", "tok-a");
    const adoptAfter = async (minutes: number) => {
      w.clock.at += minutes * 60_000;
      await w.adopted.adopt(w.tokens, w.terminal);
    };
    // Minutes since the first adoption: 0, 0.5, 1, 2, 3, 5, 7, 11, 19, 33, 34.
    for (const gap of [0, 0.5, 0.5, 1, 1, 2, 2, 4, 8, 14, 1]) await adoptAfter(gap);
    expect(w.starts).toEqual([
      true,
      false,
      true,
      false,
      true,
      false,
      true,
      false,
      true,
      false,
      true,
    ]);
  });

  it("is not called a short turn's when the turn ran and read nothing", async () => {
    const w = world({ "tok-a": { turn: true } });
    file(w, "work-a", "tok-a");
    await w.adopted.adopt(w.tokens, w.terminal);
    expect(w.adopted.fileState("work-a.token")?.viaTurn).toBe(false);
  });

  it("is read again when the file's token is replaced by another account's", async () => {
    const w = world({
      "tok-a": { login: LOGIN(ACCOUNT_A), turn: false },
      "tok-b": { login: LOGIN(ACCOUNT_B), turn: false },
    });
    file(w, "work-a", "tok-a");
    await w.adopted.adopt(w.tokens, w.terminal);
    file(w, "work-a", "tok-b");
    await w.adopted.adopt(w.tokens, w.terminal);
    expect(w.reads).toEqual(["tok-a", "tok-b"]);
    expect(w.adopted.fileState("work-a.token")?.login?.account).toBe(ACCOUNT_B.account);
  });

  it("is read for every new file at once, so an adoption waits for one read", async () => {
    const w = world({});
    for (const name of ["a", "b", "c"]) file(w, name, `tok-${name}`);
    await w.adopted.adopt(w.tokens, w.terminal);
    expect(w.widest()).toBe(3);
  });

  it("is given the moment the file last changed, so an older answer is not read as this token's", async () => {
    const w = world({ "tok-a": { login: LOGIN(ACCOUNT_A), turn: false } });
    file(w, "work-a", "tok-a");
    utimesSync(join(w.tokens, "work-a.token"), 1_000, 1_000);
    await w.adopted.adopt(w.tokens, w.terminal);
    expect(w.changed).toEqual([1_000_000]);
  });
});

describe("which row a file joins", () => {
  it("joins a signed-in account whose login is the token's, whatever the file is named", async () => {
    const w = world({ "tok-a": { login: LOGIN(ACCOUNT_A), turn: false } });
    signedIn(w, "acct_grace", "grace@example.com");
    file(w, "renamed-by-hand", "tok-a");
    await w.adopted.adopt(w.tokens, w.terminal);
    expect(w.accounts.map((account) => account.id)).toEqual(["acct_grace"]);
    expect(w.adopted.has("acct_grace")).toBe(true);
  });

  it("splits a file named for an account's email into its own row when its login is another account's", async () => {
    const w = world({ "tok-b": { login: LOGIN(ACCOUNT_B), turn: false } });
    signedIn(w, "acct_grace", "grace@example.com");
    file(w, "grace@example.com", "tok-b");
    await w.adopted.adopt(w.tokens, w.terminal);
    expect(w.adopted.has("acct_grace")).toBe(false);
    expect(w.accounts.map((account) => account.id).sort()).toEqual(
      ["acct_grace", setupTokenAccountId("grace@example.com")].sort(),
    );
  });

  it("does not join an account whose login cannot be compared with the token's", async () => {
    const w = world({ "tok-a": { login: LOGIN(ACCOUNT_A), turn: false } });
    const row = signedIn(w, "acct_grace", "grace@example.com");
    // Its login file names an email only, so nothing says it is the token's account.
    writeFileSync(
      join(w.root, `${OWN_FOLDER_PREFIX}acct_grace`, ".claude.json"),
      JSON.stringify({ oauthAccount: { emailAddress: "grace@example.com" } }),
    );
    file(w, "work-a", "tok-a");
    await w.adopted.adopt(w.tokens, w.terminal);
    expect(w.adopted.has(row.id)).toBe(false);
    expect(w.accounts).toHaveLength(2);
  });

  it("splits a file already joined to an account once its login is another account's", async () => {
    const logins: Record<string, Answer> = {};
    const w = world(logins);
    signedIn(w, "acct_grace", "grace@example.com");
    file(w, "grace@example.com", "tok-b");
    // Unread, the file joins the account its name is the email of.
    await w.adopted.adopt(w.tokens, w.terminal);
    expect(w.adopted.has("acct_grace")).toBe(true);
    logins["tok-b"] = { login: LOGIN(ACCOUNT_B), turn: false };
    await w.adopted.adopt(w.tokens, w.terminal);
    expect(w.adopted.has("acct_grace")).toBe(false);
    expect(w.accounts.map((account) => account.id).sort()).toEqual(
      ["acct_grace", setupTokenAccountId("grace@example.com")].sort(),
    );
    expect(w.adopted.fileState("grace@example.com.token")?.accountId).toBe(
      setupTokenAccountId("grace@example.com"),
    );
  });

  it("leaves a second file for a served login unused and names it", async () => {
    const same = { login: LOGIN(ACCOUNT_A), turn: false };
    const w = world({ "tok-1": same, "tok-2": same });
    file(w, "first", "tok-1");
    file(w, "second", "tok-2");
    const skipped = await w.adopted.adopt(w.tokens, w.terminal);
    expect(skipped).toEqual(["second.token"]);
    expect(w.accounts.map((account) => account.label)).toEqual(["first"]);
    expect(w.adopted.fileState("second.token")?.unused).toBe(true);
  });
});

describe("a name that holds a different email", () => {
  it("warns on the file and its row", async () => {
    const w = world({ "tok-a": { login: LOGIN(ACCOUNT_A), turn: false } });
    signedIn(w, "acct_grace", "grace@example.com");
    file(w, "ada@example.com", "tok-a");
    await w.adopted.adopt(w.tokens, w.terminal);
    const row = w.accounts.find((account) => account.id === "acct_grace");
    if (!row) throw new Error("the file did not join the signed-in account");
    expect(w.adopted.rowFacts("acct_grace").tokenLogin?.warning).toBeUndefined();
    row.label = "ada@example.com";
    expect(w.adopted.fileState("ada@example.com.token")?.warning).toBe(true);
    expect(w.adopted.rowFacts("acct_grace").tokenLogin?.warning).toBe(true);
  });
});

describe("first use", () => {
  it("adds a new file's row paused, which stays that file's until it is resumed", async () => {
    const w = world({ "tok-a": { login: LOGIN(ACCOUNT_A), turn: false } });
    file(w, "work-a", "tok-a");
    await w.adopted.adopt(w.tokens, w.terminal);
    const row = w.accounts[0];
    if (!row) throw new Error("not adopted");
    expect(row.enabled).toBe(false);
    expect(w.adopted.has(row.id)).toBe(true);
    expect(w.adopted.fileState("work-a.token")?.paused).toBe(true);
    row.enabled = true;
    expect(w.adopted.fileState("work-a.token")?.paused).toBe(false);
    expect(w.adopted.token(row.id)).toBe("tok-a");
  });

  it("leaves a row that already exists as it is", async () => {
    const w = world({ "tok-a": { login: LOGIN(ACCOUNT_A), turn: false } });
    const row = signedIn(w, "acct_grace", "grace@example.com");
    file(w, "work-a", "tok-a");
    await w.adopted.adopt(w.tokens, w.terminal);
    expect(row.enabled).toBe(true);
  });
});

// FORK-1611: the app opens before a new file's login is read, and the account appears once it is.
describe("an adoption that starts no client", () => {
  it("shows a file already read with its login and adds no row for a new one", async () => {
    const w = world({
      "tok-a": { login: LOGIN(ACCOUNT_A), turn: false },
      "tok-b": { login: LOGIN(ACCOUNT_B), turn: false },
    });
    file(w, "work-b", "tok-b");
    await w.adopted.adopt(w.tokens, w.terminal);
    file(w, "work-a", "tok-a");
    const next = w.restarted();

    await next.adopt(w.tokens, w.terminal, { start: false });
    expect(w.starts).toEqual([true, false]);
    expect(w.accounts.map((account) => account.label)).toEqual(["work-b"]);
    expect(next.fileState("work-b.token")?.login?.account).toBe(ACCOUNT_B.account);
    expect(next.fileState("work-a.token")).toBeUndefined();

    await next.adopt(w.tokens, w.terminal);
    expect(w.accounts.map((account) => account.label)).toEqual(["work-b", "work-a"]);
    expect(next.fileState("work-a.token")?.login?.account).toBe(ACCOUNT_A.account);
  });

  it("adds no row for an unused file while the file serving its login is unread", async () => {
    const same = { login: LOGIN(ACCOUNT_A), turn: false };
    const w = world({ "tok-1": same, "tok-2": same, "tok-3": same });
    file(w, "first", "tok-1");
    file(w, "second", "tok-2");
    await w.adopted.adopt(w.tokens, w.terminal);
    // Replaced while the app is closed, by another token of the same account.
    file(w, "first", "tok-3");
    const next = w.restarted();

    await next.adopt(w.tokens, w.terminal, { start: false });
    await next.adopt(w.tokens, w.terminal);
    expect(w.accounts.map((account) => account.label)).toEqual(["first"]);
    expect(next.fileState("second.token")?.unused).toBe(true);
  });

  it("adds no row for a file whose account now signs in as another login, until every file is read", async () => {
    const same = { login: LOGIN(ACCOUNT_A), turn: false };
    const w = world({ "tok-1": same, "tok-2": same });
    signedIn(w, "acct_grace", "grace@example.com");
    file(w, "work", "tok-1");
    await w.adopted.adopt(w.tokens, w.terminal);
    expect(w.adopted.has("acct_grace")).toBe(true);
    writeFileSync(
      join(w.root, `${OWN_FOLDER_PREFIX}acct_grace`, ".claude.json"),
      JSON.stringify({
        oauthAccount: {
          emailAddress: "ada@example.com",
          accountUuid: ACCOUNT_B.account,
          organizationUuid: ACCOUNT_B.organization,
        },
      }),
    );
    file(w, "another", "tok-2");
    const next = w.restarted();

    await next.adopt(w.tokens, w.terminal, { start: false });
    expect(next.has("acct_grace")).toBe(false);
    await next.adopt(w.tokens, w.terminal);
    expect(w.accounts.map((account) => account.label)).toEqual(["grace@example.com", "another"]);
    expect(next.fileState("work.token")?.unused).toBe(true);
  });

  it("keeps the row of a file whose login Claude never answered, and checks it at the next adoption", async () => {
    const w = world({ "tok-a": { turn: false, ran: false } });
    file(w, "work-a", "tok-a");
    await w.adopted.adopt(w.tokens, w.terminal);
    const row = w.accounts[0];
    if (!row) throw new Error("not adopted");
    row.enabled = true;
    const next = w.restarted();

    await next.adopt(w.tokens, w.terminal, { start: false });
    expect(w.accounts).toEqual([row]);
    expect(next.fileState("work-a.token")?.accountId).toBe(row.id);
    expect(next.token(row.id)).toBe("tok-a");

    await next.adopt(w.tokens, w.terminal);
    expect(w.starts).toEqual([true, false, true]);
  });
});

describe("an adoption that is still reading a file's login", () => {
  it("keeps every shown row's name and login until it ends, and says it is busy", async () => {
    const w = world({
      "tok-a": { login: LOGIN(ACCOUNT_A), turn: false },
      "tok-b": { login: LOGIN(ACCOUNT_B), turn: false },
    });
    file(w, "work-a", "tok-a");
    await w.adopted.adopt(w.tokens, w.terminal);
    expect(w.adopted.busy()).toBe(false);
    file(w, "work-b", "tok-b");
    let release!: () => void;
    w.hold.until = new Promise<void>((resolve) => {
      release = resolve;
    });
    const again = w.adopted.adopt(w.tokens, w.terminal);
    await vi.waitFor(() => expect(w.reads).toEqual(["tok-a", "tok-b"]));
    expect(w.adopted.busy()).toBe(true);
    expect(w.adopted.fileState("work-a.token")?.name).toBe("work-a");
    expect(w.adopted.fileState("work-a.token")?.login?.account).toBe(ACCOUNT_A.account);
    release();
    await again;
    expect(w.adopted.busy()).toBe(false);
    expect(w.adopted.fileState("work-b.token")?.login?.account).toBe(ACCOUNT_B.account);
  });
});
