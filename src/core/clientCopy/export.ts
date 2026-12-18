import { lstatSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, extname, isAbsolute, join, relative, resolve } from "node:path";
import { CLIENT_COPY_AUTHORS } from "@shared/clientCopy";
import { CLIENT_COPY_PAGE_MAX_CHARS } from "@shared/work";
import { type AppPaths, crewmateCardPicturesDir } from "../paths";
import type { CardStore } from "../storage/cardStore";
import type { ProjectRecord } from "../storage/projectStore";
import type { TaskService } from "../tasks/taskService";
import { buildClientCopy } from "./projection";
import { renderClientCopy } from "./render";

/** What `infinitary-client-copy-axi` answers: text for a crewmate, or a refusal that says what passes. */
export type ClientCopyAnswer = {
  text?: string;
  data?: Record<string, unknown>;
  refused?: "invalid" | "refused";
};

export type TaskClientCopy = {
  export(input: {
    project: string;
    out: string;
    cwd: string;
    title?: string;
  }): Promise<ClientCopyAnswer>;
};

/** What the home answers for one project's page: its HTML and task count, or a refusal. */
export type ClientCopyPage = {
  html?: string;
  tasks?: number;
  text?: string;
  refused?: "invalid" | "refused";
};

/** The home's page for a computer that runs work, asked each time (`inf:work:client-copy`). */
export type ClientCopyPageOfHome = {
  page(input: { project: string; title?: string }, signal?: AbortSignal): Promise<ClientCopyPage>;
};

export type ClientCopyDeps = {
  tasks: Pick<TaskService, "inProject" | "timeline" | "changesFor" | "projects">;
  cards: Pick<CardStore, "closedIdsForTask" | "past" | "listOpen">;
  paths: AppPaths;
  /** The app's own look as a stylesheet; the renderer's files are the host's to read, not the core's. */
  style: () => string;
};

// i18n-exempt: this command's answers are read by a crewmate, in English
const REFUSED = "Refused.";

const refuse = (text: string, refused: "invalid" | "refused" = "refused"): ClientCopyAnswer => ({
  text,
  refused,
});

function findProject(
  deps: ClientCopyDeps,
  named: string,
): { project: ProjectRecord } | { answer: ClientCopyAnswer } {
  const wanted = named.trim().toLowerCase();
  const found = deps.tasks.projects
    .list()
    .filter(
      (project) =>
        project.archivedAt === null &&
        (project.name.toLowerCase() === wanted || project.key.toLowerCase() === wanted),
    );
  // i18n-exempt: this command's answers are read by a crewmate, in English
  if (found.length === 0) return { answer: refuse(`No project is named ${named}.`, "invalid") };
  // i18n-exempt: this command's answers are read by a crewmate, in English
  if (found.length > 1)
    return { answer: refuse(`More than one project is named ${named}; give its key.`, "invalid") };
  return { project: found[0] as ProjectRecord };
}

/** A card picture's bytes from the card pictures folder of its task, or nothing when the file is gone. */
export function pictureReader(paths: AppPaths) {
  return (taskId: string, fileName: string): Buffer | undefined => {
    try {
      return readFileSync(join(crewmateCardPicturesDir(paths, taskId), fileName));
    } catch {
      return undefined;
    }
  };
}

/**
 * The file a copy is written to: a `.html` path inside the bound folder (the
 * crewmate's shell's, or an agent's own working folder), never through a link
 * out of it, replacing at most a regular file.
 */
