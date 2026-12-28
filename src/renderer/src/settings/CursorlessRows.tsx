import {
  type CursorlessEngineSettings,
  separatorsFrom,
  separatorsText,
} from "@shared/cursorlessEngine";
import {
  DEFAULT_HAT_STABILITY,
  HAT_COLORS,
  HAT_SHAPES,
  HAT_STABILITY_CHOICES,
  type HatStabilityChoice,
  type HatsSettings,
} from "@shared/hats";
import { HAT_COLOR_WORDS, HAT_SHAPE_WORDS } from "@shared/hatWords";
import * as m from "@shared/i18n/messages.generated";
import { useState } from "react";
import { useShellStore } from "../app/store";
import { Switch } from "../design";
import { saveCheatsheet, useCheatsheet } from "../hats/cheatsheetState";
import { saveCursorlessEngine, useCursorlessEngine } from "../hats/cursorlessEngineState";
import { saveHats, saveTypeAtCursor, useHats } from "../hats/hatsState";
import { ROW_GAP, SettingRow } from "./settingRows";

/**
 * Settings → Keyboard's Cursorless group (docs/hats.md): a switch, on by
 * default, and under it the rows of VS Code's own Cursorless settings and the
 * window's line height for hats, which is this Mac's look rather than the
 * hats' settings. While the switch is off no hat is measured or drawn.
 */

const STABILITY_WORDS: Record<HatStabilityChoice, () => string> = {
  greedy: m.settingsKeyboardCursorlessStabilityGreedy,
  balanced: m.settingsKeyboardCursorlessStabilityBalanced,
  stable: m.settingsKeyboardCursorlessStabilityStable,
};

function Checks<K extends string>({
  name,
  keys,
  words,
  values,
  disabled,
  onChange,
}: {
  name: string;
  keys: readonly K[];
  words: Record<K, () => string>;
  values: Record<K, boolean>;
  disabled: boolean;
  onChange: (key: K, on: boolean) => void;
}) {
  return (
    <fieldset
      aria-label={name}
      style={{
        border: 0,
        padding: 0,
        margin: 0,
        display: "flex",
        flexWrap: "wrap",
        gap: "var(--space-3)",
        flexBasis: "100%",
        marginTop: "var(--space-2)",
      }}
    >
      {keys.map((key) => (
        <label
          key={key}
          style={{
            display: "flex",
            alignItems: "center",
            gap: "var(--space-1)",
            fontSize: "var(--text-sm)",
          }}
        >
          <input
            type="checkbox"
            checked={values[key]}
            disabled={disabled}
            onChange={(event) => onChange(key, event.target.checked)}
          />
          {words[key]()}
        </label>
      ))}
    </fieldset>
  );
}

function PercentRow({
  name,
  title,
  description,
  value,
  min,
  max,
  disabled,
  onSave,
}: {
  name: "size" | "height";
  title: string;
  description: string;
  value: number;
  min: number;
  max: number;
  disabled: boolean;
  onSave: (value: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    const parsed = Number.parseInt(draft ?? "", 10);
    setDraft(null);
    if (Number.isFinite(parsed)) onSave(Math.min(max, Math.max(min, parsed)));
  };
  return (
    <SettingRow
      id={`cursorless-${name}`}
      title={title}
      description={description}
      control={
        <input
          type="number"
          style={{ width: "calc(var(--space-6) * 3)" }}
          aria-label={title}
          min={min}
          max={max}
          disabled={disabled}
          value={draft ?? String(value)}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") commit();
          }}
        />
      }
    />
  );
}

/**
 * The word separators as one line of characters, read a character at a time
 * when the field loses focus or takes Enter, so `_-` and `_ -` save the same.
 */
function SeparatorsRow({
  value,
  disabled,
  error,
  onSave,
}: {
  value: readonly string[];
  disabled: boolean;
  error: string | null;
  onSave: (wordSeparators: string[]) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    setDraft(null);
    const next = separatorsFrom(draft);
    if (next.join("") !== value.join("")) onSave(next);
  };
  const title = m.settingsKeyboardCursorlessSeparators();
  return (
    <SettingRow
      id="cursorless-separators"
      error={error}
      title={title}
      description={m.settingsKeyboardCursorlessSeparatorsDescription()}
      control={
        <input
          type="text"
          spellCheck={false}
          autoComplete="off"
          style={{ width: "calc(var(--space-6) * 3)", fontFamily: "var(--font-mono)" }}
          aria-label={title}
          disabled={disabled}
          value={draft ?? separatorsText(value)}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") commit();
          }}
        />
      }
    />
  );
}

