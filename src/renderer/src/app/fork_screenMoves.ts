import {
  decodeMove,
  MOVE_WORDS,
  type PlaceAnswer,
  SCREEN_MOVE_COMMANDS,
  type ScreenMove,
} from "@shared/fork_screenMoves";
import { type CardViewAsk, viewAsked, viewsAs } from "@shared/fork_screenView";
import { WINDOW_RUN_WORDS, type WindowRunResult } from "@shared/windowRun";
import { releaseReadingAnchor } from "../cards/cardMaximize";
import { holdPoint, releaseHeldPoint } from "../cards/fork_heldPoint";
import { taskKeyIndex } from "../cards/taskLinks";
import { notePutBack, pinHeld, pinnedNow, setPin, startPinGuard } from "./fork_screenPin";
import {
  headingsOf,
  nextFrame,
  placeWith,
  pointNow,
  type Reading,
  readingOf,
  readingSettled,
  scrollTo,
  targetOf,
} from "./fork_screenPlace";
import { cardStageUp, shownCardView } from "./fork_shownCardView";
import { goToPlace, noPlaceWords, placeExists, taskNamed } from "./goTo";
import { frontCardOf, frontRecordOf } from "./screenReport";
import { useShellStore } from "./store";

/**
 * A screen move asked from outside this window or web view page
 * (docs/screens.md, "Moving what a screen shows"): show a card or a task's
 * record, size the card and open a picture of it, read the place in the front
 * one, scroll to a point. They reach a
 * window or page the way every window run does, as a `screen.*` command whose
 * target carries the move, and each answers in `value`.
 */

const ran = (value?: PlaceAnswer, message: string = WINDOW_RUN_WORDS.ran): WindowRunResult => ({
  ran: true,
  message,
  ...(value ? { value } : {}),
});
const refused = (message: string, why?: "unknown"): WindowRunResult => ({
  ran: false,
  message: message.slice(0, 400),
  ...(why ? { why } : {}),
});

const RECORD_TABS = new Set(["info", "timeline", "cards", "files", "activity"]);
const FRONT_WAIT_MS = 2000;
/** Under the 5 seconds a window or page has to answer a run (`WINDOW_RUN_WAIT_MS`). */
const MOVE_DEADLINE_MS = 4500;
/** How long a size or a picture takes to show once asked: a diagram is drawn before its viewer opens. */
const VIEWED_WAIT_MS = 1500;
const HEADING_TRIES = 6;
const HEADING_RETRY_MS = 200;

function frontNow(): PlaceAnswer["front"] {
  const state = useShellStore.getState();
  const card = frontCardOf(state);
  if (card) return { card };
  const record = frontRecordOf(state);
  return record ? { task: taskKeyIndex.keyOf(record.task) ?? record.task, tab: record.tab } : null;
}

/** What a place read answers now, with the headings when asked. */
async function placeNow(
  headings: boolean,
  reading: Reading | null = readingOf(),
): Promise<PlaceAnswer> {
  const front = frontNow();
  const view = (front?.card && shownCardView(front.card)?.read()) || null;
  if (!reading || !front)
    return { place: null, front, pinned: pinnedNow(), view, ...(headings ? { headings: [] } : {}) };
  const read = await headingsOf(reading);
  const place = placeWith(reading.scroller, read);
  return {
    place,
    front,
    pinned: pinnedNow(),
    view,
    ...(headings
      ? {
          headings: read.map((one) => ({
            text: one.text,
            level: one.level,
            ...(one.fraction !== undefined ? { fraction: one.fraction } : {}),
            ...(one.anchor ? { anchor: one.anchor } : {}),
          })),
        }
      : {}),
  };
}

/** Waits until `there`, or for `ms`; answers whether it came. */
async function until(there: () => boolean, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (!there() && Date.now() < end) await new Promise((resolve) => setTimeout(resolve, 40));
  return there();
}

