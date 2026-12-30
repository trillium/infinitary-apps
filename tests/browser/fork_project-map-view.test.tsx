import type {
  PanelCards,
  PanelPoint,
  PanelProjectCanvas,
  PanelProjectCanvasArgs,
  PanelReads,
  StoreValue,
} from "@infinitary/contracts";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import mapCss from "../../src/panels/now/fork_map/map.css?raw";
import { ProjectMap } from "../../src/panels/now/fork_map/mapView";
import * as words from "../../src/panels/now/messages.generated";
import { panelStylesheet } from "../../src/renderer/src/plugins/frames/frameStylesheet";
import { DiagramRefusedError } from "../../src/shared/cardDiagram";
import {
  canvasAnswer,
  drawPlan,
  emptyCanvas,
  overviewOf,
} from "../../src/shared/fork_projectCanvas/canvas";
import { projectPlan } from "../../src/shared/fork_projectCanvas/model";
import * as m from "../../src/shared/i18n/messages.generated";
import {
  COMMIT,
  factsOf,
  type ProjectInput,
  resultOf,
  shopInput,
} from "../helpers/fork_projectCanvasFacts";

// The panel's build reads its stylesheet as text (src/panels/stylesheet.d.ts);
// this page lays it out from the same file, read as text below.
vi.mock("../../src/panels/now/fork_map/map.css", () => ({ default: "" }));

/**
 * The task board's Map view over the home's own canvas code (FORK-2075, the
 * captain's "canvas view" and "stable while reevaluated"): the view draws
 * what the home answers as a real drawing, opens a wide canvas where its
 * words read, shows a refusal's words in the drawing's place, and keeps the
 * drawing, the camera and the chosen box through a recheck's swap and while
 * another level is read. The home here answers from the shared plan and
 * drawing code over stand-in facts; the home's own service, with its kept
 * measure, has its tests beside it (src/core/projectStages/).
 */

const trail: ProjectInput = {
  id: "trail",
  name: "trail-maps",
  key: "MAPS",
  track: "production",
  goal: { stage: "beta", words: "Maps a hiking club can rely on" },
};

/**
 * A home that answers the canvas read from the shared plan and drawing code,
 * as the home's own service does (src/core/projectStages/fork_canvas.ts),
 * with its measure of the main line in the test's hands: a project's first
 * read starts one, as does a reader's ask for another.
 */
function standInHome(inputs: ProjectInput[]) {
  const listeners = new Set<{
    args: PanelProjectCanvasArgs;
    tell: (canvas: PanelProjectCanvas) => void;
  }>();
  const state = {
    faulty: false,
    holdProjects: null as Promise<void> | null,
    measuredAt: null as number | null,
    running: true,
    asked: 0,
  };
  const draw: typeof drawPlan = (plan) => {
    if (state.faulty)
      throw new DiagramRefusedError(["box p-shop overlaps box p-trail and would draw over it."]);
    return drawPlan(plan);
  };
  const answer = async (args: PanelProjectCanvasArgs): Promise<PanelProjectCanvas> => {
    if (args.project !== undefined && state.holdProjects) await state.holdProjects;
    const about = {
      at: Date.now(),
      on: true,
      level: args.project === undefined ? ("all" as const) : ("project" as const),
      finished: args.finished ?? "stacked",
    };
    if (args.probe) return emptyCanvas(about);
    const facts = factsOf(inputs);
    const project = facts.projects.find((each) => each.view.projectId === args.project);
    if (!project)
      return canvasAnswer(overviewOf(facts), { ...about, project: null, recheck: null }, draw);
    if ((args.again ?? 0) > state.asked) {
      state.asked = args.again ?? 0;
      state.running = true;
    }
    const recheck = { at: state.measuredAt, running: state.running };
    return canvasAnswer(
      projectPlan(project, facts, { finished: about.finished, open: args.open ?? [], recheck }),
      { ...about, project: { id: project.view.projectId, name: project.view.name }, recheck },
      draw,
    );
  };
  /** What the home's `project_map_changed` does: every reader reads again. */
  const told = () => {
    for (const each of listeners) void answer(each.args).then(each.tell);
  };
  const reads = {
    subscribe: (
      _name: "projects.map",
      args: PanelProjectCanvasArgs,
      tell: (canvas: PanelProjectCanvas) => void,
    ) => {
      const entry = { args, tell };
      listeners.add(entry);
      void answer(args).then((canvas) => {
        if (listeners.has(entry)) tell(canvas);
      });
      return () => listeners.delete(entry);
    },
  } as unknown as PanelReads;
  return {
    reads,
    state,
    answer,
    /** A stored result or goal changed. */
    stored: told,
    /** The running measure ended: with its counts a few seconds ago, or with none when it failed. */
    measured: (counts: boolean) => {
      state.running = false;
      if (counts) state.measuredAt = Date.now() - 4_000;
      told();
    },
  };
}

