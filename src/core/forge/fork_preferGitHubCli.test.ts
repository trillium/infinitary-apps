import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { integrationKeys } from "../../../tests/helpers/integrationKeys";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { PreferGitHubCli, type SeenRow, switchToGitHubCli } from "./fork_preferGitHubCli";
import type { GitHubCli, GitHubCliToken } from "./githubCli";
import {
  type ForgeSignInProvider,
  ForgeSignInStore,
  ForgeSignIns,
  type ForgeWhoAmI,
} from "./signIns";
import { secretsSignInValues } from "./signInValues";

/**
 * Intent: the captain's order for FORK-1493, "Use GitHub CLI for GitHub":
 * a computer whose own GitHub CLI answers as the sign-in's account, holds
 * repo, workflow and read:org, and can read and push to a repository it
 * works on has its github.com sign-in replaced in place and the app's saved
 * token deleted and confirmed gone; any other answer keeps the present
 * sign-in. The sign-in service is the real one over a real store and a real
 * Secrets custody; GitHub CLI and GitHub are scripted.
 */

const HOST = "github.com";
const OLD = "gho_old_app_token_0123456789";
const CLI = "gho_from_github_cli_0123456789";
const REPO = "octo/hello";
const ACCESS = ["repo", "workflow", "read:org", "gist"];

type World = ReturnType<typeof world>;

function world(
  options: {
    cli?: () => GitHubCliToken;
    found?: () => string | undefined;
    cliLogin?: string;
    cliScopes?: string[];
    repos?: Record<string, { read: boolean; push: boolean } | "down">;
    oldAccepted?: boolean;
  } = {},
) {
  const root = join(scratchDir("infinitary-prefer-cli-"), "forges");
  const store = new ForgeSignInStore(root);
  const secrets = integrationKeys();
  const sent: string[] = [];
  const logs: string[] = [];
  const provider: ForgeSignInProvider = {
    host: HOST,
    name: "GitHub",
    start: async () => {
      throw new Error("no device flow here");
    },
    wait: async () => ({ outcome: "denied" }),
    whoAmI: async (token): Promise<ForgeWhoAmI> => {
      sent.push(token);
      if (token === CLI)
        return {
          state: "ok",
          login: options.cliLogin ?? "octo",
          status: 200,
          scopes: options.cliScopes ?? ACCESS,
        };
      if (token === OLD && options.oldAccepted !== false)
        return { state: "ok", login: "octo", status: 200, scopes: ["repo"] };
      return { state: "rejected", status: 401 };
    },
  };
  const cli: GitHubCli = {
    find: options.found ?? (() => "/opt/homebrew/bin/gh"),
    token: async () => options.cli?.() ?? { token: CLI },
  };
  const forges = new ForgeSignIns({
    store,
    providers: [provider],
    projectsOn: () => 1,
    push: () => {},
    cli,
    log: (line) => logs.push(line),
  });
  const calls: string[] = [];
  const repos = options.repos ?? { [REPO]: { read: true, push: true } };
  const fetchRepo: typeof fetch = async (input, init) => {
    const url = String(input);
    const auth = ((init?.headers ?? {}) as Record<string, string>).Authorization;
    calls.push(
      `${url} ${auth === `Bearer ${CLI}` ? "with GitHub CLI's token" : "with another token"}`,
    );
    const name = url.replace("https://api.github.test/repos/", "");
    const seen = repos[name];
    if (seen === "down") throw new Error("connection refused");
    if (!seen?.read) return new Response("{}", { status: 404 });
    return new Response(JSON.stringify({ permissions: { push: seen.push } }), { status: 200 });
  };
  return {
    root,
    store,
    secrets,
    forges,
    cli,
    logs,
    sent,
    calls,
    deps: {
      forges,
      cli,
      apiBaseUrl: "https://api.github.test",
      fetch: fetchRepo,
      sleep: async () => {},
      log: (line: string) => logs.push(line),
    },
    onDisk: () =>
      everyFile(root)
        .map((path) => readFileSync(path, "utf8"))
        .join("\n"),
  };
}

function everyFile(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? everyFile(path) : [path];
  });
}

/** The sign-in the app made itself, kept the way a home keeps it: a hidden Secrets entry. */
async function signedInTheApp(w: World): Promise<void> {
  w.store.write(HOST, { token: OLD, scopes: ["repo"], login: "octo", createdAt: 1 });
  w.forges.keepValuesIn(secretsSignInValues(w.secrets.keys));
  await w.forges.move();
}

