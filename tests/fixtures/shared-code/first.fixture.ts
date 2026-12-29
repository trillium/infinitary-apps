import { ReadStream } from "node:fs";
import { createRequire } from "node:module";
import { afterAll, expect, it, vi } from "vitest";
import { cache } from "./cache";

it("shares loaded code without changing process state", () => {
  expect(++cache.visits).toBeGreaterThan(0);
  if (process.env.INFINITARY_FIXTURE_STATE_LEAK === "env")
    process.env.INFINITARY_LEAK_SENTINEL = "leak";
  // The Claude SDK's own import-time write.
  if (process.env.INFINITARY_FIXTURE_STATE_LEAK === "sdk-cwd")
    process.env.NoDefaultCurrentDirectoryInExePath = "1";
  if (process.env.INFINITARY_FIXTURE_STATE_LEAK === "clock") Date.now = () => 0;
  // electron-builder's builder-util installs source-map-support when it loads.
  if (process.env.INFINITARY_FIXTURE_STATE_LEAK === "stack") {
    const require = createRequire(import.meta.url);
    createRequire(require.resolve("electron-builder/package.json"))("builder-util");
  }
  // pureProject.ts refuses vi.doMock here, so the spy goes on Node's own object directly.
  // Node's types leave out the deprecated open (DEP0135), which Node 26 no longer has.
  if (process.env.INFINITARY_FIXTURE_STATE_LEAK === "fs-spy")
    vi.spyOn(ReadStream.prototype as unknown as { open(): void }, "open");
});
afterAll(() => {
  if (process.env.INFINITARY_FIXTURE_STATE_LEAK === "teardown")
    process.env.INFINITARY_LEAK_SENTINEL = "leak";
});
