# Slow calls in the log

Every function of the app that takes long to return is a line in the log: which one was called, how long it took and the file it is in.
Nobody starts a profiler or looks for the slow spot; it names itself as it happens.

```
2027-01-02T08:00:00.000Z [slow] CommandSearch took 222 ms to return (renderer/src/app/CommandSearch.tsx)
2027-01-02T08:00:01.120Z [slow] Board.draw took 130 ms to return, 80 ms of it outside the slow calls inside it (core/board.ts)
2027-01-02T08:00:03.400Z [slow] readQuota ran 42 ms between its waits (core/quota/reader.ts)
2027-01-02T08:00:09.910Z [slow] readQuota took 2500 ms to return, its waits included (core/quota/reader.ts)
```

A line names the function and its file, never its arguments or what it returned.

## Where to read it

- **The log page's Host log** (`docs/web-view.md`, "The log page") shows the newest of the lines among the run's own, each where its time falls.
- **The app's output** has them too: `run.log` for a run the login agent starts, the journal on Linux, the terminal in development.
- **`logs/slow-calls.log`** in the data folder has them for every way the app is started, since an app opened from the Dock or a script has its output thrown away.
  A window whose first mate runs in another process or on another computer writes `logs/window-slow-calls.log` on its own computer.

A file past 2 MiB moves aside to `.old.log`, replacing the one before.

## What is logged

**Log slow calls** in Settings → General sets from how long: 16 ms unless changed, or 50, 100, 250 or 1,000 ms, or Off.
16 ms is about one frame on a 60 Hz screen, so a shorter call cannot have made the app miss one.
The home keeps the setting (`src/core/storage/fork_slowCallLimit.ts`); a change holds at once there, and in another window as it next takes focus.

- **A function that runs and returns** is logged once it reaches the setting.
  The functions round it are not logged for its time: each is logged only when its time outside the slow calls already logged inside it reaches the setting too, and its line says how much that was.
- **An async function** holds nothing up while it waits for the network, a file or another program.
  A stretch it runs between two waits is logged from the setting, as above.
  Its whole time, waits included, is logged from one second (`SLOW_WAIT_MS`), or from the setting when that is longer.
  A function that called it and waited with it is logged only when it waited a second of its own besides.

A busy minute stays short.
A function's first slow call in a minute is its own line,
for the first 40 functions;
when the minute ends,
one line for each of the 20 slowest says how often it was slow again and its longest,
and one line counts the rest.
Lines go out together once a second, and what is left goes out as the app quits (`src/core/fork_slowCallLog.ts`).

## How every function is timed

No source file holds a timer.
The build puts one round the body of each function (`timeCallsPlugin`,
`scripts/fork_time-calls.ts`,
in `electron.vite.config.ts`),
which reads the clock as it starts and as it returns or throws and tells `src/shared/fork_slowCalls.ts`.
A function written later, here or upstream, is timed by the next build.

It times every function with a name or a key, and a callback with a body of its own, which is named for the function it is written in.
It leaves out what cannot be slow by itself,
whose time is its caller's:
a function that calls nothing and loops over nothing,
an arrow that only hands on to one other call,
and a callback an array method runs for each item.
It leaves out generators, generated files and code copied in from elsewhere.

A timer takes about 45 ns, and about 1 ns with the setting Off.
Once 10,000 calls came within 50 ms, the next ones go untimed until those 50 ms are over, so the timers take about a hundredth of a busy moment at most.
The function that made so many began before them and is still timed.

## The window

The window's page times its own functions and sends the slow ones to its app once a second (`inf:window:slow-calls`, `src/renderer/src/app/fork_slowCallReports.ts`), which writes them.
React's own drawing is not the app's code: a slow component names itself, but a screen of many quick ones has no one function to name.

## What is not timed

- **A computer that runs work**, the processes the app starts beside itself, and workers.
  The function that asked one of them and waited is timed.
- **A browser's page** of the web view, which has no log of its own.
- **The iPhone, iPad and Android apps**, which are not built by this build and keep no log.
  What they ask the first mate's computer to do is timed there.
- **Unit tests and the development window**, which read the source as it is written.
