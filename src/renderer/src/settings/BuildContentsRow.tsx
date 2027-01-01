import type { BuildContents } from "@shared/buildContents";
import { FACT_GAP } from "@shared/factGap";
import * as m from "@shared/i18n/messages.generated";
import { useEffect, useId, useRef, useState } from "react";
import { useShellStore } from "../app/store";
import { Button, Switch } from "../design";
import { focusWithRing } from "../design/focus";
import { SettingRow } from "./settingRows";
import { shownOn } from "./VersionRow";
import "./version.css";

/** How many changes the row lists before Show more. */
const FIRST = 3;

/** The quiet word after a change's title; a kind without one is listed by its title alone. */
const KIND_WORDS: Record<string, (() => string) | undefined> = {
  feature: m.settingsBuildContentsFeature,
  improvement: m.settingsBuildContentsImprovement,
  fix: m.settingsBuildContentsFix,
};

/**
 * Settings → General → What's in this build (docs/alpha.md, "Fork versions"):
 * what this computer's build adds to the upstream version it stands on,
 * newest first. A build that carries no list, such as a run from source, has
 * no row.
 */
export function BuildContentsRow() {
  const contents = useBuildContents();
  const shown = useShellStore((s) => s.buildContents);
  const show = useShellStore((s) => s.setBuildContents);
  const failed = useShellStore((s) => s.appearanceError);
  if (!contents?.length) return null;
  return (
    <SettingRow
      id="build-contents"
      title={m.settingsBuildContentsTitle()}
      description={m.settingsBuildContentsDescription({ count: contents.length })}
      detail={shown && <ContentsList contents={contents} />}
      error={failed?.choice === "buildContents" ? failed.message : null}
      control={
        <Switch checked={shown} aria-label={m.settingsBuildContentsTitle()} onChange={show} />
      }
      controlOnTitle
    />
  );
}

/** What this computer's build adds, once read from its bundle; null until then and where it carries none. */
export function useBuildContents(): BuildContents | null {
  const [contents, setContents] = useState<BuildContents | null>(null);
  useEffect(() => {
    let open = true;
    void window.infinitary.releaseNotes.buildContents().then(
      (read) => open && setContents(read),
      () => {},
    );
    return () => {
      open = false;
    };
  }, []);
  return contents;
}

function ContentsList({ contents }: { contents: BuildContents }) {
  const [expanded, setExpanded] = useState(false);
  const firstRevealed = useRef<HTMLLIElement>(null);
  const listId = useId();
  // Show more leaves the screen with the keyboard on it. The first change it revealed takes
  // focus, so the arrows and Page Down scroll the list from there.
  useEffect(() => {
    if (expanded && firstRevealed.current) focusWithRing(firstRevealed.current);
  }, [expanded]);
  return (
    <>
      <ul id={listId} aria-label={m.settingsBuildContentsTitle()} className="fm-version-notes">
        {(expanded ? contents : contents.slice(0, FIRST)).map((change, index) => (
          <li
            key={change.id}
            className="fm-build-change"
            data-build-change={change.id}
            ref={index === FIRST ? firstRevealed : undefined}
            tabIndex={index === FIRST ? -1 : undefined}
          >
            <span>
              {change.title}
              {KIND_WORDS[change.kind] && (
                <span className="fm-version-note-quiet">
                  {FACT_GAP}
                  {KIND_WORDS[change.kind]?.()}
                </span>
              )}
            </span>
            {/* Noon of the day as this computer counts it: a bare date reads as midnight UTC, the day before west of it. */}
            <span className="fm-version-note-date">
              {shownOn(Date.parse(`${change.landed}T12:00`))}
            </span>
          </li>
        ))}
      </ul>
      {!expanded && contents.length > FIRST && (
        <Button
          variant="ghost"
          size="sm"
          data-build-contents-more=""
          aria-controls={listId}
          aria-expanded={false}
          style={{ marginTop: "var(--space-3)", paddingInline: 0 }}
          onClick={() => setExpanded(true)}
        >
          {m.settingsVersionShowMore()}
        </Button>
      )}
    </>
  );
}
