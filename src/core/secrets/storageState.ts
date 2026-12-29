import { storageWords } from "./commandWords";
import type { ProtectedSecrets, SecretsAvailability } from "./protected";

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

/**
 * `work`, or `opening` once `STORAGE_OPENING_MS` has passed since the store began opening at
 * `since` (`Date.now()`), so a command answers before its minute ends and nothing it began waits
 * on a store that has not opened.
 */
export async function withinOpening<T>(work: Promise<T>, since: number): Promise<T | "opening"> {
  // A late rejection of an abandoned wait is not the command's to report.
  work.catch(() => undefined);
  const left = Math.max(0, since + STORAGE_OPENING_MS - Date.now());
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<"opening">((resolve) => {
    timer = setTimeout(() => resolve("opening"), left);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The owner `work` opens, or none once it answers `opening`: an app service's
 * use then answers as on a store that cannot open now, so a sign-in's read
 * never waits on an opening held behind a prompt nobody answers.
 */
export async function ownerWithin<T>(work: Promise<T | "opening">): Promise<T | undefined> {
  const owner = await work;
  return owner === "opening" ? undefined : owner;
}

type StoreOwner = { protected: Pick<ProtectedSecrets, "availability" | "status"> };

/**
 * Where storage stands for a task's command: the typed state and, when it is not open, the words
 * naming what repairs it. A store that opened locked or unreadable is let go (`forget`) and read
 * again first, so an unlock done in the system's own prompt shows without a restart.
 */
export async function storageNow(
  read: () => Promise<StoreOwner | undefined | "opening">,
  forget: () => void,
): Promise<SecretsStorage | undefined> {
  const first = await read().catch(() => "unreadable" as const);
  if (first === "opening") return OPENING_STORAGE;
  if (first === "unreadable") return storageOf("unavailable");
  if (!first) return undefined;
  let owner = first;
  if (owner.protected.availability !== "available") {
    forget();
    const again = await read().catch(() => undefined);
    if (again === "opening") return OPENING_STORAGE;
    if (again) owner = again;
  }
  return storageOf(await owner.protected.status().catch(() => "unavailable" as const));
}