export function targetOf(
  out: string,
  cwd: string,
  /** What the refusal calls the bound: the command's shell, or a tool's working folder. */
  // i18n-exempt: this command's answers are read by a crewmate, in English
  where = "the folder your shell is in",
): string | ClientCopyAnswer {
  if (extname(out).toLowerCase() !== ".html")
    // i18n-exempt: this command's answers are read by a crewmate, in English
    return refuse("Name an .html file with --out.", "invalid");
  const target = isAbsolute(out) ? out : resolve(cwd, out);
  try {
    const folder = realpathSync(dirname(target));
    const inside = relative(realpathSync(cwd), folder);
    if (inside.startsWith("..") || isAbsolute(inside))
      // i18n-exempt: this command's answers are read by a crewmate, in English
      return refuse(`Write the copy inside ${where}.`, "refused");
    let existing: ReturnType<typeof lstatSync> | undefined;
    try {
      existing = lstatSync(target);
    } catch {
      existing = undefined;
    }
    // i18n-exempt: this command's answers are read by a crewmate, in English
    if (existing && !existing.isFile())
      return refuse("--out names something that is not a plain file.", "refused");
    return join(folder, target.slice(dirname(target).length + 1));
  } catch {
    // i18n-exempt: this command's answers are read by a crewmate, in English
    return refuse("The folder of --out does not exist.", "invalid");
  }
}

/**
 * The file a copy is written to, checked and written where the bound folder
 * is: the home for a task on this Mac, the computer that runs work for a task
 * there.
 */
export function writeClientCopyFile(
  input: { out: string; cwd: string; where?: string },
  html: string,
): ClientCopyAnswer | string {
  const target = targetOf(input.out, input.cwd, input.where);
  if (typeof target !== "string") return target;
  writeFileSync(target, html);
  return target;
}

/**
 * The host's own client copy export (docs/client-copy.md): one project's
 * tasks projected through the strict schema and drawn as one page. `page`
 * renders it for a computer that runs work; `export` writes it on this Mac.
 */
export function clientCopyExport(deps: ClientCopyDeps): TaskClientCopy & ClientCopyPageOfHome {
  const page = async ({
    project: named,
    title,
  }: {
    project: string;
    title?: string;
  }): Promise<ClientCopyPage> => {
    const located = findProject(deps, named);
    if ("answer" in located) return located.answer;
    const { project } = located;
    const personal = deps.tasks.projects
      .repositoriesOf(project.id)
      .some((repository) => repository.kind === "personal");
    if (project.kind === "scratch" || personal)
      // i18n-exempt: this command's answers are read by a crewmate, in English
      return refuse("Scratch and the personal workspace have no client copy.");
    const waiting = new Set(
      deps.cards
        .listOpen()
        .filter((card) => (CLIENT_COPY_AUTHORS as readonly string[]).includes(card.author))
        .flatMap((card) => (card.taskId ? [card.taskId] : [])),
    );
    const copy = buildClientCopy({
      tasks: deps.tasks.inProject(project.id),
      timeline: (taskId) => deps.tasks.timeline(taskId),
      changes: (taskId) => deps.tasks.changesFor(taskId),
      closedCards: (taskId) =>
        deps.cards.closedIdsForTask(taskId).flatMap((id) => deps.cards.past(id) ?? []),
      hasOpenCard: (taskId) => waiting.has(taskId),
      picture: pictureReader(deps.paths),
    });
    const html = renderClientCopy(copy, { title, style: deps.style() });
    if (html.length > CLIENT_COPY_PAGE_MAX_CHARS)
      // i18n-exempt: this command's answers are read by a crewmate, in English
      return refuse("The page is too large to send; export a project with fewer pictures.");
    return { html, tasks: copy.tasks.length };
  };
  return { page, export: (input) => clientCopyAskedOfHome({ page }).export(input) };
}

/**
 * The client copy command on a computer that runs work: the page is asked of
 * the home, which holds the project's tasks, and written here, in the folder
 * of the crewmate's shell.
 */
export function clientCopyAskedOfHome(home: ClientCopyPageOfHome): TaskClientCopy {
  return {
    async export({ project, out, cwd, title }) {
      const checked = targetOf(out, cwd);
      if (typeof checked !== "string") return checked;
      const made = await home.page({ project, ...(title ? { title } : {}) });
      if (made.html === undefined) return refuse(made.text ?? REFUSED, made.refused);
      const written = writeClientCopyFile({ out, cwd }, made.html);
      if (typeof written !== "string") return written;
      return { data: { file: written, tasks: made.tasks ?? 0 } };
    },
  };
}
