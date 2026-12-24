# Every command the captain should run is a step's terminal

The captain asked (FORK-1293) for a button that runs a card's command in a terminal they pick, from a phone, where Copy and "run this yourself" leave them stuck.
The card shows Run on a computer only for a step that declares its command, so the crew is now told to declare every command the captain should run.

What the crew and the first mate are now told, in the fleet-work text of both personas: a command the captain should run is declared as the step's `terminal`, never only as text to copy, since its card then offers one button that runs it on the computer it names, from any window or phone.
The sentence extends the administrator step's existing one; no tool, parameter or wake changes.

Home: the fleet-work text.
The words cost about 35 more tokens in each persona's fixed prompt.

Served sentences altered (`node scripts/served-sentences.ts`):

1. fleet-work text, "A step needing an administrator: ..." now continues "...declare every command the captain should run as a terminal, never only as text to copy, since its card then offers one button that runs it on the computer it names, from any window or phone;" after the folder and version clause. Mark: kept, one clause added.

2. required-action line, "Run in Terminal" now continues "(Run on a computer, which runs it at once, while Run card commands from any window is on)". Mark: kept, one clause added.
