import type { PanelProps } from "@infinitary/contracts";
import { useEffect, useMemo, useState } from "react";
import type { CheatsheetItem, CheatsheetSection } from "../data";
import * as m from "../messages.generated";
import styles from "../panel.css";
import { useWords, type WordsView } from "../useWords";
import {
  filterSections,
  itemMatches,
  listed,
  matchingKeys,
  type NamedAction,
  namedActions,
  onlyOn,
  sentenceStart,
  spokenParts,
} from "../words";

/**
 * The Cursorless cheatsheet (docs/hats.md, "The cheatsheet"): the panel's one
 * card view, a wide fill-height page in the layout of Cursorless's own
 * cheatsheet - a centred title, then columns of bordered sections, each a
 * header bar over a striped Spoken form / Meaning table - drawn in the app's
 * tokens. It lists what the window answers, from the page's data file, and
 * reads the hats settings only to show the colors and shapes that are on.
 * It reads; it never writes.
 */

type HatsRead = { enabled: boolean; colors: string[]; shapes: string[] };

/** The actions the first note says the window refuses by name, by Cursorless's action ids, in the note's order. */
const REFUSED_BY_NAME: readonly NamedAction[] = [
  "addSelection",
  "indentLine",
  "outdentLine",
  "rename",
  "extractVariable",
  "toggleLineBreakpoint",
  ["gitAccept", "gitRevert", "gitStage", "gitUnstage"],
];

/** The message box actions its note names as working in a card's text box too, by Cursorless's action ids. */
const CARD_BOX_NAMED: readonly NamedAction[] = [
  "remove",
  "clearAndSetSelection",
  "replaceWithTarget",
  "swapTargets",
  "moveToTarget",
];

function Spoken({ form }: { form: string }) {
  return (
    <span>
      {"“"}
      {spokenParts(form).map((part, at) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: parts of one spoken form repeat, and their order never changes
        <span key={at} className={part.capture ? "fm-cheatsheet-capture" : undefined}>
          {part.text}
        </span>
      ))}
      {"”"}
    </span>
  );
}

function Table({ items }: { items: CheatsheetItem[] }) {
  return (
    <table className="fm-cheatsheet-table">
      <thead>
        <tr>
          <th scope="col">{m.cursorlessPanelCardSpokenForm()}</th>
          <th scope="col">{m.cursorlessPanelCardMeaning()}</th>
        </tr>
      </thead>
      <tbody>
        {items.flatMap((item) =>
          item.variations.map((variation) => (
            <tr key={`${item.id}:${variation.spokenForm}`}>
              <td>
                <Spoken form={variation.spokenForm} />
              </td>
              <td>{variation.description}</td>
            </tr>
          )),
        )}
      </tbody>
    </table>
  );
}

function Block({
  title,
  note,
  children,
}: {
  title: string;
  note?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="fm-cheatsheet-block">
      <h2 className="fm-cheatsheet-block-title">{title}</h2>
      {note ? <p className="fm-cheatsheet-note">{note}</p> : null}
      {children}
    </section>
  );
}

/** Whose words the page shows, in a sentence under its title. */
function subtitle(source: WordsView["source"]): string {
  switch (source) {
    case "own":
      return m.cursorlessPanelCardSubtitleOwn();
    case "missing":
      return m.cursorlessPanelCardSubtitleMissing();
    case "unreadable":
      return m.cursorlessPanelCardSubtitleUnreadable();
    default:
      return m.cursorlessPanelCardSubtitle();
  }
}

