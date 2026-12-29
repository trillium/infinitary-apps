import type { FrameBridgeApi } from "@shared/plugins/bridge";
import { PANEL_TRAIL_CLICK_ACTION } from "@shared/plugins/panelActionIds";
import { controlOf, describeControl } from "../app/trailElement";

/**
 * A panel page's half of the interaction trail (docs/interaction-trail.md):
 * the window's page does not hear a click inside a panel's frame, so the
 * page names each control a mouse click pressed, by its markup and never
 * its words, and the window begins the press there. Heard at capture,
 * before the control's own handler raises what it does. Returns how to stop.
 */
export function followTrailClicks(doc: Document, bridge: FrameBridgeApi): () => void {
  const onClick = (event: MouseEvent) => {
    if (!event.isTrusted) return;
    const control = controlOf(event.target instanceof Element ? event.target : null);
    if (control) bridge.action(PANEL_TRAIL_CLICK_ACTION, describeControl(control)).catch(() => {});
  };
  doc.addEventListener("click", onClick, true);
  return () => doc.removeEventListener("click", onClick, true);
}
