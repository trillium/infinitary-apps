import { isMaximized as isCardMaximized, type MaximizedAt } from "../../cards/cardMaximize";
import { CONVERSATION_ENTRY_ID } from "../stack";
import "./fork_conversationBox.css";

/**
 * The message box under a maximized conversation (docs/renderer.md, "Maximized cards"). A maximized card puts the box
 * aside and brings its own reply; the conversation has no reply row, since the box is its field (docs/composer.md,
 * "The conversation"). So it never sets the page's `data-card-maximized`, and fork_conversationBox.css ends a maximized
 * layer above the box wherever that mark is missing.
 */

/** Whether the maximized entry `shownId` puts the message box aside. */
export const coversMessageBox = (shownId: string | undefined, maximized: boolean): boolean =>
  maximized && shownId !== CONVERSATION_ENTRY_ID;

/**
 * `isMaximized` of ../../cards/cardMaximize, but a request to focus the message box restores no conversation: the box
 * is in view there, and each message sent from it makes that request.
 */
export const isMaximized = (
  at: MaximizedAt | null,
  shownId: string | undefined,
  focusRequest: number,
): boolean =>
  isCardMaximized(
    at,
    shownId,
    at && shownId === CONVERSATION_ENTRY_ID ? at.focusRequest : focusRequest,
  );
