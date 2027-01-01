# The app switch's hold and kept fixes

`tests/fork_app-switch-hold.test.ts` carries a 60 s budget, as `tests/app-switch.test.ts` does.
It runs the real `scripts/app-switch.sh` on the stand-ins the switch's three files share (`tests/helpers/fork_appSwitchWorld.ts`):
bash,
plutil,
a stand-in app compiled with the C compiler and a stand-in launchctl,
on a scratch home.
It also runs real git on a scratch checkout, whose commits the stand-in bundles name, and sets the clock the hold reads.
It needs a Mac, so `scripts/fork_mac-unit-tests.ts` lists it, as it lists `tests/fork_app-switch-load-runs.test.ts`.
