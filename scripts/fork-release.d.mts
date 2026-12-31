/** GitHub's create-release request for a fork build. */
export interface ForkReleaseRequest {
  tag_name: string;
  target_commitish: string;
  name: string;
  body: string;
  prerelease: boolean;
}
/** The create-release request for the bundle at `app`, or the reasons it gets none. */
export function forkRelease(
  app: string,
  options?: { stage?: string },
): { problems: []; request: ForkReleaseRequest } | { problems: string[]; request?: undefined };

/** The project's release stage name from the home's project map, or undefined when none can be read. */
export function readReleaseStage(options?: { db?: string; project?: string }): Promise<string | undefined>;
