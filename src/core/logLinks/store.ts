import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { LOG_LINK_NAME_MAX, type LogLinksView } from "@shared/logLinks";
import { z } from "zod";
import { writePrivate } from "../devices/identity";

export const LOG_LINKS_FILE = "log-links.json";

/** A key is 192 random bits as base64url: 32 characters, so anything else is no key. */
const KEY_SHAPE = /^[A-Za-z0-9_-]{32}$/;

/** A read moves the saved last-read time at most this often, so a page polling every 2 s does not rewrite the file each time. */
const LAST_READ_SAVE_MS = 60_000;

const savedSchema = z.object({
  version: z.literal(1),
  links: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      made: z.number(),
      lastRead: z.number().nullable(),
      digest: z.string().regex(/^[0-9a-f]{64}$/),
      /** The computer or phone whose browser took this link from a pass, by its id here (`LogPasses`). */
      device: z.string().optional(),
    }),
  ),
});
type SavedLink = z.infer<typeof savedSchema>["links"][number];

function digestOf(key: string): Buffer {
  return createHash("sha256").update(key).digest();
}

/**
 * The one writer of `log-links.json` in the data folder (docs/web-view.md,
 * "The log page"). A link keeps only the SHA-256 digest of its key, so the
 * file cannot open the page; the key leaves `make` once, to the press in
 * Settings that asked or the page that swapped a pass, and is never stored,
 * logged or listed.
 */
export class LogLinkStore {
  private links: SavedLink[];
  private readonly file: string;
  /** The last-read time each link's file copy holds. */
  private readonly saved = new Map<string, number | null>();

  constructor(
    dataDir: string,
    private readonly now: () => number = Date.now,
  ) {
    this.file = join(dataDir, LOG_LINKS_FILE);
    this.links = this.read();
    for (const link of this.links) this.saved.set(link.id, link.lastRead);
  }

  private read(): SavedLink[] {
    try {
      return savedSchema.parse(JSON.parse(readFileSync(this.file, "utf8"))).links;
    } catch {
      return [];
    }
  }

  private write(): void {
    mkdirSync(dirname(this.file), { recursive: true });
    writePrivate(this.file, JSON.stringify({ version: 1, links: this.links }));
    for (const link of this.links) this.saved.set(link.id, link.lastRead);
  }

  view(page: string | null = null): LogLinksView {
    return {
      page,
      links: this.links.map(({ id, name, made, lastRead }) => ({ id, name, made, lastRead })),
    };
  }

  /**
   * Makes a link for a device; answers its key, once. `device`, the id of the
   * computer or phone whose browser took it, replaces the link that device
   * took before in the same write, so opening the log there again leaves one.
   */
  make(name: string, device?: string): { id: string; key: string } {
    const clean = name.trim().slice(0, LOG_LINK_NAME_MAX);
    if (clean === "") throw new Error("A log link needs a device name.");
    const key = randomBytes(24).toString("base64url");
    const id = randomBytes(6).toString("hex");
    const before = this.links;
    const replaced = device === undefined ? [] : before.filter((link) => link.device === device);
    this.links = [
      ...before.filter((link) => !replaced.includes(link)),
      {
        id,
        name: clean,
        made: this.now(),
        lastRead: null,
        digest: digestOf(key).toString("hex"),
        ...(device === undefined ? {} : { device }),
      },
    ];
    try {
      this.write();
    } catch (caught) {
      this.links = before;
      throw caught;
    }
    for (const link of replaced) this.saved.delete(link.id);
    return { id, key };
  }

  end(id: string): boolean {
    const kept = this.links.filter((link) => link.id !== id);
    if (kept.length === this.links.length) return false;
    this.links = kept;
    this.saved.delete(id);
    this.write();
    return true;
  }

  /**
   * The link a presented key opens, noting that it read now; null for any
   * other key. Every stored digest is compared, so the time taken does not
   * say which link or how much of a key matched.
   */
  open(presented: string): { id: string } | null {
    if (!KEY_SHAPE.test(presented)) return null;
    const wanted = digestOf(presented);
    let found: SavedLink | undefined;
    for (const link of this.links) {
      if (timingSafeEqual(Buffer.from(link.digest, "hex"), wanted)) found = link;
    }
    if (!found) return null;
    const at = this.now();
    found.lastRead = at;
    const before = this.saved.get(found.id) ?? null;
    if (before === null || at - before >= LAST_READ_SAVE_MS) {
      try {
        this.write();
      } catch {
        // A read still answers when the folder will not take the time; it is saved at the next change.
      }
    }
    return { id: found.id };
  }
}
