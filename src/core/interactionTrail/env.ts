import type { BuildIdentity } from "@shared/buildIdentity";
import type { TrailControlled, TrailEnv } from "@shared/interactionTrail";
import { systemVersion } from "../feedback/feedbackHost";

/** What a copy says of itself on every trail record it writes. */
export type TrailSelf = { app: string; build: string; os: string };

/** A build as a trail record names it: a release's commit, or `source` with its commit when known. */
export function trailBuildOf(build: BuildIdentity): string {
  // i18n-exempt: a trail record's words, read in the exported file, never shown in the window
  if (build.source) return build.commit ? `source ${build.commit}` : "source";
  return build.commit ?? "unknown";
}

/** This computer's system as a trail record names it, such as `darwin 26.1 arm64`. */
export function trailSystemOf(platform: string, arch: string = process.arch): string {
  return `${platform} ${systemVersion(platform)} ${arch}`;
}

export function trailEnvOf(self: TrailSelf, controlled: TrailControlled): TrailEnv {
  return { app: self.app, build: self.build, os: self.os, controlled };
}
