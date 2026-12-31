/**
 * Fork: how the card of a change an admin program asked for is told apart
 * (docs/helper/fork_admin-controls.md, "The captain's consent"). Its two
 * buttons are the connect card's host operations with an argument of their
 * own, `admin:<ask id>`, so every build that draws a connect card draws and
 * presses this one, and the gates that keep a program and a call's voice
 * from pressing it read the argument alone.
 */
export const ADMIN_ASK_ARG = "admin:";
export const ADMIN_ASK_CARD_PREFIX = "card-connector-admin-";

export const isAdminAskArg = (arg: string | undefined): boolean =>
  arg?.startsWith(ADMIN_ASK_ARG) === true;
