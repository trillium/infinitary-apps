import { z } from "zod";

/**
 * Fork: the acts of a window's own program that a connected program holding
 * admin controls asks for (docs/helper/fork_admin-controls.md, "The window's
 * own program"). Each is one request the window's Settings or notice sends
 * itself, so the window's own checks answer it; the core hands it to the
 * window as part of a window open ask (`windowRun.ts`).
 */
export const HOST_ACTS = [
  "app.quit",
  "app.stop-command",
  "app.restart-command",
  "first-mates.read",
  "first-mate.leave",
  "first-mate.show",
  "keys.read",
  "keys.save",
  "overlay.read",
  "overlay.set",
  "private-details.read",
  "private-details.set",
] as const;
export type HostActName = (typeof HOST_ACTS)[number];

export const hostActSchema = z.strictObject({
  act: z.enum(HOST_ACTS),
  /** The request's own arguments, as the window's page would send them. */
  args: z.array(z.json()).max(4),
});
export type HostAct = z.infer<typeof hostActSchema>;

/** The contract change a window lists once it answers a host act (`contract-changes/admin-host-acts.md`). */
export const ADMIN_HOST_ACTS = "admin-host-acts";
