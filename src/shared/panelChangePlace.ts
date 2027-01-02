import { isPanelChange, type PanelChangeName } from "./panelChanges";

/**
 * Where a setting a panel may be granted lives, the place its catalog line's
 * own change request has in the contract (docs/ui-plugins.md, "Changing
 * settings"): `shared` lives with the first mate and every device may change
 * it (the request's `reach: "views"`); `window` is each computer's own
 * window's (`WINDOW_CHANNELS`), changed in the window of the computer the
 * press came from; `home` stays with the first mate's computer, refused from
 * every other device. A name no panel may be granted is `home`, so nothing
 * reaches it from elsewhere.
 */
export type PanelChangePlace = "shared" | "window" | "home";

/**
 * Each grantable setting's place, written out rather than read from the
 * action catalog and the contract, so the window's page knows it without
 * building the whole contract (only the preload checks answers against it).
 * `panelChangePlace.test.ts` holds every line to the place the contract gives.
 */
const PLACES: Readonly<Record<PanelChangeName, PanelChangePlace>> = {
  "project-settings": "shared",
  "project-move": "shared",
  "project-name": "shared",
  "project-runs-on": "shared",
  "device-hours": "shared",
  "device-rename": "shared",
  theme: "window",
  font: "window",
  panel: "window",
  "voice-model": "window",
  "show-whats-new": "home",
  "start-at-login": "home",
  "show-in-dock": "home",
  "release-page": "home",
  "integration-settings": "shared",
  "integration-check": "shared",
  dictation: "window",
  "firstmate-model": "shared",
  "firstmate-account": "shared",
  "crew-slots": "shared",
  "crew-speed": "shared",
  "crew-reasoning": "shared",
  "crew-slots-reset": "shared",
  "model-pins": "shared",
  "decision-model": "shared",
  "live-voice-style": "shared",
  "refresh-usage": "shared",
  "account-rename": "shared",
  "account-pause": "shared",
  "account-prefer": "shared",
  "account-use-on": "shared",
  "projects-folder": "shared",
  "custom-connection-file": "shared",
  "project-batch-answer": "shared",
  "project-batch-control": "shared",
  "cost-limit": "shared",
  "summary-point": "shared",
  "early-reset": "shared",
  "saved-token-first": "shared",
  "retired-direction-wakes": "shared",
  notifications: "shared",
  runbook: "shared",
  "runbook-copy": "shared",
  "personal-resources": "shared",
  "window-wash": "window",
  "window-size": "window",
  "crew-model-names": "window",
  "crew-labels": "window",
  "crew-grouping": "window",
  "side-by-side-views": "window",
  "card-view": "window",
  "magazine-columns": "window",
  "cards-room": "window",
  "ambient-music": "window",
  "ambient-own-style": "home",
  "ambient-away": "window",
  "card-size": "window",
  language: "window",
  "usage-unit": "window",
  "panel-collapse": "window",
  "automation-edit": "shared",
  "automation-state": "shared",
  "automation-pause-all": "shared",
  "update-channel": "window",
  "update-check": "window",
  "models-check": "shared",
  "inbox-link": "shared",
  "decision-use-off": "shared",
  "private-site-remove": "shared",
  "device-keep": "shared",
  "home-move-cancel": "shared",
  "copy-stop": "shared",
  "device-fix-work": "shared",
  "device-try-again": "shared",
  "kept-job-check": "shared",
  hats: "shared",
  "hats-type-at-cursor": "shared",
  "hats-empty-boxes": "shared",
  "crew-simple-only": "shared",
  "model-use-when": "shared",
  "account-use-when": "shared",
  "new-opens-cards": "window",
  "chat-beside": "window",
  "choice-leaves-at-once": "window",
  "card-back": "window",
  "read-cards-aloud": "window",
  "build-contents": "window",
  "crew-finishes-declared": "window",
  "screen-steps": "window",
  "send-opens-conversation": "window",
  "task-key-names": "window",
  "tradeoff-chart": "window",
  "hats-line-height": "window",
  "hats-commands-turn-on": "window",
  "cursorless-card-cursor": "window",
  "card-mini-map": "window",
  "card-mini-map-widens": "window",
  "cursorless-engine": "shared",
  "fast-path-presses": "window",
  "window-title-names-view": "window",
  "next-tab-follows-view": "window",
  "computer-links": "window",
  "zen-mode-offered": "window",
  "zen-mode": "window",
  "hold-during-condense": "shared",
};

export function panelChangePlace(action: string): PanelChangePlace {
  return isPanelChange(action) ? PLACES[action] : "home";
}
