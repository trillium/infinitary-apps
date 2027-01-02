import { windowSlowCalls } from "@core/fork_slowCallLog";
import type { RendererSourceOptions } from "../security/rendererSource";
import { followInvokes, handleInvoke } from "./registry";
import type { AppTrail } from "./trail";

/**
 * What a window tells this computer's logs: its half of the interaction trail
 * (docs/interaction-trail.md), which also follows every request registered
 * after this, and what its own functions took (docs/fork_slow-calls.md).
 */
export function handleWindowLogs(
  trail: AppTrail,
  dataDir: string,
  rendererSource: RendererSourceOptions,
): void {
  followInvokes(trail);
  handleInvoke("inf:trail:note", rendererSource, (event, note) => {
    trail.note(event.sender.id, note);
    return { ok: true as const };
  });
  const slowCalls = windowSlowCalls(dataDir);
  handleInvoke("inf:window:slow-calls", rendererSource, (_event, report) => {
    slowCalls(report);
    return { ok: true as const };
  });
}
