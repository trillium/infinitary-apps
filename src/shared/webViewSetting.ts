import { z } from "zod";

/**
 * The web view's switch as this computer's window shows it (docs/web-view.md,
 * "The setting"): whether the web view is listening now, whether the switch
 * is saved on, and, while it listens, where, with the links a person opens.
 * A link carries the run's token, so only this computer's own window is
 * answered it; a browser page is refused the channels.
 */
export const webViewStateSchema = z.object({
  /** The web view is listening now. */
  on: z.boolean(),
  /** The switch's saved choice, which the next start of Infinitary follows. */
  saved: z.boolean(),
  /** This run was started asking for it (`INFINITARY_WEB_VIEW`), whatever the switch holds. */
  fromLaunch: z.boolean(),
  /** A page watches (read requests alone) or acts as the captain. */
  reach: z.enum(["watch", "full"]),
  /** Where it listens, as a URL names it: `host:port`, an IPv6 address in brackets. */
  addresses: z.array(z.string()),
  /** The link to each listening address, the run's token included. */
  links: z.array(z.string()),
  /** The link a phone's camera reads as a code, or null while no tailnet address listens. */
  phoneLink: z.string().nullable(),
  /** Why it did not start or stop as asked, from the last change. */
  problem: z.string().nullable(),
  /** Whether a device signed in as this computer's user, with no tags, opens the page with no link (the saved choice, on by default). */
  keyless: z.boolean(),
});
export type WebViewState = z.infer<typeof webViewStateSchema>;

/**
 * What the switch saves: on or off, and whether your own tailnet devices open
 * the page with no link. A file from before `keyless` existed opens it.
 */
export const savedWebViewSchema = z.object({
  on: z.boolean(),
  keyless: z.boolean().default(true),
});
export type SavedWebView = z.infer<typeof savedWebViewSchema>;

export const DEFAULT_SAVED_WEB_VIEW: SavedWebView = { on: false, keyless: true };

/** The state of a web view that is not running. */
export const WEB_VIEW_OFF: WebViewState = {
  on: false,
  saved: false,
  fromLaunch: false,
  reach: "watch",
  addresses: [],
  links: [],
  phoneLink: null,
  problem: null,
  keyless: true,
};
