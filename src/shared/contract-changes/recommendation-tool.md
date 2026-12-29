Adds the request `inf:accounts:recommendation-tool`, which saves the person's Recommendation tool (none, an address or a command), and an optional `recommendationTool` in the answer of `inf:accounts:use-when:read`.
Adds the Use when condition `{ k: "tool" }`, Only when my tool recommends it, and an optional `tool` reason in each account's Use when state.
A home without the change sends neither, and a window reads the answer without `recommendationTool` as no tool being set.
