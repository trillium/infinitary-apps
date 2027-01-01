# The app switch among real load runs

`tests/fork_app-switch-load-runs.test.ts` takes a 60 s limit (Mac slowest case 20 s).
It shares the stand-ins of `tests/app-switch.test.ts` (`tests/helpers/fork_appSwitchWorld.ts`) and adds a real load line,
its task channel and the real run wrappers and supervisor starting `/bin/sleep`,
eight cases at once.
