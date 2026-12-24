import { homedir } from "node:os";
import { join } from "node:path";
import {
  ACTION_NAMES,
  ACTIONS,
  type ActionActor,
  type ActionLine,
  type ActionName,
  actionActors,
  actionRefusal,
  type DirectionCitation,
  type HandoverOffer,
  isMultiMachineLine,
  isProjectChange,
  OWN_WORDS_ACTIONS,
} from "@shared/actions";
import type { IntegrationsView } from "@shared/integrations";
import type { CoreInvokeChannel } from "@shared/ipc";
import type { KeymapSnapshot } from "@shared/keymap";
import type { KnowledgeDirectionChanged, KnowledgeDirectionHeard } from "@shared/knowledge";
import { REMOTE_ACCESS_DISABLED } from "@shared/managedPolicy";
import { knownPanels } from "@shared/panelArrangement";
import type { Layout } from "@shared/preferences";
import { someRemoteAllowed } from "@shared/remoteAccess";
import { runbookGatesOf } from "@shared/surfaces";
import type { ProjectView } from "@shared/tasks";
import { isWindowChannel, WINDOW_ONLY_CHANNELS } from "@shared/windowAsks";
import {
  needsReadback,
  type PendingReadback,
  PURGE_SAYS,
  readbackWords,
  WORDS_ARRIVAL_ONLY,
  WORDS_STAY_YOURS,
  WORDS_SWITCH_ACTIONS,
  type WordsPassed,
  wordsConsentKinds,
  wordsPassOrigin,
  wordsReach,
} from "@shared/wordsAuthority";
import { parseWithZodRefusal } from "@shared/zodRefusal";
import { Type } from "typebox";
import { inSeatCommands, seatTool } from "../axi/appToolWords";
import { LOCAL_CLIENT } from "../connection/connection";
import type { CardPressRead } from "../connector/cardPress";
import type { CoreDispatch } from "../dispatcher";
import { renderSignInRefusal, SignInRequiredError } from "../forge";
import { DIRECTION_HEARD_FIELD_REFUSAL } from "../orchestrator/captainOverrides";
import { boundTool, stringEnum } from "../session/tools";
import {
  APP_READ_NAMES,
  type AppReadName,
  appReadList,
  type ReadHost,
  runAppRead,
  windowComputer,
} from "./appReads";
import { directionCitedBeside } from "./fork_directionCitation";
import { listSurfaces } from "./personalizeTool";
import { actionLines } from "./settingsLines";

/** Where the captain's words a direction change cites were heard, and when they gave them; neither when it cites none. */
export type HeardDirection = { ok: true; heard?: KnowledgeDirectionHeard; heardAt?: number };

export type AppToolsDelegate = {
  dispatch: CoreDispatch;
  /** Files the hands line's card for the captain; answers what the Firstmate is told. */
  handover?: (target: NonNullable<ActionLine["handover"]>, offer: HandoverOffer) => string;
  /**
   * Puts up the host's own card for a line that proposes (`ActionLine.proposes`),
   * at any wake; answers what the Firstmate is told, or throws a refusal.
   */
  propose?: (action: ActionName, value: unknown) => Promise<string>;
  changeProject?: (action: ActionName, value: unknown, actor: ActionActor) => Promise<string>;
  actor: () => Extract<ActionActor, { kind: "firstmate" }>;
  /**
   * Checks the captain's words a `direction` change cites (`from`, and
   * `task` for a task's Crewmate tab or standing reply) and answers where
   * they were heard, nothing when it cites none, or the refusal.
   */
  heard?: (
    change: DirectionCitation & { op: string; id?: string; text?: string; scope?: string },
  ) => HeardDirection | { ok: false; text: string };
  /**
   * For a direction change that cites no words of the captain's, read before
   * it saves: the words its answer opens with once saved, when the turn
   * carries words or a click it could have cited (`unheardDirectionNotice`).
   */
  unheard?: (
    change: DirectionCitation & { op: string; id?: string; text?: string; scope?: string },
  ) => ((saved: KnowledgeDirectionChanged) => string) | undefined;
  /**
   * Checks the captain's typed words an act cites (`from`, and `task` for a
   * task's Crewmate tab or standing reply) and answers them with where they
   * came from, or the refusal. The switch for the act is read there.
   */
  words?: (
    cite: { from?: string; task?: string },
    action: ActionName,
  ) => { ok: true; passed: WordsPassed } | { ok: false; text: string };
  /** Whether a connected program holds a consent kind's tick (docs/connector.md, "Consents"). */
  connectorHolds?: (service: string, kind: string) => boolean;
  /** Where the typed messages stand, so a readback is answered by words typed after it. */
  wordsSeq?: () => number;
  /**
   * Runs a hands line's card arrival on the captain's words, in the one window they spoke from,
   * and records the act: the page or the exact field its button would open.
   */
  arrive?: (
    target: NonNullable<ActionLine["handover"]>,
    offer: HandoverOffer,
    facts: { action: ActionName; words: WordsPassed },
  ) => Promise<
    | { opened: true; device: string; note?: string }
    | { opened: false; message: string; unknown?: true }
  >;
  /**
   * Reads a card press on the captain's words (`card-press`): the version, the
   * button's consents against where the words came from, and the answers as
   * the window sends them.
   */
  press?: (value: unknown, words: WordsPassed) => Promise<CardPressRead>;
  /** Opens in the captain's window what a pressed button opens, and says what came of it. */
  openPressed?: (effect: { target?: string }, words: WordsPassed) => Promise<string>;
  /** The newest act run on the captain's words, read from its saved operation, with the value that takes it back. */
  lastWordsAct?: () => { action: ActionName; reverse: Record<string, unknown> | null } | undefined;
  /** The home's system, for an offer whose words name its settings; a Mac's unless named. */
  platform?: string;
  /** The window's installed keys, which `keyboard.keys` reads; null or absent with no window open, which reads the saved keys. */
  installedKeys?: () => KeymapSnapshot | null;
  /** The runbooks, which `runbooks.crew` and a runbook's `firstmate.guide` read; absent reads that none are connected. */
  runbooks?: ReadHost["runbooks"];
  /** Measures a computer's low disk by open task, which `computers.largest-tasks` reads. */
  lowDiskTasks?: ReadHost["lowDiskTasks"];
};

