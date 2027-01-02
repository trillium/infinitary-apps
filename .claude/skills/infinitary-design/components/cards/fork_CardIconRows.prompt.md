Four marks in one line at the top of a card, so its reader knows what kind of card it is before the first sentence.
The first mark says what the card is, and the three after it answer the questions that kind of card always raises.
`fork_card-icon-rows.card.html` beside this page holds every row drawn and ready to copy.

## How a row is built

- **The first mark is the kind.**
  Its icon belongs to that kind alone, its label is bold and it is drawn in `--fg-1`, so learning one icon is learning one kind of card.
  Broken and Secret leaked draw it in `--danger`, because the kind itself is bad news.
- **The other three are facts.**
  Each takes the color of its answer: `--ok` settled or good, `--warn` partly, waiting or worth watching, `--danger` a fault or no way back, `--idle` a plain fact with no good or bad side.
- **A label is the answer, never the topic.**
  Write “No way back”, not “Reversible?”, in two to four words.
- **The evidence sits under its label**, in 11px mono: a count, a place, a time, a name, with a link where there is a page to open.
  A fact nobody checked says so in `--warn`, such as “Not checked”; it is never left out or drawn as good.
- **One icon keeps one meaning on every card.**
  The shared marks are listed below.
- **Four marks, one row, one kind.**
  When a card fits two kinds, take the one that says what the reader has to do.
- **The row opens the card.**
  It stands first in the body and repeats nothing the title says; the sentences after it explain, and never read the row out again.

## The kinds

| Kind, first mark | Use it when | Second mark | Third mark | Fourth mark |
| --- | --- | --- | --- | --- |
| Needs your hands, `hand` | a step only the person can do stops the work: unlock, sign in, press, plug in; evidence is the minutes it takes | `smartphone` or `laptop`: which device, and in what state | `fingerprint`: why the crew cannot do it | `hourglass`: what waits on it |
| Needs your yes, `stamp` | the crew asks before it acts on something of theirs: a setting, an account, a restart, a cost | `crosshair`: what it touches, and nothing else | `wallet`: what it costs or saves | `undo-2`: whether it can be taken back |
| Broken, `siren` | something they use stopped or fails; evidence names it | `heart-pulse`: whether it works now, and how long it was down | `stethoscope`: whether the cause is known | `wrench`: whether the fix lasts |
| Blocked, `traffic-cone` | wanted work cannot go on; evidence names what they wanted | `hourglass`: what it waits for | a second `hourglass` for a second blocker, else `user-check`: whether it waits on them | `play`: what starts next, and on what |
| Now live, `rocket` | a change runs where they use it | `monitor-check`: on which computers, and how many of them | `clipboard-check`: what was seen working there | `refresh-cw`: whether they must restart or reload anything |
| Review finding, `message-square-warning` | a reviewer's finding needs their choice | `bug`: what goes wrong, and whether it was seen or only read in the code | `users`: who notices | `wrench`: how large the fix is |
| Proof missing, `flask-conical` | a change is ready but one check cannot run before it goes in; evidence names the check | `clipboard-check`: what was checked instead | `lock`: why the check cannot run | `undo-2`: how it is undone if the check fails later |
| Plan, `drafting-compass` | they decide whether something gets built | `layers`: how many parts, and how large | `users`: who notices once it is built | `git-fork`, `git-merge` or `globe`: where it lands |
| Deletes things, `trash-2` | files, records or access go away | `hard-drive`: what it frees | `unplug`: whether anything still uses it | `undo-2`: whether it can come back |
| Going public, `megaphone` | words or pictures go to other people | `globe`: where they appear | `calendar-clock`: whether they are sent, and when | `spell-check`: what was checked about them |
| Secret leaked, `droplet` with a keyhole | a password, token or key was somewhere it should not be; evidence is where | `key-round`: which ones still work | `eye-off` or `eye`: who could read them | `replace`: whether the new one works before the old one goes, or the old one goes at once |
| Upstream post, `search-check` | the card asks to post an upstream issue or comment; its first mark is also a fact, in the color of its answer | `file-x` or `file-check`: whether upstream has a fix | `bug`: where it was seen | `git-pull-request-closed` or `git-merge`: whether the fork has a fix |

## The shared marks

`undo-2` is always whether it can be taken back: `--ok` one step undoes it, `--warn` part of it stays, `--danger` no way back.
`users` is always who notices, `wrench` the fix, `clipboard-check` what was checked, `hourglass` what waits, `bug` a fault, `wallet` money, and `smartphone`, `laptop` and `monitor-check` the device.
A new kind takes its facts from these before it brings an icon of its own.

## Cards without a row

- A merge card: the app already draws its risk chart and its fact strip.
- An answer to a question: its title is the answer, and no three facts fit every answer.
- A working preview, a lesson or a single picture: the thing itself is the sign.
- A note that only says work started, moved or closed.

Add a kind only when several cards raised the same three questions; a one-off card is clearer in words.

## Drawing it

Copy the row from the sheet, which carries the two things a hand-drawn row gets wrong.
`fill:none` and the stroke stay in `style=`, because the card stylesheet fills a circle gray when they are attributes.
The line break between a label and its evidence stays, because Read aloud joins the two and would say “Needs your hands5 minutes”.
The figure's `aria-label` is “At a glance”, since Read aloud says it first and then reads each mark as one line.
At the width of an iPhone each mark has room for about eleven characters of evidence a line, so keep evidence to a few short words.
Icons come from Lucide (ISC license), drawn 26px with a 2px stroke.
