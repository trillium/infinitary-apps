# A secret's scope and file rules sit on the top-level parameter

`ask_secret` described `scope` and `file` on the fields inside each secret, below a top-level parameter, which contract v4.59 rules out and `claudeToolSurface.test.ts` refuses.
The `secrets` parameter's own description now says what each takes: `scope` is one line on what the key must be allowed to do, and `file` is true or a name pattern such as `AuthKey_*.p8`.
That description is the one home of what they take, so the tool description no longer says it in parentheses.
When to give a scope, when to mark a file and never reading the drop folder stay in the tool description, as `secrets-ask-file` left them.
What the tool accepts is unchanged, and the fixed part is a few tokens smaller.

## Marked list (`node scripts/served-sentences.ts`)

Crewmate: none.

First mate, all in `ask_secret`:

1. The tool description: moved in part, the rest kept.
   Before: "Give how when the captain must make or find it; give each a scope (what it must be allowed to do) and mark a file for one that is a whole file (such as AuthKey_*.p8): the captain can then drop it, and you never read the drop folder."
   After: "Give how when the captain must make or find it; give each a scope, and mark a file for one that is a whole file: the captain can then drop it, and you never read the drop folder."
   Both parentheses are now said by the `secrets` parameter: "what the key must be allowed to do" and "a name pattern such as AuthKey_*.p8".
2. `scope`, inside each secret: moved to the `secrets` parameter.
   Before: "One line: what the key must be allowed to do."
   After: "scope: one line, what the key must be allowed to do."
3. `file`, inside each secret: moved to the `secrets` parameter.
   Before: "It arrives as a whole file: true, or a name pattern such as AuthKey_*.p8."
   After: "file: true, or a name pattern such as AuthKey_*.p8."
   That it arrives as a whole file is still said by the tool description: "mark a file for one that is a whole file".

Dropped: none.
