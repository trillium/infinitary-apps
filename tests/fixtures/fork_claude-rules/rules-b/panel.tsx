import type { PanelProps } from "@infinitary/contracts";
import { useEffect, useState } from "react";

/** The test panel that does not declare `claude.rules` and asks for it anyway. */
export default function Panel({ reads }: PanelProps) {
  const [said, setSaid] = useState("asking");
  const [why, setWhy] = useState("");
  useEffect(() => {
    try {
      (reads as { subscribe: (name: string, listener: () => void) => () => void }).subscribe(
        "claude.rules",
        () => setSaid("handed"),
      );
    } catch (refused) {
      setSaid("refused");
      setWhy((refused as Error).message);
    }
  }, [reads]);
  return (
    <p data-rules-b={said} data-why={why}>
      {said}
    </p>
  );
}
