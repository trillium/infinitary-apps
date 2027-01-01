import { HOME } from "@shared/deviceNames";
import { type DeviceView, deviceNamed, isPhone } from "@shared/devices";
import type { Pinned, Place } from "@shared/fork_screenMoves";
import type { CardView } from "@shared/fork_screenView";
import {
  isPageScreenId,
  PAGE_REPORT_WORDS,
  pageReport,
  type ScreenShow,
  type ScreenShown,
} from "@shared/screens";
import type { BrowserViewer } from "../browser/browserViews";

/** Where a program's press was drawn (`Screens.press`). */
export type PressDrawn = "seen" | "hidden" | "none";

/** One screen as a program reads it (docs/screens.md, "Reading the screens"). */
export type ScreenView = {
  screen: string;
  /** The computer or phone it is on, by the name the person gave it. */
  on: string;
  /** Its own name, only while the person chose another (`on`): either word names it (`deviceNamed`). */
  ownName?: string;
  /** A desktop window, the phone and iPad app, or a page of the web view in a browser. */
  kind: "window" | "phone" | "browser";
  /** What a web view page may do: `watch` takes navigate and view moves alone. Only a `browser` has one. */
  reach?: "watch" | "full";
  /** The task record a page shows instead of a card, and which of its tabs. */
  record?: { task: string; tab: string };
  /** How far down the front card or record it is, and who holds it there (`screen-moves`). */
  place?: Place;
  pinned?: Pinned;
  /** How it views that card; null when it draws none, absent from a build that does not say (`screen-view`). */
  view?: CardView | null;
  /** The open card it draws in front; null when it draws none. */
  card: string | null;
  /** Whether the screen itself is on view: a window in front and not hidden, a phone app in the foreground. */
  visible: boolean;
  /** When it last said what it shows, in milliseconds since the epoch. */
  since: number;
};

type Entry = {
  shown: ScreenShown;
  /** The paired device it is on; undefined for this computer's own window. */
  device: string | undefined;
  viewer: BrowserViewer;
  at: number;
};

/**
 * How many screens one connection keeps, the oldest word going first: every
 * window of one app shares its connection and says a goodbye when it goes,
 * so this only bounds a connection whose windows went without one.
 */
const SCREENS_PER_CONNECTION = 8;

export type ScreensOptions = {
  /** Every paired device: computers, Macs that control this one, phones. */
  devices: () => readonly Pick<DeviceView, "id" | "name" | "ownName" | "system">[];
  /** The first mate's own computer's name; undefined when none could be read. */
  homeName?: () => string | undefined;
  /** The first mate's own computer's own name, which `homeName` replaces once the person chose one. */
  ownName?: string;
  now: () => number;
  /** Sends one frame to every view that reads screens. */
  send: (show: ScreenShow) => void;
};

/** Which card a screen shows, said by something that is not a window or a phone. */
// i18n-exempt: an error for a caller that is not a screen, never shown
const SCREEN_ONLY = "Only a window or a phone says which card it shows.";

/** The answer to `inf:screens:shown` from a caller with no connection of its own to name the screen by. */
export function screenOnly(): never {
  throw new Error(SCREEN_ONLY);
}

/**
 * The screens that show this first mate's cards (docs/screens.md): each
 * window and each phone says which open card it draws in front on its
 * connection (`inf:screens:shown`), which names the computer or phone it is
 * on, and its word is kept until its goodbye or that connection drops.
 * What a program asks of them goes out as one `inf:screens:show` frame each
 * screen reads for itself.
 */
export class Screens {
  private readonly entries = new Map<string, Entry>();
  private readonly heard = new WeakSet<BrowserViewer>();
  private revisionNow = 0;
  private readonly waiting = new Set<() => void>();

  constructor(private readonly options: ScreensOptions) {}

  /**
   * `inf:screens:shown` from the connection or window `viewer`: a paired
   * view's word names its device, the captain's `view`.
   */
  said(
    viewer: BrowserViewer,
    actor: { kind: string; view?: string } | undefined,
    reported: ScreenShown,
  ) {
    // A page's own connection says its reach and computer; a window's report that
    // reached here over its app's connection was stamped by that app (`WindowScreens`).
    const shown = viewer.page ? pageReport(reported, viewer.page) : this.accepted(viewer, reported);
    this.shown(viewer, actor?.kind === "captain" ? actor.view : undefined, shown);
    return { ok: true as const };
  }

  /** A report from a connection that is no page: a page's id and fields only with each other, and never from a phone. */
  private accepted(viewer: BrowserViewer, shown: ScreenShown): ScreenShown {
    if (shown.closed) return shown;
    const page = isPageScreenId(shown.screen);
    if (page !== (shown.kind === "browser") || (page && viewer.phone))
      throw new Error(PAGE_REPORT_WORDS.windowClaim);
    return shown;
  }

