# A crewmate's own words show bold, code and lists

- Status: kept (compared with upstream main; upstream pull request 1165 is open and not yet merged, so the fork carries it ahead of upstream)
- Commits: `e25d17160` `704f752b5`
- Upstream change: none yet; upstream pull request 1165 carries the same change. When it merges upstream, a fork merge takes upstream's version and this entry is dropped.
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: upstream pull request 1165

## What

A crewmate's own words on a task's Crewmate tab draw their Markdown instead of showing the marks as typed: headings, bulleted and numbered lists with their own start number and nesting, fenced code blocks, **bold** and `code`. Every other mark stays the text it was, a ** pair closes only on its own line, and words with no marks draw exactly as before. The working caret sits at the end of the last words, inside a list or code block. Reports keep their current drawing.

## Why

A bulleted reply read "- **What I tried:**" with its asterisks and backticks shown, which the person found hard to read on the Crewmate tab.

## Where it lives

src/renderer/src/cards/saidMarks.ts (the reader; returns data, never HTML), src/renderer/src/cards/SaidText.tsx (draws it as React elements), src/renderer/src/cards/CrewmateLines.tsx, src/renderer/src/cards/crewmate.css, src/renderer/src/cards/saidMarks.test.ts, tests/browser/crewmate-tab-said-marks.test.tsx, tests/helpers/browserHomes/crewmate-tab-said-marks.ts, release-notes/changes/crewmate-reply-formatted-text.json, .claude/skills/infinitary-design/components/cards/TaskCrewmate.prompt.md and docs/task-card-tabs.md.

## Checked against upstream

Upstream pull request 1165 has the same change, and the fork's copy matches it byte for byte except the docs hunk's context. The fork takes upstream's version when a merge brings upstream main in.
