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
import * as m from "@shared/i18n/messages.generated";
import { type Said, said, saidList } from "@shared/i18n/said";
import { CONNECTOR_NAME } from "@shared/through";
import { z } from "zod";
import { asTheConnector, connectorNow } from "../askedFromTheCommand";
import { watchConnectorCall } from "../toolActivity/toolActivity";
import {
  type ConnectorHost,
  ConnectorTools,
  served,
  ToolConflict,
  ToolRefused,
} from "./connectorTools";
import { adminsOffWords, ConnectorGrantRefused, type RefusalAsk } from "./grants";
import { ConnectorAnswers } from "./homeAnswers";
import { PicturedAnswer } from "./screenshotTool";
import { ConnectorStore, type ConnectorStoreOptions, type Held } from "./store";

/**
 * The MCP server a connected service talks to (docs/connector.md): one
 * JSON-RPC message in, one out. The launcher's bridge sends each line the
 * client wrote as one request, so nothing is held between messages but what
 * `ConnectorStore` keeps.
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

function reply(
  id: Rpc["id"],
  body: { result: unknown } | { error: { code: number; message: string } },
): string {
  return JSON.stringify({ jsonrpc: "2.0", id: id ?? null, ...body });
}

export type ConnectorOptions = ConnectorStoreOptions & {
  host: Omit<ConnectorHost, "dispatch" | "opens" | "picture" | "admins">;
  /** The captain's switch for admin programs, kept with their settings; absent reads as on, its default. */
  admins?: { on: () => boolean; turn: (on: boolean) => void };
  /** The app's own look, which a client's answer page is drawn in. */
  style?: () => string;
  /** Puts the connect card up, or revises it under the same id. */
  raiseCard: (card: Pick<Card, "id" | "title" | "meta" | "body" | "actions">) => void;
  /** Rewrites an open connect card's body where it is, so one put aside or snoozed stays so (docs/card-threads.md, "Snooze"). */
  reviseCard: (id: string, body: string) => void;
  withdrawCard: (id: string, why: string) => void;
  /** One Activity line, as a fact worded where it is shown. */
  activity?: (line: Said) => void;
};

export class Connector {
  readonly store: ConnectorStore;
  readonly tools: ConnectorTools;
  /** A client's private answer page (docs/connector.md, "A client's answer page"). */
  readonly answers: ConnectorAnswers;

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

  constructor(private readonly options: ConnectorOptions) {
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
    this.tools = new ConnectorTools(this.store, {
      ...options.host,
      admins: () => this.adminsOn,
      dispatch: (channel, args, window) => this.dispatcher(channel, args, window),
      opens: (effect) => this.opener(effect),
      picture: (screen) => this.picturer(screen),
    });
    this.answers = new ConnectorAnswers(this.store, {
      tools: this.tools,
      style: options.style ?? (() => ""),
    });
  }

  /** The core's dispatch, bound once it exists: every tool asks the contract through it. */
  bind(dispatch: ConnectorHost["dispatch"]): void {
    this.dispatcher = dispatch;
  }

  /** The window on this computer, bound once the core can ask it: a press that opens a page is refused until then. */
  opensThrough(opens: ConnectorHost["opens"]): void {
    this.opener = opens;
  }

  /** The screens' pictures, bound once the core can ask the windows: `screenshot` is refused until then. */
  picturesThrough(picture: NonNullable<ConnectorHost["picture"]>): void {
    this.picturer = picture;
  }

