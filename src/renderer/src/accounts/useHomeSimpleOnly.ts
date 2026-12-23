import { type Dispatch, type SetStateAction, useEffect } from "react";
import type { FormModel } from "./CustomApiForm";

/**
 * Use of the first mate's computer's connection: a line it keeps to Simple work only starts
 * kept the same on the form, so the new connection's models are placed at Simple on Save.
 */
export function useHomeSimpleOnly(
  homeAccountId: string | undefined,
  setModels: Dispatch<SetStateAction<FormModel[]>>,
) {
  useEffect(() => {
    if (!homeAccountId) return;
    let active = true;
    void Promise.all([window.infinitary.accounts.list(), window.infinitary.models.slots()]).then(
      ([accounts, board]) => {
        const provider = accounts.find((row) => row.id === homeAccountId)?.providerId;
        const kept = new Set(
          [...board.models, ...board.byName]
            .filter((row) => row.simpleOnly && row.provider === provider)
            .map((row) => row.id),
        );
        if (active && kept.size)
          setModels((rows) =>
            rows.map((row) => (kept.has(row.id) ? { ...row, simpleOnly: true as const } : row)),
          );
      },
      () => {},
    );
    return () => {
      active = false;
    };
  }, [homeAccountId, setModels]);
}
