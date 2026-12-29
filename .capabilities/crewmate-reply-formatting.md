# A crewmate's own words show bold, code and lists

- Status: superseded (compared with upstream release v0.8.23 6808758448)
- Commits: `e25d17160`
- Upstream change: `551211652`
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: upstream pull request 1165, merged as 551211652

## What

A crewmate's own words on a task's Crewmate tab draw their Markdown instead of showing the marks as typed: headings, bulleted and numbered lists with their own start number and nesting, fenced code blocks, **bold** and `code`. Every other mark stays the text it was, a ** pair closes only on its own line, and words with no marks draw exactly as before. The working caret sits at the end of the last words, inside a list or code block. Reports keep their current drawing.

## Why

A bulleted reply read "- **What I tried:**" with its asterisks and backticks shown, which the person found hard to read on the Crewmate tab.

## Where it lives

src/renderer/src/cards/saidMarks.ts (the reader; returns data, never HTML), src/renderer/src/cards/SaidText.tsx (draws it as React elements), src/renderer/src/cards/CrewmateLines.tsx, src/renderer/src/cards/crewmate.css, src/renderer/src/cards/saidMarks.test.ts, tests/browser/crewmate-tab-said-marks.test.tsx, tests/helpers/browserHomes/crewmate-tab-said-marks.ts, release-notes/changes/crewmate-reply-formatted-text.json, .claude/skills/infinitary-design/components/cards/TaskCrewmate.prompt.md and docs/task-card-tabs.md.

## Checked against upstream

Upstream pull request 1165 has the same change, and the fork's copy matches it byte for byte except the docs hunk's context. The fork takes upstream's version when a merge brings upstream main in.

## Superseded

Upstream release v0.8.23 holds pull request 1165 as 551211652 (show a crewmate's replies with bold, code and lists instead of their marks). The rebuild on v0.8.23 takes it whole: saidMarks.ts, SaidText.tsx, their tests, the browser home and the release note equal upstream's, and the fork carries none of its own lines for this.
