import type { PanelProps, PanelTaskBoard } from "@infinitary/contracts";
import { Empty, focusWithRing } from "@infinitary/ui";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import * as m from "./messages.generated";
import styles from "./panel.css";
import { projectCardId, railProjectsOf } from "./projects";

/**
 * The Projects panel (docs/fork_project-cards.md): the projects with open work,
 * the one with the most waiting on you first. A row opens that project's
 * card, and focuses the window on the project while the card is open. The
 * panel also hears four commands: Show projects, and Focus on this project,
 * Open project on task board and Ask about this project, which act on the
 * card on screen and, with none up, put the cursor on the list.
 */

/** The project a card's id names, or null for a card that is not one. */
export const projectOfCardId = (id: string): string | null =>
  id.startsWith("project:") ? id.slice("project:".length) : null;

export default function ProjectsPanel({ reads, cards, point, rail, asks }: PanelProps) {
  const [board, setBoard] = useState<PanelTaskBoard | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [stop, setStop] = useState<string | null>(() =>
    typeof rail?.kept === "string" ? rail.kept : null,
  );
  useEffect(() => {
    void rail?.keep(stop);
  }, [rail, stop]);
  useEffect(() => reads.subscribe("tasks.board", { closed: false }, setBoard), [reads]);

  const rows = board ? railProjectsOf(board) : [];
  const shown = rows.length > 0;
  const waiting = rows.reduce((sum, row) => sum + row.counts.waiting, 0);
  useEffect(() => {
    if (!rail || !board) return;
    rail.show(shown, m.projectsPanelNone());
    rail.summarize(
      waiting > 0 ? [{ text: m.projectsPanelSummaryWaiting({ count: waiting }) }] : null,
    );
  }, [rail, board, shown, waiting]);

  /** The card on screen, which the card commands act on. */
  const shownCard = useCallback(async () => {
    const open = await cards.open();
    const found = open.find((card) => card.shown && projectOfCardId(card.id) !== null);
    return found ? projectOfCardId(found.id) : null;
  }, [cards]);
  const open = (projectId: string, name: string) => {
    void (async () => {
      // The card first, so the focus the window had is what Hide gives back.
      await cards.emit({
        id: projectCardId(projectId),
        view: "project",
        title: name,
        width: "wide",
        height: "fill",
        data: { project: projectId },
      });
      await point.focusProject(projectId);
    })().catch(() => {});
  };

  useEffect(
    () =>
      asks.subscribe((button) => {
        void (async () => {
          const toList = () => {
            const row = listRef.current?.querySelector<HTMLElement>('[tabindex="0"]');
            if (row) focusWithRing(row);
          };
          if (button === "open") return toList();
          const project = await shownCard();
          const name = board?.projects.find((item) => item.id === project)?.name;
          // With no card up, a card command lands on the list to pick one.
          if (project === null || name === undefined) return toList();
          if (button === "focus") await point.focusProject(project);
          else if (button === "board") await point.openBoard(project);
          else if (button === "ask") await point.draft(m.projectsPanelCardAskWords({ name }));
        })().catch(() => {});
      }),
    [asks, board, point, shownCard],
  );
  useEffect(
    () =>
      asks.onFocus(() => {
        const row = listRef.current?.querySelector<HTMLElement>('[tabindex="0"]');
        if (row) focusWithRing(row);
      }),
    [asks],
  );

  const ids = rows.map((row) => row.project.id);
  const current = stop && ids.includes(stop) ? stop : ids[0];
  const onKey = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented) return;
    const at = ids.indexOf(current ?? "");
    const next =
      event.key === "ArrowDown"
        ? Math.min(ids.length - 1, at + 1)
        : event.key === "ArrowUp"
          ? Math.max(0, at - 1)
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? ids.length - 1
              : -1;
    if (next < 0) return;
    event.preventDefault();
    const id = ids[next];
    if (!id) return;
    setStop(id);
    const row = listRef.current?.querySelector<HTMLElement>(
      `[data-project-stop="${CSS.escape(id)}"]`,
    );
    if (row) focusWithRing(row);
  };

  return (
    <div className="fm-projects-panel" data-projects-panel="">
      <style>{styles}</style>
      {rows.length === 0 ? (
        <Empty>{m.projectsPanelNone()}</Empty>
      ) : (
        <div ref={listRef} className="fm-projects-panel-list">
          {rows.map(({ project, counts }) => (
            <button
              key={project.id}
              type="button"
              className="fm-projects-panel-row"
              data-project-stop={project.id}
              tabIndex={current === project.id ? 0 : -1}
              aria-label={m.projectsPanelRowLabel({ name: project.name })}
              onFocus={() => setStop(project.id)}
              onKeyDown={onKey}
              onClick={() => open(project.id, project.name)}
            >
              <span className="fm-projects-panel-name">{project.name}</span>
              <span className="fm-projects-panel-counts">
                {counts.waiting > 0 ? (
                  <span className="fm-projects-panel-waiting">
                    {m.projectsPanelRowWaiting({ count: counts.waiting })}
                  </span>
                ) : null}
                <span>{m.projectsPanelRowOpen({ count: counts.open })}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
