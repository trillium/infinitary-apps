# The first mate turns Use GitHub CLI for GitHub on or off

FORK-1507, from FORK-1493's approved plan: the captain asked that the app's GitHub work go through each computer's own GitHub CLI instead of the integration.
`app_change` gains the action `use-github-cli`, with the value `{ enabled }`.

What the first mate is now told:

- `app_state`'s line for `use-github-cli` says it turns on or off choosing each computer's own GitHub CLI for its github.com sign-in, that it is on by default, and that off changes no sign-in.
- It runs on the captain's own words, like `words-act-like-clicks`, and takes back to the value it replaced.

Homes: the rule is the catalog line's; the `app_change` description gains only the action's name in its list.
The host proves GitHub CLI on each computer and replaces its sign-in itself; the first mate is told nothing of the checks.
The action's name adds about 3 tokens of fixed context (characters / 4).
