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
} from "@shared/connector";
import { ABILITY_WORDS, KIND_WORDS } from "@shared/connectorWords";
import * as m from "@shared/i18n/messages.generated";
import { CONNECTOR_NAME } from "@shared/through";
import { z } from "zod";
import { connectorNow } from "../askedFromTheCommand";
import {
  type ConnectorHost,
  ConnectorTools,
  served,
  ToolConflict,
  ToolRefused,
} from "./connectorTools";
import { adminsOffWords, ConnectorGrantRefused } from "./grants";
import { ConnectorAnswers } from "./homeAnswers";
import { ConnectorStore, type ConnectorStoreOptions } from "./store";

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
  host: Omit<ConnectorHost, "dispatch" | "opens" | "admins">;
  /** The captain's switch for admin programs, kept with their settings; absent reads as on, its default. */
  admins?: { on: () => boolean; turn: (on: boolean) => void };
  /** The app's own look, which a client's answer page is drawn in. */
  style?: () => string;
  /** Puts the connect card up, or revises it under the same id. */
  raiseCard: (card: Pick<Card, "id" | "title" | "meta" | "body" | "actions">) => void;
  /** Rewrites an open connect card's body where it is, so one put aside or snoozed stays so (docs/card-threads.md, "Snooze"). */
  reviseCard: (id: string, body: string) => void;
  withdrawCard: (id: string, why: string) => void;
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

  constructor(private readonly options: ConnectorOptions) {
    this.store = new ConnectorStore({
      ...options,
      // i18n-exempt: the reason is kept on the record for the crew, in English
      onAnswered: (name) =>
        options.withdrawCard(`${CONNECT_CARD_PREFIX}${name}`, "answered without its card"),
    });
    this.tools = new ConnectorTools(this.store, {
      ...options.host,
      admins: () => this.adminsOn,
      dispatch: (channel, args) => this.dispatcher(channel, args),
      opens: (effect) => this.opener(effect),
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

  /** Whether a `connector` consent counts for any program (docs/connector.md, "Turning admin programs off"). */
  get adminsOn(): boolean {
    return this.options.admins?.on() ?? true;
  }

  /** The captain's switch in Settings. A connect card still waiting is revised, so it offers the admin tick only while it counts. */
  turnAdmins(on: boolean): void {
    this.options.admins?.turn(on);
    for (const name of this.store.names()) {
      const found = this.store.get(name);
      if (found?.card !== undefined)
        this.options.reviseCard(found.card, this.cardBody(name, found.asked));
    }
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

  /** The connect card's Allow: what stayed ticked, or what the service asked when the card sent no ticks. */
  allow(service: string, answers?: readonly CardAnswer[]): void {
    const found = this.store.get(service);
    if (!found) return;
    const ticked = (name: string, known: readonly string[], asked: readonly string[]) => {
      const answer = answers?.find((one) => one.name === name);
      return answer
        ? known.filter((one) => answer.values.includes(one))
        : known.filter((one) => asked.includes(one));
    };
    this.store.allow(
      service,
      ticked("abilities", CONNECTOR_ABILITIES, found.asked.abilities) as ConnectorAbility[],
      ticked("grants", this.givable(), found.asked.grants) as ConsentKind[],
    );
  }

  decline(service: string): void {
    this.store.refuse(service);
  }

  /** Settings' Pause and Remove. */
  pause(service: string, paused: boolean): boolean {
    return this.store.pause(service, paused);
  }

  /** Settings' tick on a connected service: its next call reads the new lists, with no new connect card. */
  tick(service: string, tick: ConnectorTick): boolean {
    if ("add" in tick) {
      this.grant(service, tick);
      return true;
    }
    if ("grant" in tick && tick.on && !this.givable().includes(tick.grant)) return false;
    return this.store.tick(service, tick);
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
    // One it already holds stays, without effect, until the switch is on again.
    if (!this.adminsOn && add.includes("connector") && !found?.grants.includes("connector"))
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
    const abilities = after(
      CONNECTOR_ABILITIES,
      connected ? found.abilities : named ? [] : CONNECTOR_ABILITIES,
    );
    const grants = after(CONSENT_KINDS, connected ? found.grants : []);
    this.store.batch(() => {
      this.store.ensure(name, this.asked());
      this.store.allow(name, abilities, grants);
    });
    // i18n-exempt: the reason is kept on the record for the crew, in English
    if (asking)
      this.options.withdrawCard(`${CONNECT_CARD_PREFIX}${name}`, "answered without its card");
  }

  remove(service: string): boolean {
    const had = this.store.remove(service);
    // i18n-exempt: the reason is kept on the record for the crew, in English
    if (had) this.options.withdrawCard(`${CONNECT_CARD_PREFIX}${service}`, "service removed");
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
            const value = await this.tools.call(service, name, params.arguments);
            return reply(id, {
              result: { content: [{ type: "text", text: JSON.stringify(value ?? null) }] },
            });
          } catch (error) {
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
