import { hostname } from "node:os";
import { buildIdentityOf } from "@core/helper/sourceBuild";
import { readSelfSourceIdentity } from "@core/selfSource/resolve";
import type { BuildIdentity } from "@shared/buildIdentity";
import { app } from "electron";

/**
 * Which build this copy runs: an installed release's commit from its
 * self-source identity, or a run from source's own build file. Its hello
 * tells its home (docs/devices.md, "Matching the home's build") and its
 * interaction trail stamps it (docs/interaction-trail.md), from this one read.
 */
export function ownBuildIdentity(): BuildIdentity {
  return buildIdentityOf({
    packaged: app.isPackaged,
    appDir: app.getAppPath(),
    releaseCommit: app.isPackaged
      ? readSelfSourceIdentity({
          isPackaged: true,
          resourcesPath: process.resourcesPath,
          appPath: app.getAppPath(),
          version: app.getVersion(),
          computer: hostname(),
        }).commit
      : null,
  });
}
