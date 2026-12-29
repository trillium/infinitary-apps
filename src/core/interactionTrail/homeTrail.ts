import { clip, type TrailControlled, type TrailId } from "@shared/interactionTrail";
import { type TrailSelf, trailEnvOf } from "./env";
import { TrailLog } from "./trailLog";

/**
 * The home's half of the interaction trail (docs/interaction-trail.md): a
 * request that arrives naming the press that started it is kept when it
 * arrives and again when it is answered, under that press's id, in
 * `AppPaths.homeTrailLogPath`. Its one writer is the home's connection.
 */
export class HomeTrail {
  private readonly log: TrailLog;
  private readonly controlled: TrailControlled;

  constructor(
    path: string,
    private readonly self: TrailSelf,
    contract: string,
    platform: string,
    private readonly now: () => number = Date.now,
  ) {
    this.log = new TrailLog(path);
    // The home is the first mate the press controls: its own version is the controlled one.
    this.controlled = { app: self.app, contract, platform };
  }

  asked(id: TrailId, channel: string): void {
    this.log.write({
      kind: "handler",
      id,
      at: this.now(),
      via: "call",
      action: channel,
      side: "home",
      env: trailEnvOf(this.self, this.controlled),
    });
  }

  answered(
    id: TrailId,
    channel: string,
    outcome: { ok: true } | { ok: false; error: string },
  ): void {
    this.log.write({
      kind: "outcome",
      id,
      at: this.now(),
      result: outcome.ok ? "success" : "error",
      // i18n-exempt: a trail record's words, read in the exported file, never shown in the window
      message: clip(outcome.ok ? `${channel} answered` : `${channel}: ${outcome.error}`),
      calls: 1,
      side: "home",
      env: trailEnvOf(this.self, this.controlled),
    });
  }
}
