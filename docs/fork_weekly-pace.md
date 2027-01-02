# Weekly pace

While the captain's own Claude logins have together used more of the week than has gone, work nobody asked for waits to start, so the week's allowance lasts until it resets.

## When it holds

The pace is the mean, over the counted logins, of the percent of the weekly window used, against the mean percent of that week gone (`windowSignals`).
It is ahead when use is more than one point over.
Pace holds starts while all of these are true:

- the switch is on (it is by default), and no Use it all until time is in the future;
- pacing has begun: at the first weekly reset after the first reading, and never before Dec 28, 2026;
- every counted login has a current reading, or the last pace read from such readings was measured within the past 30 minutes;
- the pooled use is ahead;
- the allowance is not about to expire:
  within 48 hours of a reset,
  held work starts when more is left than the last 48 hours' rate would use before it (`allowanceExpiring`,
  the answer a pool of spare-allowance work reads too).

## Which logins count

A login is a Claude plan sign-in, counted once across every computer.
It counts when the account is on and signed in, and its Use when rule (`docs/use-when.md`) never rations it: By the rules, with no condition but a cap on agents or "crew only".
A login with a share, hours or away rule anywhere, or one that is only when the captain says on every computer, does not count.
A setup token is the plan's own sign-in and counts.
A login the account model rules keep from every build model does not count, such as one kept to Fable alone.
No build can spend its allowance, so it is neither averaged in nor read as allowance about to expire.
The build models are the shipped Claude catalog without the on-demand starters.
A token command or a gateway is a custom API, and never counts.

## What waits

Only a first start of a follow-up a crewmate filed (`paceMayHold`).
Never held:
work the captain asked for or said something about,
a task the captain started or queued,
parts of an approved plan,
running work,
reviews,
repairs,
Urgent tasks,
automations,
and a follow-up that such work waits on,
because it is blocked by it or has it as a part,
directly or through others.
The first mate's `start_now` does not pass the hold unless it carries the captain's words.

A held task is queued, spends a gate that had opened, starts when-ready, says so on its wait line, and offers Start on its record on the desktop and the phones.
The ready sweep starts it, by priority and then age, on the first allowance reading or setting change after pace stops holding.

## Where it is

- The ready sweep reads the pace, so when pacing begins and the hourly readings are saved while nothing waits and Settings is closed.
- Rules: `src/shared/fork_weeklyPace.ts`; reading: `src/core/pace/fork_weeklyPaceService.ts`; the hold: `src/core/orchestrator/fork_paceHold.ts`.
- Settings → Intelligence → Subscriptions has the Weekly pace row; the first mate changes it with `weekly-pace-set`.
- Saved: `weekly-pace` (the switch and Use it all until) and `weekly-pace-record` (when pacing began and hourly use readings) in settings, and `shape.weekly_pace` on a task.
