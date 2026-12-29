import { createHash } from "node:crypto";
import {
  CARD_SEARCH_PAGE,
  type CardSearchAnswer,
  type CardSearchRequest,
  type CardSearchRow,
  type CardsListOptions,
} from "@shared/cardSearch";
import type { Card } from "@shared/cards";
import { cardWords } from "@shared/cardWords";
import { z } from "zod";
import type { RecordReader } from "../recordReads/recordReader";
import {
  type CardCondition,
  type CardFacts,
  CardSearchError,
  couldMatch,
  meets,
  namesField,
  readCardFilter,
  resolveCardFilter,
  withOpenDefault,
} from "../storage/cardFilter";
import {
  type CardPosition,
  cardsNamedByTask,
  cardUpdatedAt,
  type EndedCard,
  type EndedCardRead,
  type EndedCards,
  selectEndedCards,
} from "../storage/cardSelection";
import type { AppDatabase } from "../storage/db";
import type { TaskService } from "../tasks/taskService";
import type { CardService } from "./cardService";

type Found = CardPosition & { row: Omit<CardSearchRow, "task">; taskId?: string };
type Within = NonNullable<CardSearchRequest["within"]>;

const cursorSchema = z.tuple([z.number().int(), z.string(), z.string()]);

const newestFirst = (a: CardPosition, b: CardPosition) =>
  b.at - a.at || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);

/**
 * One search over open and ended cards with a JSON filter (docs/connector.md,
 * "Searching cards"). Open cards are tested as the stack draws them, so the
 * version a row carries is the one a press must name; ended ones are walked
 * in the record process, slice by slice, and the two are merged newest first.
 */
export class CardSearch {
  constructor(
    private readonly options: {
      db: AppDatabase;
      tasks: Pick<TaskService, "get" | "resolve" | "projects">;
      /** The stack the views draw (`EndedCards.stack`); an ended card it still shows is read as ended. */
      stack: (options: CardsListOptions) => readonly Card[];
      /** Walks ended cards off the main thread; absent, they are walked here. */
      reader?: Pick<RecordReader, "endedCards"> | undefined;
    },
  ) {}

  async search(request: CardSearchRequest): Promise<CardSearchAnswer> {
    const { within } = request;
    const limit = request.limit ?? CARD_SEARCH_PAGE;
    const written = readCardFilter(request.filter);
    if (within) refuseCrewFields(written);
    const filter = createHash("sha256")
      .update(JSON.stringify([written, within?.project ?? null]))
      .digest("base64url")
      .slice(0, 16);
    const after = request.cursor === undefined ? undefined : readCursor(request.cursor, filter);
    const { condition: asked, openOnly } = withOpenDefault(written);
    const condition = resolveCardFilter(asked, {
      task: (name) => this.task(name, within),
      project: (name) => this.project(name),
    });
    // One past the page says whether another page follows.
    const wanted = limit + 1;
    // With no filter the search pages through what `cards` lists.
    const listed = request.filter !== undefined;
    const open = couldMatch(condition, true)
      ? this.open(this.options.stack({ listed }), condition, within, after)
      : [];
    const ended = couldMatch(condition, false)
      ? await this.ended(condition, within, after, wanted)
      : [];
    // A card that ended while the walk ran is on both sides; it has ended.
    const endedIds = new Set(ended.map((one) => one.id));
    const found = [...open.filter((one) => !endedIds.has(one.id)), ...ended].sort(newestFirst);
    const page = found.slice(0, limit);
    const last = page.at(-1);
    return {
      cards: page.map(({ row, taskId }) => {
        const task = taskId === undefined ? undefined : this.options.tasks.get(taskId)?.key;
        return { ...row, ...(task ? { task } : {}) };
      }),
      ...(found.length > limit && last
        ? {
            next: Buffer.from(JSON.stringify([last.at, last.id, filter])).toString("base64url"),
          }
        : {}),
      ...(openOnly && request.filter !== undefined ? { openOnly } : {}),
    };
  }

