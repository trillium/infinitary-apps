import type { LiveVoiceView } from "@shared/liveVoice";
import { contractChange, listsChange } from "./contractChanges";
import { LIVE_VOICE_VIEWS } from "./liveVoiceSourcesCompatibility";

/** A live voice on the first mate's own computer (`live-voice-local.md`). */
export const LIVE_VOICE_LOCAL_CHANGE = contractChange("live-voice-local");

/**
 * The Live voice list as a view without the change reads it: no local model,
 * approval or check, and a local pick shown as none.
 */
export function liveVoiceLocalFor(
  channel: string,
  value: unknown,
  changes: readonly string[] | null | undefined,
): unknown {
  if (
    !LIVE_VOICE_VIEWS.has(channel) ||
    listsChange(changes, LIVE_VOICE_LOCAL_CHANGE) ||
    !value ||
    typeof value !== "object"
  )
    return value;
  const { check, tried, ...view } = value as LiveVoiceView;
  const { local: _local, ...approvals } = view.approvals;
  return {
    ...view,
    ...(view.pick?.source === "local" ? { pick: null, state: "none" } : {}),
    models: view.models.filter((model) => model.source !== "local"),
    approvals,
    ...(check && tried?.source !== "local" ? { check, ...(tried ? { tried } : {}) } : {}),
  };
}