/** Waits for the front to show `pin`'s place: a view the move just went to draws on the next frames. */
async function untilFront(pin: { card: string } | { task: string; tab?: string }): Promise<void> {
  await until(() => {
    const state = useShellStore.getState();
    if ("card" in pin) return frontCardOf(state) === pin.card;
    const record = frontRecordOf(state);
    return record?.task === pin.task && (pin.tab === undefined || record.tab === pin.tab);
  }, FRONT_WAIT_MS);
  // The reading area draws a frame after the front changes.
  await nextFrame();
}

/** Waits until the stage has drawn `card`, when it lends the card's view; at once with no stage up to draw it. */
const untilDrawn = (card: string) =>
  until(() => shownCardView(card) !== null || !cardStageUp(), FRONT_WAIT_MS);

/** Sizes the shown card, or opens or closes what stands over it; the refusal in words, or null once it is so. */
async function viewCard(card: string, ask: CardViewAsk): Promise<WindowRunResult | null> {
  const shown = shownCardView(card);
  if (!shown) return refused(MOVE_WORDS.notViewed);
  if (ask.picture === null) shown.closeOpen();
  if (ask.maximized !== undefined) {
    // An earlier move's point was a place in the words at the old size.
    releaseHeldPoint();
    shown.size(ask.maximized);
  }
  if (typeof ask.picture === "number" && !(await shown.openPicture(ask.picture)))
    return refused(MOVE_WORDS.noPicture(ask.picture), "unknown");
  const asAsked = () => {
    const now = shownCardView(card)?.read();
    return now !== undefined && viewsAs(now, ask);
  };
  return (await until(asAsked, VIEWED_WAIT_MS)) ? null : refused(MOVE_WORDS.notViewed);
}

async function show(move: Extract<ScreenMove, { move: "show" }>): Promise<WindowRunResult> {
  const held = pinHeld();
  if (held && held.by !== move.by) return refused(MOVE_WORDS.pinnedBy(held.by));
  if ((move.card === undefined) === (move.task === undefined))
    return refused(MOVE_WORDS.needsCardOrTask, "unknown");
  const view = viewAsked(move);
  if (view && move.card === undefined) return refused(MOVE_WORDS.viewNeedsCard, "unknown");
  const shell = useShellStore.getState();
  const before = JSON.stringify(frontNow());
  let landed: { card: string } | { task: string; tab: string };
  if (move.card !== undefined) {
    if (!placeExists("card", move.card))
      return refused(WINDOW_RUN_WORDS.noTarget("card", move.card), "unknown");
    const words = noPlaceWords("card", move.card);
    if (words !== null) return refused(words);
    landed = { card: move.card };
  } else {
    const task = await taskNamed(move.task as string);
    if (!task) return refused(WINDOW_RUN_WORDS.noTarget("task", move.task as string), "unknown");
    const tab = move.tab ?? "info";
    if (!RECORD_TABS.has(tab) && tab !== "crewmate" && tab !== "browser")
      return refused(MOVE_WORDS.noTab(tab), "unknown");
    landed = { task: task.id, tab };
  }
  // The pin is set or lifted before the front moves, or its guard would put the old place back over this show.
  if (move.pin === true)
    setPin(
      "card" in landed
        ? { by: move.by, card: landed.card }
        : { by: move.by, task: landed.task, tab: landed.tab },
    );
  else if (held) setPin(null);
  if ("card" in landed) {
    if (!goToPlace("card", landed.card))
      return refused(WINDOW_RUN_WORDS.notRun(SCREEN_MOVE_COMMANDS.show));
  } else {
    if (shell.view !== "home") shell.setView("home");
    if (landed.tab === "crewmate") shell.openCrewmateView(landed.task);
    else if (landed.tab === "browser") shell.openBrowserView(landed.task);
    else shell.openRecord(landed.task, undefined, landed.tab as "info");
  }
  await untilFront(landed);
  if ("card" in landed && frontNow()?.card === landed.card) await untilDrawn(landed.card);
  // The size comes before the point, which is a place in the words at that size, and the picture last, over both.
  const { picture, ...size } = view ?? {};
  const first: CardViewAsk = { ...size, ...(picture === null ? { picture } : {}) };
  if ("card" in landed && Object.keys(first).length > 0) {
    const refusal = await viewCard(landed.card, first);
    if (refusal) return refusal;
    await nextFrame();
  }
  // A point is a place in the words as they end up drawn, and so is the place answered.
  if (size.maximized !== undefined || JSON.stringify(frontNow()) !== before) await readingSettled();
  if (move.at) {
    const scrolled = await scroll({
      move: "scroll",
      by: move.by,
      to: move.at,
      ...(move.instant ? { instant: true } : {}),
    });
    if (!scrolled.ran) return scrolled;
  }
  if ("card" in landed && typeof picture === "number") {
    const refusal = await viewCard(landed.card, { picture });
    if (refusal) return refusal;
  }
  return ran(await placeNow(false), MOVE_WORDS.shown);
}

