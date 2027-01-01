import { FIRSTMATE_SESSION_ID } from "@shared/firstmateSession";
import {
  LOG_CONVERSATION_LIMIT_DEFAULT,
  LOG_CONVERSATION_LIMIT_MAX,
  type LogConversationAnswer,
} from "@shared/logLinks";
import type { ObserveService } from "../observe/observeService";

/**
 * The first mate's conversation for the log page: Observe's own detail read
 * (the same parsers and redaction, the system prompt replaced, tool output
 * cut, images and thinking dropped), cut to a page. Entries count from the
 * oldest, so `before` stays true while newer entries arrive.
 */
export async function readConversation(
  observe: Pick<ObserveService, "detail">,
  options: { before?: string | null; limit?: number },
): Promise<LogConversationAnswer> {
  const detail = await observe.detail(FIRSTMATE_SESSION_ID);
  // Usage rows say what a request cost; the page reads what was said and done.
  const turns = detail.turns.filter((turn) => turn.kind !== "usage");
  const limit = Math.min(
    Math.max(options.limit ?? LOG_CONVERSATION_LIMIT_DEFAULT, 1),
    LOG_CONVERSATION_LIMIT_MAX,
  );
  const asked = options.before ? Number(options.before) : turns.length;
  const end = Number.isInteger(asked) ? Math.min(Math.max(asked, 0), turns.length) : turns.length;
  const start = Math.max(0, end - limit);
  return {
    entries: turns.slice(start, end).map((turn, i) => ({
      n: start + i,
      id: turn.id,
      at: turn.at,
      kind: turn.kind,
      text: turn.text,
      ...(turn.toolName === undefined ? {} : { toolName: turn.toolName }),
      ...(turn.isError === undefined ? {} : { isError: turn.isError }),
    })),
    cursor: start > 0 ? String(start) : null,
    total: turns.length,
    live: detail.status === "streaming",
  };
}
