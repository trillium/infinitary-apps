import { storageWords } from "./commandWords";
import type { SecretsAvailability } from "./protected";

/**
 * Where Secrets storage stands on the computer that keeps it, as a task's
 * command reads it (docs/secrets.md, "Current command seam"): open (an empty
 * list is then nothing kept), locked (Unlock repairs it), key-unreadable (the
 * custody read failed or the key was lost or replaced) or opening (the store
 * has not finished opening).
 */
export type SecretsStorageState = "open" | "locked" | "key-unreadable" | "opening";

/** A state with the words naming what repairs it; none while it is open. */
export type SecretsStorage = { state: SecretsStorageState; help?: string };

/** How long a command waits on the store's opening before it answers `opening`, well inside the command's minute. */
export const STORAGE_OPENING_MS = 20_000;

/** A store with no key yet is open: nothing is kept there, so an empty list is true. */
export function storageOf(availability: SecretsAvailability): SecretsStorage {
  if (availability === "available" || availability === "uninitialized") return { state: "open" };
  if (availability === "locked") return { state: "locked", help: storageWords("locked") };
  return {
    state: "key-unreadable",
    help: storageWords("key-unreadable", availability === "lost" || availability === "tampered"),
  };
}

export const OPENING_STORAGE: SecretsStorage = { state: "opening", help: storageWords("opening") };
