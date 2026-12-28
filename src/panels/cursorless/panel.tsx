import type { PanelProps } from "@infinitary/contracts";
import { Row } from "@infinitary/ui";
import { useEffect, useMemo, useState } from "react";
import * as m from "./messages.generated";
import styles from "./panel.css";
import { useWords } from "./useWords";
import { filterSections, matchingKeys } from "./words";

/**
 * The Cursorless panel (docs/hats.md, "The cheatsheet"): a right-rail panel
 * that stands while the Cursorless switch and the Cheatsheet panel switch
 * are both on. A Find field and a short list of actions, scopes and hat mode
 * keys; the header's Open cheatsheet, and a row, put up the full page, a wide
 * card in Cursorless's own cheatsheet layout. The panel reads the page's
 * data file and writes nothing.
 */

/** How many rows each short list shows before the full page takes over. */
const SHORT = 6;

/** The sections of the data the short lists show; their names are the page's own. */
const SHORT_SECTIONS = ["actions", "scopes"];

export default function CursorlessPanel({ cards, rail, reads }: PanelProps) {
  const [query, setQuery] = useState("");
  const { data } = useWords(reads);

  useEffect(() => {
    // The panel stands whenever its gate is open, so it always has something to show.
    rail?.show(true);
    rail?.summarize([
      { text: m.cursorlessPanelCount({ count: data.working.any + data.working.box }) },
    ]);
  }, [rail, data]);

  const sections = useMemo(
    () =>
      filterSections(
        data.sections.filter((section) => SHORT_SECTIONS.includes(section.id)),
        query,
      ),
    [data, query],
  );
  const keys = useMemo(() => matchingKeys(data.hatModeKeys, query), [data, query]);

  const open = () => {
    void cards
      .emit({
        id: "cheatsheet",
        view: "cheatsheet",
        title: m.cursorlessPanelCardTitle(),
        width: "wide",
        height: "fill",
        data: query.trim() ? { query: query.trim() } : {},
      })
      .catch(() => {});
  };

  return (
    <div className="fm-cursorless-panel">
      <style>{styles}</style>
      <input
        type="search"
        className="fm-cursorless-panel-find"
        value={query}
        placeholder={m.cursorlessPanelCardFind()}
        aria-label={m.cursorlessPanelCardFindLabel()}
        onChange={(event) => setQuery(event.target.value)}
      />
      {sections.map((section) => (
        <section key={section.id}>
          <h3 className="fm-cursorless-panel-heading">{section.name}</h3>
          <ul className="fm-cursorless-panel-list">
            {section.items.slice(0, SHORT).map((item) => (
              <li key={item.id}>
                <Row
                  title={item.variations[0]?.spokenForm ?? item.id}
                  trailing={item.variations[0]?.description}
                  ariaLabel={m.cursorlessPanelOpenRow({
                    form: item.variations[0]?.spokenForm ?? item.id,
                  })}
                  onClick={open}
                />
              </li>
            ))}
          </ul>
        </section>
      ))}
      {keys.length > 0 && (
        <section>
          <h3 className="fm-cursorless-panel-heading">{m.cursorlessPanelCardHatKeys()}</h3>
          <ul className="fm-cursorless-panel-list">
            {keys.map((key) => (
              <li key={key.action}>
                <Row title={key.action} trailing={key.keys || "—"} onClick={open} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {sections.length === 0 && keys.length === 0 && (
        <p className="fm-cursorless-panel-said">{m.cursorlessPanelCardNoMatch()}</p>
      )}
    </div>
  );
}
