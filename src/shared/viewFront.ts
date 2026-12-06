import { z } from "zod";

/**
 * What one surface shows the captain (docs/devices.md, "What is in front of
 * the captain"). `tab` names a task's tab as its surface calls it - `info`,
 * `cards`, `activity`, `browser` or `crewmate` today - and is left open so a
 * surface with another tab never has to be refused.
 */
export const frontShowsSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("card"),
    cardId: z.string().min(1).max(256),
    lifecycleId: z.string().max(64).optional(),
    offerId: z.string().max(64).optional(),
  }),
  z.strictObject({ kind: z.literal("past-card"), cardId: z.string().min(1).max(256) }),
  z.strictObject({
    kind: z.literal("task"),
    taskId: z.string().min(1).max(256),
    tab: z.string().min(1).max(32),
  }),
  z.strictObject({ kind: z.literal("conversation") }),
  z.strictObject({
    kind: z.literal("panel"),
    panel: z.string().min(1).max(128),
    cardId: z.string().min(1).max(256).optional(),
  }),
  z.strictObject({ kind: z.literal("nothing") }),
]);
export type FrontShows = z.infer<typeof frontShowsSchema>;

export const frontReportSchema = z.strictObject({
  shows: frontShowsSchema,
  /** The surface is the one the person would see now: a window in front, an app active. */
  inFront: z.boolean(),
  /** Someone is at the computer or phone; null where it cannot tell. */
  here: z.boolean().nullable(),
  /** When the captain last touched this surface, in milliseconds since the epoch; null before any. */
  touchedAt: z.number().int().nonnegative().nullable(),
  via: z.enum(["window", "panel"]),
  /**
   * Which of one device's windows reports, so a window behind another never
   * takes the front from the one in front by saying it is not.
   */
  source: z.string().min(1).max(64).optional(),
  /**
   * The page of this `source` is gone (its window destroyed, its document replaced, or its reporter stopped): the core forgets its report,
   * where a report that says it is not in front would still stand as the newest.
   */
  gone: z.literal(true).optional(),
});
export type FrontReport = z.infer<typeof frontReportSchema>;

/** The contract change a home lists once it keeps these reports (`view-front.md`). */
export const VIEW_FRONT_CHANGE = "view-front";

/** Whether a home's healthcheck or welcome list names the request. */
export function readsViewFront(homeChanges: readonly string[] | undefined): boolean {
  return homeChanges?.includes(VIEW_FRONT_CHANGE) ?? false;
}
