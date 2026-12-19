# Talon voice commands generated from the Vim preset

- Status: kept (compared with upstream main c24fdfca9)
- Commits: `dd648c3c9`
- Upstream change: none

## What

scripts/talon-keyboard.ts writes talon/infinitary_vim.talon and talon/infinitary.py from the app's own command list and the Vim preset, scoped by `app: infinitary`, the one app definition in talon/infinitary_app.py that matches the release and the fork's .dev build; a `--check` step of pnpm check keeps it in step.

## Why

The captain drives the app by voice through Talon; the commands must come from the keys the app really has, and must work in the fork build.

## Where it lives

scripts/talon-keyboard.ts, talon/infinitary_vim.talon, talon/infinitary.py, tests/talon-keyboard.test.ts, docs/keyboard.md

## Checked against upstream

git grep -i talon over upstream main finds nothing.

## For the merge

Keep. A new window command or a changed Vim key changes the generated file; regenerate it with the script.
