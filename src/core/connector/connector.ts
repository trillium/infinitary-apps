import { escapeHtml } from "@shared/cardBodyMarkup";
import type { CardAnswer } from "@shared/cards";
import { type Card, FIRSTMATE_CARD_META } from "@shared/cards";
import {
  CLIENT_TOOLS,
  CONNECTOR_ABILITIES,
  CONSENT_KINDS,
  type ConnectorAbility,
  type ConnectorGrantChange,
  type ConnectorTick,
  type ConsentKind,
  PRESS_CARD_PREFIX,
} from "@shared/connector";
import { ABILITY_MESSAGE, ABILITY_WORDS, KIND_MESSAGE, KIND_WORDS } from "@shared/connectorWords";
import type { SetupAnswer, SetupOp } from "@shared/fork_accountSetup";
import { isAdminAskArg } from "@shared/fork_adminAsk";
import * as m from "@shared/i18n/messages.generated";
import { type Said, said, saidList } from "@shared/i18n/said";
import { CAPTAIN_COMMAND, CONNECTOR_NAME } from "@shared/through";
import { z } from "zod";
import { AccountSetup, type SetupRequest } from "../accounts/fork_accountSetup";
import type { MoveSignIn } from "../accounts/fork_moveSignIn";
import { asTheConnector, asTheCore, connectorNow } from "../askedFromTheCommand";
import { validSecretGive } from "../secrets/give";
import { watchConnectorCall } from "../toolActivity/toolActivity";
import type { ConnectorHost, ConnectorTools } from "./connectorTools";
import { connectionKeyFolder } from "./fork_accountTools";
import { AdminAsks } from "./fork_adminAsks";
import type { AdminControlsDeps, SecretGives } from "./fork_adminControls";
import { adminRecord } from "./fork_adminRecord";
import { PicturedAnswer } from "./fork_picturedAnswer";
import {
  CONNECTOR_RESOURCE_TEMPLATES,
  CONNECTOR_RESOURCES,
  comparedOf,
  isResourceUri,
  readResource,
} from "./fork_resources";
import { ResourceWatch } from "./fork_resourceWatch";
import { ToolContent } from "./fork_toolContent";
import { handedTools, ownTools, type ToolLayerNow } from "./fork_toolLayer";
import { ConnectorGrantRefused, type RefusalAsk } from "./grants";
import { ConnectorAnswers } from "./homeAnswers";
import { ConnectorStore, type ConnectorStoreOptions, type Held, SESSION_URIS_KEPT } from "./store";
import { ToolConflict, ToolRefused } from "./toolRefusals";

/**
 * The MCP server a connected service talks to (docs/connector.md): one
 * JSON-RPC message in, one out. The launcher's bridge sends each line the
 * client wrote as one request, so nothing is held between messages but what
 * `ConnectorStore` keeps; what a subscribed resource's change sends the
 * client goes out through the launcher's listen (`ResourceWatch`).
 */

const PROTOCOL = "2025-06-18";
const SERVER = { name: "infinitary", version: "1" } as const;

/** The text the connect card draws and its host ops read. */
export const CONNECT_CARD_PREFIX = "card-connector-";

export { PRESS_CARD_PREFIX };

/**
 * The prefixed argument the two connect host ops carry beyond a bare service
 * name, which older builds read as the connect card's own: `press:<name>` is
 * the press card's, `everything:<name>` an Allow everything. The press
 * card's button ids carry the ask they answer, so `act()` refuses a click on
 * an older card before an argument is read.
 */
const PRESS_ARG = "press:";
const EVERYTHING_ARG = "everything:";
export const pressArg = (service: string) => `${PRESS_ARG}${service}`;
export const everythingArg = (service: string) => `${EVERYTHING_ARG}${service}`;

type Rpc = {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
};

/** What the launcher says beside each line: its run's session, and what the service asks for. */
export type ConnectorContext = {
  /** The session the launcher made up for this run of the client; none from a launcher before subscriptions. */
  session?: string;
  /** `--abilities`, as the comma list given. */
  abilities?: string;
  /** `--grants`, as the comma list given. */
  grants?: string;
};

type Asked = { abilities: ConnectorAbility[]; grants: ConsentKind[] };

/** What a service that names neither `--abilities` nor `--grants` asks for: every ability and no consent. */
const askedByDefault = (): Asked => ({ abilities: [...CONNECTOR_ABILITIES], grants: [] });

/** The words of one ask flag, or the refusal naming the known ones. */
function wordsOf<T extends string>(
  raw: string | undefined,
  known: readonly T[],
  flag: string,
): T[] | string | undefined {
  if (raw === undefined) return undefined;
  const words = raw
    .split(",")
    .map((one) => one.trim())
    .filter(Boolean);
  const unknown = words.filter((one) => !known.includes(one as T));
  // i18n-exempt: answered to the connected program in English
  if (unknown.length > 0)
    return `${flag} takes ${known.join(", ")}; ${unknown.join(", ")} ${unknown.length === 1 ? "is" : "are"} not one of them`;
  return [...new Set(words)] as T[];
}

const RESOURCE_NOT_FOUND = -32002;

