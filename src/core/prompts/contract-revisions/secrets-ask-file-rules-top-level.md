# A secret's scope and file rules sit on the top-level parameter

`ask_secret` described `scope` and `file` on the fields inside each secret, below a top-level parameter, which contract v4.59 rules out and `claudeToolSurface.test.ts` refuses.
The `secrets` parameter's own description now says what each takes: `scope` is one line on what the key must be allowed to do, and `file` is true or a name pattern such as `AuthKey_*.p8`.
That description is the one home of what they take, so the tool description no longer says it in parentheses.
When to give a scope, when to mark a file and never reading the drop folder stay in the tool description, as `secrets-ask-file` left them.
What the tool accepts is unchanged, and the fixed part is a few tokens smaller.