async function scroll(move: Extract<ScreenMove, { move: "scroll" }>): Promise<WindowRunResult> {
  const reading = readingOf();
  if (!reading || !frontNow()) return refused(MOVE_WORDS.nothingFront);
  // A place held since the card changed size, or an earlier move's point, would pull the scroll back to it.
  releaseReadingAnchor();
  releaseHeldPoint();
  let target = await targetOf(reading, move.to);
  // A card's page draws a moment after it comes to the front, so its headings may not be there yet.
  for (
    let tries = 0;
    "missing" in target && !("fraction" in move.to || "edge" in move.to) && tries < HEADING_TRIES;
    tries++
  ) {
    await new Promise((resolve) => setTimeout(resolve, HEADING_RETRY_MS));
    target = await targetOf(reading, move.to);
  }
  if ("missing" in target)
    return refused(
      target.missing === "heading"
        ? MOVE_WORDS.noPoint("heading" in move.to ? move.to.heading : "")
        : MOVE_WORDS.noAnchor("anchor" in move.to ? move.to.anchor : ""),
      "unknown",
    );
  if (reading.scroller) {
    const { stopped } = await scrollTo(reading.scroller, target.to, move.instant === true);
    if (!stopped) await holdPoint(reading.scroller, () => pointNow(reading, move.to));
  }
  // The mark outlives the scroll by its own moment, so the person sees where it landed.
  target.mark?.();
  return ran(await placeNow(false, reading), MOVE_WORDS.scrolled);
}

/** Answers one screen move. */
export async function answerScreenMove(
  command: string,
  target: string | undefined,
): Promise<WindowRunResult> {
  const move = decodeMove(target);
  if (!move) return refused(MOVE_WORDS.notMoved, "unknown");
  if (SCREEN_MOVE_COMMANDS[move.move] !== command) return refused(MOVE_WORDS.notMoved, "unknown");
  // One deadline for the whole move: the window waits MOVE_DEADLINE_MS' worth of its own for an answer.
  const done =
    move.move === "show"
      ? show(move)
      : move.move === "scroll"
        ? scroll(move)
        : placeNow(move.headings === true).then((value) => ran(value));
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<WindowRunResult>((resolve) => {
    timer = setTimeout(() => resolve(refused(MOVE_WORDS.slow)), MOVE_DEADLINE_MS);
  });
  try {
    return await Promise.race([done, late]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Keeps a pin in front: put back what the pin holds when something else takes
 * the front, once per change. Started with this screen's report.
 */
export function startScreenPins(): () => void {
  let putting = false;
  return startPinGuard((pin) => {
    if (putting) return;
    putting = true;
    notePutBack();
    const done = () => {
      putting = false;
    };
    if ("card" in pin) {
      goToPlace("card", pin.card);
      done();
      return;
    }
    const shell = useShellStore.getState();
    if (pin.tab === "crewmate") shell.openCrewmateView(pin.task);
    else if (pin.tab === "browser") shell.openBrowserView(pin.task);
    else shell.openRecord(pin.task, undefined, pin.tab as "info");
    done();
  });
}
