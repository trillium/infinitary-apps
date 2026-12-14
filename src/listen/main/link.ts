import { CONTRACT_CHANGES } from "@core/connection/contractChanges";
import { HomeLink, type HomeLinkOptions } from "@core/devices/homeLink";
import { WINDOW_ASKS } from "@core/viewWindows";
import { HOME_MOVE_REACH_DEVICES_CHANGE } from "@shared/homeMove";

/**
 * The contract changes Listen's hello lists: every one Infinitary's window
 * lists but the two a first mate picks this computer's one asked window by
 * (docs/view.md, "What the first mate asks of a window"). Such an ask goes
 * to the newest connection listing them, and Listen answers no window ask,
 * so however late Listen connects, the main window is still the one asked.
 */
export const LISTEN_CHANGES: readonly string[] = CONTRACT_CHANGES.names.filter(
  (name) => name !== WINDOW_ASKS && name !== HOME_MOVE_REACH_DEVICES_CHANGE,
);

/** Listen's link to the first mate, as `LocalWindow` opens it. */
export function listenLink(options: HomeLinkOptions): HomeLink {
  return new HomeLink({ ...options, changes: LISTEN_CHANGES });
}
