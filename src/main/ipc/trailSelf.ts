import { hostname } from "node:os";
import { buildIdentityOf } from "@core/helper/sourceBuild";
import { type TrailSelf, trailBuildOf, trailSystemOf } from "@core/interactionTrail/env";
import { hostPlatform } from "@core/platform";
import { readSelfSourceIdentity } from "@core/selfSource/resolve";
import { app } from "electron";

/**
 * What this copy stamps on every interaction trail record it writes
 * (docs/interaction-trail.md): its version, the build it runs, and its
 * system, read once.
 */
export function ownTrailSelf(): TrailSelf {
  const packaged = app.isPackaged;
  const build = buildIdentityOf({
    packaged,
    appDir: app.getAppPath(),
    releaseCommit: packaged
      ? readSelfSourceIdentity({
          isPackaged: true,
          resourcesPath: process.resourcesPath,
          appPath: app.getAppPath(),
          version: app.getVersion(),
          computer: hostname(),
        }).commit
      : null,
  });
  return { app: app.getVersion(), build: trailBuildOf(build), os: trailSystemOf(hostPlatform()) };
}
