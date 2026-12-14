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
import { CAPTAIN_COMMAND, CONNECTOR_NAME } from "@shared/through";
import { z } from "zod";
import {
  CONNECTOR_RESOURCE_TEMPLATES,
  CONNECTOR_RESOURCES,
  type ConnectorHost,
  ConnectorTools,
  isResourceUri,
  ToolConflict,
  ToolContent,
  ToolRefused,
} from "./connectorTools";
import { ConnectorGrantRefused } from "./grants";
import { ResourceWatch } from "./resourceWatch";
import { ConnectorStore, type ConnectorStoreOptions, SESSION_URIS_KEPT } from "./store";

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

export type ConnectorOptions = ConnectorStoreOptions & {
  host: Omit<ConnectorHost, "dispatch">;
  /** Puts the connect card up, or revises it under the same id. */
  raiseCard: (card: Pick<Card, "id" | "title" | "meta" | "body" | "actions">) => void;
  withdrawCard: (id: string) => void;
};

export class Connector {
  readonly store: ConnectorStore;
  readonly tools: ConnectorTools;
  private readonly watch: ResourceWatch;

  private dispatcher: ConnectorHost["dispatch"] = () =>
    Promise.reject(new Error("Infinitary is still starting"));

  constructor(private readonly options: ConnectorOptions) {
    this.store = new ConnectorStore(options);
    this.tools = new ConnectorTools(this.store, {
      ...options.host,
      dispatch: (channel, args) => this.dispatcher(channel, args),
    });
    this.watch = new ResourceWatch({
      store: this.store,
      // A refusal, such as a card that is gone, is what the resource reads now.
      read: (uri) =>
        this.tools.readResource(uri).catch((error: unknown) => {
          if (error instanceof ToolRefused) return { refused: error.message };
          throw error;
        }),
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

  /** The core's dispatch, bound once it exists: every tool asks the contract through it. */
  bind(dispatch: ConnectorHost["dispatch"]): void {
    this.dispatcher = dispatch;
    this.watch.start();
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
    return {
      abilities: abilities
        ? CONNECTOR_ABILITIES.filter((one) => abilities.includes(one))
        : [...CONNECTOR_ABILITIES],
      grants: grants ? CONSENT_KINDS.filter((one) => grants.includes(one)) : [],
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
    this.watch.hearsAgain(service);
  }

  decline(service: string): void {
    this.store.refuse(service);
  }

  /** Settings' Pause and Remove. */
  pause(service: string, paused: boolean): boolean {
    if (!this.store.pause(service, paused)) return false;
    if (!paused) this.watch.hearsAgain(service);
    return true;
  }

  /**
   * Settings' tick on a connected service: its next call reads the new lists,
   * with no new connect card, and a tick that lets it hear again, such as read
   * ticked back or its project limit lifted, tells it what changed meanwhile.
   */
  tick(service: string, tick: ConnectorTick): boolean {
    if (!this.store.tick(service, tick)) return false;
    this.watch.hearsAgain(service);
    return true;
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
          const unavailable = this.unavailable(service, asked);
          if (unavailable) return reply(id, { error: { code: -32001, message: unavailable } });
          try {
            const value = await this.tools.call(service, name, params.arguments);
            return reply(id, {
              result: {
                content:
                  value instanceof ToolContent
                    ? value.content
                    : [{ type: "text", text: JSON.stringify(value ?? null) }],
              },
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
      value = await this.tools.readResource(uri, service);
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
    this.watch.seen(uri, value);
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
