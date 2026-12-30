/**
 * The fork's host requests in a browser, kept apart from ./standIns.ts so an
 * upstream merge meets one spread in each of its maps instead of each entry.
 */

/** The fork's requests this page answers itself, as `ANSWERS` does upstream's. */
export const FORK_ANSWERS: Readonly<Record<string, (args: unknown[]) => unknown>> = {
  // A browser runs no build of its own computer, so What's in this build has no row there, as for a
  // build that carries no list.
  "inf:app:build-contents": () => null,
  // A browser has no Talon door, so what its card shows is told to no file.
  "inf:keyboard:talon-state": () => ({ ok: true }),
};

/** The fork's requests this page answers no stand-in for, as `HOST_NOT_ANSWERED_HERE` names upstream's. */
export const FORK_HOST_NOT_ANSWERED_HERE: Readonly<Record<string, string>> = {
  "inf:cursorless:spoken-forms":
    "Only a panel's cursorless.cheatsheet read asks it, and in a browser that read fails with this refusal, as a page cannot read Talon's file on its computer.",
  "inf:app:open-secret-drop":
    "Show drop folder draws on an ask card only where this computer is no view, and a browser's window always is one.",
  "inf:app:save-secret-template":
    "Save template draws on a browser's ask card too, and there the card says this refusal instead of saving the template.",
  "inf:app:remove-dropped-file":
    "Only a dropped file with a path on this computer asks it, and a file in a browser has none.",
  "inf:webview:state": "Refused, so Settings' Web view section draws nothing in a browser.",
  "inf:webview:set": "Only Settings' Web view section asks it, which a browser never draws.",
  "inf:webview:keyless:set":
    "Only Settings' Web view section asks it, which a browser never draws.",
  "inf:webview:reach": "Only Settings' Web view section asks it, which a browser never draws.",
  "inf:keyboard:run-answer":
    "Only an inf:keyboard:run-asked push asks it, which only the desktop program sends its own pages.",
  "inf:trail:note":
    "Only the interaction trail sends it, which only the app's own windows keep, never a browser's page.",
  "inf:trail:export":
    "Export interaction trail is refused where the window keeps no trail, as a browser's never does.",
  "inf:window:open":
    "Only the first mate asks it, over inf:view:ask, and a browser's page refuses every such ask but a file pick.",
  "inf:window:picture":
    "Only the first mate asks it, over inf:view:ask, and it refuses a browser's screen before asking.",
};
