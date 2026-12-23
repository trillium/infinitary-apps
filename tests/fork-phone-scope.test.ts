import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { withoutGeneratedPhoneFiles } from "../scripts/fork-phone-scope.ts";

// FORK-1523's part words-skip-phones (the approved plan): a change whose phone files are all generated selects no phone
// part and no Android journey part; hand-written phone files alone choose; a generator's own script still counts.

const SCRATCH: string[] = [];
afterAll(() => {
  for (const dir of SCRATCH) rmSync(dir, { recursive: true, force: true });
});

/** A clone of this repository's committed version with one commit that edits the given files, run from the clone. */
function changedClone(edits: readonly string[]): { dir: string; base: string } {
  const dir = mkdtempSync(join(tmpdir(), "fork-phone-scope-"));
  SCRATCH.push(dir);
  const root = join(import.meta.dirname, "..");
  execFileSync("git", ["clone", "-q", "--shared", root, dir]);
  const git = (...args: string[]) => execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim();
  const base = git("rev-parse", "HEAD");
  for (const path of edits) writeFileSync(join(dir, path), `${readFileSync(join(dir, path), "utf8")}\n// fixture edit\n`);
  git("add", "-A");
  git("-c", "user.name=fixture", "-c", "user.email=fixture@example.invalid", "commit", "-q", "-m", "fixture edit");
  return { dir, base };
}

function chooser(dir: string, script: string, args: string[]): string {
  return execFileSync(process.execPath, [join(dir, "scripts", script), ...args], { cwd: dir, encoding: "utf8" });
}

describe("the fork's phone scope", () => {
  it("drops every generated phone file, so an all-generated change keeps nothing", () => {
    const generated = [
      "android/app/src/main/res/values/strings.xml",
      "android/app/src/main/res/values-de/strings.xml",
      "android/app/src/main/assets/SettingsWords.generated.js",
      "android/app/src/main/kotlin/com/getinfinitary/app/PhoneCardWords.generated.kt",
      "android/kit/src/main/resources/com/getinfinitary/kit/PhoneMessageFills.generated.tsv",
      "ios/Infinitary/InfinitaryApp/PhoneCardWords.generated.swift",
      "ios/Infinitary/InfinitaryApp/PhoneSceneData.generated.json",
      "ios/Infinitary/InfinitaryApp/CardAssets/CardHost.generated.js",
      "ios/Infinitary/InfinitaryApp/de.lproj/Localizable.strings",
      "ios/Infinitary/InfinitaryApp/pt-BR.lproj/InfoPlist.strings",
    ];
    expect(withoutGeneratedPhoneFiles(generated)).toEqual([]);
  });

  it("keeps the hand-written phone files of a change that also edits generated ones", () => {
    const mixed = [
      "ios/Infinitary/InfinitaryApp/PhoneCardWords.generated.swift",
      "ios/Infinitary/InfinitaryApp/CardReader.swift",
      "android/app/src/main/res/values/strings.xml",
      "android/app/src/main/kotlin/com/getinfinitary/app/ActivityPane.kt",
    ];
    expect(withoutGeneratedPhoneFiles(mixed)).toEqual([
      "ios/Infinitary/InfinitaryApp/CardReader.swift",
      "android/app/src/main/kotlin/com/getinfinitary/app/ActivityPane.kt",
    ]);
  });

  it("keeps a generator's own script, which is not generated output", () => {
    const generator = ["scripts/generate-phone-cards.ts", "scripts/generate-phone-settings.ts"];
    expect(withoutGeneratedPhoneFiles(generator)).toEqual(generator);
  });

  it("does not mistake a hand-written file for a generated one by its name", () => {
    const lookalikes = [
      "android/app/src/main/kotlin/com/getinfinitary/app/PhoneCardWords.kt",
      "ios/Infinitary/InfinitaryApp/CardReader.swift",
      "android/app/src/main/res/layout/activity_main.xml",
    ];
    expect(withoutGeneratedPhoneFiles(lookalikes)).toEqual(lookalikes);
  });

  it("leaves an unreadable change unreadable, so the choosers still run their gates", () => {
    expect(withoutGeneratedPhoneFiles(undefined)).toBeUndefined();
  });

  it("the phone chooser selects no part for a change to generated phone files alone", () => {
    const { dir, base } = changedClone(["ios/Infinitary/InfinitaryApp/PhoneCardWords.generated.swift"]);
    const out = chooser(dir, "affected-phone.ts", ["--base", base, "--head", "HEAD"]);
    expect(out).toContain("\nrun=false\n");
    expect(out).toContain("\nparts=\n");
    expect(out).toContain("\njobs=[]\n");
  }, 120_000);

  it("the phone chooser still selects parts for a hand-written phone file in the same change", () => {
    const { dir, base } = changedClone([
      "ios/Infinitary/InfinitaryApp/PhoneCardWords.generated.swift",
      "ios/Infinitary/InfinitaryApp/CardReader.swift",
    ]);
    const out = chooser(dir, "affected-phone.ts", ["--base", base, "--head", "HEAD"]);
    expect(out).toContain("\nrun=true\n");
    expect(out).not.toContain("\nparts=\n");
  }, 120_000);

  it("the Android chooser selects no journey part for generated Android files alone", () => {
    const { dir, base } = changedClone(["android/app/src/main/res/values/strings.xml"]);
    const out = chooser(dir, "affected-android.ts", ["--base", base, "--affected"]);
    expect(out).toContain("The change reaches no journey part.");
    expect(out).toContain("No emulator job runs.");
  }, 120_000);

  it("the Android chooser still reaches parts for a hand-written Android file in the same change", () => {
    const { dir, base } = changedClone([
      "android/app/src/main/res/values/strings.xml",
      "android/app/src/main/kotlin/com/getinfinitary/app/ActivityPane.kt",
    ]);
    const out = chooser(dir, "affected-android.ts", ["--base", base, "--affected"]);
    expect(out).toContain("android/app/src/main/kotlin/com/getinfinitary/app/ActivityPane.kt reaches every part.");
  }, 120_000);
});
