import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { PLURAL_FORMS, readCatalogs } from "../scripts/generate-messages";
import { electronBinary } from "./helpers/electronBundle";

// The catalog check's verdict follows the app's runtime, never the Node that
// runs it: an unchanged catalog failed the check under a Node whose plural
// rules gave Vietnamese a form the app's Electron never picks.
describe("the plural forms each catalog language gives", () => {
  it("are the forms Electron's own plural rules pick from", () => {
    const tags = Object.keys(readCatalogs()).sort();
    const read = `JSON.stringify(Object.fromEntries(${JSON.stringify(tags)}.map((tag) => [tag, [...new Intl.PluralRules(tag).resolvedOptions().pluralCategories].sort()])))`;
    const electron = spawnSync(electronBinary(), ["-p", read], {
      encoding: "utf8",
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
    });
    expect(electron.status, electron.stderr).toBe(0);
    expect(PLURAL_FORMS).toEqual(JSON.parse(electron.stdout));
  });
});
