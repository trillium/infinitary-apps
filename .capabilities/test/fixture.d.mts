// The types of fixture.mjs, for the TypeScript tests that build on the same scratch ledger.

/** The process's environment with a fixed author and committer. */
export const env: NodeJS.ProcessEnv;

/** An entry's text whose Commits line reads `commits`. */
export function entry(commits: string): string;

export function ledgerRepo(): {
  repo: string;
  git: (...args: string[]) => string;
  put: (path: string, text: string) => void;
  read: (path: string) => string;
  /** Commits these files, a ledger entry given as its Commits wording, and returns the commit's nine characters. */
  land: (subject: string, files: Record<string, string>, entries?: Record<string, string>) => string;
};
