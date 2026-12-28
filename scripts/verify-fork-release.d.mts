/** The reasons a version is not a fork's; none when it is. */
export function forkVersionProblems(version: string): string[];
/** The reasons a packaged app is not this fork's build of `source` at `version`. */
export function forkArtifactProblems(input: {
  version: string;
  source: string;
  main?: string;
  packaged: { version?: string } | null;
  selfMap: { commit?: string } | null;
  contains: (main: string, source: string) => boolean;
}): string[];
export function run(argv: string[]): string[];
