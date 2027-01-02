import {
  type AccountUseWhen,
  type AccountUseWhenMap,
  type PreferEnds,
  USE_WHEN_MAX_AGENTS,
  type UseWhenCondition,
  type UseWhenState,
  type UseWhenStates,
  useWhenDays,
} from "@shared/accountUseWhen";
import * as m from "@shared/i18n/messages.generated";
import type { RecommendationOutcomes, RecommendationToolSetting } from "@shared/recommendationTool";
import type React from "react";
import { useEffect, useId, useRef, useState } from "react";
import { create } from "zustand";
import { Button } from "../design";
import { useRestLabel } from "../design/core/restLabel";
import { focusWithRing } from "../design/focus";
import { useUsedAnywayWords } from "./fork_useAnywayWords";
import { daysWords, hoursOf, hourWords, stateTag, whyWords } from "./useWhenWords";

/**
 * Use when on an account row (docs/use-when.md, "In Settings"): the line under
 * the row, its tag, the editor that opens from it and the words each one
 * speaks. The rule itself is kept at the home and read with each account's
 * state as the pick reads it now (`inf:accounts:use-when:read`).
 */

export type UseWhenData = {
  rules: AccountUseWhenMap;
  preferEnds: PreferEnds;
  state: UseWhenStates;
  /** The saved Recommendation tool; absent from a home without it. */
  recommendationTool?: RecommendationToolSetting;
  /** How the tool's last answer for each provider went, by provider. */
  toolOutcomes?: RecommendationOutcomes;
};

type UseWhenStore = {
  data: UseWhenData | undefined;
  refresh: () => Promise<void>;
};

export const useWhenStore = create<UseWhenStore>((set) => ({
  data: undefined,
  refresh: async () => {
    const read = window.infinitary?.accounts?.useWhen;
    if (typeof read !== "function") return;
    try {
      const answer = await read();
      set({ data: { ...answer, state: answer.state ?? {} } });
    } catch {
      // A read that fails keeps the last one; the tab's next refresh asks again.
    }
  },
}));

/** The read the Subscriptions tab keeps fresh with its own refresh and its quota push. */
export const useUseWhen = (): UseWhenData | undefined => useWhenStore((state) => state.data);

/** What a row needs to offer Use when; `off` dims it, saying why. */
export type UseWhenOffer = {
  rule: AccountUseWhen | undefined;
  state: UseWhenState | undefined;
  /** How the Recommendation tool's last answer for the account's provider went; absent while no tool is set. */
  toolOutcome?: RecommendationOutcomes[string];
  /** When its Prefer for crew work ends, in ms; absent holds until it is switched back. */
  preferEnd: number | undefined;
  /** Saves the rule; null puts it back to By the rules with no condition. */
  onSave: (rule: AccountUseWhen | null) => Promise<unknown>;
  /** Puts Prefer for crew work back to the rules (`pin` with no account). */
  onSwitchBack?: () => Promise<unknown>;
  off?: string;
};

const DAY_HOURS = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23,
];

const TAG: React.CSSProperties = {
  fontFamily: "var(--font-mono)",
  fontSize: 11,
  color: "var(--fg-2)",
  border: "1px solid var(--line-2)",
  borderRadius: "var(--radius-s)",
  padding: "0 6px",
  // A tag naming whose work a pass is for can be wider than its column, whose
  // neighbour is the account's meters: it wraps there instead of covering them.
  whiteSpace: "normal",
  overflowWrap: "anywhere",
  minWidth: 0,
  lineHeight: 1.5,
};

/**
 * The quiet tags beside an account's name: what holds it now, nothing while
 * its rules allow it, and whose work Use anyway lets past them until its next
 * reset (docs/use-when.md, "Use anyway").
 */
export function UseWhenTag({
  state,
  rule,
}: {
  state: UseWhenState | undefined;
  rule: AccountUseWhen | undefined;
}) {
  const held = stateTag(state, rule);
  const anyway = useUsedAnywayWords(state);
  return (
    <>
      {held && <RowTag words={held} why={whyWords(state, rule, false)} data-use-when-tag="" />}
      {anyway && <RowTag words={anyway.tag} why={anyway.why} data-use-anyway-tag="" />}
    </>
  );
}

