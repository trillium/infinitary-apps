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
  hatKeyOf,
  hatLift,
  hatSize,
  parseHatStyle,
  resolveHatKeys,
} from "@shared/hats";
import * as m from "@shared/i18n/messages.generated";
import { useEffect, useMemo, useRef, useState } from "react";
import { runHatAction } from "./hatActions";
import { forgetHats, type PlacedHat, placeHats } from "./hatAllocator";
import { placeFramedHats, readFrameLines } from "./hatFrames";
import { hatReturnField, hatsActive, setTaking, useHats } from "./hatsState";
import { scanHatLines } from "./hatTargets";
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
  const active = hatsActive(view);
  const [hats, setHats] = useState<PlacedHat[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const isTaking = view.taking !== null;
  const hatsRef = useRef(hats);
  hatsRef.current = hats;
  const taking = view.taking;
  const takingRef = useRef(taking);
  takingRef.current = taking;

  useEffect(() => {
    if (!active) {
      forgetHats();
      setHats([]);
      return;
    }
    let timer: number | undefined;
    let stopped = false;
    let round = 0;
    const measure = async () => {
      timer = undefined;
      const mine = ++round;
      const focused = document.activeElement?.getBoundingClientRect();
      const at =
        focused && focused.width > 0
          ? { x: focused.left + focused.width / 2, y: focused.top + focused.height / 2 }
          : { x: window.innerWidth / 2, y: window.innerHeight / 2 };
      // The pages of cards answer first: the window's own words are then
      // measured in one go, and a page that answers late costs only its own hats.
      const framed = await readFrameLines();
      if (stopped || mine !== round) return;
      const scan = scanHatLines();
      let found: ReturnType<typeof placeHats>;
      try {
        found = placeHats(
          [...scan.lines, ...framed].sort(
            (left, right) => left.top - right.top || left.left - right.left,
          ),
          view.settings,
          at,
        );
      } finally {
        scan.release();
      }
      const inPages = await placeFramedHats(found.framed);
      if (stopped || mine !== round) return;
      setHats([...found.placed, ...inPages]);
    };
    if (isTaking) {
      // Hat mode freezes the hats, so a key never meets a hat that moved. It
      // freezes the page as it is now, not as the last scan, up to a rescan
      // delay ago, saw it.
      void measure();
      return () => {
        stopped = true;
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
    window.addEventListener("scroll", soon, true);
    window.addEventListener("resize", soon);
    document.addEventListener("input", soon, true);
    // Transitions and animations move words without touching the document.
    document.addEventListener("transitionend", soon, true);
    document.addEventListener("animationend", soon, true);
    return () => {
      stopped = true;
      observer.disconnect();
      window.removeEventListener("scroll", soon, true);
      window.removeEventListener("resize", soon);
      document.removeEventListener("input", soon, true);
      document.removeEventListener("transitionend", soon, true);
      document.removeEventListener("animationend", soon, true);
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [active, view.settings, isTaking]);

  useEffect(() => {
    if (!isTaking) return;
    setNotice(null);
    // Hat mode records every key in the main process, so these arrive before
    // any page, frame or preset window key could take them.
    const offKeys = window.infinitary.keyboard.onRecorded((press) => {
      const now = takingRef.current;
      if (!now) return;
      if (press.key === "Escape") {
        setTaking(null);
        return;
      }
      if (press.key === "Backspace") {
        setTaking({ ...now, typed: [...now.typed].slice(0, -1).join("") });
        return;
      }
      const key = hatKeyOf(press);
      if (!key) return;
      if (key.kind === "action") {
        const action = HAT_ACTIONS.find(
          (a) => HAT_ACTION_KEYS[a] !== "" && HAT_ACTION_KEYS[a] === key.letter,
        );
        if (action && now.typed === "") setTaking({ action, typed: "" });
        return;
      }
      const typed = now.typed + key.char;
      const found = resolveHatKeys(typed, hatsRef.current);
      if (found.kind === "more") {
        setTaking({ ...now, typed });
        return;
      }
      if (found.kind === "none") {
        setNotice(m.hatsNoHat({ keys: typed }));
        setTaking({ ...now, typed: "" });
        return;
      }
      setTaking(null);
      const outcome = runHatAction(now.action, found.hat, hatReturnField());
      if ("refused" in outcome) setNotice(outcome.refused);
      else outcome.later?.then((failed) => failed && setNotice(failed));
    });
    const leave = () => setTaking(null);
    window.addEventListener("blur", leave);
    return () => {
      offKeys();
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
        const size = hatSize(hat.fontPx * 0.45, sizeAdjustment);
        const lift = hatLift(hat.fontPx, verticalOffset);
        return (
          <span
            key={hat.id}
            className="hats-hat"
            data-hat={`${hat.style}-${hat.grapheme}`}
            data-hat-word={hat.word}
            data-shape={style?.shape}
            style={{
              left: hat.x - size / 2,
              top: hat.y - size - lift,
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