let mounted: { host: HTMLElement; root: Root; style: HTMLStyleElement } | null = null;

afterEach(() => {
  mounted?.root.unmount();
  mounted?.host.remove();
  mounted?.style.remove();
  mounted = null;
});

const point = { openTask: async () => true } as unknown as PanelPoint;
const cards = { open: async () => [] } as unknown as PanelCards;

function mount(reads: PanelReads, kept: StoreValue = {}): HTMLElement {
  const style = document.createElement("style");
  style.textContent = `${panelStylesheet()}\n${mapCss}`;
  document.head.append(style);
  const host = document.createElement("div");
  // The board card's body at its usual size: the map fills it as a column's one growing row.
  host.style.cssText = "width:800px;height:520px;display:flex;flex-direction:column";
  document.body.append(host);
  const root = createRoot(host);
  mounted = { host, root, style };
  flushSync(() =>
    root.render(
      <ProjectMap
        reads={reads}
        point={point}
        cards={cards}
        card={undefined}
        kept={kept}
        keep={() => {}}
      />,
    ),
  );
  return host;
}

const one = <T extends Element>(host: HTMLElement, selector: string): T => {
  const found = host.querySelector<T>(selector);
  if (!found) throw new Error(`Nothing drawn at ${selector}`);
  return found;
};
const drawingOf = (host: HTMLElement) => host.querySelector("[data-map-drawing] > svg");
const levelOf = (host: HTMLElement) =>
  host.querySelector("[data-project-map]")?.getAttribute("data-map-level");
const viewBoxOf = (host: HTMLElement) => drawingOf(host)?.getAttribute("viewBox");
const chosenOf = (host: HTMLElement) =>
  host.querySelector("[data-box][data-chosen]")?.getAttribute("data-box");
/** Every box's place in the page, to compare two drawings as a person sees them. */
const placesOf = (host: HTMLElement) =>
  Object.fromEntries(
    [...host.querySelectorAll("[data-map-drawing] [data-box]")].map((box) => {
      const rect = box.firstElementChild?.getBoundingClientRect();
      return [
        box.getAttribute("data-box") ?? "",
        [rect?.left, rect?.top, rect?.width, rect?.height].map((n) => Math.round(n ?? 0)).join(),
      ];
    }),
  );
const textOf = (host: HTMLElement, selector: string) =>
  host.querySelector(selector)?.textContent ?? "";
/** Every project's canvas, once the home's first answer is drawn: the view says that level before it too. */
const everyProjectDrawn = async (host: HTMLElement) => {
  await expect
    .poll(() => host.querySelector('[data-map-drawing] [data-box="p-shop"]'))
    .not.toBeNull();
  expect(levelOf(host)).toBe("all");
};

test("draws the home's canvas as a drawing, opened where its words read, with the corner map", async () => {
  const host = mount(standInHome([shopInput(), trail]).reads);
  await everyProjectDrawn(host);
  const svg = one<SVGSVGElement>(host, "[data-map-drawing] > svg");
  // Drawn, not written out: the home's markup became the page's own drawing elements.
  expect(svg).toBeInstanceOf(SVGSVGElement);
  const box = one<SVGGElement>(host, '[data-box="p-shop"]');
  expect(box).toBeInstanceOf(SVGGElement);
  // Six columns do not read fitted to 800 px, so the chosen project's box shows at the reading size.
  expect(chosenOf(host)).toBe("p-shop");
  const outline = box.firstElementChild as SVGRectElement;
  const drawnWidth = outline.getBoundingClientRect().width;
  expect(drawnWidth / Number(outline.getAttribute("width"))).toBeCloseTo(0.8, 2);
  const view = one<HTMLElement>(host, "[data-map-canvas]").getBoundingClientRect();
  const at = outline.getBoundingClientRect();
  expect(at.left).toBeGreaterThanOrEqual(view.left);
  expect(at.right).toBeLessThanOrEqual(view.right);
  expect(at.top).toBeGreaterThanOrEqual(view.top);
  expect(at.bottom).toBeLessThanOrEqual(view.bottom);
  expect(host.querySelector("[data-map-mini]")).not.toBeNull();
  // The chosen box's words show under the canvas, with what Enter does.
  expect(textOf(host, "[data-map-read]")).toContain(shopInput().name);
  expect(textOf(host, "[data-map-read]")).toContain(words.nowPanelMapHintProject());
});

test("shows a refused canvas's words in the drawing's place", async () => {
  const home = standInHome([shopInput(), trail]);
  home.state.faulty = true;
  const host = mount(home.reads);
  await expect.poll(() => host.querySelector('[data-map-note="refused"]')).not.toBeNull();
  const refused = await home.answer({});
  expect(refused.refused).toContain("overlaps");
  expect(textOf(host, '[data-map-note="refused"]')).toBe(refused.refused);
  expect(drawingOf(host)).toBeNull();
  expect(host.querySelector("[data-map-mini]")).toBeNull();
});

