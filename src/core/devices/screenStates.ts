import { type BuildIdentity, compareBuilds } from "@shared/buildIdentity";
import { type DeviceView, deviceControls, isPhone } from "@shared/devices";
import {
  SCREEN_STATE,
  SCREEN_STATE_WAIT_MS,
  SCREEN_STATE_WORDS,
  type ScreenRow,
  type ScreenState,
  type ScreenStateRequest,
  type ScreenStates,
} from "@shared/screenState";
import { WINDOW_ASK_WORDS } from "@shared/windowAsks";
import { BROWSER_SCREEN } from "@shared/windowRun";
import { LOCAL_CLIENT } from "../connection/connection";
import type { RunningDeviceVersion } from "../connection/connectionTypes";
import { contractChange } from "../connection/contractChanges";
import { NoWindow, type ViewWindows } from "../viewWindows";
import { resolveScreen, UnknownScreen } from "../windowRunChannels";
import type { Screens, ScreenView } from "./screens";

/** A window that answers for its own state (`screen-state.md`). */
const SCREEN_STATE_CHANGE = contractChange(SCREEN_STATE);

/** The first mate's own computer and the build it runs, as the read compares the others with. */
export type HomeBuild = {
  computer: string;
  /** Its app version; null when it could not be read. */
  app: string | null;
  commit: string | null;
  /** True for a run from source. */
  mutable: boolean;
};

export type ScreenStateDeps = {
  screens: Pick<Screens, "list" | "reach">;
  viewWindows: Pick<ViewWindows, "ask">;
  devices: () => readonly Pick<DeviceView, "id" | "name" | "ownName" | "system" | "kind">[];
  ownName: () => string;
  /** The connections' hello facts (`runningVersions`). */
  running: () => readonly RunningDeviceVersion[];
  /** When a computer's window connection was welcomed. */
  welcomedAt: (deviceId: string) => number | undefined;
  /** The hello of the window on the first mate's own computer; undefined when none is connected. */
  localHello: () =>
    | { version: string | null; build?: BuildIdentity; changes: readonly string[] }
    | undefined;
  /** Whether the hello of this computer's window, or this phone's app, lists `screen-state`. */
  supports: (deviceId: string, phone: boolean) => boolean;
  home: () => HomeBuild;
  /** An open card's title, or undefined once it is gone. */
  cardTitle: (cardId: string) => string | undefined;
};

const homeIdentity = (home: HomeBuild): BuildIdentity =>
  home.mutable
    ? { source: true, ...(home.commit ? { commit: home.commit } : {}) }
    : home.commit
      ? { commit: home.commit }
      : {};

/** What a hello said of the build, next to the home's (`compareBuilds`). */
function rowBuild(
  home: HomeBuild,
  said: { app: string | null; build: BuildIdentity | undefined } | "home",
): ScreenRow["build"] {
  if (said === "home")
    return {
      said: true,
      ...(home.app ? { app: home.app } : {}),
      ...(home.commit ? { commit: home.commit } : {}),
      origin: home.mutable ? "source" : "release",
      sameAsHome: true,
    };
  const { app, build } = said;
  if (app === null && !build) return { said: false };
  const contract = home.app ?? "";
  // A hello with a commit but no version (a window beside a command-started first mate) stands no home version in as its contract: only the commit says whether it is the home's build.
  const same =
    app === null
      ? build?.commit && home.commit
        ? build.commit === home.commit
        : undefined
      : compareBuilds(
          { contract, app: home.app ?? undefined, build: homeIdentity(home) },
          { contract: app ?? contract, app: app ?? undefined, build },
        ).same;
  return {
    said: true,
    ...(app ? { app } : {}),
    ...(build?.commit ? { commit: build.commit } : {}),
    ...(build ? { origin: build.source ? ("source" as const) : ("release" as const) } : {}),
    ...(same === undefined ? {} : { sameAsHome: same }),
  };
}

/**
 * What the first mate reads of each head (docs/screens.md, "Reading a head's
 * state"). A bare read answers from what the home holds, at once: its own
 * build, then one row for each window, web page and phone the connections
 * keep. One head named is also asked for its own live state, as a window
 * ask like a screen's picture: a window that lists no `screen-state` is
 * never asked, and one that is silent gives its row and the reason.
 */
