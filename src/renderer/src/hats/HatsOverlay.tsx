import {
  emptyBoxMode,
  HAT_FONT_SHARE,
  hatLift,
  hatModeStep,
  hatSize,
  parseHatStyle,
} from "@shared/hats";
import { HAT_ACTION_WORDS, hatLegend } from "@shared/hatWords";
import * as m from "@shared/i18n/messages.generated";
import type { RecordedKey } from "@shared/ipc";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useShellStore } from "../app/store";
import { onHatsMoved } from "../plugins/frames/frameHatsAsk";
import { useCursorlessEngine } from "./cursorlessEngineState";
import { carriersOfHat, hatPinner, hatShifts } from "./fork_hatsFollow";
import { hatTracks, inContent, trackSlot } from "./fork_hatTracks";
import { isHatsOwnMutation } from "./fork_ownMutation";
import { runHatAction } from "./hatActions";
import { configureEngine, forgetHats, type PlacedHat, placeAllHats } from "./hatAllocator";
import {
  hasFramePages,
  pageIsLive,
  placeFramedHats,
  readFrameLines,
  unspaceFramePages,
} from "./hatFrames";
import { type LineSpacing, spaceLinesForHats } from "./hatsLineHeight";
import {
  clearHatNotice,
  followRescan,
  type HatsView,
  hatReturnField,
  hatsActive,
  rescanHats,
  setTaking,
  useHats,
} from "./hatsState";
import { elementAt, type HatLine, inReadingOrder, scanHatLines } from "./hatTargets";
import "./hats.css";

/** How soon after the page changes the hats are measured again, so typing and scrolling stay smooth. */
const RESCAN_MS = 120;

/** How wide a hat is, and how far above its letter's top it sits. */
function hatBox(hat: PlacedHat, settings: HatsView["settings"]): { size: number; lift: number } {
  return {
    size: hatSize(hat.fontPx * HAT_FONT_SHARE, settings.sizeAdjustment),
    lift: hatLift(hat.fontPx, settings.verticalOffset),
  };
}

/** The empty text box whose name or tag the overlay writes inside it: a box that shows a hint of its own needs none. */
function namedBox(hat: PlacedHat): NonNullable<HatLine["empty"]> | null {
  const empty = hat.line.empty;
  return empty && empty.kind !== "hint" ? empty : null;
}

/**
 * The one overlay that draws every hat (docs/hats.md). It exists only while
 * Cursorless is on and hats show, scans the window's words on change, and
 * while hat mode is on it freezes the hats and reads the keys that name one.
 */
