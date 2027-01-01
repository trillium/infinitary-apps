# A waiting app switch holds new heavy runs back

- Status: kept (compared with upstream release v0.8.23 680875844)
- Commits: `a322d3e1d`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/core/placed/fork_switchHold.ts` `tests/fork_app-switch-load-runs.test.ts` `docs/heavy-runs.md`

## What

While an ask stands beside its saved holds (`load/app-switch-ask.json`: a process number and an end time), the running build's heavy-run line starts no new run. The running runs end by themselves, the waiting ones keep their place, and new runs start again as soon as the ask ends or its process does. A waiting run's command tells its crewmate why it waits.

Nothing in the tree leaves that ask: `scripts/app-switch.sh` switches by folder and waits for no run ([switch-builds-by-folder.md](switch-builds-by-folder.md)), so it asks the line nothing, and it accepts `--wait-idle` and `--hold-runs 0` from an older command line without effect. The line's side stays as built.

## Why

Crew runs overlap without a gap on a busy Mac, so a switch that renamed the running bundle, and therefore waited for a moment with no run, was refused after an hour or more, and a new build could not reach that Mac unless a person quieted the crew. The switch by folder needs no such moment.

## Where it lives

src/core/placed/fork_switchHold.ts, a few lines in src/core/placed/loadLine.ts (`appSwitch`), src/core/placed/loadClaims.ts (`appSwitch`) and src/core/axi/channel.ts (`hearSwitch` before a claim, `switch` in a waiting run's answer), docs/heavy-runs.md ("An app switch"), src/core/placed/fork_switchHold.test.ts, tests/fork_app-switch-load-runs.test.ts (the switch among real load runs, and the line holding a run back for an ask) and the stand-ins it shares with tests/app-switch.test.ts (tests/helpers/fork_appSwitchWorld.ts).

## Checked against upstream

Upstream v0.8.23 has no scripts/app-switch.sh, and its load line has no way to be asked to start nothing.

## For the merge

Keep while something may leave the ask; with no asker the four hooks below and fork_switchHold.ts can go together. In loadLine.ts, `admit` passes over every waiting command no override covers (a container goes on) while `appSwitch.on()`, before the scheduler-off admission, and answers once its own admissions are in the line; in channel.ts, each claim waits for `hearSwitch` first; in loadClaims.ts, `told` marks a waiting claim. Keep all four when upstream rewrites admission.