const request = { host: HOST, login: "octo", repos: [REPO] };

async function stays(w: World, check: string) {
  const answer = await switchToGitHubCli(w.deps, request);
  expect(answer).toMatchObject({ ok: false, check });
  // The present sign-in is as it was: still the app's own, still holding its token.
  expect(w.forges.wayOf(HOST)).toBeUndefined();
  expect((await w.forges.token(HOST)) ?? null).toBe(OLD);
  expect((await w.secrets.entries()).filter((entry) => !entry.discoverable)).toHaveLength(1);
  return answer;
}

describe("a computer whose GitHub CLI passes", () => {
  it("switches in place and leaves no saved token of the app's own", async () => {
    const w = world();
    await signedInTheApp(w);
    expect((await w.secrets.entries()).filter((entry) => !entry.discoverable)).toHaveLength(1);

    const answer = await switchToGitHubCli(w.deps, request);

    expect(answer).toEqual({ ok: true, login: "octo", repo: REPO, switched: true });
    expect(w.forges.wayOf(HOST)).toBe("cli");
    expect(w.store.read(HOST)).toMatchObject({ way: "cli", token: "", login: "octo" });
    expect((await w.secrets.entries()).filter((entry) => !entry.discoverable)).toEqual([]);
    expect(w.onDisk()).not.toContain(OLD);
    expect(w.forges.savedTokenOf(HOST)).toBeUndefined();
    // GitHub CLI's own token read the repository; the app's old one was never sent anywhere.
    expect(w.calls).toEqual([`https://api.github.test/repos/${REPO} with GitHub CLI's token`]);
    expect(w.sent).not.toContain(OLD);
    // Nothing printed or kept names a token.
    expect(w.logs.join("\n")).not.toMatch(/gho_/);
    expect(w.onDisk()).not.toContain(CLI);
  });

  it("repairs a sign-in GitHub refused", async () => {
    const w = world({ oldAccepted: false });
    await signedInTheApp(w);
    await w.forges.checkHealth();
    expect(w.forges.view().signIns[0]?.state).toBe("needs_reauth");

    const answer = await switchToGitHubCli(w.deps, request);

    expect(answer).toMatchObject({ ok: true, switched: true });
    expect(w.forges.view().signIns[0]).toMatchObject({ state: "ok", way: "cli", login: "octo" });
  });

  it("reports a saved token that will not go, and goes on reporting it until it is gone", async () => {
    const w = world();
    w.store.write(HOST, { token: OLD, scopes: ["repo"], login: "octo", createdAt: 1 });
    const real = secretsSignInValues(w.secrets.keys);
    let refuse = true;
    w.forges.keepValuesIn({
      ...real,
      kind: real.kind,
      keep: real.keep.bind(real),
      use: real.use.bind(real),
      ...(real.reserve ? { reserve: real.reserve.bind(real) } : {}),
      forget: async (kept) => (refuse ? false : real.forget(kept)),
    });
    await w.forges.move();

    const first = await switchToGitHubCli(w.deps, request);
    expect(first).toMatchObject({ ok: false, check: "token-remains" });
    // The sign-in itself already goes through GitHub CLI; only the saved token is left to delete.
    expect(w.forges.wayOf(HOST)).toBe("cli");
    expect((await w.secrets.entries()).filter((entry) => !entry.discoverable)).toHaveLength(1);

    refuse = false;
    expect(await switchToGitHubCli(w.deps, request)).toMatchObject({ ok: true, switched: false });
    expect((await w.secrets.entries()).filter((entry) => !entry.discoverable)).toEqual([]);
  });

  it("proves a sign-in already through GitHub CLI without replacing it", async () => {
    const w = world();
    await signedInTheApp(w);
    await switchToGitHubCli(w.deps, request);
    w.calls.length = 0;

    expect(await switchToGitHubCli(w.deps, request)).toEqual({
      ok: true,
      login: "octo",
      repo: REPO,
      switched: false,
    });
    expect(w.calls).toEqual([`https://api.github.test/repos/${REPO} with GitHub CLI's token`]);
  });

  it("does not call a sign-in through GitHub CLI good when GitHub refuses GitHub CLI's token", async () => {
    let refused = false;
    const w = world({ cli: () => ({ token: refused ? "gho_revoked_0123456789" : CLI }) });
    await signedInTheApp(w);
    await switchToGitHubCli(w.deps, request);
    refused = true;

    expect(await switchToGitHubCli(w.deps, request)).toMatchObject({ ok: false, check: "refused" });
    expect(w.forges.wayOf(HOST)).toBe("cli");
  });
});

