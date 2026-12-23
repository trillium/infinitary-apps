# A change whose phone files are all generated starts no iPhone or Android journey

- Status: kept (checked against the fork's tree at main 1de49129f; upstream main was not read)
- Commits: named when this change lands
- Upstream change: none seen in the fork's tree; not checked against upstream main
- Present in the tree: `scripts/fork-phone-scope.ts` `scripts/affected-phone.ts` (one import and one hook line) `scripts/affected-android.ts` (one import and one hook line) `tests/fork-phone-scope.test.ts` `docs/testing.md` ("What a task branch requests", the phone and Android rows)

## What

A change whose phone files are all generated ones selects no iPhone part and no Android journey part, and its task requests neither `phone.yml` nor `android.yml`. Generated means Android's `res/values*/strings*.xml`, its `*.generated.js`, `*.generated.kt`, `*.generated.json` and `*.generated.tsv`, and iOS's `*.lproj` files and its `*.generated.swift`, `*.generated.json` and `*.generated.js`; `pnpm check` already proves them current. A change that also edits hand-written phone code is chosen by those hand-written files alone. A generator's own script (`scripts/generate-phone-*.ts`) is not generated output and still counts.

## Why

The captain's words in FORK-1523: a change whose phone files are all generated starts no phone checks. Most phone checks since December 19 started from regenerated words files alone: 57 of 81 changes touching `ios/` and 67 of 76 touching `android/` held only generated phone files. The night's iPhone run covers a generated change that breaks a screen.

## Where it lives

`scripts/fork-phone-scope.ts` holds the rule; `scripts/affected-phone.ts` and `scripts/affected-android.ts` each call it once; `docs/testing.md` states it in two rows.

## Checked against upstream

Before this change the fork's choosers read generated files as phone inputs. Upstream main was not read for this entry.

## For the merge

Keep. The rule sits in the fork-owned `scripts/fork-phone-scope.ts`; each chooser holds one import and one hook line.
