import * as m from "@shared/i18n/messages.generated";
import {
  NO_RECOMMENDATION_TOOL,
  type RecommendationToolProblem,
  type RecommendationToolSetting,
  recommendationToolProblem,
} from "@shared/recommendationTool";
import { useId, useState } from "react";
import { useUseWhen, useWhenStore } from "../accounts/UseWhenPanel";
import { Button, Switch } from "../design";
import { SettingRow } from "./settingRows";

/**
 * Settings → Intelligence → Subscriptions: the Recommendation tool
 * (docs/use-when.md, "Asking my tool"), which ranks a provider's accounts
 * before a pick. Every control is a native field, select or button, so the
 * keyboard reaches each.
 */

export const TOOL_PROBLEM_WORDS: Record<RecommendationToolProblem, () => string> = {
  "plain-http": () => m.settingsRecToolProblemPlainHttp(),
  "bad-address": () => m.settingsRecToolProblemBadAddress(),
  "bad-path": () => m.settingsRecToolProblemBadPath(),
};

const CONTROL: React.CSSProperties = {
  font: "inherit",
  color: "var(--fg-1)",
  background: "var(--bg-2)",
  border: "1px solid var(--line-2)",
  borderRadius: "var(--radius-s)",
  padding: "var(--space-1) var(--space-2)",
};

function draftFor(kind: RecommendationToolSetting["kind"], from: RecommendationToolSetting) {
  if (kind === "http")
    return from.kind === "http" ? from : { kind, url: "", allowPlainHttp: false as boolean };
  if (kind === "command") return from.kind === "command" ? from : { kind, path: "" };
  return NO_RECOMMENDATION_TOOL;
}

export function RecommendationToolRow() {
  const data = useUseWhen();
  // A home that does not send the setting has no tool to set.
  if (!data?.recommendationTool) return null;
  return <ToolForm saved={data.recommendationTool} />;
}

function ToolForm({ saved }: { saved: RecommendationToolSetting }) {
  const [draft, setDraft] = useState<RecommendationToolSetting>(saved);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const kindId = useId();
  const valueId = useId();
  const problem = recommendationToolProblem(draft);
  const empty =
    (draft.kind === "http" && draft.url.trim() === "") ||
    (draft.kind === "command" && draft.path.trim() === "");
  const same = JSON.stringify(draft) === JSON.stringify(saved);
  const save = () => {
    if (saving || same || empty) return;
    setSaving(true);
    setError(null);
    const next =
      draft.kind === "http"
        ? { ...draft, url: draft.url.trim() }
        : draft.kind === "command"
          ? { ...draft, path: draft.path.trim() }
          : draft;
    window.infinitary.accounts
      .setRecommendationTool(next)
      .then(() => useWhenStore.getState().refresh())
      .catch((caught: unknown) =>
        setError(caught instanceof Error ? caught.message : String(caught)),
      )
      .finally(() => setSaving(false));
  };
  const onEnter = (event: React.KeyboardEvent) => {
    if (event.key === "Enter") save();
  };
  return (
    <SettingRow
      id="recommendation-tool"
      title={m.settingsRecToolTitle()}
      description={m.settingsRecToolDescription()}
      error={error}
      control={null}
      detail={
        <div
          data-recommendation-tool=""
          style={{ display: "grid", gap: "var(--space-2)", marginTop: "var(--space-3)" }}
        >
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: "var(--space-3)",
              alignItems: "center",
            }}
          >
            <label
              htmlFor={kindId}
              style={{ display: "inline-flex", gap: "var(--space-2)", alignItems: "center" }}
            >
              {m.settingsRecToolKindLabel()}
              <select
                id={kindId}
                value={draft.kind}
                onChange={(event) =>
                  setDraft(draftFor(event.target.value as RecommendationToolSetting["kind"], saved))
                }
                style={CONTROL}
              >
                <option value="none">{m.settingsRecToolKindNone()}</option>
                <option value="http">{m.settingsRecToolKindAddress()}</option>
                <option value="command">{m.settingsRecToolKindCommand()}</option>
              </select>
            </label>
          </div>
          {draft.kind === "http" && (
            <>
              <label htmlFor={valueId}>{m.settingsRecToolAddressLabel()}</label>
              <input
                id={valueId}
                value={draft.url}
                spellCheck={false}
                inputMode="url"
                style={CONTROL}
                onChange={(event) => setDraft({ ...draft, url: event.target.value })}
                onKeyDown={onEnter}
              />
              <span style={{ display: "inline-flex", gap: "var(--space-2)", alignItems: "center" }}>
                <Switch
                  aria-label={m.settingsRecToolPlainHttp()}
                  checked={draft.allowPlainHttp}
                  onChange={(allowPlainHttp) => setDraft({ ...draft, allowPlainHttp })}
                />
                {m.settingsRecToolPlainHttp()}
              </span>
            </>
          )}
          {draft.kind === "command" && (
            <>
              <label htmlFor={valueId}>{m.settingsRecToolPathLabel()}</label>
              <input
                id={valueId}
                value={draft.path}
                style={CONTROL}
                spellCheck={false}
                onChange={(event) => setDraft({ ...draft, path: event.target.value })}
                onKeyDown={onEnter}
              />
              <span style={{ color: "var(--fg-3)", fontSize: "var(--text-xs)" }}>
                {m.settingsRecToolCommandHint()}
              </span>
            </>
          )}
          {problem && !empty && (
            <span
              role="status"
              data-recommendation-problem={problem}
              style={{ color: "var(--warn)" }}
            >
              {TOOL_PROBLEM_WORDS[problem]()}
            </span>
          )}
          <div>
            <Button
              variant="secondary"
              size="sm"
              onClick={save}
              pending={saving}
              disabled={same || empty}
            >
              {m.settingsRecToolSave()}
            </Button>
          </div>
        </div>
      }
    />
  );
}
