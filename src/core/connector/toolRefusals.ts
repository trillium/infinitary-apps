export class ToolRefused extends Error {}

/**
 * A press that named a card version the card has since left: nothing was
 * pressed, and `now` is the card as it stands, so the program can choose
 * again without another read.
 */
export class ToolConflict extends ToolRefused {
  constructor(
    message: string,
    readonly read: string,
    readonly now: Record<string, unknown>,
  ) {
    super(message);
  }
}
