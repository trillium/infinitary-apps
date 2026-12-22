# The first mate reads each head's build and state

FORK-1160, part 1 of FORK-597: the captain asked for a way for the first mate to get the application state of any head that is run, so it can debug the exact head Infinitary runs.
`app_state` gains the read `screens`: bare, it answers the home's own build and one row for each head (window, web page or phone) with its computer, whether it is live, its app version and commit, whether that is the home's build, its front card and whether it is on view; with `screen` naming a head, that head is also asked for its own state, which carries ids and kinds only.
The read's description is listed on demand under `area: "reads"`, so the fixed context does not grow beyond the name `screens` in that list.
The rule has one home, the read's own description (`src/core/pi/appReads.ts`); no prompt text says it.
