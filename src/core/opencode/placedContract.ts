import * as m from "@shared/i18n/messages.generated";
import type { PlacedEventRecord } from "@shared/work";
import { contractChange } from "../connection/contractChanges";

/**
 * Work computers offer OpenCode's free models and answer its conversation
 * orders only when both sides list this change. An older side never sees
 * the `opencode` backend member.
 */
export const OPENCODE_FREE_MODELS_CHANGE = contractChange("opencode-free-models");

type PendingEvents = {
  state: { kept: number };
  through: number;
  outbox: readonly PlacedEventRecord[];
};

function pending({ outbox, through, state }: PendingEvents): PlacedEventRecord[] {
  return outbox.filter((record) => record.seq > Math.max(through, state.kept));
}

function comesFromOpenCode({ event }: PlacedEventRecord): boolean {
  return event.type === "turn_ended" && event.state?.backend === "opencode";
}

/** A save waits while an OpenCode turn is still running or its end is unsent. */
export function checkOpenCodeSave(
  held: Iterable<
    PendingEvents & { backend: string | null; state: { running?: unknown }; removed: boolean }
  >,
): void {
  for (const each of held) {
    if (each.removed) continue;
    if (
      (each.backend === "opencode" && each.state.running) ||
      pending(each).some(comesFromOpenCode)
    ) {
      throw new Error(m.commandHomeUpdate());
    }
  }
}
