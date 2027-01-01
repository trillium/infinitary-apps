# About Infinitary shows the build's own version, by a switch

The person asked that About Infinitary list the version of the build they made, not the upstream version it stands on.
The window does it by itself, so the first mate is told no rule.

What the first mate is now told:

- `app_change` has one more line, `about-build-version`, the switch in Settings → General, on by default, which it turns on or off when asked.

Homes: the line is the action catalog's (`src/shared/fork_aboutBuildVersionActions.ts`).
The first mate's fixed context grows by nothing: the catalog is read through `app_state`.
