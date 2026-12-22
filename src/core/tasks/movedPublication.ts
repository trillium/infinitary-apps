import type { TaskRecord } from "../storage/taskRecords";
import type { TaskWriter } from "./taskWriter";

/**
 * A task's publication identity names the repository it was prepared in
 * (`publicationRepo` lays it over whichever repository the task's `repoId`
 * names), so a task that moves to another repository must not carry it:
 * the old fork's origin would be read as the new repository's, and a later
 * push would go back to the old one. Cleared fields are resolved again from
 * the new repository's own route when the task next prepares a change.
 */
export function clearPublicationIdentity(writer: TaskWriter, record: TaskRecord): void {
  const delivery = record.delivery;
  if (
    !delivery ||
    (delivery.publicationOrigin === undefined &&
      delivery.publicationPushOrigin === undefined &&
      delivery.contribution === undefined &&
      delivery.contributionPick === undefined &&
      delivery.contributionState === undefined)
  )
    return;
  writer.writeDeliveryRecords(record.id, {
    publicationOrigin: undefined,
    publicationPushOrigin: undefined,
    contribution: undefined,
    contributionPick: undefined,
    contributionState: undefined,
  });
}
