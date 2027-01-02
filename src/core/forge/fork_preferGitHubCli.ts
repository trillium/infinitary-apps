import type { ForgeCliSignInResult } from "@shared/forges";
import {
  type GitHubCliCheck,
  type GitHubCliPreferenceView,
  type GitHubCliProofRequest,
  type GitHubCliProofResult,
  type GitHubCliRow,
  githubCliProofResultSchema,
  githubCliRetryAfter,
  missingGitHubCliScopes,
} from "@shared/fork_githubCliPreference";
import type { GitHubCli } from "./githubCli";
import type { ForgeSignIns } from "./signIns";

/**
 * "Use GitHub CLI for GitHub" (`docs/forge.md`, "Use GitHub CLI for GitHub";
 * `.capabilities/github-cli-by-default.md`): each computer's github.com
 * sign-in is made through that computer's own `gh`, so the app creates no
 * further GitHub token. Proof comes first and the drop after: only a
 * computer whose `gh` answers as the sign-in's own account, holds the access
 * the app's work needs and can read and push to a repository the computer
 * works on has its sign-in replaced in place, and only then is the app's saved
 * token deleted and checked gone. Any other answer keeps the present sign-in.
 *
 * The proof runs on the computer whose sign-in it is: a token never crosses
 * to the home. `switchToGitHubCli` is that run, on the home directly and on a
 * computer through `inf:sign-ins:forge-prefer-cli`; `PreferGitHubCli` is the
 * home's schedule over every computer.
 */

const GITHUB_COM = "github.com";

/** How old a pass on a sign-in already through GitHub CLI may be before a report proves it again. */
const GITHUB_CLI_RECHECK_MS = 60 * 60_000;

/** How long a saved token is given to leave, in tries this far apart. */
const GONE_TRIES = 5;
const GONE_EVERY_MS = 300;

export type SwitchDeps = {
  forges: Pick<
    ForgeSignIns,
    "wayOf" | "signInWithCli" | "whoIs" | "savedTokenOf" | "savedTokenGone"
  >;
  cli: GitHubCli;
  /** GitHub's API address for the host, the app's own endpoint override included. */
  apiBaseUrl: string;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  log?: (line: string) => void;
};

const fail = (
  check: GitHubCliCheck,
  detail: string,
  login?: string,
): Extract<GitHubCliProofResult, { ok: false }> => ({
  ok: false,
  check,
  detail,
  ...(login ? { login } : {}),
});

type RepoRead = { read: boolean; push: boolean } | "unreachable";

async function readRepo(deps: SwitchDeps, token: string, repo: string): Promise<RepoRead> {
  try {
    const response = await (deps.fetch ?? fetch)(
      `${deps.apiBaseUrl.replace(/\/+$/, "")}/repos/${repo}`,
      {
        headers: {
          // i18n-exempt: an HTTP header, never shown to a person
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
        },
        signal: AbortSignal.timeout(15_000),
      },
    );
    if (response.status >= 500 || response.status === 429) return "unreachable";
    if (!response.ok) return { read: false, push: false };
    const body = (await response.json()) as { permissions?: { push?: unknown } };
    return { read: true, push: body.permissions?.push === true };
  } catch {
    return "unreachable";
  }
}

/**
 * Proves GitHub CLI on this computer, then replaces its `host` sign-in with
 * it and confirms the app's saved token is gone. Nothing here returns or
 * logs a token.
 */
