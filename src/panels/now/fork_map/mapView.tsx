import type {
  PanelCanvasBox,
  PanelCard,
  PanelCards,
  PanelPoint,
  PanelProjectCanvas,
  PanelProjectCanvasArgs,
  PanelReads,
  StoreValue,
} from "@infinitary/contracts";
import { feedRelativeAge, focusWithRing, useMinute } from "@infinitary/ui";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { countWords } from "../boardParts";
import * as m from "../messages.generated";
import {
  type Camera,
  carriedOver,
  centreOf,
  fittedCamera,
  lookingAt,
  openingCamera,
  pxPerUnit,
  resized,
  type Size,
  shows,
  steppedTo,
  unionOf,
  viewBoxOf,
} from "./camera";
import { type FindMatch, findMatches, isHere, levelOf, marksOf, shownBoxOf } from "./find";
import styles from "./map.css";
import { playStackMotion } from "./stackMotion";
import { panBy, toggleFitAbout, wheelZoomFactor, zoomAbout } from "./vendor/media-zoom-core";
import { type Arrow, chosenAfter, firstChoice, stageAfter } from "./walk";

/**
 * The task board's Map view (docs/project-stages.md, "The canvas"): every
 * project in the stage it works toward, and one project's gates with the
 * tasks under them. The home lays the canvas out and draws it; this view
 * shows the drawing and owns what moves: the camera, the chosen box, Find,
 * the corner map and the stacks' motion.
 *
 * A drawing stays up until the next one arrives, so a level that is still
 * being read, a stack that opens and a recheck that ends all swap in place
 * with the camera where it was ("Stale while it rechecks").
 */

/** What the view keeps with its card, so paging away and back finds it as it was. */
type MapPlace = {
  project: string | null;
  finished: "stacked" | "shown";
  open: string[];
  chosen: string | null;
  query: string;
  /** The card's revision whose ask this view answered. */
  answered: number;
};

const FRESH: MapPlace = {
  project: null,
  finished: "stacked",
  open: [],
  chosen: null,
  query: "",
  answered: 0,
};

/** The most stacks one read opens (`projectCanvasArgsSchema`); the oldest closes for a new one. */
const OPEN_STACKS = 40;

function placeOf(kept: StoreValue): MapPlace {
  if (!kept || typeof kept !== "object" || Array.isArray(kept)) return FRESH;
  const k = kept as Record<string, unknown>;
  return {
    project: typeof k.project === "string" ? k.project : null,
    finished: k.finished === "shown" ? "shown" : "stacked",
    open: Array.isArray(k.open)
      ? k.open.filter((id): id is string => typeof id === "string").slice(-OPEN_STACKS)
      : [],
    chosen: typeof k.chosen === "string" ? k.chosen : null,
    query: typeof k.query === "string" ? k.query : "",
    answered: typeof k.answered === "number" ? k.answered : 0,
  };
}

/** What a put-up card asks of the map: a level to open, or only to keep the keyboard. */
function askOf(data: StoreValue): { project: string | null } | null {
  const d = data as { focus?: unknown; project?: unknown; stay?: unknown } | null;
  if (d?.focus !== "map" || d.stay === true) return null;
  return { project: typeof d.project === "string" ? d.project : null };
}

type Held = { key: string; canvas: PanelProjectCanvas };

/** One canvas read, with the arguments it answers, so a reader knows an answer to an older ask. */
function useCanvas(reads: PanelReads, args: PanelProjectCanvasArgs | null): Held | null {
  const key = args ? JSON.stringify(args) : null;
  const [held, setHeld] = useState<Held | null>(null);
  useEffect(() => {
    if (key === null) return;
    return reads.subscribe("projects.map", JSON.parse(key) as PanelProjectCanvasArgs, (canvas) =>
      setHeld({ key, canvas }),
    );
  }, [reads, key]);
  return held;
}

/** A step of + and − and of one wheel notch. */
const ZOOM_STEP = 1.25;
/** How far Shift and an arrow pan, in pixels. */
const PAN_STEP = 80;
/** A pointer that moved less than this pressed, and did not drag. */
const DRAG_SLOP = 4;
/** The size a chosen box out of view is shown at on a project's canvas, in pixels a unit, unless the view is closer. */
const READING_SIZE = 0.8;
/** The closest a stepped-to stage is framed. */
const STAGE_SIZE = 1;

const sizeOf = (element: HTMLElement): Size => {
  const rect = element.getBoundingClientRect();
  return { width: Math.max(rect.width, 100), height: Math.max(rect.height, 100) };
};

