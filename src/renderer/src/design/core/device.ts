import { PHONE_LAYOUT_BELOW_PX } from "@shared/smallestWindow";
import { useSyncExternalStore } from "react";

/**
 * What the page's device can do (docs/web-view.md, "A phone's width"), read
 * from the browser's own media features, so the same page serves a Mac's
 * window and a phone's browser.
 */

/** A pointer that can aim or a hover that can rest on a control: a keyboard's company. */
const FINE_OR_HOVER = "(any-pointer: fine), (any-hover: hover)";
const PHONE_WIDTH = `(max-width: ${PHONE_LAYOUT_BELOW_PX - 1}px)`;

type Matches = (query: string) => boolean;

function browserMatches(): Matches | null {
  return typeof globalThis.matchMedia === "function"
    ? (query) => globalThis.matchMedia(query).matches
    : null;
}

/**
 * A device with no fine pointer and no hover, such as a phone: nothing there
 * teaches a key, so key hints stay off it. A page that cannot ask (a test's
 * server render) reads as a computer's, as the window is.
 */
export function isTouchOnly(matches: Matches | null = browserMatches()): boolean {
  return matches?.(FINE_OR_HOVER) === false;
}

/** A page narrower than any Mac window can be made. */
export function isPhoneWidth(matches: Matches | null = browserMatches()): boolean {
  return matches?.(PHONE_WIDTH) === true;
}

function watch(query: string): (onChange: () => void) => () => void {
  return (onChange) => {
    if (typeof globalThis.matchMedia !== "function") return () => {};
    const list = globalThis.matchMedia(query);
    list.addEventListener("change", onChange);
    return () => list.removeEventListener("change", onChange);
  };
}

const watchTouchOnly = watch(FINE_OR_HOVER);
const watchPhoneWidth = watch(PHONE_WIDTH);

export function useTouchOnly(): boolean {
  return useSyncExternalStore(
    watchTouchOnly,
    () => isTouchOnly(),
    () => false,
  );
}

/**
 * Whether the page reads a phone's width now. The app's window reads it too, for
 * a moment, while a screenshot captures past its edge, so a use that would end
 * a section's state on it, as Settings' list of sections does, also checks
 * `isWebViewPage` (docs/web-view.md, "A phone's width").
 */
export function usePhoneWidth(): boolean {
  return useSyncExternalStore(
    watchPhoneWidth,
    () => isPhoneWidth(),
    () => false,
  );
}
