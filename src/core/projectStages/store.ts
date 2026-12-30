import {
  DEFAULT_LADDER,
  DEFAULT_TRACKS,
  type Ladder,
  ladderSchema,
  type ProjectStages,
  ProjectStagesRefusal,
  projectStagesSchema,
  type TaskLink,
  type Track,
  taskLinkSchema,
  trackSchema,
} from "@shared/projectStages";
import { z } from "zod";
import type { SettingsStore } from "../storage/settingsStore";

/**
 * The saved facts of the project map (docs/project-stages.md): the shared
 * ladder, the tracks, and each project's goal, own gates, gate results and
 * task links. They are rows of the settings table under one prefix, written
 * through `SettingsStore.prefixed`, so a build that does not know them leaves
 * them alone. A row that fails its schema reads as absent, and is never
 * written over: a write that would not read back, or that would replace a
 * row this build cannot read, is refused in words.
 */

const OFF = "off";
const LADDER = "ladder";
const TRACKS = "tracks";
const projectKey = (projectId: string) => `p:${projectId}`;
const linksKey = (projectId: string) => `l:${projectId}`;

const linksSchema = z.record(z.string(), taskLinkSchema);
const tracksSchema = z.array(trackSchema).max(40);

type Rows = ReturnType<SettingsStore["prefixed"]>;

export class ProjectStagesStore {
  private readonly rows: Rows;

  /**
   * `changed` hears every row written or removed, with the project it belongs
   * to when it is one project's: what an open canvas reads again on.
   */
  constructor(
    settings: SettingsStore,
    private readonly changed: (projectId?: string) => void = () => {},
  ) {
    const rows = settings.prefixed("project-stages:");
    const projectOf = (key: string) => /^[pl]:(.+)$/.exec(key)?.[1];
    this.rows = {
      ...rows,
      set: (key, value) => {
        rows.set(key, value);
        this.changed(projectOf(key));
      },
      remove: (key) => {
        rows.remove(key);
        this.changed(projectOf(key));
      },
    };
  }

  private read<T>(key: string, schema: z.ZodType<T>): T | undefined {
    const parsed = schema.safeParse(this.rows.get(key));
    if (parsed.success) return parsed.data;
    if (this.rows.has(key)) console.warn(`[project-stages] ${key} is not readable and is ignored`);
    return undefined;
  }

  /** Whether a row exists, readable or not. */
  hasProject(projectId: string): boolean {
    return this.rows.has(projectKey(projectId));
  }

  removeProject(projectId: string): void {
    // i18n-exempt: names the row in a refusal served to the first mate and the crew
    this.refuseOverUnreadable(projectKey(projectId), projectStagesSchema, "project map");
    this.rows.remove(projectKey(projectId));
  }

  private refuseOverUnreadable<T>(key: string, schema: z.ZodType<T>, what: string): void {
    if (this.rows.has(key) && !schema.safeParse(this.rows.get(key)).success)
      throw new ProjectStagesRefusal(
        // i18n-exempt: a refusal served to the first mate and the crew
        `Not saved: the kept ${what} cannot be read by this build, and saving would replace it. Nothing changed.`,
      );
  }

  private write<T>(key: string, value: T, schema: z.ZodType<T>, what: string): void {
    const checked = schema.safeParse(value);
    if (!checked.success) {
      const issue = checked.error.issues[0];
      throw new ProjectStagesRefusal(
        // i18n-exempt: a refusal served to the first mate and the crew
        `Not saved: ${what} would not read back (${issue?.path.join(".") || "value"}: ${issue?.message}). Nothing changed.`,
      );
    }
    this.refuseOverUnreadable(key, schema, what);
    this.rows.set(key, checked.data);
  }

  /** The Project map setting: on unless a row says off, so every home starts on. */
  on(): boolean {
    return this.read(OFF, z.literal(true)) === undefined;
  }

  setOn(on: boolean): void {
    if (on) this.rows.remove(OFF);
    else this.rows.set(OFF, true);
  }

  ladder(): Ladder {
    return this.read(LADDER, ladderSchema) ?? DEFAULT_LADDER;
  }

  setLadder(ladder: Ladder): void {
    this.write(LADDER, ladder, ladderSchema, "ladder");
  }

  tracks(): Track[] {
    return this.read(TRACKS, tracksSchema) ?? DEFAULT_TRACKS;
  }

  setTracks(tracks: Track[]): void {
    this.write(TRACKS, tracks, tracksSchema, "tracks");
  }

  project(projectId: string): ProjectStages {
    return this.read(projectKey(projectId), projectStagesSchema) ?? projectStagesSchema.parse({});
  }

  /** The saved map, or nothing when the row is absent or this build cannot read it. */
  readableProject(projectId: string): ProjectStages | undefined {
    return this.read(projectKey(projectId), projectStagesSchema);
  }

  /** A map holding nothing is not kept, so a project that cleared everything reads as one with no row. */
  setProject(projectId: string, value: ProjectStages): void {
    if (
      !value.goal &&
      !value.track &&
      value.gates.length === 0 &&
      Object.keys(value.results).length === 0
    ) {
      this.removeProject(projectId);
      return;
    }
    // i18n-exempt: names the row in a refusal served to the first mate and the crew
    this.write(projectKey(projectId), value, projectStagesSchema, "project map");
  }

  /** Every project that has saved anything, by id. */
  projectIds(): string[] {
    const head = projectKey("");
    return this.rows
      .keys()
      .filter((key) => key.startsWith(head))
      .map((key) => key.slice(head.length));
  }

  links(projectId: string): Record<string, TaskLink> {
    return this.read(linksKey(projectId), linksSchema) ?? {};
  }

  setLinks(projectId: string, links: Record<string, TaskLink>): void {
    if (Object.keys(links).length === 0) {
      // i18n-exempt: names the row in a refusal served to the first mate and the crew
      this.refuseOverUnreadable(linksKey(projectId), linksSchema, "task links");
      this.rows.remove(linksKey(projectId));
      // i18n-exempt: names the row in a refusal served to the first mate and the crew
    } else this.write(linksKey(projectId), links, linksSchema, "task links");
  }
}