function reply(
  id: Rpc["id"],
  body: { result: unknown } | { error: { code: number; message: string } },
): string {
  return JSON.stringify({ jsonrpc: "2.0", id: id ?? null, ...body });
}

/** What the core binds for the admin tools once it has started (`startConnectorBindings`). */
type AdminBound = Pick<AdminControlsDeps, "hostAct" | "changeProject"> & { give?: SecretGives };

export type ConnectorOptions = ConnectorStoreOptions & {
  host: Omit<ConnectorHost, "dispatch" | "opens" | "picture">;
  /** The app's own look, which a client's answer page is drawn in. */
  style?: () => string;
  /** Puts the connect card up, or revises it under the same id. */
  raiseCard: (card: Pick<Card, "id" | "title" | "meta" | "body" | "actions">) => void;
  withdrawCard: (id: string, why: string) => void;
  /** One Activity line, as a fact worded where it is shown. */
  activity?: (line: Said) => void;
};

export class Connector {
  readonly store: ConnectorStore;
  /** Fork: the tools serving now, which a rebuilt layer replaces (`useToolLayer`). */
  private layer: ToolLayerNow;
  private readonly toolHost: ConnectorHost;
  /** A client's private answer page (docs/connector.md, "A client's answer page"). */
  readonly answers: ConnectorAnswers;
  /** Fork: the account jobs the command and `add_connection` start (docs/helper/fork_account-commands.md). */
  readonly accounts: AccountSetup;
  private readonly watch: ResourceWatch;

  private dispatcher: ConnectorHost["dispatch"] = () =>
    Promise.reject(new Error("Infinitary is still starting"));
  // i18n-exempt: answered to the connected program in English
  private opener: ConnectorHost["opens"] = async () => ({
    ran: false,
    why: "closed",
    message: "Infinitary is still starting.",
  });
  private picturer: NonNullable<ConnectorHost["picture"]> = () =>
    Promise.reject(new Error("Infinitary is still starting"));

  private mover: MoveSignIn = () => Promise.reject(new Error("Infinitary is still starting"));

  /** Fork: the changes an admin program asked for that wait for the captain's own press (`fork_adminAsks.ts`). */
  readonly adminAsks: AdminAsks;
  /** Fork: what the admin tools reach once the core is up (`adminThrough`). */
  private adminReach: AdminBound = {};

  constructor(private readonly options: ConnectorOptions) {
    this.accounts = new AccountSetup({ on: () => this.store.accountsOn() });
    this.store = new ConnectorStore({
      ...options,
      // i18n-exempt: the reason is kept on the record for the crew, in English
      onAnswered: (name) =>
        options.withdrawCard(`${CONNECT_CARD_PREFIX}${name}`, "answered without its card"),
      // i18n-exempt: the reason is kept on the record for the crew, in English
      onPressSettled: (name) =>
        options.withdrawCard(`${PRESS_CARD_PREFIX}${name}`, "nothing it asks for is missing"),
      onEdited: (name, before, after) => this.saidEdit(name, before, after),
    });
    const record = adminRecord(options.dataDir, options.now ?? Date.now);
    this.adminAsks = new AdminAsks({
      dataDir: options.dataDir,
      ...(options.now ? { now: options.now } : {}),
      raiseCard: options.raiseCard,
      withdrawCard: options.withdrawCard,
      ...(options.activity ? { activity: options.activity } : {}),
      record,
    });
    const admin = this.adminAsks;
    const reach = () => this.adminReach;
    this.toolHost = {
      ...options.host,
      dispatch: (channel, args, window, actor) => this.dispatcher(channel, args, window, actor),
      moveSignIn: (login, to) => this.mover(login, to),
      accountSetup: (op, request) => this.accounts.handle(op, request, { publicHttp: false }),
      keyFolder: connectionKeyFolder(options.dataDir),
      record,
      admin: {
        asks: admin,
        ...(options.activity ? { activity: options.activity } : {}),
        ...(options.style ? { style: options.style } : {}),
        // Read at each call, since the core binds them after the tools are made.
        hostAct: (host, device) =>
          reach().hostAct?.(host, device) ??
          Promise.reject(new Error("Infinitary is still starting")),
        changeProject: (action, value, actor) =>
          reach().changeProject?.(action, value, actor) ??
          Promise.reject(new Error("Infinitary is still starting")),
        give: {
          valid: validSecretGive,
          give: (input) =>
            reach().give?.give(input) ?? Promise.reject(new Error("Infinitary is still starting")),
          cancelGive: (id) =>
            reach().give?.cancelGive(id) ??
            Promise.reject(new Error("Infinitary is still starting")),
        },
      },
      opens: (effect) => this.opener(effect),
      picture: (screen) => this.picturer(screen),
    };
    this.layer = ownTools(this.store, this.toolHost);
    this.answers = new ConnectorAnswers(this.store, {
      // Asked at each use, so a client's page follows a reloaded layer too.
      tools: {
        answerCards: (service) => this.tools.answerCards(service),
        call: (service, name, raw) => this.tools.call(service, name, raw),
      },
      style: options.style ?? (() => ""),
    });
    this.watch = new ResourceWatch({
      store: this.store,
      read: (uri) => this.readNow(uri),
      // A client of one project is served no resources, so it hears none.
      hears: (service) => {
        const found = this.store.get(service);
        return (
          found?.state === "connected" &&
          !found.paused &&
          found.abilities.includes("read") &&
          found.project === undefined
        );
      },
    });
  }

