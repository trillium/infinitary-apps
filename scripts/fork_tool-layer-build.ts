import { createHash } from "node:crypto";
import { builtinModules } from "node:module";
import { relative, resolve, sep } from "node:path";
import { HOST_MODULE, layerFile } from "../src/core/connector/fork_toolLayerFiles.ts";

/**
 * Builds the connector's tools from a checkout into the one file a running
 * app loads (docs/connector.md, "Reloading the tools"): the entry
 * `src/core/connector/fork_toolLayerEntry.ts` and every file it reaches
 * under `src/core/connector/`.
 *
 * Each import that leaves those files is settled one of three ways:
 * - a module the running app shares is taken from the app, never carried, so
 *   the layer and the app hold the same one (who is asking, the consent gate,
 *   zod, the classes the app tells a refusal by);
 * - a module under `src/shared/` the app does not share is carried as a copy
 *   and named in `copied`: that folder holds shapes and plain functions, and
 *   whoever reads the answer sees which ones came along;
 * - anything else, a package or a module of the core, is refused, since a
 *   second copy of it would not be the running app's.
 *
 * Plain Node runs this file, so it imports nothing of the project's own but
 * the layer's file names, and Vite loads only when a build starts.
 */

export type BuiltToolLayer = {
  code: string;
  sha256: string;
  /** The name the file takes in the app's folder. */
  file: string;
  /** Each shared module the layer takes, with the names it reads from it. */
  takes: Record<string, string[]>;
  /** The layer's own files, as repository paths. */
  files: string[];
  /** Modules under `src/shared/` the running app does not share, carried as copies. */
  copied: string[];
};

/** A checkout whose tools cannot be handed to this app as they are; each problem says what would pass. */
export class ToolLayerBuildRefused extends Error {
  readonly problems: readonly string[];

  constructor(problems: readonly string[]) {
    super(problems.join("\n"));
    this.problems = problems;
  }
}

const ENTRY = "src/core/connector/fork_toolLayerEntry.ts";
const LAYER_FOLDER = "src/core/connector/";
const COPIED_FOLDER = "src/shared/";
const ALIASES = ["@core/", "@shared/"];

export async function buildToolLayer(input: {
  /** The checkout to build from. */
  root: string;
  /** What the app the layer is for shares, as its `host.json` lists it. */
  shares: readonly string[];
}): Promise<BuiltToolLayer> {
  const { build } = await import("vite");
  const root = resolve(input.root);
  const shares = new Set(input.shares);
  const copied = new Set<string>();
  const problems = new Set<string>();
  const keyOf = (id: string) => relative(root, id.split("?")[0] ?? id).split(sep).join("/");
  const fromHost = (key: string) => ({ id: `${HOST_MODULE}${key}`, external: true as const });
  const needsBuild =
    "it reaches a layer only after the app restarts into a build that shares it (TOOL_LAYER_SHARES in src/core/connector/fork_toolLayerShares.ts)";

  const made = await build({
    configFile: false,
    logLevel: "silent",
    root,
    resolve: {
      alias: { "@core": resolve(root, "src/core"), "@shared": resolve(root, "src/shared") },
      // A checkout assembled from links keeps its own paths, so each module's key is read from this root.
      preserveSymlinks: true,
    },
    ssr: { noExternal: true, target: "node" },
    build: {
      ssr: resolve(root, ENTRY),
      write: false,
      minify: false,
      target: "node24",
      rollupOptions: {
        output: {
          format: "cjs",
          exports: "named",
          // What the app hands over is a module's own namespace, with a default export under `default`.
          interop: "esModule",
          inlineDynamicImports: true,
        },
      },
    },
    plugins: [
      {
        name: "inf-tool-layer",
        enforce: "pre",
        async resolveId(source, importer, options) {
          if (!importer) return null;
          const builtin = source.startsWith("node:") ? source.slice(5) : source;
          if (builtinModules.includes(builtin)) return { id: `node:${builtin}`, external: true };
          const project =
            source.startsWith(".") ||
            source.startsWith("/") ||
            ALIASES.some((alias) => source.startsWith(alias));
          if (!project) {
            if (!shares.has(source))
              problems.add(
                `${keyOf(importer)} imports the package ${source}, which the running app does not share with its tools; ${needsBuild}`,
              );
            return fromHost(source);
          }
          const found = await this.resolve(source, importer, { ...options, skipSelf: true });
          if (!found) return null;
          const key = keyOf(found.id);
          if (shares.has(key)) return fromHost(key);
          if (key.startsWith(LAYER_FOLDER)) return found;
          if (key.startsWith(COPIED_FOLDER)) {
            copied.add(key);
            return found;
          }
          problems.add(
            `${keyOf(importer)} imports ${key}, which is the running app's own and is not shared with its tools; ${needsBuild}`,
          );
          return fromHost(key);
        },
      },
    ],
  });
  if (problems.size > 0) throw new ToolLayerBuildRefused([...problems].sort());

  const outputs = (Array.isArray(made) ? made : [made]).flatMap((one) =>
    "output" in one ? one.output : [],
  );
  const chunks = outputs.filter((one) => one.type === "chunk");
  const [chunk] = chunks;
  if (!chunk || chunks.length !== 1)
    throw new Error(`The tool layer built into ${chunks.length} files, not one`);
  const takes: Record<string, string[]> = {};
  for (const [id, names] of Object.entries(chunk.importedBindings))
    if (id.startsWith(HOST_MODULE)) takes[id.slice(HOST_MODULE.length)] = [...names].sort();
  const sha256 = createHash("sha256").update(chunk.code).digest("hex");
  return {
    code: chunk.code,
    sha256,
    file: layerFile(sha256),
    takes,
    files: Object.keys(chunk.modules)
      .map(keyOf)
      .filter((key) => key.startsWith(LAYER_FOLDER))
      .sort(),
    copied: [...copied].sort(),
  };
}
