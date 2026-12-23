import {
  HAT_ACTION_KEYS,
  HAT_ACTIONS,
  HAT_COLOR_KEYS,
  HAT_COLORS,
  HAT_DEFAULT_SHAPE,
  HAT_SHAPE_KEYS,
  HAT_SHAPES,
  type HatAction,
  type HatColor,
  type HatShape,
  hatBox,
  hatKeyOf,
  parseHatStyle,
  resolveHatKeys,
  wearsShapes,
} from "@shared/hats";
import * as m from "@shared/i18n/messages.generated";
import type { RecordedKey } from "@shared/ipc";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useShellStore } from "../app/store";
import { onHatsMoved } from "../plugins/frames/frameHatsAsk";
import { useCursorlessEngine } from "./cursorlessEngineState";
import { runHatAction } from "./hatActions";
import { configureEngine, dropHats, forgetHats, type PlacedHat, placeAllHats } from "./hatAllocator";
import { fitHats, lineBoxes } from "./hatFit";
import {
  hasFramePages,
  pageIsLive,
  placeFramedHats,
  readFrameLines,
  unspaceFramePages,
} from "./hatFrames";
import { HatShapeSvg } from "./hatShapes";
import { type LineSpacing, spaceLinesForHats } from "./hatsLineHeight";
import {
  followRescan,
  type HatsView,
  hatReturnField,
  hatsActive,
  rescanHats,
  setTaking,
  useHats,
} from "./hatsState";
import { type HatLine, scanHatLines } from "./hatTargets";
import "./hats.css";

/** How soon after the page changes the hats are measured again, so typing and scrolling stay smooth. */
const RESCAN_MS = 120;

const ACTION_WORDS: Record<HatAction, () => string> = {
  take: m.hatsActionTake,
  copy: m.hatsActionCopy,
  bring: m.hatsActionBring,
  point: m.hatsActionPoint,
  follow: m.hatsActionFollow,
  chuck: m.hatsActionChuck,
  change: m.hatsActionChange,
};

const COLOR_WORDS: Record<HatColor, () => string> = {
  blue: m.hatsColorBlue,
  green: m.hatsColorGreen,
  red: m.hatsColorRed,
  pink: m.hatsColorPink,
  yellow: m.hatsColorYellow,
  userColor1: m.hatsColorUserColor1,
  userColor2: m.hatsColorUserColor2,
  userColor3: m.hatsColorUserColor3,
  userColor4: m.hatsColorUserColor4,
};

const SHAPE_WORDS: Record<Exclude<HatShape, "default">, () => string> = {
  bolt: m.hatsShapeBolt,
  curve: m.hatsShapeCurve,
  fox: m.hatsShapeFox,
  frame: m.hatsShapeFrame,
  play: m.hatsShapePlay,
  wing: m.hatsShapeWing,
  hole: m.hatsShapeHole,
  ex: m.hatsShapeEx,
  crosshairs: m.hatsShapeCrosshairs,
  eye: m.hatsShapeEye,
};

