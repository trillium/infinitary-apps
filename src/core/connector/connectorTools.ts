import { randomUUID } from "node:crypto";
import { cardVersion } from "@shared/cardButtonWords";
import {
  CARD_SEARCH_LIMIT_MAX,
  type CardSearchAnswer,
  type CardSearchRequest,
  type CardsListOptions,
} from "@shared/cardSearch";
import type { CardAction, PastCard, ShellEffect } from "@shared/cards";
import {
  ALLOWED_NAMES,
  CLIENT_TOOLS,
  CONNECTOR_ABILITIES,
  CONSENT_KINDS,
  type ConnectorAbility,
  type ConnectorGrantChange,
  type ConsentKind,
  connectorNameSchema,
} from "@shared/connector";
import type { SetupAnswer, SetupOp } from "@shared/fork_accountSetup";
import type { ScreenStep } from "@shared/fork_screenStep";
import { PRESS_SHOWN_MS } from "@shared/screens";
import type { TaskCardRow } from "@shared/tasks";
import { USAGE_SWITCH_OFF } from "@shared/usageNow";
import type { WindowRunResult } from "@shared/windowRun";
import { z } from "zod";
import type { ActionActor } from "../../shared/actions";
import type { SetupRequest } from "../accounts/fork_accountSetup";
import type { MoveSignIn } from "../accounts/fork_moveSignIn";
import { asTheConnector } from "../askedFromTheCommand";
import type { ScreenPictureTaken } from "../devices/screenPictures";
import type { Screens } from "../devices/screens";
import { type BatchDeps, type DoneEntry, doneManyTool, readCardsTool } from "./batchTools";
import type { CardHolds } from "./cardGate";
import { cardFilterShown, cardsDescription, searchedCards } from "./cardSearchTool";
import {
  cardDetail,
  cardSummary,
  endedState,
  heldMark,
  mediaNamesOf,
  pastForClient,
  readVersion,
} from "./connectorCardViews";
import { CONSENT_GLOSS, NOT_ANSWERING } from "./connectorConsentWords";
import { accountTools } from "./fork_accountTools";
import { type AdminReach, adminControlTools } from "./fork_adminControls";
import { chooseTool, type PressReach, pressCard, replyTool } from "./fork_cardAnswerTools";
import { cardMediaTool } from "./fork_cardMediaTool";
import { ChatChannels, chatTools } from "./fork_chatTools";
import { moveTaskTool } from "./fork_moveTaskTool";
import { screenMoveTools } from "./fork_screenMovesTool";
import { screensTools } from "./fork_screensTools";
import { startTaskTool } from "./fork_startTaskTool";
import { crewmateTools, type TaskButtonsReach, taskButtonTool } from "./fork_taskButtonTools";
import { noTask, TaskReads, type TaskRow, taskReadTools } from "./fork_taskReadTools";
import { CALL_WAIT_SECONDS, files, images, ROWS, text } from "./fork_toolParts";
import { usageLanesTool } from "./fork_usageLanesTool";
import { windowTools } from "./fork_windowTools";
import { ConnectorGrantRefused } from "./grants";
import { type NewTask, newTaskTool, repoOf } from "./newTaskTool";
import { type ScreenshotAsk, screenshot, screenshotDescription } from "./screenshotTool";
import type { ConnectorStore } from "./store";
import { type TalkHints, talkAndWait } from "./talkTool";
import { ToolConflict, ToolRefused } from "./toolRefusals";
import { usageTool } from "./usageTool";
import { type ConnectorWindow, zoomTool } from "./zoomTool";

/**
 * The 38 tools a connected service calls (docs/connector.md, "The tools").
 * Each runs as the captain through the published contract's own requests
 * (`ConnectorHost.dispatch`), marked From the service. 36 are each in one of
 * seven abilities the captain ticked on the connect card, and two are an
 * admin's, served on the `connector` consent alone.
 */

