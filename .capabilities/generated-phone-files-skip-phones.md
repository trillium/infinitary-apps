# Generated phone words that change only their words start no iPhone part; generated Android files start no journey

- Status: kept (compared with upstream release v0.8.23 6808758448)
- Commits: `8ff31f2e0` `f12947e72`
- Upstream change: none seen in the fork's tree; not checked against upstream main
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `scripts/fork-phone-scope.ts` `scripts/affected-phone.ts` (one import, one hook block for the words check with the readFile reader it now reads from moved up beside it, the summary line that names the skipped words files, around line 1401, and the empty-name filter in wordsLines, around lines 270-272, which keeps a card style line from reading as a word) `scripts/affected-android.ts` (one import and one hook line) `scripts/android-test-plan.ts` (one line in ANDROID_LANE_FILES, an upstream file) `tests/fork-phone-scope.test.ts` `tests/fork-phone-scope.integration.test.ts` (the choosers run as Node programs on scratch repositories) `biome.json` (one line in the unit-cohort exclusions, an upstream file, which keeps the integration file out of the unit cohort) `docs/testing.md` ("What a task branch requests", the phone and Android rows, and the sections they point to) `docs/ios.md` (the phone section)

## What

A generated phone words file whose change edits only its words selects no iPhone part, and a change whose phone files are all such words files requests no phone check. Words files are Android's `res/values*/strings*.xml` and its generated files, and iOS's `*.lproj` strings, its generated messages, the card and panel hosts, the card catalog and the generated words JSON. Upstream v0.8.23 moved the messages out of the hosts into the card catalog (`CardCatalog.generated.js`), whose change is words alone when each changed line sits in a message the catalog lists. A generated file whose change also edits code, and any other generated iOS file, still selects the iPhone check as before. Android journeys read no generated file: a change whose Android files are all generated requests no Android check. A change that also edits hand-written phone code is chosen by those hand-written files and the generated files that still count. A generator's own script (`scripts/generate-phone-*.ts`) is not generated output and still counts. `pnpm check` already proves the generated files current.

## Why

The approved plan for FORK-1523, part words-skip-phones, says changes that only add words stop starting phone checks. The captain chose on the review card "Skip words only; card code changes still start the iPhone check". The basis in FORK-1523's report: since December 19, 57 of 81 changes touching `ios/` and 67 of 76 touching `android/` held only generated phone files. Until the nightly iPhone run (FORK-1538) lands, no iPhone or Android journey runs by itself on these changes: a words-only change runs none, and a card code change runs the iPhone check only when its crewmate requests it.

## Where it lives

`scripts/fork-phone-scope.ts` holds the rule; `scripts/affected-phone.ts` calls it once with `wordsReach` (the iPhone chooser's reader that tells words from code); `scripts/affected-android.ts` calls it once for every generated file. `docs/testing.md` states it in its two rows and in the sections they point to, and `docs/ios.md` says it in its phone section.

## Checked against upstream

Before this change the fork's choosers read generated files as phone inputs. Upstream main was not read for this entry.

## For the merge

Keep. The rule sits in the fork-owned `scripts/fork-phone-scope.ts`; each chooser holds one import and one hook block (`scripts/affected-phone.ts` also holds the moved `readFile` reader, the card catalog's branch in that hook block, the summary line around line 1401 and the empty-name filter around lines 270-272, which an upstream merge must keep), and `scripts/android-test-plan.ts` holds one line in `ANDROID_LANE_FILES` that an upstream merge must keep. `biome.json` holds one exclusion line that an upstream merge must keep, or the integration test file would run in the unit cohort and fail its fence.
