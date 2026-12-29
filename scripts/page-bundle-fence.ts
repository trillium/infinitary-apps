import { relative } from "node:path";
import { normalizePath, type Plugin } from "vite";

/**
 * Refuses a build whose bundle holds a fenced module, naming the imports
 * that brought it in. The window's page keeps the message contract out
 * (`src/shared/ipc.ts` and its channel files): only the preload checks
 * answers and pushes against it, and a second copy in the page holds the
 * page's memory at rest for nothing. A type-only import is erased before
 * the bundle is built, so it passes.
 *
 * `fenced` holds absolute files, or folders ending in `/` that fence every
 * file under them. Vite names modules with forward slashes on every
 * system, so both sides are compared that way.
 *
 * `browserOnly` names absolute files a page loads only in a browser, where
 * no preload exists and the file stands in for it (docs/web-view.md): a
 * fenced module every one of whose import paths runs through one of them
 * passes, since the desktop window never loads it.
 */
export function pageBundleFencePlugin(
  root: string,
  fenced: readonly string[],
  browserOnly: readonly string[] = [],
): Plugin {
  const paths = fenced.map((path) => {
    const normal = normalizePath(path);
    return path.endsWith("/") && !normal.endsWith("/") ? `${normal}/` : normal;
  });
  const isFenced = (id: string) =>
    paths.some((path) => (path.endsWith("/") ? id.startsWith(path) : id === path));
  const bridges = new Set(browserOnly.map((path) => normalizePath(path)));
  return {
    name: "page-bundle-fence",
    apply: "build",
    buildEnd(error) {
      if (error) return;
      const show = (id: string) => relative(root, id);
      for (const id of this.getModuleIds()) {
        if (!isFenced(id)) continue;
        // Walks the importers back, never through a browser-only file, to a
        // module nothing imports: the page's entry, which the window loads.
        const before = new Map<string, string | undefined>([[id, undefined]]);
        const queue = [id];
        let entry: string | undefined;
        while (queue.length > 0 && entry === undefined) {
          const at = queue.shift() as string;
          const info = this.getModuleInfo(at);
          const importers = [...(info?.importers ?? []), ...(info?.dynamicImporters ?? [])];
          if (importers.length === 0 || info?.isEntry) entry = at;
          for (const next of importers) {
            if (before.has(next) || bridges.has(next)) continue;
            before.set(next, at);
            queue.push(next);
          }
        }
        if (entry === undefined) continue;
        const chain: string[] = [];
        for (let at: string | undefined = entry; at !== undefined; at = before.get(at)) chain.push(at);
        this.error(
          `${show(id)} is kept out of this bundle; it came in through ${chain.map(show).join(" -> ")}. Import its constants from a small shared file, or import only its types.`,
        );
      }
    },
  };
}