  private open(
    stack: readonly Card[],
    condition: CardCondition,
    within: Within | undefined,
    after: CardPosition | undefined,
  ): Found[] {
    const readable = within && new Set(within.open);
    return stack.flatMap((card): Found[] => {
      const place = { at: card.createdAt, id: card.id };
      if (card.ended || (readable && !readable.has(card.id))) return [];
      if (after && newestFirst(after, place) >= 0) return [];
      let changed: number | undefined;
      const updated = () => {
        changed ??= cardUpdatedAt(this.options.db, card.id, card.createdAt, !within);
        return changed;
      };
      const facts: CardFacts = {
        id: card.id,
        open: true,
        title: card.title,
        from: () => card.author,
        ...(card.taskId ? { taskId: card.taskId } : {}),
        created: card.createdAt,
        updated,
        words: () => cardWords(card.body),
        projectId: () =>
          (card.taskId && this.options.tasks.get(card.taskId)?.projectId) || undefined,
        screenStep: () => card.screenStep,
      };
      if (!meets(facts, condition)) return [];
      return [
        {
          ...place,
          row: {
            id: card.id,
            title: card.title,
            status: "open",
            from: card.author,
            created: card.createdAt,
            updated: updated(),
            ...(card.offerId ? { offerId: card.offerId } : {}),
            ...(card.lifecycleId ? { lifecycleId: card.lifecycleId } : {}),
            ...(card.screenStep ? { screenStep: card.screenStep } : {}),
          },
          ...(card.taskId ? { taskId: card.taskId } : {}),
        },
      ];
    });
  }

  private async ended(
    condition: CardCondition,
    within: Within | undefined,
    after: CardPosition | undefined,
    wanted: number,
  ): Promise<Found[]> {
    const { db, reader } = this.options;
    const read = (input: EndedCardRead): EndedCards | Promise<EndedCards> =>
      reader ? reader.endedCards(input) : selectEndedCards(db, input);
    const found: EndedCard[] = [];
    let from = after;
    do {
      const slice = await read({
        condition,
        ...(within ? { projectId: within.project } : {}),
        ...(from ? { after: from } : {}),
        limit: wanted - found.length,
      });
      found.push(...slice.cards);
      from = slice.next;
    } while (from && found.length < wanted);
    return found.map(({ taskId, ...row }) => ({
      at: row.ended,
      id: row.id,
      row: { ...row, status: "closed" },
      ...(taskId ? { taskId } : {}),
    }));
  }

  /** A program limited to one project hears the same words for another project's task as for none. */
  private task(written: string, within: Within | undefined): { task: string; cards?: string[] } {
    const task = this.options.tasks.resolve(written);
    if (!task || (within && task.projectId !== within.project))
      throw new CardSearchError(
        `No task ${written}; tasks searches every task by its key or words`,
      );
    return {
      task: task.id,
      ...(within ? {} : { cards: cardsNamedByTask(this.options.db, task.id) }),
    };
  }

  private project(written: string): string {
    const { projects } = this.options.tasks;
    const project = projects.byKeyOrName(written) ?? projects.get(written);
    if (!project)
      throw new CardSearchError(
        `No project ${written}; give a project's key, the letters its tasks' keys start with, or its name`,
      );
    return project.id;
  }
}

/** A program limited to one project reads no author, and no project but its own (docs/connector.md, "A client of one project"). */
function refuseCrewFields(filter: CardCondition): void {
  for (const field of ["from", "project"] as const)
    if (namesField(filter, field))
      throw new CardSearchError(
        `filter: ${field} is not a field a program limited to one project may search by; every card it finds is its project's`,
      );
}

export function homeCardSearch(
  db: AppDatabase,
  tasks: TaskService,
  cards: CardService,
  reader: RecordReader,
): CardSearch {
  return new CardSearch({
    db,
    tasks,
    stack: (options) => cards.ended.stack(options),
    reader: reader.available ? reader : undefined,
  });
}

function readCursor(cursor: string, filter: string): CardPosition {
  let raw: unknown;
  try {
    raw = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  } catch {
    raw = undefined;
  }
  const read = cursorSchema.safeParse(raw);
  if (!read.success)
    throw new CardSearchError(
      "cursor is not one this search gave; send the one its last page answered, or none to start again",
    );
  const [at, id, of] = read.data;
  if (of !== filter)
    throw new CardSearchError(
      "cursor belongs to another filter; send it with the filter of the page it came from, or leave it out to start again",
    );
  return { at, id };
}
