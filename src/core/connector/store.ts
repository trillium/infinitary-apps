import { createHash, randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  type ChatTagKind,
  CLIENT_ABILITIES,
  CONNECTOR_ABILITIES,
  CONSENT_KINDS,
  type ConnectorAbility,
  type ConnectorServiceView,
  type ConnectorTick,
  type ConsentKind,
} from "@shared/connector";
import { CONNECTOR_NAME } from "@shared/through";

/**
 * What the app keeps of the services the captain connected (docs/connector.md,
 * "What is kept"): `connector/connector.json` in the data folder, 0600,
 * written only here. A service is pending until the captain answers its
 * connect card; its grants are what the captain ticked; each chat channel it
 * relays through keeps its tags and its list of things waiting, so a restart
 * drops nothing unread.
 */

/** How many chat items a channel keeps once read. Unread items are kept up to UNREAD_ITEMS_KEPT. */
const READ_ITEMS_KEPT = 200;
/** Unread items a channel holds before the oldest go; a service that never reads cannot grow the file without end. */
const UNREAD_ITEMS_KEPT = 1000;
/** Channels one service keeps; the one read least recently goes when a new name would pass it, since any name a service sends makes a channel. */
const CHANNELS_KEPT = 32;
/** How many tags a channel remembers, oldest first out. */
const TAGS_KEPT = 400;
/** How many presses a grant did not cover Settings remembers per service. */
const PICKS_KEPT = 20;

export type ChatTag = {
  tag: string;
  kind: ChatTagKind;
  /** The card a C tag stands for, and the version of it last sent under the tag. */
  card?: string;
  version?: string;
  /** The task a T tag stands for. */
  task?: string;
  /** Answers named to a question under this tag, applied at its next button press. */
  answers?: { name: string; values: string[] }[];
  at: number;
};

export type ChatItem = {
  seq: number;
  tag: string;
  kind: ChatTagKind;
  text: string;
  at: number;
  card?: string;
  task?: string;
  /** On the one line that says unread items were dropped: how many went in all. */
  dropped?: number;
};

type Channel = {
  /** The last number a tag took on this channel: never reused. */
  last: number;
  /** The last list place given out. */
  seq: number;
  /** The highest place a read named: items at or below it were seen. */
  read: number;
  tags: ChatTag[];
  items: ChatItem[];
  /** When the channel was last opened or read, in ms; absent from a file written before channels were capped. */
  used?: number;
};

type Pick = ConnectorServiceView["picks"][number];

/**
 * A credential a service on the network presents, kept only as the SHA-256 of
 * the secret: a `key` the captain made in Settings and showed once, an
 * `access` token of a sign-in by OAuth, or the `refresh` token that renews it.
 */
export type Credential = {
  digest: string;
  kind: "key" | "access" | "refresh";
  at: number;
  /** Milliseconds since the epoch after which it is refused; a key has none. */
  expires?: number;
};

/** Access and refresh tokens one service keeps; a sign-in past it drops the oldest tokens. */
const TOKENS_KEPT = 20;

