import { isCheatsheetPageAddress } from "@shared/cursorlessCheatsheet";
import { separatorsFrom, separatorsText } from "@shared/cursorlessEngine";
import {
  DEFAULT_HAT_STABILITY,
  DEFAULT_HAT_WRITES,
  DEFAULT_NO_HINT_BOX,
  HAT_COLORS,
  HAT_SHAPES,
  HAT_STABILITY_CHOICES,
  HAT_WRITES_ANSWERS,
  type HatStabilityChoice,
  type HatWrites,
  NO_HINT_BOX_ANSWERS,
  type NoHintBox,
} from "@shared/hats";
import { HAT_COLOR_WORDS, HAT_SHAPE_WORDS } from "@shared/hatWords";
import * as m from "@shared/i18n/messages.generated";
import { useState } from "react";
import { useShellStore } from "../app/store";
import { saveBareHat, useBareHat } from "../commandServer/fork_bareHatState";
import { Switch } from "../design";
import { saveCheatsheetPage, useCheatsheetPage } from "../hats/cheatsheetState";
import { saveCursorlessEngine, useCursorlessEngine } from "../hats/cursorlessEngineState";
import { saveHats, saveTypeAtCursor, useHats } from "../hats/hatsState";
import { useStoredSave } from "./fork_useStoredSave";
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

const NO_HINT_WORDS: Record<NoHintBox, () => string> = {
  name: m.settingsKeyboardCursorlessNoHintBoxName,
  tag: m.settingsKeyboardCursorlessNoHintBoxTag,
  bare: m.settingsKeyboardCursorlessNoHintBoxBare,
};

const HAT_WRITES_WORDS: Record<HatWrites, () => string> = {
  "message-boxes": m.settingsKeyboardCursorlessHatWritesMessageBoxes,
  "every-box": m.settingsKeyboardCursorlessHatWritesEveryBox,
};

function ChoiceSelect<K extends string>({
  label,
  keys,
  words,
  value,
  disabled,
  onSave,
}: {
  label: string;
  keys: readonly K[];
  words: Record<K, () => string>;
  value: K;
  disabled: boolean;
  onSave: (value: K) => void;
}) {
  return (
    <select
      aria-label={label}
      disabled={disabled}
      value={value}
      onChange={(event) => onSave(event.currentTarget.value as K)}
    >
      {keys.map((key) => (
        <option key={key} value={key}>
          {words[key]()}
        </option>
      ))}
    </select>
  );
}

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

/**
 * The Cursorless cheatsheet page's address (docs/hats.md, "The cheatsheet"),
 * saved when the field loses focus or takes Enter. It needs nothing of the
 * hats, so the Cursorless switch never turns it off.
 */
