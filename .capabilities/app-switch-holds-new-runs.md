# A waiting app switch holds new heavy runs back

- Status: kept (compared with upstream release v0.8.23 680875844)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `scripts/app-switch.sh` `src/core/placed/fork_switchHold.ts` `tests/fork_app-switch-load-runs.test.ts` `docs/rebuild.md` `docs/heavy-runs.md`

## What

While `scripts/app-switch.sh switch` or `rollback` waits under `--wait-idle`, the running build's heavy-run line starts no new run, and the switch no longer counts a run that only waits in line as busy. The running runs end by themselves, the waiting ones keep their place, and new runs start again in the Mac's quiet hours, and as soon as the switch ends or dies. Heavy runs can stand still for as long as the wait the switch was given; `--hold-runs 0` turns that off. A waiting run's command tells its crewmate why it waits.

## Why

Crew runs overlap without a gap on a busy Mac, so a switch waiting for a moment with none was refused after an hour or more, and a new build could not reach that Mac unless a person quieted the crew.

## Where it lives

scripts/app-switch.sh (hold_runs, release_runs, waiting_runs, wait_idle), src/core/placed/fork_switchHold.ts, a few lines in src/core/placed/loadLine.ts (`appSwitch`), src/core/placed/loadClaims.ts (`appSwitch`) and src/core/axi/channel.ts (`hearSwitch` before a claim, `switch` in a waiting run's answer), docs/rebuild.md ("Holding new load runs back"), docs/heavy-runs.md ("An app switch"), src/core/placed/fork_switchHold.test.ts, tests/fork_app-switch-load-runs.test.ts and the stand-ins it shares with tests/app-switch.test.ts (tests/helpers/fork_appSwitchWorld.ts).

## Checked against upstream

Upstream v0.8.23 has no scripts/app-switch.sh, and its load line has no way to be asked to start nothing.

## For the merge

Keep. In loadLine.ts, `admit` passes over every waiting command no override covers (a container goes on) while `appSwitch.on()`, before the scheduler-off admission, and answers once its own admissions are in the line; in channel.ts, each claim waits for `hearSwitch` first; in loadClaims.ts, `told` marks a waiting claim. Keep all four when upstream rewrites admission.
