import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import {
  type ShareDepth,
  type ShareScope,
  shareDepthSchema,
  shareScopeSchema,
} from "@shared/shareLinks";
import { z } from "zod";
import { writePrivate } from "../devices/identity";

/**
 * The captain's share links (docs/share-links.md), kept in one 0600 file in
 * a 0700 folder. This store is its one writer: the share card's Create link,
 * Remove, and an open's count. A key is 32 random bytes; a supplied key is
 * matched by its digest in constant time, so how long a wrong key takes
 * says nothing of the right one.
 */

const KEY = /^[A-Za-z0-9_-]{43}$/;

const linkRecordSchema = z.strictObject({
  id: z.string().regex(/^[0-9a-f]{16}$/),
  key: z.string().regex(KEY),
  scope: shareScopeSchema,
  forWhom: z.string().min(1),
  depth: shareDepthSchema,
  createdAt: z.number(),
  endsAt: z.number().nullable(),
  opens: z.number().int().nonnegative(),
  lastOpenedAt: z.number().nullable(),
});
export type ShareLinkRecord = z.infer<typeof linkRecordSchema>;

const fileSchema = z.strictObject({ version: z.literal(1), links: z.array(linkRecordSchema) });

const digestOf = (key: string): Buffer => createHash("sha256").update(key, "utf8").digest();

export class ShareStore {
  private links: ShareLinkRecord[];
  private readonly digests = new Map<string, Buffer>();

  constructor(private readonly file: string) {
    this.links = readLinks(file);
    for (const link of this.links) this.digests.set(link.id, digestOf(link.key));
  }

  /** Every link, newest first. */
  list(): ShareLinkRecord[] {
    return [...this.links].sort((a, b) => b.createdAt - a.createdAt);
  }

  get(id: string): ShareLinkRecord | undefined {
    return this.links.find((link) => link.id === id);
  }

  add(link: {
    scope: ShareScope;
    forWhom: string;
    depth: ShareDepth;
    endsAt: number | null;
    at: number;
  }): ShareLinkRecord {
    const record: ShareLinkRecord = {
      id: randomBytes(8).toString("hex"),
      key: randomBytes(32).toString("base64url"),
      scope: link.scope,
      forWhom: link.forWhom,
      depth: link.depth,
      createdAt: link.at,
      endsAt: link.endsAt,
      opens: 0,
      lastOpenedAt: null,
    };
    this.links = [...this.links, record];
    this.digests.set(record.id, digestOf(record.key));
    this.write();
    return record;
  }

  /** Ends a link at once; false when no link has that id. */
  remove(id: string): boolean {
    const kept = this.links.filter((link) => link.id !== id);
    if (kept.length === this.links.length) return false;
    this.links = kept;
    this.digests.delete(id);
    this.write();
    return true;
  }

  /**
   * The link a supplied key opens, ended or not. Every link's digest is
   * compared, whether or not an earlier one matched.
   */
  byKey(supplied: string): ShareLinkRecord | undefined {
    if (!KEY.test(supplied)) return undefined;
    const digest = digestOf(supplied);
    let found: ShareLinkRecord | undefined;
    for (const link of this.links) {
      const kept = this.digests.get(link.id);
      if (kept && timingSafeEqual(kept, digest) && !found) found = link;
    }
    return found;
  }

  /** Counts one open of a link's page. */
  noteOpen(id: string, at: number): void {
    const link = this.get(id);
    if (!link) return;
    this.links = this.links.map((entry) =>
      entry.id === id ? { ...entry, opens: entry.opens + 1, lastOpenedAt: at } : entry,
    );
    this.write();
  }

  private write(): void {
    const folder = dirname(this.file);
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    chmodSync(folder, 0o700);
    writePrivate(this.file, `${JSON.stringify({ version: 1, links: this.links })}\n`);
  }
}

/** The kept links; a missing or unreadable file keeps none. */
function readLinks(file: string): ShareLinkRecord[] {
  try {
    const parsed = fileSchema.safeParse(JSON.parse(readFileSync(file, "utf8")));
    return parsed.success ? parsed.data.links : [];
  } catch {
    return [];
  }
}
