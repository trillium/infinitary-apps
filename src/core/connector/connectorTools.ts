import { randomUUID } from "node:crypto";
import { ANYTHING_ELSE_ANSWER, CARD_WRITTEN_MAX, type CardAnswer } from "@shared/cardAnswers";
import type { QuestionReading } from "@shared/cardQuestions";
import {
  CARD_SEARCH_LIMIT_MAX,
  type CardSearchAnswer,
  type CardSearchRequest,
  type CardsListOptions,
} from "@shared/cardSearch";
import type { CardAction, PastCard, ShellEffect } from "@shared/cards";
import { taskChannels } from "@shared/channels/tasks";
import {
  ALLOWED_NAMES,
  type ChatTagKind,
  CLIENT_TOOLS,
  CONNECTOR_ABILITIES,
  CONSENT_KINDS,
  type ConnectorAbility,
  type ConnectorGrantChange,
  type ConsentKind,
  connectorNameSchema,
} from "@shared/connector";
import type { InvokeResponse } from "@shared/ipc";
import { PRESS_SHOWN_MS } from "@shared/screens";
import { foldForSearch } from "@shared/searchText";
import type { TaskCardRow, TaskView } from "@shared/tasks";
import { cutText } from "@shared/textCut";
import {
  WINDOW_PRESS_COMMANDS,
  WINDOW_SIZE_COMMANDS,
  type WindowCommands,
  type WindowRunResult,
} from "@shared/windowRun";
import { z } from "zod";
import { asTheConnector } from "../askedFromTheCommand";
import { plainWords } from "../axi/cardWords";
import type { ScreenPictureTaken } from "../devices/screenPictures";
import type { Screens, ScreenView } from "../devices/screens";
import type { CardHolds, Hold } from "./cardGate";
import { cardFilterShown, cardsDescription, searchedCards } from "./cardSearchTool";
import { ConnectorGrantRefused, lacksToEnd, needsWindow } from "./grants";
import {
  noScreenOn,
  onMachine,
  SCREENS_DESCRIPTION,
  type ScreensAsked,
  screensArguments,
} from "./screensTool";
import type { ChatItem, ChatTag, ConnectorStore } from "./store";
import { askedOf, type GivenAnswer, windowAnswers } from "./windowAnswers";
import { type ConnectorWindow, ZOOM_WORDS, zoomTool } from "./zoomTool";

/**
 * The 29 tools a connected service calls (docs/connector.md, "The tools").
 * Each runs as the captain through the published contract's own requests
 * (`ConnectorHost.dispatch`), marked From the service. 27 are each in one of
 * seven abilities the captain ticked on the connect card, and two are an
 * admin's, served on the `connector` consent alone.
 */

export type ConnectorHost = {
  /**
   * One request of the published contract, as the captain's command asks it,
   * or with `window` as the captain asks that computer's window. Bound once the core is up.
   */
  dispatch: (channel: string, args: unknown[], window?: ConnectorWindow) => Promise<unknown>;
  /** The buttons of an open card the asking service cannot press, read by the press's own gate (`cardHolds`). */
  holds: (card: string) => CardHolds;
  /** Drops one note into the inbox, as `infinitary-axi note` does. */
  note: (text: string, source: string) => unknown;
  /** Which card each window and phone shows (docs/screens.md); absent where no screen is kept. */
  screens?: Pick<Screens, "list" | "revision" | "changedAfter" | "front" | "press" | "release">;
  /**
   * A picture of what one screen draws now, by its id, from the app that
   * draws it (`screenPictures` in `../devices/screenPictures.ts`); absent
   * where no screen is kept.
   */
  picture?: (screen: string) => Promise<ScreenPictureTaken>;
  /**
   * Hands what a press opens to Infinitary's window on this computer, or with
   * null asks whether one is there (`openHere` in `../windowRunChannels.ts`).
   */
  opens: (effect: ShellEffect | null) => Promise<WindowRunResult>;
  /** Waits `ms` milliseconds; a press waits `PRESS_SHOWN_MS` this way while the screens draw it. */
  wait?: (ms: number) => Promise<void>;
  now?: () => number;
  /** This computer, the first mate's: the name every place shows and its own; absent, `zoom` names no window here. */
  home?: () => { name: string; ownName?: string };
};

export class ToolRefused extends Error {}

