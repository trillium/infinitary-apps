import type { KeptSecret, WaitingSecretAsk } from "./asks";
import { namedSecrets } from "./authority";
import type { CustodySetup } from "./custody";
import type { ProtectedSecrets } from "./protected";
import { newReference } from "./references";

export type KeepTrouble =
  | "locked"
  | CustodySetup
  | "recovery"
  | "unreadable"
  | "unavailable"
  | "stale";

/**
 * Keeps each field of an ask through the protected owner, as Save does and a
 * dropped file's Save does: replacements by their version, a new secret under
 * a fresh reference, and everything left once something goes wrong. What was
 * kept stays kept; `left` is what the card must ask for again. Nothing is
 * zero-filled here: the buffers belong to the caller.
 */
export async function keepFields(
  owner: { protected: ProtectedSecrets },
  fields: readonly WaitingSecretAsk["fields"][number][],
  buffers: ReadonlyMap<string, Buffer>,
): Promise<{
  kept: (KeptSecret & { field: string })[];
  left: WaitingSecretAsk["fields"];
  trouble?: KeepTrouble;
}> {
  const kept: (KeptSecret & { field: string })[] = [];
  const left: WaitingSecretAsk["fields"] = [];
  let trouble: KeepTrouble | undefined;
  const metadata = await owner.protected.metadata();
  const taken = [
    ...metadata.map((entry) => entry.ref),
    ...namedSecrets(owner.protected.authority()),
    ...owner.protected.history().flatMap((item) => item.secrets),
  ];
  for (const field of fields) {
    if (trouble) {
      left.push(field);
      continue;
    }
    const value = buffers.get(field.id) as Buffer;
    const ref = field.replaces?.ref ?? newReference(field.name, taken);
    taken.push(ref);
    const written = await owner.protected
      .putSecret(ref, field.name, value, {
        discoverable: true,
        expectedVersion: field.replaces?.version ?? 0,
        expectedRevision: field.replaces?.revision ?? null,
        ...(field.place ? { environment: field.place } : {}),
      })
      .catch(() => undefined);
    if (written) {
      kept.push({
        ref: written.ref,
        name: field.name,
        place: field.place,
        version: written.version,
        field: field.id,
      });
      continue;
    }
    if (!field.replaces) {
      trouble = "unavailable";
      left.push(field);
      continue;
    }
    // What it replaces changed since the card asked: the card names its current version.
    const current = (await owner.protected.metadata()).find(
      (entry) => entry.ref === field.replaces?.ref && entry.discoverable,
    );
    trouble = "stale";
    if (current)
      left.push({
        ...field,
        replaces: { ref: current.ref, version: current.version, revision: current.revision },
      });
  }
  return { kept, left, ...(trouble ? { trouble } : {}) };
}
