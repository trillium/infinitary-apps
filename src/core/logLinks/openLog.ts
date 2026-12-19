import type { ActionName, HandoverOffer } from "@shared/actions";
import { OPEN_CARD_PAGE_OP } from "@shared/cardPages";
import { type Card, FIRSTMATE_CARD_META } from "@shared/cards";
import { isPhoneSystem } from "@shared/deviceNames";
import type { FmEvent } from "@shared/events";
import * as m from "@shared/i18n/messages.generated";
import { LOG_PAGE_CARD_ARG } from "@shared/logLinks";
import { WINDOW_RUN_WORDS } from "@shared/windowRun";
import type { WordsPassed } from "@shared/wordsAuthority";
import { askedFromAView, askedFromAWebPage, askingView } from "../askedFromAView";
import { pressedOnWords } from "../askedOnWords";
import { LOCAL_CLIENT } from "../connection/connection";
import { fileOnWords, spokenFrom } from "../orchestrator/arriveOnWords";
import { escapeCardText } from "../orchestrator/cardText";
import type { LogPageHandler } from "../orchestrator/crewSupervisorOptions";
import type { TaskService } from "../tasks/taskService";
import {
  type OpenWindow,
  resolveScreen,
  type ScreenDevice,
  UnknownScreen,
} from "../windowRunChannels";
import { type LogDevice, LogPasses } from "./passes";
import { LogLinkStore } from "./store";

/** How long a browser on the named computer has to load the page: one that was not running starts first. */
export const LOG_TAKE_WAIT_MS = 20_000;

/** The devices a log can be opened on, and what this computer is called. */
export type LogDevices = {
  list: () => readonly ScreenDevice[];
  /** This computer's name as every place shows it. */
  homeName: () => string;
};

type Opened = { opened: true; device: string } | { opened: false; message: string };

/**
 * Opens the log in the browser of the computer the captain's words name, or
 * the one they spoke from (docs/web-view.md, "The log page"): its window is
 * handed an address with a one-time pass, and the act counts as done only
 * once a browser swapped the pass for its own link. Anything short of that
 * ends the pass, so the caller can put up the card with no second link
 * possible. A phone opens no page by itself, so its answer is that card.
 */
export async function openLogOnWords(
  host: {
    openWindow?: OpenWindow;
    passes: Pick<LogPasses, "make">;
    devices: LogDevices;
    tasks: Pick<TaskService, "capture">;
    broadcast: (event: FmEvent) => void;
  },
  on: NonNullable<HandoverOffer["opensLog"]>["on"],
  facts: { action: ActionName; words: WordsPassed },
): Promise<Opened> {
  const target = targetOf(on, facts.words.place, host.devices);
  if (target.phone) return { opened: false, message: pressItThere(target.name) };
  const pass = host.passes.make({ id: target.id, name: target.name });
  // i18n-exempt: an answer served to the first mate's tool, never shown
  if (!pass) return { opened: false, message: "The web view went off before the log could open." };
  const asked = await host.openWindow?.(
    { deviceId: target.id, name: target.name },
    { kind: "open", target: "card-page", cardPage: { address: pass.address } },
  );
  if (!asked || (!asked.ran && !asked.unsure)) {
    pass.end();
    // i18n-exempt: an answer served to the first mate's tool, never shown
    return { opened: false, message: asked?.message ?? "No window is connected." };
  }
  if (!(await pass.taken(LOG_TAKE_WAIT_MS)))
    return {
      opened: false,
      // i18n-exempt: an answer served to the first mate's tool, never shown
      message: `The window on ${target.name} was asked, but no browser there loaded the page within ${LOG_TAKE_WAIT_MS / 1000} seconds. Infinitary there may be from before it could open the log, or that computer may be off the tailnet.`,
    };
  // i18n-exempt: activity trail words beside its sibling lines
  fileOnWords(host, facts, `opened the log in the browser on ${target.name}`);
  return { opened: true, device: target.name };
}