  get tools(): ConnectorTools {
    return this.layer.tools;
  }

  /**
   * Fork: puts what a rebuilt tool layer's file exports in place for every
   * call that starts after this (docs/connector.md, "Reloading the tools").
   * A call already running ends on the tools it started on, over the same
   * record. A layer that cannot serve throws and changes nothing.
   */
  useToolLayer(layer: unknown): void {
    this.layer = handedTools(layer, this.store, this.toolHost);
  }

  /** Fork: puts the tools this build was made with back in place. */
  useOwnTools(): void {
    this.layer = ownTools(this.store, this.toolHost);
  }

  /**
   * The core's own read of a resource, as the watch compares it: a refusal,
   * such as a card that is gone, is what it reads now. It reads as no one,
   * since a watch round set going by a push during a service's press would
   * otherwise mark the buttons that service's grants hold back.
   */
  private readNow(uri: string): Promise<unknown> {
    return asTheCore(() => readResource(this.tools, uri)).then(
      (value) => comparedOf(uri, value),
      (error: unknown) => {
        if (error instanceof ToolRefused) return { refused: error.message };
        throw error;
      },
    );
  }

  /** The core's dispatch, bound once it exists: every tool asks the contract through it. */
  bind(dispatch: ConnectorHost["dispatch"]): void {
    this.dispatcher = dispatch;
    this.watch.start();
  }

  /** The window on this computer, bound once the core can ask it: a press that opens a page is refused until then. */
  opensThrough(opens: ConnectorHost["opens"]): void {
    this.opener = opens;
  }

  /** The screens' pictures, bound once the core can ask the windows: `screenshot` is refused until then. */
  picturesThrough(picture: NonNullable<ConnectorHost["picture"]>): void {
    this.picturer = picture;
  }

  /** Fork: moving a saved sign-in between computers, bound once the home's accounts are up. */
  movesSignInsThrough(move: MoveSignIn): void {
    this.mover = move;
  }

  /** Fork: the windows, projects and Secrets the admin tools reach, bound once the core has them. */
  adminThrough(reach: AdminBound): void {
    this.adminReach = reach;
  }

  /**
   * Fork: one ask of the account jobs through the contract's own request
   * (`inf:connector:account-setup`), from the captain's command or a window.
   * Each request a job sends is asked as the captain's, and a connected
   * program that reaches here is held to what `add_connection` holds it to:
   * its account consent, and no plain HTTP to the public internet.
   */
  accountsAsked(op: SetupOp): Promise<SetupAnswer> {
    const program = connectorNow();
    if (program && !program.holds("account"))
      // i18n-exempt: answered to the connected program, never shown to a person
      throw new Error(`${program.service} lacks the account consent this needs.`);
    const request = ((channel, args) => this.dispatcher(channel, args)) as SetupRequest;
    return this.accounts.handle(op, request, { publicHttp: !program });
  }

  /** Whether a connected service holds one consent's tick, for the captain's words that came through it (`wordsPassOrigin`). */
  holds(service: string, kind: string): boolean {
    const found = this.store.get(service);
    // A program that is paused or was refused answers nothing, as `ConnectorTools.call` has it.
    if (found?.state !== "connected" || found.paused) return false;
    // An ability is ticked beside the consents; a program limited to one project holds no consent.
    return (
      (found?.abilities as readonly string[] | undefined)?.includes(kind) === true ||
      (found?.project === undefined &&
        (found?.grants as readonly string[] | undefined)?.includes(kind) === true)
    );
  }

  /**
   * Runs work as the service asks it, with its own ticks and project limit,
   * as `ConnectorTools.call` does, so a button pressed on its words meets the
   * same gate and is recorded as its press.
   */
  as<T>(service: string, work: () => T): T {
    const found = this.store.get(service);
    return asTheConnector(service, (kind) => this.holds(service, kind), work, found?.project);
  }

  /**
   * The abilities and grants a new service's connect card starts with: what
   * the launcher's `--abilities` and `--grants` asked, else every ability
   * and no grant; or the refusal naming the known words.
   */
  asked(context: ConnectorContext = {}): Asked | string {
    const abilities = wordsOf(context.abilities, CONNECTOR_ABILITIES, "--abilities");
    if (typeof abilities === "string") return abilities;
    const grants = wordsOf(context.grants, CONSENT_KINDS, "--grants");
    if (typeof grants === "string") return grants;
    if (abilities?.length === 0)
      // i18n-exempt: answered to the connected program in English
      return `--abilities names at least one of ${CONNECTOR_ABILITIES.join(", ")}`;
    const fallback = askedByDefault();
    return {
      abilities: abilities
        ? CONNECTOR_ABILITIES.filter((one) => abilities.includes(one))
        : fallback.abilities,
      grants: grants ? CONSENT_KINDS.filter((one) => grants.includes(one)) : fallback.grants,
    };
  }