export type ConnectorHost = {
  /**
   * One request of the published contract, as the captain's command asks it,
   * or with `window` as the captain asks that computer's window. Bound once the core is up.
   */
  dispatch: (
    channel: string,
    args: unknown[],
    window?: ConnectorWindow,
    actor?: ActionActor,
  ) => Promise<unknown>;
  /** The buttons of an open card the asking service cannot press, read by the press's own gate (`cardHolds`). */
  holds: (card: string) => CardHolds;
  /** Fork: move a saved sign-in to a paired computer. */
  moveSignIn?: MoveSignIn;
  /** Fork: a line of the admin record. */
  record?: (line: Record<string, unknown>) => Promise<void>;
  /** Fork: what the admin tools reach beyond a request (`fork_adminControls.ts`). */
  admin?: AdminReach;
  /** Fork: the account jobs `add_connection` asks (docs/helper/fork_account-commands.md); absent, the tool is refused. */
  accountSetup?: (op: SetupOp, request: SetupRequest) => Promise<SetupAnswer>;
  /** Fork: the one folder `add_connection` reads a key file from. */
  keyFolder?: string;
  /** Drops one note into the inbox, as `infinitary-axi note` does. */
  note: (text: string, source: string) => unknown;
  /** Files one task and starts it, as the first mate's own spawn does; absent where no crew runs. */
  startTask?: (
    task: NewTask,
  ) => Promise<{ taskId: string; lane?: import("../orchestrator/fork_launchTask").LaunchedLane }>;
  /**
   * Fork: pins a task not started yet to one account of one computer and
   * starts it, as the first mate's `update_task` does (`launchTaskOn`);
   * absent where no crew runs.
   */
  launchTask?: (
    ask: import("../orchestrator/fork_launchTask").LaunchTaskAsk,
  ) => Promise<import("../orchestrator/fork_launchTask").LaunchTaskAnswer>;
  /**
   * Fork: moves a started task onto one account, and model, of its computer
   * and reopens it there (`moveStartedTaskOn`); absent where no crew runs.
   */
  moveTask?: (
    ask: import("../orchestrator/fork_moveStartedTask").MoveTaskAsk,
  ) => Promise<import("../orchestrator/fork_moveStartedTask").MoveTaskAnswer>;
  /** Fork: the lanes a launch can name (`lanesNow`); absent where no crew runs. */
  lanes?: (
    ask: import("../orchestrator/fork_lanes").LanesAsk,
  ) => import("../orchestrator/fork_lanes").LanesAnswer;
  /** Fork: the lane a pinned task was asked onto and what it ran on (`taskLane`). */
  laneOf?: (taskId: string) => import("../orchestrator/fork_lanes").TaskLane | undefined;
  /** Fork: the project a repository's work is in, which an account's Use on reads. */
  projectOfRepo?: (repoId: string) => string | null;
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

export { ToolConflict, ToolRefused };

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
  screenStep?: ScreenStep;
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
export type Allowed = {
  abilities: readonly ConnectorAbility[];
  grants: readonly ConsentKind[];
  /** A program limited to one project holds no consent until the limit is lifted. */
  limited: boolean;
  /** Fork: the captain gave this program admin controls. */
  adminControls?: boolean;
  /** False when the captain turned the press card off, so a refusal promises none. */
  asks?: boolean;
};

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
  switch?: "batch" | "usage";
  /** Fork: served only to a program the captain gave admin controls. */
  admin?: true;
} & (
  | { ability: ConnectorAbility }
  /** Served on a consent in place of an ability, since what it does is that consent's alone. */
  | { consent: ConsentKind }
);

/** Whether a program is served a tool, by what it was allowed. */
export function served(
  tool: Tool,
  allowed: Pick<Allowed, "abilities" | "grants" | "adminControls">,
): boolean {
  if (tool.admin && allowed.adminControls !== true) return false;
  return "consent" in tool
    ? allowed.grants.includes(tool.consent)
    : allowed.abilities.includes(tool.ability);
}

type Caller = { service: string; channelsSeen?: string[] };

export class ConnectorTools {
  private readonly now: () => number;
  private readonly tasks: TaskReads;
  private readonly chat: ChatChannels;
  private readonly pressReach: PressReach;
  readonly tools: Tool[];

  constructor(
    private readonly store: ConnectorStore,
    private readonly host: ConnectorHost,
  ) {
    this.now = host.now ?? Date.now;
    this.tasks = new TaskReads(host);
    this.pressReach = {
      host,
      cardAt: (id, version, service) => this.cardAt(id, version, service),
      stateOf: (id, service) => this.stateOf(id, service),
      wait: (ms) => this.wait(ms),
    };
    this.chat = new ChatChannels({
      store,
      host,
      cards: (service) => this.cards(service),
      answersCards: (service) => this.answersCards(service),
      press: (service, input) => pressCard(this.pressReach, service, input),
      say: (words) => this.say(words, {}),
    });
    this.tools = this.build();
  }

  private readonly batchDeps: BatchDeps = {
    open: (service) => this.cards(service, { listed: true }),
    readOne: (input, service, open) => this.readOne(input, service, open),
    doneOne: (input, service) => this.doneOne(input, service),
  };

  private wait(ms: number): Promise<void> {
    return this.host.wait ? this.host.wait(ms) : new Promise((resolve) => setTimeout(resolve, ms));
  }

