import { STALE_CARD_QUESTION } from "../../src/core/decisions/staleCardCheck";

/**
 * The fork's stale card check as the shared stand-in meets it
 * (docs/stale-cards.md, "In the journeys"): it is on in every journey, and
 * by default the app asks it of the person's own model, which a journey's
 * stand-in answers, whenever a fact behind an open card moves. It quotes the
 * card's words and the captain's, markers included, so a scenario reading
 * markers would take it for a turn of its own. Its opening line is read from
 * its owner, as the reply check's is.
 */
const STALE_CHECK_OPENING = STALE_CARD_QUESTION.instructions.split("\n")[0] ?? "";

export function isStaleCardCheck(body: string): boolean {
  return STALE_CHECK_OPENING !== "" && body.includes(STALE_CHECK_OPENING);
}

/** The card still applies: the one answer that leaves every journey's cards as upstream's are. */
export const STALE_CHECK_ANSWER = "current";
