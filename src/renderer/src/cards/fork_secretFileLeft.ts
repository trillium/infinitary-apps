import { SECRET_FILE_STAYS_WORDS } from "@shared/fork_secretFileStays";
import { SECRET_ASK_CARD_WORDS } from "@shared/secrets";
import { thisDesktop } from "../design/core/desktop";

/** The drop strip's standing note: the app's window sees the file removed, a paired browser's page cannot. */
export const dropNote = () =>
  thisDesktop().inBrowser ? SECRET_FILE_STAYS_WORDS.note : SECRET_ASK_CARD_WORDS.dropNote;

/**
 * Removes this computer's copy of a file whose bytes the home took, since the
 * home cannot reach it. Answers what the strip says of a copy still here:
 * nothing once it is gone, and that it stays where this window has no path to it.
 */
export async function removeLeftCopy(file: File): Promise<string | undefined> {
  const { secrets } = window.infinitary;
  if (!secrets.pathOf(file)) return SECRET_FILE_STAYS_WORDS.taken;
  return secrets.removeCopy(file).then(
    () => undefined,
    () => SECRET_ASK_CARD_WORDS.dropNotRemoved,
  );
}