export function screenStates(deps: ScreenStateDeps) {
  const rowOf = (view: ScreenView, device: string | undefined): ScreenRow => {
    const home = deps.home();
    const phone = view.kind === "phone";
    const hello =
      device === undefined
        ? undefined
        : deps.running().find((one) => one.deviceId === device && one.role === "view");
    // Only a window or page beside a command-started first mate carries its own build in its hello (`BesideWindow`); one in the home's own process says none, and reads as the home's.
    const hello0 = device === undefined ? deps.localHello() : undefined;
    const local = hello0 && (hello0.version !== null || hello0.build) ? hello0 : undefined;
    const card = view.card;
    const title = card === null ? undefined : deps.cardTitle(card);
    return {
      screen: view.screen,
      on: view.on,
      // i18n-exempt: a kind named in an answer to the first mate, never shown
      kind: phone ? "phone" : view.web ? "web page" : "window",
      reach: "live",
      since: (device === undefined ? undefined : deps.welcomedAt(device)) ?? view.since,
      build:
        device === undefined
          ? local
            ? rowBuild(home, { app: local.version, build: local.build })
            : rowBuild(home, "home")
          : rowBuild(home, { app: hello?.version ?? null, build: hello?.build }),
      card: card === null ? null : { id: card, ...(title !== undefined ? { title } : {}) },
      onView: view.visible,
      lastReport: view.since,
      asks:
        device === undefined
          ? !local || local.changes.includes(SCREEN_STATE_CHANGE)
          : deps.supports(device, phone),
    };
  };

  const read = (): ScreenStates => {
    const home = deps.home();
    const views = deps.screens.list();
    const rows = views.map((view) => rowOf(view, deps.screens.reach(view.screen)?.device));
    const said = new Set(
      views.flatMap((view) => {
        const device = deps.screens.reach(view.screen)?.device;
        return device === undefined ? [] : [device];
      }),
    );
    // A computer or phone that is paired but has said nothing: live if its connection is up, else out of reach.
    for (const device of deps.devices()) {
      const phone = isPhone(device);
      if (said.has(device.id) || !(phone || deviceControls(device.kind))) continue;
      const hello = deps.running().find((one) => one.deviceId === device.id && one.role === "view");
      rows.push({
        on: device.name,
        kind: phone ? "phone" : "window",
        // i18n-exempt: a state named in an answer to the first mate, never shown
        reach: hello ? "live" : "out of reach",
        ...(deps.welcomedAt(device.id) !== undefined
          ? { since: deps.welcomedAt(device.id) as number }
          : {}),
        build: hello ? rowBuild(home, { app: hello.version, build: hello.build }) : { said: false },
        card: null,
        onView: false,
        asks: hello ? deps.supports(device.id, phone) : false,
      });
    }
    return {
      home: {
        computer: home.computer,
        app: home.app,
        commit: home.commit,
        origin: home.mutable ? "source" : "release",
      },
      screens: rows,
    };
  };

  /** The one head `word` names: a screen id, or the words a window run names a screen by. */
  const headOf = (
    word: string,
    bare: ScreenStates,
  ): { view: ScreenView } | { unsaid: ScreenRow } => {
    const views = deps.screens.list();
    const byId = views.find((view) => view.screen === word);
    if (byId) return { view: byId };
    let target: ReturnType<typeof resolveScreen>;
    try {
      target = resolveScreen(word, deps.devices(), deps.ownName());
    } catch (error) {
      if (error instanceof UnknownScreen) throw new Error(SCREEN_STATE_WORDS.notUp(word));
      throw error;
    }
    const there = views.filter((view) => {
      const device = deps.screens.reach(view.screen)?.device;
      if (target.forwardTo) return device === undefined && view.web === true;
      if (target.device.deviceId === LOCAL_CLIENT) return device === undefined && !view.web;
      return device === target.device.deviceId;
    });
    const [only, ...others] = there;
    if (!only) {
      // A computer or phone that is connected but reports no screen: an app from before the screens record, or a current app with no window open.
      const unsaid = bare.screens.filter(
        (row) => row.screen === undefined && row.on === target.device.name,
      );
      const [row] = unsaid;
      if (row && unsaid.length === 1) return { unsaid: row };
      throw new Error(SCREEN_STATE_WORDS.notUp(word));
    }
    if (others.length > 0) throw new Error(SCREEN_STATE_WORDS.several(word));
    return { view: only };
  };

  const ask = async (view: ScreenView, row: ScreenRow): Promise<ScreenStates["asked"]> => {
    const device = deps.screens.reach(view.screen)?.device;
    const withNote = (note: string): ScreenStates["asked"] => {
      row.note = note;
      return { screen: view.screen };
    };
    if (view.kind === "phone") return withNote(SCREEN_STATE_WORDS.phone(view.on));
    if (!row.asks) return withNote(SCREEN_STATE_WORDS.older(view.on));
    try {
      const { result } = await deps.viewWindows.ask(
        { deviceId: device ?? LOCAL_CLIENT, name: view.on },
        "inf:window:screen-state",
        view.web ? [BROWSER_SCREEN] : [],
        undefined,
        {
          ...(device === undefined ? {} : { change: SCREEN_STATE_CHANGE }),
          waitMs: SCREEN_STATE_WAIT_MS,
        },
      );
      const state = result as ScreenState;
      if (state.screen !== view.screen)
        return withNote(SCREEN_STATE_WORDS.otherPage(view.screen, state.screen));
      return { screen: view.screen, state };
    } catch (error) {
      if (error instanceof NoWindow) return withNote(SCREEN_STATE_WORDS.notReached(view.on));
      const said = error instanceof Error ? error.message : "";
      if (said === WINDOW_ASK_WORDS.noAnswer(view.on))
        return withNote(SCREEN_STATE_WORDS.noAnswer(view.on));
      if (said === WINDOW_ASK_WORDS.badAnswer(view.on))
        return withNote(SCREEN_STATE_WORDS.badAnswer(view.on));
      // The window's own words, such as the page that could not read itself.
      return withNote(said || SCREEN_STATE_WORDS.badAnswer(view.on));
    }
  };

  return {
    "inf:screens:state": async (request?: ScreenStateRequest): Promise<ScreenStates> => {
      const bare = read();
      if (request?.screen === undefined) return bare;
      const head = headOf(request.screen, bare);
      if ("unsaid" in head) {
        const { unsaid } = head;
        unsaid.note =
          unsaid.reach === "out of reach"
            ? SCREEN_STATE_WORDS.notReached(unsaid.on)
            : unsaid.kind === "phone"
              ? SCREEN_STATE_WORDS.phone(unsaid.on)
              : unsaid.asks
                ? SCREEN_STATE_WORDS.noWindow(unsaid.on)
                : SCREEN_STATE_WORDS.older(unsaid.on);
        return bare;
      }
      const { view } = head;
      const row = bare.screens.find((one) => one.screen === view.screen);
      if (!row) throw new Error(SCREEN_STATE_WORDS.notUp(request.screen));
      const asked = await ask(view, row);
      return { ...bare, ...(asked ? { asked } : {}) };
    },
  };
}