export function digestOf(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

type Service = {
  name: string;
  state: "pending" | "connected" | "refused";
  paused: boolean;
  abilities: ConnectorAbility[];
  grants: ConsentKind[];
  /** What the service asked for, for the connect card's rows. */
  asked: { abilities: ConnectorAbility[]; grants: ConsentKind[] };
  /** The one project a client is limited to; its abilities are read and answer and it holds no grant. */
  project?: string;
  connectedAt?: number;
  lastUsedAt?: number;
  card?: string;
  picks: Pick[];
  channels: Record<string, Channel>;
  /** What a service on the network presents; removing the service removes all of it. */
  credentials: Credential[];
  /** The OAuth client ids the captain allowed for this service, so a client that only claims its name is asked again. */
  clients: string[];
  /** The service first asked through the network door, so its connect card says so. */
  viaNetwork?: boolean;
};

type Kept = {
  version: 1;
  services: Service[];
  /** Whether the connector listens on its loopback port for services on the private network. */
  network?: boolean;
  /** Signs the client ids the connector's OAuth registration hands out, so none needs to be kept. */
  secret?: string;
};

function listOf<T extends string>(value: unknown, known: readonly T[]): T[] {
  return Array.isArray(value) ? known.filter((one) => (value as unknown[]).includes(one)) : [];
}

function serviceOf(raw: unknown): Service | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const one = raw as Record<string, unknown>;
  if (typeof one.name !== "string" || !CONNECTOR_NAME.test(one.name)) return undefined;
  const state = one.state === "connected" || one.state === "refused" ? one.state : "pending";
  const asked = (one.asked ?? {}) as Record<string, unknown>;
  const project = typeof one.project === "string" && one.project ? one.project : undefined;
  return {
    name: one.name,
    state,
    paused: one.paused === true,
    // A client keeps only what its limit allows, whatever an edited file says.
    abilities: listOf(one.abilities, project ? CLIENT_ABILITIES : CONNECTOR_ABILITIES),
    grants: project ? [] : listOf(one.grants, CONSENT_KINDS),
    asked: {
      abilities: listOf(asked.abilities, CONNECTOR_ABILITIES),
      grants: listOf(asked.grants, CONSENT_KINDS),
    },
    ...(project ? { project } : {}),
    ...(typeof one.connectedAt === "number" ? { connectedAt: one.connectedAt } : {}),
    ...(typeof one.lastUsedAt === "number" ? { lastUsedAt: one.lastUsedAt } : {}),
    ...(typeof one.card === "string" ? { card: one.card } : {}),
    picks: Array.isArray(one.picks) ? (one.picks as Pick[]).slice(-PICKS_KEPT) : [],
    channels:
      one.channels && typeof one.channels === "object"
        ? (one.channels as Record<string, Channel>)
        : {},
    credentials: Array.isArray(one.credentials)
      ? (one.credentials as Credential[]).filter(
          (c) =>
            c &&
            typeof c.digest === "string" &&
            (c.kind === "key" || c.kind === "access" || c.kind === "refresh"),
        )
      : [],
    ...(one.viaNetwork === true ? { viaNetwork: true } : {}),
    clients: Array.isArray(one.clients)
      ? (one.clients as unknown[]).filter((c): c is string => typeof c === "string")
      : [],
  };
}

export type ConnectorStoreOptions = {
  /** The app's data folder, which holds `connector/`. */
  dataDir: string;
  now?: () => number;
  /** The list changed: Settings reads it again. */
  onChange?: () => void;
};

export class ConnectorStore {
  private readonly file: string;
  private readonly now: () => number;
  private services: Service[] = [];
  private network = false;
  private secret: string | undefined;
  private changed: () => void;

  constructor(private readonly options: ConnectorStoreOptions) {
    this.file = join(options.dataDir, "connector", "connector.json");
    this.now = options.now ?? Date.now;
    this.changed = options.onChange ?? (() => {});
    this.load();
  }

  onChange(listener: () => void): void {
    this.changed = listener;
  }

  private load(): void {
    if (!existsSync(this.file)) return;
    try {
      const kept = JSON.parse(readFileSync(this.file, "utf8")) as Kept;
      this.services = (kept.services ?? []).flatMap((raw) => serviceOf(raw) ?? []);
      this.network = kept.network === true;
      this.secret = typeof kept.secret === "string" ? kept.secret : undefined;
    } catch {
      // An unreadable file is kept as it is until the next write replaces it: nothing is connected.
      this.services = [];
    }
  }

  private batching = 0;
  private pending = false;

  /** Several changes, one write: a push to every channel of every service saves the file once. */
  batch(work: () => void): void {
    this.batching += 1;
    try {
      work();
    } finally {
      this.batching -= 1;
      if (this.batching === 0 && this.pending) {
        this.pending = false;
        this.save();
      }
    }
  }

  /** One write, replacing the file whole so a crash leaves the earlier one. */
  private save(): void {
    if (this.batching > 0) {
      this.pending = true;
      return;
    }
    mkdirSync(dirname(this.file), { recursive: true, mode: 0o700 });
    const temp = `${this.file}.${process.pid}.tmp`;
    writeFileSync(
      temp,
      `${JSON.stringify({
        version: 1,
        services: this.services,
        network: this.network,
        ...(this.secret ? { secret: this.secret } : {}),
      } satisfies Kept)}\n`,
      {
        mode: 0o600,
      },
    );
    chmodSync(temp, 0o600);
    renameSync(temp, this.file);
    this.changed();
  }

  get(name: string): Service | undefined {
    return this.services.find((one) => one.name === name);
  }

  names(): string[] {
    return this.services.map((one) => one.name);
  }