test("shows stored results at once while the count runs, then swaps the count in with nothing moved", async () => {
  const shop = shopInput();
  const home = standInHome([shop, trail]);
  const host = mount(home.reads, { project: "shop", chosen: "g-runs-from-a-fresh-copy" });
  await expect.poll(() => levelOf(host)).toBe("project");
  const root = one<HTMLElement>(host, "[data-project-map]");
  const gate = '[data-box="g-runs-from-a-fresh-copy"]';
  // The stored result reads before any count of the main line has come back.
  expect(textOf(host, gate)).toContain(m.projectMapGatePasses());
  expect(textOf(host, gate)).toContain(m.projectMapGateRechecking());
  expect(root.hasAttribute("data-map-rechecking")).toBe(true);
  expect(textOf(host, "[data-map-measured]")).toBe(words.nowPanelMapNotMeasured());
  expect(textOf(host, "[data-map-running]")).toBe(words.nowPanelMapRechecking());

  one<HTMLElement>(host, "[data-map-canvas]").focus();
  await userEvent.keyboard("+");
  const before = { view: viewBoxOf(host), places: placesOf(host), chosen: chosenOf(host) };
  expect(before.chosen).toBe("g-runs-from-a-fresh-copy");
  // The drawing's place is watched through the swap: it is never left empty.
  let emptied = false;
  const place = one<HTMLElement>(host, "[data-map-drawing]");
  const watch = new MutationObserver(() => {
    if (place.childElementCount === 0) emptied = true;
  });
  watch.observe(place, { childList: true });

  shop.since = { [COMMIT]: 12 };
  home.measured(true);
  await expect
    .poll(() => textOf(host, gate))
    .toContain(m.projectMapGateCommitsSince({ count: 12 }));
  watch.disconnect();
  expect(emptied).toBe(false);
  expect(viewBoxOf(host)).toBe(before.view);
  expect(placesOf(host)).toEqual(before.places);
  expect(chosenOf(host)).toBe(before.chosen);
  expect(textOf(host, gate)).toContain(m.projectMapGatePasses());
  expect(root.hasAttribute("data-map-rechecking")).toBe(false);
  expect(host.querySelector("[data-map-running]")).toBeNull();
  expect(textOf(host, "[data-map-measured]")).toBe(words.nowPanelMapMeasuredNow());

  // A result recorded at the home meanwhile takes its gate's place the same way.
  const journey = '[data-box="g-main-journey-works"]';
  expect(textOf(host, journey)).toContain(m.projectMapGateFails());
  shop.results = { ...shop.results, "main-journey-works": [resultOf("passes")] };
  home.stored();
  await expect.poll(() => textOf(host, journey)).toContain(m.projectMapGatePasses());
  expect(viewBoxOf(host)).toBe(before.view);
  expect(placesOf(host)).toEqual(before.places);
  expect(chosenOf(host)).toBe(before.chosen);

  // Check again starts a new count and keeps the last one in sight meanwhile.
  await userEvent.keyboard("r");
  await expect.poll(() => home.state.asked).toBeGreaterThan(0);
  await expect.poll(() => root.hasAttribute("data-map-rechecking")).toBe(true);
  expect(textOf(host, gate)).toContain(m.projectMapGateCommitsSince({ count: 12 }));
  expect(viewBoxOf(host)).toBe(before.view);
  // The count fails: the mark ends, and the last results and count stay.
  home.measured(false);
  await expect.poll(() => root.hasAttribute("data-map-rechecking")).toBe(false);
  expect(textOf(host, gate)).toContain(m.projectMapGateCommitsSince({ count: 12 }));
  expect(placesOf(host)).toEqual(before.places);
});

test("keeps the last drawing up while a project's canvas is read, and Esc comes back to the project chosen", async () => {
  const home = standInHome([shopInput(), trail]);
  const host = mount(home.reads);
  await everyProjectDrawn(host);
  let release = () => {};
  home.state.holdProjects = new Promise<void>((done) => {
    release = done;
  });
  const root = one<HTMLElement>(host, "[data-project-map]");
  one<HTMLElement>(host, "[data-map-canvas]").focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => root.hasAttribute("data-map-reading")).toBe(true);
  // Every project's canvas still shows until the project's own arrives.
  expect(levelOf(host)).toBe("all");
  expect(host.querySelector('[data-box="p-shop"]')).not.toBeNull();
  release();
  await expect.poll(() => levelOf(host)).toBe("project");
  expect(root.hasAttribute("data-map-reading")).toBe(false);
  expect(chosenOf(host)).toBe("now");
  expect(textOf(host, "[data-map-where]")).toBe(shopInput().name);

  home.state.holdProjects = null;
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => levelOf(host)).toBe("all");
  expect(chosenOf(host)).toBe("p-shop");
});
