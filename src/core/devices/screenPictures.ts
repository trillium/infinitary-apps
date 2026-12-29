import type { ScreenPicture } from "@shared/channels/ownWindow";
import { SCREEN_PICTURES } from "@shared/screens";
import { WINDOW_ASK_WORDS } from "@shared/windowAsks";
import { LOCAL_CLIENT } from "../connection/connection";
import { contractChange } from "../connection/contractChanges";
import { NoWindow, type ViewWindows } from "../viewWindows";
import type { Screens, ScreenView } from "./screens";

/** A window that takes a picture of its screens (`screen-pictures.md`). */
const SCREEN_PICTURES_CHANGE = contractChange(SCREEN_PICTURES);

/**
 * How long the core waits for a window's picture, in milliseconds: a
 * picture is drawn and encoded in well under a second, so a window that
 * has not answered by then is not answering.
 */
export const PICTURE_WAIT_MS = 10_000;

// i18n-exempt: answered to a connected program, served to a model, never shown
export const SCREEN_PICTURE_WORDS = {
  notUp: (screen: string) => `No screen ${screen}; screens lists the screens up now`,
  phone: (on: string) =>
    `The Infinitary app on ${on} does not take pictures of its screen yet; only a desktop window does`,
  page: (screen: string) =>
    `Screen ${screen} is a page in a browser, which Infinitary cannot take a picture of yet`,
  older: (on: string) =>
    `Infinitary's window on ${on} runs a build from before screen pictures, so it cannot take one; update Infinitary there, then ask again`,
  noAnswer: (on: string) =>
    `Infinitary's window on ${on} did not send its picture within ${PICTURE_WAIT_MS / 1000} seconds; screens says whether it is still up`,
  badAnswer: (on: string) =>
    `Infinitary's window on ${on} sent a picture this computer does not read; ask again`,
} as const;

/** A screen's picture and the screen as `screens` lists it when it was asked. */
export type ScreenPictureTaken = { picture: ScreenPicture; view: ScreenView };

/**
 * Takes a picture of what one screen draws now (docs/screens.md, "A picture
 * of a screen"): the app that draws the screen takes it, so the core asks
 * the window of the computer it is on, over the connection that computer
 * keeps, as it asks a window its own Settings (`ViewWindows`). A window that
 * asks this first mate directly, with no connection, is its own viewer and
 * takes it at once. A screen that cannot take one is refused in words at
 * once: a phone, or a window whose build lists no `screen-pictures`.
 */
export function screenPictures(
  screens: Pick<Screens, "reach">,
  viewWindows: Pick<ViewWindows, "ask">,
): (screen: string) => Promise<ScreenPictureTaken> {
  return async (screen) => {
    const reach = screens.reach(screen);
    if (!reach) throw new Error(SCREEN_PICTURE_WORDS.notUp(screen));
    const { view } = reach;
    if (view.kind === "browser") throw new Error(SCREEN_PICTURE_WORDS.page(screen));
    if (reach.viewer.picture) return { picture: await reach.viewer.picture(), view };
    const device = { deviceId: reach.device ?? LOCAL_CLIENT, name: view.on };
    try {
      const { result } = await viewWindows.ask(device, "inf:window:picture", [screen], undefined, {
        change: SCREEN_PICTURES_CHANGE,
        waitMs: PICTURE_WAIT_MS,
      });
      // ViewWindows read the answer against the channel's response, the picture's shape.
      return { picture: result as ScreenPicture, view };
    } catch (error) {
      if (error instanceof NoWindow)
        throw new Error(
          view.kind === "phone"
            ? SCREEN_PICTURE_WORDS.phone(view.on)
            : SCREEN_PICTURE_WORDS.older(view.on),
        );
      // ViewWindows words these two for a change to a window's Settings; a picture changes nothing.
      const said = error instanceof Error ? error.message : "";
      if (said === WINDOW_ASK_WORDS.noAnswer(view.on))
        throw new Error(SCREEN_PICTURE_WORDS.noAnswer(view.on));
      if (said === WINDOW_ASK_WORDS.badAnswer(view.on))
        throw new Error(SCREEN_PICTURE_WORDS.badAnswer(view.on));
      // The window's own words, such as no window there showing the screen.
      throw error;
    }
  };
}
