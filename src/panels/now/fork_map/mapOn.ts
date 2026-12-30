import type { PanelReads } from "@infinitary/contracts";
import { useEffect, useState } from "react";

/**
 * Whether Project map is on at the home: what shows the board's Map tab and
 * lets its command run. It stands apart from the view (./mapView.tsx) so the
 * panel's own page, which only asks this, loads none of the canvas.
 */
export function useProjectMapOn(reads: PanelReads): boolean {
  const [on, setOn] = useState(false);
  useEffect(
    () => reads.subscribe("projects.map", { probe: true }, (canvas) => setOn(canvas.on)),
    [reads],
  );
  return on;
}
