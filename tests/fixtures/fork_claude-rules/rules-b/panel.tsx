import type { PanelProps } from "@firstmate/contracts";
import { useEffect, useState } from "react";

/** The test panel that does not declare `claude.rules` and asks for it anyway. */
export default function Panel({ reads }: PanelProps) {
  const [said, setSaid] = useState("asking");
  useEffect(() => {
    try {
      (reads as { subscribe: (name: string, listener: () => void) => () => void }).subscribe(
        "claude.rules",
        () => setSaid("handed rules"),
      );
    } catch (refused) {
      setSaid(`refused: ${(refused as Error).message}`);
    }
  }, [reads]);
  return <p data-rules-b="">{said}</p>;
}
