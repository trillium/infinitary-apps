import { type SnoozeChoice, snoozeAt, snoozeOffered } from "@shared/cardSnooze";
import { formatTime } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import { PointMenu } from "../../design/core/PointMenu";
import { useShellStore } from "../store";

const LABELS: Record<SnoozeChoice, () => string> = {
  hour: () => m.uiSnoozeHour(),
  tonight: () => m.uiSnoozeTonight(),
  tomorrow: () => m.uiSnoozeTomorrow(),
};

/**
 * The time menu of Snooze (docs/card-threads.md, "Snooze"): the choices offered now,
 * each with the clock time the card comes back, in this screen's time zone.
 * Tonight is left out from 8:00 PM, so its time is never in the past.
 */
export function SnoozeMenu() {
  const open = useShellStore((s) => s.snoozeMenu);
  const snoozeCard = useShellStore((s) => s.snoozeCard);
  const close = useShellStore((s) => s.closeSnoozeMenu);
  const now = Date.now();
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const items = snoozeOffered(now, zone).map((choice) => {
    const at = snoozeAt(choice, now, zone);
    return {
      id: choice,
      label: LABELS[choice](),
      ...(at === undefined
        ? {}
        : { detail: formatTime(at, { hour: "numeric", minute: "2-digit" }) }),
      onSelect: () => {
        if (open) void snoozeCard(open.cardId, choice);
      },
    };
  });
  return (
    <PointMenu label={m.uiSnoozeMenuLabel()} items={items} at={open?.at ?? null} onClose={close} />
  );
}

/** The time menu opens at a press, else over the corner's minus, else mid-window; a held entry or ended card takes none. */
export function useSnoozeOpener(card: { id: string; ended?: unknown; held: boolean } | undefined) {
  const openSnoozeMenu = useShellStore((s) => s.openSnoozeMenu);
  const snoozable = Boolean(card && !card.held && !card.ended);
  const openSnooze = (at?: { x: number; y: number }) => {
    if (!card || !snoozable) return;
    const minus = document
      .querySelector<HTMLElement>('[data-stage-entry="shown"] [data-card-leave]')
      ?.getBoundingClientRect();
    openSnoozeMenu(
      card.id,
      at ??
        (minus
          ? { x: minus.left, y: minus.bottom }
          : { x: window.innerWidth / 2, y: window.innerHeight / 2 }),
    );
  };
  return { snoozable, openSnooze };
}
