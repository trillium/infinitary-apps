import { z } from "zod";
import type { ActionLine } from "./actions";
import type { LogLinksView } from "./logLinks";

/** The words of the card whose one press opens the log. */
export const OPEN_LOG_CARD = {
  // i18n-exempt: words only this fork has, which stay English (docs/i18n.md, "Translating")
  title: "Open the log on this device",
  // i18n-exempt: words only this fork has, which stay English (docs/i18n.md, "Translating")
  label: "Open the log",
};

/**
 * Opening the log page (docs/web-view.md, "The log page") on the captain's
 * words or press. The line never takes or answers a link: the browser that
 * opens the page gets its own (`LogPasses`).
 */
export const logLines = {
  "open-log": {
    area: "integrations",
    tier: "hands",
    handover: "settings",
    change: null,
    current: "inf:log-links:list",
    value: z.strictObject({ on: z.string().trim().min(1).max(200).optional() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Open the first mate's log (the conversation and this computer's host log) in a browser on one of the captain's computers or phones, when they ask to read it there. Cite their typed words with from: the log opens in that computer's own browser, which keeps its own read-only link and replaces the one it had. Pass on: the computer's name from app_state's devices, iphone or phone:<name>; leave it out for the computer they spoke from. A phone opens no page by itself, so for one the app puts up a card whose Open the log button opens it on the device that presses it; so it does when no window is open there, or with no words cited. Never ask the captain to make or copy a link. No link ever comes back to you; current lists each device's link and when it last read the log, and webViewOn false means no log page is served until the captain turns on Settings → General → Web view.",
    toRequest: () => [],
    readValue: (c) => {
      const view = c as LogLinksView;
      return {
        webViewOn: view.page !== null,
        links: view.links.map(({ name, made, lastRead }) => ({ name, made, lastRead })),
      };
    },
    // i18n-exempt: activity trail line, fork-only
    done: () => "opened the log",
    offer: (value, current) => {
      if ((current as LogLinksView).page === null)
        throw new Error(
          // i18n-exempt: served to the first mate, a model, never shown
          "The web view is off on this computer, so there is no log page to open and no link was made. The captain turns it on in Settings → General → Web view.",
        );
      return {
        cardId: "app-open-log",
        title: OPEN_LOG_CARD.title,
        paragraphs: [
          // i18n-exempt: words only this fork has, which stay English (docs/i18n.md, "Translating")
          "Press Open the log on the device you want to read it on. It opens in that device's browser, with your conversation and this computer's log.",
          // i18n-exempt: words only this fork has, which stay English (docs/i18n.md, "Translating")
          "That browser keeps its own read-only link, which you can end in Settings → Integrations → Log links.",
        ],
        label: OPEN_LOG_CARD.label,
        // i18n-exempt: words only this fork has, which stay English (docs/i18n.md, "Translating")
        decline: "Not now",
        opensLog: typeof value.on === "string" ? { on: value.on } : {},
      };
    },
  },
} as const satisfies Record<string, ActionLine>;