export default function CursorlessCheatsheet({ card, reads }: PanelProps) {
  const born =
    card?.data && typeof card.data === "object" && !Array.isArray(card.data)
      ? (card.data as { query?: unknown }).query
      : undefined;
  const [query, setQuery] = useState(typeof born === "string" ? born : "");
  const [hats, setHats] = useState<HatsRead | null>(null);
  const { data, source } = useWords(reads);
  useEffect(
    () =>
      reads.subscribe("settings.current", { names: ["hats"] }, (value) => {
        setHats(value.hats ?? null);
      }),
    [reads],
  );

  const sections = useMemo(() => filterSections(data.sections, query), [data, query]);
  const box = useMemo(
    () => data.boxActions.filter((item) => itemMatches(item, query)),
    [data, query],
  );
  const colors = useMemo(
    () => onlyOn(data.colors, hats?.colors ?? null).filter((item) => itemMatches(item, query)),
    [data, hats, query],
  );
  const shapes = useMemo(
    () => onlyOn(data.shapes, hats?.shapes ?? null).filter((item) => itemMatches(item, query)),
    [data, hats, query],
  );
  const keys = useMemo(() => matchingKeys(data.hatModeKeys, query), [data, query]);
  // An action a Talon file gives no words cannot be said, so the notes leave it out.
  const snipMake = data.actionWords.generateSnippet;
  const refused = useMemo(() => namedActions(data.actionWords, REFUSED_BY_NAME), [data]);
  const cardBox = useMemo(() => namedActions(data.actionWords, CARD_BOX_NAMED), [data]);
  const nothing =
    sections.length === 0 &&
    box.length === 0 &&
    colors.length === 0 &&
    shapes.length === 0 &&
    keys.length === 0;

  const drawn = (section: CheatsheetSection) => (
    <Block key={section.id} title={section.name}>
      <Table items={section.items} />
    </Block>
  );

  return (
    <div className="fm-cheatsheet">
      <style>{styles}</style>
      <header className="fm-cheatsheet-head">
        <h1 className="fm-cheatsheet-title">{m.cursorlessPanelCardTitle()}</h1>
        <p className="fm-cheatsheet-subtitle">{subtitle(source)}</p>
        <input
          type="search"
          className="fm-cursorless-panel-find fm-cheatsheet-find"
          value={query}
          aria-label={m.cursorlessPanelCardFindLabel()}
          placeholder={m.cursorlessPanelCardFind()}
          onChange={(event) => setQuery(event.target.value)}
        />
      </header>
      {nothing ? (
        <p className="fm-cursorless-panel-said">{m.cursorlessPanelCardNoMatch()}</p>
      ) : null}
      <div className="fm-cheatsheet-columns">
        {sections.map(drawn)}
        {box.length > 0 ? (
          <Block
            title={m.cursorlessPanelCardBoxActions()}
            note={
              cardBox.length > 0
                ? m.cursorlessPanelCardBoxOnly({ actions: listed(cardBox) })
                : m.cursorlessPanelCardBoxOnlyUnnamed()
            }
          >
            <Table items={box} />
          </Block>
        ) : null}
        {colors.length > 0 ? (
          <Block title={m.cursorlessPanelCardColors()}>
            <Table items={colors} />
          </Block>
        ) : null}
        {shapes.length > 0 ? (
          <Block title={m.cursorlessPanelCardShapes()}>
            <Table items={shapes} />
          </Block>
        ) : null}
        {keys.length > 0 ? (
          <Block
            title={m.cursorlessPanelCardHatKeys()}
            note={m.cursorlessPanelCardHatKeysStart({ key: "⌃⌥H" })}
          >
            <table className="fm-cheatsheet-table">
              <tbody>
                {keys.map((key) => (
                  <tr key={key.action}>
                    <td>
                      <kbd>{key.keys || "—"}</kbd>
                    </td>
                    <td>{key.action}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Block>
        ) : null}
        <Block title={m.cursorlessPanelCardLegend()}>
          <p className="fm-cheatsheet-legend">
            <Spoken form="<target>" /> {m.cursorlessPanelCardLegendTarget()}
          </p>
          <p className="fm-cheatsheet-legend">
            <Spoken form="<destination>" /> {m.cursorlessPanelCardLegendDestination()}
          </p>
        </Block>
        <Block title={m.cursorlessPanelCardNotes()}>
          <ul className="fm-cheatsheet-notes">
            {refused.length > 0 ? (
              <li>
                {m.cursorlessPanelCardNote1({
                  count: refused.length,
                  actions: sentenceStart(listed(refused)),
                })}
              </li>
            ) : null}
            {snipMake ? (
              <li>{m.cursorlessPanelCardNote2({ form: sentenceStart(snipMake) })}</li>
            ) : null}
            <li>{m.cursorlessPanelCardNote3()}</li>
            <li>{m.cursorlessPanelCardNote4()}</li>
            {source === "own" ? null : <li>{m.cursorlessPanelCardNote5()}</li>}
          </ul>
        </Block>
      </div>
    </div>
  );
}
