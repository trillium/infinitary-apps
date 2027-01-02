import { FIRSTMATE_SESSION_ID } from "@shared/firstmateSession";
import type { ObserveSessionDetail, ObserveTurn } from "@shared/observe";
import { z } from "zod";
import { OBSERVE_DISABLED_MESSAGE } from "../observe/gate";
import type { ConnectorHost } from "./connectorTools";

/**
 * The `first_mate_status` tool (docs/connector.md, "The first mate's
 * status"): one read-only answer for the questions a program otherwise asks
 * by opening the first mate's database and `run.log` through a shell. It
 * reads Observe's detail of the first mate and nothing else.
 */

// i18n-exempt: read by the connected program, never shown to a person
export const STATUS_DESCRIPTION = [
  "Reads the first mate's state in one call: whether it is working or idle, its model, how large its conversation is now, how often its context was compacted, and its last error.",
  'Takes no arguments: {}. Answers {"state": "idle", "model": "...", "context_tokens": 123456, "compactions": 3, "last_compaction_at": "...", "last_error": {"at": "...", "text": "...", "since": "later turns went on" | "newest thing the first mate did"} or null}.',
  "context_tokens is what the newest model request carried in: input plus cache reads and writes. A field the record does not hold answers null.",
  "Ask this before reading Infinitary's database or logs through a shell; it reads nothing the window's Observe does not show.",
].join(" ");

// i18n-exempt: read by the connected program, never shown to a person
export const STATUS_WORDS = {
  off: "Letting programs read the first mate's status is off in Settings, Integrations, Connected services: Let programs read the first mate's status. Only the person turns it on.",
  unavailable:
    "The first mate's record is not readable here: Observe is unavailable in this build.",
};

// i18n-exempt: a value the connected program reads, never shown to a person
const SESSION_NONE = "no session yet";
// i18n-exempt: a value the connected program reads, never shown to a person
const SINCE_LATER = "later turns went on";
// i18n-exempt: a value the connected program reads, never shown to a person
const SINCE_NEWEST = "newest thing the first mate did";

export type FirstMateStatus = {
  state: "working" | "idle" | typeof SESSION_NONE;
  model: string | null;
  context_tokens: number | null;
  compactions: number;
  last_compaction_at: string | null;
  last_error: {
    at: string | null;
    text: string;
    since: typeof SINCE_LATER | typeof SINCE_NEWEST;
  } | null;
};

const iso = (at: number): string | null => (at > 0 ? new Date(at).toISOString() : null);

/** What the newest model request carried in, which is the conversation's size now. */
function contextTokens(turns: readonly ObserveTurn[]): number | null {
  const newest = turns.findLast((turn) => turn.kind === "usage" && turn.usage);
  const usage = newest?.usage;
  if (!usage) return null;
  return (usage.input ?? 0) + (usage.cacheRead ?? 0) + (usage.cacheWrite ?? 0);
}

/** The first mate's status as the record reads it. */
export function statusOf(detail: ObserveSessionDetail): FirstMateStatus {
  const { turns } = detail;
  const compactions = turns.filter((turn) => turn.kind === "compaction");
  const lastCompaction = compactions.at(-1);
  const errorAt = turns.findLastIndex((turn) => turn.kind === "error" && turn.text.trim() !== "");
  const failed = errorAt < 0 ? undefined : turns[errorAt];
  return {
    state:
      detail.status === "streaming" ? "working" : detail.status === "none" ? SESSION_NONE : "idle",
    model: detail.model,
    context_tokens: contextTokens(turns),
    compactions: compactions.length,
    last_compaction_at: lastCompaction ? iso(lastCompaction.at) : null,
    last_error: failed
      ? {
          at: iso(failed.at),
          text: failed.text,
          since: turns
            .slice(errorAt + 1)
            .some((turn) => turn.kind === "assistant" || turn.kind === "tool")
            ? SINCE_LATER
            : SINCE_NEWEST,
        }
      : null,
  };
}

/** The tool as the connector serves it, in the `read` ability. */
export function statusTool(host: Pick<ConnectorHost, "dispatch">, on: () => boolean) {
  return {
    name: "first_mate_status",
    ability: "read" as const,
    description: STATUS_DESCRIPTION,
    input: z.strictObject({}),
    run: async (): Promise<FirstMateStatus> => {
      if (!on()) throw new Error(STATUS_WORDS.off);
      let detail: ObserveSessionDetail;
      try {
        detail = (await host.dispatch("inf:observe:detail", [
          FIRSTMATE_SESSION_ID,
        ])) as ObserveSessionDetail;
      } catch (error) {
        // Only the build's own refusal is Observe being off; any other failure is told as it is.
        if (error instanceof Error && error.message === OBSERVE_DISABLED_MESSAGE)
          throw new Error(STATUS_WORDS.unavailable);
        throw error;
      }
      return statusOf(detail);
    },
  };
}
