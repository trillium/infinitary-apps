# A fork panel's stylesheet in the browser layer

Repo rule: this is how this repository's browser tests load a fork view, and no app behavior reads it.

A panel reads its own stylesheet as text:
the panel compiler makes `import styles from "./map.css"` a module whose default export is the file's contents (`docs/ui-plugins.md`,
"The panel library grows").
Vite alone serves a stylesheet as a module with no default export,
so a browser test that imports a panel's view replaces each stylesheet the view reaches with `vi.mock`.
Upstream's tests replace upstream's stylesheets by name.
A fork view that an upstream view imports,
as the task board imports the Map view (`src/panels/now/fork_map/`),
would fail every one of those tests when its page loads, and each such test upstream adds later.

So the browser project carries `forkPanelSheets()` (`tests/helpers/fork_panelSheets.ts`, one entry in `vitest.config.ts`'s browser `plugins`):
a stylesheet under a `fork_` folder of `src/panels/`, imported with no query, answers its text as the compiler's module does.
A test's own `vi.mock` of the file still wins, and an import with a query, such as `?raw`, stays Vite's.
`tests/browser/board-wait-dot.test.tsx`, which replaces only the board's own stylesheet, loads the board with the Map view through it.
