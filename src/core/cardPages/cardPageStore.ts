import { randomBytes } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { CARD_PAGE_KEY_BYTES } from "@shared/cardPages";
import { z } from "zod";

/** The pages' one file, in the data folder. */
export const CARD_PAGES_FILE = "card-pages.json";

const pageSchema = z.object({
  id: z.string(),
  title: z.string(),
  why: z.string().optional(),
  cardIds: z.array(z.string()),
  /** The task that gathered it: a task id, or `firstmate`. */
  taskId: z.string(),
  madeAt: z.number(),
  endedAt: z.number().optional(),
  /** 192 bits, base64url; gone once the page ends, so a dead address stays dead. */
  key: z.string().optional(),
});
export type CardPage = z.infer<typeof pageSchema>;

const fileSchema = z.object({ version: z.literal(1), pages: z.array(pageSchema) });

/**
 * The card pages the home keeps (`docs/card-pages.md`). The one writer of its
 * file, mode 0600: nothing else opens it, and `addressKey` is the only way a
 * key leaves it, to the page's own address builder.
 */
export class CardPageStore {
  private pages: CardPage[];
  private readonly file: string;

  constructor(dataDir: string) {
    this.file = join(dataDir, CARD_PAGES_FILE);
    this.pages = this.read();
  }

  private read(): CardPage[] {
    try {
      const parsed = fileSchema.safeParse(JSON.parse(readFileSync(this.file, "utf8")));
      return parsed.success ? parsed.data.pages : [];
    } catch {
      return [];
    }
  }

  private write(): void {
    mkdirSync(dirname(this.file), { recursive: true });
    const next = `${this.file}.next`;
    writeFileSync(next, `${JSON.stringify({ version: 1, pages: this.pages })}\n`, { mode: 0o600 });
    chmodSync(next, 0o600);
    renameSync(next, this.file);
  }

  /** Every page, with no key: the shape every reader outside the address builder gets. */
  list(): CardPage[] {
    return this.pages.map(({ key: _key, ...page }) => page);
  }

  live(): CardPage[] {
    return this.list().filter((page) => page.endedAt === undefined);
  }

  get(id: string): CardPage | undefined {
    return this.list().find((page) => page.id === id);
  }

  create(page: Omit<CardPage, "key" | "endedAt">): CardPage {
    const made: CardPage = { ...page, key: randomBytes(CARD_PAGE_KEY_BYTES).toString("base64url") };
    this.pages.push(made);
    this.write();
    const { key: _key, ...open } = made;
    return open;
  }

  revise(id: string, change: Pick<CardPage, "title" | "why">): void {
    const page = this.pages.find((entry) => entry.id === id && entry.endedAt === undefined);
    if (!page) return;
    page.title = change.title;
    if (change.why === undefined) delete page.why;
    else page.why = change.why;
    this.write();
  }

  end(id: string, at: number): boolean {
    const page = this.pages.find((entry) => entry.id === id && entry.endedAt === undefined);
    if (!page) return false;
    page.endedAt = at;
    delete page.key;
    this.write();
    return true;
  }

  /** A live page's key, for its address alone. */
  addressKey(id: string): string | undefined {
    return this.pages.find((entry) => entry.id === id && entry.endedAt === undefined)?.key;
  }
}
