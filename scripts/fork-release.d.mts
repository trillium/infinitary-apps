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
