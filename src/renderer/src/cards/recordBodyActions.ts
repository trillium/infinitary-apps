/**
 * The actions a task record's body frame raises (`plugins/builtin/record/record.frame.js`),
 * which `RecordCard.tsx` answers.
 */

/** A Cards row's card, opened. */
export const RECORD_OPEN_CARD = "open-card";

/** A Knowledge used row's entry, opened in the Knowledge browser. */
export const RECORD_OPEN_KNOWLEDGE = "open-knowledge";

/** The record's open disclosures, said on each toggle, a restore's included. */
export const RECORD_SECTIONS = "record-sections";

/**
 * Those only a click raises. The record body runs no click follower, so
 * each of these begins its own press on the interaction trail
 * (docs/interaction-trail.md); a toggle's `record-sections` is no press.
 */
export const RECORD_BODY_PRESSES: ReadonlySet<string> = new Set([
  RECORD_OPEN_CARD,
  RECORD_OPEN_KNOWLEDGE,
]);
