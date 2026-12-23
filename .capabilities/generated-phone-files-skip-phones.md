# A change whose phone files are all generated starts no iPhone or Android journey

- Status: kept (checked against the fork's tree at main 1de49129f; upstream main was not read)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none seen in the fork's tree; not checked against upstream main
- Present in the tree: `scripts/fork-phone-scope.ts` `scripts/affected-phone.ts` (one import and one hook line, and the summary line that names the skipped generated files, around line 1401) `scripts/affected-android.ts` (one import and one hook line) `scripts/android-test-plan.ts` (one line in `ANDROID_LANE_FILES`, an upstream file) `tests/fork-phone-scope.test.ts` `docs/testing.md` ("What a task branch requests", the phone and Android rows, and the sections they point to) `docs/ios.md` (the phone section)

## What

A change whose phone files are all generated ones selects no iPhone part and no Android journey part, and its task requests neither `phone.yml` nor `android.yml`. Generated means Android's `res/values*/strings*.xml`, its `*.generated.js`, `*.generated.kt`, `*.generated.json` and `*.generated.tsv`, and iOS's `*.lproj` files and its `*.generated.swift`, `*.generated.json` and `*.generated.js`; `pnpm check` already proves them current. A change that also edits hand-written phone code is chosen by those hand-written files alone. A generator's own script (`scripts/generate-phone-*.ts`) is not generated output and still counts.

## Why

The approved plan for FORK-1523, part words-skip-phones, names this rule: a change whose phone files are all generated starts no phone checks. The basis in FORK-1523's report: since December 19, 57 of 81 changes touching `ios/` and 67 of 76 touching `android/` held only generated phone files. Until the nightly iPhone run (FORK-1538) lands, no iPhone or Android journey runs on these changes in the fork, so a generated change that breaks a screen shows only in a manual request or at the phone release.

## Where it lives

`scripts/fork-phone-scope.ts` holds the rule; `scripts/affected-phone.ts` and `scripts/affected-android.ts` each call it once; `docs/testing.md` states it in its two rows and in the sections they point to, and `docs/ios.md` says it in its phone section.

## Checked against upstream

Before this change the fork's choosers read generated files as phone inputs. Upstream main was not read for this entry.

## For the merge

Keep. The rule sits in the fork-owned `scripts/fork-phone-scope.ts`; each chooser holds one import and one hook line (`scripts/affected-phone.ts` also holds the summary line around line 1401, which an upstream merge must keep), and `scripts/android-test-plan.ts` holds one line in `ANDROID_LANE_FILES` that an upstream merge must keep.
