import type { PushChannel } from "@shared/ipc";
import type { AboutPanelOptionsOptions, App } from "electron";

/** The first mate the window shows, asked as a method: its dispatch reads its own state. */
type Home = {
  dispatch(channel: "inf:settings:about-build-version:get", args: []): Promise<boolean>;
  /** Told of every change to the look, and when the window shows another first mate. */
  preferences: { subscribe: (listener: () => void) => () => void };
};
type OnPush = (listener: (channel: PushChannel) => void) => () => void;

/**
 * What About Infinitary in the Mac app menu is told to show
 * (docs/alpha.md, "Fork versions"). Told nothing, macOS reads the bundle's
 * two version fields, which hold only the upstream number a fork build
 * stands on, and shows that number twice. The empty `version` leaves out the
 * second one, in parentheses.
 */
function aboutPanel(version: string, full: boolean): AboutPanelOptionsOptions {
  return full ? { applicationVersion: version, version: "" } : {};
}

/**
 * Keeps About Infinitary showing this build's full version while its switch
 * is on (Settings, General). Electron opens the panel itself from the menu's
 * own item, so what it shows is set ahead of the press: full from the start,
 * then as the switch reads, asked again when it is pressed anywhere, when the
 * link to the first mate changes and when the window shows another one. No
 * answer, as from a first mate older than the switch, is the full version.
 */
export function followAboutVersion(
  home: Home,
  onPush: OnPush,
  app: Pick<App, "getVersion" | "setAboutPanelOptions">,
): void {
  const show = (full: boolean) => app.setAboutPanelOptions(aboutPanel(app.getVersion(), full));
  const read = () => {
    home.dispatch("inf:settings:about-build-version:get", []).then(show, () => show(true));
  };
  show(true);
  read();
  home.preferences.subscribe(read);
  onPush((channel) => {
    if (channel === "inf:settings:about-build-version" || channel === "inf:devices:this-mac")
      read();
  });
}
