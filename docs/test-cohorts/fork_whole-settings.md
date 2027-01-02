# The phone's All settings page through the whole core

`src/core/dispatcher/fork_wholeSettingsHandlers.test.ts` boots the whole core,
with git at the run's own priority and the login shell,
and reads and changes settings over the two requests a paired phone sends (`docs/helper/fork_whole-settings.md`).
Its budget is 60 s on its boot.