export function CursorlessRows() {
  const { settings, read, refused, typeAtCursor } = useHats();
  const cheatsheet = useCheatsheet();
  const [saveError, setSaveError] = useState<string | null>(null);
  const [cheatsheetError, setCheatsheetError] = useState<string | null>(null);
  const writeCheatsheet = (enabled: boolean) => {
    setCheatsheetError(null);
    void saveCheatsheet({ enabled }).catch((error: unknown) =>
      setCheatsheetError(error instanceof Error ? error.message : String(error)),
    );
  };
  const write = (next: HatsSettings) => {
    setSaveError(null);
    void saveHats(next).catch((error: unknown) =>
      setSaveError(error instanceof Error ? error.message : String(error)),
    );
  };
  const engine = useCursorlessEngine();
  const [engineError, setEngineError] = useState<string | null>(null);
  const writeEngine = (next: CursorlessEngineSettings) => {
    setEngineError(null);
    void saveCursorlessEngine(next).catch((error: unknown) =>
      setEngineError(error instanceof Error ? error.message : String(error)),
    );
  };
  const off = !read || !settings.enabled;
  const lineHeight = useShellStore((s) => s.hatsLineHeight);
  const setLineHeight = useShellStore((s) => s.setHatsLineHeight);
  const paneShapes = useShellStore((s) => s.hatsPaneShapes);
  const setPaneShapes = useShellStore((s) => s.setHatsPaneShapes);
  const paneShapesError = useShellStore((s) =>
    s.appearanceError?.choice === "hatsPaneShapes" ? s.appearanceError.message : null,
  );
  const lineHeightError = useShellStore((s) =>
    s.appearanceError?.choice === "hatsLineHeight" ? s.appearanceError.message : null,
  );
  const cardCursor = useShellStore((s) => s.cursorlessCardCursor);
  const setCardCursor = useShellStore((s) => s.setCursorlessCardCursor);
  const cardCursorError = useShellStore((s) =>
    s.appearanceError?.choice === "cursorlessCardCursor" ? s.appearanceError.message : null,
  );
  const engineOff = off || !engine.read;
  return (
    <div data-cursorless-settings="" style={{ marginBottom: ROW_GAP }}>
      <SettingRow
        id="cursorless"
        error={saveError ?? refused}
        title={m.settingsKeyboardCursorless()}
        description={m.settingsKeyboardCursorlessDescription({
          toggle: m.commandHatsToggle(),
          take: m.commandHatsTake(),
        })}
        control={
          <Switch
            aria-label={m.settingsKeyboardCursorless()}
            checked={read && settings.enabled}
            disabled={!read}
            onChange={(enabled) => write({ ...settings, enabled })}
          />
        }
      />
      <SettingRow
        id="cursorless-cheatsheet"
        error={cheatsheetError ?? cheatsheet.refused}
        title={m.settingsKeyboardCursorlessCheatsheet()}
        description={m.settingsKeyboardCursorlessCheatsheetDescription()}
        control={
          <Switch
            aria-label={m.settingsKeyboardCursorlessCheatsheet()}
            checked={cheatsheet.read && cheatsheet.settings.enabled}
            disabled={!cheatsheet.read}
            onChange={writeCheatsheet}
          />
        }
      />
      <SettingRow
        id="cursorless-show-on-start"
        title={m.settingsKeyboardCursorlessShowOnStart()}
        description={m.settingsKeyboardCursorlessShowOnStartDescription()}
        control={
          <Switch
            aria-label={m.settingsKeyboardCursorlessShowOnStart()}
            checked={settings.showOnStart}
            disabled={off}
            onChange={(showOnStart) => write({ ...settings, showOnStart })}
          />
        }
      />
      {typeAtCursor !== null && (
        <SettingRow
          id="cursorless-type-at-cursor"
          title={m.settingsKeyboardCursorlessTypeAtCursor()}
          description={m.settingsKeyboardCursorlessTypeAtCursorDescription()}
          control={
            <Switch
              aria-label={m.settingsKeyboardCursorlessTypeAtCursor()}
              checked={typeAtCursor}
              disabled={off}
              onChange={(on) => {
                setSaveError(null);
                void saveTypeAtCursor(on).catch((error: unknown) =>
                  setSaveError(error instanceof Error ? error.message : String(error)),
                );
              }}
            />
          }
        />
      )}
      <SettingRow
        id="cursorless-line-height"
        error={lineHeightError}
        title={m.settingsKeyboardCursorlessLineHeight()}
        description={m.settingsKeyboardCursorlessLineHeightDescription()}
        control={
          <Switch
            aria-label={m.settingsKeyboardCursorlessLineHeight()}
            checked={lineHeight}
            disabled={off}
            onChange={setLineHeight}
          />
        }
      />
      <SettingRow
        id="cursorless-card-cursor"
        error={cardCursorError}
        title={m.settingsKeyboardCursorlessCardCursor()}
        description={m.settingsKeyboardCursorlessCardCursorDescription()}
        control={
          <Switch
            aria-label={m.settingsKeyboardCursorlessCardCursor()}
            checked={cardCursor}
            disabled={off}
            onChange={setCardCursor}
          />
        }
      />
      <SettingRow
        id="cursorless-pane-shapes"
        error={paneShapesError}
        title={m.settingsKeyboardCursorlessPaneShapes()}
        description={m.settingsKeyboardCursorlessPaneShapesDescription()}
        control={
          <Switch
            aria-label={m.settingsKeyboardCursorlessPaneShapes()}
            checked={paneShapes}
            disabled={off}
            onChange={setPaneShapes}
          />
        }
      />
      <SettingRow
        id="cursorless-colors"
        title={m.settingsKeyboardCursorlessColors()}
        description={m.settingsKeyboardCursorlessColorsDescription()}
        control={null}
        below={
          <Checks
            name={m.settingsKeyboardCursorlessColors()}
            keys={HAT_COLORS}
            words={HAT_COLOR_WORDS}
            values={settings.colors}
            disabled={off}
            onChange={(key, on) =>
              write({ ...settings, colors: { ...settings.colors, [key]: on } })
            }
          />
        }
      />
      <SettingRow
        id="cursorless-shapes"
        title={m.settingsKeyboardCursorlessShapes()}
        description={m.settingsKeyboardCursorlessShapesDescription()}
        control={null}
        below={
          <Checks
            name={m.settingsKeyboardCursorlessShapes()}
            keys={HAT_SHAPES.filter((shape) => shape !== "default")}
            words={HAT_SHAPE_WORDS}
            values={settings.shapes}
            disabled={off}
            onChange={(key, on) =>
              write({ ...settings, shapes: { ...settings.shapes, [key]: on } })
            }
          />
        }
      />
      <PercentRow
        name="size"
        title={m.settingsKeyboardCursorlessSize()}
        description={m.settingsKeyboardCursorlessSizeDescription()}
        value={settings.sizeAdjustment}
        min={-90}
        max={300}
        disabled={off}
        onSave={(sizeAdjustment) => write({ ...settings, sizeAdjustment })}
      />
      <PercentRow
        name="height"
        title={m.settingsKeyboardCursorlessHeight()}
        description={m.settingsKeyboardCursorlessHeightDescription()}
        value={settings.verticalOffset}
        min={-100}
        max={100}
        disabled={off}
        onSave={(verticalOffset) => write({ ...settings, verticalOffset })}
      />
      <SeparatorsRow
        value={engine.settings.wordSeparators}
        disabled={engineOff}
        error={engineError ?? engine.refused}
        onSave={(wordSeparators) => writeEngine({ ...engine.settings, wordSeparators })}
      />
      <SettingRow
        id="cursorless-stability"
        title={m.settingsKeyboardCursorlessStability()}
        description={m.settingsKeyboardCursorlessStabilityDescription()}
        control={
          <select
            aria-label={m.settingsKeyboardCursorlessStability()}
            value={settings.stability ?? DEFAULT_HAT_STABILITY}
            disabled={off}
            onChange={(event) => {
              const stability = HAT_STABILITY_CHOICES.find(
                (choice) => choice === event.target.value,
              );
              if (stability) write({ ...settings, stability });
            }}
          >
            {HAT_STABILITY_CHOICES.map((choice) => (
              <option key={choice} value={choice}>
                {STABILITY_WORDS[choice]()}
              </option>
            ))}
          </select>
        }
      />
    </div>
  );
}
