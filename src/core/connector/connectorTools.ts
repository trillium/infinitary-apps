import { randomUUID } from "node:crypto";
import { CARD_MEDIA_TYPES } from "@shared/cardPictures";
import type { PastCard } from "@shared/cards";
import type { ChatTagKind, ConnectorAbility } from "@shared/connector";
import { cutText } from "@shared/textCut";
import { z } from "zod";
import { asTheConnector } from "../askedFromTheCommand";
import { plainWords, questionFormsOf } from "../axi/cardWords";
import { ConnectorGrantRefused } from "./grants";
import type { ChatItem, ChatTag, ConnectorStore } from "./store";

/**
 * The 21 tools a connected service calls (docs/connector.md, "The tools").
 * Each runs as the captain through the published contract's own requests
 * (`ConnectorHost.dispatch`), marked From the service, and each is in one of
 * five abilities the captain ticked on the connect card.
 */

export type ConnectorHost = {
  /** One request of the published contract, as the captain's command asks it. Bound once the core is up. */
  dispatch: (channel: string, args: unknown[]) => Promise<unknown>;
  /** Drops one note into the inbox, as `infinitary-axi note` does. */
  note: (text: string, source: string) => unknown;
  /** The cards closed most recently, newest first, each as its past card reads; none when the home keeps none. */
  closedCards?: (limit: number) => PastCard[];
  now?: () => number;
};

export class ToolRefused extends Error {}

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

const WORDS_CUT = 1200;
const ROWS = 40;
/** How much of a recording or a file one card_media read answers by default, under the door's piece of 1 MiB. */
const MEDIA_PIECE = 1_000_000;
const FIRSTMATE_WAIT_SECONDS = 50;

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
  description: string;
  input: z.ZodType;
  run: (input: never, caller: Caller) => Promise<unknown>;
};

type Caller = { service: string; channelsSeen?: string[] };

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

