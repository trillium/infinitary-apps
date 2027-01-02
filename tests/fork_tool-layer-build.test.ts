import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { buildToolLayer, ToolLayerBuildRefused } from "../scripts/fork_tool-layer-build";
import { TOOL_LAYER_SHARES } from "../src/core/connector/fork_toolLayerShares";
import { CHECKOUT, toolLayerCheckout } from "./helpers/fork_toolLayerCheckout";

/**
 * The build of the connector's tools into the file a running app loads
 * (docs/connector.md, "Reloading the tools"), run for real on this checkout
 * and on checkouts with a developer's edits.
 */

// One build of the layer, measured at 1.9 s on the Mac.
vi.setConfig({ testTimeout: 30_000 });

const SHARES = Object.keys(TOOL_LAYER_SHARES);

/** A tool file that imports `specifier`, joined to the tools in place of nothing they had. */
const importing = (specifier: string, name: string) => ({
  "fork_fastPathButton.ts": (source: string) =>
    `import { ${name} } from "${specifier}";\n${source}\nexport const reached = ${name};\n`,
});

describe("building the connector's tools for a running app", () => {
  it("takes every module outside the tools' own files from the app, with no copy and nothing refused", async () => {
    const built = await buildToolLayer({ root: CHECKOUT, shares: SHARES });

    expect(built.copied).toEqual([]);
    expect(built.files).toContain("src/core/connector/connectorTools.ts");
    expect(built.files.every((file) => file.startsWith("src/core/connector/"))).toBe(true);
    // The gate and the classes the app tells a refusal by are the app's, never the layer's.
    for (const host of [
      "grants.ts",
      "toolRefusals.ts",
      "fork_picturedAnswer.ts",
      "fork_toolContent.ts",
      "store.ts",
    ])
      expect(built.files).not.toContain(`src/core/connector/${host}`);
    for (const [key, names] of Object.entries(built.takes)) {
      const shared = TOOL_LAYER_SHARES[key];
      expect(shared, key).toBeDefined();
      for (const name of names) expect(shared && name in shared, `${key}: ${name}`).toBe(true);
    }
    expect(Object.keys(built.takes)).toEqual(
      expect.arrayContaining([
        "zod",
        "src/core/askedFromTheCommand.ts",
        "src/core/connector/grants.ts",
      ]),
    );
    expect(built.file).toBe(`layer-${built.sha256}.cjs`);
  });

  it("shares only files this checkout has, so each key reads as a path a developer can open", () => {
    for (const key of SHARES)
      if (key !== "zod") expect(existsSync(join(CHECKOUT, key)), key).toBe(true);
  });

  it("builds the same file from the same checkout", async () => {
    const first = await buildToolLayer({ root: CHECKOUT, shares: SHARES });
    const again = await buildToolLayer({ root: CHECKOUT, shares: SHARES });

    expect(again.sha256).toBe(first.sha256);
  });

  it("carries a shared-folder module the app does not share as a copy, and names it", async () => {
    const built = await buildToolLayer({
      root: CHECKOUT,
      shares: SHARES.filter((key) => key !== "src/shared/taskTitle.ts"),
    });

    expect(built.copied).toEqual(["src/shared/taskTitle.ts"]);
    expect(built.takes["src/shared/taskTitle.ts"]).toBeUndefined();
  });

  it("refuses a tool that imports a module of the core the app does not share, naming it and what passes", async () => {
    const root = toolLayerCheckout(importing("../orchestrator/reviewCard", "associatedTaskOf"));

    const refused = await buildToolLayer({ root, shares: SHARES }).catch((error) => error);

    expect(refused).toBeInstanceOf(ToolLayerBuildRefused);
    expect((refused as ToolLayerBuildRefused).problems).toEqual([
      expect.stringMatching(
        /^src\/core\/connector\/fork_fastPathButton\.ts imports src\/core\/orchestrator\/reviewCard\.ts, which is the running app's own .* restarts into a build that shares it/,
      ),
    ]);
  });

  it("refuses a tool that imports a package the app does not share", async () => {
    const root = toolLayerCheckout(importing("vite", "build"));

    const refused = await buildToolLayer({ root, shares: SHARES }).catch((error) => error);

    expect((refused as ToolLayerBuildRefused).problems).toEqual([
      expect.stringMatching(/imports the package vite, which the running app does not share/),
    ]);
  });
});