/** A direction change's value, as the delegate's checks read it. */
function heardChange(
  value: unknown,
): DirectionCitation & { op: string; id?: string; text?: string; scope?: string } {
  return (value ?? {}) as DirectionCitation & {
    op: string;
    id?: string;
    text?: string;
    scope?: string;
  };
}

/** Where the captain's words a direction change cites were heard, as the delegate checks them. */
function heardOf(
  delegate: AppToolsDelegate,
  value: unknown,
): HeardDirection | { ok: false; text: string } {
  const change = heardChange(value);
  if (typeof change === "object" && change !== null && Object.hasOwn(change, "heard"))
    return { ok: false, text: DIRECTION_HEARD_FIELD_REFUSAL };
  if (change.from === undefined && change.task === undefined) return { ok: true };
  return delegate.heard
    ? delegate.heard(change)
    : { ok: false, text: "Nothing was saved: this seat cannot check the captain's words." };
}

/**
 * The card a hands line offers: the line's own when it has one, built from
 * the value the Firstmate passed and the line's current value, or a plain
 * Open Settings card that says the line.
 */
export async function handoverOffer(
  dispatch: CoreDispatch,
  action: ActionName,
  raw: unknown,
  platform = "darwin",
): Promise<HandoverOffer> {
  const line: ActionLine = ACTIONS[action];
  if (
    [
      "device-invite",
      "device-remove",
      "device-address",
      "device-update",
      "device-tailscale",
      "device-sign-in",
    ].includes(action)
  ) {
    const policy = await dispatch("inf:policy:get", []);
    // Every kind closed; a kind closed alone is refused where its path is.
    if (!someRemoteAllowed(policy.effective)) throw new Error(REMOTE_ACCESS_DISABLED);
  }
  if (!line.offer)
    return {
      cardId: `app-${action}`,
      title: line.line,
      paragraphs: [line.line],
      label: "Open Settings",
      decline: "Not now",
    };
  // A value the line does not read is refused, never offered as something
  // else: an address that is not one never becomes a card for a link.
  const value = parseWithZodRefusal(line.value, raw ?? {}, { prefix: "value" }) as Record<
    string,
    unknown
  >;
  const current = line.current ? await dispatch(line.current as CoreInvokeChannel, []) : null;
  const also = line.offerReads ? await dispatch(line.offerReads, []) : undefined;
  return line.offer(value, current, { platform, ...(also === undefined ? {} : { also }) });
}

/**
 * The window a line's own requests go to (docs/view.md, "What the first mate
 * asks of a window"): the named Mac's that controls this one, for a window's
 * own request, or this computer's window for a key reminder, which only a
 * window keeps. Undefined means the core answers itself.
 */
