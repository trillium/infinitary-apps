/**
 * The message box under a maximized conversation (docs/renderer.md, "Maximized cards"). A maximized card puts the box
 * aside and brings its own reply; the conversation has no reply row, since the box is its field (docs/composer.md,
 * "The conversation"), so it ends above the box instead.
 */

/**
 * The maximized room `height` leaves over the message box where it stands with a card up: less the box's foot, its
 * one line and its growth. The air `height` keeps at the window's bottom is then the air over the box.
 */
export const conversationHeight = (height: string): string =>
  `calc(${height} - var(--prompt-floor) - var(--prompt-height) - var(--prompt-growth))`;