  private cardOf(service: string): void {
    const found = this.store.get(service);
    if (!found) return;
    const id = `${CONNECT_CARD_PREFIX}${service}`;
    const row = (name: string, value: string, label: string, on: boolean) =>
      `<label><input type="checkbox" name="${name}" value="${value}"${on ? " checked" : ""}> ${escapeHtml(label)}</label>`;
    this.options.raiseCard({
      id,
      title: m.settingsConnectorCardTitle({ service }),
      meta: FIRSTMATE_CARD_META,
      body: [
        `<p>${escapeHtml(m.settingsConnectorCardIntro({ service }))}</p>`,
        `<fieldset data-inf-options-only><legend>${escapeHtml(m.settingsConnectorCardMay())}</legend>${CONNECTOR_ABILITIES.map((one) => row("abilities", one, ABILITY_WORDS[one](), found.asked.abilities.includes(one))).join("")}</fieldset>`,
        `<fieldset data-inf-options-only><legend>${escapeHtml(m.settingsConnectorCardPress())}</legend>${CONSENT_KINDS.map((one) => row("grants", one, KIND_WORDS[one](), found.asked.grants.includes(one))).join("")}</fieldset>`,
        `<p>${escapeHtml(m.settingsConnectorCardFrom({ service }))}</p>`,
        `<p>${escapeHtml(m.settingsConnectorEverythingNote({ service }))}</p>`,
      ].join("\n"),
      actions: [
        {
          id: "allow",
          label: m.settingsConnectorCardAllow(),
          variant: "primary",
          default: true,
          effect: { kind: "host", op: "connector-allow", arg: service },
        },
        {
          id: "allow-everything",
          label: m.settingsConnectorEverything(),
          variant: "secondary",
          effect: { kind: "host", op: "connector-allow", arg: everythingArg(service) },
        },
        {
          id: "not-now",
          label: m.settingsConnectorCardNotNow(),
          variant: "secondary",
          declines: true,
          effect: { kind: "host", op: "connector-decline", arg: service },
        },
      ],
    });
    this.store.setCard(service, id);
  }

  /**
   * The connect card's Allow: what stayed ticked, or what the service asked
   * when the card sent no ticks. A prefixed argument is the press card's
   * Allow this kind or an Allow everything.
   */
  allow(arg: string, answers?: readonly CardAnswer[]): void {
    if (isAdminAskArg(arg)) this.adminAsks.allow(arg);
    else if (arg.startsWith(PRESS_ARG)) this.allowPress(arg.slice(PRESS_ARG.length));
    else if (arg.startsWith(EVERYTHING_ARG))
      this.allowEverything(arg.slice(EVERYTHING_ARG.length), answers);
    else this.allowTicked(arg, answers);
  }

  private allowTicked(service: string, answers?: readonly CardAnswer[]): void {
    const found = this.store.get(service);
    if (!found) return;
    this.store.allow(service, ...this.ticksOf(found, answers));
    this.watch.hearsAgain(service);
  }

  /** The abilities and consents a connect card's answers tick, or what the service asked when the card sent none. */
  private ticksOf(
    found: { asked: { abilities: readonly string[]; grants: readonly string[] } },
    answers?: readonly CardAnswer[],
  ): [ConnectorAbility[], ConsentKind[]] {
    const ticked = (name: string, known: readonly string[], asked: readonly string[]) => {
      const answer = answers?.find((one) => one.name === name);
      return answer
        ? known.filter((one) => answer.values.includes(one))
        : known.filter((one) => asked.includes(one));
    };
    return [
      ticked("abilities", CONNECTOR_ABILITIES, found.asked.abilities) as ConnectorAbility[],
      ticked("grants", CONSENT_KINDS, found.asked.grants) as ConsentKind[],
    ];
  }

  decline(arg: string): void {
    if (isAdminAskArg(arg)) this.adminAsks.decline(arg);
    else if (arg.startsWith(PRESS_ARG)) this.store.declinePress(arg.slice(PRESS_ARG.length));
    else this.store.refuse(arg);
  }

  /** The press card's Allow this kind: the kinds the latest refusal lacked are added to what the program holds. */
  private allowPress(service: string): void {
    const kinds = this.store.pressKinds(service);
    if (kinds.length === 0 || !this.store.addGrants(service, kinds)) return;
    const [first, ...rest] = kinds.map((kind) => KIND_MESSAGE[kind]);
    this.options.activity?.(
      said("feedConnectorAllowedKinds", {
        service,
        kinds: saidList([first as never, ...(rest as never[])]),
      }),
    );
  }

  /** An Allow everything, on the press card or the connect card. */
  private allowEverything(service: string, answers?: readonly CardAnswer[]): void {
    const found = this.store.get(service);
    if (!found) return;
    const [abilities, grants] = this.ticksOf(found, answers);
    const done = this.store.allowEverything(
      service,
      found.state === "pending" ? { abilities, grants } : undefined,
    );
    if (!done) return;
    this.options.activity?.(said("feedConnectorAllowedEverything", { service }));
    this.watch.hearsAgain(service);
  }

