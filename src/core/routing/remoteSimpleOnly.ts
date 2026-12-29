/**
 * Lines a form kept to Simple work only on a computer that runs work. Routing and the
 * Models board read this computer's one slot record, and the remote connection's provider
 * id is minted there, so the fact waits here from the form's connect until the board lists
 * that connection's models, where it is set by provider and id (docs/custom-api.md, "Presets").
 */
export class RemoteSimpleOnly {
  private readonly drafts = new Map<string, readonly string[]>();
  private readonly saved = new Map<string, readonly string[]>();

  /** A connect on a computer: its draft holds these lines kept to Simple. */
  draft(deviceId: string, draftId: string, ids: readonly string[]): void {
    this.drafts.set(`${deviceId}:${draftId}`, ids);
  }

  /** The draft became a saved connection, listed on the board as `deviceId:accountId`. */
  save(deviceId: string, draftId: string, accountId: string): void {
    const ids = this.drafts.get(`${deviceId}:${draftId}`);
    this.drafts.delete(`${deviceId}:${draftId}`);
    if (ids?.length) this.saved.set(`${deviceId}:${accountId}`, ids);
  }

  /** What a board row waits for, taken once. */
  claim(boardAccountId: string): readonly string[] {
    const ids = this.saved.get(boardAccountId) ?? [];
    this.saved.delete(boardAccountId);
    return ids;
  }
}
