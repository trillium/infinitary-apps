# The daily lock

Each day Infinitary waits behind a cover until the captain confirms they did their 3-minute money visualization.
The lock is a reminder, not security: anyone at the screen can press **I did it**, and Quit still works.

## The switch and the day

Settings → General → **Lock until today's money visualization** is on in every home.
It is the `daily-lock` settings row, written only while off, and the first mate turns it on the captain's words as it turns the other switches (`src/shared/dailyLockActions.ts`).
The first mate's computer keeps the last confirmed day in the `daily-lock-confirmed` row, so one confirmation on any screen opens them all.
`src/core/dailyLock/` is the one writer of both.

A new day starts at 4:00 AM in the time zone of the first mate's computer (`lockDay` in `src/shared/dailyLock.ts`), so a session past midnight stays open.
The home looks for the new day once a minute, so a computer asleep at the start hour locks as it wakes, and each surface also reads again at the time the last reading named.

## What locks

| Surface | Under the lock |
| --- | --- |
| Every window, on every computer, and the web view | The crew animation, the words, one focused button and the count of running tasks. The docked panels stay loaded out of sight and out of reach, so what crewmates do with them goes on. |
| The card overlay | The same words and button in a panel; Escape still sends it away. |
| iPhone and iPad | A full-screen cover over everything the app shows, sheets included (`docs/ios.md`, "The daily lock"). |

The Android app does not lock.

Crewmates, the first mate, automations, merges, phone notifications and connected programs keep running.
Only the screens lock, so a notification still arrives and opening it shows the lock.
A window or phone that never read the lock shows no cover, and one that lost the first mate's computer keeps its last reading.

## Confirming

- **I did it**, or Return or Space.
  Every other key of the window does nothing while the cover shows, and no window command runs; Quit, Hide, Minimize and Close stay the system's, a browser's shortcuts stay the browser's, and the notice of a command that stopped keeps its keys.
- The captain's Talon word, `visualized` (`talon/infinitary_lock.talon`), which sends `infinitary.confirmDailyLock` through the command server (`docs/talon-door.md`).
  It works with Cursorless off, and is refused in words when no lock shows.
- The captain's own words to the first mate, which runs `daily-lock-confirm` only on a citation, never on its own.

A second confirmation the same day writes nothing.
The first leaves one Activity line naming the day.

## Contract

`inf:daily-lock:get`, `inf:daily-lock:confirm` and `inf:daily-lock:set`, the push `inf:daily-lock:changed` and the live read `daily-lock.state` (`src/shared/contract-changes/daily-lock.md`).

## Tests

`src/core/dailyLock/dailyLock.test.ts` holds the day, `src/core/core.dailyLock.test.ts` who may confirm, and `tests/e2e/daily-lock.spec.ts` the cover, its keys, the switch, the web view and the Talon word.
`tests/browser/daily-lock-keeps-pages.test.tsx` holds the panels under the lock, `tests/browser/daily-lock-overlay.test.tsx` the card overlay, and `ios/Infinitary/InfinitaryKit/Tests/InfinitaryKitTests/PhoneDailyLockTests.swift` the phone.
Every other journey saves the switch off as it launches (`tests/e2e/hatsOff.ts`).