/**
 * A tool's answer with pictures: the connector serves `value` as its text,
 * as every answer, and each picture as an image beside it, which an MCP
 * program reads as a picture rather than as base64 words.
 */
export class PicturedAnswer {
  constructor(
    readonly value: unknown,
    readonly pictures: readonly { mimeType: string; data: string }[],
  ) {}
}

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

export type Card = {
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
    effect?: CardAction["effect"];
  }[];
};

/** What the program the tools list is for may do, as the captain allowed it. */
type Allowed = {
  abilities: readonly ConnectorAbility[];
  grants: readonly ConsentKind[];
  /** A program limited to one project holds no consent until the limit is lifted. */
  limited: boolean;
  /** False when the captain turned the press card off, so a refusal promises none. */
  asks?: boolean;
};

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
} & (
  | { ability: ConnectorAbility }
  /** Served on a consent in place of an ability, since what it does is that consent's alone. */
  | { consent: ConsentKind }
);

/** Whether a program is served a tool, by what it was allowed. */
export function served(tool: Tool, allowed: Pick<Allowed, "abilities" | "grants">): boolean {
  return "consent" in tool
    ? allowed.grants.includes(tool.consent)
    : allowed.abilities.includes(tool.ability);
}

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

export function versionOf(card: Card): string {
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

export function cardDetail(
  card: Card,
  holds: CardHolds,
  full: boolean,
  client = false,
): Record<string, unknown> {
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
    actions: buttonsOf(card, holds),
    questions: questionsAskedOf(card),
  };
}

/** Why the asking program cannot press a button now, as a read marks it. */
function heldMark(hold: Hold | undefined): Record<string, unknown> {
  if (hold?.windowOnly) return { window_only: true };
  return hold?.lacks ? { needs_grant: hold.lacks } : {};
}

