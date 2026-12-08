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
/** Client sessions one service keeps subscriptions for; the one heard from least recently goes first. */
const SESSIONS_KEPT = 8;
/** Resources one session may subscribe to. */
export const SESSION_URIS_KEPT = 32;
/** A session not heard from for this long is gone with its subscriptions: its launcher has stopped. */
const SESSION_KEPT_MS = 24 * 60 * 60 * 1000;
/** How stale a session's kept last-heard time may get before a listen writes it again, so listening writes little. */
const SESSION_SEEN_WRITE_MS = 60 * 60 * 1000;
const SESSION_ID = /^[0-9a-f]{16,64}$/;

/** One client session's subscribed resources, named by the session its launcher made up. */
export type Subscription = { id: string; uris: string[]; seenAt: number };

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
  /** Subscribed resources by client session; absent from a file written before subscriptions. */
  sessions: Subscription[];
};

function sessionsOf(value: unknown): Subscription[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((raw) => {
    const one = raw as Partial<Subscription> | null;
    if (!one || typeof one.id !== "string" || !SESSION_ID.test(one.id)) return [];
    if (typeof one.seenAt !== "number" || !Array.isArray(one.uris)) return [];
    const uris = one.uris
      .filter((uri): uri is string => typeof uri === "string" && uri.length <= 300)
      .slice(0, SESSION_URIS_KEPT);
    return [{ id: one.id, uris, seenAt: one.seenAt }];
  });
}

type KeptService = Service & { clientAbilities?: ConnectorAbility[] };

type Kept = { version: 1; services: KeptService[] };

/**
 * A service as the file holds it. A client's own abilities go under
 * `clientAbilities`, and `abilities` and `grants` say it holds nothing: every
 * build reads those two, but a build from before the limit drops `project`,
 * so it would otherwise serve a client every project's cards
 * (docs/saved-data-compatibility.md, "A connected program's one-project limit").
 */
function keptOf(service: Service): KeptService {
  if (!service.project) return service;
  return { ...service, abilities: [], grants: [], clientAbilities: service.abilities };
}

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
    // A client keeps only what its limit allows, whatever an edited file says. The limit's
    // first build kept a client's abilities in `abilities`, so a file it wrote has no `clientAbilities`.
    abilities: project
      ? listOf(one.clientAbilities ?? one.abilities, CLIENT_ABILITIES)
      : listOf(one.abilities, CONNECTOR_ABILITIES),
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
    sessions: sessionsOf(one.sessions),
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
      `${JSON.stringify({ version: 1, services: this.services.map(keptOf) } satisfies Kept)}\n`,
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
      sessions: [],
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

  // --- resource subscriptions ---------------------------------------

  /** Whether a launcher's made-up session id has the shape one makes. */
  static isSession(id: string): boolean {
    return SESSION_ID.test(id);
  }

  /** The sessions still heard from, the newest SESSIONS_KEPT of them. */
  private liveSessions(service: Service): Subscription[] {
    const since = this.now() - SESSION_KEPT_MS;
    return service.sessions
      .filter((one) => one.seenAt >= since)
      .sort((a, b) => b.seenAt - a.seenAt)
      .slice(0, SESSIONS_KEPT);
  }

  /** A session subscribes to one more resource; refused past SESSION_URIS_KEPT. */
  subscribe(name: string, session: string, uri: string): "subscribed" | "full" | "none" {
    const service = this.get(name);
    if (!service) return "none";
    service.sessions = this.liveSessions(service);
    let found = service.sessions.find((one) => one.id === session);
    if (!found) {
      found = { id: session, uris: [], seenAt: this.now() };
      service.sessions = [found, ...service.sessions].slice(0, SESSIONS_KEPT);
    }
    if (found.uris.includes(uri)) return "subscribed";
    if (found.uris.length >= SESSION_URIS_KEPT) return "full";
    found.uris.push(uri);
    found.seenAt = this.now();
    this.save();
    return "subscribed";
  }

  unsubscribe(name: string, session: string, uri: string): void {
    const found = this.get(name)?.sessions.find((one) => one.id === session);
    if (!found?.uris.includes(uri)) return;
    found.uris = found.uris.filter((one) => one !== uri);
    this.save();
  }

  /** Every live session's subscriptions, by service. */
  subscriptions(): { service: string; session: string; uris: string[] }[] {
    return this.services.flatMap((service) =>
      this.liveSessions(service)
        .filter((one) => one.uris.length > 0)
        .map((one) => ({ service: service.name, session: one.id, uris: [...one.uris] })),
    );
  }

  /** The session's launcher stopped: its subscriptions go with it. */
  closeSession(name: string, session: string): void {
    const service = this.get(name);
    if (!service?.sessions.some((one) => one.id === session)) return;
    service.sessions = service.sessions.filter((one) => one.id !== session);
    this.save();
  }

  /** The session's launcher listened: it is still there. */
  heardFrom(name: string, session: string): void {
    const found = this.get(name)?.sessions.find((one) => one.id === session);
    if (!found) return;
    const at = this.now();
    const stale = at - found.seenAt >= SESSION_SEEN_WRITE_MS;
    found.seenAt = at;
    if (stale) this.save();
  }

  views(): ConnectorServiceView[] {
    return this.services.map((service) => ({
      name: service.name,
      state: service.state,
      paused: service.paused,
      abilities: service.abilities,
      grants: service.grants,
      ...(service.project ? { project: service.project } : {}),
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