export async function switchToGitHubCli(
  deps: SwitchDeps,
  request: GitHubCliProofRequest,
): Promise<GitHubCliProofResult> {
  const { host } = request;
  const saved = deps.forges.savedTokenOf(host);
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));
  const goneAfter = async (): Promise<boolean> => {
    for (let tried = 0; tried < GONE_TRIES; tried++) {
      if (await deps.forges.savedTokenGone(host, saved).catch(() => false)) return true;
      await sleep(GONE_EVERY_MS);
    }
    return false;
  };
  // A sign-in already through GitHub CLI is proved the same way, since GitHub may have refused it;
  // only the replacement is skipped, and a saved token left behind is still to go.
  const already = deps.forges.wayOf(host) === "cli";
  if (already && !(await goneAfter()))
    // i18n-exempt: fork-only English, shown in Settings and written to logs
    return fail("token-remains", "the app's own saved GitHub token is still held");
  const program = deps.cli.find();
  // i18n-exempt: fork-only English, shown in Settings and written to logs
  if (!program) return fail("gh-missing", "GitHub CLI is not installed on this computer");
  const asked = await deps.cli
    .token(program, host)
    .catch((): { problem: "failed"; reason: string } => ({
      problem: "failed",
      // i18n-exempt: fork-only English, shown in Settings and written to logs
      reason: "GitHub CLI could not be asked",
    }));
  if (!("token" in asked)) {
    const check =
      asked.problem === "none"
        ? "gh-signed-out"
        : asked.problem === "missing"
          ? "gh-missing"
          : "gh-unreachable";
    return fail(check, asked.reason);
  }
  const reading = await deps.forges.whoIs(host, asked.token);
  if (!reading) return fail("refused", `no sign-in is offered for ${host}`);
  if (reading.state === "rejected")
    return fail("refused", `${host} refused the sign-in GitHub CLI holds`);
  // i18n-exempt: fork-only English, shown in Settings and written to logs
  if (reading.state !== "ok") return fail("gh-unreachable", `${host} could not be reached`);
  if (request.login && reading.login.toLowerCase() !== request.login.toLowerCase())
    return fail(
      "other-account",
      `GitHub CLI is signed in as ${reading.login}, and the present sign-in is ${request.login}`,
      reading.login,
    );
  const lacking = missingGitHubCliScopes(reading.scopes ?? []);
  if (lacking.length > 0)
    // i18n-exempt: fork-only English, shown in Settings and written to logs
    return fail("missing-access", `GitHub CLI's access lacks ${lacking.join(", ")}`, reading.login);
  if (request.repos.length === 0)
    // i18n-exempt: fork-only English, shown in Settings and written to logs
    return fail("no-repository", "no repository this computer works on to check", reading.login);
  let readable = false;
  let unreachable = false;
  let proved: string | undefined;
  for (const repo of request.repos) {
    const seen = await readRepo(deps, asked.token, repo);
    if (seen === "unreachable") unreachable = true;
    else if (seen.read) {
      readable = true;
      if (seen.push) {
        proved = repo;
        break;
      }
    }
  }
  if (!proved) {
    if (readable)
      return fail(
        "no-push",
        // i18n-exempt: fork-only English, shown in Settings and written to logs
        "GitHub CLI can read but not push to the repositories checked",
        reading.login,
      );
    return unreachable
      ? // i18n-exempt: fork-only English, shown in Settings and written to logs
        fail("gh-unreachable", `${host} could not be reached to check a repository`, reading.login)
      : // i18n-exempt: fork-only English, shown in Settings and written to logs
        fail("cannot-read", "GitHub CLI cannot read the repositories checked", reading.login);
  }
  if (already) return { ok: true, login: reading.login, repo: proved, switched: false };
  const switched: ForgeCliSignInResult = await deps.forges.signInWithCli(`https://${host}`);
  if (!switched.ok) {
    const check: GitHubCliCheck =
      switched.problem === "none"
        ? "gh-signed-out"
        : switched.problem === "missing"
          ? "gh-missing"
          : switched.problem === "unreachable" || switched.problem === "failed"
            ? "gh-unreachable"
            : "refused";
    return fail(check, `the sign-in through GitHub CLI was not kept (${switched.problem})`);
  }
  deps.log?.(`${host} sign-in now goes through GitHub CLI as ${reading.login}; checked ${proved}`);
  if (!(await goneAfter()))
    return fail(
      "token-remains",
      // i18n-exempt: fork-only English, shown in Settings and written to logs
      "the sign-in now goes through GitHub CLI, but the app's saved token is still held",
      reading.login,
    );
  return { ok: true, login: reading.login, repo: proved, switched: true };
}

/** A computer's github.com row as last read: who, how, and whether the host accepts it. */
export type SeenRow = { login: string | null; way?: "cli"; state?: string };

/** One computer's schedule: the tries it has failed and when the next is due. */
type Standing = {
  failures: number;
  /** A "Sign in to GitHub" card waits on this computer, so a try without a row is still made. */
  cardWaiting?: boolean;
  timer?: NodeJS.Timeout;
  running?: Promise<void>;
  row?: GitHubCliRow;
};

/** What the home needs of the other computers; `DeviceSignIns` and `WorkDevices` answer it. */
export type PreferComputers = {
  ids: () => string[];
  /** The computer's last report of its GitHub row, and whether GitHub CLI is there. */
  said: (deviceId: string) => {
    row: SeenRow | null;
    githubCli: boolean;
  } | null;
  /** Whether that computer's build takes `inf:sign-ins:forge-prefer-cli`. */
  takes: (deviceId: string) => boolean;
  inReach: (deviceId: string) => boolean;
  ask: (deviceId: string, request: GitHubCliProofRequest) => Promise<unknown>;
};

