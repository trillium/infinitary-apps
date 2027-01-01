import { useEffect } from "react";
import { useSettingSave } from "./useSettingSave";

/**
 * A saved row the rest of the window reads from a store of its own, such as
 * the hats or the line enders, as Settings presses it
 * (primitives/predicted-changes.md, "A saved view in Settings"). The control
 * draws the press at once; the store takes the row only from `write`, once the
 * home has kept it, so the window never acts on a choice that was refused.
 */
export function useStoredSave<T>(
  stored: { value: T; read: boolean },
  read: () => Promise<T>,
  write: (next: T) => Promise<T>,
) {
  const save = useSettingSave(read);
  const { apply } = save;
  useEffect(() => {
    if (stored.read) apply(stored.value);
  }, [stored.read, stored.value, apply]);
  return {
    value: save.value ?? stored.value,
    error: save.error,
    set: (next: T) =>
      void save.save(
        () => write(next),
        () => next,
      ),
  };
}
