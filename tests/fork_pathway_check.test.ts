import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkScripts } from "../scripts/check-changed.ts";
import { readUpstream } from "../scripts/fork_name_check.ts";
import {
  changeBranch,
  FORK_HOOK_BUDGET,
  listForkLines,
  OPEN_WORK,
  openWorkLine,
  pathwayLines,
  pathwayProblems,
  readChange,
} from "../scripts/fork_pathway_check.ts";
import {
  UPSTREAM_CODE_FILES,
  UPSTREAM_SYNC,
  upstreamFilesText,
} from "../scripts/upstream-files.ts";
import { scratchDir } from "./helpers/scratchDirs.ts";

/**
 * The fork pathway check (scripts/fork_pathway_check.ts). The captain's rule for this fork:
 * "never split or restructure an upstream file", and "Keep the fork's change to an upstream
 * file as small as possible; if that change gets big, put the bulk in a file of the fork's own
 * and leave a small hook in upstream's file". The check's plan set the budget the captain
 * picked, 10 fork lines, and its ask: a change that grows an upstream file's fork lines past it
 * is refused, a file already over it passes until a change adds to it, a file upstream has is
 * never deleted or renamed, and an upstream merge is listed, never refused.
 *
 * Each case drives real git in a scratch fork of a scratch upstream. Its paths are made up, so
 * the test chooser, which counts every path a test writes out as a file it reads, ties this
 * file to no real one.
 */
const ROUTER = "src/core/gadgetRouter.ts";
const HOOKS = "src/core/gadgetHooks.ts";
const TYPES = "src/core/gadgetTypes.ts";
const GENERATED = "src/core/gadget.generated.ts";
const VENDORED = "vendor/gadget/lib.ts";
const PAGE = "docs/gadget.md";
const FORK_OWN = "src/core/fork_gadgetPanel.ts";

/** `count` lines of code, each its own. */
const code = (name: string, count: number, from = 0): string =>
  Array.from(
    { length: count },
    (_, at) => `export const ${name}${from + at} = ${from + at};\n`,
  ).join("");

const UPSTREAM_FILES: Readonly<Record<string, string>> = {
  [ROUTER]: code("route", 40),
  [HOOKS]: code("hook", 20),
  [TYPES]: code("type", 6),
  [GENERATED]: code("generated", 3),
  [VENDORED]: code("vendored", 3),
  [PAGE]: "# Gadget\n\nA page.\n",
};
const upstreamText = (file: string): string => UPSTREAM_FILES[file] ?? "";
/** The fork's main already carries this many fork lines in `HOOKS`, over the budget. */
const HEAVY = 30;

function repository(dir: string) {
  mkdirSync(dir, { recursive: true });
  const git = (...args: string[]) =>
    execFileSync("git", args, {
      cwd: dir,
      // The commits stage a whole scratch repository, which a bare-add guard on a machine's search path refuses without the variable.
      env: { ...process.env, GIT_ALLOW_BARE_ADD: "1" },
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  const write = (file: string, text: string) => {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), text);
  };
  const read = (file: string) => readFileSync(join(dir, file), "utf8");
  const commit = (message: string) => {
    git("add", "--all");
    git("commit", "-q", "-m", message);
    return git("rev-parse", "HEAD");
  };
  git("init", "-q", "-b", "main");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.com");
  return { dir, git, write, read, commit };
}

/**
 * A scratch upstream with two commits, and a fork whose main carries the first: its record of
 * that commit, its list of upstream's code files, one file of its own and `HEAVY` fork lines in
 * `HOOKS`. `holds` false leaves upstream's commits out of the fork's clone, as a checkout of a
 * fork that squash-merges upstream is.
 */
