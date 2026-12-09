import {
  allocateHats,
  enabledHatStyles,
  HAT_ACTION_KEYS,
  HAT_ACTIONS,
  type HatAction,
  type HatAllocation,
  hatLift,
  hatSize,
  resolveHatKeys,
} from "@shared/hats";
import * as m from "@shared/i18n/messages.generated";
import { useEffect, useMemo, useRef, useState } from "react";
import { runHatAction } from "./hatActions";
import { hatReturnField, hatsActive, setTaking, useHats } from "./hatsState";
import { type HatTarget, scanHatTargets } from "./hatTargets";
import "./hats.css";

/** How soon after the page changes the hats are measured again, so typing and scrolling stay smooth. */
const RESCAN_MS = 120;

/** How often the hats look again for words an animation or a transition moved. */
const SETTLE_MS = 500;

const ACTION_WORDS: Record<HatAction, () => string> = {
  take: m.hatsActionTake,
  copy: m.hatsActionCopy,
  bring: m.hatsActionBring,
  point: m.hatsActionPoint,
  follow: m.hatsActionFollow,
  chuck: m.hatsActionChuck,
  change: m.hatsActionChange,
};

type Scan = { targets: HatTarget[]; allocations: HatAllocation[] };

/**
 * The one overlay that draws every hat (docs/hats.md). It exists only while
 * Cursorless is on and hats show, scans the window's words on change, and
 * while hat mode is on it freezes the hats and reads the keys that name one.
 */
export function HatsOverlay() {
  const view = useHats();
  const active = hatsActive(view);
  const styles = useMemo(() => enabledHatStyles(view.settings), [view.settings]);
  const [scan, setScan] = useState<Scan>({ targets: [], allocations: [] });
  const [notice, setNotice] = useState<string | null>(null);
  const isTaking = view.taking !== null;
  const scanRef = useRef(scan);
  scanRef.current = scan;

  useEffect(() => {
    // Hat mode freezes the hats, so a key never meets a hat that moved.
    if (isTaking) return;
    if (!active) {
      setScan({ targets: [], allocations: [] });
      return;
    }
    let timer: number | undefined;
    const measure = () => {
      timer = undefined;
      const focused = document.activeElement?.getBoundingClientRect();
      const at =
        focused && focused.width > 0
          ? { x: focused.left + focused.width / 2, y: focused.top + focused.height / 2 }
          : { x: window.innerWidth / 2, y: window.innerHeight / 2 };
      const targets = scanHatTargets();
      setScan({
        targets,
        allocations: allocateHats(
          targets.map((t) => t.anchor),
          styles,
          at,
        ),
      });
    };
    const soon = () => {
      if (timer === undefined) timer = window.setTimeout(measure, RESCAN_MS);
    };
    measure();
    const observer = new MutationObserver(soon);
    observer.observe(document.body, { subtree: true, childList: true, characterData: true });
    window.addEventListener("scroll", soon, true);
    window.addEventListener("resize", soon);
    document.addEventListener("input", soon, true);
    // Transitions and animations move words without touching the document.
    const settle = window.setInterval(soon, SETTLE_MS);
    return () => {
      window.clearInterval(settle);
      observer.disconnect();
      window.removeEventListener("scroll", soon, true);
      window.removeEventListener("resize", soon);
      document.removeEventListener("input", soon, true);
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [active, styles, isTaking]);

  useEffect(() => {
    if (!view.taking) return;
    setNotice(null);
    const press = (event: KeyboardEvent) => {
      if (event.isComposing || event.key === "Shift" || event.key === "Control") return;
      const taking = view.taking;
      if (!taking) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.key === "Escape") {
        setTaking(null);
        return;
      }
      if (event.key === "Backspace") {
        setTaking({ ...taking, typed: [...taking.typed].slice(0, -1).join("") });
        return;
      }
      if (event.ctrlKey && !event.metaKey && taking.typed === "") {
        const action = HAT_ACTIONS.find(
          (a) => HAT_ACTION_KEYS[a] !== "" && HAT_ACTION_KEYS[a] === event.key,
        );
        if (action) setTaking({ action, typed: "" });
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey || event.key.length !== 1) return;
      const typed = taking.typed + event.key;
      const found = resolveHatKeys(typed, scanRef.current.allocations);
      if (found.kind === "more") {
        setTaking({ ...taking, typed });
        return;
      }
      if (found.kind === "none") {
        setNotice(m.hatsNoHat({ keys: typed }));
        setTaking({ ...taking, typed: "" });
        return;
      }
      const target = scanRef.current.targets.find(
        (t) => t.anchor.id === found.allocation.anchor.id,
      );
      setTaking(null);
      if (!target) return;
      const outcome = runHatAction(taking.action, target, hatReturnField());
      if ("refused" in outcome) setNotice(outcome.refused);
    };
    window.addEventListener("keydown", press, true);
    return () => window.removeEventListener("keydown", press, true);
  }, [view.taking]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  if (!active) return null;
  const { sizeAdjustment, verticalOffset } = view.settings;
  return (
    <div className="hats-overlay" data-hats-overlay="" aria-hidden={view.taking ? undefined : true}>
      {scan.allocations.map((allocation) => {
        const target = scan.targets.find((t) => t.anchor.id === allocation.anchor.id);
        const size = hatSize((target?.fontPx ?? 14) * 0.45, sizeAdjustment);
        const lift = hatLift(target?.fontPx ?? 14, verticalOffset);
        const keys = allocation.style.name;
        return (
          <span
            key={allocation.anchor.id}
            className="hats-hat"
            data-hat={`${keys}-${allocation.char}`}
            data-hat-word={target?.word}
            data-shape={allocation.style.shape}
            style={{
              left: allocation.x - size / 2,
              top: allocation.y - size - lift,
              width: size,
              height: size * 0.7,
              ["--hat-color" as string]: `var(--hat-${allocation.style.color})`,
            }}
          />
        );
      })}
      {(view.taking || notice) && (
        <div className="hats-status" data-hats-status="" role="status">
          {notice ?? m.hatsModeLine({ action: ACTION_WORDS[view.taking?.action ?? "take"]() })}
        </div>
      )}
    </div>
  );
}