export async function windowOf(
  dispatch: CoreDispatch,
  line: ActionLine,
  computer: string | undefined,
): Promise<{ deviceId: string; name: string } | undefined> {
  if (computer !== undefined) {
    if (!line.change || !isWindowChannel(line.change))
      throw new Error(
        "computer names a window only for a window's own setting; this one is the first mate's computer's.",
      );
    return windowComputer(dispatch, computer);
  }
  return line.change && WINDOW_ONLY_CHANNELS.has(line.change)
    ? { deviceId: LOCAL_CLIENT, name: "this computer" }
    : undefined;
}

/** The value app_change was given, checked by the line's own schema. */
function checkedValue(line: ActionLine, raw: unknown): Record<string, unknown> {
  return parseWithZodRefusal(line.value, raw, { prefix: "value" }) as Record<string, unknown>;
}

/** Each request preserves unrelated values on the existing whole-value channels. */
export async function actionRequest(
  dispatch: CoreDispatch,
  action: ActionName,
  raw: unknown,
  evidence?: string,
): Promise<unknown[]> {
  const line: ActionLine = ACTIONS[action];
  const value = checkedValue(line, raw);
  let current: unknown = line.current
    ? await dispatch(line.current as CoreInvokeChannel, [])
    : null;
  if (action === "panel") {
    const personal = await dispatch("inf:plugins:personal:list", []);
    const { held: knowledge } = await dispatch("inf:knowledge:enabled", []);
    const rules = await dispatch("inf:automation:list", []);
    const automation = rules.state === "ready" && rules.rules.length > 0;
    const runbooks = await dispatch("inf:settings:runbooks:get", []);
    const projectCards = await dispatch("inf:settings:project-cards:get", []);
    const surfaces = listSurfaces(current as Layout, personal, {
      knowledge,
      automation,
      "project-cards": projectCards.enabled,
      ...runbookGatesOf(runbooks),
    });
    const find = (name: string) => {
      const found =
        surfaces.find((s) => s.id === name) ??
        surfaces.find((s) => s.title.toLowerCase() === name.toLowerCase());
      if (!found)
        throw new Error(
          `No surface "${name}". Your surfaces: ${surfaces.map((s) => s.id).join(", ")}. The captain's panels switch is in Settings.`,
        );
      return found;
    };
    // A reset names no surface: every panel goes back where it asks to be.
    const surface = value.surface === undefined ? undefined : find(value.surface as string);
    // "Put Rolling alpha above Mac CI": the panel it goes next to.
    const next = (value.above ?? value.below) as string | undefined;
    current = {
      layout: current,
      surface,
      surfaces,
      known: knownPanels(personal),
      ...(next !== undefined ? { neighbour: find(next) } : {}),
      ...(value.projects !== undefined
        ? {
            projects:
              value.projects === "all"
                ? null
                : panelProjectIds(
                    value.projects as string[],
                    await dispatch("inf:projects:list", []),
                  ),
          }
        : {}),
    };
  }
  return line.toRequest(
    value,
    current,
    (path) =>
      path === "~" ? homedir() : path.startsWith("~/") ? join(homedir(), path.slice(2)) : path,
    evidence,
  );
}

/**
 * The project ids a panel action's `projects` names, each by id, key or
 * name; an archived or unknown one is refused with the projects it may name.
 */
export function panelProjectIds(
  names: readonly string[],
  projects: readonly Pick<ProjectView, "id" | "key" | "name" | "archived">[],
): string[] {
  const open = projects.filter((project) => !project.archived);
  return names.map((name) => {
    const lower = name.toLowerCase();
    const found =
      open.find((project) => project.id === name) ??
      open.find((project) => project.key.toLowerCase() === lower) ??
      open.find((project) => project.name.toLowerCase() === lower);
    if (!found)
      throw new Error(
        `No project "${name}". Your projects: ${open.map((project) => `${project.name} (${project.key})`).join(", ")}.`,
      );
    return found.id;
  });
}

export function actionValue(action: ActionName, current: unknown): Record<string, unknown> {
  return ACTIONS[action].readValue(current);
}
/**
 * A line's current value for app_state: from the named computer's window when
 * `namedWindow` is set and the line belongs to a window, else this computer's
 * (or this computer's window's for a key reminder, where no window reads null).
 */