function world({ holds = true }: { holds?: boolean } = {}) {
  const root = scratchDir("fork-pathway-check-test-");
  const upstream = repository(join(root, "upstream"));
  upstream.git("config", "uploadpack.allowAnySHA1InWant", "true");
  upstream.git("config", "uploadpack.allowFilter", "true");
  for (const [file, text] of Object.entries(UPSTREAM_FILES)) upstream.write(file, text);
  const first = upstream.commit("upstream");
  // Upstream's next commit rewrites two lines of each of two files, deletes one file and adds one.
  const next: Readonly<Record<string, string>> = {
    [ROUTER]: upstreamText(ROUTER)
      .replace("route3 = 3", "route3 = 33")
      .replace("route4 = 4", "route4 = 44"),
    [HOOKS]: upstreamText(HOOKS)
      .replace("hook0 = 0", "hook0 = 100")
      .replace("hook1 = 1", "hook1 = 101"),
  };
  for (const [file, text] of Object.entries(next)) upstream.write(file, text);
  rmSync(join(upstream.dir, TYPES));
  upstream.write("src/core/gadgetNew.ts", code("fresh", 4));
  const second = upstream.commit("upstream moves on");

  const fork = repository(join(root, "fork"));
  if (holds) {
    fork.git("fetch", "-q", upstream.dir, "main");
    fork.git("checkout", "-q", "-B", "main", first);
  } else for (const [file, text] of Object.entries(UPSTREAM_FILES)) fork.write(file, text);
  const carry = (commit: string, files: Iterable<string>) => {
    fork.write(
      UPSTREAM_SYNC,
      `# Upstream commit the fork carries\n\nUpstream commit: \`${commit}\`\n`,
    );
    // Every file, so the check's own reading of what is code is what leaves the others out.
    fork.write(UPSTREAM_CODE_FILES, upstreamFilesText(commit, files));
  };
  carry(first, Object.keys(UPSTREAM_FILES));
  fork.write(FORK_OWN, code("panel", 5));
  fork.write(HOOKS, upstreamText(HOOKS) + code("forkHook", HEAVY));
  const base = fork.commit("the fork's main");
  fork.git("checkout", "-q", "-b", "work");
  const remote = `file://${upstream.dir}`;
  const check = (from = remote, branch = "work") => {
    const reading = readChange(fork.dir, base, { remote: from, branch });
    return { reading, problems: pathwayProblems(reading), lines: pathwayLines(reading) };
  };
  return { upstream, fork, base, first, second, next, remote, carry, check };
}

const PASSED = (touched: number) => [
  `fork_pathway_check: ${touched} upstream code file(s) changed, none grown past the budget of 10 fork lines, and no upstream file deleted or moved`,
];

describe("a change to an upstream code file", () => {
  it("holds the budget the captain picked, 10 fork lines", () => {
    expect(FORK_HOOK_BUDGET).toBe(10);
  });

  it("is refused once the fork's lines pass the budget, naming both counts, the budget and the fork_ file that takes the bulk", () => {
    const { fork, check } = world();
    fork.write(ROUTER, upstreamText(ROUTER) + code("forkRoute", 11));
    fork.commit("feat: a route");
    expect(check().problems).toEqual([
      `${ROUTER}: 11 fork lines (added or removed against upstream's copy), 11 more than the 0 at the change's base, and over the budget of 10. Move what the change adds into a fork_ file, such as src/core/fork_gadgetRouter.ts, and call it from one line here; new types go there too (a field on one of upstream's interfaces by module augmentation), and upstream's own lines and comments stay as they are.`,
    ]);
    expect(check().lines).toEqual([]);
  });

  it("passes while the fork's change stays a small hook, at the budget or under it", () => {
    const { fork, check } = world();
    fork.write(ROUTER, upstreamText(ROUTER) + code("forkRoute", 10));
    fork.commit("feat: a hook");
    expect(check()).toMatchObject({ problems: [], lines: PASSED(1) });
  });

  it("counts a rewritten upstream line as one removed and one added, so rewording upstream's lines is no small hook", () => {
    const { fork, check } = world();
    fork.write(ROUTER, upstreamText(ROUTER).replaceAll(/route([0-5]) = /g, "route$1 = 9"));
    fork.commit("refactor: reword six of upstream's lines");
    expect(check().reading.grown).toEqual([{ path: ROUTER, lines: 12, atBase: 0 }]);
  });

  it("counts edits not committed yet", () => {
    const { fork, check } = world();
    fork.write(ROUTER, upstreamText(ROUTER) + code("forkRoute", 11));
    expect(check().reading.grown).toEqual([{ path: ROUTER, lines: 11, atBase: 0 }]);
  });

  it("counts a file git does not track yet against upstream's copy, never as a deleted file", () => {
    const { fork } = world();
    // The fork's main had dropped this upstream file, so its 6 lines count as removed at the base.
    fork.git("rm", "-q", TYPES);
    const base = fork.commit("the fork's main, without the file");
    fork.write(TYPES, upstreamText(TYPES));
    expect(readChange(fork.dir, base)).toMatchObject({ touched: 1, grown: [] });
    fork.write(TYPES, upstreamText(TYPES) + code("forkType", 11));
    expect(readChange(fork.dir, base).grown).toEqual([{ path: TYPES, lines: 11, atBase: 6 }]);
  });
});

