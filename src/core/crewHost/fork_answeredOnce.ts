import { NotHeldHere } from "../placed/placedCallbacks";
import type { PlacedLedger } from "../placed/placedLedger";
import { LOOKED_FOR, type OwnAsk } from "./fork_hostAsks";
import { messageOf } from "./fork_hostWire";

/**
 * One effect and one answer for each ask only a crew host makes
 * (docs/helper/fork_crew-host.md), also across a start of the app, as
 * `PlacedRequests` gives every ask another computer makes too: what was
 * answered is answered the same again from the task's ledger. One whose effect
 * may be done while its answer was lost says where to look instead of doing it
 * twice.
 */
export class AnsweredOnce {
  /** Asks under way here, which a dropped link brings again. */
  private readonly running = new Map<string, Promise<unknown>>();

  constructor(
    /** This start of the app is ending: what fails now is the next one's to answer. */
    private readonly ending: () => boolean,
  ) {}

  async answer<A extends { callId: string }>(
    side: { ledger: PlacedLedger; through(): number },
    channel: OwnAsk,
    asked: A,
    run: (asked: A) => Promise<unknown>,
  ): Promise<unknown> {
    const { callId } = asked;
    await side.ledger.indexed();
    const running = this.running.get(callId);
    if (running) return running;
    const answer = this.answerNow(side, channel, asked, run);
    this.running.set(callId, answer);
    try {
      return await answer;
    } finally {
      this.running.delete(callId);
    }
  }

  private async answerNow<A extends { callId: string }>(
    { ledger, through }: { ledger: PlacedLedger; through(): number },
    channel: OwnAsk,
    asked: A,
    run: (asked: A) => Promise<unknown>,
  ): Promise<unknown> {
    const { callId } = asked;
    const kept = await ledger.answered(callId);
    if (kept?.error !== undefined) throw new Error(kept.error);
    if (kept) return kept.answer;
    const keep = (line: { answer: unknown } | { error: string }, id = callId) =>
      ledger.keep({ callId: id, channel, after: through(), ...line });
    const begun = `${callId}:begun`;
    const look = "name" in asked ? LOOKED_FOR[String(asked.name)] : undefined;
    if (look && (await ledger.answered(begun)))
      // i18n-exempt: read by the crewmate, a model
      throw new Error(`The app stopped while doing this, so it may already be done. ${look}`);
    if (look) await keep({ answer: true }, begun);
    try {
      const done = await run(asked);
      await keep({ answer: done });
      return done;
    } catch (error) {
      if (!(error instanceof NotHeldHere) && !this.ending())
        await keep({ error: messageOf(error) });
      throw error;
    }
  }
}
