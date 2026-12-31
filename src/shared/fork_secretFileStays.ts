import * as m from "./i18n/messages.generated";

/**
 * What an ask card's drop strip says where the window has no path to the file
 * it was given, as in a paired browser, and so can remove nothing
 * (docs/secrets.md, "Answering with a file"). Both put Save first: until then
 * the value is only in the home's memory, and a key file may be the only copy.
 */
export const SECRET_FILE_STAYS_WORDS = {
  /** The standing note, before a file is given. */
  get note() {
    return m.secretsAskDropNoteStays();
  },
  /** Once the home answers taken. */
  get taken() {
    return m.secretsAskDropStays();
  },
};
