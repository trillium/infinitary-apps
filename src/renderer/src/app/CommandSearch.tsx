import * as m from "@shared/i18n/messages.generated";
import { displayTaskKey } from "@shared/taskKeys";
import type React from "react";
import {
  Fragment,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { usePresence } from "../ambient/presence";
import { showCardSection } from "../cards/cardSection";
import { cardTaskOf } from "../cards/cardTask";
import { taskKeyIndex } from "../cards/taskLinks";
import { Input, KeyCap } from "../design";
import { thisDesktop } from "../design/core/desktop";
import { useInstalledKeymap } from "../design/core/installedKeys";
import { usePopoverPresence } from "../design/motion";
import { showFirstMate } from "../devices/FirstMateSwitcher";
import { sectionWaitsForUpdate, showsSection } from "../devices/viewWords";
import { pluginHost } from "../plugins/host";
import { openProject, useProjectsPanelOn } from "../plugins/point/fork_openProject";
import { beginPointing, settingsPlaceState } from "../plugins/point/settingsPlace";
import { useBuildContents } from "../settings/BuildContentsRow";
import { bringForwardHeld } from "./bringForwardHeld";
import { useCardPlaces } from "./cardPlacesRead";
import { type CardSearchRow, cardSearchRows } from "./cardSearchRows";
import { cardStageUnreadSnapshot, subscribeCardStage } from "./cardStage";
import { type CommandRow, selectedSearchIndex, stepSelection } from "./commandRows";
import { useCrewGroupingShown } from "./crewGroupingShown";
import { type FirstMateSearchRow, firstMateSearchRows } from "./firstMateSearchRows";
import { type ProjectCardRow, projectCardRows } from "./fork_projectCardRows";
import { windowCommandRows } from "./fork_windowCommandRows";
import { goToPlace, noPlaceWords, type PlaceRow, placeRows } from "./goTo";
import { projectFocus, useProjectFocus } from "./projectFocus";
import { type ProjectSearchRow, projectSearchRows } from "./projectSearchRows";
import { type SectionSearchRow, sectionIdentity, sectionSearchRows } from "./sectionSearchRows";
import { type SettingSearchRow, settingSearchRows } from "./settingSearchRows";
import { closeCommandSearch, runWindowCommand } from "./shellCommands";
import { useShellStore } from "./store";
import { useTaskKeyNames } from "./taskKeyNames";

export function CommandSearch() {
  const open = useShellStore((s) => s.commandSearchOpen);
  const panel = useRef<HTMLDivElement>(null);
  const drawn = usePopoverPresence(open, panel, NO_TRIGGER);
  if (!drawn) return null;
  return (
    <div
      data-command-search-backdrop=""
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) closeCommandSearch();
      }}
      style={
        {
          position: "fixed",
          inset: 0,
          zIndex: 40,
          background: "color-mix(in srgb, var(--bg-0) 80%, transparent)",
          backdropFilter: "var(--blur-overlay)",
          WebkitBackdropFilter: "var(--blur-overlay)",
          WebkitAppRegion: "no-drag",
          pointerEvents: open ? "auto" : "none",
        } as React.CSSProperties
      }
    >
      <SearchPanel panel={panel} open={open} />
    </div>
  );
}

const NO_TRIGGER = { current: null };

type SearchRow =
  | CommandRow
  | FirstMateSearchRow
  | ProjectSearchRow
  | ProjectCardRow
  | CardSearchRow
  | SectionSearchRow
  | SettingSearchRow
  | PlaceRow;

function rowIdentity(row: SearchRow): string {
  if ("placeId" in row) return `${row.kind}:${row.placeId}`;
  if ("cardId" in row) return `card:${row.cardId}`;
  if ("section" in row) return sectionIdentity(row);
  if ("setting" in row) return `setting:${row.setting.section}:${row.setting.item}`;
  if ("firstMateId" in row) return `first-mate:${row.firstMateId}`;
  if ("projectId" in row) return `${"card" in row ? "project-card" : "project"}:${row.projectId}`;
  return `command:${row.id}`;
}