describe("an upstream file already over the budget", () => {
  it("passes while a change leaves its fork lines the same or fewer, so it blocks no work until a change adds to it", () => {
    const { fork, check } = world();
    fork.write(FORK_OWN, code("panel", 60));
    expect(check()).toMatchObject({ problems: [], lines: PASSED(0) });
    // One fork line replaced by another leaves the count where it was.
    fork.write(HOOKS, fork.read(HOOKS).replace("forkHook0 = 0", "forkHook0 = 1000"));
    expect(check()).toMatchObject({ problems: [], lines: PASSED(1) });
    fork.write(HOOKS, upstreamText(HOOKS) + code("forkHook", HEAVY - 5));
    fork.commit("refactor: move five lines out");
    expect(check()).toMatchObject({ problems: [], lines: PASSED(1) });
  });

  it("is refused once a change adds to it", () => {
    const { fork, check } = world();
    fork.write(HOOKS, upstreamText(HOOKS) + code("forkHook", HEAVY + 1));
    fork.commit("feat: one more line");
    expect(check().problems).toEqual([
      expect.stringContaining(
        `${HOOKS}: 31 fork lines (added or removed against upstream's copy), 1 more than the 30 at the change's base, and over the budget of 10. Move what the change adds into a fork_ file, such as src/core/fork_gadgetHooks.ts`,
      ),
    ]);
  });
});

describe("a file upstream has", () => {
  it("is never renamed or deleted: the refusal names the file and where the fork's code goes", () => {
    const { fork, check } = world();
    fork.git("mv", ROUTER, "src/core/gadgetRouterMoved.ts");
    fork.git("rm", "-q", PAGE);
    fork.commit("refactor: restructure upstream's files");
    expect(check().problems).toEqual([
      `${PAGE}: upstream has this file and the change deletes it. Leave it where upstream put it; the fork's own code goes in a fork_ file, such as docs/fork_gadget.md.`,
      `${ROUTER}: upstream has this file and the change moves it to src/core/gadgetRouterMoved.ts. Leave it where upstream put it; the fork's own code goes in a fork_ file, such as src/core/fork_gadgetRouter.ts.`,
    ]);
  });

  it("is never split: the lines a change moves out of it count as fork lines", () => {
    const { fork, check } = world();
    fork.write(ROUTER, code("route", 28));
    fork.write("src/core/fork_gadgetRouterParts.ts", code("route", 12, 28));
    fork.commit("refactor: split the router");
    expect(check().reading.grown).toEqual([{ path: ROUTER, lines: 12, atBase: 0 }]);
  });

  it("leaves the fork's own files out, and upstream's generated, vendored and other files that are not code", () => {
    const { fork, check } = world();
    for (const file of [GENERATED, VENDORED, PAGE])
      fork.write(file, upstreamText(file) + code("forkLine", 40));
    fork.write(FORK_OWN, code("panel", 80));
    fork.commit("feat: lines no budget counts");
    expect(check()).toMatchObject({ problems: [], lines: PASSED(0) });
    fork.git("mv", FORK_OWN, "src/core/fork_gadgetBoard.ts");
    expect(check()).toMatchObject({ problems: [], lines: PASSED(0) });
  });
});

