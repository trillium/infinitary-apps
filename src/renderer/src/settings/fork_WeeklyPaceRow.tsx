import { aheadOfPace, type WeeklyPaceChange, type WeeklyPaceView } from "@shared/fork_weeklyPace";
import { formatDateTime } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import { useCallback, useEffect, useId, useState } from "react";
import { Button, Switch } from "../design";
import { SettingRow } from "./settingRows";

/**
 * Settings → Intelligence → Subscriptions: Weekly pace
 * (docs/fork_weekly-pace.md). Every control is a native field, switch or button,
 * so the keyboard reaches each.
 */

/** A reading moves as accounts are read, far slower than this. */
const REREAD_MS = 15_000;

const WHEN: Intl.DateTimeFormatOptions = {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
};

const CONTROL: React.CSSProperties = {
  font: "inherit",
  color: "var(--fg-1)",
  background: "var(--bg-2)",
  border: "1px solid var(--line-2)",
  borderRadius: "var(--radius-s)",
  padding: "var(--space-1) var(--space-2)",
};

export function paceStatusWords(view: WeeklyPaceView, now: number): string[] {
  if (!view.on) return [];
  if (view.useAllUntil !== undefined && view.useAllUntil > now)
    return [m.settingsWeeklyPaceUsingAll({ when: formatDateTime(view.useAllUntil, WHEN) })];
  if (view.usedPercent === undefined || view.gonePercent === undefined)
    return [m.settingsWeeklyPaceNoReading()];
  const numbers = {
    used: String(Math.round(view.usedPercent)),
    gone: String(Math.round(view.gonePercent)),
  };
  return [
    aheadOfPace(view.usedPercent, view.gonePercent)
      ? m.settingsWeeklyPaceAhead(numbers)
      : m.settingsWeeklyPaceNotAhead(numbers),
    ...(view.begins !== undefined && view.begins > now
      ? [m.settingsWeeklyPaceNotStarted({ when: formatDateTime(view.begins, WHEN) })]
      : []),
    ...(view.expiring ? [m.settingsWeeklyPaceExpiring()] : []),
    ...(view.waiting > 0 ? [m.settingsWeeklyPaceWaiting({ count: view.waiting })] : []),
    m.settingsWeeklyPaceAccounts({ count: view.logins }),
  ];
}

export function WeeklyPaceRow() {
  const [view, setView] = useState<WeeklyPaceView | null>(null);
  const [until, setUntil] = useState("");
  const [error, setError] = useState<string | null>(null);
  const untilId = useId();
  const read = useCallback(() => {
    window.infinitary.accounts
      .weeklyPace()
      .then(setView)
      // A first mate's computer without the channel has no pace to show.
      .catch(() => setView(null));
  }, []);
  useEffect(() => {
    read();
    const timer = setInterval(read, REREAD_MS);
    return () => clearInterval(timer);
  }, [read]);
  if (!view) return null;
  const change = (next: WeeklyPaceChange) => {
    setError(null);
    window.infinitary.accounts
      .setWeeklyPace(next)
      .then(read)
      .catch((caught: unknown) =>
        setError(caught instanceof Error ? caught.message : String(caught)),
      );
  };
  const now = Date.now();
  const usingAll = view.useAllUntil !== undefined && view.useAllUntil > now;
  const at = Date.parse(until);
  const set = () => {
    if (at > Date.now()) change({ useAllUntil: new Date(at).toISOString() });
  };
  return (
    <SettingRow
      id="weekly-pace"
      title={m.settingsWeeklyPaceTitle()}
      description={m.settingsWeeklyPaceDescription()}
      error={error}
      control={
        <Switch
          aria-label={m.settingsWeeklyPaceTitle()}
          checked={view.on}
          onChange={(on) => change({ on })}
        />
      }
      detail={
        view.on && (
          <div
            data-weekly-pace=""
            style={{ display: "grid", gap: "var(--space-2)", marginTop: "var(--space-3)" }}
          >
            <span role="status">{paceStatusWords(view, now).join(" ")}</span>
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: "var(--space-2)",
                alignItems: "center",
              }}
            >
              <label htmlFor={untilId}>{m.settingsWeeklyPaceUseAllLabel()}</label>
              <input
                id={untilId}
                type="datetime-local"
                value={until}
                style={CONTROL}
                onChange={(event) => setUntil(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") set();
                }}
              />
              <Button variant="secondary" size="sm" onClick={set} disabled={!(at > now)}>
                {m.settingsWeeklyPaceUseAllSet()}
              </Button>
              {usingAll && (
                <Button variant="secondary" size="sm" onClick={() => change({ useAllUntil: null })}>
                  {m.settingsWeeklyPaceUseAllClear()}
                </Button>
              )}
            </div>
          </div>
        )
      }
    />
  );
}