async function stateOf(
  delegate: AppToolsDelegate,
  line: ActionLine,
  name: ActionName,
  namedWindow?: { deviceId: string; name: string },
  windowReads?: Map<string, Promise<unknown>>,
): Promise<unknown> {
  const channel = line.current as CoreInvokeChannel;
  if (namedWindow && line.change && isWindowChannel(line.change)) {
    let reading = windowReads?.get(channel);
    if (!reading) {
      reading = delegate.dispatch(channel, [], {
        ...delegate.actor(),
        action: name,
        window: namedWindow,
      });
      windowReads?.set(channel, reading);
    }
    return reading;
  }
  const window = await windowOf(delegate.dispatch, line, undefined);
  if (!window) return delegate.dispatch(channel, []);
  return delegate
    .dispatch(channel, [], {
      ...delegate.actor(),
      action: name,
      window,
    })
    .catch(() => null);
}

/**
 * How to read on from the index, in the reader's flags: a first mate served
 * commands passes `--area`, where the tool takes `area`.
 */
export function stateFlag(name: string): string {
  return seatTool("app_state") === "app_state" ? name : `--${name}`;
}

function actionIndexNext(): string {
  return `${stateFlag("area")} <area> answers a line for each of an area's actions, ${stateFlag("action")} <name> one action whole; ${stateFlag("area")} reads lists the reads.`;
}

/**
 * Said beside a refused area or read: a first mate that guessed a name for
 * one setting read the areas for it instead.
 */
function oneActionPointer(): string {
  return `${stateFlag("action")} <name> answers one action's value format, current value and who may act.`;
}

/**
 * A bare app_state read: the areas and their action names, never a value or
 * schema. The full list ran to about 400,000 characters, more than a first
 * mate conversation holds, and folded one mid-call.
 */
function actionIndex(): { areas: { area: string; actions: ActionName[] }[]; next: string } {
  const areas = new Map<string, ActionName[]>();
  for (const name of ACTION_NAMES) {
    const area = ACTIONS[name].area;
    areas.set(area, [...(areas.get(area) ?? []), name]);
  }
  return {
    areas: [...areas].map(([area, actions]) => ({ area, actions })),
    next: actionIndexNext(),
  };
}

// i18n-exempt: command help served to the first mate
const changeAction = Type.String({
  description: "Catalog action name; list them with app_state, or read one with its --action.",
  examples: [ACTION_NAMES[0]],
});
const changeFields = {
  action: changeAction,
  value: Type.Object({}, { additionalProperties: true }),
  evidence: Type.String({ minLength: 1 }),
  on_words: Type.Optional(Type.Boolean()),
  from: Type.Optional(Type.String({ minLength: 1, maxLength: 200 })),
  task: Type.Optional(Type.String({ minLength: 1, maxLength: 64 })),
  readback: Type.Optional(Type.String({ minLength: 1 })),
  undo: Type.Optional(Type.Boolean()),
  computer: Type.Optional(
    Type.String({
      minLength: 1,
      description:
        "As app_state's computer, for the window the captain means, usually the one captain_at names.",
    }),
  ),
};
const changeParameters = Type.Object(changeFields);