  /** A service's first call: kept as pending until its connect card is answered. */
  ensure(
    name: string,
    asked: { abilities: ConnectorAbility[]; grants: ConsentKind[] },
  ): { service: Service; created: boolean } {
    const found = this.get(name);
    if (found) return { service: found, created: false };
    const service: Service = {
      name,
      state: "pending",
      paused: false,
      abilities: [],
      grants: [],
      asked,
      picks: [],
      channels: {},
      credentials: [],
      clients: [],
    };
    this.services.push(service);
    this.save();
    return { service, created: true };
  }

  /** The service asked again for different things: the card shows the new ask. */
  asked(name: string, asked: { abilities: ConnectorAbility[]; grants: ConsentKind[] }): void {
    const service = this.get(name);
    if (!service) return;
    service.asked = asked;
    this.save();
  }

  setCard(name: string, card: string | undefined): void {
    const service = this.get(name);
    if (!service) return;
    if (card === undefined) delete service.card;
    else service.card = card;
    this.save();
  }

  /** The captain's Allow, with the abilities and grants they left ticked. */
  allow(name: string, abilities: ConnectorAbility[], grants: ConsentKind[]): void {
    const service = this.get(name);
    if (!service) return;
    service.state = "connected";
    service.abilities = abilities;
    service.grants = grants;
    service.connectedAt = this.now();
    delete service.card;
    this.save();
  }

  /** The captain's Not now: the service stays unconnected and its next call is refused. */
  refuse(name: string): void {
    const service = this.get(name);
    if (!service) return;
    service.state = "refused";
    delete service.card;
    this.save();
  }

  pause(name: string, paused: boolean): boolean {
    const service = this.get(name);
    if (!service) return false;
    service.paused = paused;
    this.save();
    return true;
  }

  /**
   * One tick or clear in Settings, applied to the lists as they stand now so a
   * second press never undoes the first. Only a connected service changes: a
   * pending one is answered on its card, and a refused one is removed and
   * connected again.
   */
  tick(name: string, tick: ConnectorTick): boolean {
    const service = this.get(name);
    if (!service || service.state !== "connected") return false;
    if ("project" in tick) {
      if (tick.project === null) delete service.project;
      else {
        service.project = tick.project;
        service.abilities = [...CLIENT_ABILITIES];
        service.grants = [];
      }
    } else if ("ability" in tick) {
      if (service.project && !(CLIENT_ABILITIES as readonly string[]).includes(tick.ability))
        return false;
      service.abilities = CONNECTOR_ABILITIES.filter((one) =>
        one === tick.ability ? tick.on : service.abilities.includes(one),
      );
    } else {
      if (service.project) return false;
      service.grants = CONSENT_KINDS.filter((one) =>
        one === tick.grant ? tick.on : service.grants.includes(one),
      );
    }
    this.save();
    return true;
  }

  remove(name: string): boolean {
    const before = this.services.length;
    this.services = this.services.filter((one) => one.name !== name);
    if (this.services.length === before) return false;
    this.save();
    return true;
  }

  /** Whether services on the private network may reach the connector's loopback port. */
  networkOn(): boolean {
    return this.network;
  }

  setNetwork(on: boolean): void {
    if (this.network === on) return;
    this.network = on;
    this.save();
  }

  markNetwork(name: string): void {
    const service = this.get(name);
    if (!service || service.viaNetwork) return;
    service.viaNetwork = true;
    this.save();
  }

  /** The key the connector signs its OAuth client ids with, made the first time one is needed. */
  signingSecret(): string {
    if (!this.secret) {
      this.secret = randomBytes(32).toString("hex");
      this.save();
    }
    return this.secret;
  }

  /**
   * The captain's own key for a service, made in Settings: the service is
   * connected with every ability and no consent grant, as an Allow with the
   * card's default ticks would. The key is returned once and kept only as a digest.
   */
  makeKey(name: string, abilities: ConnectorAbility[]): string {
    const key = `inf_${randomBytes(32).toString("base64url")}`;
    let service = this.get(name);
    if (!service) {
      service = this.ensure(name, { abilities, grants: [] }).service;
    }
    if (service.state !== "connected") {
      service.state = "connected";
      service.abilities = abilities;
      service.grants = [];
      service.connectedAt = this.now();
      delete service.card;
    }
    service.credentials.push({ digest: digestOf(key), kind: "key", at: this.now() });
    this.save();
    return key;
  }

