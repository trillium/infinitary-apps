import type { HostNotifications } from "@core/host";
import { CardNotifier } from "@core/notifications";
import { sentForwardSchema } from "@shared/cardSendForward";
import { cardsSnapshotSchema } from "@shared/cards";
import * as m from "@shared/i18n/messages.generated";
import type { CoreInvokeChannel } from "@shared/ipc";
import { readKeepingUnknown } from "@shared/openLists";

/**
 * A window's card notifications for a first mate in another program
 * (docs/view.md, "Notifications"): the same notifier reads the card pushes
 * that first mate sends, and posts on the computer the window is on, while
 * no window here is in front. A window on another computer posts this
 * way, and so does the window opened beside a first mate a command
 * started, which never posts itself (docs/run.md, "The window opened
 * beside it"). The switch is the first mate's: it is read before each one,
 * and unknown is off.
 */
export class ViewNotices {
  private readonly notifier: CardNotifier;
  private stopped = false;
  /** The newest cards' titles by id: a card sent here is announced by its own title. */
  private titles = new Map<string, string>();

  constructor(
    private readonly notifications: HostNotifications,
    private readonly ask: (channel: CoreInvokeChannel, args: unknown[]) => Promise<unknown>,
  ) {
    this.notifier = new CardNotifier({
      enabled: () => notifications.supported(),
      focused: () => notifications.focused(),
      show: (notification) => void this.post(notification),
    });
  }

  /** One `inf:cards` push. */
  observe(payload: unknown): void {
    const cards = readKeepingUnknown(cardsSnapshotSchema, payload);
    if (!cards.success) return;
    this.titles = new Map(cards.data.map((card) => [card.id, card.title]));
    this.notifier.observe(cards.data);
  }

  /**
   * One `inf:cards:sent-forward` push: a card sent from a phone comes to the
   * front of this window, or is announced once while the window is behind
   * (docs/view.md, "Showing a card on the other device"). A replay is old news.
   */
  sentForward(payload: unknown, replayed: boolean): void {
    const sent = sentForwardSchema.safeParse(payload);
    if (!sent.success || replayed || sent.data.to !== "computer" || this.stopped) return;
    const { cardId } = sent.data;
    const notice = {
      title: m.noticeCardSentFromPhone(),
      body: this.titles.get(cardId) ?? "",
      cardId,
    };
    if (this.notifications.forward) this.notifications.forward(notice);
    else this.notifications.show(notice);
  }

  /** What the first mate shows now, so the next card it gains is news here. */
  async seed(): Promise<void> {
    try {
      const cards = readKeepingUnknown(cardsSnapshotSchema, await this.ask("inf:cards:list", []));
      if (cards.success) this.notifier.seed(cards.data);
    } catch {
      // The next push seeds it instead.
    }
  }

  /** The window reads everything again: what that read finds is old news, as restored cards are. */
  startOver(): void {
    this.notifier.forget();
    void this.seed();
  }

  stop(): void {
    this.stopped = true;
  }

  private async post(notification: { title: string; body: string; cardId: string }): Promise<void> {
    let on: unknown = false;
    try {
      on = await this.ask("inf:settings:notifications:get", []);
    } catch {
      return;
    }
    if (on !== true || this.stopped || this.notifications.focused()) return;
    this.notifications.show(notification);
  }
}
