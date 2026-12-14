import { randomUUID } from "node:crypto";
import { ANYTHING_ELSE_ANSWER, CARD_WRITTEN_MAX, type CardAnswer } from "@shared/cardAnswers";
import { CARD_MEDIA_TYPES } from "@shared/cardPictures";
import type { QuestionReading } from "@shared/cardQuestions";
import type { CardAction, PastCard } from "@shared/cards";
import { taskChannels } from "@shared/channels/tasks";
import {
  type ChatTagKind,
  CLIENT_TOOLS,
  CONSENT_KINDS,
  type ConnectorAbility,
  type ConsentKind,
} from "@shared/connector";
import { PRESS_SHOWN_MS } from "@shared/screens";
import { foldForSearch } from "@shared/searchText";
import type { TaskCardRow, TaskView } from "@shared/tasks";
import { cutText } from "@shared/textCut";
import { z } from "zod";
import { asTheConnector } from "../askedFromTheCommand";
import { plainWords } from "../axi/cardWords";
import type { Screens } from "../devices/screens";
import { ConnectorGrantRefused, isWindowOnlyButton } from "./grants";
import type { ChatItem, ChatTag, ConnectorStore } from "./store";
import { askedOf, type GivenAnswer, windowAnswers } from "./windowAnswers";

/**
 * The 23 tools a connected service calls (docs/connector.md, "The tools").
 * Each runs as the captain through the published contract's own requests
 * (`ConnectorHost.dispatch`), marked From the service, and each is in one of
 * six abilities the captain ticked on the connect card.
 */

export type ConnectorHost = {
  /** One request of the published contract, as the captain's command asks it. Bound once the core is up. */
  dispatch: (channel: string, args: unknown[]) => Promise<unknown>;
  /** Drops one note into the inbox, as `infinitary-axi note` does. */
  note: (text: string, source: string) => unknown;
  /** Which card each window and phone shows (docs/screens.md); absent where no screen is kept. */
  screens?: Pick<Screens, "list" | "revision" | "changedAfter" | "front" | "press" | "release">;
  /** Waits `ms` milliseconds; a press waits `PRESS_SHOWN_MS` this way while the screens draw it. */
  wait?: (ms: number) => Promise<void>;
  /** The cards closed most recently, newest first, each as its past card reads; none when the home keeps none. */
  closedCards?: (limit: number) => PastCard[];
  now?: () => number;
};

export class ToolRefused extends Error {}

/**
 * A press that named a card version the card has since left: nothing was
 * pressed, and `now` is the card as it stands, so the program can choose
 * again without another read.
 */
export class ToolConflict extends ToolRefused {
  constructor(
    message: string,
    readonly read: string,
    readonly now: Record<string, unknown>,
  ) {
    super(message);
  }
}

/** One item of an MCP tool result's content (the 2025-06-18 schema's text, image, audio and embedded resource). */
export type McpContent =
  | { type: "text"; text: string }
  | { type: "image" | "audio"; data: string; mimeType: string }
  | {
      type: "resource";
      resource: { uri: string; mimeType: string; blob: string };
    };

/** A tool's answer that is MCP content as it stands, such as a picture a client shows, never JSON text. */
export class ToolContent {
  constructor(readonly content: McpContent[]) {}
}

/**
 * The resources a service reads and subscribes to (docs/connector.md,
 * "Resources"): two fixed ones and two by template, each the same data its
 * tool answers.
 */
export const CONNECTOR_RESOURCES = [
  {
    uri: "infinitary://cards",
    name: "cards",
    title: "Open cards",
    description: "The open cards with their version, as the cards tool lists them.",
    mimeType: "application/json",
  },
  {
    uri: "infinitary://conversation",
    name: "conversation",
    title: "Conversation with the first mate",
    description: "The newest page of the conversation with the first mate.",
    mimeType: "application/json",
  },
] as const;

export const CONNECTOR_RESOURCE_TEMPLATES = [
  {
    uriTemplate: "infinitary://card/{id}",
    name: "card",
    title: "One card",
    description:
      "One card by id with its words, buttons, questions, version and thread; an ended card reads as its past card.",
    mimeType: "application/json",
  },
  {
    uriTemplate: "infinitary://task/{key}",
    name: "task",
    title: "One task",
    description: "One task by key: its goal, state and what it waits on.",
    mimeType: "application/json",
  },
] as const;