  private screensKept(): NonNullable<ConnectorHost["screens"]> {
    if (!this.host.screens) throw new ToolRefused("This first mate keeps no screens");
    return this.host.screens;
  }

  private readsCards(service: string): boolean {
    return this.store.get(service)?.abilities.includes("read") === true;
  }

  private answersCards(service: string): boolean {
    return this.store.get(service)?.abilities.includes("answer") === true;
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
    const task = await this.tasks.byKey(past.taskKey);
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
    if (cardVersion(open) !== version)
      throw new ToolConflict(
        `Card ${open.id} was redrawn since you read it, so nothing was pressed; read the card as it is now and choose again with its version`,
        version,
        { state: "open", ...this.detailOf(open, service) },
      );
    return open;
  }

  /** One card as `card` answers it; a batch passes the open cards it already read. */
  private async readOne(
    input: { card: string; full?: boolean; thread?: boolean },
    service: string,
    open?: Card[],
  ): Promise<Record<string, unknown>> {
    const client = this.projectOf(service) !== undefined;
    const found = (open ?? (await this.cards(service, { listed: true }))).find(
      (one) => one.id === input.card,
    );
    if (!found) {
      const past = await this.pastOf(input.card, service);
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
      ...this.detailOf(found, service, input.full === true),
      ...(input.thread && !client
        ? { thread: await this.host.dispatch("inf:cards:thread", [found.id]) }
        : {}),
    };
  }

  private async doneOne(input: DoneEntry, service: string): Promise<Record<string, unknown>> {
    const open = await this.cardAt(input.card, input.version, service);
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
    return { card: open.id, done: "yes", now: await this.stateOf(open.id, service) };
  }

  private async repos(): Promise<{ id: string; name: string; kind: string }[]> {
    return (await this.host.dispatch("inf:repos:list", [])) as {
      id: string;
      name: string;
      kind: string;
    }[];
  }