describe("a computer whose GitHub CLI fails a check keeps the present sign-in", () => {
  it("when GitHub CLI is not installed", async () => {
    const w = world({ found: () => undefined });
    await signedInTheApp(w);
    await stays(w, "gh-missing");
  });

  it("when GitHub CLI holds no sign-in", async () => {
    const w = world({ cli: () => ({ problem: "none", reason: "GitHub CLI holds no sign-in" }) });
    await signedInTheApp(w);
    await stays(w, "gh-signed-out");
  });

  it("when GitHub CLI answers as another account, naming both", async () => {
    const w = world({ cliLogin: "mona" });
    await signedInTheApp(w);
    const answer = await stays(w, "other-account");
    expect(answer).toMatchObject({ login: "mona" });
    expect((answer as { detail: string }).detail).toContain("octo");
    expect((answer as { detail: string }).detail).toContain("mona");
  });

  it("when its access lacks workflow", async () => {
    const w = world({ cliScopes: ["repo", "read:org"] });
    await signedInTheApp(w);
    const answer = await stays(w, "missing-access");
    expect((answer as { detail: string }).detail).toContain("workflow");
  });

  it("when it can read but not push", async () => {
    const w = world({ repos: { [REPO]: { read: true, push: false } } });
    await signedInTheApp(w);
    await stays(w, "no-push");
  });

  it("when it cannot read the repository", async () => {
    const w = world({ repos: {} });
    await signedInTheApp(w);
    await stays(w, "cannot-read");
  });

  it("when GitHub cannot be reached for the repository", async () => {
    const w = world({ repos: { [REPO]: "down" } });
    await signedInTheApp(w);
    await stays(w, "gh-unreachable");
  });

  it("when the computer works on no repository", async () => {
    const w = world();
    await signedInTheApp(w);
    const answer = await switchToGitHubCli(w.deps, { ...request, repos: [] });
    expect(answer).toMatchObject({ ok: false, check: "no-repository" });
    expect(w.forges.wayOf(HOST)).toBeUndefined();
  });

  it("proves a later repository when the first cannot be pushed to", async () => {
    const w = world({
      repos: { [REPO]: { read: true, push: false }, "octo/second": { read: true, push: true } },
    });
    await signedInTheApp(w);
    const answer = await switchToGitHubCli(w.deps, {
      ...request,
      repos: [REPO, "octo/second"],
    });
    expect(answer).toMatchObject({ ok: true, repo: "octo/second" });
  });
});