/** Whether a mutation is the overlay's own, or the scanner's measuring copy of a text box. */
function isOwn(record: MutationRecord): boolean {
  const own = (node: Node) =>
    node instanceof Element &&
    (node.hasAttribute("data-hats-overlay") || node.hasAttribute("data-hats-mirror"));
  const inside = (node: Node) =>
    (node instanceof Element ? node : node.parentElement)?.closest(
      "[data-hats-overlay], [data-hats-mirror]",
    ) != null;
  return (
    inside(record.target) ||
    (record.target === document.body && [...record.addedNodes, ...record.removedNodes].every(own))
  );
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
  const paneShapes = useShellStore((s) => s.hatsPaneShapes);
  const [hats, setHatsState] = useState<PlacedHat[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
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
  const held = useRef<RecordedKey[]>([]);
  const handleKey = useRef<((press: RecordedKey) => void) | null>(null);
  const spacing = useRef<LineSpacing | null>(null);
  /** Whether the spacing ended since the last round, which moved the lines as a change of it does. */
  const unspaced = useRef(false);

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
    /** The window's own hats over `framed`, measured now: the scan's measuring copies are gone before anything waits. */
    const place = (framed: HatLine[]) => {
      const focused = document.activeElement?.getBoundingClientRect();
      const at =
        focused && focused.width > 0
          ? { x: focused.left + focused.width / 2, y: focused.top + focused.height / 2 }
          : { x: window.innerWidth / 2, y: window.innerHeight / 2 };
      const scan = scanHatLines();
      try {
        const lines = [...scan.lines, ...framed].sort(
          (left, right) => left.top - right.top || left.left - right.left,
        );
        return { ...placeAllHats(lines, view.settings, at), text: lineBoxes(lines) };
      } finally {
        scan.release();
      }
    };
    // One round at a time: a page that answers late costs only its own hats,
    // since the window's hats show before any page is waited for.
    /** Only hats drawn whole stay: one over another hat, over a line of text or past the window's edge goes bare and leaves the allocation. */
    const fitted = (drawn: PlacedHat[], text: ReturnType<typeof lineBoxes>) => {
      // With no shape in use the hats are drawn as before, so none is sent bare.
      if (!wearsShapes(view.settings, paneShapes)) return drawn;
      const { kept, bare } = fitHats(
        drawn,
        view.settings,
        { width: window.innerWidth, height: window.innerHeight },
        text,
      );
      dropHats(bare);
      return kept;
    };
    const showKept = () => {
      const kept = {
        lines: pagesRef.current.lines.filter(pageIsLive),
        hats: pagesRef.current.hats.filter((hat) => pageIsLive(hat.line)),
      };
      const found = place(kept.lines);
      setHats(fitted([...found.placed, ...kept.hats], found.text));
    };
    const round = async () => {
      // The lines are spaced before each round reads them, so a hat is measured where it is drawn.
      const moved =
        spacing.current?.measure(view.settings, wearsShapes(view.settings, paneShapes)) ||
        unspaced.current;
      unspaced.current = false;
      // A text box that sizes its draft in pixels (ComposerField) refits to a
      // change of spacing from its own watch of the mark, and a height it sets
      // is no change the watch below sees. That watch's callback is a
      // microtask queued when the mark changed, ahead of this wait, so one
      // wait reads the draft's words where they end up.
      if (moved) await Promise.resolve();
      if (stopped) return;
      const pages = hasFramePages() ? readFrameLines(spacing.current?.leading() ?? null) : null;
      // The pages' last hats stay drawn and allocated until they answer, so a card's hat neither blinks nor changes letter; a closed card's go at once.
      showKept();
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
      setHats(fitted([...found.placed, ...inPages], found.text));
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
        if (running) showKept();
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
      // Hat mode freezes the hats, so a key never meets a hat that moved. It
      // freezes the page as it is now, not as the last scan, up to a rescan
      // delay ago, saw it; the keys wait until that read has landed.
      frozen.current = false;
      const release = () => {
        if (stopped) return;
        frozen.current = true;
        for (const press of held.current.splice(0)) handleKey.current?.(press);
      };
      void measure().then(release, release);
      return () => {
        followRescan(null, null);
        stopped = true;
        for (const done of waiters.splice(0)) done();
      };
    }
    const soon = () => {
      if (timer === undefined) timer = window.setTimeout(() => void measure(), RESCAN_MS);
    };
    void measure();
    const observer = new MutationObserver((records) => {
      if (!records.every(isOwn)) soon();
    });
    observer.observe(document.body, { subtree: true, childList: true, characterData: true });
    const offMoved = onHatsMoved(soon);
    window.addEventListener("scroll", soon, true);
    window.addEventListener("resize", soon);
    document.addEventListener("input", soon, true);
    // Transitions and animations move words without touching the document.
    document.addEventListener("transitionend", soon, true);
    document.addEventListener("animationend", soon, true);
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
      if (timer !== undefined) window.clearTimeout(timer);
    };
import { configureEngine, dropHats, forgetHats, type PlacedHat, placeAllHats } from "./hatAllocator";
import { fitHats, lineBoxes } from "./hatFit";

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
      if (press.key === "Escape") {
        set(null);
        return;
      }
      if (press.key === "Backspace") {
        set({ ...now, typed: [...now.typed].slice(0, -1).join("") });
        return;
      }
      const key = hatKeyOf(press);
      if (!key) return;
      if (key.kind === "action") {
        const action = HAT_ACTIONS.find(
          (a) => HAT_ACTION_KEYS[a] !== "" && HAT_ACTION_KEYS[a] === key.letter,
        );
        if (action && now.typed === "") set({ action, typed: "" });
        return;
      }
      const typed = now.typed + key.char;
      const found = resolveHatKeys(typed, hatsRef.current);
      if (found.kind === "more") {
        set({ ...now, typed });
        return;
      }
      if (found.kind === "none") {
        setNotice(m.hatsNoHat({ keys: typed }));
        set({ ...now, typed: "" });
        return;
      }
      set(null);
      const outcome = runHatAction(now.action, found.hat, hatReturnField());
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
    const timer = window.setTimeout(() => setNotice(null), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const legend = useMemo(
    () => [
      ...HAT_COLORS.filter((color) => view.settings.colors[color]).map((color) => ({
        keys: HAT_COLOR_KEYS[color].toUpperCase(),
        word: COLOR_WORDS[color](),
      })),
      ...HAT_SHAPES.filter(
        (shape): shape is Exclude<HatShape, "default"> =>
          shape !== HAT_DEFAULT_SHAPE && view.settings.shapes[shape],
      ).map((shape) => ({
        keys: HAT_SHAPE_KEYS[shape].toUpperCase(),
        word: SHAPE_WORDS[shape](),
      })),
    ],
    [view.settings.colors, view.settings.shapes],
  );

  if (!active) return null;
  const { sizeAdjustment, verticalOffset } = view.settings;
  return (
    <div className="hats-overlay" data-hats-overlay="" aria-hidden={taking ? undefined : true}>
      {hats.map((hat) => {
        const style = parseHatStyle(hat.style);
        const shaped = style !== null && style.shape !== "default";
        const box = hatBox(hat.fontPx, { sizeAdjustment, verticalOffset }, shaped, hat.x, hat.y);
        return (
          <span
            key={hat.id}
            className="hats-hat"
            data-hat={`${hat.style}-${hat.grapheme}`}
            data-hat-word={hat.word}
            data-shape={style?.shape}
            style={{
              left: box.left,
              top: box.top,
              width: box.width,
              height: box.height,
              ["--hat-color" as string]: `var(--hat-${style?.color ?? "default"})`,
            }}
          >
            <HatShapeSvg shape={style?.shape} />
          </span>
        );
      })}
      {(taking || notice) && (
        <div className="hats-status" data-hats-status="" role="status">
          <div>
            {notice ?? m.hatsModeLine({ action: ACTION_WORDS[taking?.action ?? "take"]() })}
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
