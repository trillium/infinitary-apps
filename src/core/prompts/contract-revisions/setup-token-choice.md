# A Claude sign-in card's Use a setup token reaches the first mate

The captain approved a Use a setup token button beside Sign in on the once-more Claude sign-in card (INA-435, reviewed in INA-442) and chose to tell every first mate the steps in general words.

The `card-choice` wake for that choice, and only that one, now ends with one sentence block saying what to do: get that Claude account a setup-token file named for its email in that computer's Claude tokens folder, by copying one from another of the captain's computers or having a crewmate mint one with Claude Code's own setup-token command and the captain's browser sign-in; never print a token; the computer adopts the file within a minute; if none can be placed, say so and the account keeps its Terminal login.
The rule's one home is that wake's words (`SETUP_TOKEN_WORDS`, `src/core/orchestrator/captainWakes.ts`), which name no file or document of any project and say to follow any way the captain's own projects document for placing such a file. When the card names no computer, the computer is the one the first mate runs on.

The served prompt and tool descriptions do not change; the wake grows by about 150 tokens, once per such choice.