function RowTag({
  words,
  why,
  ...hook
}: {
  words: string;
  why: string;
  "data-use-when-tag"?: "";
  "data-use-anyway-tag"?: "";
}) {
  const rest = useRestLabel(why, { fact: true });
  const label = m.settingsUseWhenTagAria({ tag: words, why });
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a fact shown on rest is a stop of its own, so the keyboard reads it as the pointer does
    <span role="img" aria-label={label} tabIndex={0} {...rest} {...hook} style={TAG}>
      {words}
    </span>
  );
}

const DEFAULT_CONDITION: Record<UseWhenCondition["k"], UseWhenCondition> = {
  hours: { k: "hours", from: 23, to: 7, days: "every" },
  keep: { k: "keep", pct: 40 },
  stretch: { k: "stretch", points: 10 },
  agents: { k: "agents", max: 3 },
  away: { k: "away", minutes: 30 },
  only: { k: "only", who: "crew" },
  tool: { k: "tool" },
};

const KINDS: { k: UseWhenCondition["k"]; label: () => string }[] = [
  { k: "hours", label: () => m.settingsUseWhenKindHours() },
  { k: "keep", label: () => m.settingsUseWhenKindKeep() },
  { k: "stretch", label: () => m.settingsUseWhenKindStretch() },
  { k: "agents", label: () => m.settingsUseWhenKindAgents() },
  { k: "away", label: () => m.settingsUseWhenKindAway() },
  { k: "only", label: () => m.settingsUseWhenKindOnly() },
  { k: "tool", label: () => m.settingsUseWhenKindTool() },
];

const FIELD: React.CSSProperties = {
  display: "inline-flex",
  gap: "var(--space-2)",
  alignItems: "center",
};

const CONTROL: React.CSSProperties = {
  font: "inherit",
  color: "var(--fg-1)",
  background: "var(--bg-2)",
  border: "1px solid var(--line-2)",
  borderRadius: "var(--radius-s)",
  padding: "2px 6px",
};

/** A whole-number field that takes a typed value once it is within its range. */
function NumberField({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  const [text, setText] = useState(String(value));
  return (
    <label style={FIELD}>
      {label}
      <input
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        step={1}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          const next = Number(event.target.value);
          if (event.target.value !== "" && Number.isInteger(next) && next >= min && next <= max)
            onChange(next);
        }}
        onBlur={() => setText(String(value))}
        style={{ ...CONTROL, width: 72 }}
      />
    </label>
  );
}

