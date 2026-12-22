import { z } from "zod";

/**
 * What the host where a project lives says of who may read it and its
 * license (docs/opencode-client.md, "Models that train on prompts").
 * `license` is the host's own identifier: an SPDX id on GitHub ("MIT"), the
 * lowercase form GitLab keeps ("mit"); null when the host detected none.
 */
export type ProjectLicense = {
  visibility: "public" | "private" | "internal";
  license: string | null;
};

/** The one license whose public projects open work to models that train on prompts. */
const OPEN_LICENSE = "MIT";

const githubRepoSchema = z.object({
  visibility: z.enum(["public", "private", "internal"]),
  license: z.object({ spdx_id: z.string().nullable() }).nullable().optional(),
});

/** GitHub's repository answer (`GET /repos/{owner}/{repo}`). */
export function githubProjectLicense(value: unknown): ProjectLicense | undefined {
  const parsed = githubRepoSchema.safeParse(value);
  if (!parsed.success) return undefined;
  return {
    visibility: parsed.data.visibility,
    license: parsed.data.license?.spdx_id ?? null,
  };
}

const gitlabProjectSchema = z.object({
  visibility: z.enum(["public", "private", "internal"]),
  license: z.object({ key: z.string() }).nullable().optional(),
});

/** GitLab's project answer read with its license (`GET /projects/:id?license=true`). */
export function gitlabProjectLicense(value: unknown): ProjectLicense | undefined {
  const parsed = gitlabProjectSchema.safeParse(value);
  if (!parsed.success) return undefined;
  return {
    visibility: parsed.data.visibility,
    license: parsed.data.license?.key ?? null,
  };
}

/** Anyone may read it, and its host names its license MIT. */
export function isOpenProject(project: ProjectLicense): boolean {
  return project.visibility === "public" && project.license?.toUpperCase() === OPEN_LICENSE;
}

/** A task's project as `OpenProjects` reads it: one key per project, and its host's answer. */
export type LicensedProject = {
  key: string;
  /** Undefined where the host keeps no license fact (Bitbucket, a plain Git host, none). */
  read: () => Promise<ProjectLicense | undefined>;
};

/** A verdict stays this long before the next routing asks the host again. */
const KEEP_MS = 10 * 60 * 1000;
/** A failed read counts as not open, and is asked again sooner. */
const FAILED_KEEP_MS = 60 * 1000;
/** Routing waits this long for a first answer; a later one serves the next routing. */
const WAIT_MS = 5_000;

/**
 * Which tasks' projects are open source: public, with a license their host
 * names MIT. Routing asks before it reads (`ask`), then reads the kept verdict
 * at once (`open`). Unknown is never open: a task with no project, a project
 * whose host keeps no license, a read that failed or has not answered yet.
 */
export class OpenProjects {
  private readonly verdicts = new Map<string, { open: boolean; at: number; keep: number }>();
  private readonly reading = new Map<string, Promise<void>>();
  private changes = 0;

  constructor(
    private readonly options: {
      projectOf: (taskId: string) => LicensedProject | undefined;
      now: () => number;
      waitMs?: number;
    },
  ) {}

  async ask(taskId: string | undefined): Promise<void> {
    if (taskId === undefined) return;
    const project = this.options.projectOf(taskId);
    if (!project) return;
    const kept = this.verdicts.get(project.key);
    if (kept && this.options.now() - kept.at < kept.keep) return;
    const read = this.reading.get(project.key) ?? this.read(project);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const waited = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, this.options.waitMs ?? WAIT_MS);
      timer.unref?.();
    });
    await Promise.race([read, waited]);
    clearTimeout(timer);
  }

  open(taskId: string | undefined): boolean {
    if (taskId === undefined) return false;
    const project = this.options.projectOf(taskId);
    return project !== undefined && this.verdicts.get(project.key)?.open === true;
  }

  /** Moves whenever a project's verdict changes, so a task waiting on routing looks again. */
  state(): number {
    return this.changes;
  }

  private read(project: LicensedProject): Promise<void> {
    const read = Promise.resolve()
      .then(() => project.read())
      .then(
        (license) =>
          this.keep(project.key, license !== undefined && isOpenProject(license), KEEP_MS),
        () => this.keep(project.key, false, FAILED_KEEP_MS),
      )
      .finally(() => this.reading.delete(project.key));
    this.reading.set(project.key, read);
    return read;
  }

  private keep(key: string, open: boolean, keep: number): void {
    // Unknown already reads as not open, so only a move to or from open counts.
    if ((this.verdicts.get(key)?.open === true) !== open) this.changes += 1;
    this.verdicts.set(key, { open, at: this.options.now(), keep });
  }
}
