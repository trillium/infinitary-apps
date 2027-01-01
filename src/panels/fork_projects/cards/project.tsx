import type { PanelProps, PanelTaskBoard, PanelTaskRow } from "@infinitary/contracts";
import {
  displayTaskKey,
  FACT_GAP,
  focusWithRing,
  KeyLabelsContext,
  nowGroupOf,
  TaskStatusMark,
  taskStatusOf,
  useDrawnKey,
  usePanelKeyLabels,
  workingLightOf,
} from "@infinitary/ui";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import * as m from "../messages.generated";
import { countWords } from "../numbers";
import styles from "../panel.css";
import {
  checksWait,
  DONE_SHOWN,
  type ProjectCard,
  pageOf,
  projectCardOf,
  SECTION_PAGE,
} from "../projects";

/**
 * A project's card (docs/fork_project-cards.md): one wide, fill-height card per
 * project, `project:<id>`. Its head names the project with its counts and
 * three buttons; its sections gather what waits on you, what runs, what holds
 * work back, what is next and what finished in the last 7 days. It reads the
 * board and points at tasks; it writes nothing.
 */

/** The project a card was put up for, by the id the board gave it. */
function projectOf(data: unknown): string | null {
  const id = (data as { project?: unknown } | null)?.project;
  return typeof id === "string" && id !== "" ? id : null;
}

/** The line under a row: the task's latest report, or a word when it has none. */
const latestLine = (task: PanelTaskRow): string => task.outcomeSummary ?? m.projectsPanelNoLine();

/** What a working row says under its title: its change, then what it waits on or its latest line. */
function workingLine(task: PanelTaskRow): string {
  const change = task.repo ? `${task.repo.name}${FACT_GAP}${task.repo.branch}` : null;
  const wait = checksWait(task);
  const state =
    wait === "batch"
      ? m.projectsPanelBatch()
      : wait === "checks"
        ? m.projectsPanelChecks()
        : latestLine(task);
  return change ? `${change}${FACT_GAP}${state}` : state;
}

/** What a Next row says under its title: its wait, in the home's own words when it has them. */
function nextLine(task: PanelTaskRow, drawn: (key: string) => string): string {
  if (task.queueWait?.line) return task.queueWait.line;
  if (task.blockedBy.length > 0)
    return m.projectsPanelWaitsOn({ keys: task.blockedBy.map(drawn).join(", ") });
  return task.startPolicy === "on-request" ? m.projectsPanelOnRequest() : m.projectsPanelNoWait();
}

type RowProps = {
  task: PanelTaskRow;
  line: string;
  trailing?: ReactNode;
  onOpen: () => void;
  action?: { label: string; run: () => void };
};

function TaskLine({ task, line, trailing, onOpen, action }: RowProps) {
  const drawnKey = useDrawnKey(task.key);
  return (
    <li className="fm-project-item">
      <button type="button" className="fm-project-row" data-project-stop="" onClick={onOpen}>
        <span className="fm-project-mark">
          <TaskStatusMark reading={taskStatusOf(task)} nativeTitle={false} />
        </span>
        <span className="fm-project-text">
          <span className="fm-project-title">
            <span className="fm-project-key">{drawnKey}</span> {task.title}
          </span>
          <span className="fm-project-line">{line}</span>
        </span>
        {trailing ? <span className="fm-project-trailing">{trailing}</span> : null}
      </button>
      {action ? (
        <button
          type="button"
          className="fm-project-action"
          data-project-stop=""
          onClick={action.run}
        >
          {action.label}
        </button>
      ) : null}
    </li>
  );
}

function Pager({
  page,
  pages,
  from,
  to,
  total,
  go,
}: {
  page: number;
  pages: number;
  from: number;
  to: number;
  total: number;
  go: (page: number) => void;
}) {
  if (pages <= 1) return null;
  return (
    <div className="fm-project-pager">
      <button type="button" data-project-stop="" disabled={page === 0} onClick={() => go(page - 1)}>
        {m.projectsPanelPagePrevious()}
      </button>
      <span>
        {m.projectsPanelPage({
          from: countWords(from),
          to: countWords(to),
          total: countWords(total),
        })}
      </span>
      <button
        type="button"
        data-project-stop=""
        disabled={page >= pages - 1}
        onClick={() => go(page + 1)}
      >
        {m.projectsPanelPageNext()}
      </button>
    </div>
  );
}

