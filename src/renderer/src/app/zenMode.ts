import { useEffect } from "react";
import { isWebViewPage } from "../webView/webViewPage";
import { foldRails } from "./shellLayout";
import { useShellStore } from "./store";

/** How long the pointer rests on the top edge before the top bar returns (docs/renderer.md, "Zen mode"). */
export const ZEN_REST_MS = 300;
/** The top edge's depth, px, where a resting pointer brings the top bar back. */
export const ZEN_EDGE_PX = 4;
/** The room below the top edge the pointer may use inside the returned bar before it goes again, px. */
export const ZEN_BAR_REACH_PX = 56;

/** Whether something in the returned top bar is still in use: a menu open from it, or focus inside it. */
function barInUse(): boolean {
  const bar = document.querySelector("[data-topbar]");
  if (!bar) return false;
  return (
    bar.contains(document.activeElement) || bar.querySelector('[aria-expanded="true"]') !== null
  );
}

/**
 * Zen mode on the page (docs/renderer.md, "Zen mode"): `html[data-zen]` while
 * the window is in it, the side panels folded through `foldRails`, and the
 * top bar returned as an overlay (`data-zen-bar`) once the pointer has rested
 * on the top edge for `ZEN_REST_MS`, going again when it leaves the bar. In a
 * browser's page the browser's own way out of full screen leaves Zen too.
 */
export function useZenMode(): void {
  const zen = useShellStore((s) => s.zen && s.zenOffered);
  useEffect(() => {
    const root = document.documentElement;
    root.toggleAttribute("data-zen", zen);
    foldRails("zen", zen);
    if (!zen) {
      root.removeAttribute("data-zen-bar");
      return;
    }
    let rest: number | undefined;
    const showBar = (shown: boolean) => root.toggleAttribute("data-zen-bar", shown);
    const onMove = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      if (event.clientY <= ZEN_EDGE_PX) {
        if (rest === undefined && !root.hasAttribute("data-zen-bar"))
          rest = window.setTimeout(() => {
            rest = undefined;
            showBar(true);
          }, ZEN_REST_MS);
        return;
      }
      window.clearTimeout(rest);
      rest = undefined;
      if (event.clientY > ZEN_BAR_REACH_PX && !barInUse()) showBar(false);
    };
    const onLeave = () => {
      window.clearTimeout(rest);
      rest = undefined;
      if (!barInUse()) showBar(false);
    };
    // Only a browser's page: the window's own full screen is the main process's to follow.
    const onFullScreen = () => {
      if (isWebViewPage() && !document.fullscreenElement) useShellStore.getState().setZen(false);
    };
    document.addEventListener("pointermove", onMove);
    document.documentElement.addEventListener("pointerleave", onLeave);
    document.addEventListener("fullscreenchange", onFullScreen);
    return () => {
      window.clearTimeout(rest);
      document.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      document.removeEventListener("fullscreenchange", onFullScreen);
      root.removeAttribute("data-zen");
      root.removeAttribute("data-zen-bar");
      foldRails("zen", false);
    };
  }, [zen]);
}
