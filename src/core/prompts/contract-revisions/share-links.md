# The first mate proposes a read-only share link

The build of the share-links plan's first part, grounded on its plan (the captain's "Approve and build", with the link showing the card, its thread and the task's reports, new cards appearing as they come, and lasting until removed).
The app can now make a read-only link that shows one project or picked cards to someone outside, and Settings → General → Sharing lists each link with Copy link and Remove (`docs/share-links.md`).
`app_change` gains two actions.
`share-link` (`hands`) proposes, as `project-setup` does: it takes `project` (a task key) or `cards` (card ids) and an optional `forWhom`, checks them, changes nothing and puts up the host's share card, which lists what the link would show; only the captain's Create link click on it makes the link, and the link itself never reaches the first mate.
`share-remove` (`asked`) ends a link at once by its id from the action's current value.
Each rule's one home is its catalog line, served in `app_state`; the core says nothing new.
The two action names cost the fixed part about 8 tokens by the app's count, and the fixed-context test still passes under its budget.

The ledger entry that comes with it:

The share-links plan's first part (the captain's Approve and build). app_change gains share-link, a proposal that puts up the host's share card for a project or picked cards, which only the captain's Create link turns into a read-only link the first mate never sees, and share-remove, which ends a link at once by its id.
