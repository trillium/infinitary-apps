import { ACTIONS } from "@shared/actions";
import { isPhoneSystem } from "@shared/deviceNames";
import { type DeviceView, deviceNamed, isControllingComputer } from "@shared/devices";
import {
  type SizeStep,
  steppedSize,
  UI_SIZES,
  type UiSize,
  uiSizeSchema,
} from "@shared/preferences";
import { sizeValue } from "@shared/settingValues";
import { z } from "zod";
import type { ConnectorHost } from "./connectorTools";

/**
 * The `zoom` tool's arguments, words and run (docs/screens.md, "Zoom"). It
 * reads or makes the `window-size` catalog change the Size picker, the size
 * keys and the first mate make, so the whole window grows or shrinks, the
 * cards' words with it. The first mate's own computer changes its own Size;
 * a computer that controls it is asked through its window, as the first mate
 * asks one (docs/view.md, "What the first mate asks of a window").
 */

/**
 * A window's own setting, asked of the window of a computer that controls
 * the first mate's, as the first mate asks it: that computer, the catalog
 * line, and with a change the value its window read just before.
 */
export type ConnectorWindow = { deviceId: string; name: string; action: string; read?: unknown };

const STEPS = { larger: "in", smaller: "out", reset: "reset" } as const satisfies Record<
  string,
  SizeStep
>;

// i18n-exempt: read by the connected program, never shown to a person
const SIZES_WORDS = `${UI_SIZES.slice(0, -1).join(", ")} or ${UI_SIZES.at(-1)}`;

export const zoomArguments = {
  machine: z
    .string()
    .min(1)
    .max(80)
    .describe("The computer whose Infinitary window to zoom, by the name screens shows or its own"),
  zoom: z
    .union([uiSizeSchema, z.enum(["larger", "smaller", "reset"])], {
      // i18n-exempt: read by the connected program, never shown to a person
      error: `takes ${SIZES_WORDS}, or larger, smaller or reset`,
    })
    .optional()
    .describe(`A percent, ${SIZES_WORDS}, or larger, smaller or reset; leave it out to read it`),
};

export type ZoomAsked = { machine: string; zoom?: UiSize | keyof typeof STEPS };

// i18n-exempt: read by the connected program, never shown to a person
export const ZOOM_DESCRIPTION = [
  "Reads or sets the zoom of Infinitary's window on one computer: the whole window grows or shrinks, its words and the cards' words with it, as the Size setting and the size keys do.",
  `machine names the computer, by the name screens shows as on or its own name, in any case: {"machine": "macbook"} answers its zoom, such as {"machine": "macbook", "zoom": 100, "zooms": [${UI_SIZES.join(", ")}]}.`,
  `zoom sets it, as a percent, ${SIZES_WORDS}: {"machine": "macbook", "zoom": 125}; or by one step: {"machine": "macbook", "zoom": "larger"}, "smaller", or "reset" for 100. A set answers the zoom it had as was.`,
  "When someone says the words are too small to read, larger is one step up; ask again for another.",
  "A phone or tablet has no zoom here: its words follow its own text size setting.",
].join(" ");

/** What the tool needs of the connector: its host, and the Settings switch over it, on until the person turns it off. */
export type ZoomHost = Pick<ConnectorHost, "dispatch" | "home"> & { on: () => boolean };

/** The tool as the connector serves it, in the `screens` ability. */
export function zoomTool(host: Pick<ConnectorHost, "dispatch" | "home">, on: () => boolean) {
  return {
    name: "zoom",
    ability: "screens" as const,
    description: ZOOM_DESCRIPTION,
    input: z.strictObject(zoomArguments),
    run: (input: ZoomAsked) => zoom(input, { dispatch: host.dispatch, home: host.home, on }),
  };
}

// i18n-exempt: read by the connected program, never shown to a person
export const ZOOM_WORDS = {
  off: "Letting programs zoom Infinitary's windows is off in Settings, Integrations, Connected services: Let programs zoom your windows. Only the person turns it on.",
  phone: (name: string) =>
    `${name} is a phone or tablet: its words follow its own text size setting, and Infinitary keeps no zoom there.`,
  noWindow: (name: string, windows: readonly string[]) =>
    `${name} only runs work: it shows no Infinitary window of this first mate, so it has no zoom here. Infinitary's window is on ${windows.join(", ")}.`,
  unknown: (name: string, windows: readonly string[]) =>
    `No computer is named ${name}. Infinitary's window is on ${windows.join(", ")}.`,
  several: (name: string) =>
    `More than one computer is named ${name}; name it by its other name, as screens shows it.`,
};

/** Where a zoom goes: the first mate's own computer, or another's window, asked over its connection. */
type Target = { name: string; window?: Omit<ConnectorWindow, "read"> };

async function targetOf(machine: string, host: ZoomHost): Promise<Target> {
  const home = host.home?.();
  if (home && deviceNamed(home, machine)) return { name: home.name };
  const devices = (await host.dispatch("inf:devices:list", [])) as DeviceView[];
  const windows = [
    ...(home ? [home.name] : []),
    ...devices.filter(isControllingComputer).map((one) => one.name),
  ];
  const named = devices.filter((one) => deviceNamed(one, machine));
  if (named.length > 1) throw new Error(ZOOM_WORDS.several(machine));
  const [device] = named;
  if (!device) throw new Error(ZOOM_WORDS.unknown(machine, windows));
  if (isPhoneSystem(device.system)) throw new Error(ZOOM_WORDS.phone(device.name));
  if (!isControllingComputer(device)) throw new Error(ZOOM_WORDS.noWindow(device.name, windows));
  return {
    name: device.name,
    window: { deviceId: device.id, name: device.name, action: "window-size" },
  };
}

/**
 * Reads a window's zoom, or sets it and answers the zoom it had. The request
 * is the catalog line's own, built from the value read just before, which a
 * window's request carries so the window sets only its size and refuses one
 * moved there since (`catalogDispatch`).
 */
export async function zoom(
  asked: ZoomAsked,
  host: ZoomHost,
): Promise<{ machine: string; zoom: UiSize; was?: UiSize; zooms?: UiSize[] }> {
  if (!host.on()) throw new Error(ZOOM_WORDS.off);
  const target = await targetOf(asked.machine, host);
  const line = ACTIONS["window-size"];
  const read = await host.dispatch(line.current as string, [], target.window);
  const was = sizeValue(read).size;
  if (asked.zoom === undefined) return { machine: target.name, zoom: was, zooms: [...UI_SIZES] };
  const size = typeof asked.zoom === "number" ? asked.zoom : steppedSize(was, STEPS[asked.zoom]);
  if (size === was) return { machine: target.name, zoom: was, was };
  const done = await host.dispatch(
    line.change as string,
    line.toRequest({ size }, read, (path) => path),
    target.window ? { ...target.window, read } : undefined,
  );
  return { machine: target.name, zoom: sizeValue(done).size, was };
}
