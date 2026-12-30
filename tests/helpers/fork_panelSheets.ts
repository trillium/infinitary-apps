import { readFileSync } from "node:fs";
import type { Plugin } from "vite";

/**
 * The fork's own panel stylesheets in the browser project's page
 * (docs/testing.md, "The browser layer"), read as the panel compiler reads
 * them (src/core/personal/compiler.ts): `import styles from "./map.css"`
 * under a `fork_` folder of `src/panels/` gives the file's text as its
 * default export.
 *
 * Vite alone serves a stylesheet as a module with no default export, so a
 * page that imports a panel's view fails to load unless its test replaces
 * each stylesheet the view reaches. Upstream's tests replace upstream's
 * stylesheets by name; a fork view an upstream view imports, as the task
 * board imports the Map view, would break each of them, and every such test
 * upstream adds later.
 *
 * A test's own `vi.mock` of the file still wins, and an import with a query,
 * such as `?raw`, stays Vite's.
 */
const FORK_SHEET = /\/src\/panels\/(?:[^/]+\/)*fork_[^/]+\/[^/?]+\.css$/;
// Vite's own stylesheet plugin takes every id that ends in `.css`, so the text module's id ends in `.js`.
const PREFIX = "\0fork-panel-sheet:";
const SUFFIX = ".js";

export function forkPanelSheets(): Plugin {
  return {
    name: "fork-panel-sheets",
    enforce: "pre",
    async resolveId(source, importer, options) {
      if (!importer || !source.endsWith(".css")) return null;
      const found = await this.resolve(source, importer, { ...options, skipSelf: true });
      return found && FORK_SHEET.test(found.id) ? `${PREFIX}${found.id}${SUFFIX}` : null;
    },
    load(id) {
      if (!id.startsWith(PREFIX)) return null;
      const file = id.slice(PREFIX.length, -SUFFIX.length);
      this.addWatchFile(file);
      return `export default ${JSON.stringify(readFileSync(file, "utf8"))};`;
    },
  };
}
