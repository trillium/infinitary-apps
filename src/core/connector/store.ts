import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import {
  type ChatTagKind,
  CLIENT_ABILITIES,
  CONNECTOR_ABILITIES,
  CONSENT_KINDS,
  type ConnectorAbility,
  type ConnectorGrantChange,
  type ConnectorServiceView,
  type ConnectorTick,
  type ConsentKind,
  EVERY_BUTTON_KINDS,
  OWN_CHOICE_KINDS,
} from "@shared/connector";
import { CONNECTOR_NAME } from "@shared/through";

/**
 * What the app keeps of the services the captain connected (docs/connector.md,
 * "What is kept"): `connector/connector.json` in the data folder, 0600. The
 * captain, or an agent of theirs, may also write a service's state, abilities
 * and grants into that file while the app runs ("Writing a grant into the
 * file" there); the rest of it is written only here. A service is pending
 * until the captain answers its connect card; its grants are what the captain
 * or an admin program gave it; each chat channel it relays through keeps its
 * tags and its list of things waiting, so a restart drops nothing unread.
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

/** The shape of an answer page's key: 32 random bytes, base64url. */
export const ANSWER_KEY = /^[A-Za-z0-9_-]{43}$/;

/**
 * An address a proxy answers the page on: https, or http on this computer's own
 * address, with no credentials, query or fragment, and no trailing slash.
 */
export function cleanBase(raw: string): string | undefined {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return undefined;
  }
  const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) return undefined;
  if (url.username || url.password || url.search || url.hash) return undefined;
  return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
}

const digestOf = (key: string): Buffer => createHash("sha256").update(key).digest();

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
  /** The key in the address of a client's answer page (docs/connector.md, "A client's answer page"); only a client has one. */
  answerKey?: string;
  /** The public address that reaches the listener, such as a proxy's; absent when the page is read only on this computer. */
  answerBase?: string;
  connectedAt?: number;
  lastUsedAt?: number;
  card?: string;
  /**
   * Set by the captain's Allow everything: while on, the service holds every
   * ability and consent, ones added later too, and `abilities` and `grants`
   * stay as ticked for the day it is turned off. A client never holds it (`holdsAll`).
   */
  everything?: boolean;
  /**
   * Fork: the captain lets this program launch with `admin_force`, past an
   * account's pause, Use on and Use when (docs/helper/fork_admin-force.md).
   * Only the file sets it: no ability, consent or Allow everything holds it.
   */
  adminForce?: true;
  /** Fork: app_state, app_change and the other admin tools are served to this program. */
  adminControls?: true;
  /** True once the captain turned the press card off for this service; absent while it is on. */
  noAsk?: true;
  /** The refused press the captain is asked about, and the presses they answered Not now to. */
  pressAsk?: PressAsk;
  picks: Pick[];
  channels: Record<string, Channel>;
  /** Subscribed resources by client session; absent from a file written before subscriptions. */
  sessions: Subscription[];
};