  /** A token an OAuth sign-in handed out, kept as a digest; the oldest go past TOKENS_KEPT. */
  addToken(name: string, kind: "access" | "refresh", secret: string, expires: number): void {
    const service = this.get(name);
    if (!service) return;
    const at = this.now();
    const live = service.credentials.filter(
      (one) => one.kind === "key" || one.expires === undefined || one.expires > at,
    );
    const keys = live.filter((one) => one.kind === "key");
    const tokens = live.filter((one) => one.kind !== "key");
    tokens.push({ digest: digestOf(secret), kind, at, expires });
    service.credentials = [...keys, ...tokens.slice(-TOKENS_KEPT)];
    this.save();
  }

  /** Which service a presented secret belongs to, and as which kind; none when unknown, expired or removed. */
  serviceFor(
    secret: string,
    kinds: readonly Credential["kind"][],
  ): { service: string; kind: Credential["kind"] } | undefined {
    const digest = digestOf(secret);
    const at = this.now();
    for (const service of this.services) {
      const found = service.credentials.find(
        (one) =>
          one.digest === digest &&
          kinds.includes(one.kind) &&
          (one.expires === undefined || one.expires > at),
      );
      if (found) return { service: service.name, kind: found.kind };
    }
    return undefined;
  }

  /** A refresh token is used once: the sign-in's next call carries a new one. */
  spend(name: string, secret: string): void {
    const service = this.get(name);
    if (!service) return;
    const digest = digestOf(secret);
    service.credentials = service.credentials.filter((one) => one.digest !== digest);
    this.save();
  }

  /** How many keys and tokens a service holds that still work, for Settings. */
  credentialCount(name: string): number {
    const at = this.now();
    return (
      this.get(name)?.credentials.filter((one) => one.expires === undefined || one.expires > at)
        .length ?? 0
    );
  }

  /** The captain allowed this OAuth client for the service. */
  approveClient(name: string, client: string): void {
    const service = this.get(name);
    if (!service || service.clients.includes(client)) return;
    service.clients.push(client);
    service.clients = service.clients.slice(-20);
    this.save();
  }

  /** A call was made: Settings shows when. Saved at most once a minute, so a busy service writes little. */
  used(name: string): void {
    const service = this.get(name);
    if (!service) return;
    const at = this.now();
    if (service.lastUsedAt !== undefined && at - service.lastUsedAt < 60_000) return;
    service.lastUsedAt = at;
    this.save();
  }

  /** A press the service's grants did not cover, kept for the captain's own click. */
  pick(name: string, pick: Omit<Pick, "at">): void {
    const service = this.get(name);
    if (!service) return;
    service.picks = [
      ...service.picks.filter((one) => !(one.card === pick.card && one.action === pick.action)),
      { ...pick, at: this.now() },
    ].slice(-PICKS_KEPT);
    this.save();
  }

  views(): ConnectorServiceView[] {
    return this.services.map((service) => ({
      name: service.name,
      state: service.state,
      paused: service.paused,
      abilities: service.abilities,
      grants: service.grants,
      ...(service.project ? { project: service.project } : {}),
      keys: this.credentialCount(service.name),
      ...(service.lastUsedAt !== undefined ? { lastUsedAt: service.lastUsedAt } : {}),
      picks: service.picks,
    }));
  }

  // --- chat channels -------------------------------------------------

  private channel(service: Service, name: string): Channel {
    const found = service.channels[name];
    if (found) return found;
    const made: Channel = { last: 0, seq: 0, read: 0, tags: [], items: [], used: this.now() };
    const names = Object.keys(service.channels);
    if (names.length >= CHANNELS_KEPT) {
      const oldest = names.reduce((one, other) =>
        (service.channels[other]?.used ?? 0) < (service.channels[one]?.used ?? 0) ? other : one,
      );
      delete service.channels[oldest];
      made.seq = 1;
      made.items.push({
        seq: 1,
        at: this.now(),
        tag: "",
        kind: "F",
        // i18n-exempt: read by the connected program, in English
        text: `The channel ${oldest} was dropped, with what it held, because ${CHANNELS_KEPT} channels is the most kept.`,
      });
    }
    service.channels[name] = made;
    return made;
  }

  channelNames(name: string): string[] {
    const service = this.get(name);
    return service ? Object.keys(service.channels) : [];
  }

