import * as m from "@shared/i18n/messages.generated";
import { comesFromOpenCode, type PendingEvents, pending } from "../antigravity/placedContract";
import { contractChange, listsChange } from "../connection/contractChanges";

/**
 * Work computers offer OpenCode's free models and answer its conversation
 * orders only when both sides list this change. An older side never sees
 * the `opencode` backend member.
 */
export const OPENCODE_FREE_MODELS_CHANGE = contractChange("opencode-free-models");

/** Whether the first mate's computer lists `OPENCODE_FREE_MODELS_CHANGE` among its changes. */
export function homeTakesOpenCode(changes: readonly string[] | null | undefined): boolean {
  return listsChange(changes, OPENCODE_FREE_MODELS_CHANGE);
}

/**
 * A work computer offers the free models that train on prompts
 * (`trainsOnPrompts`) only to a home that lists this change, since only such
 * a home keeps them to public MIT projects.
 */
export const OPENCODE_OPEN_SOURCE_MODELS_CHANGE = contractChange("opencode-open-source-models");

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