/** A refused press the captain is asked about on `card-connector-press-<name>` (docs/connector.md, "Asking when a press is refused"). */
export type PressAsk = {
  /** The consents the latest refused press lacks; empty once answered or no longer missing. */
  kinds: ConsentKind[];
  /**
   * Which ask the card shows. A later refusal that lacks something else, or on
   * another button, is a new ask, so a click made on the older card is refused
   * as changed instead of answering the newer one.
   */
  n: number;
  card: string;
  action: string;
  label: string;
  /** Presses the captain answered Not now to, as `card` and `action` joined, so the same press never asks again. */
  declined: string[];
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

/** How many answered-Not-now presses a service keeps; the oldest ask again. */
const DECLINED_KEPT = 50;

const pressKey = (card: string, action: string) => `${card}\u0000${action}`;

type KeptService = Service & { clientAbilities?: ConnectorAbility[]; everyButtonPicks?: Pick[] };

/** What a connected service's saved ticks give it; a service that is not connected holds nothing. */
export type Held = {
  connected: boolean;
  abilities: ConnectorAbility[];
  grants: ConsentKind[];
  everything: boolean;
  limited: boolean;
};

const NOTHING: Held = {
  connected: false,
  abilities: [],
  grants: [],
  everything: false,
  limited: false,
};

function heldOf(service: Service | undefined): Held {
  if (service?.state !== "connected") return NOTHING;
  const limited = service.project !== undefined;
  return {
    connected: true,
    abilities: service.abilities,
    grants: service.grants,
    everything: service.everything === true && !limited,
    limited,
  };
}

type Recorded = Record<string, Held>;

const recordOf = (services: readonly Service[]): Recorded =>
  Object.fromEntries(
    services
      .filter((one) => one.state === "connected")
      .map((one) => [one.name, heldOf(one)] as const),
  );

function recordedOf(value: unknown): Recorded | undefined {
  if (!value || typeof value !== "object") return undefined;
  return Object.fromEntries(
    Object.entries(value as Record<string, Partial<Held> | null>)
      .filter(([name]) => CONNECTOR_NAME.test(name))
      .map(([name, one]) => [
        name,
        {
          connected: true,
          abilities: listOf(one?.abilities, CONNECTOR_ABILITIES),
          grants: listOf(one?.grants, CONSENT_KINDS),
          everything: one?.everything === true,
          limited: one?.limited === true,
        },
      ]),
  );
}

type Kept = {
  version: 1;
  services: KeptService[];
  /**
   * What each connected service held at the app's last write, so an edit made
   * while the app was closed can be told from it at the next start. It is in
   * this file so that a build which does not know it drops it on its next
   * write: a copy kept elsewhere would go stale there and repeat lines.
   */
  recorded?: Recorded;
  /** Written only when the person turned it off, so a file from before the switch reads as on. */
  zoomOff?: boolean;
  /** Written only while the batch tools are off, as `zoomOff` is. */
  batchOff?: boolean;
  /** Written only while the crew and account use read is off, as `zoomOff` is (docs/usage-now.md). */
  usageOff?: boolean;
  /** Written only while setting up accounts is off, as `zoomOff` is (docs/helper/fork_account-commands.md). */
  accountsOff?: boolean;
  /** Written only while programs may not move what screens show, as `zoomOff` is (docs/screens.md, "Moving what a screen shows"). */
  moveOff?: boolean;
};

/**
 * A service as the file holds it. A client's own abilities go under
 * `clientAbilities`, and `abilities` and `grants` say it holds nothing: every
 * build reads those two, but a build from before the limit drops `project`,
 * so it would otherwise serve a client every project's cards
 * (docs/saved-data-compatibility.md, "A connected program's one-project limit").
 * A press kept for one of `NEWER_KINDS` goes under `everyButtonPicks`: a build
 * from before those consents has no words for them, and its Settings,
 * Integrations fails on a press it cannot name.
 */
function keptOf(service: Service): KeptService {
  const newer = service.picks.filter((pick) => isNewer(pick.kind));
  return {
    ...service,
    ...(service.project ? { abilities: [], grants: [], clientAbilities: service.abilities } : {}),
    picks: service.picks.filter((pick) => !isNewer(pick.kind)),
    ...(newer.length > 0 ? { everyButtonPicks: newer } : {}),
  };
}

/** Every consent added since a build that reads `picks` with no check of its kinds. */
const NEWER_KINDS: readonly ConsentKind[] = [...EVERY_BUTTON_KINDS, ...OWN_CHOICE_KINDS];
const isNewer = (kind: ConsentKind) => NEWER_KINDS.includes(kind);

/** The presses a file holds, without one for a consent this build has no words for. */
function picksOf(value: unknown): Pick[] {
  return Array.isArray(value)
    ? (value as Pick[]).filter((one) => CONSENT_KINDS.includes(one?.kind))
    : [];
}

function listOf<T extends string>(value: unknown, known: readonly T[]): T[] {
  return Array.isArray(value) ? known.filter((one) => (value as unknown[]).includes(one)) : [];
}

function pressAskOf(value: unknown): { pressAsk?: PressAsk } {
  if (!value || typeof value !== "object") return {};
  const one = value as Record<string, unknown>;
  if (typeof one.card !== "string" || typeof one.action !== "string") return {};
  return {
    pressAsk: {
      kinds: listOf(one.kinds, CONSENT_KINDS),
      n: typeof one.n === "number" && Number.isInteger(one.n) && one.n >= 0 ? one.n : 0,
      card: one.card,
      action: one.action,
      label: typeof one.label === "string" ? one.label : one.action,
      declined: Array.isArray(one.declined)
        ? one.declined
            .filter((entry): entry is string => typeof entry === "string")
            .slice(-DECLINED_KEPT)
        : [],
    },
  };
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
    // A key outlives only the limit it was made for.
    ...(project && typeof one.answerKey === "string" && ANSWER_KEY.test(one.answerKey)
      ? { answerKey: one.answerKey }
      : {}),
    ...(project && typeof one.answerBase === "string" && cleanBase(one.answerBase)
      ? { answerBase: cleanBase(one.answerBase) as string }
      : {}),
    ...(typeof one.connectedAt === "number" ? { connectedAt: one.connectedAt } : {}),
    ...(typeof one.lastUsedAt === "number" ? { lastUsedAt: one.lastUsedAt } : {}),
    ...(typeof one.card === "string" ? { card: one.card } : {}),
    ...(one.everything === true && !project ? { everything: true } : {}),
    ...(one.noAsk === true ? { noAsk: true as const } : {}),
    ...(one.adminForce === true && !project ? { adminForce: true as const } : {}),
    ...(one.adminControls === true && !project ? { adminControls: true as const } : {}),
    ...pressAskOf(one.pressAsk),
    picks: [...picksOf(one.picks), ...picksOf(one.everyButtonPicks)]
      .sort((a, b) => a.at - b.at)
      .slice(-PICKS_KEPT),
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
  /** A service an edit of the file answered for: its connect card has nothing left to ask. */
  onAnswered?: (name: string) => void;
  /** A service whose press card asks for nothing any more: the consents are held, or the program cannot be given them. */
  onPressSettled?: (name: string) => void;
  /**
   * An edit of the file changed what a service holds. It may be called while
   * the store is still being constructed.
   */
  onEdited?: (name: string, before: Held, after: Held) => void;
};

/** One version of the file as the system tells it, so a read costs one look while nothing changed it. */
function versionOfFile(file: string): string | undefined {
  try {
    const { ino, size, mtimeNs } = statSync(file, { bigint: true });
    return `${ino}/${size}/${mtimeNs}`;
  } catch {
    return undefined;
  }
}

export class ConnectorStore {
  private readonly file: string;
  private readonly now: () => number;
  private services: Service[] = [];
  private zoomOff = false;
  private batchOff = false;
  private usageOff = false;
  private accountsOff = false;
  private moveOff = false;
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
    this.seen = versionOfFile(this.file);
    // With no earlier list to fall back on, nothing is connected until the file reads again.
    const kept = this.readFile();
    this.unread = kept === undefined;
    this.services = kept?.services ?? [];
    this.zoomOff = kept?.zoomOff === true;
    this.batchOff = kept?.batchOff === true;
    this.usageOff = kept?.usageOff === true;
    this.accountsOff = kept?.accountsOff === true;
    this.moveOff = kept?.moveOff === true;
    this.settleCards();
    this.settlePress();
    if (!kept) return;
    // With no record, as after an earlier build wrote the file, there is nothing to compare.
    const told = kept.recorded !== undefined && this.tellEdits(kept.recorded);
    if (told || kept.recorded === undefined) this.saveRecord();
  }

  /** The write that follows a read: one that fails must not stop the app's start or a program's call, and the next save records it. */
  private saveRecord(): void {
    try {
      this.save();
    } catch (error) {
      console.warn("[connector] could not record what programs hold", error);
      this.changed();
    }
  }

  /** Reports each service an edit left holding something else, and says whether there was one. */
  private tellEdits(before: Recorded): boolean {
    const after = recordOf(this.services);
    let changed = false;
    for (const name of new Set([...Object.keys(before), ...Object.keys(after)])) {
      const was = before[name] ?? NOTHING;
      const now = after[name] ?? NOTHING;
      if (JSON.stringify(was) === JSON.stringify(now)) continue;
      changed = true;
      this.options.onEdited?.(name, was, now);
    }
    return changed;
  }

  /** Whether a refused press of this service raises a card for the captain; on until they turn it off (docs/connector.md, "Asking when a press is refused"). */
  asking(name: string): boolean {
    return this.find(name)?.noAsk !== true;
  }

  setAsking(name: string, on: boolean): boolean {
    const service = this.find(name);
    if (!service) return false;
    if (on) delete service.noAsk;
    else service.noAsk = true;
    this.save();
    return true;
  }

  /** Whether connected programs may zoom Infinitary's windows; on until the person turns it off (docs/screens.md, "Zoom"). */
  zoomOn(): boolean {
    this.takeEdits();
    return !this.zoomOff;
  }

  setZoomOn(on: boolean): void {
    this.takeEdits();
    if (this.zoomOff !== on) return;
    this.zoomOff = !on;
    this.save();
  }

  /** Whether connected programs may move what screens show; on until the person turns it off (docs/screens.md, "Moving what a screen shows"). */
  moveOn(): boolean {
    this.takeEdits();
    return !this.moveOff;
  }

  setMoveOn(on: boolean): void {
    this.takeEdits();
    if (this.moveOff !== on) return;
    this.moveOff = !on;
    this.save();
  }

  /** Whether connected programs are served read_cards and done_many; on until the person turns it off (docs/connector.md, "Many cards in one call"). */
  batchOn(): boolean {
    this.takeEdits();
    return !this.batchOff;
  }

  setBatchOn(on: boolean): void {
    this.takeEdits();
    if (this.batchOff !== on) return;
    this.batchOff = !on;
    this.save();
  }

  /** Whether the crew and account use read is served; on until the person turns it off (docs/usage-now.md). */
  usageOn(): boolean {
    this.takeEdits();
    return !this.usageOff;
  }

  setUsageOn(on: boolean): void {
    this.takeEdits();
    if (this.usageOff !== on) return;
    this.usageOff = !on;
    this.save();
  }

  /**
   * Whether the `account` command and a connected program's `add_connection` may set up
   * accounts; on until the person turns it off (docs/helper/fork_account-commands.md).
   */
  accountsOn(): boolean {
    this.takeEdits();
    return !this.accountsOff;
  }

  setAccountsOn(on: boolean): void {
    this.takeEdits();
    if (this.accountsOff !== on) return;
    this.accountsOff = !on;
    this.save();
  }

  /**
   * What the file holds, or undefined when it cannot be read whole, as
   * while an edit is being written. The app's next write replaces such a file,
   * so a copy stays beside it for whoever made the edit.
   */
  private readFile():
    | {
        services: Service[];
        zoomOff: boolean;
        batchOff: boolean;
        usageOff: boolean;
        accountsOff: boolean;
        moveOff: boolean;
        recorded: Recorded | undefined;
      }
    | undefined {
    try {
      const kept = JSON.parse(readFileSync(this.file, "utf8")) as Kept;
      if (Array.isArray(kept.services))
        return {
          services: kept.services.flatMap((raw) => serviceOf(raw) ?? []),
          zoomOff: kept.zoomOff === true,
          batchOff: kept.batchOff === true,
          usageOff: kept.usageOff === true,
          accountsOff: kept.accountsOff === true,
          moveOff: kept.moveOff === true,
          recorded: recordedOf(kept.recorded),
        };
    } catch {
      // Not JSON, which is kept like a file that holds no list of services.
    }
    try {
      copyFileSync(this.file, `${this.file}.unreadable`);
    } catch {
      // A file that cannot even be copied must not stop the app's start or a program's call.
    }
    return undefined;
  }

  /** The file did not read at start, so the list holds nothing to compare a mended one with. */
  private unread = false;

  /** The version of the file this store last read or wrote. */
  private seen: string | undefined;

  /**
   * Takes what the captain or their agent wrote into the file since: a
   * service's state, abilities, grants and a new limit, and a service it did
   * not hold.
   * Everything else stays as it is here, so an edit made from an older copy
   * loses no message or tag, a service the copy lacks is kept, and a client
   * keeps its limit. Every reader and every change of the list goes through
   * this first, so no write of the app's replaces an edit it has not read.
   */
  private takeEdits(): void {
    const version = versionOfFile(this.file);
    if (version === undefined || version === this.seen) return;
    this.seen = version;
    const file = this.readFile();
    this.zoomOff = file?.zoomOff ?? this.zoomOff;
    this.batchOff = file?.batchOff ?? this.batchOff;
    this.usageOff = file?.usageOff ?? this.usageOff;
    this.accountsOff = file?.accountsOff ?? this.accountsOff;
    this.moveOff = file?.moveOff ?? this.moveOff;
    // A file mended after an unreadable start is compared with its own record, as `load` does.
    const mended = this.unread && file !== undefined;
    const before = mended ? file.recorded : recordOf(this.services);
    if (mended) this.unread = false;
    for (const edited of file?.services ?? []) {
      const held = this.services.find((one) => one.name === edited.name);
      if (held?.project) continue;
      if (!held) this.services.push(edited);
      else {
        held.state = edited.state;
        held.abilities = edited.abilities;
        held.grants = edited.grants;
        if (edited.everything) held.everything = true;
        else delete held.everything;
        if (edited.noAsk) held.noAsk = true;
        else delete held.noAsk;
        if (edited.adminForce) held.adminForce = true;
        else delete held.adminForce;
        if (edited.adminControls) held.adminControls = true;
        else delete held.adminControls;
        if (edited.project) held.project = edited.project;
      }
    }
    this.settleCards();
    this.settlePress();
    const told = before !== undefined && this.tellEdits(before);
    // Written at once when something is reported, so a quit before the next write does not report it again.
    if (told || before === undefined) this.saveRecord();
    else this.changed();
  }

  /** Ends each press ask that has nothing left to give, and takes its card down. */
  private settlePress(): void {
    for (const service of this.services) {
      const ask = service.pressAsk;
      if (!ask || ask.kinds.length === 0) continue;
      const held =
        this.holdsAll(service) || ask.kinds.every((kind) => service.grants.includes(kind));
      if (service.state === "connected" && !service.project && !held) continue;
      ask.kinds = [];
      this.options.onPressSettled?.(service.name);
    }
  }

  /** Takes down each connect card an edit answered, since every other answer forgets its card as it lands. */
  private settleCards(): void {
    for (const service of this.services) {
      if (service.state === "pending" || service.card === undefined) continue;
      delete service.card;
      this.options.onAnswered?.(service.name);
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
    this.settlePress();
    mkdirSync(dirname(this.file), { recursive: true, mode: 0o700 });
    const temp = `${this.file}.${process.pid}.tmp`;
    writeFileSync(
      temp,
      `${JSON.stringify({
        version: 1,
        services: this.services.map(keptOf),
        ...(this.zoomOff ? { zoomOff: true } : {}),
        ...(this.batchOff ? { batchOff: true } : {}),
        ...(this.usageOff ? { usageOff: true } : {}),
        ...(this.accountsOff ? { accountsOff: true } : {}),
        ...(this.moveOff ? { moveOff: true } : {}),
        recorded: recordOf(this.services),
      } satisfies Kept)}\n`,
      {
        mode: 0o600,
      },
    );
    chmodSync(temp, 0o600);
    // Read before the rename, which keeps it: an edit landing right after would otherwise pass for this write.
    this.seen = versionOfFile(temp);
    renameSync(temp, this.file);
    // The app's own list is in the file now, so a later edit is told against it.
    this.unread = false;
    this.changed();
  }

  private find(name: string): Service | undefined {
    this.takeEdits();
    return this.services.find((one) => one.name === name);
  }

  /**
   * A service as it holds things now: with Allow everything on, a connected
   * service reads as holding every ability and consent, so every reader
   * (tool lists, the gate, Settings) sees one answer. The ticks kept beside it
   * are what it holds again once that is turned off.
   */
  get(name: string): Service | undefined {
    const found = this.find(name);
    return found && this.holdsAll(found)
      ? { ...found, abilities: [...CONNECTOR_ABILITIES], grants: [...CONSENT_KINDS] }
      : found;
  }

  private holdsAll(service: Service): boolean {
    return service.everything === true && service.state === "connected" && !service.project;
  }

  /** Fork: whether a connected, unpaused, unlimited service was given admin force. */
  mayForce(name: string): boolean {
    const found = this.find(name);
    return (
      found?.adminForce === true && found.state === "connected" && !found.paused && !found.project
    );
  }

  /** What the captain ticked for a service, whether or not Allow everything is on. */
  ticked(name: string): { abilities: ConnectorAbility[]; grants: ConsentKind[] } | undefined {
    const found = this.find(name);
    return found && { abilities: found.abilities, grants: found.grants };
  }

  names(): string[] {
    this.takeEdits();
    return this.services.map((one) => one.name);
  }

  /** A service's first call: kept as pending until its connect card is answered. */
  ensure(
    name: string,
    asked: { abilities: ConnectorAbility[]; grants: ConsentKind[] },
  ): { service: Service; created: boolean } {
    const found = this.find(name);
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
    const service = this.find(name);
    if (!service) return;
    service.asked = asked;
    this.save();
  }

  setCard(name: string, card: string | undefined): void {
    const service = this.find(name);
    if (!service) return;
    if (card === undefined) delete service.card;
    else service.card = card;
    this.save();
  }

  /** Connected from now on, with exactly these: the captain's Allow with what they left ticked, or an admin's grant. */
  allow(name: string, abilities: ConnectorAbility[], grants: ConsentKind[]): void {
    const service = this.find(name);
    if (!service) return;
    service.state = "connected";
    service.abilities = abilities;
    service.grants = grants;
    service.connectedAt ??= this.now();
    delete service.card;
    this.save();
  }

  /**
   * The captain's Allow everything: connected from now on and holding every
   * ability and consent, later ones too. A connected service keeps its
   * connection, chats and ticks; a pending one is connected with the ticks it
   * was given.
   */
  allowEverything(
    name: string,
    ticks?: { abilities: ConnectorAbility[]; grants: ConsentKind[] },
  ): boolean {
    const service = this.find(name);
    if (!service || service.project || service.state === "refused") return false;
    if (service.state === "pending") {
      service.abilities = ticks?.abilities ?? service.abilities;
      service.grants = ticks?.grants ?? service.grants;
      service.connectedAt ??= this.now();
      delete service.card;
    }
    service.state = "connected";
    service.everything = true;
    if (service.pressAsk) service.pressAsk.kinds = [];
    this.save();
    return true;
  }

  /** Ends Allow everything, leaving the ticks kept beside it. */
  endEverything(name: string): void {
    const service = this.find(name);
    if (!service?.everything) return;
    delete service.everything;
    this.save();
  }

  /** Adds consents to a connected service, keeping its other ticks and its connection. */
  addGrants(name: string, kinds: readonly ConsentKind[]): boolean {
    const service = this.find(name);
    if (!service || service.state !== "connected" || service.project) return false;
    service.grants = CONSENT_KINDS.filter(
      (one) => service.grants.includes(one) || kinds.includes(one),
    );
    if (service.pressAsk) service.pressAsk.kinds = [];
    this.save();
    return true;
  }

  /** Keeps the press the captain is asked about and answers its ask number, or `declined` when they already said Not now to that same press. */
  askPress(name: string, press: Omit<PressAsk, "declined" | "n">): number | "declined" | undefined {
    const service = this.find(name);
    if (!service || service.state !== "connected" || service.project) return undefined;
    const before = service.pressAsk;
    const declined = before?.declined ?? [];
    if (declined.includes(pressKey(press.card, press.action))) return "declined";
    const same =
      before !== undefined &&
      before.kinds.length > 0 &&
      before.card === press.card &&
      before.action === press.action &&
      before.kinds.join() === press.kinds.join();
    const n = same ? before.n : (before?.n ?? 0) + 1;
    service.pressAsk = { ...press, declined, n };
    this.save();
    return n;
  }

  /** What the press card adds when allowed: the kinds of the latest refusal. */
  pressKinds(name: string): ConsentKind[] {
    return this.find(name)?.pressAsk?.kinds ?? [];
  }

  /** The captain's Not now on the press card: that press never asks again, and nothing else changes. */
  declinePress(name: string): void {
    const service = this.find(name);
    const ask = service?.pressAsk;
    if (!service || !ask) return;
    const key = pressKey(ask.card, ask.action);
    ask.declined = [...ask.declined.filter((one) => one !== key), key].slice(-DECLINED_KEPT);
    ask.kinds = [];
    this.save();
  }

  /** The captain's Not now: the service stays unconnected and its next call is refused. */
  refuse(name: string): void {
    const service = this.find(name);
    if (!service) return;
    service.state = "refused";
    delete service.card;
    this.save();
  }

  pause(name: string, paused: boolean): boolean {
    const service = this.find(name);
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
  tick(
    name: string,
    tick: Exclude<
      ConnectorTick,
      ConnectorGrantChange | { asks: boolean } | { everything: boolean }
    >,
  ): boolean {
    const service = this.find(name);
    if (!service || service.state !== "connected") return false;
    // A tick changed in Settings, which shows every box ticked while Allow everything is on, ends it and
    // applies to the ticks kept beside it, which come back as they were.
    if (this.holdsAll(service)) delete service.everything;
    if ("project" in tick) {
      if (tick.project === null) {
        delete service.project;
        delete service.answerKey;
        delete service.answerBase;
      } else {
        // A link sent for one project must not open another's cards.
        if (service.project !== tick.project) {
          delete service.answerKey;
          delete service.answerBase;
        }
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

  /**
   * A new answer page key for a connected client, ending the one it had: one
   * key per client. Undefined for a service that is not a connected client.
   */
  makeAnswerKey(name: string, base?: string): string | undefined {
    const service = this.find(name);
    if (!service || service.state !== "connected" || !service.project) return undefined;
    // A typed address the check rejects makes no link; none typed keeps the one kept (End link clears it).
    const clean = base === undefined ? undefined : cleanBase(base);
    if (base !== undefined && !clean) return undefined;
    service.answerKey = randomBytes(32).toString("base64url");
    if (clean) service.answerBase = clean;
    this.save();
    return service.answerKey;
  }

  /** The client's answer page key and the public address in front of it, for Copy link. */
  answerKeyOf(name: string): { key: string; base?: string } | undefined {
    const service = this.find(name);
    return service?.answerKey
      ? { key: service.answerKey, ...(service.answerBase ? { base: service.answerBase } : {}) }
      : undefined;
  }

  /** Ends a client's answer page: its address answers nothing from now on. */
  removeAnswerKey(name: string): boolean {
    const service = this.find(name);
    if (!service?.answerKey) return false;
    delete service.answerKey;
    delete service.answerBase;
    this.save();
    return true;
  }

  /** The connected, unpaused client a key opens, matched by digest in constant time against every kept key. */
  byAnswerKey(key: string): string | undefined {
    if (!ANSWER_KEY.test(key)) return undefined;
    const asked = digestOf(key);
    let found: string | undefined;
    for (const service of this.services) {
      if (!service.answerKey || !timingSafeEqual(asked, digestOf(service.answerKey))) continue;
      if (service.state === "connected" && !service.paused && service.project) found = service.name;
    }
    return found;
  }

  /** Whether any client holds a key, so the listener runs only while one could open. */
  hasAnswerKeys(): boolean {
    return this.services.some((one) => one.answerKey !== undefined);
  }

  remove(name: string): boolean {
    this.takeEdits();
    const before = this.services.length;
    this.services = this.services.filter((one) => one.name !== name);
    if (this.services.length === before) return false;
    this.save();
    return true;
  }

  /** A call was made: Settings shows when. Saved at most once a minute, so a busy service writes little. */
  used(name: string): void {
    const service = this.find(name);
    if (!service) return;
    const at = this.now();
    if (service.lastUsedAt !== undefined && at - service.lastUsedAt < 60_000) return;
    service.lastUsedAt = at;
    this.save();
  }

  /** A press the service's grants did not cover, kept for the captain's own click. */
  pick(name: string, pick: Omit<Pick, "at">): void {
    const service = this.find(name);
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
    const service = this.find(name);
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
    const found = this.find(name)?.sessions.find((one) => one.id === session);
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
    const service = this.find(name);
    if (!service?.sessions.some((one) => one.id === session)) return;
    service.sessions = service.sessions.filter((one) => one.id !== session);
    this.save();
  }

  /** The session's launcher listened: it is still there. */
  heardFrom(name: string, session: string): void {
    const found = this.find(name)?.sessions.find((one) => one.id === session);
    if (!found) return;
    const at = this.now();
    const stale = at - found.seenAt >= SESSION_SEEN_WRITE_MS;
    found.seenAt = at;
    if (stale) this.save();
  }

  views(): ConnectorServiceView[] {
    this.takeEdits();
    return this.services.map((raw) => {
      const service = this.get(raw.name) ?? raw;
      return {
        name: service.name,
        state: service.state,
        paused: service.paused,
        abilities: service.abilities,
        grants: service.grants,
        ...(service.project ? { project: service.project } : {}),
        ...(service.answerKey ? { answerLink: true } : {}),
        ...(service.lastUsedAt !== undefined ? { lastUsedAt: service.lastUsedAt } : {}),
        picks: service.picks,
        ...(service.noAsk ? { asks: false as const } : {}),
        ...(this.holdsAll(service) ? { everything: true as const } : {}),
      };
    });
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
    const service = this.find(name);
    return service ? Object.keys(service.channels) : [];
  }

  /** Makes the channel exist, so the push that follow reach it. */
  openChannel(name: string, channel: string): void {
    const service = this.find(name);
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
    const service = this.find(name);
    return service?.channels[channel]?.tags.find((one) => one.tag === tag.toUpperCase());
  }

  tagForCard(name: string, channel: string, card: string): ChatTag | undefined {
    const service = this.find(name);
    return service?.channels[channel]?.tags.find((one) => one.card === card);
  }

  recentTags(name: string, channel: string, count: number): ChatTag[] {
    const service = this.find(name);
    return (service?.channels[channel]?.tags ?? []).slice(-count);
  }

  /** A tag for a new thing on the channel, never one given before. */
  newTag(name: string, channel: string, kind: ChatTagKind, about: Partial<ChatTag> = {}): ChatTag {
    const service = this.find(name);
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
    const service = this.find(name);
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
    const service = this.find(name);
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
