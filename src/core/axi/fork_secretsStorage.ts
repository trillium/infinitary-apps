import type { SecretsCommand } from "../secrets/requests";
import type { SecretsStorage, SecretsStorageState } from "../secrets/storageState";
import { unlessOver } from "./fork_hostedChannel";

/** The state beside an answer, and the words naming its repair; a list always names it, any other answer only when storage is not open. */
export function storedAnswer(
  storage: SecretsStorage | undefined,
  always = false,
): { storage?: SecretsStorageState; help?: string } {
  if (!storage || (storage.state === "open" && !always)) return {};
  return { storage: storage.state, ...(storage.help ? { help: storage.help } : {}) };
}

/**
 * Where storage stands, or nothing once `signal` ends the command's wait: the reading takes its
 * turn behind a stalled store's own work, so waiting for it would hold an answer already decided
 * until the command is stopped.
 */
export async function storageBefore(
  signal: AbortSignal,
  secrets: Pick<SecretsCommand, "storage">,
): Promise<SecretsStorage | undefined> {
  if (signal.aborted || !secrets.storage) return undefined;
  return unlessOver(signal, secrets.storage(), undefined);
}

/** What the secrets command says of a task's catalog, with its storage's state where it is read. */
export const secretsCatalogOf = (
  command: Pick<SecretsCommand, "list" | "storage">,
): Pick<SecretsCommand, "list" | "storage"> => ({
  list: () => command.list(),
  ...(command.storage ? { storage: command.storage } : {}),
});
