import type { Card } from "@shared/cards";
import {
  SCREEN_STEP_PHONE,
  SCREEN_STEP_TASK_BROWSER,
  screenStepOpenKind,
} from "@shared/fork_screenStep";
import { formatNumber } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import { useState, useSyncExternalStore } from "react";
import { markedCards, screenStepsMode } from "../app/fork_screenSteps";
import { stackOf } from "../app/stack";
import { useShellStore } from "../app/store";
import { copyText } from "../clipboard";
import { Button, MicroLabel } from "../design";
import { thisDesktop } from "../design/core/desktop";

/** A place in the window's words: the task browser and the phone from the catalog, a computer by its own name. */
export function placeWords(where: string): string {
  return where === SCREEN_STEP_TASK_BROWSER
    ? m.cardScreenStepWhereBrowser()
    : where === SCREEN_STEP_PHONE
      ? m.cardScreenStepWherePhone()
      : where;
}

/**
 * The words of a card's screen step in its head (docs/card-authoring.md, "A
 * card for the captain's screen"): "Screen step" and MacBook, and, while the
 * Screen steps queue is on, where the card stands in it. Undefined for an
 * unmarked card and while the Settings switch is off.
 */
export function useScreenStepHead(card: Card): { tag: string; position?: string } | undefined {
  const shown = useShellStore((s) => s.screenSteps);
  const inQueue = useSyncExternalStore(
    screenStepsMode.subscribe,
    screenStepsMode.on,
    screenStepsMode.on,
  );
  const position = useShellStore((s) => {
    if (!inQueue || !card.screenStep) return undefined;
    const marked = markedCards(
      stackOf(s).flatMap((entry) => ("title" in entry ? [entry as Card] : [])),
      s.heldBackCardIds,
    );
    const at = marked.findIndex((entry) => entry.id === card.id);
    return at < 0
      ? undefined
      : m.cardScreenStepsBanner({
          position: formatNumber(at + 1),
          count: formatNumber(marked.length),
        });
  });
  if (!shown || !card.screenStep) return undefined;
  return {
    tag: m.cardScreenStep({ where: placeWords(card.screenStep.where) }),
    ...(position ? { position } : {}),
  };
}

/**
 * What the captain does on the screen: the line saying why only they can, and
 * the exact place to open - a page, a System Settings pane on a Mac's window,
 * or a command to copy. A task browser step opens through the card's own
 * browser button, so this strip leaves its address out.
 */
export function ScreenStepStrip({ card }: { card: Card }) {
  const shown = useShellStore((s) => s.screenSteps);
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  const step = card.screenStep;
  if (!shown || !step) return null;
  const open = step.open;
  const kind = open ? screenStepOpenKind(open) : undefined;
  const onMac = thisDesktop().mac;
  const canOpen =
    open !== undefined &&
    step.where !== SCREEN_STEP_TASK_BROWSER &&
    (kind === "page" || (kind === "pane" && onMac));
  return (
    <div
      data-card-screen-step-strip={step.kind}
      style={{
        display: "flex",
        alignItems: "center",
        gap: "var(--space-3)",
        minWidth: 0,
        fontSize: "var(--text-xs)",
      }}
    >
      <MicroLabel style={{ flexShrink: 0 }}>
        {m.cardScreenStep({ where: placeWords(step.where) })}
      </MicroLabel>
      <span
        data-screen-step-why=""
        style={{ flex: 1, minWidth: 0, color: "var(--fg-2)", overflowWrap: "anywhere" }}
      >
        {step.whyOnlyYou}
        {kind === "command" && open && (
          <>
            {" "}
            <code data-screen-step-command="" style={{ fontFamily: "var(--font-mono)" }}>
              {open}
            </code>
          </>
        )}
      </span>
      {canOpen && open && (
        <Button
          variant="secondary"
          size="sm"
          style={{ flexShrink: 0 }}
          onClick={() => {
            setFailed(false);
            void window.infinitary.app.openExternal(open).then(
              (result) => setFailed(result.ok === false),
              () => setFailed(true),
            );
          }}
        >
          {kind === "pane" ? m.cardScreenStepOpenPane() : m.cardFileOpen()}
        </Button>
      )}
      {kind === "command" && open && (
        <Button
          variant="secondary"
          size="sm"
          style={{ flexShrink: 0 }}
          onClick={() => {
            void copyText(open).then(
              () => setCopied(true),
              () => setCopied(false),
            );
          }}
        >
          {copied ? m.cardNoteCopied() : m.cardNoteCopy()}
        </Button>
      )}
      {failed && <span role="status">{m.cardLinkRefused()}</span>}
    </div>
  );
}
