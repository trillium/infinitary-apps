## In plain words

A computer that runs Infinitary from a command (`Infinitary run`, started in a terminal or at boot) can now be told to show another computer, or itself, by a name the person chooses.
It is opt-in and changes nothing by default: with no setting, every computer is shown by exactly the name it has today, and no name is suggested, defaulted or looked up.

The settings file gets one new key, `machineNames`.
It maps a computer's name as it is shown today to the name to show instead, for example `{ "Kun’s Mac mini": "mini" }`.
The key matches the shown name exactly, so a name that matches no computer changes nothing.

What a person sees, only when they have set a name:
- Settings, the feed ("mini joined", "mini left"), the first mate's answers about where something ran, and the Macs Infinitary finds nearby all use the chosen name.
- Taking the setting out brings every name back, because the chosen name is shown and never saved: the saved device list, the name a computer joins under and the name it announces on the network keep what the computer called itself.
- A file that gives a computer a name that is not a name, or gives two computers the same name, is refused whole with a sentence that says why, instead of renaming a computer by guessing.

No screen, route or output file changes shape. No Settings control is added in this change, so the name is set in the settings file only.

This pull request is based on `main` and is separate from the three pull requests about Claude sign-in and quota. It edits the same lines of `src/main/runSettings.ts` and `docs/run.md` as they do, so merging them in one batch will need a small textual merge there.

## Before and after

```mermaid
flowchart LR
  subgraph before["Before"]
    b1["A computer joins as 'Kun’s Mac mini'"] --> b2["Settings, the feed, the first mate and Macs nearby all say 'Kun’s Mac mini'"]
    b2 --> b3["No way to show another name"]
  end
  subgraph after["After: only if the settings file names one"]
    a1["Settings file: machineNames { 'Kun’s Mac mini': 'mini' }"] --> a2["Where a view or sentence is made, the name shown is 'mini'"]
    a2 --> a3["The saved list, the join name and the network name stay 'Kun’s Mac mini'"]
    a4["No setting"] --> a5["Every name is exactly what it is today"]
  end
```

## Proof

The new tests use made-up computer names.
10 of the 89 tests in the five files fail on the commit that adds them, with the source unchanged, and all 89 pass with the change.
One of them asserts that the list and its file are byte for byte what they are until a name is set.

![The machine name tests: 10 of 89 fail before the change, all 89 pass after it](https://github.com/trillium/infinitary-apps/blob/fm/task-infinitary-machine-names/.pr-evidence/task-infinitary-machine-names/machine-names-before-after.png?raw=true)

## Not proven

- It is not run in a live app or across a real pairing of two computers; the tests build the views and sentences in memory.
- The change's own commit formats those test files and replaces three specific refusal-reason expectations (a name that is too long, has a control character, or has a direction mark) with one shared expectation, since the code gives one reason for all three. It skips and deletes no test.
- A card or a placement snapshot written while a name is set keeps that name as text and is not rewritten when the setting changes. The first mate finds a computer by the name it was told, which is the shown name.
- A name from the setting is shown, but the matching key is the name as it is shown today, so a computer that renames itself in System Settings needs its key updated.
- Documented in `docs/devices.md` ("A name for a computer") and `docs/run.md`.