describe("the home's schedule over its computers", () => {
  function schedule(
    w: World,
    options: {
      enabled?: () => boolean;
      said?: { row: SeenRow | null; githubCli: boolean } | null;
      asked?: unknown[];
      answer?: () => unknown;
    } = {},
  ) {
    const timers: number[] = [];
    const fires: (() => void)[] = [];
    let clock = 5_000;
    const asked = options.asked ?? [];
    const prefer = new PreferGitHubCli({
      enabled: options.enabled ?? (() => true),
      home: w.deps,
      homeRow: () => {
        const row = w.forges.view().signIns.find((entry) => entry.host === HOST);
        return row
          ? { login: row.login, state: row.state, ...(row.way ? { way: row.way } : {}) }
          : null;
      },
      computers: {
        ids: () => ["mini1"],
        said: () =>
          options.said === undefined ? { row: { login: "octo" }, githubCli: true } : options.said,
        takes: () => true,
        inReach: () => true,
        ask: async (_id, req) => {
          asked.push(req);
          return options.answer?.() ?? { ok: true, login: "octo", repo: REPO, switched: true };
        },
      },
      repos: (computer) => (computer === null ? [REPO] : ["octo/on-mini1"]),
      now: () => clock,
      log: (line) => w.logs.push(line),
      setTimer: (run, ms) => {
        timers.push(ms);
        fires.push(run);
        return setTimeout(() => {}, 0);
      },
    });
    return { prefer, timers, fires, asked, tick: (ms: number) => (clock += ms) };
  }

  it("switches the home and asks another computer with its row's login and repositories", async () => {
    const w = world();
    await signedInTheApp(w);
    const s = schedule(w);

    s.prefer.runAll();
    await vi.waitFor(() => expect(s.prefer.view().rows).toHaveLength(2));

    expect(w.forges.wayOf(HOST)).toBe("cli");
    expect(s.asked).toEqual([{ host: HOST, login: "octo", repos: ["octo/on-mini1"] }]);
    const rows = s.prefer.view().rows;
    expect(rows.map((row) => [row.computer, row.outcome.ok])).toEqual([
      [null, true],
      ["mini1", true],
    ]);
    expect(rows[0]).toMatchObject({ at: 5_000, outcome: { login: "octo", repo: REPO } });
    s.prefer.stop();
  });

  it("keeps a failed computer's sign-in, shows the check and retries after a growing wait", async () => {
    const w = world({ found: () => undefined });
    await signedInTheApp(w);
    const s = schedule(w, { said: null });

    await s.prefer.beforeCard(HOST);
    await s.prefer.beforeCard(HOST);

    expect(w.forges.wayOf(HOST)).toBeUndefined();
    // One minute, then five: the waits grow.
    expect(s.timers).toEqual([60_000, 300_000]);
    expect(s.prefer.view().rows[0]).toMatchObject({
      computer: null,
      outcome: { ok: false, check: "gh-missing", nextAt: 5_000 + 300_000 },
    });
    expect(w.logs.join("\n")).toContain("the present sign-in stays (gh-missing");
    s.prefer.stop();
  });

  it("shows a computer's failed check from its own answer", async () => {
    const w = world();
    await signedInTheApp(w);
    const s = schedule(w, {
      answer: () => ({
        ok: false,
        check: "other-account",
        detail: "GitHub CLI is signed in as mona, and the present sign-in is octo",
        login: "mona",
      }),
    });
    s.prefer.reported("mini1");
    await vi.waitFor(() => expect(s.prefer.view().rows).toHaveLength(1));
    expect(s.prefer.view().rows).toMatchObject([
      { computer: "mini1", outcome: { ok: false, check: "other-account", login: "mona" } },
    ]);
    s.prefer.stop();
  });

  it("does nothing while the setting is off, and turning it off changes no row", async () => {
    const w = world();
    await signedInTheApp(w);
    let on = false;
    const s = schedule(w, { enabled: () => on });

    s.prefer.runAll();
    s.prefer.reported("mini1");
    expect(await s.prefer.beforeCard(HOST)).toBeUndefined();
    expect(s.asked).toEqual([]);
    expect(w.forges.wayOf(HOST)).toBeUndefined();
    expect(s.prefer.view()).toEqual({ rows: [] });

    on = true;
    s.prefer.settingChanged();
    await vi.waitFor(() => expect(s.prefer.view().rows).toHaveLength(2));
    const before = JSON.stringify(s.prefer.view().rows);
    expect(w.forges.wayOf(HOST)).toBe("cli");

    on = false;
    s.prefer.settingChanged();
    expect(JSON.stringify(s.prefer.view().rows)).toBe(before);
    expect(w.forges.wayOf(HOST)).toBe("cli");
    s.prefer.stop();
  });

  it("tries GitHub CLI before a Sign in to GitHub card and says when it holds no sign-in", async () => {
    const withCli = world();
    await signedInTheApp(withCli);
    const first = schedule(withCli, { said: null });
    expect(await first.prefer.beforeCard(HOST)).toEqual({ signedIn: true, askGh: false });
    first.prefer.stop();

    const signedOut = world({
      cli: () => ({ problem: "none", reason: "GitHub CLI holds no sign-in" }),
    });
    await signedInTheApp(signedOut);
    const second = schedule(signedOut, { said: null });
    expect(await second.prefer.beforeCard(HOST)).toEqual({ signedIn: false, askGh: true });
    second.prefer.stop();
  });

  it("raises the card as usual for a sign-in through GitHub CLI that GitHub refused", async () => {
    let refused = false;
    const w = world({ cli: () => ({ token: refused ? "gho_revoked_0123456789" : CLI }) });
    await signedInTheApp(w);
    await switchToGitHubCli(w.deps, request);
    refused = true;
    const s = schedule(w, { said: null });

    expect(s.prefer.beforeCard(HOST)).toBeUndefined();
    expect(s.prefer.view().rows).toEqual([]);
    s.prefer.stop();
  });

  it("signs a computer in once gh auth login is done while its card waits", async () => {
    let signedIn = false;
    const w = world({
      cli: () =>
        signedIn ? { token: CLI } : { problem: "none", reason: "GitHub CLI holds no sign-in" },
    });
    const s = schedule(w, { said: null });

    expect(await s.prefer.beforeCard(HOST)).toEqual({ signedIn: false, askGh: true });
    expect(w.forges.wayOf(HOST)).toBeUndefined();

    signedIn = true;
    s.fires[0]?.();
    await vi.waitFor(() => expect(w.forges.wayOf(HOST)).toBe("cli"));
    expect(s.prefer.view().rows[0]).toMatchObject({ computer: null, outcome: { ok: true } });
    s.prefer.stop();
  });

  it("raises no card for a sign-in that works, though its old saved token would not go", async () => {
    const w = world({ oldAccepted: false });
    w.store.write(HOST, { token: OLD, scopes: ["repo"], login: "octo", createdAt: 1 });
    const real = secretsSignInValues(w.secrets.keys);
    w.forges.keepValuesIn({
      ...real,
      kind: real.kind,
      keep: real.keep.bind(real),
      use: real.use.bind(real),
      ...(real.reserve ? { reserve: real.reserve.bind(real) } : {}),
      forget: async () => false,
    });
    await w.forges.move();
    await w.forges.checkHealth();
    expect(w.forges.view().signIns[0]?.state).toBe("needs_reauth");
    const s = schedule(w, { said: null });

    expect(await s.prefer.beforeCard(HOST)).toMatchObject({ signedIn: true });
    expect(s.prefer.view().rows[0]).toMatchObject({
      outcome: { ok: false, check: "token-remains" },
    });
    s.prefer.stop();
  });

  it("tries a computer with no GitHub sign-in while its setup card asks for one, and not otherwise", async () => {
    const w = world();
    await signedInTheApp(w);
    const s = schedule(w, { said: { row: null, githubCli: true } });

    s.prefer.reported("mini1");
    await Promise.resolve();
    expect(s.asked).toEqual([]);

    s.prefer.reported("mini1", true);
    await vi.waitFor(() =>
      expect(s.asked).toEqual([{ host: HOST, login: null, repos: ["octo/on-mini1"] }]),
    );
    s.prefer.stop();
  });

  it("leaves a computer signed out while its setup card is up once its try has passed", async () => {
    const w = world();
    await signedInTheApp(w);
    const said = { row: { login: "octo" } as SeenRow | null, githubCli: true };
    const s = schedule(w, { said });
    s.prefer.reported("mini1");
    await vi.waitFor(() => expect(s.asked).toHaveLength(1));
    await vi.waitFor(() =>
      expect(s.prefer.view().rows.map((row) => row.outcome.ok)).toEqual([true]),
    );

    // The first try must have ended, or a second report returns the run still held.
    await new Promise((done) => setTimeout(done, 0));
    said.row = null;
    s.prefer.reported("mini1", true);
    await new Promise((done) => setTimeout(done, 0));

    expect(s.asked).toHaveLength(1);
    s.prefer.stop();
  });

  it("shows no pass over a sign-in that now reads needs_reauth", async () => {
    const w = world();
    await signedInTheApp(w);
    const said = { row: { login: "octo", state: "ok" } as SeenRow | null, githubCli: true };
    const s = schedule(w, { said });
    s.prefer.reported("mini1");
    await vi.waitFor(() =>
      expect(s.prefer.view().rows.map((row) => row.computer)).toContain("mini1"),
    );

    said.row = { login: "octo", state: "needs_reauth" };

    expect(s.prefer.view().rows.map((row) => row.computer)).not.toContain("mini1");
    s.prefer.stop();
  });

  it("draws no row for a computer that no longer holds a GitHub sign-in", async () => {
    const w = world();
    await signedInTheApp(w);
    const said = { row: { login: "octo" } as SeenRow | null, githubCli: true };
    const s = schedule(w, { said });
    s.prefer.reported("mini1");
    await vi.waitFor(() =>
      expect(s.prefer.view().rows.map((row) => row.computer)).toEqual(["mini1"]),
    );

    said.row = null;

    expect(s.prefer.view().rows).toEqual([]);
    s.prefer.stop();
  });

  it("tries nothing for another host", async () => {
    const w = world();
    const s = schedule(w, { said: null });
    expect(s.prefer.beforeCard("gitlab.com")).toBeUndefined();
    s.prefer.stop();
  });
});
