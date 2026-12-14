import { resolve } from "node:path";
import { defineConfig } from "electron-vite";
import { asciiSourcePlugin } from "./scripts/ascii-source";
import { writeCompiledMessages } from "./scripts/generate-messages";
import { contractChangeFiles } from "./src/core/connection/contractChanges";
import { contractRevisionFiles } from "./src/core/prompts/contractVersion";

/**
 * Infinitary Listen's build (docs/listen.md, "Running it"): a second, small
 * Electron app over the same first mate, built into `out/listen` from
 * `src/listen`, beside Infinitary's own build and sharing none of it.
 */

writeCompiledMessages(__dirname);

const shared = { "@shared": resolve(__dirname, "src/shared") };

export default defineConfig({
  main: {
    // What the core modules Listen reuses read at build time, as Infinitary's own main build defines them.
    define: {
      __FM_CONTRACT_REVISIONS__: JSON.stringify(
        contractRevisionFiles(resolve(__dirname, "src/core/prompts/contract-revisions")),
      ),
      __INF_CONTRACT_CHANGES__: JSON.stringify(
        contractChangeFiles(resolve(__dirname, "src/shared/contract-changes")),
      ),
    },
    build: {
      outDir: "out/listen/main",
      rollupOptions: { input: { index: resolve(__dirname, "src/listen/main/index.ts") } },
    },
    resolve: { alias: { ...shared, "@core": resolve(__dirname, "src/core") } },
    plugins: [asciiSourcePlugin()],
  },
  preload: {
    build: {
      outDir: "out/listen/preload",
      rollupOptions: {
        input: resolve(__dirname, "src/listen/preload/index.ts"),
        // A sandboxed preload loads only CommonJS.
        output: { format: "cjs", entryFileNames: "[name].cjs" },
      },
    },
    resolve: { alias: shared },
    plugins: [asciiSourcePlugin()],
  },
  renderer: {
    root: resolve(__dirname, "src/listen/renderer"),
    server: { port: 5574, strictPort: true },
    build: {
      outDir: "out/listen/renderer",
      // The typefaces stay files: the page's font-src refuses a data: address.
      assetsInlineLimit: (filePath: string) =>
        /\.(woff2?|ttf|otf)$/.test(filePath) ? false : undefined,
      rollupOptions: { input: resolve(__dirname, "src/listen/renderer/index.html") },
    },
    resolve: { alias: shared },
    plugins: [asciiSourcePlugin()],
  },
});
