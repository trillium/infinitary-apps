# One change's target project

The captain's ask (FORK-31, part `ask-each-change`, answered "You, on a card for every change"): each change should ask whether it is appropriate for the original project or only that fork's own workflow, with the project's card gaining the choice.

## What is served now

- A project whose every change asks where it goes says so in the project list of the context block: `target_project: "asks where each change goes; pass target and target_reason"`. The line appears only for such a project, so a project that settled on the original or the fork costs nothing.
- `create_task` gains two optional top-level parameters, `target` (`original` or `fork`) and `target_reason`, whose descriptions say what the host does with them: the captain's card for that change defaults to the pick and quotes the one-line reason, and with no pick it defaults to keeping the change in the fork. The first mate judges the pick from the project's own directions; the host never infers it.

## Why the tool is their home

A rule already said in a tool description is not said again in the prompt. The pick is a fact about one filing, so it lives on the filing tool, and the project's state lives in the project list the context block already carries.

## Cost

Two short parameter descriptions and one line per asking project: about 40 tokens of fixed context, plus about 12 for each project that asks.