function Section({
  title,
  count,
  empty,
  children,
  id,
}: {
  title: string;
  count: number;
  empty: string;
  children: ReactNode;
  id: string;
}) {
  return (
    <section className="fm-project-section" data-project-section={id}>
      <h3 className="fm-project-heading">
        {title} <span className="fm-project-count">{countWords(count)}</span>
      </h3>
      {count === 0 ? <p className="fm-project-empty">{empty}</p> : children}
    </section>
  );
}

/** A section that pages its rows as the task board pages a lane. */
function Paged({
  rows,
  draw,
}: {
  rows: readonly PanelTaskRow[];
  draw: (task: PanelTaskRow, at: number) => ReactNode;
}) {
  const [wanted, setWanted] = useState(0);
  const shown = pageOf(rows, wanted);
  const from = shown.page * SECTION_PAGE + 1;
  return (
    <>
      <ul className="fm-project-list">{shown.rows.map((task, at) => draw(task, at))}</ul>
      <Pager
        page={shown.page}
        pages={shown.pages}
        from={from}
        to={from + shown.rows.length - 1}
        total={rows.length}
        go={setWanted}
      />
    </>
  );
}

export default function ProjectCardView({ reads, point, card, view }: PanelProps) {
  const projectId = projectOf(card?.data);
  const [board, setBoard] = useState<PanelTaskBoard | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  // Done work the board lists only once its closed rows are read too.
  useEffect(() => reads.subscribe("tasks.board", {}, setBoard), [reads]);

  const keyLabels = usePanelKeyLabels(reads);
  const drawn = (key: string) => displayTaskKey(key, keyLabels);
  const found: ProjectCard | null = board && projectId ? projectCardOf(board, projectId) : null;
  const focused = found !== null && view.focusedProjectId === found.project.id;

  // Arrows walk every control of the card in reading order; Enter presses the one focused.
  const onKey = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented) return;
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    const edge = event.key === "Home" ? 0 : event.key === "End" ? -1 : null;
    if (step === 0 && edge === null) return;
    const stops = [
      ...(rootRef.current?.querySelectorAll<HTMLElement>("[data-project-stop]:not(:disabled)") ??
        []),
    ];
    const at = stops.indexOf(event.target as HTMLElement);
    if (stops.length === 0 || (at < 0 && edge === null)) return;
    event.preventDefault();
    const next =
      edge !== null
        ? edge === 0
          ? 0
          : stops.length - 1
        : Math.min(stops.length - 1, Math.max(0, at + step));
    const target = stops[next];
    if (target) focusWithRing(target);
  };
  const arrived = found !== null;
  useEffect(() => {
    const first = rootRef.current?.querySelector<HTMLElement>("[data-project-stop]");
    if (arrived && first && !rootRef.current?.contains(document.activeElement))
      focusWithRing(first);
  }, [arrived]);

  if (!found) {
    return (
      <div className="fm-project-card" ref={rootRef}>
        <style>{styles}</style>
        <p className="fm-project-empty">{board ? m.projectsPanelCardMissing() : ""}</p>
      </div>
    );
  }
  const { project, counts, waiting, working, holds, next, done } = found;
  const repositories = (project.repos ?? (project.repo ? [project.repo] : [])).map(
    (repo) => repo.name,
  );
  const open = (task: PanelTaskRow) => () => void point.openTask(task.id).catch(() => {});
  return (
    <KeyLabelsContext.Provider value={keyLabels}>
      <section
        aria-label={project.name}
        className="fm-project-card"
        ref={rootRef}
        onKeyDown={onKey}
        data-project-card={project.id}
      >
        <style>{styles}</style>
        <header className="fm-project-head">
          <div className="fm-project-name">
            <h2>{project.name}</h2>
            <span className="fm-project-key">{project.key}</span>
          </div>
          <p className="fm-project-repos">
            {repositories.length > 0
              ? `${m.projectsPanelCardRepositories()}: ${repositories.join(", ")}`
              : m.projectsPanelCardNoRepository()}
          </p>
          <dl className="fm-project-counts">
            <div data-project-count="waiting">
              <dd>{countWords(counts.waiting)}</dd>
              <dt>{m.projectsPanelCountWaiting()}</dt>
            </div>
            <div data-project-count="working">
              <dd>{countWords(counts.workingNow)}</dd>
              <dt>{m.projectsPanelCountWorking()}</dt>
            </div>
            <div data-project-count="open">
              <dd>{countWords(counts.open)}</dd>
              <dt>{m.projectsPanelCountOpen()}</dt>
            </div>
            <div data-project-count="done">
              <dd>{countWords(counts.doneWeek)}</dd>
              <dt>{m.projectsPanelCountDone()}</dt>
            </div>
          </dl>
          <div className="fm-project-buttons">
            <button
              type="button"
              data-project-stop=""
              data-project-focus=""
              aria-pressed={focused}
              onClick={() => void point.focusProject(project.id).catch(() => false)}
            >
              {focused ? m.projectsPanelCardFocused() : m.projectsPanelCardFocus()}
            </button>
            <button
              type="button"
              data-project-stop=""
              data-project-board=""
              onClick={() => void point.openBoard(project.id).catch(() => false)}
            >
              {m.projectsPanelCardBoard()}
            </button>
            <button
              type="button"
              data-project-stop=""
              data-project-ask=""
              onClick={() =>
                void point
                  .draft(m.projectsPanelCardAskWords({ name: project.name }))
                  .catch(() => false)
              }
            >
              {m.projectsPanelCardAsk()}
            </button>
          </div>
        </header>

        <Section
          id="waiting"
          title={m.projectsPanelSectionWaiting()}
          count={waiting.length}
          empty={m.projectsPanelEmptyWaiting()}
        >
          <Paged
            rows={waiting}
            draw={(task) => (
              <TaskLine
                key={task.id}
                task={task}
                line={latestLine(task)}
                onOpen={open(task)}
                {...(task.waitingCardId
                  ? {
                      action: {
                        label: m.projectsPanelOpenCard(),
                        run: () =>
                          void point.showCard(task.waitingCardId as string).catch(() => false),
                      },
                    }
                  : {})}
              />
            )}
          />
        </Section>

        <Section
          id="working"
          title={m.projectsPanelSectionWorking()}
          count={working.length}
          empty={m.projectsPanelEmptyWorking()}
        >
          <Paged
            rows={working}
            draw={(task) => (
              <TaskLine
                key={task.id}
                task={task}
                line={workingLine(task)}
                trailing={
                  workingLightOf(task) === "now"
                    ? m.projectsPanelWorkingNow()
                    : m.projectsPanelWorkingIdle()
                }
                onOpen={open(task)}
              />
            )}
          />
        </Section>

        <Section
          id="holds"
          title={m.projectsPanelSectionHolds()}
          count={holds.length}
          empty={m.projectsPanelEmptyHolds()}
        >
          <ul className="fm-project-list">
            {holds.map(({ task, frees, freed }) => (
              <TaskLine
                key={task.id}
                task={task}
                line={freed.map(drawn).join(", ")}
                trailing={m.projectsPanelFrees({ count: frees })}
                onOpen={open(task)}
              />
            ))}
          </ul>
        </Section>

        <Section
          id="next"
          title={m.projectsPanelSectionNext()}
          count={next.length}
          empty={m.projectsPanelEmptyNext()}
        >
          <Paged
            rows={next}
            draw={(task) => (
              <TaskLine
                key={task.id}
                task={task}
                line={nextLine(task, drawn)}
                trailing={
                  nowGroupOf(task) === "queued"
                    ? m.projectsPanelNextQueued()
                    : m.projectsPanelNextBacklog()
                }
                onOpen={open(task)}
              />
            )}
          />
        </Section>

        <Section
          id="done"
          title={m.projectsPanelSectionDone()}
          count={counts.doneWeek}
          empty={m.projectsPanelEmptyDone()}
        >
          <ul className="fm-project-list">
            {done.map((task) => (
              <TaskLine key={task.id} task={task} line={latestLine(task)} onOpen={open(task)} />
            ))}
          </ul>
          {counts.doneWeek > DONE_SHOWN ? (
            <p className="fm-project-empty">
              {m.projectsPanelDoneMore({ count: counts.doneWeek - DONE_SHOWN })}
            </p>
          ) : null}
        </Section>
      </section>
    </KeyLabelsContext.Provider>
  );
}
