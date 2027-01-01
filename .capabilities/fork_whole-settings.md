# The iPhone lists every setting of the computer

- Status: kept (compared with upstream release v0.8.24 4bba6f4b7)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/shared/fork_wholeSettings.ts` `src/shared/fork_wholeSettingsTable.ts` `src/core/dispatcher/fork_wholeSettingsHandlers.ts` `ios/Infinitary/InfinitaryKit/Sources/InfinitaryKit/fork_PhoneWholeSettings.swift` `ios/Infinitary/InfinitaryApp/fork_PhoneWholeSettingsPage.swift` `docs/helper/fork_whole-settings.md`

## What

Settings on the iPhone and iPad has a last row under First mate, All settings. Its page lists every setting of the first mate's computer that a phone may change, under the computer's own Settings sections, and changes them there: a switch in its list, anything else on a page of its own with Save. The computer serves the rows, so the phone holds no list of settings. A last row, Not on this page, names each setting left out and why. The page's first row is the device's own switch, on by default.

Every line of the action catalog and every act outside it is named once in `WHOLE_SETTINGS_TABLE`, offered or left out with a ground, and a test fails for a setting in neither list. A setting of the computer's Settings that neither list holds is left out in `WHOLE_SETTINGS_BESIDE`, and the same test fails for a row of Settings named nowhere.

## Why

The maintainer asked for the full Infinitary settings on their iPhone. Upstream's phone Settings holds six of the computer's pages; everything else was set at a computer or asked of the first mate.

## Where it lives

The files above, src/core/dispatcher/fork_handlers.ts (the two channels' handlers), src/shared/fork_actionCoverage.ts, src/shared/fork_ipcTestLists.ts and src/shared/fork_changePresses.ts (the channels' places in upstream's lists), src/shared/contract-changes/whole-settings.md, the `forkWhole…` messages in src/shared/i18n/messages/en/fork.json, English only, ios/Infinitary/InfinitaryApp/fork_PhoneReadCardsAloudRow.swift (the Read cards aloud row, moved out of PhoneSettingsSheet.swift unchanged to make room for the section's lines there), scripts/fork_phone-part-owners.ts (the fork's list of the phone check's owner rows, which gains two: the All settings page and the Read cards aloud row), scripts/fork_iphone-only-parts.ts (the fork's line of upstream's list of iPhone-only parts, moved out of it), tests/helpers/fork_phoneWholeSettings.ts, the tests beside each file, ios/Infinitary/InfinitaryKit/Tests/InfinitaryKitTests/fork_PhoneWholeSettingsTests.swift with Fixtures/fork_whole-settings.json, ios/Infinitary/InfinitaryUITests/fork_PhoneJourney+WholeSettings.swift, docs/ios.md ("Every setting of the computer"), docs/test-cohorts/fork_whole-settings.md, the docs site's iPhone and iPad page, release-notes/changes/fork_whole-settings.json

## Checked against upstream

Upstream's phone asks the computer's Settings pages one by one (Keyboard, Projects, Intelligence, Runbooks, Usage, Automation), each drawn by its own Swift page, and offers no other setting. Upstream answers Settings, Secrets only to a computer's own window; this page serves no row of it.

## For the merge

Keep. Upstream files take only the lines that plug it in: channels/call.ts spreads `wholeSettingsChannels`; dispatcher.ts hands `forkHandlers` the whole dispatcher; generate-phone-contract.ts names the two requests on the fork's hats line; uiActionsNot.ts lists the page's change request among the requests no window control sends; tests/fixtures/phone-phrase-exceptions.json gives the page's phrases, which only the iPhone and iPad app uses, their reason; PhoneSettingsSheet.swift has the `whole` section's case and one line in each of its switches, the page in `content`, and Back's three lines; PhoneSettingsParts.swift's `PhoneStopsPage` takes `yieldsToTextInput` and hands it to its key owner, which the page's typed fields need; android-test-plan.ts hands on `IPHONE_PARTS_WITHOUT_ANDROID` from the fork's file; phone-test-plan.ts has the `whole-settings` part's row, with its recorded time and amounts in phone-part-times.json and phone-work.json and its test's name in tests/fixtures/phone-test-plan/xcode-27.1-tests.json; tests/helpers/phoneSettings.ts adds `whole` to the test home's state; biome.json lists the whole-core test as an integration file. A setting upstream adds fails `fork_wholeSettingsTable.test.ts` until the table offers it or leaves it out.
