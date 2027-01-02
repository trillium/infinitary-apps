import type {
  GitHubCliCheck,
  GitHubCliPreferenceView,
  GitHubCliRow,
} from "@shared/fork_githubCliPreference";
import { formatDateTime } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import { useEffect, useState } from "react";
import { Switch } from "../design";
import { SettingRow } from "./settingRows";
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

export function GitHubCliPreferenceRow() {
  const save = useSettingSave(() => window.infinitary.settings.getUseGitHubCli());
  useEffect(() => {
    void save.refresh();
  }, [save.refresh]);
  return (
    <SettingRow
      id="use-github-cli"
      error={save.error}
      title={m.settingsIntegrationsUseGitHubCli()}
      description={m.settingsIntegrationsUseGitHubCliDescription()}
      control={
        <Switch
          checked={save.value ?? true}
          disabled={save.value === null || save.saving}
          onChange={(enabled) =>
            void save.save(() => window.infinitary.settings.setUseGitHubCli(enabled))
          }
        />
      }
    />
  );
}

const CHECK_WORDS: Record<GitHubCliCheck, () => string> = {
  "gh-missing": m.settingsIntegrationsCliCheckGhMissing,
  "gh-signed-out": m.settingsIntegrationsCliCheckGhSignedOut,
  "gh-unreachable": m.settingsIntegrationsCliCheckGhUnreachable,
  "other-account": m.settingsIntegrationsCliCheckOtherAccount,
  "missing-access": m.settingsIntegrationsCliCheckMissingAccess,
  "no-repository": m.settingsIntegrationsCliCheckNoRepository,
  "cannot-read": m.settingsIntegrationsCliCheckCannotRead,
  "no-push": m.settingsIntegrationsCliCheckNoPush,
  refused: m.settingsIntegrationsCliCheckRefused,
  "token-remains": m.settingsIntegrationsCliCheckTokenRemains,
};

/** The words of one row: what passed and when, or the check that kept the present sign-in. */
export function githubCliRowWords(row: GitHubCliRow): string {
  const { outcome } = row;
  if (outcome.ok)
    return m.settingsIntegrationsCliPassed({
      time: formatDateTime(row.at),
      login: outcome.login,
      repo: outcome.repo || "-",
    });
  const check = CHECK_WORDS[outcome.check]();
  return outcome.nextAt === undefined
    ? m.settingsIntegrationsCliFailed({ check, detail: outcome.detail })
    : m.settingsIntegrationsCliFailedRetry({
        check,
        detail: outcome.detail,
        time: formatDateTime(outcome.nextAt),
      });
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
      style={{ margin: 0, padding: "0 var(--space-4) var(--space-2)", fontSize: "var(--text-sm)" }}
    >
      {githubCliRowWords(row)}
    </p>
  );
}
