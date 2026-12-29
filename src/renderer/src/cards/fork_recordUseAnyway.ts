import { anywayLabel, type UseAnywayOffer } from "@shared/fork_useAnyway";
import { useEffect, useState } from "react";

/**
 * The record's Use anyway (docs/use-when.md, "Use anyway"), from the offer its
 * could-not-start notice carries: the button's words, naming the reset the
 * rule is set aside until, and the press, which sets the pass and starts the
 * task as Try again does. Nothing when the notice carries none.
 */
export function recordUseAnyway(
  pass: UseAnywayOffer | undefined,
  taskId: string,
): { anyway?: { label: string; pass: () => Promise<unknown> } } {
  if (!pass) return {};
  return {
    anyway: {
      label: anywayLabel(pass.until),
      pass: () => window.infinitary.accounts.passAnyway(pass.account, taskId),
    },
  };
}

/**
 * Whether Offer Use anyway reads on, asked again for each offer a notice
 * carries. It is off until the answer comes, so a notice saved while the
 * switch was on draws no button once the captain has switched it off.
 */
export function useAnywayOffered(pass: UseAnywayOffer | undefined): boolean {
  const [on, setOn] = useState(false);
  const account = pass?.account;
  const until = pass?.until;
  useEffect(() => {
    if (account === undefined || until === undefined) return;
    let live = true;
    window.infinitary.accounts.anywayOffer().then(
      (offered) => {
        if (live) setOn(offered);
      },
      // A switch that cannot be read draws no button, as switched off does.
      () => {
        if (live) setOn(false);
      },
    );
    return () => {
      live = false;
    };
  }, [account, until]);
  return on;
}
