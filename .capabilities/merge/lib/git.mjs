import { spawnSync } from "node:child_process";

/**
 * Runs git (or any program) and returns its output. A nonzero exit is returned, not thrown,
 * because a merge that stops on conflicts exits nonzero by design.
 */
export function run(program, args, { cwd, input, env } = {}) {
  const r = spawnSync(program, args, {
    cwd,
    input,
    env: env ? { ...process.env, ...env } : process.env,
    encoding: "utf8",
    maxBuffer: 1024 * 1024 * 1024,
  });
  if (r.error) throw r.error;
  return { status: r.status ?? 1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

export function makeGit(cwd) {
  const git = (args, options = {}) => run("git", args, { cwd, ...options });
  /** stdout of a git call that must succeed. */
  git.out = (args, options) => {
    const r = git(args, options);
    if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr.trim()}`);
    return r.stdout;
  };
  /** A file's text at a revision or index stage (":2"), or null when it does not exist there. */
  git.show = (spec) => {
    const r = git(["show", spec]);
    return r.status === 0 ? r.stdout : null;
  };
  git.lines = (args) =>
    git
      .out(args)
      .split("\n")
      .filter((l) => l.length > 0);
  git.cwd = cwd;
  return git;
}
