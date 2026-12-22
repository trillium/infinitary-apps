import {
  DEFAULT_LADDER,
  DEFAULT_TRACKS,
  type Ladder,
  ladderSchema,
  type ProjectStages,
  projectStagesSchema,
  type TaskLink,
  type Track,
  taskLinkSchema,
  trackSchema,
} from "@shared/projectStages";
import { z } from "zod";
import type { AppDatabase } from "../storage/db";

/**
 * The saved facts of the project map (docs/project-stages.md): the shared
 * ladder, the tracks, and each project's goal, own gates, gate results and
 * task links. They live as rows of the `settings` table under one prefix, so
 * a build that does not know them leaves them alone, and this class is their
 * one writer. A row that fails its schema reads as absent, never as a crash.
 */

const PREFIX = "project-stages:";
const OFF = `${PREFIX}off`;
const LADDER = `${PREFIX}ladder`;
const TRACKS = `${PREFIX}tracks`;
const projectKey = (projectId: string) => `${PREFIX}p:${projectId}`;
const linksKey = (projectId: string) => `${PREFIX}l:${projectId}`;

const linksSchema = z.record(z.string(), taskLinkSchema);

export class ProjectStagesStore {
  constructor(private readonly db: AppDatabase) {}

  private read<T>(key: string, schema: z.ZodType<T>): T | undefined {
    const row = this.db
      // i18n-exempt: SQL, never shown to a person
      .prepare("SELECT value FROM settings WHERE key = ?")
      .get(key) as { value: string } | undefined;
    if (!row) return undefined;
    try {
      const parsed = schema.safeParse(JSON.parse(row.value));
      if (parsed.success) return parsed.data;
      console.warn(`[project-stages] ${key} is not readable and is ignored`);
    } catch {
      console.warn(`[project-stages] ${key} is not readable and is ignored`);
    }
    return undefined;
  }

  private write(key: string, value: unknown): void {
    this.db
      .prepare(
        // i18n-exempt: SQL, never shown to a person
        "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      )
      .run(key, JSON.stringify(value));
  }

  private remove(key: string): void {
    // i18n-exempt: SQL, never shown to a person
    this.db.prepare("DELETE FROM settings WHERE key = ?").run(key);
  }

  /** The Project map setting: on unless a row says off, so every home starts on. */
  on(): boolean {
    return this.read(OFF, z.literal(true)) === undefined;
  }

  setOn(on: boolean): void {
    if (on) this.remove(OFF);
    else this.write(OFF, true);
  }

  ladder(): Ladder {
    return this.read(LADDER, ladderSchema) ?? DEFAULT_LADDER;
  }

  setLadder(ladder: Ladder): void {
    this.write(LADDER, ladder);
  }

  tracks(): Track[] {
    return this.read(TRACKS, z.array(trackSchema).max(40)) ?? DEFAULT_TRACKS;
  }

  setTracks(tracks: Track[]): void {
    this.write(TRACKS, tracks);
  }

  project(projectId: string): ProjectStages {
    return this.read(projectKey(projectId), projectStagesSchema) ?? projectStagesSchema.parse({});
  }

  setProject(projectId: string, value: ProjectStages): void {
    this.write(projectKey(projectId), value);
  }

  /** Every project that has saved anything, by id. */
  projectIds(): string[] {
    const rows = this.db
      // i18n-exempt: SQL, never shown to a person
      .prepare("SELECT key FROM settings WHERE key LIKE ?")
      .all(`${projectKey("")}%`) as { key: string }[];
    return rows.map((row) => row.key.slice(projectKey("").length));
  }

  links(projectId: string): Record<string, TaskLink> {
    return this.read(linksKey(projectId), linksSchema) ?? {};
  }

  setLinks(projectId: string, links: Record<string, TaskLink>): void {
    if (Object.keys(links).length === 0) this.remove(linksKey(projectId));
    else this.write(linksKey(projectId), links);
  }
}