  /**
   * A refused press the captain can answer: raises (or revises) the program's
   * one press card, naming the program, the button, its card and each missing
   * kind. No card for a program limited to one project, for a press the
   * captain already answered Not now to, for a press on the program's own
   * card, nor while the captain has turned the card off. Says which of these
   * the refusal's words should tell the program.
   */
  private askPress(refused: ConnectorGrantRefused): RefusalAsk {
    if (refused.limited) return "limited";
    const name = refused.service;
    if (!this.store.asking(name)) return "off";
    // A press on this program's own cards would rewrite the very ask it answers.
    if (
      refused.card === `${PRESS_CARD_PREFIX}${name}` ||
      refused.card === `${CONNECT_CARD_PREFIX}${name}`
    )
      return "off";
    const asked = this.store.askPress(name, {
      kinds: [...refused.lacks],
      card: refused.card,
      action: refused.action,
      label: refused.label,
    });
    if (asked === undefined) return "off";
    if (asked === "declined") return "answered";
    const ask = asked;
    const kinds = refused.lacks;
    this.options.raiseCard({
      id: `${PRESS_CARD_PREFIX}${name}`,
      title: m.settingsConnectorPressTitle({ service: name, button: refused.label }),
      meta: FIRSTMATE_CARD_META,
      body: [
        `<p>${escapeHtml(m.settingsConnectorPressIntro({ service: name, button: refused.label, card: refused.cardTitle ?? refused.card }))}</p>`,
        `<p>${escapeHtml(m.settingsConnectorPressMissing())}</p>`,
        `<ul>${kinds.map((kind) => `<li>${escapeHtml(KIND_WORDS[kind]())}</li>`).join("")}</ul>`,
        `<p>${escapeHtml(m.settingsConnectorPressRepeat({ service: name }))}</p>`,
        `<p>${escapeHtml(m.settingsConnectorEverythingNote({ service: name }))}</p>`,
      ].join("\n"),
      actions: [
        {
          id: `allow-kind-${ask}`,
          label: m.settingsConnectorPressAllowKind(),
          variant: "primary",
          default: true,
          effect: { kind: "host", op: "connector-allow", arg: pressArg(name) },
        },
        {
          id: `allow-everything-${ask}`,
          label: m.settingsConnectorEverything(),
          variant: "secondary",
          effect: { kind: "host", op: "connector-allow", arg: everythingArg(name) },
        },
        {
          id: `not-now-${ask}`,
          label: m.settingsConnectorCardNotNow(),
          variant: "secondary",
          declines: true,
          effect: { kind: "host", op: "connector-decline", arg: pressArg(name) },
        },
      ],
    });
    return "asks";
  }

  /** Settings' Pause and Remove. */
  pause(service: string, paused: boolean): boolean {
    if (!this.store.pause(service, paused)) return false;
    if (!paused) this.watch.hearsAgain(service);
    return true;
  }

  /**
   * Settings' tick on a connected service: its next call reads the new lists, with no new connect card,
   * and a tick that lets it hear again, such as read ticked back or its project limit lifted, tells it
   * what changed meanwhile. Settings, the command and an admin program all come here, so each change
   * of an ability, a consent or Allow everything writes its one Activity line from what the service
   * held before and after, whoever made it.
   */
  tick(service: string, tick: ConnectorTick): boolean {
    if ("asks" in tick) return this.store.setAsking(service, tick.asks);
    // A project limit replaces the lists rather than bringing the kept ticks back, so it is
    // compared with what the program held, which with Allow everything on is every ability and consent.
    const limit = "project" in tick;
    const held = limit ? this.store.get(service) : this.store.ticked(service);
    const before = held && {
      abilities: [...held.abilities],
      grants: [...held.grants],
      everything: !limit && this.store.get(service)?.everything === true,
    };
    let done = true;
    // A refused grant throws before it changes anything, so it writes no line.
    if ("add" in tick) this.grant(service, tick);
    else if ("everything" in tick) done = this.setEverything(service, tick.everything);
    else done = this.store.tick(service, tick);
    if (!done) return false;
    const after = this.store.ticked(service);
    const everything = this.store.get(service)?.everything === true;
    this.saidChange(service, before, after && { ...after, everything });
    this.watch.hearsAgain(service);
    return true;
  }

  /** The switch: on keeps the connection, chats and ticks; off brings the ticks kept beside it back. */
  private setEverything(service: string, on: boolean): boolean {
    if (!on) {
      this.store.endEverything(service);
      return true;
    }
    return this.store.get(service)?.state === "connected" && this.store.allowEverything(service);
  }

  /** The Activity lines for an edit of the file; a closed edit is told inside the store's constructor, so this reads nothing from the store. */
  private saidEdit(service: string, before: Held, after: Held): void {
    let from = before;
    // Disconnecting, or a new limit as with the project tick, takes everything the program held,
    // not the ticks kept beside it.
    if (before.everything && (!after.connected || (after.limited && !before.limited)))
      from = {
        ...before,
        abilities: [...CONNECTOR_ABILITIES],
        grants: [...CONSENT_KINDS],
        everything: false,
      };
    // While Allow everything stays on, a kept tick dropped beside it takes nothing away.
    else if (before.everything && after.everything)
      from = {
        ...before,
        abilities: before.abilities.filter((one) => after.abilities.includes(one)),
        grants: before.grants.filter((one) => after.grants.includes(one)),
      };
    this.saidChange(service, from, after);
  }

