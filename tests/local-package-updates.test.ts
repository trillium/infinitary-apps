import { describe, expect, it } from "vitest";
import { loadYamlFile } from "./helpers/releaseWorkflows";

describe("local packaging identity (electron-builder.dev.yml)", () => {
  /**
   * The captain's direction: "I would like my application to only allow me to do
   * the rebuild myself I don't want to install something from upstream because I
   * worry that it will remove the changes that I have made" (docs/alpha.md, "A build
   * that takes no updates"). A build made from the person's own fork takes none.
   */
  it("stamps the local package to take no update from the public feed", () => {
    const metadata = loadYamlFile("electron-builder.dev.yml").extraMetadata as Record<
      string,
      unknown
    >;
    expect(metadata.infinitaryUpdates).toBe("off");
    expect(loadYamlFile("electron-builder.yml").extraMetadata).toBeUndefined();
  });
});
