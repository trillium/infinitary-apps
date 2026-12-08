import { escapeHtml } from "@shared/cardBodyMarkup";
import type { CardAnswer } from "@shared/cards";
import { type Card, FIRSTMATE_CARD_META } from "@shared/cards";
import {
  CLIENT_TOOLS,
  CONNECTOR_ABILITIES,
  CONSENT_KINDS,
  type ConnectorAbility,
  type ConnectorTick,
  type ConsentKind,
} from "@shared/connector";
import { ABILITY_WORDS, KIND_WORDS } from "@shared/connectorWords";
import * as m from "@shared/i18n/messages.generated";
import { CONNECTOR_NAME } from "@shared/through";
import { z } from "zod";
import { type ConnectorHost, ConnectorTools, ToolConflict, ToolRefused } from "./connectorTools";
import { ConnectorGrantRefused } from "./grants";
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
  host: Omit<ConnectorHost, "dispatch">;
  /** Puts the connect card up, or revises it under the same id. */
  raiseCard: (card: Pick<Card, "id" | "title" | "meta" | "body" | "actions">) => void;
  withdrawCard: (id: string) => void;
};

export class Connector {
  readonly store: ConnectorStore;
  readonly tools: ConnectorTools;

  private readonly allowedListeners: ((service: string) => void)[] = [];

  private dispatcher: ConnectorHost["dispatch"] = () =>
    Promise.reject(new Error("Infinitary is still starting"));

  constructor(private readonly options: ConnectorOptions) {
    this.store = new ConnectorStore(options);
    this.tools = new ConnectorTools(this.store, {
      ...options.host,
      dispatch: (channel, args) => this.dispatcher(channel, args),
    });
  }

  /** The core's dispatch, bound once it exists: every tool asks the contract through it. */
  bind(dispatch: ConnectorHost["dispatch"]): void {
    this.dispatcher = dispatch;
  }

  /** The abilities and grants a new service's connect card starts with: every ability asked, no grant. */
  asked(): { abilities: ConnectorAbility[]; grants: ConsentKind[] } {
    return { abilities: [...CONNECTOR_ABILITIES], grants: [] };
  }

  /**
   * A sign-in by OAuth asks to be this service: its connect card goes up
   * while it is unanswered, and what the captain answered is returned.
   */
  beginSignIn(service: string): "pending" | "connected" | "refused" {
    const { service: found, created } = this.store.ensure(service, this.asked());
    if (created) this.store.markNetwork(service);
    if (found.state === "pending" && (created || !found.card)) this.cardOf(service);
    return found.state;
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
        `<p>${escapeHtml((found.viaNetwork ? m.settingsConnectorCardIntroNetwork : m.settingsConnectorCardIntro)({ service }))}</p>`,
        `<fieldset data-inf-options-only><legend>${escapeHtml(m.settingsConnectorCardMay())}</legend>${CONNECTOR_ABILITIES.map((one) => row("abilities", one, ABILITY_WORDS[one](), found.asked.abilities.includes(one))).join("")}</fieldset>`,
        `<fieldset data-inf-options-only><legend>${escapeHtml(m.settingsConnectorCardPress())}</legend>${CONSENT_KINDS.map((one) => row("grants", one, KIND_WORDS[one](), found.asked.grants.includes(one))).join("")}</fieldset>`,
        `<p>${escapeHtml(m.settingsConnectorCardFrom({ service }))}</p>`,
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

  /** Called after each Allow on a connect card, once the service is connected. */
  onAllowed(listener: (service: string) => void): void {
    this.allowedListeners.push(listener);
  }

  /** The captain's Allow: what stayed ticked, or what the service asked when the card sent no ticks. */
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
      ticked("grants", CONSENT_KINDS, found.asked.grants) as ConsentKind[],
    );
    for (const listener of this.allowedListeners) listener(service);
  }

  decline(service: string): void {
    this.store.refuse(service);
  }

  /**
   * Settings' Make a key. A connected service's key carries its own abilities and
   * grants and is shown once; a new name raises the connect card instead, and the
   * key is made when Settings asks again after the captain's Allow.
   */
  makeKey(service: string): string | undefined {
    const found = this.store.get(service);
    if (found?.state === "connected") return this.store.makeKey(service);
    if (!found) this.beginSignIn(service);
    return undefined;
  }

  /** Settings' Pause and Remove. */
  pause(service: string, paused: boolean): boolean {
    return this.store.pause(service, paused);
  }

  /** Settings' tick on a connected service: its next call reads the new lists, with no new connect card. */
  tick(service: string, tick: ConnectorTick): boolean {
    return this.store.tick(service, tick);
  }

  remove(service: string): boolean {
    const had = this.store.remove(service);
    if (had) this.options.withdrawCard(`${CONNECT_CARD_PREFIX}${service}`);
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
          const allowed = { abilities: kept?.abilities ?? [], grants: kept?.grants ?? [] };
          return reply(id, {
            result: {
              tools: this.tools.tools
                .filter(
                  (tool) =>
                    allowed.abilities.includes(tool.ability) &&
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
