import { lstatSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, extname, isAbsolute, join, relative, resolve } from "node:path";
import { CLIENT_COPY_AUTHORS } from "@shared/clientCopy";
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

export type ClientCopyDeps = {
  tasks: Pick<TaskService, "inProject" | "timeline" | "changesFor" | "projects">;
  cards: Pick<CardStore, "closedIdsForTask" | "past" | "listOpen">;
  paths: AppPaths;
  /** The app's own look as a stylesheet; the renderer's files are the host's to read, not the core's. */
  style: () => string;
};

// i18n-exempt: this command's answers are read by a crewmate, in English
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

/**
 * The file a copy is written to: a `.html` path inside the folder the
 * crewmate's shell was in, never through a link out of it, replacing at most
 * a regular file.
 */
function targetOf(out: string, cwd: string): string | ClientCopyAnswer {
  if (extname(out).toLowerCase() !== ".html")
    // i18n-exempt: this command's answers are read by a crewmate, in English
    return refuse("Name an .html file with --out.", "invalid");
  const target = isAbsolute(out) ? out : resolve(cwd, out);
  try {
    const folder = realpathSync(dirname(target));
    const inside = relative(realpathSync(cwd), folder);
    if (inside.startsWith("..") || isAbsolute(inside))
      // i18n-exempt: this command's answers are read by a crewmate, in English
      return refuse("Write the copy inside the folder your shell is in.", "refused");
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
 * The host's own client copy export (docs/client-copy.md): one project's
 * tasks projected through the strict schema and drawn as one page.
 */
export function clientCopyExport(deps: ClientCopyDeps): TaskClientCopy {
  return {
    async export({ project: named, out, cwd, title }) {
      const located = findProject(deps, named);
      if ("answer" in located) return located.answer;
      const { project } = located;
      const personal = deps.tasks.projects
        .repositoriesOf(project.id)
        .some((repository) => repository.kind === "personal");
      if (project.kind === "scratch" || personal)
        // i18n-exempt: this command's answers are read by a crewmate, in English
        return refuse("Scratch and the personal workspace have no client copy.");
      const target = targetOf(out, cwd);
      if (typeof target !== "string") return target;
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
        picture: (taskId, fileName) => {
          try {
            return readFileSync(join(crewmateCardPicturesDir(deps.paths, taskId), fileName));
          } catch {
            return undefined;
          }
        },
      });
      writeFileSync(target, renderClientCopy(copy, { title, style: deps.style() }));
      return { data: { file: target, tasks: copy.tasks.length } };
    },
  };
}