function ConditionRow({
  condition,
  rule,
  onChange,
  onRemove,
  model,
}: {
  condition: UseWhenCondition;
  rule: AccountUseWhen;
  /** A model's rule: its agent count is across all the model's accounts. */
  model?: boolean;
  onChange: (next: UseWhenCondition) => void;
  onRemove: () => void;
}) {
  const title = KINDS.find((kind) => kind.k === condition.k)?.label() ?? "";
  const hint = (words: string) => (
    <span style={{ color: "var(--fg-3)", fontSize: "var(--text-xs)" }}>{words}</span>
  );
  const hours = (field: "from" | "to", label: string) => {
    if (condition.k !== "hours") return null;
    return (
      <label style={FIELD}>
        {label}
        <select
          value={condition[field]}
          onChange={(event) => onChange({ ...condition, [field]: Number(event.target.value) })}
          style={CONTROL}
        >
          {DAY_HOURS.map((hour) => (
            <option key={hour} value={hour}>
              {hourWords(hour)}
            </option>
          ))}
        </select>
      </label>
    );
  };
  return (
    <fieldset
      data-use-when-condition={condition.k}
      style={{
        margin: 0,
        padding: "var(--space-1) 0",
        border: "none",
        display: "flex",
        flexWrap: "wrap",
        gap: "var(--space-3)",
        alignItems: "center",
      }}
    >
      <legend style={{ padding: 0, fontWeight: 500, color: "var(--fg-2)" }}>{title}</legend>
      {condition.k === "hours" && (
        <>
          {hours("from", m.settingsUseWhenFieldFrom())}
          {hours("to", m.settingsUseWhenFieldTo())}
          <label style={FIELD}>
            {m.settingsUseWhenFieldDays()}
            <select
              value={condition.days}
              onChange={(event) =>
                onChange({ ...condition, days: event.target.value as typeof condition.days })
              }
              style={CONTROL}
            >
              {useWhenDays.map((days) => (
                <option key={days} value={days}>
                  {daysWords(days)}
                </option>
              ))}
            </select>
          </label>
          {hint(m.settingsUseWhenHintHours())}
        </>
      )}
      {condition.k === "keep" && (
        <>
          <NumberField
            label={m.settingsUseWhenFieldPct()}
            value={condition.pct}
            min={1}
            max={99}
            onChange={(pct) => onChange({ ...condition, pct })}
          />
          {hint(m.settingsUseWhenHintKeep())}
        </>
      )}
      {condition.k === "stretch" && (
        <>
          <NumberField
            label={m.settingsUseWhenFieldPoints()}
            value={condition.points}
            min={1}
            max={100}
            onChange={(points) => onChange({ ...condition, points })}
          />
          {hint(
            hoursOf(rule) ? m.settingsUseWhenHintStretchNight() : m.settingsUseWhenHintStretchDay(),
          )}
        </>
      )}
      {condition.k === "agents" && (
        <>
          <NumberField
            label={m.settingsUseWhenFieldAgents()}
            value={condition.max}
            min={1}
            max={USE_WHEN_MAX_AGENTS}
            onChange={(max) => onChange({ ...condition, max })}
          />
          {hint(model ? m.settingsUseWhenModelHintAgents() : m.settingsUseWhenHintAgents())}
        </>
      )}
      {condition.k === "away" && (
        <>
          <NumberField
            label={m.settingsUseWhenFieldMinutes()}
            value={condition.minutes}
            min={1}
            max={1440}
            onChange={(minutes) => onChange({ ...condition, minutes })}
          />
          {hint(m.settingsUseWhenHintAway())}
        </>
      )}
      {condition.k === "tool" && hint(m.settingsUseWhenHintTool())}
      {condition.k === "only" && (
        <label style={FIELD}>
          {m.settingsUseWhenFieldWho()}
          <select
            value={condition.who}
            onChange={(event) =>
              onChange({ ...condition, who: event.target.value as typeof condition.who })
            }
            style={CONTROL}
          >
            <option value="crew">{m.settingsUseWhenWhoCrew()}</option>
            <option value="firstmate">{m.settingsUseWhenWhoFirstMate()}</option>
          </select>
        </label>
      )}
      <Button
        variant="ghost"
        size="sm"
        onClick={onRemove}
        aria-label={m.settingsUseWhenRemoveNamed({ condition: title })}
      >
        ×
      </Button>
    </fieldset>
  );
}

/**
 * The editor under a row: By the rules below or Only when I say, the
 * conditions of a rule each with its own controls and a remove, Add a
 * condition, and Done, which saves. Escape closes it unsaved.
 */