function cardSummary(card: Card): Record<string, unknown> {
  return {
    id: card.id,
    title: card.title,
    from: card.author ?? "firstmate",
    ...(card.taskId ? { task: card.taskId } : {}),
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

function cardDetail(card: Card, full: boolean): Record<string, unknown> {
  const words = plainWords(card.body);
  const media = mediaNamesOf(card.body);
  return {
    ...cardSummary(card),
    words: full ? words : cutText(words, WORDS_CUT),
    ...(media.pictures.length ? { pictures: media.pictures } : {}),
    ...(media.recordings.length ? { demos: media.recordings } : {}),
    ...(card.files?.length
      ? { files: card.files.map((one) => ({ id: one.id, name: one.name, bytes: one.bytes })) }
      : {}),
    actions: (card.actions ?? []).map((one) => ({
      id: one.id,
      label: one.label,
      ...(one.default ? { default: true } : {}),
      ...(one.danger ? { danger: true } : {}),
      ...(one.until ? { not_until: one.until } : {}),
      ...(one.effect ? { effect: one.effect.kind } : {}),
    })),
    questions: questionFormsOf(card.body),
  };
}

/** What a chat shows for one card: its title, buttons by number and its questions. */
function cardLine(tag: string, card: Card): string {
  const buttons = (card.actions ?? []).map((one, index) => `${index + 1} ${one.label}`).join(" · ");
  const questions = questionFormsOf(card.body)
    .map(
      (one) =>
        `${one.name}${one.options.length > 0 ? `: ${one.options.map((option, index) => `${index + 1} ${option}`).join(", ")}` : ""}`,
    )
    .join("; ");
  return `${tag} ${card.title}\n${cutText(plainWords(card.body), 600)}${buttons ? `\nButtons: ${buttons}` : ""}${questions ? `\nQuestions: ${questions}` : ""}`;
}

/** One past card as the past list names it: how it ended, and when. */
function pastRow(card: PastCard): Record<string, unknown> {
  const task = card.taskKey ?? card.taskId;
  return {
    id: card.id,
    title: card.title,
    from: card.author,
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

  private async cards(): Promise<Card[]> {
    return (await this.host.dispatch("inf:cards:list", [])) as Card[];
  }

  private async openCard(id: string): Promise<Card> {
    const card = (await this.cards()).find((one) => one.id === id);
    if (!card) throw new ToolRefused(`No open card ${id}; cards lists the open ones`);
    return card;
  }

  private async taskId(key: string): Promise<string> {
    const board = (await this.host.dispatch("inf:tasks:board", [])) as {
      tasks: { id: string; key: string }[];
    };
    const found = board.tasks.find((one) => one.key.toLowerCase() === key.toLowerCase());
    if (found) return found.id;
    const searched = (await this.host.dispatch("inf:tasks:search", [key])) as {
      id: string;
      key: string;
    }[];
    const hit = searched.find((one) => one.key.toLowerCase() === key.toLowerCase());
    if (!hit) throw new ToolRefused(`No task ${key}; tasks lists them`);
    return hit.id;
  }

  /** The press itself, with the version the service read, as the window's footer click sends it. */
  async press(
    caller: Caller,
    input: {
      card: string;
      version: string;
      button: string;
      answers?: { name: string; values: string[]; written?: string }[];
      words?: string;
      files?: { name: string; text: string }[];
      images?: { mimeType: string; data: string; name?: string }[];
    },
  ): Promise<Record<string, unknown>> {
    const open = await this.openCard(input.card);
    if (versionOf(open) !== input.version)
      throw new ToolRefused(
        `Card ${open.id} was redrawn since you read it; read it again with card ${open.id}`,
      );
    const button = open.actions?.find((one) => one.id === input.button);
    if (!button)
      throw new ToolRefused(
        `Card ${open.id} has no button ${input.button}; buttons: ${(open.actions ?? []).map((one) => one.id).join(", ") || "none"}`,
      );
    const names = new Set(questionFormsOf(open.body).map((one) => one.name));
    const answers = (input.answers ?? []).map((one) => {
      if (!names.has(one.name) && one.name !== "anything_else")
        throw new ToolRefused(
          `Card ${open.id} asks no question ${one.name}; questions: ${[...names].join(", ") || "none"}`,
        );
      return {
        name: one.name,
        values: one.values,
        changed: true,
        ...(one.written ? { written: one.written } : {}),
      };
    });
    if (input.words)
      answers.push({ name: "anything_else", values: [], changed: true, written: input.words });
    const chrome = {
      answers,
      ...(input.files?.length ? { files: input.files } : {}),
      ...(input.images?.length ? { images: input.images } : {}),
    };
    const result = (await this.host.dispatch("inf:cards:act", [
      open.id,
      button.id,
      "chrome",
      answers.length > 0 || input.files?.length || input.images?.length ? chrome : null,
      { id: `connector-${randomUUID()}`, ...readVersion(input.version) },
    ])) as { refusal?: string; effect?: { target?: string } };
    if (result.refusal) throw new ToolRefused(result.refusal);
    return {
      card: open.id,
      pressed: button.label,
      ...(result.effect?.target
        ? {
            window: `This button opens ${result.effect.target} in Infinitary's window; open it there.`,
          }
        : {}),
    };
  }

  private async say(
    words: string,
    hints: { card?: string; task?: string; project?: string; files?: unknown; images?: unknown },
  ): Promise<void> {
    const taskId = hints.task ? await this.taskId(hints.task) : undefined;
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
    const open = await this.cards();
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
        if (found?.state !== "connected" || found.paused || !found.abilities.includes("talk"))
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
    const open = (await this.cards()).find((one) => one.id === tag.card);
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
      const missing = questionFormsOf(open.body).filter(
        (one) => one.required && !answers.some((given) => given.name === one.name),
      );
      if (missing.length > 0 && !chosen.until)
        throw new ToolRefused(
          `${tag.tag} needs an answer first; send "${tag.tag} <question> <option number>" for: ${missing.map((one) => `${one.name} (${one.options.map((option, index) => `${index + 1} ${option}`).join(", ")})`).join("; ")}`,
        );
      return this.press(caller, {
        card: open.id,
        version: tag.version,
        button: chosen.id,
        answers,
      });
    }
    const question = /^(\S+)\s+(\d+(?:\s*,\s*\d+)*)$/.exec(rest);
    const form = question
      ? questionFormsOf(open.body).find((one) => one.name === question[1])
      : undefined;
    if (question && form) {
      const values = (question?.[2] ?? "")
        .split(",")
        .map((one) => form.options[Number(one.trim()) - 1])
        .filter((one): one is string => one !== undefined);
      if (values.length === 0)
        throw new ToolRefused(
          `${question[1]} has no option ${question[2]}; options: ${form.options.map((one, index) => `${index + 1} ${one}`).join(", ")}`,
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
    return [
      t({
        name: "home",
        ability: "read",
        description: "Open cards, running tasks and what waits, in a few lines.",
        input: z.strictObject({}),
        run: async () => {
          const cards = await this.cards();
          const board = (await this.host.dispatch("inf:tasks:board", [])) as {
            tasks: { key: string; title: string; status: string }[];
          };
          return {
            open_cards: cards.length,
            cards: cards.slice(0, ROWS).map(cardSummary),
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
          "Open cards with their version, or with past the cards closed most recently, newest first, each with how it ended. Read any of them by its id with card.",
        input: z.strictObject({
          past: z.boolean().optional(),
          limit: z
            .number()
            .int()
            .min(1)
            .max(ROWS * 2)
            .optional(),
        }),
        run: async (input: { past?: boolean; limit?: number }) => {
          if (input.past)
            return {
              past: (this.host.closedCards?.(input.limit ?? ROWS) ?? []).map(pastRow),
            };
          const cards = await this.cards();
          return { cards: cards.slice(0, input.limit ?? ROWS * 2).map(cardSummary) };
        },
      }),
      t({
        name: "card",
        ability: "read",
        description: "One card: its words, buttons, questions and version. Read it before choose.",
        input: z.strictObject({
          card: text(128),
          full: z.boolean().optional(),
          thread: z.boolean().optional(),
        }),
        run: async (input: { card: string; full?: boolean; thread?: boolean }) => {
          const open = (await this.cards()).find((one) => one.id === input.card);
          if (!open) {
            const past = await this.host.dispatch("inf:cards:past", [input.card]);
            if (!past) throw new ToolRefused(`No card ${input.card}`);
            const media = mediaNamesOf((past as { body: string }).body);
            return {
              past: true,
              card: past,
              ...(media.pictures.length ? { pictures: media.pictures } : {}),
              ...(media.recordings.length ? { demos: media.recordings } : {}),
            };
          }
          return {
            ...cardDetail(open, input.full === true),
            ...(input.thread
              ? { thread: await this.host.dispatch("inf:cards:thread", [open.id]) }
              : {}),
          };
        },
      }),
      t({
        name: "card_media",
        ability: "read",
        description:
          "A card's media, read by what the card tool lists: kind picture with a name from pictures as id, answered as an image; media with a name from demos as id, answered as an image, a sound or an embedded resource; file with the card's id as id and a file's id from files as name, answered as an embedded resource. A part that does not reach the end also says the next offset. The pictures a window attaches to a choice are not served here.",
        input: z.strictObject({
          kind: z.enum(["picture", "media", "file"]),
          id: text(256),
          name: text(128).optional(),
          offset: z.number().int().nonnegative().optional(),
          length: z.number().int().nonnegative().optional(),
        }),
        run: async (input: {
          kind: string;
          id: string;
          name?: string;
          offset?: number;
          length?: number;
        }) => {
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
        description: "The task board, or a search by words.",
        input: z.strictObject({ search: text(200).optional() }),
        run: async (input: { search?: string }) => {
          if (input.search) return this.host.dispatch("inf:tasks:search", [input.search]);
          const board = (await this.host.dispatch("inf:tasks:board", [])) as {
            tasks: { key: string; title: string; status: string; activity: string | null }[];
          };
          return {
            tasks: board.tasks.slice(0, ROWS * 2).map((one) => ({
              key: one.key,
              title: one.title,
              status: one.status,
              ...(one.activity ? { activity: one.activity } : {}),
            })),
          };
        },
      }),
      t({
        name: "task",
        ability: "read",
        description: "One task by key: its goal, state and what it waits on.",
        input: z.strictObject({ key: task }),
        run: async (input: { key: string }) =>
          this.host.dispatch("inf:tasks:detail", [await this.taskId(input.key)]),
      }),
      t({
        name: "activity",
        ability: "read",
        description: "A crewmate's recent lines for one task.",
        input: z.strictObject({ key: task }),
        run: async (input: { key: string }) =>
          this.host.dispatch("inf:tasks:crewmate", [await this.taskId(input.key)]),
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
        description:
          "Press a button on a card, as the window's footer click: the version you read, every answer, the card's own field as words, files and pictures. Not until is a button like any other.",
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
        run: async (input: {
          card: string;
          version: string;
          words?: string;
          files?: { name: string; text: string }[];
          images?: { mimeType: string; data: string; name?: string }[];
        }) => {
          const open = await this.openCard(input.card);
          if (versionOf(open) !== input.version)
            throw new ToolRefused(`Card ${open.id} was redrawn since you read it; read it again`);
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
          return { card: open.id, done: "yes" };
        },
      }),
      t({
        name: "close_card",
        ability: "answer",
        description: "Close a card its author ended. A live note takes done instead.",
        input: z.strictObject({ card: text(128) }),
        run: async (input: { card: string }) => {
          const open = await this.openCard(input.card);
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
          "Say something to the first mate and wait up to 50 seconds for its reply line and any new card.",
        input: z.strictObject({
          words: text(),
          card: text(128).optional(),
          task: task.optional(),
          project: text(64).optional(),
          files: files.optional(),
          wait_seconds: z.number().int().min(0).max(FIRSTMATE_WAIT_SECONDS).optional(),
        }),
        run: async (input: {
          words: string;
          card?: string;
          task?: string;
          project?: string;
          files?: unknown;
          wait_seconds?: number;
        }) => {
          const before = new Map((await this.cards()).map((one) => [one.id, one.offerId]));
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
          const seconds = input.wait_seconds ?? FIRSTMATE_WAIT_SECONDS;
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
          const shown = (await this.cards()).filter(
            (one) => one.author === "firstmate" && before.get(one.id) !== one.offerId,
          );
          return {
            sent: "yes",
            ...(messageId ? { message: messageId } : {}),
            reply: reply ? (reply.words ?? reply.text) : `none yet after ${seconds} s`,
            ...(reply?.problem ? { problem: true } : {}),
            cards: shown.map(cardSummary),
          };
        },
      }),
      t({
        name: "reply",
        ability: "talk",
        description: "Write in a card's thread, with files.",
        input: z.strictObject({
          card: text(128),
          words: text(),
          answers: z.array(answer).max(100).optional(),
          files: files.optional(),
        }),
        run: async (input: { card: string; words: string; answers?: unknown; files?: unknown }) => {
          await this.openCard(input.card);
          await this.host.dispatch("inf:cards:reply", [
            input.card,
            {
              text: input.words,
              ...(input.files ? { files: input.files } : {}),
              ...(input.answers ? { answers: input.answers } : {}),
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
            await this.taskId(input.key),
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
            await this.taskId(input.key),
          ])) as { ok: boolean; text?: string };
          if (!sent.ok) throw new ToolRefused(sent.text ?? "Refused.");
          return { task: input.key, interrupted: "yes" };
        },
      }),
      t({
        name: "chat_send",
        ability: "talk",
        description:
          "A line from a chat channel: a tag with a button number presses it, a tag with a question and option number answers it, a tag with words writes in that card's thread, and words with no tag go to the first mate.",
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
          const id = await this.taskId(input.key);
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
        name: "note",
        ability: "notes",
        description: "Drop a note in the inbox for the first mate to find.",
        input: z.strictObject({ text: text(8000) }),
        run: async (input: { text: string }, caller) => this.host.note(input.text, caller.service),
      }),
    ];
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
    const parsed = tool.input.safeParse(raw ?? {});
    if (!parsed.success)
      throw new ToolRefused(
        `${name}: ${parsed.error.issues.map((issue) => `${issue.path.join(".") || "input"} ${issue.message}`).join("; ")}`,
      );
    this.store.used(service);
    const holds = (kind: string) =>
      this.store.get(service)?.grants.includes(kind as never) === true;
    try {
      return await asTheConnector(service, holds, () =>
        tool.run(parsed.data as never, { service }),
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
