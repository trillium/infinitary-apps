# A project's third target: ask each change

Adds `ask` to a contribution's destination (`contributionDestinationSchema`, so a project's saved route and a task's own route both read it): the project asks where each change goes, and each change records the answer it got, `upstream` or `fork`.
A home without the change reads the enum strictly, so it refuses a project route of `ask` with its reason and changes nothing, and a task's own answer still reads as `upstream` or `fork`.
A view without the change shows two targets for a project whose route reads `ask`, so the person can still pick one there.