export type PreferOptions = {
  enabled: () => boolean;
  home: SwitchDeps;
  homeRow: () => SeenRow | null;
  computers: PreferComputers;
  /** The `owner/name` repositories a computer works on, the home's own for null. */
  repos: (computer: string | null) => string[];
  /** One line of the code host's health log, for each pass and each check that kept a sign-in. */
  health?: (host: string, line: string) => void;
  now?: () => number;
  log?: (line: string) => void;
  setTimer?: (run: () => void, ms: number) => NodeJS.Timeout;
};

/** What a "Sign in to GitHub" card needs to know after gh was tried first. */
export type TriedFirst = { signedIn: boolean; askGh: boolean };

export class PreferGitHubCli {
  private readonly standing = new Map<string, Standing>();
  private stopped = false;

  constructor(private readonly options: PreferOptions) {}

  private now(): number {
    return (this.options.now ?? Date.now)();
  }

  private log(line: string): void {
    this.options.log?.(`[github-cli] ${line}`);
    // i18n-exempt: a line of the health log, never shown to a person
    this.options.health?.(GITHUB_COM, `GitHub CLI: ${line}`);
  }

  private keyOf(computer: string | null): string {
    return computer ?? "";
  }

  private standingOf(computer: string | null): Standing {
    const key = this.keyOf(computer);
    let held = this.standing.get(key);
    if (!held) {
      held = { failures: 0 };
      this.standing.set(key, held);
    }
    return held;
  }

  /** What Settings draws: each computer's last try, for a computer that still holds a github.com sign-in GitHub has not refused since its pass. */
  view(): GitHubCliPreferenceView {
    return {
      rows: [...this.standing.values()].flatMap((held) => {
        const seen = held.row ? this.rowOf(held.row.computer) : null;
        // A pass is not shown over a sign-in GitHub refuses since: the row asks to sign in again.
        return held.row && seen && !(held.row.outcome.ok && seen.state === "needs_reauth")
          ? [held.row]
          : [];
      }),
    };
  }

  /** Starts at app start and whenever the setting turns on: every computer is tried now. */
  runAll(): void {
    if (this.stopped || !this.options.enabled()) return;
    for (const computer of [null, ...this.options.computers.ids()]) void this.tryComputer(computer);
  }

  /** The setting turned on or off. Off stops choosing GitHub CLI and changes no row. */
  settingChanged(): void {
    if (this.options.enabled()) {
      for (const held of this.standing.values()) held.failures = 0;
      this.runAll();
    } else {
      for (const held of this.standing.values()) {
        if (held.timer) clearTimeout(held.timer);
        delete held.timer;
        if (held.row && !held.row.outcome.ok) delete held.row.outcome.nextAt;
      }
    }
  }

  /**
   * A computer reported its sign-ins: tried now unless a failed try is waiting out its delay.
   * While its setup card asks for a sign-in, a computer with none is tried as if a "Sign in to GitHub" card waited.
   */
  reported(deviceId: string, setupCardUp = false): void {
    if (this.stopped || !this.options.enabled()) return;
    const held = this.standingOf(deviceId);
    // Only a computer whose last try has not passed: after a pass, Sign out of GitHub stays signed out.
    if (setupCardUp && held.row?.outcome.ok !== true) held.cardWaiting = true;
    if (held.timer) return;
    void this.tryComputer(deviceId, held.cardWaiting);
  }

  stop(): void {
    this.stopped = true;
    for (const held of this.standing.values()) if (held.timer) clearTimeout(held.timer);
  }

  /**
   * GitHub CLI is tried before a "Sign in to GitHub" card is raised. Absent
   * where nothing is to try (the setting off, another host); otherwise says
   * whether the sign-in was made and, if not, whether GitHub CLI is there
   * but signed out, so the card can ask for it.
   */
  beforeCard(host: string, deviceId?: string): Promise<TriedFirst> | undefined {
    if (host !== GITHUB_COM || !this.options.enabled() || this.stopped) return undefined;
    const computer = deviceId ?? null;
    // A sign-in already through GitHub CLI that the host refused is signed in again in GitHub CLI or by a code:
    // the card goes up as it does without the setting. Only a saved token left behind is still for us to clear.
    const held = this.standingOf(computer);
    if (this.rowOf(computer)?.way === "cli" && !this.tokenLeft(held)) return undefined;
    held.cardWaiting = true;
    return this.tryComputer(computer, true).then(() => {
      const row = this.standing.get(this.keyOf(computer))?.row;
      // A sign-in that now reads ok is made, whatever the try answered: a token left behind or another
      // way back in must not raise a card for a sign-in that works.
      return {
        signedIn: row?.outcome.ok === true || this.rowOf(computer)?.state === "ok",
        askGh: row?.outcome.ok === false && row.outcome.check === "gh-signed-out",
      };
    });
  }