  /** Makes the channel exist, so the push that follow reach it. */
  openChannel(name: string, channel: string): void {
    const service = this.get(name);
    if (!service) return;
    const existing = service.channels[channel];
    if (existing) {
      existing.used = this.now();
      return;
    }
    this.channel(service, channel);
    this.save();
  }

  tagOf(name: string, channel: string, tag: string): ChatTag | undefined {
    const service = this.get(name);
    return service?.channels[channel]?.tags.find((one) => one.tag === tag.toUpperCase());
  }

  tagForCard(name: string, channel: string, card: string): ChatTag | undefined {
    const service = this.get(name);
    return service?.channels[channel]?.tags.find((one) => one.card === card);
  }

  recentTags(name: string, channel: string, count: number): ChatTag[] {
    const service = this.get(name);
    return (service?.channels[channel]?.tags ?? []).slice(-count);
  }

  /** A tag for a new thing on the channel, never one given before. */
  newTag(name: string, channel: string, kind: ChatTagKind, about: Partial<ChatTag> = {}): ChatTag {
    const service = this.get(name);
    if (!service) throw new Error(`No service ${name}`);
    const found = this.channel(service, channel);
    found.last += 1;
    const tag: ChatTag = { ...about, tag: `${kind}${found.last}`, kind, at: this.now() };
    found.tags = [...found.tags, tag].slice(-TAGS_KEPT);
    this.save();
    return tag;
  }

  /** The tag now stands for this version of its card, and answers named under it so far are cleared. */
  versionSent(name: string, channel: string, tag: string, version: string): void {
    const found = this.tagOf(name, channel, tag);
    if (!found) return;
    found.version = version;
    delete found.answers;
    this.save();
  }

  keepAnswer(
    name: string,
    channel: string,
    tag: string,
    answer: { name: string; values: string[] },
  ): void {
    const found = this.tagOf(name, channel, tag);
    if (!found) return;
    found.answers = [...(found.answers ?? []).filter((one) => one.name !== answer.name), answer];
    this.save();
  }

  /** One thing waiting for the service on a channel, in the order it happened. */
  push(name: string, channel: string, item: Omit<ChatItem, "seq" | "at">): ChatItem | undefined {
    const service = this.get(name);
    if (!service) return undefined;
    const found = this.channel(service, channel);
    found.seq += 1;
    const kept: ChatItem = { ...item, seq: found.seq, at: this.now() };
    found.items.push(kept);
    // A read item goes once the kept few are past; a channel nobody reads keeps its newest
    // UNREAD_ITEMS_KEPT, and the first thing a reader then sees says how many went.
    const seen = found.items.filter((one) => one.seq <= found.read);
    if (seen.length > READ_ITEMS_KEPT) {
      const drop = new Set(seen.slice(0, seen.length - READ_ITEMS_KEPT).map((one) => one.seq));
      found.items = found.items.filter((one) => !drop.has(one.seq));
    }
    const notice = found.items.find((one) => one.dropped !== undefined);
    const unread = found.items.filter((one) => one.seq > found.read && one.dropped === undefined);
    if (unread.length > UNREAD_ITEMS_KEPT) {
      const gone = unread.slice(0, unread.length - UNREAD_ITEMS_KEPT);
      const total = (notice?.dropped ?? 0) + gone.length;
      const last = gone.at(-1)?.seq ?? 0;
      found.items = [
        {
          seq: last,
          at: this.now(),
          tag: "",
          kind: "F",
          dropped: total,
          // i18n-exempt: read by the connected program, in English
          text: `${total} earlier items were dropped because they were not read; ask the first mate for the thread.`,
        },
        ...found.items.filter((one) => one.dropped === undefined && one.seq > last),
      ];
    }
    this.save();
    return kept;
  }

  /**
   * The items after a cursor, oldest first, each answered once: naming a
   * cursor says everything up to it was read.
   */
  updates(
    name: string,
    channel: string,
    after: number,
    limit: number,
  ): { items: ChatItem[]; cursor: number; more: boolean } {
    const service = this.get(name);
    if (!service) return { items: [], cursor: after, more: false };
    const found = this.channel(service, channel);
    found.used = this.now();
    if (after > found.read) {
      found.read = Math.min(after, found.seq);
      this.save();
    }
    const due = found.items.filter((one) => one.seq > after);
    const items = due.slice(0, limit);
    return { items, cursor: items.at(-1)?.seq ?? after, more: due.length > items.length };
  }
}
