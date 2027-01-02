import type {
  GitHubCliCheck,
  GitHubCliPreferenceView,
  GitHubCliRow,
} from "@shared/fork_githubCliPreference";
import { formatDateTime } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import { useEffect, useState } from "react";
import { Switch } from "../design";
import { SettingError } from "./settingRows";
import { useSettingSave } from "./useSettingSave";

/**
 * Use GitHub CLI for GitHub (`docs/forge.md`, "Use GitHub CLI for GitHub"):
 * its switch above the GitHub sign-ins, and under each computer's GitHub row
 * the line saying that GitHub CLI passed and when, or which check kept the
 * present sign-in.
 */

const READ_EVERY_MS = 10_000;

/** The home's last tries, read again every few seconds while Settings shows; null until read or from an older home. */
export function useGitHubCliPreference(): GitHubCliPreferenceView | null {
  const [view, setView] = useState<GitHubCliPreferenceView | null>(null);
  useEffect(() => {
    let live = true;
    const read = () =>
      window.infinitary.forges
        .cliPreference()
        .then((next) => live && setView(next))
        // An older home has no such request, so no line is drawn.
        .catch(() => undefined);
    void read();
    const timer = setInterval(() => void read(), READ_EVERY_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, []);
  return view;
}

/** The switch as a flat row of "Where your projects live", divided and padded like its neighbors. */
export function GitHubCliPreferenceRow() {
  const save = useSettingSave(() => window.infinitary.settings.getUseGitHubCli());
  useEffect(() => {
    void save.refresh();
  }, [save.refresh]);
  return (
    <div
      data-setting="use-github-cli"
      style={{
        padding: "var(--space-3) var(--space-4)",
        borderTop: "1px solid var(--line-1)",
        display: "flex",
        flexDirection: "column",
        gap: "var(--space-2)",
      }}
    >
      <div className="fm-integrations-inbox-head">
        <div>
          <div className="fm-integrations-inbox-crew-title">
            {m.settingsIntegrationsUseGitHubCli()}
          </div>
          <p className="fm-integrations-door-lead">
            {m.settingsIntegrationsUseGitHubCliDescription()}
          </p>
        </div>
        <Switch
          checked={save.value ?? true}
          aria-label={m.settingsIntegrationsUseGitHubCli()}
          disabled={save.value === null}
          onChange={(enabled) =>
            void save.save(
              () => window.infinitary.settings.setUseGitHubCli(enabled),
              () => enabled,
            )
          }
        />
      </div>
      <SettingError error={save.error} surface="use-github-cli" />
    </div>
  );
}

/** The check's own words; `other-account` and `missing-access` are said from the core's detail, which names the accounts or the access, and `token-remains` has its own sentence. */
const CHECK_WORDS: Partial<Record<GitHubCliCheck, () => string>> = {
  "gh-missing": m.settingsGitHubCliGhMissing,
  "gh-signed-out": m.settingsGitHubCliGhSignedOut,
  "gh-unreachable": m.settingsGitHubCliGhUnreachable,
  "no-repository": m.settingsGitHubCliNoRepository,
  "cannot-read": m.settingsGitHubCliCannotRead,
  "no-push": m.settingsGitHubCliNoPush,
  refused: m.settingsGitHubCliRefused,
};

/** The words of one row: what passed and when, or the check that kept the present sign-in, each fact said once. */
export function githubCliRowWords(row: GitHubCliRow): string {
  const { outcome } = row;
  if (outcome.ok)
    return m.settingsGitHubCliPassed({
      time: formatDateTime(row.at),
      login: outcome.login,
      repo: outcome.repo,
    });
  // The detail names the accounts or the missing access, which the check's own words cannot.
  const said = CHECK_WORDS[outcome.check]?.() ?? outcome.detail;
  const first =
    outcome.check === "token-remains"
      ? m.settingsGitHubCliTokenRemains()
      : m.settingsGitHubCliStays({ said });
  if (outcome.nextAt === undefined) return first;
  return m.settingsGitHubCliRetry({ first, time: formatDateTime(outcome.nextAt) });
}

/** The line under one computer's GitHub row: `computer` is a device id, null for the first mate's computer. */
export function GitHubCliProofLine({
  computer,
  view,
}: {
  computer: string | null;
  view: GitHubCliPreferenceView | null;
}) {
  const row = view?.rows.find(
    (entry) => entry.computer === computer && entry.host === "github.com",
  );
  if (!row) return null;
  return (
    <p
      className="fm-forges-sub"
      role="status"
      data-github-cli-proof={computer ?? "home"}
      data-github-cli-state={row.outcome.ok ? "passed" : row.outcome.check}
      style={{
        margin: 0,
        padding: "0 var(--space-4) var(--space-2) calc(var(--space-4) + 20px)",
        fontSize: "var(--text-sm)",
      }}
    >
      {githubCliRowWords(row)}
    </p>
  );
}
