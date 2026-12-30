import {
  copyFileSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { scratchDir } from "./scratchDirs.ts";

/** This checkout's root, read from this file's own address so every runner finds it. */
export const CHECKOUT = fileURLToPath(new URL("../..", import.meta.url)).replace(/[\\/]$/, "");

const CONNECTOR = "src/core/connector";

/**
 * A checkout with a developer's edits to the connector's tools, for a test
 * of reloading them (docs/connector.md, "Reloading the tools"): the files of
 * `src/core/connector/` are copies with `edits` applied, and every other
 * file is a link to this checkout's own, so nothing is installed or built
 * twice and this checkout's files stay as they are.
 *
 * An edit names a file of that folder and gives its whole text, or a
 * function from the file's text as it is to its new text.
 */
export function toolLayerCheckout(
  edits: Readonly<Record<string, string | ((source: string) => string)>>,
): string {
  const root = scratchDir("infinitary-tool-layer-checkout-");
  // The build reads the compiler options beside the files, so the copy carries every one of them.
  for (const name of readdirSync(CHECKOUT))
    if (name === "package.json" || /^tsconfig.*\.json$/.test(name))
      symlinkSync(join(CHECKOUT, name), join(root, name));
  mkdirSync(join(root, CONNECTOR), { recursive: true });
  symlinkSync(join(CHECKOUT, "src/shared"), join(root, "src/shared"), "dir");
  for (const entry of readdirSync(join(CHECKOUT, "src/core"), { withFileTypes: true })) {
    if (entry.name === "connector") continue;
    symlinkSync(
      join(CHECKOUT, "src/core", entry.name),
      join(root, "src/core", entry.name),
      entry.isDirectory() ? "dir" : "file",
    );
  }
  for (const name of readdirSync(join(CHECKOUT, CONNECTOR))) {
    if (!name.endsWith(".ts") || name.endsWith(".test.ts")) continue;
    copyFileSync(join(CHECKOUT, CONNECTOR, name), join(root, CONNECTOR, name));
  }
  for (const [name, edit] of Object.entries(edits)) {
    const file = join(root, CONNECTOR, name);
    if (typeof edit === "string") {
      writeFileSync(file, edit);
      continue;
    }
    const before = readFileSync(file, "utf8");
    const after = edit(before);
    if (after === before) throw new Error(`The edit of ${name} changed nothing`);
    writeFileSync(file, after);
  }
  return root;
}

/** How the edited checkout describes `home`, read by the tests that list it. */
export const DEV_PROBE_HOME_WORDS = "Open cards and running tasks, reworded in a checkout.";

/**
 * A developer's change every test of the reload shares: a new tool,
 * `dev_probe`, in a file of its own, and `home` described in other words.
 */
export const DEV_PROBE_EDITS: Readonly<Record<string, string | ((source: string) => string)>> = {
  "fork_devProbe.ts": `import { z } from "zod";

export function devProbeTool() {
  return {
    name: "dev_probe",
    ability: "read" as const,
    description: "Answers what it was sent.",
    input: z.strictObject({ echo: z.string().max(64) }),
    run: async (input: { echo: string }) => ({ echoed: input.echo }),
  };
}
`,
  "connectorTools.ts": (source) =>
    source
      .replace(
        'import { usageTool } from "./usageTool";',
        'import { devProbeTool } from "./fork_devProbe";\nimport { usageTool } from "./usageTool";',
      )
      .replace("t(usageTool(this.host)),", "t(usageTool(this.host)),\n      t(devProbeTool()),")
      .replace(
        'description: "Open cards, running tasks and what waits, in a few lines.",',
        `description: "${DEV_PROBE_HOME_WORDS}",`,
      ),
};

/** A change whose tools cannot load: one of their files throws as it is read. */
export const BROKEN_EDITS: Readonly<Record<string, (source: string) => string>> = {
  "fork_fastPathButton.ts": (source) =>
    `${source}\nthrow new Error("this tool file throws as it loads");\n`,
};