  /** Up to two Activity lines for what a change did to a service's abilities, consents and Allow everything. */
  private saidChange(
    service: string,
    before: Pick<Held, "abilities" | "grants" | "everything"> | undefined,
    after: Pick<Held, "abilities" | "grants" | "everything"> | undefined,
  ): void {
    const wasEverything = before?.everything === true;
    const nowEverything = after?.everything === true;
    const names = (was: readonly string[], now: readonly string[]) => [
      ...CONNECTOR_ABILITIES.filter((one) => now.includes(one) && !was.includes(one)).map(
        (one) => ABILITY_MESSAGE[one],
      ),
      ...CONSENT_KINDS.filter((one) => now.includes(one) && !was.includes(one)).map(
        (one) => KIND_MESSAGE[one],
      ),
    ];
    const heldBefore = [...(before?.abilities ?? []), ...(before?.grants ?? [])];
    const heldAfter = [...(after?.abilities ?? []), ...(after?.grants ?? [])];
    const gave = names(heldBefore, heldAfter);
    const took = names(heldAfter, heldBefore);
    const list = (one: readonly string[]) => saidList(one as [never, ...never[]]);
    const say = (line: Said) => this.options.activity?.(line);
    if (!wasEverything && nowEverything) {
      say(said("feedConnectorAllowedEverything", { service }));
      return;
    }
    // Taking a kept tick away while it is on also ends it, which is a change of its own.
    if (wasEverything && !nowEverything) say(said("feedConnectorEverythingOff", { service }));
    if (gave.length > 0 && took.length > 0)
      say(said("feedConnectorGaveTook", { service, added: list(gave), removed: list(took) }));
    else if (gave.length > 0) say(said("feedConnectorGave", { service, names: list(gave) }));
    else if (took.length > 0) say(said("feedConnectorTook", { service, names: list(took) }));
  }

  /**
   * Gives a program abilities and consents and takes others away, in one
   * write, for the captain's own command or for a program holding
   * `connector`, an admin (docs/connector.md, "An admin program"). One that is
   * not connected is let in with no connect card; with no ability named it
   * gets every one, as its card would offer. Not now and a one-project limit
   * are the captain's own answers about that program, so no program undoes
   * them.
   */
  private grant(name: string, { add, remove }: ConnectorGrantChange): void {
    const admin = connectorNow();
    if (admin && !admin.holds("connector"))
      throw new ToolRefused(
        // i18n-exempt: answered to the connected program in English
        `${admin.service} holds no connector grant, so nothing changed for ${name}. Only the captain, or a program they made an admin, says what a program may do.`,
      );
    const found = this.store.get(name);
    if (found?.project !== undefined)
      throw new ToolRefused(
        // i18n-exempt: answered to the connected program or the terminal in English
        `${name} is limited to one project, and a limited program holds only read and answer, so nothing changed. The captain lifts the limit in Settings, Integrations.`,
      );
    if (admin && found?.state === "refused")
      throw new ToolRefused(
        // i18n-exempt: answered to the connected program in English
        `The captain answered Not now for ${name}, so nothing changed. Only the captain lets it in: they remove it in Settings, Integrations, or run infinitary-axi program allow ${name}.`,
      );
    const connected = found?.state === "connected";
    const asking = found?.state === "pending";
    if (!connected && add.length === 0 && remove.length > 0)
      throw new ToolRefused(
        // i18n-exempt: answered to the connected program or the terminal in English
        `${name} is not connected, so it holds nothing to take away.`,
      );
    const after = <T extends string>(known: readonly T[], held: readonly T[]) =>
      known.filter(
        (one) =>
          (held.includes(one) || (add as readonly string[]).includes(one)) &&
          !(remove as readonly string[]).includes(one),
      );
    const named = CONNECTOR_ABILITIES.some((one) => add.includes(one));
    // Allow everything shows as every box ticked, but the ticks kept beside it are what a change
    // starts from: taking something away ends it and leaves those ticks, less what was taken.
    const kept = this.store.ticked(name);
    const abilities = after(
      CONNECTOR_ABILITIES,
      connected ? (kept?.abilities ?? found.abilities) : named ? [] : CONNECTOR_ABILITIES,
    );
    const grants = after(CONSENT_KINDS, connected ? (kept?.grants ?? found.grants) : []);
    this.store.batch(() => {
      this.store.ensure(name, askedByDefault());
      this.store.allow(name, abilities, grants);
      if (remove.length > 0) this.store.endEverything(name);
    });
    // i18n-exempt: the reason is kept on the record for the crew, in English
    if (asking)
      this.options.withdrawCard(`${CONNECT_CARD_PREFIX}${name}`, "answered without its card");
  }

  remove(service: string): boolean {
    const had = this.store.remove(service);
    if (!had) return had;
    // i18n-exempt: the reason is kept on the record for the crew, in English
    const why = "service removed";
    this.options.withdrawCard(`${CONNECT_CARD_PREFIX}${service}`, why);
    this.options.withdrawCard(`${PRESS_CARD_PREFIX}${service}`, why);
    this.adminAsks.forget(service);
    return had;
  }