describe("an upstream merge", () => {
  it("is listed and never refused, each side counted against the upstream commit it carries", () => {
    const { fork, check, carry, first, second, next } = world();
    carry(second, [
      ...Object.keys(UPSTREAM_FILES).filter((file) => file !== TYPES),
      "src/core/gadgetNew.ts",
    ]);
    fork.write("src/core/gadgetNew.ts", code("fresh", 4));
    // Upstream's new lines with the fork's own beside them: 12 fork lines where the base had none.
    fork.write(ROUTER, next[ROUTER] + code("forkRoute", 12));
    // The fork's 30 lines over upstream's new copy: 30 against each side's own commit, so no growth.
    fork.write(HOOKS, next[HOOKS] + code("forkHook", HEAVY));
    // Upstream deleted this one itself, and still has the page the merge drops.
    fork.git("rm", "-q", TYPES);
    fork.git("rm", "-q", PAGE);
    fork.commit("chore: merge upstream");
    expect(check()).toMatchObject({
      problems: [],
      lines: [
        `fork_pathway_check: the change moves the upstream commit the fork carries from ${first.slice(0, 10)} to ${second.slice(0, 10)}, so it is an upstream merge: what grew is listed and nothing is refused`,
        "fork_pathway_check: 1 of the 3 upstream code file(s) it touches carry more fork lines than the budget of 10 and than at the base",
        `  ${ROUTER}: 12 fork lines, 0 at the base`,
        `fork_pathway_check: it deletes or moves 1 file(s) upstream still has: ${PAGE}`,
      ],
    });
  });
});

describe("a change on a branch that was open when the check began", () => {
  /** The fork's main with the list of open work, naming these branches. */
  const withOpenWork = (fork: ReturnType<typeof world>["fork"], branches: readonly string[]) => {
    fork.git("checkout", "-q", "main");
    fork.write(
      OPEN_WORK,
      `# The work open when the check began.\n${branches.map(openWorkLine).join("\n")}\n`,
    );
    const base = fork.commit("the fork's main, with the list of open work");
    fork.git("checkout", "-q", "-B", "work", "main");
    return base;
  };

  it("is listed and never refused, so the rule blocks no work that began before it; any other branch is refused the same change", () => {
    const { fork } = world();
    const base = withOpenWork(fork, ["inf/an-open-change-0a1b", "work"]);
    fork.write(HOOKS, upstreamText(HOOKS) + code("forkHook", HEAVY + 4));
    fork.git("rm", "-q", PAGE);
    fork.commit("feat: work that began before the check");
    const open = readChange(fork.dir, base, { branch: changeBranch(fork.dir, {}) });
    expect(pathwayProblems(open)).toEqual([]);
    expect(pathwayLines(open)).toEqual([
      "fork_pathway_check: the branch work was open when the check began, so what its change grew is listed and nothing is refused",
      "fork_pathway_check: 1 of the 1 upstream code file(s) it touches carry more fork lines than the budget of 10 and than at the base",
      `  ${HOOKS}: 34 fork lines, 30 at the base`,
      `fork_pathway_check: it deletes or moves 1 file(s) upstream still has: ${PAGE}`,
    ]);
    const later = readChange(fork.dir, base, { branch: "inf/a-later-change-2c3d" });
    expect(pathwayProblems(later).map((problem) => problem.split(":")[0])).toEqual([HOOKS, PAGE]);
  });

  it("reads a pull request's own branch where GitHub checks its merge commit out on no branch", () => {
    const { fork } = world();
    expect(changeBranch(fork.dir, {})).toBe("work");
    fork.git("checkout", "-q", "--detach");
    expect(changeBranch(fork.dir, {})).toBe("");
    expect(changeBranch(fork.dir, { GITHUB_HEAD_REF: "inf/an-open-change-0a1b" })).toBe(
      "inf/an-open-change-0a1b",
    );
  });

  it("may not join the list later: a change that adds a line to it is refused", () => {
    const { fork } = world();
    const base = withOpenWork(fork, ["inf/an-open-change-0a1b"]);
    fork.write(OPEN_WORK, `${fork.read(OPEN_WORK)}${openWorkLine("work")}\n`);
    fork.write(HOOKS, upstreamText(HOOKS) + code("forkHook", HEAVY + 4));
    expect(pathwayProblems(readChange(fork.dir, base, { branch: "work" }))).toEqual([
      `${OPEN_WORK}: the change adds 1 line(s). The list names the work open when the check began and only shrinks; a new change keeps its fork lines within the budget instead.`,
    ]);
    // A line that leaves the list, as its branch merges or closes, is no addition.
    fork.write(OPEN_WORK, "# The work open when the check began.\n");
    fork.write(HOOKS, upstreamText(HOOKS) + code("forkHook", HEAVY));
    expect(pathwayProblems(readChange(fork.dir, base, { branch: "work" }))).toEqual([]);
  });

  it("is named by the project's own list as the first 16 characters of its name's SHA-256, each line once and in order", () => {
    const lines = readFileSync(new URL(`../${OPEN_WORK}`, import.meta.url), "utf8")
      .split("\n")
      .filter((line) => line !== "" && !line.startsWith("#"));
    expect(openWorkLine("inf/an-open-change-0a1b")).toBe("f1b22ca3cc8c9ad4");
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) expect(line).toMatch(/^[0-9a-f]{16}$/);
    expect(lines).toEqual([...new Set(lines)].sort());
  });
});

