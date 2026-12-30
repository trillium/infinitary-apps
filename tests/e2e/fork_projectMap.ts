/**
 * The task board's Map view (src/panels/now/fork_map/mapView.tsx) as a
 * journey finds and presses it: its parts by their hooks, each box's place
 * as the home drew it, and the pointer played in the board's own page.
 * @journey-area src/panels/now/fork_map/
 */
import { expect, type Locator, type Page } from "@playwright/test";
import { boardPage } from "./taskBoard";

/** A box's or a project's id as the drawing writes it. */
export const mapBoxId = (prefix: string, id: string) =>
  `${prefix}-${id.replace(/[^A-Za-z0-9_-]/g, "_")}`;

export type MapRect = { x: number; y: number; width: number; height: number };

/** The Map view's parts in the board's page. */
export function projectMap(page: Page) {
  const board = boardPage(page);
  const drawing = board.locator("[data-map-drawing] > svg");
  const box = (id: string) => drawing.locator(`[data-box="${id}"]`);
  return {
    root: board.locator("[data-project-map]"),
    canvas: board.locator("[data-map-canvas]"),
    drawing,
    box,
    chosen: drawing.locator("[data-box][data-chosen]"),
    stack: (id: string) => drawing.locator(`[data-stack="${id}"]`),
    badge: (id: string) => drawing.locator(`[data-map-badge="${id}"]`),
    /** The words under the canvas about the chosen box. */
    read: board.locator("[data-map-read]"),
    keys: board.locator("[data-map-keys]"),
    find: board.locator("[data-map-find]"),
    count: board.locator("[data-map-count]"),
    where: board.locator("[data-map-where]"),
    stages: board.locator("[data-map-stages] [data-map-stage]"),
    stage: (id: string) => board.locator(`[data-map-stage="${id}"]`),
    stacking: board.locator("[data-map-stack]"),
    measured: board.locator("[data-map-measured]"),
    running: board.locator("[data-map-running]"),
    again: board.locator("[data-map-again]"),
    full: board.locator("[data-map-full]"),
    mini: board.locator("[data-map-mini]"),
    /** The part of the canvas in view, in the canvas's own units: x, y, width, height. */
    viewBox: async () => ((await drawing.getAttribute("viewBox")) ?? "").split(" ").map(Number),
    /**
     * Where the view looks and how close: its middle and its width, in the
     * canvas's units to a thousandth. A card the window made shorter keeps
     * both, where its view box loses height.
     */
    viewMiddle: async () => {
      const [x = 0, y = 0, width = 0, height = 0] = ((await drawing.getAttribute("viewBox")) ?? "")
        .split(" ")
        .map(Number);
      const near = (value: number) => Math.round(value * 1000) / 1000;
      return { x: near(x + width / 2), y: near(y + height / 2), width: near(width) };
    },
    /**
     * Watches the drawing's place from now on. Its answer says how many
     * drawings were swapped in since, and whether the place stood empty at
     * any moment the page could have painted it.
     */
    watchSwaps: async () => {
      type Seen = { swaps: number; empty: boolean };
      const place = board.locator("[data-map-drawing]");
      await place.evaluate((host) => {
        const seen: Seen = { swaps: 0, empty: false };
        (host as Element & { mapSwaps?: Seen }).mapSwaps = seen;
        new MutationObserver(() => {
          seen.swaps += 1;
          if (host.childElementCount === 0) seen.empty = true;
        }).observe(host, { childList: true });
      });
      return (): Promise<Seen> =>
        place.evaluate(
          (host) => (host as Element & { mapSwaps?: Seen }).mapSwaps ?? { swaps: 0, empty: true },
        );
    },
    /** A box's own rect in the canvas's units, as the home drew it. */
    rectOf: (id: string): Promise<MapRect> =>
      box(id).evaluate((each) => {
        // The drawing puts a box's outline first in its group.
        const outline = each.firstElementChild;
        return {
          x: Number(outline?.getAttribute("x")),
          y: Number(outline?.getAttribute("y")),
          width: Number(outline?.getAttribute("width")),
          height: Number(outline?.getAttribute("height")),
        };
      }),
    /** Every drawn box's rect by its id, to compare two drawings. */
    everyRect: (): Promise<Record<string, string>> =>
      drawing.locator("[data-box]").evaluateAll((boxes) =>
        Object.fromEntries(
          boxes.map((each) => {
            const outline = each.firstElementChild;
            return [
              each.getAttribute("data-box") ?? "",
              ["x", "y", "width", "height"].map((name) => outline?.getAttribute(name)).join(","),
            ];
          }),
        ),
      ),
  };
}

type Fraction = { x: number; y: number };

const mouse = (type: string) => ({
  bubbles: true,
  cancelable: true,
  composed: true,
  button: 0,
  buttons: type === "pointerup" ? 0 : 1,
  pointerId: 1,
  pointerType: "mouse",
  isPrimary: true,
});

/**
 * The pointer pressed on `target`, moved by each of `moves` in turn and let
 * go, at a point given as fractions of the target's box; with `twice`, a
 * double click follows the press. The events are dispatched in the target's
 * own page: Chromium hands a hidden window's native pointer to a sandboxed
 * frame unreliably. A recheck's answer swaps the whole drawing in, so a box
 * found a moment before may have left the page by the press, where it would
 * hear nothing; the press is then made again on the box that took its place.
 */
export async function pointerOn(
  target: Locator,
  at: Fraction = { x: 0.5, y: 0.5 },
  moves: readonly { dx: number; dy: number }[] = [],
  twice = false,
): Promise<void> {
  await expect(async () => {
    const pressed = await target.evaluate(
      (element, { at, moves, twice, down, move, up }) => {
        if (!element.isConnected) return false;
        const rect = element.getBoundingClientRect();
        let point = {
          clientX: rect.left + rect.width * at.x,
          clientY: rect.top + rect.height * at.y,
        };
        element.dispatchEvent(new PointerEvent("pointerdown", { ...down, ...point }));
        for (const step of moves) {
          point = { clientX: point.clientX + step.dx, clientY: point.clientY + step.dy };
          element.dispatchEvent(new PointerEvent("pointermove", { ...move, ...point }));
        }
        element.dispatchEvent(new PointerEvent("pointerup", { ...up, ...point }));
        if (twice)
          element.dispatchEvent(
            new MouseEvent("dblclick", {
              bubbles: true,
              cancelable: true,
              composed: true,
              ...point,
            }),
          );
        return true;
      },
      {
        at,
        moves,
        twice,
        down: mouse("pointerdown"),
        move: mouse("pointermove"),
        up: mouse("pointerup"),
      },
    );
    expect(pressed, "the box was still in the page when it was pressed").toBe(true);
  }).toPass();
}

/** A press and a double click on `target`, as a double click arrives, in its own page. */
export function doublePress(target: Locator): Promise<void> {
  return pointerOn(target, { x: 0.5, y: 0.5 }, [], true);
}

/** The wheel turned over the middle of `target`, in its own page; `control` holds Ctrl as it turns. */
export function wheelOn(
  target: Locator,
  delta: { x: number; y: number },
  control = false,
): Promise<void> {
  return target.evaluate(
    (element, { delta, control }) => {
      const rect = element.getBoundingClientRect();
      element.dispatchEvent(
        new WheelEvent("wheel", {
          bubbles: true,
          cancelable: true,
          composed: true,
          clientX: rect.left + rect.width / 2,
          clientY: rect.top + rect.height / 2,
          deltaX: delta.x,
          deltaY: delta.y,
          ctrlKey: control,
        }),
      );
    },
    { delta, control },
  );
}