  /** Whether a connected service holds one consent's tick, for the captain's words that came through it (`wordsPassOrigin`). */
  holds(service: string, kind: string): boolean {
    const found = this.store.get(service);
    // A program that is paused or was refused answers nothing, as `ConnectorTools.call` has it.
    if (found?.state !== "connected" || found.paused) return false;
    // An ability is ticked beside the consents; a program limited to one project holds no consent,
    // and while the captain's switch is off no program's `connector` consent counts.
    return (
      (found?.abilities as readonly string[] | undefined)?.includes(kind) === true ||
      (found?.project === undefined &&
        (this.adminsOn || kind !== "connector") &&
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
    return asTheConnector(service, (kind) => this.holds(service, kind), work, {
      project: found?.project,
      adminsOff: !this.adminsOn,
    });
  }

  /** Whether a `connector` consent counts for any program (docs/connector.md, "Turning admin programs off"). */
  get adminsOn(): boolean {
    return this.options.admins?.on() ?? true;
  }

  /**
   * The captain's switch in Settings. A connect card still waiting is revised, so it offers the
   * admin tick only while it counts; turned off, a press card asking for `connector` comes down,
   * since no click gives it then.
   */
  turnAdmins(on: boolean): void {
    this.options.admins?.turn(on);
    for (const name of this.store.names()) {
      const found = this.store.get(name);
      if (found?.card !== undefined)
        this.options.reviseCard(found.card, this.cardBody(name, found.asked));
    }
    if (on) return;
    // i18n-exempt: the reason is kept on the record for the crew, in English
    for (const name of this.store.endPressAsks("connector"))
      this.options.withdrawCard(`${PRESS_CARD_PREFIX}${name}`, "admin programs were turned off");
  }

  /** The consents the captain can give now: every one, but `connector` only while admins are on. */
  private givable(): readonly ConsentKind[] {
    return CONSENT_KINDS.filter((kind) => this.adminsOn || kind !== "connector");
  }

  /** The abilities and grants a new service's connect card starts with: every ability asked, no grant. */
  asked(): { abilities: ConnectorAbility[]; grants: ConsentKind[] } {
    return { abilities: [...CONNECTOR_ABILITIES], grants: [] };
  }

  /** What a connect card says: each ability and consent the captain can give now, ticked as the service asked. */
  private cardBody(service: string, asked: ReturnType<Connector["asked"]>): string {
    const row = (name: string, value: string, label: string, on: boolean) =>
      `<label><input type="checkbox" name="${name}" value="${value}"${on ? " checked" : ""}> ${escapeHtml(label)}</label>`;
    return [
      `<p>${escapeHtml(m.settingsConnectorCardIntro({ service }))}</p>`,
      `<fieldset data-inf-options-only><legend>${escapeHtml(m.settingsConnectorCardMay())}</legend>${CONNECTOR_ABILITIES.map((one) => row("abilities", one, ABILITY_WORDS[one](), asked.abilities.includes(one))).join("")}</fieldset>`,
      `<fieldset data-inf-options-only><legend>${escapeHtml(m.settingsConnectorCardPress())}</legend>${this.givable()
        .map((one) => row("grants", one, KIND_WORDS[one](), asked.grants.includes(one)))
        .join("")}</fieldset>`,
      `<p>${escapeHtml(m.settingsConnectorCardFrom({ service }))}</p>`,
      `<p>${escapeHtml(m.settingsConnectorEverythingNote({ service }))}</p>`,
    ].join("\n");
  }

  private cardOf(service: string): void {
    const found = this.store.get(service);
    if (!found) return;
    const id = `${CONNECT_CARD_PREFIX}${service}`;
    this.options.raiseCard({
      id,
      title: m.settingsConnectorCardTitle({ service }),
      meta: FIRSTMATE_CARD_META,
      body: this.cardBody(service, found.asked),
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
    if (arg.startsWith(PRESS_ARG)) this.allowPress(arg.slice(PRESS_ARG.length));
    else if (arg.startsWith(EVERYTHING_ARG))
      this.allowEverything(arg.slice(EVERYTHING_ARG.length), answers);
    else this.allowTicked(arg, answers);
  }

  private allowTicked(service: string, answers?: readonly CardAnswer[]): void {
    const found = this.store.get(service);
    if (!found) return;
    this.store.allow(service, ...this.ticksOf(found, answers));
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
      ticked("grants", this.givable(), found.asked.grants) as ConsentKind[],
    ];
  }

  decline(arg: string): void {
    if (arg.startsWith(PRESS_ARG)) this.store.declinePress(arg.slice(PRESS_ARG.length));
    else this.store.refuse(arg);
  }

  /**
   * The press card's Allow this kind: the kinds the latest refusal lacked are added to what the
   * program holds, less `connector` while the captain's switch is off, which no card gives then.
   */
  private allowPress(service: string): void {
    const kinds = this.store.pressKinds(service).filter((kind) => this.givable().includes(kind));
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
  }

  /**
   * A refused press the captain can answer: raises (or revises) the program's
   * one press card, naming the program, the button, its card and each missing
   * kind. No card for a program limited to one project, for a press the
   * captain already answered Not now to, for a press on the program's own
   * card, for one needing `connector` while the captain's switch for admin
   * programs is off, nor while the captain has turned the card off. Says which
   * of these the refusal's words should tell the program.
   */
  private askPress(refused: ConnectorGrantRefused): RefusalAsk {
    if (refused.limited) return "limited";
    if (refused.adminsOff && refused.lacks.includes("connector")) return "admins-off";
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
    return this.store.pause(service, paused);
  }

  /**
   * Settings' tick on a connected service: its next call reads the new lists, with no new connect card.
   * Settings, the command and an admin program all come here, so each change of an ability, a
   * consent or Allow everything writes its one Activity line from what the service held before
   * and after, whoever made it.
   */
  tick(service: string, tick: ConnectorTick): boolean {
    if ("asks" in tick) return this.store.setAsking(service, tick.asks);
    if ("grant" in tick && tick.on && !this.givable().includes(tick.grant)) return false;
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
    if (done) {
      const after = this.store.ticked(service);
      const everything = this.store.get(service)?.everything === true;
      this.saidChange(service, before, after && { ...after, everything });
    }
    return done;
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
    if (admin && !this.adminsOn)
      throw new ToolRefused(
        // i18n-exempt: answered to the connected program in English
        `${adminsOffWords()}, so no program is an admin now and nothing changed for ${name}. Only the captain says what a program may do until they turn it on.`,
      );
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
    // One it already ticked stays, without effect, until the switch is on again; Allow everything
    // holds it without a tick, so a tick added under it would outlast it.
    if (
      !this.adminsOn &&
      add.includes("connector") &&
      this.store.ticked(name)?.grants.includes("connector") !== true
    )
      throw new ToolRefused(
        // i18n-exempt: answered to the terminal in English
        `${adminsOffWords()}, so nothing changed for ${name}: turn it on there before giving a program the connector consent.`,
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
      this.store.ensure(name, this.asked());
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
    return had;
  }

  /** A first mate reply or task report was pushed: every channel of every service hears it. */
  heard(payload: unknown): void {
    this.tools.heard(payload);
  }

  /** One JSON-RPC message from a service's client; the empty string answers a notification. */
  async handle(service: string, raw: string): Promise<string> {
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
    try {
      switch (method) {
        case "initialize":
          return reply(id, {
            result: { protocolVersion: PROTOCOL, capabilities: { tools: {} }, serverInfo: SERVER },
          });
        case "ping":
          return reply(id, { result: {} });
        case "tools/list": {
          const unavailable = this.unavailable(service);
          if (unavailable) return reply(id, { error: { code: -32001, message: unavailable } });
          const kept = this.store.get(service);
          const allowed = this.tools.allowedOf(service);
          return reply(id, {
            result: {
              tools: this.tools.tools
                .filter(
                  (tool) =>
                    served(tool, allowed) &&
                    this.tools.offered(tool) &&
                    (kept?.project === undefined ||
                      (CLIENT_TOOLS as readonly string[]).includes(tool.name)),
                )
                .map((tool) => ({
                  name: tool.name,
                  description: this.tools.describe(tool, allowed),
                  inputSchema: z.toJSONSchema(this.tools.inputOf(tool, allowed), { io: "input" }),
                })),
            },
          });
        }
        case "tools/call": {
          const name = String(params.name ?? "");
          const unavailable = this.unavailable(service);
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
              result: { content: [{ type: "text", text: JSON.stringify(value ?? null) }] },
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

  /** Why a service's tools are not served now; a new one raises its connect card. */
  private unavailable(service: string): string | undefined {
    const { service: found, created } = this.store.ensure(service, this.asked());
    if (found.state === "pending") {
      if (created || !found.card) this.cardOf(service);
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