  private taskOf(key: string): Promise<TaskRow> {
    return this.tasks.taskOf(key);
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

  /** Says words to the first mate, as `talk_to_first_mate` does, and waits up to `seconds` for its reply. */
  private talk(caller: Caller, input: TalkHints & { words: string }, seconds: number) {
    return talkAndWait(
      {
        cards: () => this.cards(caller.service),
        lastTurn: () => this.host.dispatch("inf:conversation:last-turn", []),
        say: (words, hints) => this.say(words, hints),
        now: this.now,
        row: (card) => this.rowOf(card),
      },
      input,
      seconds,
    );
  }

  private async say(words: string, hints: TalkHints): Promise<void> {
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

  /** What a pushed first mate reply or crewmate report becomes on every channel of every connected service. */
  heard(payload: unknown): void {
    this.chat.heard(payload);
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
    const taskButtons: TaskButtonsReach = {
      host: this.host,
      taskOf: (key) => this.taskOf(key),
      grantsOf: (service) => this.store.get(service)?.grants ?? [],
    };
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
        run: (input: { card: string; full?: boolean; thread?: boolean }, caller) =>
          this.readOne(input, caller.service),
      }),
      t(readCardsTool(this.batchDeps)),
      t(usageTool(this.host)),
      t(
        cardMediaTool({
          host: this.host,
          projectOf: (service) => this.projectOf(service),
          openById: (id, service) => this.openById(id, service),
          pastOf: (id, service) => this.pastOf(id, service),
        }),
      ),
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
      ...taskReadTools(this.tasks, this.host).map(t),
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
      t(chooseTool(this.pressReach)),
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
        run: (input: DoneEntry, caller) => this.doneOne(input, caller.service),
      }),
      t(doneManyTool(this.batchDeps)),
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
      t(
        replyTool({
          host: this.host,
          openCard: (id, service) => this.openCard(id, service),
          answersCards: (service) => this.answersCards(service),
        }),
      ),
      t({
        name: "take_back",
        ability: "talk",
        description:
          "Take back a message the first mate has not picked up yet, by the message id talk_to_first_mate gave.",
        input: z.strictObject({ message: text(128) }),
        run: async (input: { message: string }) =>
          this.host.dispatch("inf:conversation:take-back", [{ askId: input.message }]),
      }),
      ...crewmateTools(taskButtons).map(t),
      ...chatTools(this.chat, this.store).map(t),
      t(taskButtonTool(taskButtons)),
      ...adminControlTools({
        dispatch: (channel, args, window, actor) =>
          this.host.dispatch(channel, args, window, actor),
        holds: (service, kind) =>
          this.store.get(service)?.grants.includes(kind as ConsentKind) === true,
        now: () => this.now(),
        moveSignIn: this.host.moveSignIn,
        record: this.host.record,
        ...this.host.admin,
        opens: (effect) => this.host.opens(effect),
        home: this.host.home,
      }).map((one) => t(one as unknown as Tool)),
      ...accountTools({
        setup: (op) => {
          // i18n-exempt: answered to the connected program, never shown to a person
          if (!this.host.accountSetup) throw new ToolRefused("No accounts are set up here.");
          return this.host.accountSetup(op, ((channel, args) =>
            this.host.dispatch(channel, args)) as SetupRequest);
        },
        holds: (service, kind) =>
          this.store.get(service)?.grants.includes(kind as ConsentKind) === true,
        record: this.host.record,
        keyFolder: this.host.keyFolder,
      }).map((one) => t(one as unknown as Tool)),
      t(
        newTaskTool({
          start: async (task) => {
            if (!this.host.startTask) throw new ToolRefused("This first mate starts no tasks here");
            return this.host.startTask(task);
          },
          repos: () => this.repos(),
          mayForce: (service) => this.store.mayForce(service),
          keyOf: async (id) =>
            ((await this.host.dispatch("inf:tasks:detail", [id])) as { key: string }).key,
        }),
      ),
      t(
        startTaskTool({
          taskOf: (key) => this.taskOf(key),
          mayForce: (service) => this.store.mayForce(service),
          launch: async (ask) => {
            if (!this.host.launchTask)
              throw new ToolRefused("This first mate starts no tasks here");
            return this.host.launchTask(ask);
          },
        }),
      ),
      t(
        moveTaskTool({
          taskOf: (key) => this.taskOf(key),
          mayForce: (service) => this.store.mayForce(service),
          move: async (ask) => {
            if (!this.host.moveTask) throw new ToolRefused("This first mate moves no tasks here");
            return this.host.moveTask(ask);
          },
        }),
      ),
      t(
        usageLanesTool({
          projectIdOf: async (name) => {
            const repoId = await repoOf(name, { repos: () => this.repos() });
            return this.host.projectOfRepo?.(repoId) ?? null;
          },
          lanes: (ask) => {
            if (!this.host.lanes) throw new ToolRefused("This first mate starts no tasks here");
            return this.host.lanes(ask);
          },
        }),
      ),
      ...screensTools({
        host: this.host,
        screens: () => this.screensKept(),
        readsCards: (service) => this.readsCards(service),
        cards: (service) => this.cards(service),
        openCard: (id, service) => this.openCard(id, service, {}),
        fullCard: (card, service) => this.detailOf(card, service, true),
        now: this.now,
      }).map(t),
      t(zoomTool(this.host, () => this.store.zoomOn())),
      ...screenMoveTools({
        dispatch: this.host.dispatch,
        on: () => this.store.moveOn(),
        reads: (service) => this.readsCards(service),
        seesCard: (card, service) => this.openCard(card, service, {}),
        seesTask: async (key) => (await this.taskOf(key)).key,
        refused: (message) => new ToolRefused(message),
      }).map(t),
      t({
        name: "screenshot",
        ability: "screens",
        description: screenshotDescription,
        input: z.strictObject({
          screen: text(80),
          words: text().optional(),
          to: task.optional(),
          wait_seconds: z.number().int().min(0).max(CALL_WAIT_SECONDS).optional(),
        }),
        run: (input: ScreenshotAsk, caller) =>
          screenshot(input, {
            service: caller.service,
            abilities: this.store.get(caller.service)?.abilities ?? [],
            screens: () => this.screensKept().list(),
            picture: this.host.picture,
            taskOf: (key) => this.taskOf(key),
            cards: () => this.cards(caller.service),
            steer: (id, words, image) =>
              this.host.dispatch("inf:task:steer", [id, words, { images: [image] }]) as Promise<{
                ok: boolean;
                text?: string;
              }>,
            talk: (words, image, card, seconds) =>
              this.talk(caller, { words, images: [image], ...(card ? { card } : {}) }, seconds),
            now: this.now,
            waitSeconds: CALL_WAIT_SECONDS,
          }),
      }),
      ...windowTools({
        host: this.host,
        zoomOn: () => this.store.zoomOn(),
        answersCards: (service) => this.answersCards(service),
        openCard: (id, service) => this.openCard(id, service),
        press: (service, input) => pressCard(this.pressReach, service, input),
      }).map(t),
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

  offered(tool: Tool): boolean {
    if (tool.switch === "usage") return this.store.usageOn();
    return tool.switch !== "batch" || this.store.batchOn();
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
    if (!this.offered(tool))
      throw new ToolRefused(
        tool.switch === "usage"
          ? USAGE_SWITCH_OFF
          : `${name} is switched off in Settings, Integrations, Connected services; use card and done, one card at a time, instead`,
      );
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
