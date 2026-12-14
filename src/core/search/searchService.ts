import {
  SEARCH_LIMIT_DEFAULT,
  SEARCH_LIMIT_MAX,
  SEARCH_SNIPPET_MAX,
  type SearchAnswer,
  type SearchArgs,
  type SearchRow,
} from "@shared/search";
import type { RecordReader } from "../recordReads/recordReader";

/** How long the indexer rests when nothing is waiting; a change shows up in a search within this and a slice. */
export const SEARCH_TICK_MS = 2_000;
/** The longest one indexing slice holds the record process. */
export const SEARCH_SLICE_MS = 40;
/** After a failed slice, how long before the next. */
const SEARCH_RETRY_MS = 15_000;

type KnowledgeFinder = {
  find(
    query: string,
    limit: number,
    range: { since?: number; until?: number },
  ): { id: string; title: string; at: number; named: boolean; snippet: string }[];
};

export type SearchDeps = {
  reader: RecordReader;
  projects: () => readonly { id: string; key: string; name: string }[];
  /** The captain's knowledge, where this build keeps it. */
  knowledge: () => KnowledgeFinder | undefined;
  log?: (message: string) => void;
};

type Ranked = SearchRow & { named: boolean };

/**
 * The one search over cards, tasks and knowledge (docs/search.md). The
 * record process keeps and reads the index; this owner paces its indexer,
 * adds the knowledge rows and puts the three in one order: a title hit
 * before a body hit, then newer first.
 */
export class SearchService {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private stopped = true;

  constructor(private readonly deps: SearchDeps) {}

  start(): void {
    if (!this.stopped || !this.deps.reader.searchable) return;
    this.stopped = false;
    this.schedule(0);
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
  }

  /** Deletes the index file (the Settings purge); the next slices rebuild it from what the record then holds. */
  async purge(): Promise<void> {
    if (!this.deps.reader.searchable) return;
    await this.deps.reader
      .searchPurge()
      // i18n-exempt: a log line for the developer, never shown in the window
      .catch((error) => this.deps.log?.(`search purge: ${error}`));
  }

  private schedule(ms: number): void {
    if (this.stopped) return;
    this.timer = setTimeout(() => void this.tick(), ms);
    this.timer.unref?.();
  }

  private async tick(): Promise<void> {
    let next = SEARCH_TICK_MS;
    try {
      const { more } = await this.deps.reader.searchStep(SEARCH_SLICE_MS);
      if (more) next = 0;
    } catch (error) {
      // i18n-exempt: a log line for the developer, never shown in the window
      this.deps.log?.(`search index: ${error}`);
      next = SEARCH_RETRY_MS;
    }
    this.schedule(next);
  }

  async read(args: SearchArgs): Promise<SearchAnswer> {
    const limit = Math.min(args.limit ?? SEARCH_LIMIT_DEFAULT, SEARCH_LIMIT_MAX);
    const offset = decodeCursor(args.cursor);
    const kinds = args.kinds?.length ? args.kinds : (["card", "task", "knowledge"] as const);
    const projects = this.deps.projects();
    const wanted = args.project?.trim().toLowerCase();
    const project = wanted
      ? projects.find(
          (each) =>
            each.id.toLowerCase() === wanted ||
            each.key.toLowerCase() === wanted ||
            each.name.toLowerCase() === wanted,
        )
      : undefined;
    // A project that names none is not "every project": nothing is in it.
    if (wanted && !project) return { rows: [], total: 0, next: null, building: false };
    const nameOf = (id: string | null) =>
      id ? (projects.find((each) => each.id === id)?.name ?? null) : null;
    const window = offset + limit;
    const ranked: Ranked[] = [];
    let total = 0;
    let building = false;
    // An entry belongs to no project and keeps no open or closed state, so a filter on either leaves it out.
    const knowledge = this.deps.knowledge();
    let knowledgeHits = 0;
    if (
      kinds.includes("knowledge") &&
      knowledge &&
      !project &&
      !args.state?.match(/^(open|closed)$/)
    ) {
      // One more than the window, so a further page shows in the total and the cursor.
      const range = {
        ...(args.since !== undefined ? { since: args.since } : {}),
        ...(args.until !== undefined ? { until: args.until } : {}),
      };
      for (const hit of knowledge.find(args.words, window + 1, range)) {
        total += 1;
        knowledgeHits += 1;
        ranked.push({
          kind: "knowledge",
          id: hit.id,
          key: null,
          title: hit.title,
          state: "active",
          project: null,
          when: hit.at,
          where: hit.named ? "title" : "body",
          snippet: hit.snippet.slice(0, SEARCH_SNIPPET_MAX),
          named: hit.named,
        });
      }
    }
    if (kinds.some((kind) => kind !== "knowledge") && this.deps.reader.searchable) {
      const found = await this.deps.reader.search({
        words: args.words,
        kinds,
        ...(args.state ? { state: args.state } : {}),
        ...(project ? { projectId: project.id } : {}),
        ...(args.since !== undefined ? { since: args.since } : {}),
        ...(args.until !== undefined ? { until: args.until } : {}),
        window,
        // A knowledge row ahead of an index row moves it one place later, so text starts that much earlier than the page.
        textFrom: Math.max(0, offset - knowledgeHits),
      });
      building = found.building;
      total += found.total;
      for (const hit of found.hits)
        ranked.push({
          kind: hit.kind,
          id: hit.id,
          key: hit.key,
          title: hit.title,
          state: hit.state,
          project: nameOf(hit.projectId),
          when: hit.at,
          where: hit.where,
          snippet: hit.snippet,
          named: hit.titleHit,
        });
    }
    ranked.sort((a, b) => Number(b.named) - Number(a.named) || (b.when ?? 0) - (a.when ?? 0));
    const page = ranked.slice(offset, offset + limit).map(({ named: _named, ...row }) => row);
    const next = offset + limit < total ? encodeCursor(offset + limit) : null;
    return { rows: page, total, next, building };
  }
}

function encodeCursor(offset: number): string {
  return Buffer.from(`o${offset}`).toString("base64url");
}

function decodeCursor(cursor: string | undefined): number {
  if (!cursor) return 0;
  const match = /^o(\d{1,6})$/.exec(Buffer.from(cursor, "base64url").toString());
  return match ? Number(match[1]) : 0;
}

/** The home's search, over its record, projects and knowledge. */
export function homeSearch(
  reader: RecordReader,
  projects: { list(): readonly { id: string; key: string; name: string }[] },
  knowledge: { window?: KnowledgeFinder } | undefined,
): SearchService {
  return new SearchService({
    reader,
    projects: () => projects.list(),
    knowledge: () => knowledge?.window,
  });
}