export function UseWhenEditor({
  account,
  rule,
  onSave,
  onClose,
  kinds = KINDS.map((kind) => kind.k),
  model = false,
}: {
  account: string;
  rule: AccountUseWhen | undefined;
  /** The conditions it may add: a model's rule reads hours, agents and nobody here only. */
  kinds?: readonly UseWhenCondition["k"][];
  /** A model's editor: no Only when I say, and its own words. */
  model?: boolean;
  onSave: (rule: AccountUseWhen | null) => Promise<unknown>;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<AccountUseWhen>(rule ?? { use: "rules", when: [] });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = useId();
  const first = useRef<HTMLInputElement>(null);
  const first2 = useRef<HTMLSelectElement>(null);
  const opener = useRef<Element | null>(null);
  useEffect(() => {
    opener.current = document.activeElement;
    // A model's editor has no choice of rule first, so focus starts on its Add a condition.
    const start = first.current ?? first2.current;
    if (start) focusWithRing(start);
  }, []);
  const close = () => {
    onClose();
    const back = opener.current;
    if (back instanceof HTMLElement && back.isConnected) focusWithRing(back);
  };
  const save = () => {
    if (saving) return;
    setSaving(true);
    setError(null);
    onSave(draft.use === "rules" && draft.when.length === 0 ? null : draft).then(
      close,
      (caught) => {
        setSaving(false);
        setError(caught instanceof Error ? caught.message : String(caught));
      },
    );
  };
  const keys = (event: React.KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    close();
  };
  const present = new Set(draft.when.map((condition) => condition.k));
  const label = { display: "flex", gap: "var(--space-2)", alignItems: "center" } as const;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Escape anywhere in the editor closes it, as in a dialog
    <div
      data-use-when={account}
      onKeyDown={keys}
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "var(--space-2)",
        fontSize: "var(--text-sm)",
        color: "var(--fg-1)",
      }}
    >
      {model && <b style={{ fontWeight: 500 }}>{m.settingsUseWhenEditGroup({ account })}</b>}
      <fieldset
        hidden={model}
        style={{ margin: 0, padding: 0, border: "none", display: "flex", gap: 16 }}
      >
        <legend style={{ padding: 0, paddingBottom: "var(--space-1)", fontWeight: 500 }}>
          {m.settingsUseWhenEditGroup({ account })}
        </legend>
        <label style={label}>
          <input
            ref={model ? undefined : first}
            type="radio"
            name={name}
            checked={draft.use === "rules"}
            onChange={() => setDraft({ ...draft, use: "rules" })}
          />
          {m.settingsUseWhenEditRules()}
        </label>
        <label style={label}>
          <input
            type="radio"
            name={name}
            checked={draft.use === "say"}
            onChange={() => setDraft({ ...draft, use: "say" })}
          />
          {m.settingsUseWhenEditSay()}
        </label>
      </fieldset>
      {draft.use === "say" ? (
        <span style={{ color: "var(--fg-3)" }}>{m.settingsUseWhenEditSayHint()}</span>
      ) : (
        <>
          <span style={{ color: "var(--fg-3)" }}>
            {draft.when.length > 0
              ? m.settingsUseWhenEditAll()
              : model
                ? m.settingsUseWhenModelEditNone()
                : m.settingsUseWhenEditNone()}
          </span>
          {draft.when.map((condition, index) => (
            <ConditionRow
              key={condition.k}
              condition={condition}
              rule={draft}
              model={model}
              onChange={(next) =>
                setDraft({
                  ...draft,
                  when: draft.when.map((entry, at) => (at === index ? next : entry)),
                })
              }
              onRemove={() =>
                setDraft({ ...draft, when: draft.when.filter((_, at) => at !== index) })
              }
            />
          ))}
          <select
            ref={model ? first2 : undefined}
            aria-label={m.settingsUseWhenEditAdd()}
            value=""
            onChange={(event) => {
              const k = event.target.value as UseWhenCondition["k"];
              if (k) setDraft({ ...draft, when: [...draft.when, DEFAULT_CONDITION[k]] });
            }}
            style={{ ...CONTROL, alignSelf: "flex-start" }}
          >
            <option value="">{m.settingsUseWhenEditAdd()}</option>
            {KINDS.filter((kind) => kinds.includes(kind.k)).map((kind) => (
              <option key={kind.k} value={kind.k} disabled={present.has(kind.k)}>
                {kind.label()}
              </option>
            ))}
          </select>
        </>
      )}
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <Button variant="primary" size="sm" onClick={save} pending={saving}>
          {m.settingsUseWhenDone()}
        </Button>
        <Button variant="ghost" size="sm" onClick={close}>
          {m.settingsUseWhenCancel()}
        </Button>
        {error && (
          <span role="alert" style={{ color: "var(--danger)" }}>
            {error}
          </span>
        )}
      </div>
    </div>
  );
}