  /** A screen's word, from the connection or window `viewer` on `device` (undefined for this computer's own). */
  shown(viewer: BrowserViewer, device: string | undefined, shown: ScreenShown): void {
    if (shown.closed) {
      // A goodbye drops only the screen this connection holds: one that came back on another stays.
      if (this.entries.get(shown.screen)?.viewer !== viewer) return;
      this.entries.delete(shown.screen);
      this.changed();
      return;
    }
    if (!this.heard.has(viewer)) {
      this.heard.add(viewer);
      viewer.onGone(() => this.gone(viewer));
    }
    const before = this.entries.get(shown.screen);
    // A screen that comes back on a new connection is the same screen; the old one's end no longer drops it.
    this.entries.delete(shown.screen);
    this.entries.set(shown.screen, { shown, device, viewer, at: this.options.now() });
    const own = [...this.entries.values()].filter((entry) => entry.viewer === viewer);
    for (const old of own.slice(0, Math.max(0, own.length - SCREENS_PER_CONNECTION)))
      this.entries.delete(old.shown.screen);
    if (
      before?.shown.card !== shown.card ||
      before.shown.visible !== shown.visible ||
      before.shown.reach !== shown.reach ||
      before.shown.computer !== shown.computer ||
      before.shown.record?.task !== shown.record?.task ||
      before.shown.record?.tab !== shown.record?.tab ||
      JSON.stringify(before.shown.place) !== JSON.stringify(shown.place) ||
      before.shown.pinned?.by !== shown.pinned?.by ||
      JSON.stringify(before.shown.view) !== JSON.stringify(shown.view) ||
      before.device !== device
    )
      this.changed();
  }

  /** Every screen kept, the ones on view first, then the newest word first. */
  list(): ScreenView[] {
    const devices = this.options.devices();
    const views: ScreenView[] = [];
    for (const entry of this.entries.values()) {
      const device =
        entry.device === undefined ? undefined : devices.find((one) => one.id === entry.device);
      // A device removed since is no screen to name.
      if (entry.device !== undefined && !device) continue;
      const page = entry.shown.kind === "browser";
      // A page is on the computer its address names: a paired device of that name, else the
      // name Tailscale gave, else (a loopback page) the computer that serves it.
      const named =
        page && entry.shown.computer !== undefined
          ? devices.find((one) => deviceNamed(one, entry.shown.computer as string))
          : undefined;
      const place = named ?? device;
      const on =
        place?.name ??
        (page ? entry.shown.computer : undefined) ??
        this.options.homeName?.() ??
        HOME.the;
      const ownName = place
        ? place.ownName
        : page && entry.shown.computer
          ? undefined
          : this.options.ownName;
      views.push({
        screen: entry.shown.screen,
        on,
        ...(ownName !== undefined && ownName !== on ? { ownName } : {}),
        kind: page ? "browser" : device && isPhone(device) ? "phone" : "window",
        ...(page && entry.shown.reach ? { reach: entry.shown.reach } : {}),
        ...(entry.shown.record ? { record: entry.shown.record } : {}),
        ...(entry.shown.place ? { place: entry.shown.place } : {}),
        ...(entry.shown.pinned ? { pinned: entry.shown.pinned } : {}),
        ...(entry.shown.view !== undefined ? { view: entry.shown.view } : {}),
        card: entry.shown.card,
        visible: entry.shown.visible,
        since: entry.at,
      });
    }
    return views.sort((a, b) => Number(b.visible) - Number(a.visible) || b.since - a.since);
  }

  /**
   * Where `screen` is reached, for what only it can do, such as a picture
   * (docs/screens.md, "A picture of a screen"): its row as `list` reads it,
   * the paired device it is on (undefined for this computer's own window)
   * and the connection or window it said it on. Undefined when it is not up.
   */
  reach(
    screen: string,
  ): { view: ScreenView; device: string | undefined; viewer: BrowserViewer } | undefined {
    const view = this.list().find((one) => one.screen === screen);
    const entry = this.entries.get(screen);
    if (!view || !entry) return undefined;
    return { view, device: entry.device, viewer: entry.viewer };
  }

  /** Counts each change to what the screens show; a program names it to wait for the next. */
  revision(): number {
    return this.revisionNow;
  }

  /** Resolves once the screens changed after `revision`, or after `ms` with nothing new. */
  changedAfter(revision: number, ms: number): Promise<void> {
    if (this.revisionNow !== revision) return Promise.resolve();
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.waiting.delete(done);
        resolve();
      };
      const timer = setTimeout(done, Math.max(ms, 0));
      this.waiting.add(done);
    });
  }

  /** Asks `screen` to bring `card` to its front. */
  front(screen: string, card: string): void {
    this.options.send({ card, screen });
  }

  /**
   * Asks every screen that shows `card` to draw `action` pressed: `seen`
   * when one shows it on view, so the press waits for it to be seen,
   * `hidden` when only screens out of view do, and `none` when no screen
   * shows it and nothing was sent.
   */
  press(card: string, action: string): PressDrawn {
    const showing = this.list().filter((one) => one.card === card);
    if (showing.length === 0) return "none";
    this.options.send({ card, press: action });
    return showing.some((one) => one.visible) ? "seen" : "hidden";
  }

  /** The press `action` on `card` ended: a card it left open draws the button as before. */
  release(card: string, action: string): void {
    this.options.send({ card, release: action });
  }

  private gone(viewer: BrowserViewer): void {
    // A window's viewer outlives its page and is heard going once per page; its next page's first word listens again.
    this.heard.delete(viewer);
    let dropped = false;
    for (const [screen, entry] of this.entries)
      if (entry.viewer === viewer) {
        this.entries.delete(screen);
        dropped = true;
      }
    if (dropped) this.changed();
  }

  private changed(): void {
    this.revisionNow += 1;
    for (const wake of [...this.waiting]) wake();
  }
}
