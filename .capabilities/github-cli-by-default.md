# Each computer signs in to GitHub through its own GitHub CLI

- Status: kept (compared with upstream main a5f3b9c006)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Present in the tree: `src/core/forge/fork_preferGitHubCli.ts` `src/core/forge/fork_startPreferGitHubCli.ts` `src/shared/fork_githubCliPreference.ts` `src/core/forge/githubCli.ts` `docs/forge.md` `src/shared/contract-changes/github-cli-preferred.md`

## What

A setting, "Use GitHub CLI for GitHub", on by default, makes the home and every work computer sign in to github.com through its own GitHub CLI once that computer proves GitHub CLI answers as the same account, holds repo, workflow and read:org, and can push to a repository it works on. It then replaces the sign-in in place and deletes and confirms gone the token the app saved. A failed check keeps the present sign-in and retries with growing waits; each GitHub row says which check passed or failed. A Sign in to GitHub card tries GitHub CLI first.

## Why

The captain no longer preferred the GitHub integration after finding its device limit, and asked that each computer drop it if its command line works.

## Where it lives

src/core/forge (preferGitHubCli, startPreferGitHubCli, signIns `whoIs` `savedTokenOf` `savedTokenGone`), src/shared/fork_githubCliPreference.ts, src/core/helper (forges `preferCli`, signIns), src/core/devices/homeDevices.ts (`hearSignIns`), src/core/orchestrator (hostCardStack `cliFirst`, hostCards `askGh`), src/core/storage/settingsStore.ts, src/shared/wordsActions.ts, src/shared/settingsPlaces.ts, src/renderer/src/settings (GitHubCliPreference, IntegrationsTab, DeviceForgeRows), docs/forge.md, docs-site integrations page

## Checked against upstream

Upstream's GitHub CLI sign-in is chosen by a click only and has no proof, preference or retry.

## For the merge

Keep. `readGitHubCliToken` in `src/core/forge/githubCli.ts` drops `GIT_CONFIG_PARAMETERS` from the environment it gives gh, because the app's git route empties the credential helpers there and gh then cannot read its own sign-in; upstream commit 0a5f5c190 reworks that file, so a merge must keep the deletion. Upstream edits to `ForgeSignIns` or the forge-cli docs paragraph meet the small hooks above; the bulk is in fork-owned files.
