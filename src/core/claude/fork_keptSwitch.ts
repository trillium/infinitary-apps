/**
 * The switch "Update without stopping the crew" (Settings, General), as the
 * Claude session code reads it (`fork_keptConversation.ts`). It lives apart
 * from that module so that what binds it loads no Claude client.
 */

let keeps: () => boolean = () => false;

/**
 * Binds the switch, read at each open so a change needs no restart. A
 * computer that never binds it, such as one that runs work, starts such a
 * conversation over as before. A crew host binds what the app read last
 * (`NamedToHost.keeps`).
 */
export function keepConversationsWhen(read: () => boolean): void {
  keeps = read;
}

export function keepsConversations(): boolean {
  return keeps();
}