export function createAppTools(delegate: AppToolsDelegate) {
  const readbacks = new Map<string, PendingReadback>();
  let readbackCounter = 0;
  /** What the captain's own typed words, cited with from, do with a line that is theirs to run. */
  const wordsFacts = (name: ActionName) => ({
    onCitedWords: wordsReach(name, ACTIONS[name]),
    ...(needsReadback(name) ? { readback: true } : {}),
  });
  /** What a one-action read answers whole, and an area's line shortens. */
  const actionReading = async (
    name: ActionName,
    namedWindow?: { deviceId: string; name: string },
    windowReads?: Map<string, Promise<unknown>>,
  ) => {
    const line = ACTIONS[name];
    return {
      action: name,
      area: line.area,
      tier: line.tier,
      line: inSeatCommands(line.lineOn?.(delegate.platform ?? "darwin") ?? line.line),
      ...actionActors(line),
      ...(line.tier === "hands" || line.tier === "yours" ? wordsFacts(name) : {}),
      allowedNow:
        line.proposes === true ||
        (line.proposes === "when-asked" && delegate.actor().wake !== "other") ||
        isProjectChange(name) ||
        !actionRefusal(line, { ...delegate.actor(), evidence: "permission preview" }),
      valueSchema: line.value.toJSONSchema(),
      // A window's own setting: app_change's computer names which window.
      ...(line.change && isWindowChannel(line.change) ? { window: true as const } : {}),
      current: actionValue(
        name,
        line.current ? await stateOf(delegate, line, name, namedWindow, windowReads) : null,
      ),
    };
  };
  return [
    boundTool({
      name: "app_state",
      label: "App actions",
      description:
        "App actions. Bare: each area's action names; area answers a line for each: current value, who may act; action answers one whole: schema, current value, who may act (captainAllowed, firstmateAllowed); asked: the captain asked in any form, own-words: their typed words, judgment: your own reason, each at any wake. onCitedWords: what their typed words, cited with from, do: runs it, opens its place in their window, or stays their click; readback true reads back first. area reads lists reads, among them a runbook's crew part your text leaves out.",
      parameters: Type.Object({
        area: Type.Optional(
          stringEnum([
            "projects",
            "appearance",
            "general",
            "panels",
            "intelligence",
            "integrations",
            "automation",
            "reads",
          ]),
        ),
        action: Type.Optional(Type.String({ minLength: 1 })),
        read: Type.Optional(Type.String()),
        args: Type.Optional(Type.Unsafe<Record<string, unknown>>({ type: "object" })),
        computer: Type.Optional(
          Type.String({
            minLength: 1,
            description:
              "For a window's own setting (window true): the computer, by name or id, that controls this one and whose window to read. Omit it for this computer.",
          }),
        ),
      }),
      refusalHints: {
        get area() {
          return oneActionPointer();
        },
      },
      run: async (params) => {
        if (params.read !== undefined) {
          if (params.computer !== undefined)
            throw new Error(
              "Reads answer the first mate's computer; computer names a window only for a window's own setting.",
            );
          if (!APP_READ_NAMES.includes(params.read as AppReadName))
            return {
              text: `${inSeatCommands(await runAppRead(delegate.dispatch, params.read, undefined))} ${oneActionPointer()}`,
            };
          return {
            text: await runAppRead(delegate.dispatch, params.read, params.args, delegate),
          };
        }
        if (params.area === "reads") return { text: inSeatCommands(appReadList()) };
        const named = params.action as string | undefined;
        if (named !== undefined && !ACTION_NAMES.includes(named as ActionName))
          return { text: `No such app action "${named}". ${actionIndexNext()}` };
        if (params.area === undefined && named === undefined)
          return { text: JSON.stringify(actionIndex()) };
        if (named !== undefined) {
          try {
            const namedWindow =
              params.computer !== undefined
                ? await windowComputer(delegate.dispatch, params.computer as string)
                : undefined;
            return { text: JSON.stringify(await actionReading(named as ActionName, namedWindow)) };
          } catch (error) {
            return { text: inSeatCommands(error instanceof Error ? error.message : String(error)) };
          }
        }
        try {
          const namedWindow =
            params.computer !== undefined
              ? await windowComputer(delegate.dispatch, params.computer as string)
              : undefined;
          const windowReads = namedWindow ? new Map<string, Promise<unknown>>() : undefined;
          const area = params.area as string;
          const readings = await Promise.all(
            ACTION_NAMES.filter((name) => ACTIONS[name].area === area).map((name) =>
              actionReading(name, namedWindow, windowReads),
            ),
          );
          return { text: actionLines(area, readings, stateFlag("action")) };
        } catch (error) {
          return { text: inSeatCommands(error instanceof Error ? error.message : String(error)) };
        }
      },
    }),
    boundTool({
      name: "app_change",
      label: "Change app setting",
      description: `Apply a catalog action (names and schemas: app_state). evidence quotes the captain's ask (their message, card choice or schedule), never your own, except a judgment action's reason; ${OWN_WORDS_ACTIONS.join(", ")} need their typed words. For project-settings, project-runs-on and project-move, on_words true declares the exact change their words named; omit it to propose with its source as evidence, applied only on the app’s card, once. Hands offer a card (project-setup at any wake); yours explain. The captain's typed or dictated words also run a hands or yours action, such as card-press for a card's button, when you cite them: from is turn, the id of a card they replied under, crewmate-tab or standing (the last two with task). An action marked readback answers first with words to read back and an id; run it only after the captain says yes in a newer message, passing readback with that id. undo true takes back their latest act on their words, cited the same way.`,
      parameters: changeParameters,
      // A guessed action must fail preflight, before any earlier command on its line runs.
      validationFields: { action: stringEnum(ACTION_NAMES) },
      run: async (params, signal) => {
        try {
          const action = params.action as ActionName;
          let value: unknown = params.value;
          let evidence = params.evidence as string;
          if (params.undo === true) {
            const entry = delegate.lastWordsAct?.();
            if (!entry)
              return { text: "No earlier act on the captain's words is kept to take back." };
            // Only the latest can be taken back, and the call names it.
            if (entry.action !== action)
              return {
                text: `Their latest act on their words was ${entry.action}, not ${action}; name ${entry.action} to take it back.`,
              };
            if (!entry.reverse)
              return {
                text: `${entry.action} has no earlier value to put back, so words cannot take it back; the captain undoes it in Settings.`,
              };
            value = entry.reverse;
            evidence = `undo: ${evidence}`;
          }
          if (!ACTION_NAMES.includes(action))
            return {
              text: inSeatCommands(`No such app action "${action}". Bare app_state lists them.`),
            };
          // A proposal changes nothing: only the captain's click on the host's
          // card runs the change. One that asks consent to a setting still
          // waits for the captain's ask (`when-asked`), and typed words cited
          // with from run it below instead (your-words-act-like-clicks).
          const { proposes } = ACTIONS[action];
          const asksConsent =
            proposes !== undefined &&
            params.from === undefined &&
            delegate.actor().wake !== "other";
          if (proposes === true || asksConsent)
            return {
              text: delegate.propose
                ? await delegate.propose(action, value)
                : inSeatCommands(ACTIONS[action].line),
            };
          const named = (value as { surface?: unknown } | undefined)?.surface;
          const window = await windowOf(
            delegate.dispatch,
            ACTIONS[action],
            params.computer as string | undefined,
          );
          if (action === "direction") {
            const beside = directionCitedBeside(value, { from: params.from, task: params.task });
            if (!beside.ok) return { text: beside.text };
            value = beside.value;
          }
          const cited = action === "direction" ? heardOf(delegate, value) : { ok: true as const };
          if (!cited.ok) return { text: cited.text };
          const unheard =
            action === "direction" && !cited.heard
              ? delegate.unheard?.(heardChange(value))
              : undefined;
          // The captain's typed words run a hands or yours act as their click
          // would, and the one switch that lets them: the host checks them,
          // never the first mate's claim (`WordsPassed`).
          const line = ACTIONS[action];
          let words: WordsPassed | undefined;
          const wantsWords =
            action !== "direction" &&
            (line.tier === "hands" || line.tier === "yours" || WORDS_SWITCH_ACTIONS.has(action)) &&
            (params.from !== undefined || WORDS_SWITCH_ACTIONS.has(action));
          if (wantsWords) {
            const checked = delegate.words?.({ from: params.from, task: params.task }, action);
            if (!checked)
              return { text: "Words refused: this seat cannot check the captain's words." };
            if (!checked.ok) return { text: checked.text };
            const origin = wordsPassOrigin(
              checked.passed.screen,
              action,
              wordsConsentKinds(action),
              delegate.connectorHolds ?? (() => false),
            );
            if (!origin.ok) return { text: `Words refused: nothing ran. ${origin.why}` };
            words = checked.passed;
          }
          if (words && action in WORDS_STAY_YOURS)
            return { text: inSeatCommands(`${WORDS_STAY_YOURS[action]} ${line.line}`) };
          // A line that offered a card before it ran on words keeps the card's own
          // refusals (out of reach, another version, not by address): they throw
          // from the offer, so a computer the card would refuse is never acted on.
          if (words && line.tier === "hands" && line.change && line.offer)
            await handoverOffer(delegate.dispatch, action, value, delegate.platform);
          // A press is read against its card first: the version, the button's
          // own consents and the answers; a danger or discard button reads back.
          let pressSays: string | undefined;
          let pressLabel = "";
          let earlier: string | undefined;
          if (action === "card-press") {
            if (!words)
              return {
                text: "Words refused: nothing ran. card-press runs only on the captain's typed words; cite them with from (turn, a card's id, crewmate-tab or standing with task).",
              };
            if (!delegate.press) return { text: "This seat cannot press a card." };
            // The yes that follows a readback quotes nothing: answers are checked against the words they were read back for too.
            earlier = params.readback ? readbacks.get(params.readback)?.said : undefined;
            const read = await delegate.press(
              value,
              earlier ? { ...words, words: `${earlier}\n${words.words}` } : words,
            );
            if (!read.ok) return { text: read.text };
            value = read.value;
            pressSays = read.readback;
            pressLabel = read.label;
            words = { ...words, press: { button: read.label, card: read.title } };
          }
          // A readback names what will run and waits for a yes typed after it.
          if (words && (needsReadback(action) || pressSays !== undefined)) {
            const held = params.readback ? readbacks.get(params.readback) : undefined;
            const wording = JSON.stringify(value);
            const answered =
              held &&
              held.action === action &&
              held.value === wording &&
              (words.seq !== undefined ? words.seq > held.seq : (words.at ?? 0) > held.at);
            if (!answered) {
              // The card's own words name the computer and the effect.
              let says = action === "purge" ? PURGE_SAYS : (pressSays ?? "");
              if (line.says) {
                const read = line.current
                  ? await delegate.dispatch(line.current as CoreInvokeChannel, []).catch(() => null)
                  : null;
                const also = line.offerReads
                  ? await delegate.dispatch(line.offerReads, []).catch(() => null)
                  : undefined;
                says = line.says((value ?? {}) as Record<string, unknown>, read, also);
              } else if (line.offer) {
                const offer = await handoverOffer(
                  delegate.dispatch,
                  action,
                  value,
                  delegate.platform,
                );
                says = [offer.title, ...offer.paragraphs].join(" ");
              }
              const id = `rb-${++readbackCounter}`;
              readbacks.set(id, {
                action,
                value: wording,
                seq: delegate.wordsSeq?.() ?? words.seq ?? 0,
                at: Date.now(),
                said: earlier ? `${earlier}\n${words.words}` : words.words,
              });
              return {
                text: JSON.stringify({
                  readback: id,
                  say: readbackWords(says, wordsReach(action, line) === "opens"),
                  next: `Read this to the captain. When they say yes in a new message, call ${seatTool("app_change")} again with the same action and value, this readback id and from citing that message. Nothing ran.`,
                }),
              };
            }
            if (held) readbacks.delete(params.readback as string);
          }
          const actor: ActionActor = {
            ...delegate.actor(),
            action,
            evidence,
            projectWords: params.on_words === true,
            ...(signal ? { signal } : {}),
            ...(action === "panel" && typeof named === "string" ? { target: named } : {}),
            ...(window ? { window } : {}),
            ...(cited.heard ? { heard: cited.heard } : {}),
            ...(words ? { words } : {}),
            ...(cited.heardAt === undefined ? {} : { heardAt: cited.heardAt }),
          };
          // A window's own request, and the reads around it, go to that window.
          const asked: CoreDispatch = ((channel: CoreInvokeChannel, args: unknown) =>
            delegate.dispatch(channel, args, actor)) as CoreDispatch;
          if (isProjectChange(action) && delegate.changeProject)
            return { text: await delegate.changeProject(action, value, actor) };
          // A sign-in, key, secret or joining link, and an act with no request
          // of its own, runs the card's arrival on the words: its page or exact
          // field opens in the window they spoke from, no value passes through a
          // message, and a link shows only where the captain looks.
          if (words && line.tier === "hands" && line.handover && opensPlace(action, line)) {
            const offer = await handoverOffer(delegate.dispatch, action, value, delegate.platform);
            // The window did what the card's button would, so no card stays up to
            // ask for the same step twice; the card only stands in where no
            // window took the step.
            const arrived = await delegate.arrive?.(line.handover, offer, { action, words });
            if (arrived?.opened && offer.opensLog)
              return {
                // i18n-exempt: an answer served to the first mate's tool, never shown
                text: `Opened the log on the captain's words, in the browser on ${arrived.device}: its page loaded and that browser now keeps its own read-only link.`,
              };
            if (arrived?.opened) {
              return {
                // i18n-exempt: an answer served to the first mate's tool, never shown
                text: `Opened ${offer.title} on the captain's words, in the window on ${arrived.device}${arrived.note ? ` (${arrived.note})` : ""}; they type any key or password there themselves, and a link shows only there.${offer.note ? ` ${offer.note}` : ""}`,
              };
            }
            // A window that never answered may have opened it, so no card is filed
            // that could make a second link or sign-in.
            if (arrived && "unknown" in arrived)
              return {
                // i18n-exempt: an answer served to the first mate's tool, never shown
                text: `I cannot tell whether it opened: ${arrived.message} Ask the captain to look before asking again.`,
              };
            const why = !arrived
              ? ""
              : ` ${offer.opensLog ? "Not opened on the words alone" : "No window took it"}: ${arrived.message}`;
            return {
              text: `${delegate.handover ? delegate.handover(line.handover, offer) : inSeatCommands(line.line)}${why}${offer.note ? ` ${offer.note}` : ""}`,
            };
          }
          const refusal = actionRefusal(line, actor);
          if (refusal) {
            if (line.tier === "hands" && line.handover && delegate.actor().wake !== "other") {
              if (!delegate.handover)
                return {
                  text: isMultiMachineLine(line)
                    ? inSeatCommands(line.line)
                    : `${inSeatCommands(line.line)} Use ${seatTool("emit_card")} with an open ${line.handover} button.`,
                };
              const offer = await handoverOffer(
                delegate.dispatch,
                action,
                value,
                delegate.platform,
              );
              return { text: delegate.handover(line.handover, offer) };
            }
            return { text: inSeatCommands(`${refusal} ${line.line}`) };
          }
          if (!line.change) return { text: inSeatCommands(line.line) };
          // A window's request is built from one reading of its value, which
          // the change carries so the window changes only what it changes.
          const read = window ? await asked(line.current as CoreInvokeChannel, []) : undefined;
          const reading: CoreDispatch = window
            ? (((channel: CoreInvokeChannel, args: unknown) =>
                channel === line.current
                  ? Promise.resolve(read)
                  : asked(channel, args)) as CoreDispatch)
            : asked;
          const args = await actionRequest(reading, action, value, evidence);
          // What puts the act back is worked out before it runs, from the
          // value as read then, and rides the words into its one record.
          if (words) {
            const was = line.current
              ? actionValue(action, await asked(line.current as CoreInvokeChannel, []))
              : {};
            const parsed = line.value.safeParse(value);
            words = {
              ...words,
              reverse:
                parsed.success && line.reverse
                  ? line.reverse(parsed.data as Record<string, unknown>, was)
                  : null,
            };
            actor.words = words;
          }
          const answer = window
            ? await delegate.dispatch(line.change as CoreInvokeChannel, args, {
                ...actor,
                window: {
                  ...window,
                  read,
                  ...(line.sets
                    ? {
                        sets: line.sets(checkedValue(line, value)),
                      }
                    : {}),
                },
              })
            : await asked(line.change as CoreInvokeChannel, args);
          // A change its own channel refused ran nothing and keeps no undo.
          const refused = (answer as { ok?: unknown; refused?: unknown } | null)?.refused;
          if ((answer as { ok?: unknown } | null)?.ok === false && typeof refused === "string")
            return {
              text: `Nothing changed: ${ABILITY_REFUSED[refused] ?? `the app refused it (${refused})`}`,
            };
          // A press the card refused ran nothing: say only that.
          if (action === "card-press" && (answer as { refusal?: string } | null)?.refusal)
            return { text: `Nothing was pressed: ${(answer as { refusal: string }).refusal}` };
          // A pressed button that opens a page does it in the window they spoke from.
          const pressedEffect = (answer as { effect?: { target?: string } } | null)?.effect;
          const opened =
            action === "card-press" && pressedEffect && words
              ? await delegate.openPressed?.(pressedEffect, words)
              : undefined;
          // A window answers its whole value with the change, checked as it
          // arrives, so a change it made is never lost to a read after it.
          const result =
            window || action === "integration-settings" || !line.current
              ? answer
              : await asked(line.current as CoreInvokeChannel, []);
          // The notice is the answer's first field, before the long list of
          // every direction, so it is read first and the answer stays JSON.
          const notice = unheard?.(answer as KnowledgeDirectionChanged);
          return {
            text: JSON.stringify({
              ...(notice ? { notice } : {}),
              action,
              ...(words ? { onYourWords: true } : {}),
              ...(pressLabel ? { pressed: pressLabel } : {}),
              ...(opened ? { window: opened } : {}),
              ...(line.answers ? { answer: line.answers(answer) } : {}),
              ...((action === "integration-settings" &&
                (result as IntegrationsView).refreshPending) ||
              !line.current
                ? {}
                : {
                    current: line.changedValue
                      ? line.changedValue(result, checkedValue(line, value))
                      : actionValue(action, result),
                  }),
            }),
          };
        } catch (error) {
          if (error instanceof SignInRequiredError)
            return { text: renderSignInRefusal(error.refusal) };
          return { text: inSeatCommands(error instanceof Error ? error.message : String(error)) };
        }
      },
    }),
  ];
}

/** Whether a hands line, on the captain's words, runs its card's arrival and no request of its own. */
function opensPlace(action: ActionName, line: ActionLine): boolean {
  return WORDS_ARRIVAL_ONLY.has(action) || !line.change;
}

// i18n-exempt: answers served to the first mate, never shown to a person
const ABILITY_REFUSED: Record<string, string> = {
  last: "that is the computer's last switch on, so Settings → Devices asks there to remove the computer instead.",
  fixed: "that switch cannot be changed on this kind of computer.",
  unknown: "no computer with that id is paired.",
  unreadable: "the computer's switches cannot be read now.",
};
