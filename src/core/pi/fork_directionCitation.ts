import { DIRECTION_REFUSED } from "../orchestrator/captainOverrides";

const CITATION_FIELDS = ["from", "task"] as const;

/**
 * A direction change's value with `app_change`'s own `from` and `task` taken
 * in as its citation. The tool cites the captain's words for an act with
 * those two fields, and the first mate cites a direction's the same way, so
 * a citation beside the value is checked by the rule one in the value meets
 * (`heardDirection`) and heard there, never dropped: a dropped one saved the
 * direction unheard with no refusal. A citation given in both places that
 * disagrees is refused, since either reading would hear words the call did
 * not settle on.
 */
export function directionCitedBeside(
  value: unknown,
  beside: { from?: unknown; task?: unknown },
): { ok: true; value: unknown } | { ok: false; text: string } {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return { ok: true, value };
  const merged: Record<string, unknown> = { ...(value as Record<string, unknown>) };
  for (const field of CITATION_FIELDS) {
    const given = beside[field];
    if (given === undefined) continue;
    const inValue = merged[field];
    if (inValue === undefined) {
      merged[field] = given;
      continue;
    }
    // The value's schema trims its citation, so only a difference past the spaces disagrees.
    if (String(inValue).trim() !== String(given).trim())
      return {
        ok: false,
        // i18n-exempt: a refusal served to the first mate, never shown to a person
        text: `${DIRECTION_REFUSED} value.${field} is "${String(inValue)}" but app_change's own ${field} is "${String(given)}": give the captain's words once, as value.from (and value.task for crewmate-tab or standing), or beside value alone.`,
      };
  }
  return { ok: true, value: merged };
}