  /** A first mate reply or task report was pushed: every channel of every service hears it. */
  heard(payload: unknown): void {
    this.tools.heard(payload);
  }

  /** Any push the core sent: a subscribed resource it reaches is read again. */
  pushed(channel: string): void {
    this.watch.pushed(channel);
  }

  /**
   * One listen of a launcher's session (`mcp-listen`): the notification
   * lines for its subscribed resources that changed, and this run's epoch
   * to name next time. `end` says the launcher stopped.
   */
  async listen(
    service: string,
    request: { session: string; since?: string; waitMs: number; end?: boolean },
  ): Promise<{ epoch: string; lines: string[] }> {
    // i18n-exempt: answered to the connected program in English
    if (!CONNECTOR_NAME.test(service)) throw new Error(`${service} is not a service name`);
    if (!ConnectorStore.isSession(request.session))
      // i18n-exempt: answered to the connected program in English
      throw new Error(`${request.session} is not a session the launcher makes`);
    const { epoch } = this.watch;
    if (request.end) {
      this.watch.end(service, request.session);
      return { epoch, lines: [] };
    }
    const uris = await this.watch.listen(service, request.session, {
      ...(request.since ? { since: request.since } : {}),
      waitMs: request.waitMs,
    });
    return {
      epoch,
      lines: uris.map((uri) =>
        JSON.stringify({
          jsonrpc: "2.0",
          method: "notifications/resources/updated",
          params: { uri },
        }),
      ),
    };
  }

  /** The core stops: every waiting listen answers now. */
  close(): void {
    this.watch.close();
  }

  /** One JSON-RPC message from a service's client; the empty string answers a notification. */
  async handle(service: string, raw: string, context: ConnectorContext = {}): Promise<string> {
    if (!CONNECTOR_NAME.test(service))
      // i18n-exempt: answered to the connected program in English
      return reply(null, { error: { code: -32600, message: `${service} is not a service name` } });
    let message: Rpc;
    try {
      message = JSON.parse(raw) as Rpc;
    } catch {
      // i18n-exempt: answered to the connected program in English
      return reply(null, { error: { code: -32700, message: "That line is not JSON" } });
    }
    const { id, method = "", params = {} } = message;
    if (id === undefined) return "";
    const asked = this.asked(context);
    if (typeof asked === "string") return reply(id, { error: { code: -32602, message: asked } });
    const { session } = context;
    if (session !== undefined && !ConnectorStore.isSession(session))
      return reply(id, {
        // i18n-exempt: answered to the connected program in English
        error: { code: -32602, message: `${session} is not a session the launcher makes` },
      });
    try {
      switch (method) {
        case "initialize":
          return reply(id, {
            result: {
              protocolVersion: PROTOCOL,
              capabilities: {
                tools: {},
                // A launcher that names no session keeps no listen, so it cannot hear an update.
                resources: { subscribe: session !== undefined, listChanged: false },
              },
              serverInfo: SERVER,
            },
          });
        case "ping":
          return reply(id, { result: {} });
        case "resources/list":
        case "resources/templates/list":
        case "resources/read":
        case "resources/subscribe":
        case "resources/unsubscribe": {
          const unavailable = this.unavailable(service, asked) ?? this.cannotRead(service);
          if (unavailable) return reply(id, { error: { code: -32001, message: unavailable } });
          return reply(id, await this.resources(service, method, params, session));
        }
        case "tools/list": {
          const unavailable = this.unavailable(service, asked);
          if (unavailable) return reply(id, { error: { code: -32001, message: unavailable } });
          const kept = this.store.get(service);
          const allowed = {
            abilities: kept?.abilities ?? [],
            grants: kept?.grants ?? [],
            limited: kept?.project !== undefined,
            adminControls: kept?.adminControls === true,
            asks: this.store.asking(service),
          };
          const { tools, served } = this.layer;
          return reply(id, {
            result: {
              tools: tools.tools
                .filter(
                  (tool) =>
                    served(tool, allowed) &&
                    tools.offered(tool) &&
                    (kept?.project === undefined ||
                      (CLIENT_TOOLS as readonly string[]).includes(tool.name)),
                )
                .map((tool) => ({
                  name: tool.name,
                  description: tools.describe(tool, allowed),
                  inputSchema: z.toJSONSchema(tools.inputOf(tool, allowed), { io: "input" }),
                })),
            },
          });
        }
        case "tools/call": {
          const name = String(params.name ?? "");
          const unavailable = this.unavailable(service, asked);
          if (unavailable) return reply(id, { error: { code: -32001, message: unavailable } });
          try {
            // Each call shows on the live feed under the program's name (docs/tool-activity.md).
            const value = await watchConnectorCall(service, name, params.arguments, () =>
              this.tools.call(service, name, params.arguments),
            );
            if (value instanceof PicturedAnswer)
              return reply(id, {
                result: {
                  content: [
                    { type: "text", text: JSON.stringify(value.value ?? null) },
                    ...value.pictures.map((one) => ({
                      type: "image",
                      data: one.data,
                      mimeType: one.mimeType,
                    })),
                  ],
                },
              });
            return reply(id, {
              result: {
                content:
                  value instanceof ToolContent
                    ? value.content
                    : [{ type: "text", text: JSON.stringify(value ?? null) }],
              },
            });
          } catch (error) {
            const asked = error instanceof ConnectorGrantRefused ? this.askPress(error) : undefined;
            if (
              !(error instanceof ToolRefused) &&
              !(error instanceof ConnectorGrantRefused) &&
              !(error instanceof Error)
            )
              throw error;
            // A version conflict is read as data: the card as it is now rides the refusal.
            const text =
              error instanceof ToolConflict
                ? JSON.stringify({
                    conflict: "version",
                    message: error.message,
                    read: error.read,
                    now: error.now,
                  })
                : error instanceof ConnectorGrantRefused && asked
                  ? ConnectorGrantRefused.words(error, asked)
                  : error.message;
            return reply(id, { result: { isError: true, content: [{ type: "text", text }] } });
          }
        }
        default:
          // i18n-exempt: answered to the connected program in English
          return reply(id, {
            error: { code: -32601, message: `${method} is not a method of this server` },
          });
      }
    } catch (error) {
      return reply(id, {
        error: { code: -32603, message: error instanceof Error ? error.message : String(error) },
      });
    }
  }

