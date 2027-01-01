# A conversation kept across an update

`src/core/claude/fork_keptConversation.integration.test.ts` is an integration file:
it starts the Claude client the product would run,
the installed one or else the SDK's own,
boxed (`tests/e2e/mockClaudeClient.ts`) against a local stub API,
three times in turn on one conversation.
Its one case has 40 s, as `claudeCrewContract.integration.test.ts` bounds the same starts (Mac 1.3 s for the whole case on the installed client).