function SearchPanel({
  panel,
  open,
}: {
  panel: React.RefObject<HTMLDivElement | null>;
  open: boolean;
}) {
  // Words typed into Settings' own field open it with them (`openCommandSearch`),
  // also when this panel first mounts for that opening.
  const startWords = useShellStore((s) => s.commandSearchWords);
  const [query, setQuery] = useState(startWords);
  const [selected, setSelected] = useState<string | null>(null);
  /** The section chosen last that the card did not show, which its row says. */
  const [notShown, setNotShown] = useState<string | null>(null);
  // The window as it would stand once search closes: every row is read
  // again whenever the shell changes, so a reason never goes stale.
  const shell = useShellStore();
  // Reveal can change New's availability without changing the shell selection.
  useSyncExternalStore(subscribeCardStage, cardStageUnreadSnapshot);
  const { bindings, panels, saved } = useInstalledKeymap();
  const presenceWatched = usePresence((s) => s.watched);
  const buildContents = useBuildContents();
  const picks = shell.commandSearchPicks;
  const only = picks === null ? shell.commandSearchOnly : null;
  const opening = open ? (picks ?? only ?? "mixed") : null;
  const [previousOpening, setPreviousOpening] = useState(opening);
  if (opening !== previousOpening) {
    setPreviousOpening(opening);
    if (opening !== null) {
      setQuery(startWords);
      setSelected(null);
      setNotShown(null);
    }
  }
  // Words typed into Settings' own field after it opened the search, before this field took focus.
  const [previousWords, setPreviousWords] = useState(startWords);
  if (startWords !== previousWords) {
    setPreviousWords(startWords);
    if (opening !== null) setQuery(startWords);
  }
  const typed = query.trim() !== "";
  const includeCards = picks === null && (only === "cards" || (only === null && typed));
  const includeSettings = picks === null && (only === "settings" || (only === null && typed));
  const focus = useProjectFocus();
  const projectsPanelOn = useProjectsPanelOn();
  const { projectNames, severalProjects } = focus;
  const { labels } = useTaskKeyNames();
  const groupingShown = useCrewGroupingShown();
  useEffect(
    () => (open && (includeCards || picks === "task") ? taskKeyIndex.hold() : undefined),
    [open, includeCards, picks],
  );
  useSyncExternalStore(taskKeyIndex.subscribe, taskKeyIndex.version, taskKeyIndex.version);
  const placed = useCardPlaces(open && includeCards, shell.cards);

  const places = picks === null ? [] : placeRows(picks, query);
  // Before any words it opens on what can run now; typing finds the rest, each with its reason.
  const offered = <Row extends { refusal: string | null }>(found: Row[]) =>
    typed ? found : found.filter((row) => row.refusal === null);
  const commands =
    only || picks !== null
      ? []
      : offered(
          windowCommandRows(query, { ...shell, commandSearchOpen: false }, bindings, panels, {
            devices: shell.devicesShown,
            secrets: shell.secretsShown,
            secretsTab: shell.secretsShown || shell.secretsSitesOnly,
            calls: shell.callsShown,
            browserDisabled: shell.browserDisabled,
            zenOffered: shell.zenOffered,
          }),
        );
  const cards = includeCards
    ? cardSearchRows(
        shell,
        query,
        (card) => {
          const away = taskKeyIndex.awayFrom(card.id);
          // A closed reviewer's finding card finds its task through the builder it is away from.
          const task = cardTaskOf(card) ?? away;
          return task
            ? {
                project: projectNames.get(task.projectId),
                key: task.key,
                shownKey: displayTaskKey(task.key, labels),
                taskTitle: task.title,
                away: away !== undefined,
              }
            : {};
        },
        placed,
      )
    : [];
  // Each kept first mate by its computer's name, after the window's commands.
  const firstMates =
    only || picks !== null ? [] : offered(firstMateSearchRows(shell.firstMates, query));
  // Each project the top bar's pill offers, found by "filter by project" and its name.
  const projects: (ProjectSearchRow | ProjectCardRow)[] =
    only || picks !== null
      ? []
      : offered([
          ...projectSearchRows(focus, query),
          ...projectCardRows(focus.pills, projectsPanelOn, query),
        ]);
  const settings = includeSettings
    ? settingSearchRows(query, {
        thisMac: shell.thisMac,
        dock: thisDesktop().dock,
        material: thisDesktop().material,
        tmux: saved.preset === "tmux",
        grouping: groupingShown,
        presence: presenceWatched,
        contents: (buildContents?.length ?? 0) > 0,
        severalProjects,
        dictation: !thisDesktop().inBrowser,
        sectionLabel: (id) => {
          const section = pluginHost.settingsSections.get(id);
          // A section behind a gate (Secrets, Devices) is known only once read; none holds a listed row.
          return section &&
            !section.enabled &&
            showsSection(shell.thisMac, section) &&
            !sectionWaitsForUpdate(shell.thisMac, section)
            ? section.label
            : undefined;
        },
      })
    : [];
  const sections = only === "sections" ? sectionSearchRows(shell, query) : [];
  const rows: SearchRow[] = [
    ...commands,
    ...firstMates,
    ...projects,
    ...cards,
    ...sections,
    ...settings,
    ...places,
  ];
  const label =
    picks === "task"
      ? m.shellTaskSearchLabel()
      : picks === "panel"
        ? m.shellPanelSearchLabel()
        : only === "cards"
          ? m.shellCardSearchLabel()
          : only === "sections"
            ? m.shellSectionSearchLabel()
            : only === "settings"
              ? m.shellSettingSearchLabel()
              : m.shellCommandSearchLabel();
  const first = rows[0] ? rowIdentity(rows[0]) : null;
  const at = selectedSearchIndex(rows.map(rowIdentity), selected);
  const chosen = at >= 0 ? rows[at] : undefined;
  const refusalOf = (row: (typeof rows)[number]) =>
    "section" in row && notShown === rowIdentity(row)
      ? m.refuseTheCardDoesNotShowSection()
      : row.refusal;
  const chosenRefusal = chosen && refusalOf(chosen);
  const listId = useId();
  const optionId = (index: number) => `${listId}-${index}`;
  const field = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (opening === null) return;
    const input = field.current?.querySelector("input");
    input?.focus({ preventScroll: true });
    // Words it opened with keep typing on after the last of them.
    input?.setSelectionRange(input.value.length, input.value.length);
  }, [opening]);

  // Pin the first result once it is drawn so later board updates cannot retarget Enter.
  useLayoutEffect(() => {
    if (opening !== null && selected === null && first !== null) setSelected(first);
  }, [opening, first, selected]);

  // Search is modal: while it is open the caret stays in its field. Focus a
  // page takes after it opened - a frame answering an earlier way back, say
  // - comes back to the field as soon as that move is done, not on the next
  // drawn frame, which a busy computer may draw late.
  useEffect(() => {
    if (!open) return;
    const own = panel.current;
    const keep = (event: FocusEvent) => {
      if (event.relatedTarget instanceof Node && own?.contains(event.relatedTarget)) return;
      setTimeout(() => {
        if (useShellStore.getState().commandSearchOpen)
          field.current?.querySelector("input")?.focus({ preventScroll: true });
      });
    };
    own?.addEventListener("focusout", keep);
    return () => own?.removeEventListener("focusout", keep);
  }, [open, panel]);

  const choose = (index: number) => {
    const row = rows[index];
    if (!row) return;
    if ("placeId" in row) {
      closeCommandSearch();
      goToPlace(row.kind, row.placeId);
    } else if ("firstMateId" in row) {
      if (row.refusal !== null) return;
      closeCommandSearch();
      void showFirstMate(row.firstMateId, { menu: true });
    } else if ("section" in row) {
      // Search closes once the card is there, so a section it no longer draws is said here.
      const { section, sectionCard } = row;
      void showCardSection({
        cardId: sectionCard.id,
        version: sectionCard.version,
        section,
      }).then((shown) => {
        if (useShellStore.getState().commandSearchOnly !== "sections") return;
        if (shown.shown) closeCommandSearch();
        else setNotShown(sectionIdentity(row));
      });
    } else if ("setting" in row) {
      closeCommandSearch();
      beginPointing();
      useShellStore.setState(settingsPlaceState(row.setting));
    } else if ("projectId" in row) {
      if (row.refusal !== null) return;
      closeCommandSearch();
      if ("card" in row) openProject(row.projectId);
      else projectFocus.pick(row.projectId);
    } else if ("cardId" in row) {
      if (row.refusal !== null) return;
      const now = useShellStore.getState();
      const card = now.cards.find((candidate) => candidate.id === row.brings);
      if (!card || (card.ended && !card.minimized)) return;
      if (row.release) {
        closeCommandSearch();
        if (now.view !== "home") now.setView("home");
        void bringForwardHeld(card.id);
        return;
      }
      if (noPlaceWords("card", card.id) !== null) return;
      closeCommandSearch();
      goToPlace("card", card.id);
    } else {
      if (row.refusal !== null) return;
      closeCommandSearch();
      runWindowCommand(row.id, "command-search");
    }
  };
  const latest = useRef({ rows, at, choose });
  latest.current = { rows, at, choose };

  // Its keys, while it is open. Captured at the window so the shell's own
  // Escape and dictation key underneath never hear them; typing still
  // reaches the field.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      event.stopPropagation();
      if (event.isComposing) return;
      const { rows: list, at: index, choose: run } = latest.current;
      switch (event.key) {
        case "Escape":
          closeCommandSearch();
          break;
        case "ArrowDown":
        case "ArrowUp": {
          // From the selection as it stands, never as it was last drawn, so
          // two presses that arrive between draws move it twice.
          const step = event.key === "ArrowDown" ? 1 : -1;
          setSelected((current) => {
            const from = list.findIndex((row) => rowIdentity(row) === current);
            const next = list[stepSelection(list.length, from, step)];
            return next ? rowIdentity(next) : null;
          });
          break;
        }
        case "Enter":
          run(index);
          break;
        // Focus stays in the field while search is open.
        case "Tab":
          break;
        default:
          return;
      }
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open]);

  useLayoutEffect(() => {
    if (at < 0) return;
    document.getElementById(optionId(at))?.scrollIntoView({ block: "nearest" });
  });

  return (
    <div
      ref={panel}
      role="dialog"
      aria-modal="true"
      aria-label={label}
      data-command-search=""
      style={{
        position: "absolute",
        top: "18%",
        left: 0,
        right: 0,
        // Centred by its margins: the entrance's own scale owns the transform.
        margin: "0 auto",
        width: "min(calc(var(--space-9) * 6), calc(100% - 2 * var(--space-6)))",
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        gap: "var(--space-2)",
        padding: "var(--space-3)",
        background: "var(--bg-2)",
        border: "1px solid var(--line-2)",
        borderRadius: "var(--radius-l)",
        boxShadow: "var(--shadow-2)",
        fontFamily: "var(--font-ui)",
      }}
    >
      <div ref={field}>
        <Input
          size="lg"
          role="combobox"
          aria-label={label}
          aria-expanded="true"
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={at >= 0 ? optionId(at) : undefined}
          placeholder={label}
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(event) => {
            setQuery(event.currentTarget.value);
            setSelected(null);
          }}
        />
      </div>
      <div
        id={listId}
        role="listbox"
        aria-label={
          picks === "task"
            ? m.shellTaskSearchGroup()
            : picks === "panel"
              ? m.shellPanelSearchGroup()
              : only === "cards"
                ? m.shellCardSearchGroup()
                : only === "sections"
                  ? m.shellSectionSearchGroup()
                  : only === "settings"
                    ? m.shellSettingSearchGroup()
                    : m.shellCommandSearchList()
        }
        style={{
          display: "flex",
          flexDirection: "column",
          gap: "var(--space-1)",
          maxHeight: "50vh",
          overflowY: "auto",
        }}
      >
        {rows.map((row, index) => {
          const place = "placeId" in row ? row : undefined;
          const card = "cardId" in row ? row : undefined;
          const setting = "setting" in row ? row : undefined;
          const firstMate = "firstMateId" in row ? row : undefined;
          const project = "projectId" in row ? row : undefined;
          const section = "section" in row ? row : undefined;
          const context = (card ?? section ?? setting ?? firstMate ?? project ?? place)?.context;
          const refusal = refusalOf(row);
          const command = "id" in row ? row : undefined;
          const previous = rows[index - 1];
          const previousPanel = previous && "panel" in previous ? previous.panel : undefined;
          const heading = setting
            ? index === commands.length + firstMates.length + projects.length + cards.length
              ? m.shellSettingSearchGroup()
              : undefined
            : card
              ? index === commands.length + firstMates.length + projects.length
                ? m.shellCardSearchGroup()
                : undefined
              : project
                ? index === commands.length + firstMates.length
                  ? m.commandProjectFocusGroup()
                  : undefined
                : firstMate
                  ? index === commands.length
                    ? m.commandFirstMatesGroup()
                    : undefined
                  : command?.panel !== previousPanel
                    ? command?.panel
                    : undefined;
          return (
            <Fragment key={rowIdentity(row)}>
              {heading !== undefined && (
                <div
                  role="presentation"
                  data-command-panel={command?.panel}
                  data-command-cards={card ? "" : undefined}
                  data-command-settings={setting ? "" : undefined}
                  style={{
                    padding: "var(--space-2) var(--space-3) 0",
                    fontSize: "var(--text-sm)",
                    fontWeight: 500,
                    color: "var(--fg-3)",
                  }}
                >
                  {heading}
                </div>
              )}
              {/* The field keeps focus and names the chosen row (aria-activedescendant). */}
              {/* biome-ignore lint/a11y/useKeyWithClickEvents: the field's own keys choose and run rows */}
              <div
                id={optionId(index)}
                role="option"
                tabIndex={-1}
                aria-selected={index === at}
                aria-disabled={row.refusal !== null || undefined}
                aria-label={
                  command?.panel === undefined ? undefined : `${command.panel}: ${row.label}`
                }
                data-command={command?.id}
                data-command-card={card?.cardId}
                data-command-place={place ? `${place.kind}:${place.placeId}` : undefined}
                data-command-section={section?.section.kind}
                data-command-setting={setting ? setting.setting.item : undefined}
                data-command-setting-section={setting?.setting.section}
                data-command-first-mate={firstMate?.firstMateId}
                data-command-project={project?.projectId}
                onPointerMove={() => {
                  if (index !== at) setSelected(rowIdentity(row));
                }}
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => choose(index)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "var(--space-3)",
                  padding: "var(--space-1) var(--space-3)",
                  minHeight: "calc(var(--space-6) + var(--space-1))",
                  // The list scrolls past its height cap; a row shrunk to fit would lose its padding.
                  flexShrink: 0,
                  boxSizing: "border-box",
                  borderRadius: "var(--radius-m)",
                  background: index === at ? "var(--accent-dim)" : "transparent",
                  cursor: row.refusal === null ? "pointer" : "default",
                }}
              >
                <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
                  <span
                    style={{
                      fontSize: "var(--text-base)",
                      overflowWrap: "anywhere",
                      color:
                        row.refusal !== null
                          ? "var(--fg-3)"
                          : index === at
                            ? "var(--fg-1)"
                            : "var(--fg-2)",
                    }}
                  >
                    {row.label}
                  </span>
                  {context !== undefined && (
                    <span
                      style={{
                        fontSize: "var(--text-sm)",
                        color: "var(--fg-3)",
                        overflowWrap: "anywhere",
                      }}
                    >
                      {context}
                    </span>
                  )}
                  {refusal !== null && (
                    <span
                      data-command-refusal=""
                      style={{ fontSize: "var(--text-sm)", color: "var(--fg-3)" }}
                    >
                      {refusal}
                    </span>
                  )}
                </span>
                {command?.keys && <KeyCap>{command.keys}</KeyCap>}
              </div>
            </Fragment>
          );
        })}
        {rows.length === 0 && (
          <p
            role="status"
            style={{
              margin: 0,
              padding: "var(--space-2) var(--space-3)",
              fontSize: "var(--text-sm)",
              color: "var(--fg-3)",
            }}
          >
            {m.shellCommandSearchNoMatch()}
          </p>
        )}
      </div>
      <p
        aria-hidden="true"
        style={{
          margin: 0,
          padding: "var(--space-1) var(--space-3) 0",
          fontSize: "var(--text-xs)",
          color: "var(--fg-3)",
        }}
      >
        {only === "settings"
          ? m.shellSettingSearchHint()
          : only === "sections"
            ? m.shellSectionSearchHint()
            : m.shellCommandSearchHint()}
      </p>
      {chosen && chosenRefusal && (
        <span role="status" style={VISUALLY_HIDDEN}>
          {`${chosen.label}: ${chosenRefusal}`}
        </span>
      )}
    </div>
  );
}

/** Read aloud, never drawn. */
const VISUALLY_HIDDEN: React.CSSProperties = {
  position: "absolute",
  width: 1,
  height: 1,
  overflow: "hidden",
  clip: "rect(0 0 0 0)",
  whiteSpace: "nowrap",
};
