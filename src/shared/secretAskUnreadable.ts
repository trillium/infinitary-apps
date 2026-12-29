import * as m from "./i18n/messages.generated.ts";

/**
 * The warning and button while the store cannot read its key (the system
 * secret store failed, or no keyring answers): the card offers no Save,
 * and Check again reads it once more after the repair. `still` after a
 * press that left it unreadable.
 */
export const unreadableAskWords = (still: boolean) => ({
  title: still ? m.secretsAskStillUnreadableTitle() : m.secretsAskUnreadableTitle(),
  how: m.secretsAskUnreadableHow(),
  button: m.secretsAskCheckAgain(),
});
