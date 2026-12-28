# A fork build open as a view follows its fork home's own copy

- Status: kept (compared with upstream main a5f3b9c006 and release v0.8.20 205dcebba)
- Commits: `80032c0b2` `e12602746` `138d77947` `b36a818e1` `c7fdc8224` `e4044d68a` `d89bda9e0` `f00087b4d` `d96df3b34` `461de1a5b` `f8873d073` `dd0004469` `d83cbe25c` `84c05b791` `182ccc9cb` `c0c000a46`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

An app open on another computer follows its home's version (`AppFollowsHome`). A fork build's updates are off and the release feed holds no fork version, so such an app on a Mac never could: it asked the feed and answered `unpublished`.
Now, when the view is a packaged Mac fork build, `follow` fetches the home's own bundle over the connection, the archive a work computer takes (`/firstmate`, now asked with `view: true` and the `app-fetch-as-view` contract change, which lets a listed key of a computer that only controls the home get it), unpacks it into the app's data folder and refuses it unless its signature verifies, names the same leaf certificate as the running copy (its designated requirement; every Mac's self-signed certificate has the same name, so the name alone tells nothing) and carries the version the home said. A refusal reports `failed` with the app's words at once (`final` on the failed follow result). `installFollowed` then saves the crew's work, asks again that nobody uses the app, and starts a detached shell that waits for the app to quit, renames the running bundle into a kept `previous` folder, renames the unpacked one into its place and opens it, putting the old one back should that fail. Every step is told to the home with `inf:devices:app-follow` as for any follow.

## Why

The MacBook's app sat on 0.8.14-alpha.113-1 with an Update the app card, because its home runs fork versions that no feed publishes. Part view-follows-home of the plan to keep every computer on one version (the fleet update feature set).

## Where it lives

src/core/update/homeCopyFollow.ts, src/core/update/homeCopyMac.ts, src/main/host/homeCopyFor.ts, src/main/view/homeCopyFetch.ts, and small hooks in src/main/view/viewBackend.ts (the `homeCopy` option and its use for the follower's updater), src/main/app.ts (`homeCopyFor`), src/main/shellOptions.ts (the `homeCopy` option) and src/main/shell.ts (`makeView` forwards it to each view), src/core/update/appFollowsHome.ts (`final`), src/core/devices/pairing.ts (`opened`), src/core/devices/dial.ts (`fetchFirstmateAsView`), src/shared/connection.ts (`view`), src/shared/appFollow.ts, src/shared/contract-changes/app-fetch-as-view.md, the eight `updateHomeCopy…` words (English only, `.capabilities/english-only/messages.txt`), docs/view.md ("A fork build follows the home's own copy"), and the tests homeCopyFollow.test.ts, homeCopyMac.test.ts, homeCopySwap.test.ts (integration), homeCopyFor.test.ts, pairing.test.ts, appFollowsHome.test.ts and the journeys in tests/e2e/app-follows-home.spec.ts.

## Checked against upstream

Upstream main a5f3b9c006 and v0.8.20 have no fork builds: a build with updates off never follows its home, and `/firstmate` sends only to a computer that runs work.

## For the merge

Keep. The setting is on by default (`INFINITARY_FOLLOW_HOME_COPY=off` or a `follow-home-copy-off` file in the data folder switches it off). The edits to upstream's files are hooks: keep `homeCopy` in viewBackend.ts's `AppFollowsHome` construction and its option, `homeCopyFor` in app.ts, the `homeCopy` option in shellOptions.ts and its forwarding line in `Shell.makeView` (app.ts passes it through a spread no type check covers, so dropping the line switches the feature off silently), the `final` check in `AppFollowsHome`, the `view` field and `opened`'s view branch. Keep `app-fetch-as-view.md` in the contract folder.
