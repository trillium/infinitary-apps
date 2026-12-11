import { type TrailSelf, trailBuildOf, trailSystemOf } from "@core/interactionTrail/env";
import { hostPlatform } from "@core/platform";
import { app } from "electron";
import { ownBuildIdentity } from "../buildIdentity";

/**
 * What this copy stamps on every interaction trail record it writes
 * (docs/interaction-trail.md): its version, the build it runs, and its
 * system, read once.
 */
export function ownTrailSelf(): TrailSelf {
  return {
    app: app.getVersion(),
    build: trailBuildOf(ownBuildIdentity()),
    os: trailSystemOf(hostPlatform()),
  };
}