  private rowOf(computer: string | null): SeenRow | null {
    return computer === null
      ? this.options.homeRow()
      : (this.options.computers.said(computer)?.row ?? null);
  }

  private tokenLeft(held: Standing): boolean {
    return held.row?.outcome.ok === false && held.row.outcome.check === "token-remains";
  }

  private tryComputer(computer: string | null, forCard = false): Promise<void> {
    const held = this.standingOf(computer);
    if (held.running) return held.running;
    const run = this.run(computer, held, forCard).finally(() => {
      delete held.running;
    });
    held.running = run;
    return run;
  }

  private async run(computer: string | null, held: Standing, forCard: boolean): Promise<void> {
    const { computers } = this.options;
    let row: SeenRow | null;
    if (computer === null) row = this.options.homeRow();
    else {
      const said = computers.said(computer);
      if (!said || !computers.takes(computer)) return;
      if (!said.githubCli && said.row) {
        // i18n-exempt: fork-only English, shown in Settings and written to logs
        this.fail(computer, held, "gh-missing", "GitHub CLI is not installed on this computer");
        return;
      }
      row = said.row;
    }
    // A sign-in already through GitHub CLI is proved again only once its last pass is old, so a computer's
    // frequent reports cost no GitHub reads; a failed try waits out its own delay.
    if (
      row?.way === "cli" &&
      held.row?.outcome.ok &&
      this.now() - held.row.at < GITHUB_CLI_RECHECK_MS
    )
      return;
    if (!row && !forCard) return;
    const request: GitHubCliProofRequest = {
      host: GITHUB_COM,
      login: row?.login ?? null,
      repos: this.options.repos(computer),
    };
    let answer: GitHubCliProofResult;
    try {
      if (computer === null) answer = await switchToGitHubCli(this.options.home, request);
      else if (!computers.inReach(computer)) {
        // i18n-exempt: fork-only English, shown in Settings and written to logs
        this.fail(computer, held, "gh-unreachable", "this computer is out of reach");
        return;
      } else {
        const parsed = githubCliProofResultSchema.safeParse(await computers.ask(computer, request));
        if (!parsed.success) {
          // i18n-exempt: fork-only English, shown in Settings and written to logs
          this.fail(computer, held, "gh-unreachable", "this computer answered in an unknown shape");
          return;
        }
        answer = parsed.data;
      }
    } catch (caught) {
      this.fail(
        computer,
        held,
        "gh-unreachable",
        // i18n-exempt: fork-only English, shown in Settings and written to logs
        caught instanceof Error ? caught.message.slice(0, 200) : "the try did not finish",
      );
      return;
    }
    if (answer.ok) {
      held.failures = 0;
      delete held.cardWaiting;
      if (held.timer) clearTimeout(held.timer);
      delete held.timer;
      held.row = {
        computer,
        host: GITHUB_COM,
        at: this.now(),
        outcome: { ok: true, login: answer.login, repo: answer.repo },
      };
      this.log(
        // i18n-exempt: fork-only English, shown in Settings and written to logs
        `${computer ?? "home"}: GitHub CLI passed${answer.switched ? " and the sign-in was replaced" : ""}`,
      );
      return;
    }
    this.fail(computer, held, answer.check, answer.detail, answer.login);
  }

  private fail(
    computer: string | null,
    held: Standing,
    check: GitHubCliCheck,
    detail: string,
    login?: string,
  ): void {
    held.failures += 1;
    const wait = githubCliRetryAfter(held.failures);
    const at = this.now();
    held.row = {
      computer,
      host: GITHUB_COM,
      at,
      outcome: {
        ok: false,
        check,
        detail,
        ...(login ? { login } : {}),
        nextAt: at + wait,
      },
    };
    this.log(
      `${computer ?? "home"}: the present sign-in stays (${check}: ${detail}); trying again in ${Math.round(wait / 60_000)} min`,
    );
    if (held.timer) clearTimeout(held.timer);
    held.timer = (this.options.setTimer ?? ((run, ms) => setTimeout(run, ms)))(() => {
      delete held.timer;
      if (this.stopped || !this.options.enabled()) return;
      void this.tryComputer(computer, held.cardWaiting);
    }, wait);
    held.timer.unref?.();
  }
}