const CARD_URI = /^infinitary:\/\/card\/([^/?#]+)$/;
const TASK_URI = /^infinitary:\/\/task\/([^/?#]+)$/;

/** A template's value as the client percent-encoded it, within the tool input's own bound. */
function segmentOf(pattern: RegExp, uri: string, max: number): string | undefined {
  const raw = pattern.exec(uri)?.[1];
  if (raw === undefined) return undefined;
  try {
    const value = decodeURIComponent(raw);
    return value.length > 0 && value.length <= max ? value : undefined;
  } catch {
    return undefined;
  }
}

/** The tool and input that read a resource. */
function resourceTool(uri: string): [name: string, input: Record<string, unknown>] {
  if (uri === "infinitary://cards") return ["cards", {}];
  if (uri === "infinitary://conversation") return ["conversation", {}];
  const card = segmentOf(CARD_URI, uri, 128);
  if (card !== undefined) return ["card", { card, full: true, thread: true }];
  const task = segmentOf(TASK_URI, uri, 64);
  if (task !== undefined) return ["task", { key: task }];
  throw new ToolRefused(
    `${uri} is not a resource of this server; resources/list and resources/templates/list name them`,
  );
}

/** Whether a URI names one of the connector's resources; existence is the read's to say. */
export function isResourceUri(uri: string): boolean {
  return (
    CONNECTOR_RESOURCES.some((one) => one.uri === uri) ||
    segmentOf(CARD_URI, uri, 128) !== undefined ||
    segmentOf(TASK_URI, uri, 64) !== undefined
  );
}

type Card = {
  id: string;
  title: string;
  body: string;
  author?: string;
  taskId?: string;
  offerId?: string;
  lifecycleId?: string;
  status?: string;
  ended?: unknown;
  files?: { id: string; name: string; bytes: number }[];
  actions?: {
    id: string;
    label: string;
    default?: boolean;
    danger?: boolean;
    until?: unknown;
    effect?: { kind: string };
  }[];
};

/** What the program the tools list is for may do, as the captain allowed it. */
type Allowed = { abilities: readonly ConnectorAbility[]; grants: readonly ConsentKind[] };

/** A task as the board, the key index and the closed history answer it. */
type TaskRow = Pick<
  TaskView,
  "id" | "key" | "projectId" | "title" | "goal" | "status" | "activity" | "closedReason"
>;

const WORDS_CUT = 1200;
const ROWS = 40;
/** What `inf:tasks:keys` takes: words it refuses, such as ones longer than a key, name no task. */
const KEYS_REQUEST = taskChannels["inf:tasks:keys"].request;

const noTask = (key: string) => `No task ${key}; tasks searches every task by its key or words`;

/** One task as tasks lists it: its state, and how it closed once it has. */
function taskLine(task: TaskRow): Record<string, unknown> {
  return {
    key: task.key,
    title: task.title,
    status: task.status,
    ...(task.closedReason ? { closed_reason: task.closedReason } : {}),
    ...(task.activity ? { activity: task.activity } : {}),
  };
}
/** The longest a firstmate or screens call waits for something new before it answers, in seconds. */
const CALL_WAIT_SECONDS = 50;
/** How long show_card waits for the screen to say it shows the card, in milliseconds. */
const SHOWN_WAIT_MS = 5_000;
/** How much of a recording or a file one card_media read answers by default, under the door's piece of 1 MiB. */
const MEDIA_PIECE = 1_000_000;

const text = (max = 20_000) => z.string().min(1).max(max);
const answer = z.strictObject({
  name: z.string().min(1).max(128),
  values: z.array(z.string().max(4000)).max(100),
  written: z.string().max(20_000).optional(),
});
/** These caps count characters after the request is parsed, 700,000 together for the pictures and files of one press. The real limit is the door's 1,048,576 bytes on the URL-encoded body (src/core/axi/channel.ts), which escaping can inflate past the caps; a press over it is answered "too long" by the launcher. */
const IMAGES_BYTES = 400_000;
const FILES_CHARS = 300_000;
const file = z.strictObject({ name: z.string().max(120), text: z.string().max(FILES_CHARS) });
const image = z.strictObject({
  mimeType: z.enum(["image/png", "image/jpeg", "image/gif", "image/webp"]),
  data: z.string().min(1).max(IMAGES_BYTES),
  name: z.string().max(120).optional(),
});
const images = z
  .array(image)
  .max(4)
  .refine((all) => all.reduce((sum, one) => sum + one.data.length, 0) <= IMAGES_BYTES, {
    message: `pictures together may be ${IMAGES_BYTES} characters of base64 at most, so the request fits the door`,
  });
const files = z
  .array(file)
  .max(8)
  .refine((all) => all.reduce((sum, one) => sum + one.text.length, 0) <= FILES_CHARS, {
    message: `files together may be ${FILES_CHARS} characters at most, so the request fits the door`,
  });
const channelName = z.string().regex(/^[A-Za-z0-9._:-]{1,64}$/);

type Tool = {
  name: string;
  ability: ConnectorAbility;
  /** Words that depend on what this program was allowed take it; the rest are the same for every program. */
  description: string | ((allowed: Allowed) => string);
  input: z.ZodType;
  /**
   * The input tools/list shows a program that may send less than input reads.
   * input still reads the rest, so a call that sends it anyway is refused by
   * the run with the reason, not by the schema.
   */
  offered?: (allowed: Allowed) => z.ZodType;
  run: (input: never, caller: Caller) => Promise<unknown>;
};

type Caller = { service: string; channelsSeen?: string[] };

/**
 * What a past card shows a client, from an allow-list: its words, buttons,
 * files and how it ended. The thread, model, task title and the crew's
 * own bookkeeping (risk, steps, carried words) are not a client's to read.
 */
function pastForClient(past: PastCard): Record<string, unknown> {
  return {
    id: past.id,
    title: past.title,
    body: past.body,
    actions: past.actions.map((one) => ({ id: one.id, label: one.label })),
    ...(past.files ? { files: past.files } : {}),
    ending: past.ending,
    answers: past.answers,
  };
}

function versionOf(card: Card): string {
  return `${card.offerId ?? ""}/${card.lifecycleId ?? ""}`;
}

function readVersion(raw: string): { offerId?: string; lifecycleId?: string } {
  const at = raw.indexOf("/");
  if (at < 0 || raw.indexOf("/", at + 1) >= 0)
    throw new ToolRefused(`version is the one card or cards printed, not ${raw}`);
  const offerId = raw.slice(0, at);
  const lifecycleId = raw.slice(at + 1);
  return { ...(offerId ? { offerId } : {}), ...(lifecycleId ? { lifecycleId } : {}) };
}

/** A client reads no task id and no author: they say how the crew works, not what it asks (docs/connector.md, "A client of one project"). */
function cardSummary(card: Card, client = false): Record<string, unknown> {
  return {
    id: card.id,
    title: card.title,
    ...(client ? {} : { from: card.author ?? "firstmate" }),
    ...(card.taskId && !client ? { task: card.taskId } : {}),
    version: versionOf(card),
    buttons: (card.actions ?? []).map((one) => one.id),
  };
}

/** The minted names a body points at: plainWords strips them, and card_media reads by them. */
function mediaNamesOf(body: string): { pictures: string[]; recordings: string[] } {
  const names = (pattern: RegExp) => [...new Set([...body.matchAll(pattern)].map((one) => one[0]))];
  return {
    pictures: names(/[A-Za-z0-9_-]{1,64}-[0-9a-f]{32}\.(?:png|jpg|webp)/g),
    recordings: names(/[A-Za-z0-9_-]{1,64}-[0-9a-f]{32}\.(?:mp4|gif|m4a|mp3|wav)/g),
  };
}

function cardDetail(card: Card, full: boolean, client = false): Record<string, unknown> {
  const words = plainWords(card.body);
  const media = mediaNamesOf(card.body);
  return {
    ...cardSummary(card, client),
    words: full ? words : cutText(words, WORDS_CUT),
    ...(media.pictures.length ? { pictures: media.pictures } : {}),
    ...(media.recordings.length ? { demos: media.recordings } : {}),
    ...(card.files?.length
      ? { files: card.files.map((one) => ({ id: one.id, name: one.name, bytes: one.bytes })) }
      : {}),
    actions: buttonsOf(card),
    questions: questionsAskedOf(card),
  };
}

/** A card's buttons as `choose` names them, wherever a service reads the card. */
function buttonsOf(card: Card): Record<string, unknown>[] {
  return (card.actions ?? []).map((one) => ({
    id: one.id,
    label: one.label,
    ...(one.default ? { default: true } : {}),
    ...(one.danger ? { danger: true } : {}),
    ...(one.until ? { not_until: one.until } : {}),
    ...(one.effect ? { effect: one.effect.kind } : {}),
    ...(isWindowOnlyButton(one as Pick<CardAction, "effect">) ? { window_only: true } : {}),
  }));
}

/** A card's questions as `choose` takes their answers (`windowAnswers.ts`). */
function questionsAskedOf(card: Card): Record<string, unknown>[] {
  return askedOf(card.body).map((one) => {
    const recommended = one.options.filter((option) => option.recommended);
    const picked = one.options.filter((option) => option.picked);
    return {
      name: one.name,
      kind: one.kind,
      options: one.options.map((option) => option.value),
      writeIn: one.writeIn,
      ...(one.multiple ? { multiple: true } : {}),
      required: one.required,
      ...(recommended.length ? { recommended: recommended.map((option) => option.value) } : {}),
      ...(picked.length ? { picked: picked.map((option) => option.value) } : {}),
      ...(one.prefilled.length ? { prefilled: one.prefilled } : {}),
    };
  });
}

/** How a closed card ended, from its past card, or undefined for a card the app never closed. */
function endedState(past: PastCard | null): Record<string, unknown> | undefined {
  if (!past) return undefined;
  const { how, label, by } = past.ending;
  return {
    state: "closed",
    ending: { how, ...(label ? { label } : {}), ...(by ? { by } : {}) },
    answers: past.answers,
  };
}

/** Each consent kind in a few words, for the program reading choose's description. */
const CONSENT_GLOSS: Record<ConsentKind, string> = {
  merge: "merge (a Merge)",
  discard: "discard (dropping a change unmerged)",
  request_write: "request_write (a write where a project lives)",
  allows: "allows (a yes a crewmate keeps for its task)",
  validation: "validation (a live validation approval)",
  required_action: "required_action (a step only the captain takes)",
  browser: "browser (taking over a task's browser)",
  integration: "integration (an integration's held call)",
  danger: "danger (a button marked dangerous)",
};

/** Why a program not allowed to answer has no choose, said where it reads a card. */
const NOT_ANSWERING =
  "This program may not press a card's buttons or answer its questions: the captain did not allow it to answer cards, so choose, done and close_card are not served, and only the captain can allow it, in Infinitary's Settings, Integrations.";

/** Why a program not allowed to answer sends a reply's words without answers, said on reply. */
const NOT_ANSWERING_IN_REPLY =
  "This program may not send answers with a reply: giving a card's questions answers is answering cards, which the captain did not allow it, and only the captain can allow it, in Infinitary's Settings, Integrations.";

/** The buttons a program cannot press and why, from the grants the captain gave it. */
function heldBack(allowed: Allowed): string {
  const held = CONSENT_KINDS.filter((kind) => allowed.grants.includes(kind));
  const lacked = CONSENT_KINDS.filter((kind) => !allowed.grants.includes(kind));
  return [
    "Held back from every program, for the captain's own click in Infinitary's window: a button card marks window_only. These are the connect card's own buttons, which set what a program may do; the app's own choices that spend, install, reach or keep a secret, such as a Secrets approval, an account switch or stopping a task; a standing yes; and a button that opens a window screen other than the browser.",
    `A button that needs a consent is pressed only on its grant: this program holds ${held.length > 0 ? held.join(", ") : "none"}${
      lacked.length > 0
        ? `, so a button needing ${lacked.map((kind) => CONSENT_GLOSS[kind]).join(", ")} is refused, nothing runs, and the pick waits in Settings, Integrations for the captain's own click`
        : ""
    }.`,
  ].join(" ");
}

/** A question's options by the numbers a chat picks them with, which are exactly the values a press accepts. */
function numbered(question: QuestionReading): string {
  return question.options.map((option, index) => `${index + 1} ${option.value}`).join(", ");
}

/** What a chat shows for one card: its title, buttons by number and its questions. */
function cardLine(tag: string, card: Card): string {
  const buttons = (card.actions ?? []).map((one, index) => `${index + 1} ${one.label}`).join(" · ");
  const questions = askedOf(card.body)
    .map((one) => `${one.name}${one.options.length > 0 ? `: ${numbered(one)}` : ""}`)
    .join("; ");
  return `${tag} ${card.title}\n${cutText(plainWords(card.body), 600)}${buttons ? `\nButtons: ${buttons}` : ""}${questions ? `\nQuestions: ${questions}` : ""}`;
}

/** One past card as the past list names it: how it ended, and when; a client's row names no task or author, as its open cards do. */
function pastRow(card: PastCard, client = false): Record<string, unknown> {
  const task = client ? undefined : (card.taskKey ?? card.taskId);
  return {
    id: card.id,
    title: card.title,
    ...(client ? {} : { from: card.author }),
    ...(task ? { task } : {}),
    ended: card.ending.how,
    ...(card.ending.label ? { chose: card.ending.label } : {}),
    ...(card.ending.by ? { by: card.ending.by } : {}),
    at: new Date(card.ending.at).toISOString(),
  };
}

const AUDIO_TYPES: readonly string[] = [
  CARD_MEDIA_TYPES.m4a,
  CARD_MEDIA_TYPES.mp3,
  CARD_MEDIA_TYPES.wav,
];

/**
 * A recording's or a file's piece as MCP content: a whole GIF or sound clip
 * as the client shows it, anything else or any part as an embedded resource
 * with a line giving its size and where the next part starts.
 */
function pieceContent(
  uri: string,
  mimeType: string,
  piece: { data: string; offset: number; size: number },
  more: Record<string, unknown> = {},
): ToolContent {
  const length = Buffer.byteLength(piece.data, "base64");
  const whole = piece.offset === 0 && length >= piece.size;
  const next = piece.offset + length;
  const about = {
    ...more,
    size: piece.size,
    offset: piece.offset,
    length,
    ...(next < piece.size ? { next } : {}),
  };
  if (whole && mimeType === CARD_MEDIA_TYPES.gif)
    return new ToolContent([{ type: "image", data: piece.data, mimeType }]);
  if (whole && AUDIO_TYPES.includes(mimeType))
    return new ToolContent([{ type: "audio", data: piece.data, mimeType }]);
  return new ToolContent([
    { type: "resource", resource: { uri, mimeType, blob: piece.data } },
    { type: "text", text: JSON.stringify(about) },
  ]);
}

export class ConnectorTools {
  private readonly now: () => number;
  readonly tools: Tool[];

  constructor(
    private readonly store: ConnectorStore,
    private readonly host: ConnectorHost,
  ) {
    this.now = host.now ?? Date.now;
    this.tools = this.build();
  }

  private wait(ms: number): Promise<void> {
    return this.host.wait ? this.host.wait(ms) : new Promise((resolve) => setTimeout(resolve, ms));
  }

  private screensKept(): NonNullable<ConnectorHost["screens"]> {
    if (!this.host.screens) throw new ToolRefused("This first mate keeps no screens");
    return this.host.screens;
  }

  /**
   * Every screen and the card it shows: the card's title, version, buttons
   * and questions only for a service also allowed to read cards.
   */
  private async screenRows(service: string): Promise<Record<string, unknown>> {
    const screens = this.screensKept();
    const reads = this.store.get(service)?.abilities.includes("read") === true;
    const cards = reads ? await this.cards(service) : [];
    return {
      revision: screens.revision(),
      screens: screens.list().map((one) => {
        const card = one.card ? cards.find((open) => open.id === one.card) : undefined;
        return {
          screen: one.screen,
          on: one.on,
          kind: one.kind,
          visible: one.visible,
          since: new Date(one.since).toISOString(),
          card: card
            ? {
                id: card.id,
                title: card.title,
                version: versionOf(card),
                actions: buttonsOf(card),
                questions: questionsAskedOf(card),
              }
            : one.card,
        };
      }),
      ...(reads
        ? {}
        : {
            note: "Each card is named by its id alone; a service allowed to read cards also gets its title, buttons and questions.",
          }),
    };
  }

  /** The project a client is limited to, or undefined for a service with no limit. */
  private projectOf(service: string): string | undefined {
    return this.store.get(service)?.project;
  }

  /**
   * The ids of the tasks of one project, from the board. A client's open
   * card reads go through this, so a task the board does not list leaves its
   * open cards out rather than in; past cards go through `pastOf`.
   */
  private async tasksIn(project: string): Promise<Set<string>> {
    const board = (await this.host.dispatch("inf:tasks:board", [])) as {
      tasks: { id: string; projectId?: string }[];
    };
    return new Set(board.tasks.filter((one) => one.projectId === project).map((one) => one.id));
  }

  /** The open cards a service reads: every one, or for a client those of its project's tasks. */
  private async cards(service: string): Promise<Card[]> {
    const all = (await this.host.dispatch("inf:cards:list", [])) as Card[];
    const project = this.projectOf(service);
    if (project === undefined) return all;
    const tasks = await this.tasksIn(project);
    return all.filter((one) => one.taskId !== undefined && tasks.has(one.taskId));
  }

  /**
   * A past card a service reads, or null when it is not one of a client's
   * project. Its task is read by the key the past card carries, so a card of
   * a task closed before the board's week is still its project's; a past
   * card whose task record is gone carries no key and is never a client's.
   */
  private async pastOf(id: string, service: string): Promise<PastCard | null> {
    const past = (await this.host.dispatch("inf:cards:past", [id])) as PastCard | null;
    const project = this.projectOf(service);
    if (!past || project === undefined) return past;
    if (past.taskId === undefined || past.taskKey === undefined) return null;
    const task = await this.byKey(past.taskKey);
    return task?.id === past.taskId && task.projectId === project ? past : null;
  }

  /**
   * The cards closed most recently, newest first; for a client, only those
   * `pastOf` keeps. Their tasks come from the key index in one read, so a
   * card whose task closed before the board's week is still its project's.
   */
  private async closedOf(service: string, limit: number): Promise<PastCard[]> {
    const closed = this.host.closedCards?.(limit) ?? [];
    const project = this.projectOf(service);
    if (project === undefined) return closed;
    const keys = [
      ...new Set(
        closed.flatMap((one) =>
          one.taskId !== undefined &&
          one.taskKey !== undefined &&
          KEYS_REQUEST.safeParse([[one.taskKey]]).success
            ? [one.taskKey.toUpperCase()]
            : [],
        ),
      ),
    ];
    if (keys.length === 0) return [];
    const found = (await this.host.dispatch("inf:tasks:keys", [keys])) as TaskRow[];
    const byKey = new Map(found.map((task) => [task.key.toUpperCase(), task]));
    return closed.filter((one) => {
      const task = one.taskKey === undefined ? undefined : byKey.get(one.taskKey.toUpperCase());
      return task !== undefined && task.id === one.taskId && task.projectId === project;
    });
  }

  private async openCard(id: string, service: string): Promise<Card> {
    const card = (await this.cards(service)).find((one) => one.id === id);
    if (!card) throw new ToolRefused(`No open card ${id}; cards lists the open ones`);
    return card;
  }

  /** How a card the app closed ended, or undefined when it never closed it. */
  private async endedOf(id: string, service: string): Promise<Record<string, unknown> | undefined> {
    return endedState(await this.pastOf(id, service));
  }

  /** The card as it stands now: open with its version, or closed with how it ended. */
  private async stateOf(id: string, service: string): Promise<Record<string, unknown>> {
    const open = (await this.cards(service)).find((one) => one.id === id);
    if (open)
      return { state: "open", ...cardDetail(open, false, this.projectOf(service) !== undefined) };
    return (await this.endedOf(id, service)) ?? { state: "closed" };
  }

  /**
   * The open card at the version the program read, or a conflict carrying
   * the card as it is now when it was redrawn or closed since, so nothing is
   * pressed on a card the program did not see.
   */
  private async cardAt(id: string, version: string, service: string): Promise<Card> {
    const open = (await this.cards(service)).find((one) => one.id === id);
    if (!open) {
      const ended = await this.endedOf(id, service);
      if (ended)
        throw new ToolConflict(
          `Card ${id} closed since you read it, so nothing was pressed`,
          version,
          ended,
        );
      throw new ToolRefused(`No open card ${id}; cards lists the open ones`);
    }
    if (versionOf(open) !== version)
      throw new ToolConflict(
        `Card ${open.id} was redrawn since you read it, so nothing was pressed; read the card as it is now and choose again with its version`,
        version,
        { state: "open", ...cardDetail(open, false, this.projectOf(service) !== undefined) },
      );
    return open;
  }

  /** The task with exactly this key, open or closed at any age, from the record's key index. */
  private async byKey(key: string): Promise<TaskRow | undefined> {
    const wanted = key.trim();
    if (!KEYS_REQUEST.safeParse([[wanted]]).success) return undefined;
    const found = (await this.host.dispatch("inf:tasks:keys", [[wanted]])) as TaskRow[];
    return found.find((one) => one.key.toUpperCase() === wanted.toUpperCase());
  }

  private async taskOf(key: string): Promise<TaskRow> {
    const found = await this.byKey(key);
    if (!found) throw new ToolRefused(noTask(key));
    return found;
  }

  /**
   * The task with exactly that key first, open or closed at any age, then
   * the newest tasks whose key, title or goal holds the words: the board's
   * live and recent rows, then the closed history the board no longer lists.
   * Each read alone misses tasks: the history leaves out every row the board
   * lists, and its newest-first cap can cut an older task whose key newer
   * goals name.
   */
  private async findTasks(words: string): Promise<TaskRow[]> {
    const needle = foldForSearch(words.trim());
    if (!needle) return [];
    const [keyed, board, older] = await Promise.all([
      this.byKey(words),
      this.host.dispatch("inf:tasks:board", []) as Promise<{ tasks: TaskRow[] }>,
      this.host.dispatch("inf:tasks:search", [words]) as Promise<TaskRow[]>,
    ]);
    const onBoard = board.tasks.filter((one) =>
      [one.key, one.title, one.goal ?? ""].some((field) => foldForSearch(field).includes(needle)),
    );
    const seen = new Set<string>();
    return [...(keyed ? [keyed] : []), ...onBoard, ...older].filter((one) => {
      if (seen.has(one.id)) return false;
      seen.add(one.id);
      return true;
    });
  }

  /**
   * Every card a task showed, open and past, newest first, as its record
   * lists them. A client lists only a task of its project, and of its cards
   * only those filed under that task: the record also lists the first mate's
   * cards about the task, which belong to no project.
   */
  private async cardsOfTask(key: string, service: string): Promise<Record<string, unknown>[]> {
    const task = await this.taskOf(key);
    const project = this.projectOf(service);
    if (project !== undefined && task.projectId !== project) throw new ToolRefused(noTask(key));
    const detail = (await this.host.dispatch("inf:tasks:detail", [task.id])) as {
      cards: TaskCardRow[];
    };
    let rows = detail.cards;
    if (project !== undefined) {
      const open = new Set((await this.cards(service)).map((one) => one.id));
      const kept: TaskCardRow[] = [];
      for (const row of rows) {
        const filed =
          row.state === "open"
            ? open.has(row.id)
            : (await this.pastOf(row.id, service))?.taskId === task.id;
        if (filed) kept.push(row);
      }
      rows = kept;
    }
    return rows.slice(0, ROWS * 2).map((row) => ({
      id: row.id,
      kind: row.kind,
      title: row.title,
      state: row.state,
      ...(row.ending ? { ending: row.ending } : {}),
      at: new Date(row.at).toISOString(),
    }));
  }

  /**
   * A client reads a picture, demo or file only of a card in its project: a
   * file is named by its card, and a picture or demo is read under the card
   * that lists it, since its minted name says nothing of whose it is.
   */
  private async mediaInScope(
    service: string,
    input: { kind: string; id: string; card?: string },
  ): Promise<void> {
    if (this.projectOf(service) === undefined) return;
    const cardId = input.kind === "file" ? input.id : input.card;
    if (!cardId)
      throw new ToolRefused(
        `${service} is limited to one project, so a picture or demo is read with card naming the card that lists it`,
      );
    const open = (await this.cards(service)).find((one) => one.id === cardId);
    const body = open ? open.body : (await this.pastOf(cardId, service))?.body;
    if (body === undefined) throw new ToolRefused(`No card ${cardId}`);
    if (input.kind === "file") return;
    const listed = mediaNamesOf(body);
    if (![...listed.pictures, ...listed.recordings].includes(input.id))
      throw new ToolRefused(`Card ${cardId} lists no ${input.id}`);
  }

  /** The press itself, with the version the service read, as the window's footer click sends it. */
  async press(
    caller: Caller,
    input: {
      card: string;
      version: string;
      button: string;
      answers?: GivenAnswer[];
      words?: string;
      files?: { name: string; text: string }[];
      images?: { mimeType: string; data: string; name?: string }[];
    },
  ): Promise<Record<string, unknown>> {
    const open = await this.cardAt(input.card, input.version, caller.service);
    const button = open.actions?.find((one) => one.id === input.button);
    if (!button)
      throw new ToolRefused(
        `Card ${open.id} has no button ${input.button}; buttons: ${(open.actions ?? []).map((one) => one.id).join(", ") || "none"}`,
      );
    const read = windowAnswers(open, input.answers ?? [], input.words);
    if ("refusal" in read) throw new ToolRefused(read.refusal);
    const { answers, missing } = read;
    // The window's footer holds its default button until every required question has an answer.
    if (button.default && missing.length > 0)
      throw new ToolRefused(
        `Card ${open.id} waits for an answer to ${missing.join(", ")} before its default button ${button.id}, as the window does; nothing was pressed`,
      );
    const chrome = {
      answers,
      ...(input.files?.length ? { files: input.files } : {}),
      ...(input.images?.length ? { images: input.images } : {}),
    };
    // Every screen that shows the card draws the press first, so the captain
    // sees which button the service pressed before the card leaves
    // (docs/screens.md, "A program's press").
    const screens = this.host.screens;
    const drawn = screens?.press(open.id, button.id) ?? "none";
    if (drawn === "seen") await this.wait(PRESS_SHOWN_MS);
    let result: { refusal?: string; effect?: { target?: string } };
    try {
      result = (await this.host.dispatch("inf:cards:act", [
        open.id,
        button.id,
        "chrome",
        answers.length > 0 || input.files?.length || input.images?.length ? chrome : null,
        { id: `connector-${randomUUID()}`, ...readVersion(input.version) },
      ])) as { refusal?: string; effect?: { target?: string } };
    } finally {
      // After the act's own card push, so a card the press closed is gone
      // before its button would be drawn unpressed.
      if (drawn !== "none") screens?.release(open.id, button.id);
    }
    if (result.refusal) throw new ToolRefused(result.refusal);
    const now = await this.stateOf(open.id, caller.service);
    return {
      card: open.id,
      pressed: button.label,
      ...(result.effect?.target
        ? {
            window: `This button opens ${result.effect.target} in Infinitary's window; open it there.`,
          }
        : {}),
      now: button.until && now.state === "closed" ? { ...now, comes_back: button.until } : now,
    };
  }

  /**
   * The answers a reply carries, as the window's reply sends its reading:
   * every question the card asks, with the program's picks in place of the
   * untouched state and the card's field left out, since the reply's words
   * are what that field holds. Giving a card's questions answers is
   * answering cards, so a program without that ability is refused.
   */
  private replyAnswers(caller: Caller, open: Card, given: GivenAnswer[]): CardAnswer[] {
    if (given.length === 0) return [];
    if (this.store.get(caller.service)?.abilities.includes("answer") !== true)
      throw new ToolRefused(
        `${caller.service} was not allowed to answer cards, so this reply with answers was not sent; words alone go to the card's thread, and only the captain can allow answering cards, in Infinitary's Settings, Integrations`,
      );
    if (given.some((one) => one.name === ANYTHING_ELSE_ANSWER))
      throw new ToolRefused(
        `${ANYTHING_ELSE_ANSWER} is the card's own field, and a reply's words are what that field holds; give them as words`,
      );
    const read = windowAnswers(open, given, undefined);
    if ("refusal" in read) throw new ToolRefused(read.refusal);
    return read.answers;
  }

  private async say(
    words: string,
    hints: { card?: string; task?: string; project?: string; files?: unknown; images?: unknown },
  ): Promise<void> {
    const taskId = hints.task ? (await this.taskOf(hints.task)).id : undefined;
    let projectId: string | undefined;
    if (hints.project) {
      const projects = (await this.host.dispatch("inf:projects:list", [])) as {
        id: string;
        key: string;
      }[];
      projectId = projects.find(
        (one) => one.key.toLowerCase() === hints.project?.toLowerCase(),
      )?.id;
      if (!projectId) throw new ToolRefused(`No project ${hints.project}`);
    }
    await this.host.dispatch("inf:converse", [
      {
        text: words,
        ...(hints.files ? { files: hints.files } : {}),
        ...(hints.images ? { images: hints.images } : {}),
        ...(hints.card ? { visibleCardId: hints.card } : {}),
        ...(taskId ? { taskId } : {}),
        ...(projectId ? { focusedProjectId: projectId } : {}),
      },
    ]);
  }

  /** A card seen for the first time or redrawn since its tag was sent, as one waiting item. */
  async sync(service: string, channel: string): Promise<void> {
    const open = await this.cards(service);
    // One write for the whole pass: each new or redrawn card would otherwise rewrite the file three times.
    this.store.batch(() => {
      this.store.openChannel(service, channel);
      for (const card of open) {
        if (card.status !== undefined && card.status !== "ready") continue;
        const tag = this.store.tagForCard(service, channel, card.id);
        const version = versionOf(card);
        if (tag?.version === version) continue;
        const made = tag ?? this.store.newTag(service, channel, "C", { card: card.id });
        this.store.versionSent(service, channel, made.tag, version);
        this.store.push(service, channel, {
          tag: made.tag,
          kind: "C",
          text: cardLine(made.tag, card),
          card: card.id,
        });
      }
    });
  }

  /** What a pushed first mate reply or crewmate report becomes on every channel of every connected service. */
  heard(payload: unknown): void {
    const event = payload as {
      type?: string;
      text?: string;
      words?: string;
      title?: string;
      taskId?: string;
      summary?: string;
      withdrawn?: boolean;
      problem?: boolean;
    };
    const kind: ChatTagKind | undefined =
      event?.type === "firstmate_reply" && !event.withdrawn
        ? "F"
        : event?.type === "task_report"
          ? "T"
          : undefined;
    if (!kind) return;
    const body =
      kind === "F"
        ? (event.words ?? event.text ?? "")
        : `${event.title ?? "A task"}: ${event.summary ?? "reported"}`;
    if (!body.trim()) return;
    this.store.batch(() => {
      for (const service of this.store.names()) {
        const found = this.store.get(service);
        // Only a connected, unpaused service allowed to talk hears the first mate and the crew.
        if (
          found?.state !== "connected" ||
          found.paused ||
          found.project !== undefined ||
          !found.abilities.includes("talk")
        )
          continue;
        for (const channel of this.store.channelNames(service)) {
          const tag = this.store.newTag(service, channel, kind, {
            ...(event.taskId ? { task: event.taskId } : {}),
          });
          this.store.push(service, channel, {
            tag: tag.tag,
            kind,
            text: `${tag.tag} ${cutText(body, 2000)}`,
            ...(event.taskId ? { task: event.taskId } : {}),
          });
        }
      }
    });
  }

  private async chatSend(
    caller: Caller,
    input: { channel: string; words: string; reply_to?: string },
  ): Promise<Record<string, unknown>> {
    const { service } = caller;
    const { channel } = input;
    this.store.openChannel(service, channel);
    const lead = /^\s*([CFT]\d+)\b[\s:,.-]*/i.exec(input.words);
    const quoted = input.reply_to ? /^\s*([CFT]\d+)\b/i.exec(input.reply_to)?.[1] : undefined;
    const named = (lead?.[1] ?? quoted)?.toUpperCase();
    // The version the sender saw, read before the sync below sends a redrawn card again.
    const seen = named ? this.store.tagOf(service, channel, named)?.version : undefined;
    await this.sync(service, channel);
    const rest = lead ? input.words.slice(lead[0].length).trim() : input.words.trim();
    const tag = named ? this.store.tagOf(service, channel, named) : undefined;
    if (named && !tag)
      throw new ToolRefused(
        `${named} is not a tag this channel was given; recent tags: ${
          this.store
            .recentTags(service, channel, 8)
            .map((one) => one.tag)
            .join(", ") || "none"
        }`,
      );
    if (tag?.kind === "C" && tag.card) return this.chatCard(caller, channel, tag, rest, seen);
    const recent = this.store
      .recentTags(service, channel, 8)
      .map((one) => one.tag)
      .join(", ");
    const lines = [
      `From the chat ${channel}${tag ? ` replying to ${tag.tag}` : ""}${recent ? ` (recent tags: ${recent})` : ""}:`,
      rest || input.words,
    ];
    await this.say(lines.join("\n"), {});
    return { sent: "yes", to: "your first mate", channel };
  }

  private async chatCard(
    caller: Caller,
    channel: string,
    tag: ChatTag,
    rest: string,
    seen: string | undefined,
  ): Promise<Record<string, unknown>> {
    const { service } = caller;
    const open = (await this.cards(service)).find((one) => one.id === tag.card);
    if (!open) throw new ToolRefused(`${tag.tag} is closed; its card is no longer open`);
    if (seen !== versionOf(open)) {
      // The sync above already sent the new version again under the same tag.
      throw new ToolRefused(
        `${tag.tag} was redrawn since it was sent, so nothing was pressed; the new version is waiting in chat_updates under the same tag`,
      );
    }
    const button = /^(\d+)$/.exec(rest);
    const answering = this.store.get(service)?.abilities.includes("answer") === true;
    if ((button || /^\S+\s+\d+(?:\s*,\s*\d+)*$/.test(rest)) && !answering)
      throw new ToolRefused(
        `${service} was not allowed to answer cards, so ${tag.tag} was not pressed or answered; words without a button or question number go to the card's thread`,
      );
    if (button) {
      const chosen = open.actions?.[Number(button[1]) - 1];
      if (!chosen)
        throw new ToolRefused(
          `${tag.tag} has no button ${button[1]}; it has ${open.actions?.length ?? 0}`,
        );
      if (tag.version === undefined)
        throw new ToolRefused(`${tag.tag} is not a card message, so it has no button to press`);
      const answers = tag.answers ?? [];
      const missing = askedOf(open.body).filter(
        (one) => one.required && !answers.some((given) => given.name === one.name),
      );
      if (missing.length > 0 && !chosen.until)
        throw new ToolRefused(
          `${tag.tag} needs an answer first; send "${tag.tag} <question> <option number>" for: ${missing.map((one) => `${one.name} (${numbered(one)})`).join("; ")}`,
        );
      return this.press(caller, {
        card: open.id,
        version: tag.version,
        button: chosen.id,
        answers,
      });
    }
    const question = /^(\S+)\s+(\d+(?:\s*,\s*\d+)*)$/.exec(rest);
    const form = question ? askedOf(open.body).find((one) => one.name === question[1]) : undefined;
    if (question && form) {
      const values = (question?.[2] ?? "")
        .split(",")
        .map((one) => form.options[Number(one.trim()) - 1]?.value)
        .filter((one): one is string => one !== undefined);
      if (values.length === 0)
        throw new ToolRefused(
          `${question[1]} has no option ${question[2]}; options: ${numbered(form)}`,
        );
      this.store.keepAnswer(service, channel, tag.tag, { name: form.name, values });
      return {
        kept: `${form.name} = ${values.join(", ")}`,
        card: open.id,
        next: `send "${tag.tag} <button number>"`,
      };
    }
    if (!rest)
      throw new ToolRefused(
        `${tag.tag} takes a button number, a question and option number, or words`,
      );
    await this.host.dispatch("inf:cards:reply", [open.id, { text: rest }]);
    return { replied: "yes", card: open.id };
  }

  private build(): Tool[] {
    const t = (tool: Tool): Tool => tool;
    const task = text(64);
    const replyInput = z.strictObject({
      card: text(128),
      words: text(),
      answers: z.array(answer).max(100).optional(),
      files: files.optional(),
    });
    return [
      t({
        name: "home",
        ability: "read",
        description: "Open cards, running tasks and what waits, in a few lines.",
        input: z.strictObject({}),
        run: async (_input: never, caller) => {
          const cards = await this.cards(caller.service);
          const board = (await this.host.dispatch("inf:tasks:board", [])) as {
            tasks: { key: string; title: string; status: string }[];
          };
          return {
            open_cards: cards.length,
            cards: cards.slice(0, ROWS).map((one) => cardSummary(one)),
            tasks: board.tasks
              .filter((one) => one.status === "active" || one.status === "open")
              .slice(0, ROWS)
              .map((one) => ({ key: one.key, title: one.title, status: one.status })),
          };
        },
      }),
      t({
        name: "cards",
        ability: "read",
        description:
          "Open cards with their version, or with past the cards closed most recently, newest first, each with how it ended. With task, a task's key, every card that task showed, open and past, newest first, with how each past one ended. Read any of them by its id with card. A program limited to one project reads only its project's cards, and past lists those among the cards closed most recently.",
        input: z.strictObject({
          past: z.boolean().optional(),
          task: task.optional(),
          limit: z
            .number()
            .int()
            .min(1)
            .max(ROWS * 2)
            .optional(),
        }),
        run: async (input: { past?: boolean; task?: string; limit?: number }, caller) => {
          if (input.task)
            return {
              task: input.task,
              cards: await this.cardsOfTask(input.task, caller.service),
            };
          const client = this.projectOf(caller.service) !== undefined;
          if (input.past)
            return {
              past: (await this.closedOf(caller.service, input.limit ?? ROWS)).map((one) =>
                pastRow(one, client),
              ),
            };
          const cards = await this.cards(caller.service);
          return {
            cards: cards.slice(0, input.limit ?? ROWS * 2).map((one) => cardSummary(one, client)),
          };
        },
      }),
      t({
        name: "card",
        ability: "read",
        description: (allowed) =>
          allowed.abilities.includes("answer")
            ? "One card: its words, buttons, questions and version. Read it before choose, which needs its version, a button's id and the questions' names and options; a button marked window_only is the captain's to press in Infinitary's window."
            : `One card: its words, buttons, questions and version. ${NOT_ANSWERING}${
                allowed.abilities.includes("talk")
                  ? " Of the talk tools, reply writes in a card's thread and talk_to_first_mate tells the first mate; neither presses a button."
                  : ""
              }`,
        input: z.strictObject({
          card: text(128),
          full: z.boolean().optional(),
          thread: z.boolean().optional(),
        }),
        run: async (input: { card: string; full?: boolean; thread?: boolean }, caller) => {
          const client = this.projectOf(caller.service) !== undefined;
          const open = (await this.cards(caller.service)).find((one) => one.id === input.card);
          if (!open) {
            const past = await this.pastOf(input.card, caller.service);
            if (!past) throw new ToolRefused(`No card ${input.card}`);
            const media = mediaNamesOf(past.body);
            return {
              past: true,
              card: client ? pastForClient(past) : past,
              ...(media.pictures.length ? { pictures: media.pictures } : {}),
              ...(media.recordings.length ? { demos: media.recordings } : {}),
            };
          }
          return {
            ...cardDetail(open, input.full === true, client),
            ...(input.thread && !client
              ? { thread: await this.host.dispatch("inf:cards:thread", [open.id]) }
              : {}),
          };
        },
      }),
      t({
        name: "card_media",
        ability: "read",
        description:
          "A card's media, read by what the card tool lists: kind picture with a name from pictures as id, answered as an image; media with a name from demos as id, answered as an image, a sound or an embedded resource; file with the card's id as id and a file's id from files as name, answered as an embedded resource. A part that does not reach the end also says the next offset. The pictures a window attaches to a choice are not served here. A program limited to one project also names the card the picture or demo is listed under as card.",
        input: z.strictObject({
          kind: z.enum(["picture", "media", "file"]),
          id: text(256),
          name: text(128).optional(),
          card: text(128).optional(),
          offset: z.number().int().nonnegative().optional(),
          length: z.number().int().nonnegative().optional(),
        }),
        run: async (
          input: {
            kind: string;
            id: string;
            name?: string;
            card?: string;
            offset?: number;
            length?: number;
          },
          caller,
        ) => {
          await this.mediaInScope(caller.service, input);
          if (input.kind === "picture") {
            const picture = (await this.host.dispatch("inf:cards:picture", [input.id])) as {
              contentType: string;
              data: string;
            };
            return new ToolContent([
              { type: "image", data: picture.data, mimeType: picture.contentType },
            ]);
          }
          if (input.kind === "media") {
            const piece = (await this.host.dispatch("inf:cards:media", [
              input.id,
              input.offset ?? 0,
              input.length ?? MEDIA_PIECE,
            ])) as { contentType: string; size: number; data: string };
            return pieceContent(
              `infinitary://media/${encodeURIComponent(input.id)}`,
              piece.contentType,
              {
                data: piece.data,
                offset: input.offset ?? 0,
                size: piece.size,
              },
            );
          }
          if (!input.name)
            throw new ToolRefused("A file is read by its card id as id and its name as name");
          const piece = (await this.host.dispatch("inf:cards:file", [
            input.id,
            input.name,
            input.offset ?? 0,
          ])) as { name: string; bytes: number; sha256: string; offset: number; data: string };
          return pieceContent(
            `infinitary://card/${encodeURIComponent(input.id)}/file/${encodeURIComponent(input.name)}`,
            "application/octet-stream",
            { data: piece.data, offset: piece.offset, size: piece.bytes },
            { name: piece.name, sha256: piece.sha256 },
          );
        },
      }),
      t({
        name: "conversation",
        ability: "read",
        description: "A page of the conversation with the first mate, newest first.",
        input: z.strictObject({ limit: z.number().int().min(1).max(50).optional() }),
        run: async (input: { limit?: number }) =>
          this.host.dispatch("inf:conversation:thread", [
            input.limit ? { limit: input.limit } : {},
          ]),
      }),
      t({
        name: "tasks",
        ability: "read",
        description:
          "The task board: live work and work closed this week. With search, the task with exactly that key comes first, open, closed at any age or dropped; then the newest tasks whose key, title or goal holds the words, so narrower words reach older ones.",
        input: z.strictObject({ search: text(200).optional() }),
        run: async (input: { search?: string }) => {
          const rows = input.search
            ? await this.findTasks(input.search)
            : ((await this.host.dispatch("inf:tasks:board", [])) as { tasks: TaskRow[] }).tasks;
          return { tasks: rows.slice(0, ROWS * 2).map(taskLine) };
        },
      }),
      t({
        name: "task",
        ability: "read",
        description:
          "One task by key, open or closed at any age: its goal, state, what it waits on, how it closed and the cards it showed.",
        input: z.strictObject({ key: task }),
        run: async (input: { key: string }) =>
          this.host.dispatch("inf:tasks:detail", [(await this.taskOf(input.key)).id]),
      }),
      t({
        name: "activity",
        ability: "read",
        description: "A crewmate's recent lines for one task.",
        input: z.strictObject({ key: task }),
        run: async (input: { key: string }) =>
          this.host.dispatch("inf:tasks:crewmate", [(await this.taskOf(input.key)).id]),
      }),
      t({
        name: "knowledge",
        ability: "read",
        description: "What the captain's saved knowledge says about a word.",
        input: z.strictObject({ query: text(200).optional(), entry: text(128).optional() }),
        run: async (input: { query?: string; entry?: string }) => {
          if (input.entry) return this.host.dispatch("inf:knowledge:entry", [{ id: input.entry }]);
          const listing = (await this.host.dispatch("inf:knowledge:collections", [])) as {
            collections?: { scope: string }[];
          };
          const rows: unknown[] = [];
          for (const one of listing.collections ?? []) {
            const found = (await this.host.dispatch("inf:knowledge:concepts", [
              { scope: one.scope, ...(input.query ? { query: input.query } : {}) },
            ])) as { rows?: unknown[] };
            rows.push(...(found.rows ?? []).slice(0, ROWS));
          }
          return { concepts: rows.slice(0, ROWS * 2) };
        },
      }),
      t({
        name: "choose",
        ability: "answer",
        description: (allowed) =>
          [
            `Press a button on a card as the window's footer click does: name the version card gave, answer questions by name with the option values card lists, one value unless card marks the question multiple (written, up to ${CARD_WRITTEN_MAX} characters, for a Something else row), and add the card's field as words, files and pictures.`,
            "A question you leave out sends what the window sends untouched: what it arrives picked or prefilled with, or the Default of an optional question with a recommended option. The default button waits until every required question has an answer; another button sends what there is. Not until is a button like any other.",
            "Answers with now, the card as it stands after the press: open with its new version, or closed with how it ended and the answers recorded. A card redrawn or closed since you read it is not pressed; the answer is a version conflict carrying the card as it is now.",
            heldBack(allowed),
          ].join(" "),
        input: z.strictObject({
          card: text(128),
          version: text(256),
          button: text(128),
          answers: z.array(answer).max(100).optional(),
          words: z.string().max(20_000).optional(),
          files: files.optional(),
          images: images.optional(),
        }),
        run: (input: Parameters<ConnectorTools["press"]>[1], caller) => this.press(caller, input),
      }),
      t({
        name: "done",
        ability: "answer",
        description: "Got it or Done on a note, with the card's field as words.",
        input: z.strictObject({
          card: text(128),
          version: text(256),
          words: z.string().max(20_000).optional(),
          files: files.optional(),
          images: images.optional(),
        }),
        run: async (
          input: {
            card: string;
            version: string;
            words?: string;
            files?: { name: string; text: string }[];
            images?: { mimeType: string; data: string; name?: string }[];
          },
          caller,
        ) => {
          const open = await this.cardAt(input.card, input.version, caller.service);
          const answers = input.words
            ? [{ name: "anything_else", values: [], changed: true, written: input.words }]
            : [];
          // The note's own button carries the field's files and pictures as a choice does.
          const chrome =
            answers.length > 0 || input.files?.length || input.images?.length
              ? {
                  answers,
                  ...(input.files?.length ? { files: input.files } : {}),
                  ...(input.images?.length ? { images: input.images } : {}),
                }
              : undefined;
          await this.host.dispatch("inf:cards:note-done", [
            open.id,
            { id: `connector-${randomUUID()}`, ...readVersion(input.version) },
            ...(chrome ? [chrome] : []),
          ]);
          return { card: open.id, done: "yes", now: await this.stateOf(open.id, caller.service) };
        },
      }),
      t({
        name: "close_card",
        ability: "answer",
        description: "Close a card its author ended. A live note takes done instead.",
        input: z.strictObject({ card: text(128) }),
        run: async (input: { card: string }, caller) => {
          const open = await this.openCard(input.card, caller.service);
          // The window's minus on a live card puts it aside without telling its author, which
          // no grant covers; only an ended card closes this way.
          if (!open.ended)
            throw new ToolRefused(
              `${input.card} is still live; close_card closes only a card its author ended. Use done on a note, or choose a button`,
            );
          await this.host.dispatch("inf:cards:close", [input.card]);
          return { card: input.card, closed: "yes" };
        },
      }),
      t({
        name: "talk_to_first_mate",
        ability: "talk",
        description:
          "Say something to the first mate and wait up to 50 seconds for its reply line and any new card. card names a card your words are about, so the first mate reads them beside it; it presses no button and answers no question there.",
        input: z.strictObject({
          words: text(),
          card: text(128).optional(),
          task: task.optional(),
          project: text(64).optional(),
          files: files.optional(),
          wait_seconds: z.number().int().min(0).max(CALL_WAIT_SECONDS).optional(),
        }),
        run: async (
          input: {
            words: string;
            card?: string;
            task?: string;
            project?: string;
            files?: unknown;
            wait_seconds?: number;
          },
          caller,
        ) => {
          const before = new Map(
            (await this.cards(caller.service)).map((one) => [one.id, one.offerId]),
          );
          type Turn = {
            you: string;
            words?: string;
            askId?: string;
            reply: { text: string; words?: string; problem?: boolean } | null;
          } | null;
          const lastTurn = async () =>
            (await this.host.dispatch("inf:conversation:last-turn", [])) as Turn;
          // inf:converse answers only ok, so the message's id is the newest round's askId once the
          // round carrying these words appears; the round before this send is the one to tell apart.
          const prior = (await lastTurn())?.askId;
          await this.say(input.words, input);
          const seconds = input.wait_seconds ?? CALL_WAIT_SECONDS;
          const deadline = this.now() + seconds * 1000;
          // With files, `you` holds the words plus an [attached ...] line; `words` is what was typed.
          const mine = (turn: Turn) =>
            turn !== null &&
            turn.askId !== undefined &&
            turn.askId !== prior &&
            (turn.words ?? turn.you).trim() === input.words.trim();
          let last: Turn = null;
          for (;;) {
            last = await lastTurn();
            if ((mine(last) && last?.reply) || this.now() >= deadline) break;
            await new Promise((resolve) => setTimeout(resolve, 500));
          }
          const reply = mine(last) ? (last?.reply ?? null) : null;
          const messageId = mine(last) ? last?.askId : undefined;
          const shown = (await this.cards(caller.service)).filter(
            (one) => one.author === "firstmate" && before.get(one.id) !== one.offerId,
          );
          return {
            sent: "yes",
            ...(messageId ? { message: messageId } : {}),
            reply: reply ? (reply.words ?? reply.text) : `none yet after ${seconds} s`,
            ...(reply?.problem ? { problem: true } : {}),
            cards: shown.map((one) => cardSummary(one)),
          };
        },
      }),
      t({
        name: "reply",
        ability: "talk",
        description: (allowed) =>
          allowed.abilities.includes("answer")
            ? `Write in a card's thread, with files; it presses no button and the card stays open. answers sends your picks for the card's questions beside the words, as the captain's reply from the window does: question names and the option values card lists, one value unless card marks the question multiple, written (up to ${CARD_WRITTEN_MAX} characters) for a Something else row, and a question you leave out goes as the window sends it untouched. The card's author reads them as context for your words, not as a choice.`
            : `Write in a card's thread, with files; it presses no button. ${NOT_ANSWERING_IN_REPLY}`,
        input: replyInput,
        offered: (allowed) =>
          allowed.abilities.includes("answer") ? replyInput : replyInput.omit({ answers: true }),
        run: async (
          input: { card: string; words: string; answers?: GivenAnswer[]; files?: unknown },
          caller,
        ) => {
          const open = await this.openCard(input.card, caller.service);
          const answers = this.replyAnswers(caller, open, input.answers ?? []);
          await this.host.dispatch("inf:cards:reply", [
            input.card,
            {
              text: input.words,
              ...(input.files ? { files: input.files } : {}),
              ...(answers.length > 0 ? { answers } : {}),
            },
          ]);
          return { card: input.card, replied: "yes" };
        },
      }),
      t({
        name: "take_back",
        ability: "talk",
        description:
          "Take back a message the first mate has not picked up yet, by the message id talk_to_first_mate gave.",
        input: z.strictObject({ message: text(128) }),
        run: async (input: { message: string }) =>
          this.host.dispatch("inf:conversation:take-back", [{ askId: input.message }]),
      }),
      t({
        name: "steer_task",
        ability: "talk",
        description: "Send words to a running crewmate.",
        input: z.strictObject({ key: task, words: text() }),
        run: async (input: { key: string; words: string }) => {
          const sent = (await this.host.dispatch("inf:task:steer", [
            (await this.taskOf(input.key)).id,
            input.words,
          ])) as { ok: boolean; text?: string };
          if (!sent.ok) throw new ToolRefused(sent.text ?? "Refused.");
          return { task: input.key, steered: "yes" };
        },
      }),
      t({
        name: "interrupt_task",
        ability: "talk",
        description: "Interrupt a crewmate's current turn.",
        input: z.strictObject({ key: task }),
        run: async (input: { key: string }) => {
          const sent = (await this.host.dispatch("inf:task:interrupt", [
            (await this.taskOf(input.key)).id,
          ])) as { ok: boolean; text?: string };
          if (!sent.ok) throw new ToolRefused(sent.text ?? "Refused.");
          return { task: input.key, interrupted: "yes" };
        },
      }),
      t({
        name: "chat_send",
        ability: "talk",
        description: (allowed) =>
          `A line from a chat channel: a tag with a button number presses it and a tag with a question and option number answers it${
            allowed.abilities.includes("answer")
              ? ""
              : ", which this program may not do since the captain did not allow it to answer cards"
          }; a tag with words writes in that card's thread, and words with no tag go to the first mate.`,
        input: z.strictObject({
          channel: channelName,
          words: text(),
          reply_to: z.string().max(2000).optional(),
        }),
        run: (input: { channel: string; words: string; reply_to?: string }, caller) =>
          this.chatSend(caller, input),
      }),
      t({
        name: "chat_updates",
        ability: "talk",
        description:
          "What waits for a channel after a cursor: tagged cards, first mate replies and task reports, in order, each once, kept across restarts.",
        input: z.strictObject({
          channel: channelName,
          after: z.number().int().nonnegative().optional(),
          limit: z.number().int().min(1).max(100).optional(),
        }),
        run: async (input: { channel: string; after?: number; limit?: number }, caller) => {
          await this.sync(caller.service, input.channel);
          const { items, cursor, more } = this.store.updates(
            caller.service,
            input.channel,
            input.after ?? 0,
            input.limit ?? 50,
          );
          return {
            cursor,
            more,
            items: items.map((one: ChatItem) => ({ seq: one.seq, tag: one.tag, text: one.text })),
          };
        },
      }),
      t({
        name: "task_button",
        ability: "run",
        description:
          "Start, stop, continue, queue, unqueue or drop a task. Stop and drop end started work and need the danger grant.",
        input: z.strictObject({
          key: task,
          button: z.enum(["start", "stop", "continue", "queue", "unqueue", "drop"]),
        }),
        run: async (input: { key: string; button: string }, caller) => {
          const ops = {
            start: "start-task",
            stop: "stop-task",
            continue: "continue-task",
            drop: "drop-task",
            queue: "queue-task",
            unqueue: "unqueue-task",
          } as const;
          if (
            (input.button === "drop" || input.button === "stop") &&
            !this.store.get(caller.service)?.grants.includes("danger")
          )
            throw new ConnectorGrantRefused(
              caller.service,
              "danger",
              input.key,
              input.button,
              input.button === "stop" ? "Stop task" : "Drop task",
            );
          const id = (await this.taskOf(input.key)).id;
          const detail = (await this.host.dispatch("inf:tasks:detail", [id])) as { status: string };
          if (
            (input.button === "stop" && detail.status !== "active") ||
            (input.button === "start" && detail.status === "active")
          )
            return { task: input.key, [input.button]: "already" };
          const done = (await this.host.dispatch("inf:task:run", [
            id,
            ops[input.button as keyof typeof ops],
            null,
          ])) as { ok: boolean; text?: string };
          if (!done.ok) throw new ToolRefused(done.text ?? "Refused.");
          return { task: input.key, [input.button]: "yes" };
        },
      }),
      t({
        name: "screens",
        ability: "screens",
        description:
          "Each window and phone that shows the cards: the card it shows in front, whether the screen is on view, and the computer or phone it is on. Name the revision it answered as after, with wait_seconds, to wait for the next change.",
        input: z.strictObject({
          after: z.number().int().nonnegative().optional(),
          wait_seconds: z.number().int().min(0).max(CALL_WAIT_SECONDS).optional(),
        }),
        run: async (input: { after?: number; wait_seconds?: number }, caller) => {
          if (input.after !== undefined && input.wait_seconds)
            await this.screensKept().changedAfter(input.after, input.wait_seconds * 1000);
          return this.screenRows(caller.service);
        },
      }),
      t({
        name: "show_card",
        ability: "screens",
        description:
          "Brings an open card to the front of one screen that screens lists, and answers once that screen says it shows it.",
        input: z.strictObject({ screen: text(64), card: text(256) }),
        run: async (input: { screen: string; card: string }, caller) => {
          const screens = this.screensKept();
          const target = () => screens.list().find((one) => one.screen === input.screen);
          if (!target())
            throw new ToolRefused(`No screen ${input.screen}; screens lists the screens up now`);
          await this.openCard(input.card, caller.service);
          if (target()?.card === input.card)
            return { screen: input.screen, card: input.card, shown: "already" };
          screens.front(input.screen, input.card);
          // A real clock, not the service's own (`ConnectorHost.now`): the wait is for the screen.
          const until = Date.now() + SHOWN_WAIT_MS;
          while (target()?.card !== input.card && Date.now() < until)
            await screens.changedAfter(screens.revision(), until - Date.now());
          return target()?.card === input.card
            ? { screen: input.screen, card: input.card, shown: "yes" }
            : {
                screen: input.screen,
                card: input.card,
                shown: "not yet",
                note: "The screen was asked but has not said it shows the card; screens says what it shows now.",
              };
        },
      }),
      t({
        name: "note",
        ability: "notes",
        description: "Drop a note in the inbox for the first mate to find.",
        input: z.strictObject({ text: text(8000) }),
        run: async (input: { text: string }, caller) => this.host.note(input.text, caller.service),
      }),
    ];
  }

  /** A tool's description for one program, from what the captain allowed it. */
  describe(tool: Tool, allowed: Allowed): string {
    return typeof tool.description === "string" ? tool.description : tool.description(allowed);
  }

  inputOf(tool: Tool, allowed: Allowed): z.ZodType {
    return tool.offered ? tool.offered(allowed) : tool.input;
  }

  /**
   * One resource's data, which is what its tool answers (docs/connector.md,
   * "Resources"): a card reads in full with its thread, so a thread answer
   * changes it too. A service's read is its tool call; without one it is the
   * core's own read of what a subscribed resource shows now.
   */
  async readResource(uri: string, service?: string): Promise<unknown> {
    const [name, input] = resourceTool(uri);
    if (service !== undefined) return this.call(service, name, input);
    const tool = this.tools.find((one) => one.name === name);
    if (!tool) throw new Error(`No tool ${name}`);
    return tool.run(input as never, { service: "" });
  }

  /** One tool call, as the captain's request from this service. */
  async call(service: string, name: string, raw: unknown): Promise<unknown> {
    const tool = this.tools.find((one) => one.name === name);
    if (!tool) throw new ToolRefused(`${name} is not a tool of this connector`);
    const found = this.store.get(service);
    if (!found || found.state !== "connected") throw new ToolRefused(`${service} is not connected`);
    if (found.paused) throw new ToolRefused(`${service} is paused in Settings, Integrations`);
    if (!found.abilities.includes(tool.ability))
      throw new ToolRefused(
        `${service} was not allowed to ${tool.ability}; ${name} is in that ability`,
      );
    if (found.project !== undefined && !(CLIENT_TOOLS as readonly string[]).includes(name))
      throw new ToolRefused(
        `${service} is limited to one project, so only ${CLIENT_TOOLS.join(", ")} are served to it`,
      );
    const parsed = tool.input.safeParse(raw ?? {});
    if (!parsed.success)
      throw new ToolRefused(
        `${name}: ${parsed.error.issues.map((issue) => `${issue.path.join(".") || "input"} ${issue.message}`).join("; ")}`,
      );
    this.store.used(service);
    const holds = (kind: string) =>
      this.store.get(service)?.project === undefined &&
      this.store.get(service)?.grants.includes(kind as never) === true;
    try {
      return await asTheConnector(
        service,
        holds,
        () => tool.run(parsed.data as never, { service }),
        found.project,
      );
    } catch (error) {
      if (error instanceof ConnectorGrantRefused)
        this.store.pick(service, {
          card: error.card,
          action: error.action,
          label: error.label,
          kind: error.kind,
        });
      throw error;
    }
  }
}