// i18n-exempt: an answer served to the first mate's tool, never shown
const pressItThere = (phone: string) =>
  `${phone} opens a page only from a press in its own app, so the captain presses Open the log there once.`;

/** The device the log opens on: the one named, else the screen the words came from, else this computer. */
function targetOf(
  on: string | undefined,
  place: WordsPassed["place"],
  devices: LogDevices,
): { id: string; name: string; phone?: true } {
  const home: ScreenDevice = { id: LOCAL_CLIENT, name: devices.homeName() };
  if (on === undefined) {
    if (place?.phone) return { id: "", name: place.name, phone: true };
    const from = spokenFrom(place, home.name);
    return { id: from.deviceId, name: from.name };
  }
  const screen = resolveScreen(on, devices.list(), home.name);
  // A web view's page is a window of this home in some browser, not a device with one of its own.
  if (screen.forwardTo) throw new UnknownScreen(WINDOW_RUN_WORDS.noScreen(on));
  const { deviceId, name } = screen.device;
  const device = [home, ...devices.list()].find((one) => one.id === deviceId);
  // `iphone` with none paired names no device, and is still a phone.
  if (!device || isPhoneSystem(device.system)) return { id: deviceId, name, phone: true };
  return { id: deviceId, name: device.name };
}

/** The log's links and passes at this computer, with Open the log's press answered: the pressing device's own address, for the view that pressed alone. */
export function startHomeLog(options: {
  paths: { userData: string };
  host: { webViewPage?: () => string | null };
  devices: Pick<LogDevices, "list">;
  homeName: LogDevices["homeName"];
  supervisor: { hostOps: { setLogPage(handler: LogPageHandler): void } };
}) {
  /** Where the web view serves the page now, or null while it is off. */
  const page = () => options.host.webViewPage?.() ?? null;
  const devices: LogDevices = { list: () => options.devices.list(), homeName: options.homeName };
  const links = new LogLinkStore(options.paths.userData);
  const passes = new LogPasses({ links, page });
  options.supervisor.hostOps.setLogPage({
    check: () => {
      if (page() === null) throw new Error(m.settingsLogLinksWebViewOff());
      const place = pressedOnWords()?.place;
      if (place?.phone) throw new Error(pressItThere(place.name));
    },
    open: () => passes.make(pressingDevice(devices))?.address,
  });
  return { links, passes, devices };
}

export type HomeLog = ReturnType<typeof startHomeLog>;

/** The card whose button opens the log on the device that presses it. It holds no address: the press is answered with one. */
export function openLogCard(
  offer: HandoverOffer,
): Omit<Card, "author" | "priority" | "status" | "createdAt" | "replies"> {
  return {
    id: offer.cardId,
    title: offer.title,
    meta: FIRSTMATE_CARD_META,
    body: offer.paragraphs.map((text) => `<p>${escapeCardText(text)}</p>`).join(""),
    actions: [
      {
        id: "open-log",
        label: offer.label,
        variant: "primary",
        default: true,
        effect: { kind: "host", op: OPEN_CARD_PAGE_OP, arg: LOG_PAGE_CARD_ARG },
      },
      { id: "not-now", label: offer.decline, variant: "secondary", declines: true },
    ],
  };
}

/** The device whose press this is. A web view's page, or a view no longer paired by that id, is some browser, so its link replaces no device's. */
function pressingDevice(devices: LogDevices): LogDevice {
  const words = pressedOnWords();
  if (words) {
    const from = spokenFrom(words.place, devices.homeName());
    return { id: from.deviceId, name: from.name };
  }
  const view = askingView();
  if (view !== undefined) {
    const device = devices.list().find((one) => one.id === view);
    if (device) return { id: device.id, name: device.name };
  }
  if (askedFromAView() || askedFromAWebPage()) return { name: m.cardBrowserWord() };
  return { id: LOCAL_CLIENT, name: devices.homeName() };
}