describe("a clone that lacks upstream's commit", () => {
  it("counts through a throwaway repository, and leaves the clone whole, unshallow and without the commit", () => {
    const { fork, check, first } = world({ holds: false });
    const config = fork.read(".git/config");
    fork.write(ROUTER, upstreamText(ROUTER) + code("forkRoute", 11));
    // The clone never held upstream's copy of this file, whose fork lines were there from its first commit.
    fork.write(HOOKS, upstreamText(HOOKS) + code("forkHook", HEAVY + 1));
    fork.commit("feat: a route");
    expect(check().reading.grown).toEqual([
      { path: HOOKS, lines: 31, atBase: 30 },
      { path: ROUTER, lines: 11, atBase: 0 },
    ]);
    expect(fork.read(".git/config")).toBe(config);
    expect(fork.git("rev-parse", "--is-shallow-repository")).toBe("false");
    expect(() => fork.git("cat-file", "-e", first)).toThrow();
  });

  it("takes the contents of only the files it is asked for", () => {
    const { fork, second, remote } = world({ holds: false });
    // The fork has seen neither file as upstream's second commit has it.
    const held = readUpstream(
      second,
      ({ git, tree, contents }) => {
        const has = (file: string) => {
          try {
            git(["cat-file", "-e", tree.get(file) ?? ""]);
            return true;
          } catch {
            return false;
          }
        };
        const before = [has(ROUTER), has(HOOKS)];
        contents([ROUTER]);
        return { before, after: [has(ROUTER), has(HOOKS)] };
      },
      { root: fork.dir, remote },
    );
    expect(held).toEqual({ before: [false, false], after: [true, false] });
  });

  it("fails saying upstream could not be read, and guesses at no count", () => {
    const { fork, check } = world({ holds: false });
    const nowhere = `file://${join(fork.dir, "no-such-upstream")}`;
    // A change that touches none of upstream's files never reads upstream.
    fork.write(FORK_OWN, code("panel", 60));
    expect(check(nowhere)).toMatchObject({ problems: [], lines: PASSED(0) });
    fork.write(ROUTER, upstreamText(ROUTER) + code("forkRoute", 2));
    const { reading, problems, lines } = check(nowhere);
    expect(reading.unread).toEqual(expect.any(String));
    expect(problems).toEqual([
      expect.stringMatching(
        /^fork_pathway_check: could not read upstream's commit [0-9a-f]{10} \(.+\), so the fork's lines in upstream's files were not counted\. Run the check again once upstream answers, or fetch that commit into this clone\.$/,
      ),
    ]);
    expect(lines).toEqual([]);
  });
});

describe("the list", () => {
  it("names each upstream code file that carries fork lines, heaviest first, of the code files upstream has", () => {
    const { fork } = world();
    fork.write(ROUTER, upstreamText(ROUTER) + code("forkRoute", 3));
    fork.write(PAGE, `${upstreamText(PAGE)}More.\n`);
    expect(listForkLines(fork.dir)).toEqual({
      files: [
        [HOOKS, HEAVY],
        [ROUTER, 3],
      ],
      of: 3,
    });
  });
});

describe("the branch check", () => {
  it("is one of the scripts pnpm check:changed runs, from pnpm check", () => {
    const scripts = JSON.parse(
      readFileSync(new URL("../package.json", import.meta.url), "utf8"),
    ).scripts;
    expect(checkScripts(scripts.check).map(([script]) => script)).toContain(
      "scripts/fork_pathway_check.ts",
    );
  });
});
