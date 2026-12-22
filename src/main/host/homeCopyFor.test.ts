import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { followHomeCopyOff } from "./homeCopyFor";

// The fork's standing direction (d:d-3c69tv): each feature ships behind a setting that is on by
// default and that the captain can switch off; the review of FORK-502's follow asked for it.

describe("the setting that switches the home-copy follow off", () => {
  it("is on by default", () => {
    expect(followHomeCopyOff({}, scratchDir("home-copy-setting-"))).toBe(false);
  });

  it("is off by the environment setting or by a file in the data folder", () => {
    expect(followHomeCopyOff({ INFINITARY_FOLLOW_HOME_COPY: "off" }, scratchDir("hcs-"))).toBe(
      true,
    );
    const dir = scratchDir("home-copy-setting-");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "follow-home-copy-off"), "");
    expect(followHomeCopyOff({}, dir)).toBe(true);
  });
});