/** A card's buttons as `choose` names them, wherever a service reads the card. */
function buttonsOf(card: Card, holds: CardHolds): Record<string, unknown>[] {
  return (card.actions ?? []).map((one) => ({
    id: one.id,
    label: one.label,
    ...(one.default ? { default: true } : {}),
    ...(one.danger ? { danger: true } : {}),
    ...(one.until ? { not_until: one.until } : {}),
    ...(one.effect ? { effect: one.effect.kind } : {}),
    ...heldMark(holds.get(one.id)),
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
  standing: "standing (a yes that also stands for later writes)",
  app: "app (the app's other own buttons, such as moving the first mate or a task, adding a project or a run card, and one that opens a page in Infinitary's window)",
  secrets:
    "secrets (a Secrets approval; allowing one still asks the person to confirm on that computer)",
  connector:
    "connector (an admin: allowing or refusing another program, and setting what each may do)",
  spend: "spend (a choice of what may be spent: a cost, credits or a saved reset)",
  account: "account (an account's sign-in, its token or a switch to another)",
  install: "install (adding a panel or updating a computer)",
  stop: "stop (Stop task)",
};

/** Who lets a program do more, said where a refusal or a description names what it lacks. */
const WHO_ALLOWS = "only the captain, or a program the captain made an admin, can allow it";

/** Why a program not allowed to answer has no choose, said where it reads a card. */
const NOT_ANSWERING = `This program may not press a card's buttons or answer its questions: the captain did not allow it to answer cards, so choose, done and close_card are not served, and ${WHO_ALLOWS}, in Infinitary's Settings, Integrations.`;

/** Why a program not allowed to answer sends a reply's words without answers, said on reply. */
const NOT_ANSWERING_IN_REPLY = `This program may not send answers with a reply: giving a card's questions answers is answering cards, which the captain did not allow it, and ${WHO_ALLOWS}, in Infinitary's Settings, Integrations.`;

/** The buttons a program cannot press and why, from the grants the captain gave it. */
function heldBack(allowed: Allowed): string {
  const held = CONSENT_KINDS.filter((kind) => allowed.grants.includes(kind));
  const lacked = CONSENT_KINDS.filter((kind) => !allowed.grants.includes(kind));
  const unless = allowed.grants.includes("connector")
    ? ", unless this program, as an admin, gives itself that consent with allow_program first"
    : "";
  const refused = allowed.limited
    ? "is refused and nothing runs: a program limited to one project holds no consent until the captain lifts the limit in Settings, Integrations"
    : allowed.asks === false
      ? `is refused, nothing runs, and the pick waits in Settings, Integrations, where the captain clicks it or ticks that consent for this program${unless}`
      : `is refused and nothing runs, but pressing it asks the captain on a card (once for each button) and keeps the pick in Settings, Integrations; press again once they allow it${unless}`;
  return [
    `A button that needs a consent is pressed only on its grant, and card and cards mark it needs_grant with each grant this program lacks for it. This program holds ${held.length > 0 ? held.join(", ") : "none"}${
      lacked.length > 0
        ? `, so a button needing ${lacked.map((kind) => CONSENT_GLOSS[kind]).join(", ")} ${refused}`
        : ""
    }.`,
    "A button marked window_only needs the person at a computer, so no grant opens it: one that goes to Secrets with what is typed or ticked in the window's own fields, or one that asks for an administrator's password there.",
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
   * The screen a word names: a screen's own id, else the computer or phone
   * it is on, by the name `screens` gives it in any case, which takes that
   * computer's screen on view, else its newest, as `list` orders them.
   */
  private screenNamed(word: string): ScreenView {
    const screens = this.screensKept().list();
    const byId = screens.find((one) => one.screen === word);
    if (byId) return byId;
    const name = word.trim().toLowerCase();
    const on = screens.find((one) => one.on.toLowerCase() === name);
    if (on) return on;
    const up = [...new Set(screens.map((one) => one.on))];
    throw new ToolRefused(
      up.length > 0
        ? `No screen ${word}; screens lists the screens up now, on ${up.join(", ")}`
        : `No screen ${word}; no window or phone shows the cards now`,
    );
  }

  /**
   * Every screen and the card it shows: the card's title, version, buttons
   * and questions only for a service also allowed to read cards, or the
   * card's whole contents when it asked for them. `machine` keeps the
   * screens on one computer or phone, by either of its names.
   */
  private async screenRows(
    service: string,
    asked: { machine?: string; card?: boolean },
  ): Promise<Record<string, unknown>> {
    const screens = this.screensKept();
    const reads = this.readsCards(service);
    const cards = reads ? await this.cards(service) : [];
    const every = screens.list();
    const shown = onMachine(every, asked.machine);
    const notes = [
      ...(reads
        ? []
        : [
            "Each card is named by its id alone; a service allowed to read cards also gets its title, buttons and questions.",
          ]),
      ...(asked.machine !== undefined && shown.length === 0
        ? [noScreenOn(asked.machine, every)]
        : []),
    ];
    return {
      revision: screens.revision(),
      screens: shown.map((one) => {
        const card = one.card ? cards.find((open) => open.id === one.card) : undefined;
        return {
          screen: one.screen,
          on: one.on,
          kind: one.kind,
          visible: one.visible,
          since: new Date(one.since).toISOString(),
          card: card
            ? asked.card
              ? this.detailOf(card, service, true)
              : {
                  id: card.id,
                  title: card.title,
                  version: versionOf(card),
                  actions: buttonsOf(card, this.host.holds(card.id)),
                  questions: questionsAskedOf(card),
                }
            : one.card,
        };
      }),
      ...(notes.length > 0 ? { note: notes.join(" ") } : {}),
    };
  }

  private readsCards(service: string): boolean {
    return this.store.get(service)?.abilities.includes("read") === true;
  }

  /**
   * The open cards a client's answer page draws, through the same filter every
   * client read goes through; undefined for a service that is not a client, so
   * a page never draws a card for a service with no limit.
   */
  async answerCards(service: string): Promise<Card[] | undefined> {
    return this.projectOf(service) === undefined ? undefined : this.cards(service);
  }

  /** One open card as a list shows it, naming each button the asking service cannot press as `card` marks it. */
  private rowOf(card: Card, client = false): Record<string, unknown> {
    const holds = [...this.host.holds(card.id)];
    return {
      ...cardSummary(card, client),
      ...(holds.length > 0
        ? { held_back: Object.fromEntries(holds.map(([id, hold]) => [id, heldMark(hold)])) }
        : {}),
    };
  }

  private detailOf(card: Card, service: string, full = false): Record<string, unknown> {
    return cardDetail(card, this.host.holds(card.id), full, this.projectOf(service) !== undefined);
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

  /**
   * The open cards a service reads: every one, or for a client those of its
   * project's tasks. `listed` adds the ones an automation's run card lists
   * in their place (docs/automation.md, "A run's card").
   */
  private async cards(service: string, options?: CardsListOptions): Promise<Card[]> {
    const all = (await this.host.dispatch("inf:cards:list", options ? [options] : [])) as Card[];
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
   * One open card by its id, also one a run card lists in its place: a
   * search and a task's cards name it, and its own buttons answer it as its
   * row on the run card does.
   */
  private async openById(id: string, service: string): Promise<Card | undefined> {
    return (await this.cards(service, { listed: true })).find((one) => one.id === id);
  }

  private async openCard(
    id: string,
    service: string,
    options: CardsListOptions = { listed: true },
  ): Promise<Card> {
    const card = (await this.cards(service, options)).find((one) => one.id === id);
    if (!card) throw new ToolRefused(`No open card ${id}; cards lists the open ones`);
    return card;
  }

  /** How a card the app closed ended, or undefined when it never closed it. */
  private async endedOf(id: string, service: string): Promise<Record<string, unknown> | undefined> {
    return endedState(await this.pastOf(id, service));
  }

  /** The card as it stands now: open with its version, or closed with how it ended. */
  private async stateOf(id: string, service: string): Promise<Record<string, unknown>> {
    const open = await this.openById(id, service);
    if (open) return { state: "open", ...this.detailOf(open, service) };
    return (await this.endedOf(id, service)) ?? { state: "closed" };
  }

  /**
   * The open card at the version the program read, or a conflict carrying
   * the card as it is now when it was redrawn or closed since, so nothing is
   * pressed on a card the program did not see.
   */
  private async cardAt(id: string, version: string, service: string): Promise<Card> {
    const open = await this.openById(id, service);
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
        { state: "open", ...this.detailOf(open, service) },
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
      const open = new Set((await this.cards(service, { listed: true })).map((one) => one.id));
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
   * One search over open and ended cards (`CardSearch`). A client's is held
   * to its project, and its open cards to the ones `cards` reads it, so
   * `card` opens every row it is given.
   */
  private async searchCards(
    search: Pick<CardSearchRequest, "filter" | "limit" | "cursor">,
    service: string,
  ): Promise<Record<string, unknown>> {
    const project = this.projectOf(service);
    const within =
      project === undefined
        ? undefined
        : { project, open: (await this.cards(service, { listed: true })).map((one) => one.id) };
    const answer = (await this.host.dispatch("inf:cards:search", [
      { ...search, ...(within ? { within } : {}) },
    ])) as CardSearchAnswer;
    return searchedCards(answer, project !== undefined);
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
    const open = await this.openById(cardId, service);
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
    // Asked only of a press the gate will let through, so a program that lacks a
    // consent hears of that first, and its pick is kept.
    if (needsWindow(button) && !this.host.holds(open.id).has(button.id)) {
      const there = await this.host.opens(null);
      if (!there.ran)
        throw new ToolRefused(
          `${button.label} opens a page in Infinitary's window on the first mate's computer, and none can open it now: ${there.message} Nothing was pressed and card ${open.id} is still up. Press it again once that window is open and shows this first mate.`,
        );
    }
    // Every screen that shows the card draws the press first, so the captain
    // sees which button the service pressed before the card leaves
    // (docs/screens.md, "A program's press").
    const screens = this.host.screens;
    const drawn = screens?.press(open.id, button.id) ?? "none";
    if (drawn === "seen") await this.wait(PRESS_SHOWN_MS);
    let result: InvokeResponse<"inf:cards:act">;
    try {
      result = (await this.host.dispatch("inf:cards:act", [
        open.id,
        button.id,
        "chrome",
        answers.length > 0 || input.files?.length || input.images?.length ? chrome : null,
        { id: `connector-${randomUUID()}`, ...readVersion(input.version) },
      ])) as InvokeResponse<"inf:cards:act">;
    } finally {
      // After the act's own card push, so a card the press closed is gone
      // before its button would be drawn unpressed.
      if (drawn !== "none") screens?.release(open.id, button.id);
    }
    if (result.refusal) throw new ToolRefused(result.refusal);
    const opened = result.effect ? await this.openedWords(result.effect) : undefined;
    const now = await this.stateOf(open.id, caller.service);
    return {
      card: open.id,
      pressed: button.label,
      ...(opened ? { window: opened } : {}),
      now: button.until && now.state === "closed" ? { ...now, comes_back: button.until } : now,
    };
  }

  /**
   * Hands what a press opens to the window and says what came of it. The page
   * is named by its target alone: the effect can carry a card page's private
   * address or the name of a token's account, which are the window's to use.
   */
  private async openedWords(effect: ShellEffect): Promise<string> {
    const { ran, message } = await this.host.opens(effect);
    return ran
      ? `This button opened ${effect.target} in Infinitary's window on the first mate's computer.`
      : `This button also opens ${effect.target} in Infinitary's window on the first mate's computer, and the window did not say it opened: ${message} Open it there if it has not.`;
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
        `${caller.service} was not allowed to answer cards, so this reply with answers was not sent; words alone go to the card's thread, and ${WHO_ALLOWS}, in Infinitary's Settings, Integrations`,
      );
    if (given.some((one) => one.name === ANYTHING_ELSE_ANSWER))
      throw new ToolRefused(
        `${ANYTHING_ELSE_ANSWER} is the card's own field, and a reply's words are what that field holds; give them as words`,
      );
    const read = windowAnswers(open, given, undefined);
    if ("refusal" in read) throw new ToolRefused(read.refusal);
    return read.answers;
  }

  /**
   * Says words to the first mate, as `talk_to_first_mate` does, and waits up
   * to `seconds` for its reply line and any new card.
   */
  private async talk(
    caller: Caller,
    input: {
      words: string;
      card?: string;
      task?: string;
      project?: string;
      files?: unknown;
      images?: unknown;
    },
    seconds: number,
  ): Promise<Record<string, unknown>> {
    const before = new Map((await this.cards(caller.service)).map((one) => [one.id, one.offerId]));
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
      cards: shown.map((one) => this.rowOf(one)),
    };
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
    const cardsInput = z.strictObject({
      past: z.boolean().optional(),
      task: task.optional(),
      limit: z.number().int().min(1).max(CARD_SEARCH_LIMIT_MAX).optional(),
      cursor: text(1024).optional(),
    });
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
            cards: cards.slice(0, ROWS).map((one) => this.rowOf(one)),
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
        description: (allowed) => cardsDescription(allowed.limited),
        input: cardsInput.extend({ filter: z.unknown().optional() }),
        offered: (allowed) =>
          cardsInput.extend({ filter: cardFilterShown(allowed.limited).optional() }),
        run: async (
          input: {
            past?: boolean;
            task?: string;
            filter?: unknown;
            limit?: number;
            cursor?: string;
          },
          caller,
        ) => {
          const { past, task, ...search } = input;
          if (Object.values(search).some((one) => one !== undefined)) {
            if (past || task !== undefined)
              throw new ToolRefused(
                `${task === undefined ? "past" : "task"} does not go with filter, limit or cursor; put ${
                  task === undefined ? `"status": "closed"` : `"task": ${JSON.stringify(task)}`
                } in the filter`,
              );
            return this.searchCards(search, caller.service);
          }
          if (task) return { task, cards: await this.cardsOfTask(task, caller.service) };
          if (past)
            return {
              note: 'Past cards are read with filter {"status": "closed"}, or by task: name a task\'s key as task. card reads a past card by its id.',
            };
          const cards = await this.cards(caller.service);
          const client = this.projectOf(caller.service) !== undefined;
          return { cards: cards.slice(0, ROWS * 2).map((one) => this.rowOf(one, client)) };
        },
      }),
      t({
        name: "card",
        ability: "read",
        description: (allowed) =>
          allowed.abilities.includes("answer")
            ? `One card: its words, buttons, questions and version. Read it before choose, which needs its version, a button's id and the questions' names and options. A button marked needs_grant takes consents this program lacks, which choose ${allowed.asks === false ? "would refuse until the captain ticks them for it in Settings, Integrations" : "refuses and asks the captain about on a card, so press again once they allow it"}; one marked window_only needs the person at a computer.`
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
          const open = await this.openById(input.card, caller.service);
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
            ...this.detailOf(open, caller.service, input.full === true),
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
          "A card's media, read by what the card tool lists: kind picture with a name from pictures as id, media with a name from demos as id, file with the card's id as id and a file's id from files as name. The pictures a window attaches to a choice are not served here. A program limited to one project also names the card the picture or demo is listed under as card.",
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
          if (input.kind === "picture") return this.host.dispatch("inf:cards:picture", [input.id]);
          if (input.kind === "media")
            return this.host.dispatch("inf:cards:media", [
              input.id,
              input.offset ?? 0,
              input.length ?? 1_000_000,
            ]);
          if (!input.name)
            throw new ToolRefused("A file is read by its card id as id and its name as name");
          return this.host.dispatch("inf:cards:file", [input.id, input.name, input.offset ?? 0]);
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
          // Only an ended card closes this way. Putting a live card aside without telling its
          // author is the window's minus, which a service reaches only as window_run's
          // cards.minimize under the commands ability.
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
        ) => this.talk(caller, input, input.wait_seconds ?? CALL_WAIT_SECONDS),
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
          "Start, stop, continue, queue, unqueue or drop a task. Stop ends started work and needs the stop or the danger grant; drop needs the danger grant.",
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
          if (input.button === "drop" || input.button === "stop") {
            const grants = this.store.get(caller.service)?.grants ?? [];
            const lacks = lacksToEnd(input.button, (kind) => grants.includes(kind));
            if (lacks)
              throw new ConnectorGrantRefused(
                caller.service,
                [lacks],
                input.key,
                input.button,
                input.button === "stop" ? "Stop task" : "Drop task",
              );
          }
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
        description: SCREENS_DESCRIPTION,
        input: z.strictObject({
          ...screensArguments,
          after: z.number().int().nonnegative().optional(),
          wait_seconds: z.number().int().min(0).max(CALL_WAIT_SECONDS).optional(),
        }),
        run: async (input: ScreensAsked & { after?: number; wait_seconds?: number }, caller) => {
          const card = input.include?.card === true;
          if (card && !this.readsCards(caller.service))
            throw new ToolRefused(
              `${caller.service} was not allowed to read cards, which include card needs; ${WHO_ALLOWS}, in Infinitary's Settings, Integrations. Without include, screens names each front card by its id.`,
            );
          if (input.after !== undefined && input.wait_seconds)
            await this.screensKept().changedAfter(input.after, input.wait_seconds * 1000);
          return this.screenRows(caller.service, {
            ...(input.machine !== undefined ? { machine: input.machine } : {}),
            card,
          });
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
          // A screen draws a card a run card lists only on the run card.
          await this.openCard(input.card, caller.service, {});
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
      t(zoomTool(this.host, () => this.store.zoomOn())),
      t({
        name: "screenshot",
        ability: "screens",
        description: (allowed) =>
          [
            "A picture of one screen as it is drawn this moment, answered as an image beside the screen's row: its computer, its front card and the picture's size.",
            "screen is a screen id screens lists, or the name of the computer or phone it is on, which takes the screen on view there, else the newest.",
            "With words, the same picture goes with them to the first mate as talk_to_first_mate sends them, about the card that screen shows, and the answer waits up to wait_seconds for its reply the same way; with to, a task's key, the words and the picture go to that task's crewmate as steer_task sends words.",
            "A phone, and a window on a build from before screen pictures, cannot take one yet and say so.",
            ...(allowed.abilities.includes("read")
              ? []
              : [
                  "This program may not use it: a picture shows the words a screen draws, so it needs the read ability too, which the captain did not allow.",
                ]),
            ...(allowed.abilities.includes("talk")
              ? []
              : [
                  "Sending a picture with words needs the talk ability, which this program does not hold.",
                ]),
          ].join(" "),
        input: z.strictObject({
          screen: text(80),
          words: text().optional(),
          to: task.optional(),
          wait_seconds: z.number().int().min(0).max(CALL_WAIT_SECONDS).optional(),
        }),
        run: async (
          input: { screen: string; words?: string; to?: string; wait_seconds?: number },
          caller,
        ) => {
          const abilities = this.store.get(caller.service)?.abilities ?? [];
          if (!abilities.includes("read"))
            throw new ToolRefused(
              `${caller.service} was not allowed to read; a picture shows the words a screen draws, so screenshot needs read too`,
            );
          if (input.words !== undefined && !abilities.includes("talk"))
            throw new ToolRefused(
              `${caller.service} was not allowed to talk; sending a picture with words needs it, so take the picture without words`,
            );
          if (input.to !== undefined && input.words === undefined)
            throw new ToolRefused("to names where words go with the picture; give words too");
          const take = this.host.picture;
          if (!take) throw new ToolRefused("This first mate keeps no screens");
          const named = this.screenNamed(input.screen);
          // Found before the picture is taken, so a mistyped key takes none.
          const steered = input.to !== undefined ? await this.taskOf(input.to) : undefined;
          const { picture, view } = await take(named.screen);
          const takenAt = new Date(this.now()).toISOString();
          const card = view.card
            ? (await this.cards(caller.service)).find((one) => one.id === view.card)
            : undefined;
          const image = {
            mimeType: picture.mimeType,
            data: picture.data,
            name: `${view.on.slice(0, 100)} screen.${picture.mimeType === "image/png" ? "png" : "jpg"}`,
          };
          let sent: Record<string, unknown> | undefined;
          if (input.words !== undefined && steered) {
            const done = (await this.host.dispatch("inf:task:steer", [
              steered.id,
              input.words,
              { images: [image] },
            ])) as { ok: boolean; text?: string };
            sent = done.ok
              ? { task: steered.key, steered: "yes" }
              : { task: steered.key, steered: "no", why: done.text ?? "Refused." };
          } else if (input.words !== undefined)
            sent = await this.talk(
              caller,
              { words: input.words, images: [image], ...(view.card ? { card: view.card } : {}) },
              input.wait_seconds ?? CALL_WAIT_SECONDS,
            );
          return new PicturedAnswer(
            {
              screen: view.screen,
              on: view.on,
              kind: view.kind,
              visible: view.visible,
              card: card ? { id: card.id, title: card.title } : view.card,
              picture: {
                mime_type: picture.mimeType,
                width: picture.width,
                height: picture.height,
                taken_at: takenAt,
              },
              ...(sent ? { sent } : {}),
            },
            [{ mimeType: picture.mimeType, data: picture.data }],
          );
        },
      }),
      t({
        name: "window_commands",
        ability: "commands",
        description:
          "The commands a screen's window takes by id, each with its words, keys, what it takes (a card id, a task key or a panel id for window_run's target) and why it cannot run now. screen is here (this computer), a computer's name, iphone, phone:<name> or browser.",
        input: z.strictObject({ screen: text(80).optional() }),
        run: async (input: { screen?: string }) => {
          const { commands, unknownScreen } = (await this.host.dispatch(
            "inf:window:commands",
            input.screen ? [input.screen] : [],
          )) as WindowCommands;
          if (unknownScreen) throw new ToolRefused(unknownScreen);
          return {
            commands: commands.slice(0, ROWS * 20).map((one) => ({
              id: one.id,
              label: one.label,
              ...(one.keys?.length ? { keys: one.keys } : {}),
              ...(one.takes ? { takes: one.takes } : {}),
              now: one.refusal ?? "ready",
            })),
          };
        },
      }),
      t({
        name: "window_run",
        ability: "commands",
        description:
          "Run a window command by id on a screen, as pressing its key would. Done, Decline and the numbered choices press the card's button as choose does, so they need the answer ability too and the same consents are checked. target names where a go-to command goes: a card id, a task key or a panel id.",
        input: z.strictObject({
          command: text(128),
          screen: text(80).optional(),
          target: text(256).optional(),
        }),
        run: async (input: { command: string; screen?: string; target?: string }, caller) => {
          const on = input.screen ?? "here";
          const ran = async (dry: boolean) =>
            (await this.host.dispatch("inf:window:run", [
              input.command,
              false,
              on,
              input.target,
              ...(dry ? [true] : []),
            ])) as WindowRunResult;
          if (WINDOW_SIZE_COMMANDS.includes(input.command) && !this.store.zoomOn())
            throw new ToolRefused(ZOOM_WORDS.off);
          if (WINDOW_PRESS_COMMANDS.includes(input.command)) {
            if (!this.store.get(caller.service)?.abilities.includes("answer"))
              throw new ToolRefused(
                `${caller.service} was not allowed to answer; window_run ${input.command} presses a card's button as choose does, and choose is in that ability`,
              );
            const peeked = await ran(true);
            if (!peeked.press) throw new ToolRefused(peeked.message);
            const open = await this.openCard(peeked.press.card, caller.service);
            if (peeked.press.action === undefined) {
              await this.host.dispatch("inf:cards:note-done", [
                open.id,
                { id: `connector-${randomUUID()}`, ...readVersion(versionOf(open)) },
              ]);
              return { screen: on, command: input.command, card: open.id, done: "yes" };
            }
            return {
              screen: on,
              command: input.command,
              ...(await this.press(caller, {
                card: open.id,
                version: versionOf(open),
                button: peeked.press.action,
              })),
            };
          }
          const done = await ran(false);
          if (!done.ran) throw new ToolRefused(done.message);
          return { screen: on, command: input.command, ran: "yes" };
        },
      }),
      t({
        name: "note",
        ability: "notes",
        description: "Drop a note in the inbox for the first mate to find.",
        input: z.strictObject({ text: text(8000) }),
        run: async (input: { text: string }, caller) => this.host.note(input.text, caller.service),
      }),
      t({
        name: "programs",
        consent: "connector",
        description:
          "Every program that asked to use Infinitary: its state, what it may do and the consents it holds. A program limited to one project says so. allow_program changes them.",
        input: z.strictObject({}),
        run: async () => ({ programs: this.programRows() }),
      }),
      t({
        name: "allow_program",
        consent: "connector",
        description: [
          "Let another program use Infinitary, or change what it may do, as the admin the captain made this program: the captain is asked nothing, and what you give holds on the other program's next call.",
          "program is the name it connects under (infinitary-axi mcp --as <name>), and every program that connects under that name holds what you give it. One that has not connected yet is let in before it asks.",
          `add and remove name abilities (${CONNECTOR_ABILITIES.join(", ")}) and consents. A program let in with no ability named gets every one, and no consent you do not name.`,
          `The consents: ${CONSENT_KINDS.map((kind) => CONSENT_GLOSS[kind]).join(", ")}. Giving connector makes that program an admin as this one is.`,
          "A program the captain answered Not now, or limited to one project, is refused: only the captain changes those.",
        ].join(" "),
        input: z.strictObject({
          program: connectorNameSchema,
          add: z.array(z.enum(ALLOWED_NAMES)).max(ALLOWED_NAMES.length).optional(),
          remove: z.array(z.enum(ALLOWED_NAMES)).max(ALLOWED_NAMES.length).optional(),
        }),
        run: async (input: { program: string } & Partial<ConnectorGrantChange>) => {
          await this.host.dispatch("inf:connector:allowed", [
            input.program,
            { add: input.add ?? [], remove: input.remove ?? [] },
          ]);
          return this.programRows().find((one) => one.program === input.program);
        },
      }),
    ];
  }

  /** Each program as an admin reads it. */
  private programRows(): Record<string, unknown>[] {
    return this.store.views().map((one) => ({
      program: one.name,
      state: one.state,
      ...(one.paused ? { paused: true } : {}),
      ...(one.project ? { limited_to_one_project: true } : {}),
      abilities: one.abilities,
      consents: one.grants,
      ...(one.lastUsedAt !== undefined
        ? { last_used: new Date(one.lastUsedAt).toISOString() }
        : {}),
    }));
  }

  /** A tool's description for one program, from what the captain allowed it. */
  describe(tool: Tool, allowed: Allowed): string {
    return typeof tool.description === "string" ? tool.description : tool.description(allowed);
  }

  inputOf(tool: Tool, allowed: Allowed): z.ZodType {
    return tool.offered ? tool.offered(allowed) : tool.input;
  }

  /** One tool call, as the captain's request from this service. */
  async call(service: string, name: string, raw: unknown): Promise<unknown> {
    const tool = this.tools.find((one) => one.name === name);
    if (!tool) throw new ToolRefused(`${name} is not a tool of this connector`);
    const found = this.store.get(service);
    if (!found || found.state !== "connected") throw new ToolRefused(`${service} is not connected`);
    if (found.paused) throw new ToolRefused(`${service} is paused in Settings, Integrations`);
    if (!served(tool, found))
      throw new ToolRefused(
        "consent" in tool
          ? `${service} holds no ${tool.consent} grant, so it is not an admin and ${name} is not served to it`
          : `${service} was not allowed to ${tool.ability}; ${name} is in that ability`,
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
          kind: error.lacks[0],
        });
      throw error;
    }
  }
}