  /** The resources methods, for a service that may read. */
  private async resources(
    service: string,
    method: string,
    params: Record<string, unknown>,
    session: string | undefined,
  ): Promise<{ result: unknown } | { error: { code: number; message: string } }> {
    if (method === "resources/list") return { result: { resources: CONNECTOR_RESOURCES } };
    if (method === "resources/templates/list")
      return { result: { resourceTemplates: CONNECTOR_RESOURCE_TEMPLATES } };
    const uri = typeof params.uri === "string" ? params.uri : "";
    if ((method === "resources/subscribe" || method === "resources/unsubscribe") && !session)
      return {
        error: {
          code: -32602,
          // i18n-exempt: answered to the connected program in English
          message: `This ${CAPTAIN_COMMAND} names no session, so it cannot hear updates; run the one Infinitary installs now`,
        },
      };
    if (method === "resources/unsubscribe") {
      if (session) this.store.unsubscribe(service, session, uri);
      return { result: {} };
    }
    // i18n-exempt: answered to the connected program in English
    const notFound = (why: string) => ({
      error: { code: RESOURCE_NOT_FOUND, message: `Resource not found: ${why}` },
    });
    // i18n-exempt: answered to the connected program in English
    if (!isResourceUri(uri))
      return notFound(
        `${uri || "no uri"} is not a resource of this server; resources/list and resources/templates/list name them`,
      );
    let value: unknown;
    try {
      value = await readResource(this.tools, uri, service);
    } catch (error) {
      if (error instanceof ToolRefused) return notFound(error.message);
      throw error;
    }
    if (method === "resources/read")
      return {
        result: {
          contents: [{ uri, mimeType: "application/json", text: JSON.stringify(value ?? null) }],
        },
      };
    if (!session) return { result: {} };
    if (this.store.subscribe(service, session, uri) === "full")
      return {
        error: {
          code: -32602,
          // i18n-exempt: answered to the connected program in English
          message: `One connection subscribes to at most ${SESSION_URIS_KEPT} resources; unsubscribe from one first`,
        },
      };
    // A service's read marks the buttons its grants hold back, so a change is measured from the core's read.
    this.watch.seen(uri, await this.readNow(uri));
    return { result: {} };
  }

  /** Why a service that may otherwise call tools cannot read resources. */
  private cannotRead(service: string): string | undefined {
    const found = this.store.get(service);
    if (found?.project !== undefined)
      // i18n-exempt: answered to the connected program in English
      return `${service} is limited to one project, so it reads cards with ${CLIENT_TOOLS.join(", ")} and is served no resources`;
    if (found?.abilities.includes("read")) return undefined;
    // i18n-exempt: answered to the connected program in English
    return `${service} was not allowed to read; resources are in that ability`;
  }

  /**
   * Why a service's tools are not served now; a new one raises its connect
   * card, ticked as it asked, and a pending one that asks again for other
   * rows has its card redrawn. A connected service keeps what was allowed.
   */
  private unavailable(service: string, asked: Asked): string | undefined {
    const { service: found, created } = this.store.ensure(service, asked);
    if (found.state === "pending") {
      const differs =
        !created &&
        (found.asked.abilities.join(",") !== asked.abilities.join(",") ||
          found.asked.grants.join(",") !== asked.grants.join(","));
      if (differs) this.store.asked(service, asked);
      if (created || differs || !found.card) this.cardOf(service);
      // i18n-exempt: answered to the connected program in English
      return `${service} is waiting for you to allow it on the card Allow ${service} to use Infinitary? Try again after you answer it.`;
    }
    if (found.state === "refused") {
      // i18n-exempt: answered to the connected program in English
      return `${service} was not allowed. Remove it in Settings, Integrations, then connect again.`;
    }
    // i18n-exempt: answered to the connected program in English
    if (found.paused) return `${service} is paused in Settings, Integrations.`;
    return undefined;
  }
}