const typing = (event: ReactKeyboardEvent) =>
  event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey;

export function ProjectMap({
  reads,
  point,
  cards,
  card,
  kept,
  keep,
}: {
  reads: PanelReads;
  point: PanelPoint;
  cards: PanelCards;
  card: PanelCard | undefined;
  kept: StoreValue;
  keep: (place: StoreValue) => void;
}) {
  // biome-ignore lint/correctness/useExhaustiveDependencies: the place this view was born with
  const born = useMemo(() => placeOf(kept), []);
  const [place, setPlace] = useState<MapPlace>(born);
  const patch = useCallback(
    (next: Partial<MapPlace>) => setPlace((current) => ({ ...current, ...next })),
    [],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: every move of the place is kept
  useEffect(() => keep(place), [place]);

  const [again, setAgain] = useState<number | null>(null);
  const overview = useCanvas(reads, {})?.canvas ?? null;
  const projectArgs = useMemo<PanelProjectCanvasArgs | null>(
    () =>
      place.project === null
        ? null
        : {
            project: place.project,
            finished: place.finished,
            ...(place.open.length > 0 ? { open: place.open } : {}),
            ...(again !== null ? { again } : {}),
          },
    [place.project, place.finished, place.open, again],
  );
  const projectHeld = useCanvas(reads, projectArgs);
  const answer =
    projectHeld && projectArgs && projectHeld.key === JSON.stringify(projectArgs)
      ? projectHeld.canvas
      : null;
  // A project that is gone answers no project: the view goes back to every project.
  useEffect(() => {
    if (answer && answer.project === null) patch({ project: null, open: [] });
  }, [answer, patch]);

  const wanted =
    place.project === null
      ? overview
      : projectHeld?.canvas.project?.id === place.project
        ? projectHeld.canvas
        : null;
  // The last drawing stays up while the next level, stack or result is read.
  const lastDrawn = useRef<PanelProjectCanvas | null>(null);
  const drawn = wanted ?? lastDrawn.current;
  useEffect(() => {
    lastDrawn.current = drawn;
  }, [drawn]);
  const reading = wanted === null || (place.project !== null && answer === null);

  const viewRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const findRef = useRef<HTMLInputElement>(null);
  const readRef = useRef<HTMLParagraphElement>(null);
  const miniViewRef = useRef<SVGRectElement>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const cameraRef = useRef<Camera | null>(null);
  const shownRef = useRef<PanelProjectCanvas | null>(null);
  /** The view's size the camera was last set for. */
  const stageRef = useRef<Size>({ width: 100, height: 100 });
  /** Every project's camera as it was when a project was opened, for the way back. */
  const allCamera = useRef<{ camera: Camera; stage: Size } | null>(null);
  /** What to choose once a level that is being read is drawn. */
  const choiceWhenDrawn = useRef<((canvas: PanelProjectCanvas) => string | null) | null>(null);
  const [chosen, setChosen] = useState<string | null>(born.chosen);
  const [zoomed, setZoomed] = useState(false);
  const [unreadable, setUnreadable] = useState(false);

  const apply = useCallback(() => {
    const view = viewRef.current;
    const camera = cameraRef.current;
    const svg = svgRef.current;
    if (!view || !camera || !svg) return;
    stageRef.current = sizeOf(view);
    const box = viewBoxOf(camera, stageRef.current);
    svg.setAttribute("viewBox", `${box.x} ${box.y} ${box.width} ${box.height}`);
    const mini = miniViewRef.current;
    if (mini) {
      mini.setAttribute("x", String(box.x));
      mini.setAttribute("y", String(box.y));
      mini.setAttribute("width", String(box.width));
      mini.setAttribute("height", String(box.height));
    }
    setZoomed(camera.zoom.scale > 1);
  }, []);

  const move = useCallback(
    (next: (camera: Camera, stage: Size) => Camera) => {
      const view = viewRef.current;
      if (!view || !cameraRef.current) return;
      cameraRef.current = next(cameraRef.current, sizeOf(view));
      apply();
    },
    [apply],
  );

  // The drawing: the home's, swapped in whole with the camera carried over.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a drawing is swapped in as it arrives, against the choice as it stood
  useLayoutEffect(() => {
    const host = hostRef.current;
    const view = viewRef.current;
    if (!host || !view) return;
    const previous = shownRef.current;
    const previousSvg = svgRef.current;
    if (!drawn || drawn.refused !== null || drawn.svg === "") {
      host.replaceChildren();
      svgRef.current = null;
      shownRef.current = null;
      return;
    }
    // The home's drawing names no namespace, as a card's inline figure does not: read as HTML, its elements are SVG's.
    const parsed = new DOMParser().parseFromString(drawn.svg, "text/html").body.firstElementChild;
    if (parsed?.localName !== "svg") {
      setUnreadable(true);
      return;
    }
    setUnreadable(false);
    const svg = document.importNode(parsed, true) as unknown as SVGSVGElement;
    svg.setAttribute("width", "100%");
    svg.setAttribute("height", "100%");
    // The canvas names itself and its chosen box in words; the drawing is its picture.
    svg.setAttribute("aria-hidden", "true");
    svg.removeAttribute("role");
    host.replaceChildren(svg);
    svgRef.current = svg;
    shownRef.current = drawn;

    const stage = sizeOf(view);
    const sameLevel = previous !== null && levelOf(previous) === levelOf(drawn);
    const boxOf = (canvas: PanelProjectCanvas, id: string | null) =>
      canvas.boxes.find((box) => box.id === id);
    let choice = chosen;
    if (!sameLevel) {
      choice = choiceWhenDrawn.current?.(drawn) ?? null;
      choiceWhenDrawn.current = null;
      if (!boxOf(drawn, choice)) choice = boxOf(drawn, chosen) ? chosen : firstChoice(drawn);
      const restored = levelOf(drawn) === null ? allCamera.current : null;
      const first = boxOf(drawn, choice);
      // Every project's canvas opens on the chosen project under its column's head, and a
      // project's own on Now over the first gate of the stage it works toward.
      const toward = drawn.stages.find((stage) => stage.now) ?? drawn.stages[0];
      const head =
        first && drawn.level === "all"
          ? boxOf(drawn, first.stage === null ? "c-none" : `c-${first.stage}`)
          : first?.kind === "now" && toward
            ? boxOf(drawn, toward.first)
            : undefined;
      cameraRef.current = restored
        ? resized(restored.camera, drawn.bounds, restored.stage, stage)
        : openingCamera(
            drawn.bounds,
            stage,
            first ? (head ? unionOf(head, first) : first) : null,
            READING_SIZE,
          );
    } else {
      const before = boxOf(previous, chosen);
      if (!boxOf(drawn, choice)) {
        // Its stack closed over it: the stack's top card stands for it.
        const top = before?.stack
          ? drawn.boxes.find((box) => box.stack === before.stack)?.id
          : undefined;
        choice = top ?? firstChoice(drawn);
      }
      const after = boxOf(drawn, choice);
      const camera = cameraRef.current ?? fittedCamera(previous.bounds, stage);
      const middle = centreOf(viewBoxOf(camera, stage));
      cameraRef.current =
        before && after
          ? carriedOver(camera, drawn.bounds, stage, centreOf(before), centreOf(after))
          : carriedOver(camera, drawn.bounds, stage, middle, middle);
    }
    if (choice !== chosen) setChosen(choice);
    apply();
    if (sameLevel && previousSvg) playStackMotion(previous, drawn, previousSvg, svg);
  }, [drawn]);

  // The view changed size: the same part of the canvas stays in it.
  useEffect(() => {
    const view = viewRef.current;
    if (!view || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      const canvas = shownRef.current;
      const camera = cameraRef.current;
      if (!canvas || !camera) return;
      cameraRef.current = resized(camera, canvas.bounds, stageRef.current, sizeOf(view));
      apply();
    });
    observer.observe(view);
    return () => observer.disconnect();
  }, [apply]);

  // Find: one list across both levels.
  const matches = useMemo(() => findMatches(overview, place.query), [overview, place.query]);
  const [matchAt, setMatchAt] = useState(-1);
  // biome-ignore lint/correctness/useExhaustiveDependencies: new words start the walk through their matches again
  useEffect(() => setMatchAt(-1), [place.query]);
  const marks = useMemo(() => (drawn ? marksOf(matches, drawn) : null), [matches, drawn]);
  const finding = place.query.trim() !== "";

  // The chosen box, the matches and what a project holds inside, marked on the drawing.
  useLayoutEffect(() => {
    const svg = svgRef.current;
    if (!svg || !drawn || shownRef.current !== drawn) return;
    for (const node of svg.querySelectorAll("[data-box]")) {
      const id = node.getAttribute("data-box") ?? "";
      const found = marks?.found.has(id) === true;
      const inside = marks?.inside.has(id) === true;
      node.toggleAttribute("data-chosen", id === chosen);
      node.toggleAttribute("data-found", found);
      node.toggleAttribute("data-dim", finding && !found && !inside && id !== chosen);
    }
    for (const badge of svg.querySelectorAll("[data-map-badge]")) badge.remove();
    for (const [id, count] of marks?.inside ?? []) {
      const box = drawn.boxes.find((each) => each.id === id);
      if (!box) continue;
      const words = m.nowPanelMapFindInside({ count });
      const width = Math.max(64, words.length * 6.6 + 20);
      const group = document.createElementNS(svg.namespaceURI, "g");
      group.setAttribute("data-map-badge", id);
      const pill = document.createElementNS(svg.namespaceURI, "rect");
      pill.setAttribute("x", String(box.x + box.width - width - 8));
      pill.setAttribute("y", String(box.y - 10));
      pill.setAttribute("width", String(width));
      pill.setAttribute("height", "20");
      pill.setAttribute("rx", "10");
      const text = document.createElementNS(svg.namespaceURI, "text");
      text.setAttribute("x", String(box.x + box.width - width / 2 - 8));
      text.setAttribute("y", String(box.y + 4));
      text.setAttribute("text-anchor", "middle");
      text.textContent = words;
      group.append(pill, text);
      svg.append(group);
    }
  }, [drawn, chosen, marks, finding]);

  const boxById = useMemo(() => new Map((drawn?.boxes ?? []).map((box) => [box.id, box])), [drawn]);
  const chosenBox = chosen ? boxById.get(chosen) : undefined;
  const stackOf = (box: PanelCanvasBox | undefined) =>
    box?.stack ? drawn?.frames.find((frame) => frame.id === box.stack) : undefined;
  /** A box that stands for a stack of finished work: Enter opens the stack, not the task. */
  const isStackTop = (box: PanelCanvasBox | undefined) =>
    typeof stackOf(box)?.stackedBoxCount === "number";

  /** Chooses a box and brings it into view when it is not wholly there. */
  const choose = (id: string | null, look = true) => {
    if (id === null || !drawn) return;
    const box = boxById.get(id);
    if (!box) return;
    setChosen(id);
    patch({ chosen: id });
    if (!look) return;
    move((camera, stage) =>
      shows(camera, stage, box)
        ? camera
        : lookingAt(
            camera,
            stage,
            box,
            Math.max(pxPerUnit(camera), drawn.level === "all" ? camera.fit.scale : READING_SIZE),
          ),
    );
  };

  const enter = (projectId: string, choice?: (canvas: PanelProjectCanvas) => string | null) => {
    if (place.project === projectId) return;
    if (place.project === null && cameraRef.current)
      allCamera.current = { camera: cameraRef.current, stage: stageRef.current };
    choiceWhenDrawn.current = choice ?? null;
    patch({ project: projectId, open: [] });
  };
  const leave = (choice?: (canvas: PanelProjectCanvas) => string | null) => {
    const from = place.project;
    if (from === null) return;
    choiceWhenDrawn.current =
      choice ??
      ((canvas) =>
        canvas.boxes.find((box) => box.kind === "project" && box.project === from)?.id ?? null);
    patch({ project: null, open: [] });
  };

  const showStage = (stage: PanelProjectCanvas["stages"][number] | null) => {
    if (!stage || !drawn) return;
    const frame = drawn.frames.find((each) => each.id === stage.frame);
    setChosen(stage.first);
    patch({ chosen: stage.first });
    if (frame) move((camera, size) => steppedTo(camera, size, frame, STAGE_SIZE, READING_SIZE));
  };

  const openStack = (stackId: string) =>
    patch({ open: [...place.open.filter((id) => id !== stackId), stackId].slice(-OPEN_STACKS) });

  /** Enter: a project's canvas, a stack in place, or a task. */
  const open = (box: PanelCanvasBox | undefined) => {
    if (!box || !drawn) return;
    if (drawn.level === "all") {
      if (box.project) enter(box.project);
      return;
    }
    if (isStackTop(box) && box.stack) openStack(box.stack);
    else if (box.task) void point.openTask(box.task).catch(() => false);
  };

  /** Esc and Backspace: close the opened stack the choice is in, else leave the project. */
  const back = (): boolean => {
    if (!drawn || drawn.level === "all") return false;
    const stack = chosenBox?.stack;
    if (stack && place.finished === "stacked" && place.open.includes(stack)) {
      patch({ open: place.open.filter((id) => id !== stack) });
      return true;
    }
    leave();
    return true;
  };

  const stepMatch = (step: 1 | -1) => {
    if (matches.length === 0 || !drawn) return;
    const next = (matchAt + step + matches.length) % matches.length;
    const match = matches[next] as FindMatch;
    setMatchAt(next);
    if (isHere(match, drawn)) {
      choose(shownBoxOf(match, drawn));
      return;
    }
    const pick = (canvas: PanelProjectCanvas) => shownBoxOf(match, canvas);
    if (match.project === null) leave(pick);
    else enter(match.project, pick);
  };

  const zoomBy = (factor: number) =>
    move((camera, stage) => {
      const about = chosenBox ? centreOf(chosenBox) : centreOf(viewBoxOf(camera, stage));
      const k = pxPerUnit(camera);
      const view = viewBoxOf(camera, stage);
      const anchor = { x: (about.x - view.x) * k, y: (about.y - view.y) * k };
      const inView =
        anchor.x >= 0 && anchor.y >= 0 && anchor.x <= stage.width && anchor.y <= stage.height;
      return {
        ...camera,
        zoom: zoomAbout(
          camera.zoom,
          inView ? anchor : { x: stage.width / 2, y: stage.height / 2 },
          factor,
          stage,
          camera.cap,
        ),
      };
    });
  const fitAll = () => {
    if (!drawn) return;
    move((_camera, stage) => fittedCamera(drawn.bounds, stage));
  };

  const [full, setFull] = useState(false);
  const cardId = card?.id;
  useEffect(() => {
    if (!cardId) return;
    let live = true;
    void cards
      .open()
      .then((open) => {
        if (live) setFull(open.find((each) => each.id === cardId)?.width === "full");
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [cards, cardId]);
  /** F: the card takes the whole stage, or goes back to its own width. */
  const toggleFull = async () => {
    if (!cardId) return;
    const own = (await cards.open().catch(() => [])).find((each) => each.id === cardId);
    if (!own) return;
    const width = own.width === "full" ? "wide" : "full";
    await cards
      .emit({
        id: own.id,
        view: own.view,
        title: own.title,
        width,
        height: own.height,
        // The board hears a put-up card: this one asks only to keep the keyboard on the map.
        data: { focus: "map", stay: true },
      })
      .then(() => setFull(width === "full"))
      .catch(() => {});
  };

  // The first mate's show-project-map, and the Show the project map command: each asks once.
  const revision = card?.revision ?? 0;
  const ask = askOf(card?.data ?? null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: an ask is answered once, as it comes
  useEffect(() => {
    if (revision <= place.answered) return;
    if (!ask) {
      patch({ answered: revision });
      return;
    }
    if (ask.project === null) {
      if (place.project !== null) leave();
    } else enter(ask.project);
    patch({ answered: revision });
  }, [revision]);

  const onKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (typing(event) || !drawn) return;
    const done = () => {
      event.preventDefault();
      event.stopPropagation();
    };
    const { key } = event;
    if (key === "ArrowUp" || key === "ArrowDown" || key === "ArrowLeft" || key === "ArrowRight") {
      done();
      if (event.shiftKey) {
        const dx = key === "ArrowLeft" ? PAN_STEP : key === "ArrowRight" ? -PAN_STEP : 0;
        const dy = key === "ArrowUp" ? PAN_STEP : key === "ArrowDown" ? -PAN_STEP : 0;
        move((camera, stage) => ({
          ...camera,
          zoom: panBy(camera.zoom, dx, dy, stage, camera.cap),
        }));
        return;
      }
      if (drawn.level === "project" && (key === "ArrowLeft" || key === "ArrowRight")) {
        showStage(stageAfter(drawn, chosen, key === "ArrowRight" ? 1 : -1));
        return;
      }
      choose(chosenAfter(drawn, chosen, key as Arrow));
      return;
    }
    if (key === "Enter") {
      done();
      open(chosenBox);
    } else if (key === "Escape" || key === "Backspace") {
      if (back()) done();
    } else if (key === "+" || key === "=") {
      done();
      zoomBy(ZOOM_STEP);
    } else if (key === "-" || key === "_") {
      done();
      zoomBy(1 / ZOOM_STEP);
    } else if (key === "0") {
      done();
      fitAll();
    } else if (key === "/") {
      done();
      if (findRef.current) focusWithRing(findRef.current);
    } else if (key === "n" || key === "N") {
      done();
      stepMatch(event.shiftKey ? -1 : 1);
    } else if (key === "f" || key === "F") {
      done();
      void toggleFull();
    } else if ((key === "r" || key === "R") && drawn.level === "project") {
      done();
      setAgain(Date.now());
    }
  };

  // Ctrl or Cmd and the wheel zoom about the pointer; the wheel alone pans.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const onWheel = (event: WheelEvent) => {
      const camera = cameraRef.current;
      if (!camera) return;
      event.preventDefault();
      const stage = sizeOf(view);
      const rect = view.getBoundingClientRect();
      if (event.ctrlKey || event.metaKey) {
        const anchor = { x: event.clientX - rect.left, y: event.clientY - rect.top };
        const factor = wheelZoomFactor(event.deltaY, ZOOM_STEP, event.deltaMode);
        cameraRef.current = {
          ...camera,
          zoom: zoomAbout(camera.zoom, anchor, factor, stage, camera.cap),
        };
      } else {
        cameraRef.current = {
          ...camera,
          zoom: panBy(camera.zoom, -event.deltaX, -event.deltaY, stage, camera.cap),
        };
      }
      apply();
    };
    view.addEventListener("wheel", onWheel, { passive: false });
    return () => view.removeEventListener("wheel", onWheel);
  }, [apply]);

  const drag = useRef<{ x: number; y: number; moved: boolean; box: string | null } | null>(null);
  const [dragging, setDragging] = useState(false);
  const boxUnder = (target: EventTarget | null): string | null => {
    const element = target instanceof Element ? target : null;
    const own = element?.closest("[data-box]")?.getAttribute("data-box");
    if (own) return own;
    const stack = element?.closest("[data-stack]")?.getAttribute("data-stack");
    return stack ? (drawn?.boxes.find((box) => box.stack === stack)?.id ?? null) : null;
  };
  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (event.target as Element).closest("[data-map-mini]")) return;
    drag.current = {
      x: event.clientX,
      y: event.clientY,
      moved: false,
      box: boxUnder(event.target),
    };
    try {
      // The drag keeps panning while the pointer leaves the canvas.
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // A pointer the page no longer knows: the drag still runs while over the canvas.
    }
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const held = drag.current;
    if (!held) return;
    const dx = event.clientX - held.x;
    const dy = event.clientY - held.y;
    if (!held.moved && Math.hypot(dx, dy) < DRAG_SLOP) return;
    held.moved = true;
    held.x = event.clientX;
    held.y = event.clientY;
    setDragging(true);
    move((camera, stage) => ({ ...camera, zoom: panBy(camera.zoom, dx, dy, stage, camera.cap) }));
  };
  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const held = drag.current;
    drag.current = null;
    setDragging(false);
    if (!held) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
    if (!held.moved && held.box) choose(held.box, false);
  };
  const onDoubleClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    const id = boxUnder(event.target);
    if (id) {
      open(boxById.get(id));
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const anchor = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    move((camera, stage) => ({
      ...camera,
      zoom: toggleFitAbout(camera.zoom, anchor, stage, camera.cap),
    }));
  };

  /** A press on the corner map centres the view there, at the size it has. */
  const onMiniPress = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!drawn) return;
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    const { bounds } = drawn;
    const k = Math.min(rect.width / bounds.width, rect.height / bounds.height);
    const at = {
      x: bounds.x + (event.clientX - rect.left - (rect.width - bounds.width * k) / 2) / k,
      y: bounds.y + (event.clientY - rect.top - (rect.height - bounds.height * k) / 2) / k,
      width: 0,
      height: 0,
    };
    move((camera, stage) => lookingAt(camera, stage, at, pxPerUnit(camera)));
  };

  const empty = drawn !== null && drawn.refused === null && drawn.boxes.length === 0;
  const showsMini = drawn !== null && !empty && (drawn.level === "project" || zoomed);
  // The corner map draws its view once it shows.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the corner map's own rect is set as it appears
  useLayoutEffect(() => apply(), [showsMini, drawn, apply]);

  const now = useMinute();
  const here = matches.filter((match) => drawn !== null && isHere(match, drawn)).length;
  const elsewhere = matches.length - here;
  const count = !finding
    ? ""
    : matches.length === 0
      ? m.nowPanelMapFindNone()
      : matchAt >= 0
        ? m.nowPanelMapFindAt({ at: countWords(matchAt + 1), count: countWords(matches.length) })
        : elsewhere === 0
          ? m.nowPanelMapFindHere({ count: here })
          : drawn?.level === "all"
            ? m.nowPanelMapFindCountAll({ here: countWords(here), inside: countWords(elsewhere) })
            : m.nowPanelMapFindCountProject({
                here: countWords(here),
                elsewhere: countWords(elsewhere),
              });

  const recheck = drawn?.level === "project" ? drawn.recheck : null;
  const measured =
    recheck === null
      ? ""
      : recheck.at === null
        ? m.nowPanelMapNotMeasured()
        : now - recheck.at < 60_000
          ? m.nowPanelMapMeasuredNow()
          : m.nowPanelMapMeasured({ age: feedRelativeAge(recheck.at, now) });
  const rechecking = recheck?.running === true;

  // Another box's words start at their first line, wherever the last one's were scrolled to.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the choice is what restarts the words
  useEffect(() => {
    if (readRef.current) readRef.current.scrollTop = 0;
  }, [chosen]);

  // What Enter does and what Find lit share the last line, so no box says more than three.
  const hints = [
    ...(chosenBox && marks?.hidden.has(chosenBox.id) ? [m.nowPanelMapHintFound()] : []),
    ...(chosenBox && drawn?.level === "all" && chosenBox.project
      ? [m.nowPanelMapHintProject()]
      : []),
    ...(chosenBox && isStackTop(chosenBox) ? [m.nowPanelMapHintStack()] : []),
    ...(chosenBox && drawn?.level === "project" && chosenBox.task && !isStackTop(chosenBox)
      ? [m.nowPanelMapHintTask()]
      : []),
  ];
  const says = [...(chosenBox?.says ?? []), ...(hints.length > 0 ? [hints.join(" ")] : [])];
  const stageAt = chosenBox?.stage ?? null;
  const miniStroke = drawn ? Math.max(drawn.bounds.width / 180, drawn.bounds.height / 80) * 1.5 : 1;

  return (
    <section
      className="fm-map"
      data-project-map=""
      data-map-level={drawn?.level ?? "all"}
      data-map-project={drawn?.project?.id}
      data-map-reading={reading ? "" : undefined}
      data-map-rechecking={rechecking ? "" : undefined}
      aria-label={m.nowPanelMapLabel()}
    >
      <style>{styles}</style>
      <div className="fm-map-bar" data-map-bar="">
        <div className="fm-map-crumb">
          {place.project !== null && (
            <button type="button" data-map-up="" onClick={() => leave()}>
              {m.nowPanelMapAllProjects()}
            </button>
          )}
          <span data-map-where="" aria-current="page">
            {place.project !== null
              ? (drawn?.project?.name ?? m.nowPanelMapReading())
              : m.nowPanelMapAllProjects()}
          </span>
        </div>
        <label className="fm-map-check">
          <input
            type="checkbox"
            data-map-stack=""
            checked={place.finished === "stacked"}
            onChange={(event) =>
              patch({ finished: event.currentTarget.checked ? "stacked" : "shown", open: [] })
            }
          />
          {m.nowPanelMapStackFinished()}
        </label>
        <input
          ref={findRef}
          type="search"
          className="fm-map-find"
          data-map-find=""
          placeholder={m.nowPanelMapFindPlaceholder()}
          aria-label={m.nowPanelMapFindLabel()}
          aria-keyshortcuts="/"
          autoComplete="off"
          value={place.query}
          onChange={(event) => patch({ query: event.currentTarget.value })}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Enter") {
              event.preventDefault();
              stepMatch(event.shiftKey ? -1 : 1);
            } else if (event.key === "Escape" || event.key === "ArrowDown") {
              event.preventDefault();
              event.stopPropagation();
              if (viewRef.current) focusWithRing(viewRef.current);
            }
          }}
        />
        <span className="fm-map-count" data-map-count="" role="status">
          {count}
        </span>
        <div className="fm-map-zoom">
          <button
            type="button"
            data-map-zoom="out"
            aria-label={m.nowPanelMapZoomOut()}
            aria-keyshortcuts="-"
            onClick={() => zoomBy(1 / ZOOM_STEP)}
          >
            {"−"}
          </button>
          <button
            type="button"
            data-map-zoom="in"
            aria-label={m.nowPanelMapZoomIn()}
            aria-keyshortcuts="+"
            onClick={() => zoomBy(ZOOM_STEP)}
          >
            {"+"}
          </button>
          <button type="button" data-map-zoom="fit" aria-keyshortcuts="0" onClick={fitAll}>
            {m.nowPanelMapFit()}
          </button>
          <button
            type="button"
            data-map-full=""
            aria-pressed={full ? "true" : "false"}
            aria-keyshortcuts="F"
            onClick={() => void toggleFull()}
          >
            {m.nowPanelMapFullScreen()}
          </button>
        </div>
      </div>
      {drawn?.level === "project" && drawn.stages.length > 0 && (
        <ol
          className="fm-map-stages"
          data-map-stages=""
          aria-label={m.nowPanelMapStagesLabel({ project: drawn.project?.name ?? "" })}
        >
          {drawn.stages.map((stage) => (
            <li key={stage.id} data-map-now={stage.now ? "" : undefined}>
              <button
                type="button"
                data-map-stage={stage.id}
                aria-current={stageAt === stage.id ? "step" : undefined}
                onClick={() => showStage(stage)}
              >
                <b>{stage.name}</b>
                <span>
                  {m.nowPanelMapStageCount({
                    passing: countWords(stage.passing),
                    total: countWords(stage.total),
                  })}
                </span>
              </button>
            </li>
          ))}
        </ol>
      )}
      <div className="fm-map-stage">
        {recheck !== null && (
          <span className="fm-map-age" data-map-age="">
            <span data-map-measured="">{measured}</span>
            {rechecking && <span data-map-running="">{m.nowPanelMapRechecking()}</span>}
            <button
              type="button"
              data-map-again=""
              aria-keyshortcuts="R"
              disabled={rechecking}
              onClick={() => setAgain(Date.now())}
            >
              {m.nowPanelMapCheckAgain()}
            </button>
          </span>
        )}
        <div
          ref={viewRef}
          className="fm-map-view"
          data-map-canvas=""
          data-map-dragging={dragging ? "" : undefined}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: the canvas is one stop whose keys choose, open and move
          tabIndex={0}
          role="application"
          aria-label={m.nowPanelMapCanvasLabel()}
          aria-describedby="fm-map-read"
          onKeyDown={onKey}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onDoubleClick={onDoubleClick}
        >
          <div ref={hostRef} className="fm-map-drawing" data-map-drawing="" />
          {drawn === null && (
            <p className="fm-map-note" data-map-note="reading">
              {m.nowPanelMapReading()}
            </p>
          )}
          {drawn?.refused != null && (
            <p className="fm-map-note" data-map-note="refused">
              {drawn.refused}
            </p>
          )}
          {unreadable && (
            <p className="fm-map-note" data-map-note="unreadable">
              {m.nowPanelMapUnreadable()}
            </p>
          )}
          {empty && (
            <p className="fm-map-note" data-map-note="empty">
              {m.nowPanelMapEmpty()}
            </p>
          )}
          {drawn && showsMini && (
            <svg
              className="fm-map-mini"
              data-map-mini=""
              aria-hidden="true"
              viewBox={`${drawn.bounds.x} ${drawn.bounds.y} ${drawn.bounds.width} ${drawn.bounds.height}`}
              preserveAspectRatio="xMidYMid meet"
              onPointerDown={onMiniPress}
            >
              {drawn.frames
                .filter((frame) => frame.stackedBoxCount === undefined)
                .map((frame) => (
                  <rect
                    key={frame.id}
                    className="fm-map-mini-frame"
                    x={frame.x}
                    y={frame.y}
                    width={frame.width}
                    height={frame.height}
                  />
                ))}
              {drawn.boxes.map((box) => (
                <rect
                  key={box.id}
                  className="fm-map-mini-box"
                  data-mini-chosen={box.id === chosen ? "" : undefined}
                  x={box.x}
                  y={box.y}
                  width={box.width}
                  height={box.height}
                />
              ))}
              <rect
                ref={miniViewRef}
                className="fm-map-mini-view"
                data-mini-view=""
                strokeWidth={miniStroke}
              />
            </svg>
          )}
        </div>
      </div>
      <p id="fm-map-read" ref={readRef} className="fm-map-read" data-map-read="" role="status">
        {says.map((line, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the lines of one box, in their order
          <span key={index} data-map-says={index}>
            {line}
          </span>
        ))}
      </p>
      <p className="fm-map-keys" data-map-keys="">
        {drawn?.level === "project" ? m.nowPanelMapKeysProject() : m.nowPanelMapKeysAll()}
      </p>
    </section>
  );
}