export function HatsOverlay() {
  const view = useHats();
  const engine = useCursorlessEngine().settings;
  const active = hatsActive(view);
  const spaced = useShellStore((s) => s.hatsLineHeight);
  const [hats, setHatsState] = useState<PlacedHat[]>([]);
  const [keyNotice, setNotice] = useState<string | null>(null);
  const commandNotice = view.notice;
  const notice = keyNotice ?? commandNotice?.words ?? null;
  const isTaking = view.taking !== null;
  const hatsRef = useRef<PlacedHat[]>([]);
  /** The page lines and hats of the last round that landed, kept on screen and in the allocation while the next round waits for the pages. */
  const pagesRef = useRef<{ lines: HatLine[]; hats: PlacedHat[] }>({ lines: [], hats: [] });
  /** Sets the hats drawn, and the ones the keys resolve against, in one step: the keys never wait for a render. */
  const setHats = useCallback((next: PlacedHat[]) => {
    hatsRef.current = next;
    setHatsState(next);
  }, []);
  const taking = view.taking;
  const takingRef = useRef(taking);
  takingRef.current = taking;
  /** Hat mode's keys wait here until the freezing read lands, and `handleKey` takes them then. */
  const frozen = useRef(false);
  /**
   * The same moment drawn as `data-hats-frozen`: until it, a page's hats are
   * its last read's, which the frozen hats can give to other words. Reset as
   * hat mode ends, so the next hat mode starts without it.
   */
  const [frozenShown, setFrozenShown] = useState(false);
  const held = useRef<RecordedKey[]>([]);
  const handleKey = useRef<((press: RecordedKey) => void) | null>(null);
  const spacing = useRef<LineSpacing | null>(null);
  /** Whether the spacing ended since the last round, which moved the lines as a change of it does. */
  const unspaced = useRef(false);
  const layer = useRef<HTMLDivElement>(null);
  /** The hats the layer draws, in the order of its hat elements. */
  const drawn = useRef<PlacedHat[]>([]);

  // The browser moves each hat with the scrollers that carry its word, in the
  // scroll's own frame (fork_hatTracks.ts). On each scroll event the overlay
  // adds what else moved the word, such as a header that stuck, and hides a
  // hat whose word went out of sight (fork_hatsFollow.ts). The styles are set
  // here, not rendered: a scroll sends an event every frame, and a render of
  // every hat each frame would cost more than the move. Held hats follow too,
  // in hat mode and while a command holds the rounds, since a move keeps every
  // hat's letter.
  const follow = useCallback(() => {
    const overlay = layer.current;
    if (!overlay) return;
    const shifts = hatShifts(drawn.current);
    hatTracks(overlay).follow();
    const elements = overlay.querySelectorAll<HTMLElement>(":scope > [data-hat]");
    const names = overlay.querySelectorAll<HTMLElement>(":scope > [data-hats-label]");
    let named = 0;
    drawn.current.forEach((hat, at) => {
      const shift = shifts[at] ?? null;
      const moved = shift !== null && (shift.x !== 0 || shift.y !== 0);
      // The name in an empty box goes where its hat goes.
      for (const part of [elements[at], namedBox(hat) ? names[named++] : undefined]) {
        if (!part) continue;
        part.style.translate = moved ? `${shift.x}px ${shift.y}px` : "";
        part.style.visibility = shift?.shown === false ? "hidden" : "";
      }
    });
  }, []);
  // A round's hats were measured before they render, and a scroll may come between.
  useLayoutEffect(() => {
    drawn.current = hats;
    if (layer.current)
      hatTracks(layer.current).draw(
        hats.map((hat) => {
          const { size, lift } = hatBox(hat, view.settings);
          return { carriers: carriersOfHat(hat), reach: size + lift };
        }),
      );
    follow();
  }, [hats, follow, view.settings]);
  useEffect(() => {
    if (!active) return;
    window.addEventListener("scroll", follow, { capture: true, passive: true });
    return () => window.removeEventListener("scroll", follow, { capture: true });
  }, [active, follow]);

  // The spacing has an effect of its own, declared before the scan's so it is
  // in place for the scan's first round: hat mode and the hat settings re-run
  // the scan, and taking the spacing away and back there would lay the whole
  // window out twice and pull a list held at its end off its foot. A face that
  // finishes loading measures again without holding the rounds, as a command's
  // read would.
  useEffect(() => {
    if (!active || !spaced) return;
    const lines = spaceLinesForHats(() => void rescanHats(false));
    spacing.current = lines;
    return () => {
      spacing.current = null;
      unspaced.current = true;
      lines.end();
      // A page reads the spacing with the window's next read of its lines,
      // and hats hidden or Cursorless off read none.
      unspaceFramePages();
    };
  }, [active, spaced]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a change of spacing moves every word, so the hats are scanned again at once.
  useEffect(() => {
    // Before the hidden case returns: spoken commands run on the same engine while hats are hidden.
    configureEngine(engine);
    if (!active) {
      forgetHats();
      pagesRef.current = { lines: [], hats: [] };
      setHats([]);
      return;
    }
    let timer: number | undefined;
    let stopped = false;
    let running = false;
    let again = false;
    /**
     * The window's own hats over `framed`, measured now: the scan's measuring copies are gone before anything waits.
     * `interim` while the pages' read is still to come (`allocateOver`).
     */
    const place = (framed: HatLine[], interim = false) => {
      const focused = document.activeElement?.getBoundingClientRect();
      const at =
        focused && focused.width > 0
          ? { x: focused.left + focused.width / 2, y: focused.top + focused.height / 2 }
          : { x: window.innerWidth / 2, y: window.innerHeight / 2 };
      const scan = scanHatLines(document.body, emptyBoxMode(view.settings));
      try {
        const found = placeAllHats(
          inReadingOrder([...scan.lines, ...framed]),
          view.settings,
          at,
          interim,
        );
        const pin = hatPinner();
        for (const hat of found.placed) {
          const element = hat.line.field ?? elementAt(hat.line, hat.from);
          if (element) pin(hat, element);
        }
        return found;
      } finally {
        scan.release();
      }
    };
    // One round at a time: a page that answers late costs only its own hats,
    // since the window's hats show before any page is waited for.
    const showKept = (interim: boolean) => {
      const kept = {
        lines: pagesRef.current.lines.filter(pageIsLive),
        hats: pagesRef.current.hats.filter((hat) => pageIsLive(hat.line)),
      };
      setHats([...place(kept.lines, interim).placed, ...kept.hats]);
    };
    const round = async () => {
      // The lines are spaced before each round reads them, so a hat is measured where it is drawn.
      const moved = spacing.current?.measure(view.settings) || unspaced.current;
      unspaced.current = false;
      // A text box that sizes its draft in pixels (ComposerField) refits to a
      // change of spacing from its own watch of the mark, and a height it sets
      // is no change the watch below sees. That watch's callback is a
      // microtask queued when the mark changed, ahead of this wait, so one
      // wait reads the draft's words where they end up.
      if (moved) await Promise.resolve();
      if (stopped) return;
      const pages = hasFramePages()
        ? readFrameLines(spacing.current?.leading() ?? null, emptyBoxMode(view.settings))
        : null;
      // The pages' last hats stay drawn and allocated until they answer, so a card's hat neither blinks nor changes letter; a closed card's go at once.
      showKept(pages !== null);
      if (!pages) {
        pagesRef.current = { lines: [], hats: [] };
        return;
      }
      const framed = await pages;
      if (stopped) return;
      const found = place(framed);
      const inPages = await placeFramedHats(found.framed);
      if (stopped) return;
      pagesRef.current = { lines: framed, hats: inPages };
      setHats([...found.placed, ...inPages]);
    };
    let loop: Promise<void> = Promise.resolve();
    // A running command's hats name the pages' latest read, so rounds wait for the command to end; one that asks waits for the round after its call only.
    let commandHolds = false;
    let owed = false;
    const waiters: (() => void)[] = [];
    const start = (): Promise<void> => {
      timer = undefined;
      if (running) {
        again = true;
        return loop;
      }
      running = true;
      loop = (async () => {
        try {
          do {
            again = false;
            const mine = waiters.splice(0);
            try {
              await round();
            } finally {
              for (const done of mine) done();
            }
          } while (again && !stopped && (!commandHolds || waiters.length > 0));
        } finally {
          running = false;
        }
      })();
      return loop;
    };
    const measure = (): Promise<void> => {
      if (commandHolds) {
        owed = true;
        return Promise.resolve();
      }
      return start();
    };
    followRescan(
      (hold) => {
        if (!hold) return measure();
        commandHolds = true;
        const landed = new Promise<void>((done) => waiters.push(done));
        // The window's own words are measured now, even while a page round waits.
        if (running) showKept(true);
        void start();
        return landed;
      },
      () => {
        commandHolds = false;
        if (owed) {
          owed = false;
          void measure();
        }
      },
    );
    if (isTaking) {
      // Hat mode freezes the hats, so a key never meets a hat that changed
      // its word or letter. It freezes the page as it is now, not as the last
      // scan, up to a rescan delay ago, saw it; the keys wait until that read
      // has landed.
      frozen.current = false;
      const release = () => {
        if (stopped) return;
        frozen.current = true;
        setFrozenShown(true);
        for (const press of held.current.splice(0)) handleKey.current?.(press);
      };
      void measure().then(release, release);
      return () => {
        followRescan(null, null);
        stopped = true;
        setFrozenShown(false);
        for (const done of waiters.splice(0)) done();
      };
    }
    const soon = () => {
      if (timer === undefined) timer = window.setTimeout(() => void measure(), RESCAN_MS);
    };
    void measure();
    const observer = new MutationObserver((records) => {
      if (!records.every(isHatsOwnMutation)) soon();
    });
    observer.observe(document.body, { subtree: true, childList: true, characterData: true });
    const offMoved = onHatsMoved(soon);
    window.addEventListener("scroll", soon, true);
    window.addEventListener("resize", soon);
    document.addEventListener("input", soon, true);
    // Transitions and animations move words without touching the document.
    document.addEventListener("transitionend", soon, true);
    document.addEventListener("animationend", soon, true);
    // Hats rank from the cursor, so a cursor that moves or a focus that moves ranks them again.
    document.addEventListener("selectionchange", soon);
    document.addEventListener("focusin", soon, true);
    document.addEventListener("focusout", soon, true);
    return () => {
      followRescan(null, null);
      stopped = true;
      for (const done of waiters.splice(0)) done();
      observer.disconnect();
      offMoved();
      window.removeEventListener("scroll", soon, true);
      window.removeEventListener("resize", soon);
      document.removeEventListener("input", soon, true);
      document.removeEventListener("transitionend", soon, true);
      document.removeEventListener("animationend", soon, true);
      document.removeEventListener("selectionchange", soon);
      document.removeEventListener("focusin", soon, true);
      document.removeEventListener("focusout", soon, true);
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [active, view.settings, engine, isTaking, setHats, spaced]);

  useEffect(() => {
    if (!isTaking) return;
    setNotice(null);
    // Hat mode records every key in the main process, so these arrive before
    // any page, frame or preset window key could take them.
    const set = (next: HatsView["taking"]) => {
      // Keys that arrive in a burst each meet the state the one before left.
      takingRef.current = next;
      setTaking(next);
    };
    const handle = (press: RecordedKey) => {
      const now = takingRef.current;
      if (!now) return;
      const step = hatModeStep(now, press, hatsRef.current);
      if (step.kind === "ignore") return;
      if (step.kind === "leave") {
        set(null);
        return;
      }
      if (step.kind === "wait") {
        set(step.taking);
        return;
      }
      if (step.kind === "none") {
        setNotice(m.hatsNoHat({ keys: step.keys }));
        set(step.taking);
        return;
      }
      set(null);
      const outcome = runHatAction(step.action, step.hat, hatReturnField());
      if ("refused" in outcome) setNotice(outcome.refused);
      else outcome.later?.then((failed) => failed && setNotice(failed));
    };
    handleKey.current = handle;
    const offKeys = window.infinitary.keyboard.onRecorded((press) => {
      // Escape leaves at once, however long a page takes to answer.
      if (press.key === "Escape") held.current = [];
      if (!frozen.current && press.key !== "Escape") held.current.push(press);
      else handle(press);
    });
    const leave = () => setTaking(null);
    window.addEventListener("blur", leave);
    return () => {
      offKeys();
      handleKey.current = null;
      held.current = [];
      window.removeEventListener("blur", leave);
    };
  }, [isTaking]);

  useEffect(() => {
    if (!notice) return;
    const version = commandNotice?.version;
    const timer = window.setTimeout(() => {
      setNotice(null);
      clearHatNotice(version);
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [notice, commandNotice?.version]);

  const legend = useMemo(() => hatLegend(view.settings), [view.settings]);

  // A refused command still says so with its hats hidden: Cursorless is on and its scopes work.
  if (!active && !commandNotice) return null;
  if (!active)
    return (
      <div className="hats-overlay" data-hats-overlay="">
        <div className="hats-status" data-hats-status="" role="status">
          <div>{notice}</div>
        </div>
      </div>
    );
  return (
    <div
      ref={layer}
      className="hats-overlay"
      data-hats-overlay=""
      data-hats-frozen={taking && frozenShown ? "" : undefined}
      aria-hidden={taking ? undefined : true}
    >
      {hats.map((hat) => {
        const empty = namedBox(hat);
        if (!empty) return null;
        const carriers = carriersOfHat(hat);
        const content = inContent(carriers);
        return (
          <span
            key={`label-${hat.id}`}
            slot={trackSlot(carriers)}
            className="hats-label"
            data-hats-label={empty.kind}
            style={{
              left: hat.line.left + content.x,
              top: hat.line.top + content.y,
              maxWidth: empty.width || undefined,
              fontSize: hat.line.fontPx,
              fontFamily: empty.fontFamily,
              lineHeight: `${empty.height}px`,
            }}
          >
            {hat.line.text}
          </span>
        );
      })}
      {hats.map((hat) => {
        const style = parseHatStyle(hat.style);
        const { size, lift } = hatBox(hat, view.settings);
        const carriers = carriersOfHat(hat);
        const content = inContent(carriers);
        return (
          <span
            key={hat.id}
            slot={trackSlot(carriers)}
            className="hats-hat"
            data-hat={`${hat.style}-${hat.grapheme}`}
            data-hat-word={hat.word}
            data-shape={style?.shape}
            style={{
              left: hat.x - size / 2 + content.x,
              top: hat.y - size - lift + content.y,
              width: size,
              height: size * 0.7,
              ["--hat-color" as string]: `var(--hat-${style?.color ?? "default"})`,
            }}
          />
        );
      })}
      {(taking || notice) && (
        <div className="hats-status" data-hats-status="" role="status">
          <div>
            {notice ?? m.hatsModeLine({ action: HAT_ACTION_WORDS[taking?.action ?? "take"]() })}
          </div>
          {taking && (
            <div className="hats-legend" data-hats-legend="">
              {legend.map((item) => (
                <span key={item.keys + item.word}>
                  <kbd>⇧{item.keys}</kbd> {item.word}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
