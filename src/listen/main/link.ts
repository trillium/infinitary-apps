import { CONTRACT_CHANGES } from "@core/connection/contractChanges";
import { HomeLink, type HomeLinkOptions } from "@core/devices/homeLink";
import { WINDOW_ASKS } from "@core/viewWindows";
import { CONNECTOR_EVERY_BUTTON } from "@shared/connector";
import { HOME_MOVE_REACH_DEVICES_CHANGE } from "@shared/homeMove";
import { SCREEN_PICTURES } from "@shared/screens";

/**
 * The contract changes Listen's hello lists: every one Infinitary's window
 * lists but the ones a first mate picks this computer's one asked window by
 * (docs/view.md, "What the first mate asks of a window"): window asks, home
 * moves, a screen's picture and what a connected program's press opens. Such
 * an ask goes to the newest connection listing them, and Listen answers none,
 * so however late Listen connects, the main window is still the one asked.
 */
const NOT_LISTED: ReadonlySet<string> = new Set([
  WINDOW_ASKS,
  HOME_MOVE_REACH_DEVICES_CHANGE,
  SCREEN_PICTURES,
  CONNECTOR_EVERY_BUTTON,
]);

export const LISTEN_CHANGES: readonly string[] = CONTRACT_CHANGES.names.filter(
  (name) => !NOT_LISTED.has(name),
);

/** Listen's link to the first mate, as `LocalWindow` opens it. */
export function listenLink(options: HomeLinkOptions): HomeLink {
  return new HomeLink({ ...options, changes: LISTEN_CHANGES });
}