function CheatsheetPageRow() {
  const sheet = useCheatsheetPage();
  const save = useStoredSave(
    { value: sheet.page, read: sheet.read },
    () => window.infinitary.settings.getCursorlessCheatsheetPage(),
    saveCheatsheetPage,
  );
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const commit = () => {
    if (draft === null) return;
    const next = draft.trim();
    setInvalid(!isCheatsheetPageAddress(next));
    if (!isCheatsheetPageAddress(next)) return;
    setDraft(null);
    if (next !== save.value.address) save.set({ address: next });
  };
  const title = m.settingsKeyboardCursorlessCheatsheet();
  return (
    <SettingRow
      id="cursorless-cheatsheet"
      error={
        (invalid ? m.settingsKeyboardCursorlessCheatsheetInvalid() : null) ??
        save.error ??
        sheet.refused
      }
      title={title}
      description={m.settingsKeyboardCursorlessCheatsheetDescription()}
      control={
        <input
          type="url"
          spellCheck={false}
          autoComplete="off"
          style={{ width: "calc(var(--space-6) * 9)", fontFamily: "var(--font-mono)" }}
          aria-label={title}
          aria-invalid={invalid}
          disabled={!sheet.read}
          value={draft ?? save.value.address}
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

/** Saying a hat alone clicks what it names (docs/talon-door.md, "Saying a hat alone"). */
function BareHatRow({ off }: { off: boolean }) {
  const { settings, read, refused } = useBareHat();
  const [error, setError] = useState<string | null>(null);
  return (
    <SettingRow
      id="cursorless-bare-hat"
      title={m.settingsKeyboardCursorlessBareHat()}
      description={error ?? refused ?? m.settingsKeyboardCursorlessBareHatDescription()}
      control={
        <Switch
          checked={settings.enabled}
          disabled={!read || off}
          aria-label={m.settingsKeyboardCursorlessBareHat()}
          onChange={(enabled) => {
            setError(null);
            void saveBareHat({ enabled }).catch((failed: unknown) =>
              setError(failed instanceof Error ? failed.message : String(failed)),
            );
          }}
        />
      }
    />
  );
}

export function CursorlessRows() {
  const { settings: storedHats, read, refused, typeAtCursor } = useHats();
  const {
    value: settings,
    error: hatsError,
    set: write,
  } = useStoredSave(
    { value: storedHats, read },
    () => window.infinitary.settings.getHats(),
    saveHats,
  );
  const typing = useStoredSave(
    { value: typeAtCursor ?? false, read: typeAtCursor !== null },
    () => window.infinitary.settings.getTypeAtCursor(),
    saveTypeAtCursor,
  );
  const storedEngine = useCursorlessEngine();
  const engine = useStoredSave(
    { value: storedEngine.settings, read: storedEngine.read },
    () => window.infinitary.settings.getCursorlessEngine(),
    saveCursorlessEngine,
  );
  const off = !read || !settings.enabled;
  const lineHeight = useShellStore((s) => s.hatsLineHeight);
  const setLineHeight = useShellStore((s) => s.setHatsLineHeight);
  const lineHeightError = useShellStore((s) =>
    s.appearanceError?.choice === "hatsLineHeight" ? s.appearanceError.message : null,
  );
  const cardCursor = useShellStore((s) => s.cursorlessCardCursor);
  const setCardCursor = useShellStore((s) => s.setCursorlessCardCursor);
  const cardCursorError = useShellStore((s) =>
    s.appearanceError?.choice === "cursorlessCardCursor" ? s.appearanceError.message : null,
  );
  const engineOff = off || !storedEngine.read;
  return (
    <div data-cursorless-settings="" style={{ marginBottom: ROW_GAP }}>
      <SettingRow
        id="cursorless"
        error={hatsError ?? typing.error ?? refused}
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
      <CheatsheetPageRow />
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
      <BareHatRow off={off} />
      {typeAtCursor !== null && (
        <SettingRow
          id="cursorless-type-at-cursor"
          title={m.settingsKeyboardCursorlessTypeAtCursor()}
          description={m.settingsKeyboardCursorlessTypeAtCursorDescription()}
          control={
            <Switch
              aria-label={m.settingsKeyboardCursorlessTypeAtCursor()}
              checked={typing.value}
              disabled={off}
              onChange={typing.set}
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
      <SettingRow
        id="cursorless-empty-boxes"
        title={m.settingsKeyboardCursorlessEmptyBoxes()}
        description={m.settingsKeyboardCursorlessEmptyBoxesDescription()}
        control={
          <Switch
            aria-label={m.settingsKeyboardCursorlessEmptyBoxes()}
            checked={settings.emptyBoxes !== false}
            disabled={off}
            onChange={(emptyBoxes) => write({ ...settings, emptyBoxes })}
          />
        }
      />
      <SettingRow
        id="cursorless-no-hint-box"
        title={m.settingsKeyboardCursorlessNoHintBox()}
        description={m.settingsKeyboardCursorlessNoHintBoxDescription()}
        control={
          <ChoiceSelect
            label={m.settingsKeyboardCursorlessNoHintBox()}
            keys={NO_HINT_BOX_ANSWERS}
            words={NO_HINT_WORDS}
            value={settings.noHintBox ?? DEFAULT_NO_HINT_BOX}
            disabled={off || settings.emptyBoxes === false}
            onSave={(noHintBox) => write({ ...settings, noHintBox })}
          />
        }
      />
      <SettingRow
        id="cursorless-hat-writes"
        title={m.settingsKeyboardCursorlessHatWrites()}
        description={m.settingsKeyboardCursorlessHatWritesDescription()}
        control={
          <ChoiceSelect
            label={m.settingsKeyboardCursorlessHatWrites()}
            keys={HAT_WRITES_ANSWERS}
            words={HAT_WRITES_WORDS}
            value={settings.hatWrites ?? DEFAULT_HAT_WRITES}
            disabled={off}
            onSave={(hatWrites) => write({ ...settings, hatWrites })}
          />
        }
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
        value={engine.value.wordSeparators}
        disabled={engineOff}
        error={engine.error ?? storedEngine.refused}
        onSave={(wordSeparators) => engine.set({ ...engine.value, wordSeparators })}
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
