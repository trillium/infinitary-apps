import { execFileSync } from "node:child_process";
import { appendFileSync, cpSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { withoutGeneratedPhoneFiles, withoutWordOnlyPhoneFiles, wordsEntriesOnly } from "../scripts/fork-phone-scope.ts";
import { scratchDir } from "./helpers/scratchDirs.ts";

// FORK-1523's part words-skip-phones (the approved plan): a change whose phone files are all generated selects no phone
// part and no Android journey part; hand-written phone files alone choose; a generator's own script still counts.

// The choosers the scratch repository runs: their working-copy text is read at each test, so an edit to either one
// reaches the test, and a change to either file selects this test file.
const inventoryFiles = ["scripts/affected-phone.ts", "scripts/affected-android.ts", "scripts/fork-phone-scope.ts"];

const ROOT = resolve(import.meta.dirname, "..");
// A chooser reads GitHub's job environment for batch runs and writes its outputs there; a test must not reach either.
const CHOOSER_ENV = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !name.startsWith("GITHUB_") && !name.startsWith("GIT_")),
);
const IDENTITY = ["-c", "user.name=fixture", "-c", "user.email=fixture@example.invalid"];

/**
 * A scratch repository holding the working copy's choosers and the files they import, committed as a base; then each
 * named file gets its appended text in a second commit. `edits` maps a project-relative path to the text it appends.
 */
function scratchRepo(edits: Readonly<Record<string, string>>): { dir: string; base: string } {
  const dir = scratchDir("fork-phone-scope-");
  for (const part of ["scripts", "tests/helpers", ".github/actions/change-base"]) {
    cpSync(join(ROOT, part), join(dir, part), { recursive: true });
  }
  mkdirSync(join(dir, "src/shared/i18n"), { recursive: true });
  cpSync(join(ROOT, "src/shared/i18n/languages.ts"), join(dir, "src/shared/i18n/languages.ts"));
  for (const path of Object.keys(edits)) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    cpSync(join(ROOT, path), join(dir, path));
  }
  const git = (...args: string[]) => execFileSync("git", [...IDENTITY, ...args], { cwd: dir, encoding: "utf8", env: CHOOSER_ENV }).trim();
  git("init", "-q");
  git("add", "-A");
  git("commit", "-q", "-m", "base");
  const base = git("rev-parse", "HEAD");
  for (const [path, text] of Object.entries(edits)) appendFileSync(join(dir, path), text);
  git("add", "-A");
  git("commit", "-q", "-m", "fixture edit");
  return { dir, base };
}

function chooser(dir: string, script: string, args: string[]): string {
  return execFileSync(process.execPath, [join(dir, "scripts", script), ...args], { cwd: dir, encoding: "utf8", env: CHOOSER_ENV });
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

  it("the iPhone chooser drops a generated file only where its change is judged words alone", () => {
    const paths = [
      "ios/Infinitary/InfinitaryApp/CardAssets/CardHost.generated.js",
      "ios/Infinitary/InfinitaryApp/CardReader.swift",
      "android/app/src/main/res/values/strings.xml",
    ];
    const wordsOnly = (path: string) => path.endsWith("CardHost.generated.js");
    expect(withoutWordOnlyPhoneFiles(paths, wordsOnly)).toEqual([
      "ios/Infinitary/InfinitaryApp/CardReader.swift",
      "android/app/src/main/res/values/strings.xml",
    ]);
    expect(withoutWordOnlyPhoneFiles(paths, () => false)).toEqual(paths);
  });

  it("reads a generated words JSON diff as words only when every changed line is a words entry", () => {
    const words = [
      "--- a/PhoneWords.generated.json",
      "+++ b/PhoneWords.generated.json",
      "@@ -964,0 +965,2 @@",
      '+  {"said":{"m":"cardNoteDigestTitle"},"words":"Notes from yesterday"},',
      '+  {"said":{"m":"cardNoteDigestWords"},"words":"What each note said"},',
    ].join("\n");
    expect(wordsEntriesOnly(words)).toBe(true);
    expect(wordsEntriesOnly(`${words}\n+  "sceneRadius": 12,`)).toBe(false);
    expect(wordsEntriesOnly("--- a/x\n+++ b/x\n@@ -1,0 +1,0 @@")).toBe(false);
  });

  it("leaves an unreadable change unreadable, so the choosers still run their gates", () => {
    expect(withoutGeneratedPhoneFiles(undefined)).toBeUndefined();
  });

  it("the phone chooser selects no part when a generated words file edits only its words", () => {
    const { dir, base } = scratchRepo({
      "ios/Infinitary/InfinitaryKit/Sources/InfinitaryKit/Resources/en.lproj/Localizable.strings": "// fixture edit\n",
    });
    const out = chooser(dir, "affected-phone.ts", ["--base", base, "--head", "HEAD"]);
    expect(out).toContain("\nrun=false\n");
    expect(out).toContain("\nparts=\n");
    expect(out).toContain("\njobs=[]\n");
  }, 120_000);

  it("the phone chooser keeps the iPhone check when a generated bundle's code changes", () => {
    const { dir, base } = scratchRepo({ "ios/Infinitary/InfinitaryApp/CardAssets/CardHost.generated.js": "fixtureCode();\n" });
    const out = chooser(dir, "affected-phone.ts", ["--base", base, "--head", "HEAD"]);
    expect(out).toContain("\nrun=true\n");
  }, 120_000);

  it("the phone chooser still selects parts for a hand-written phone file in the same change", () => {
    const { dir, base } = scratchRepo({
      "ios/Infinitary/InfinitaryApp/PhoneCardWords.generated.swift": "// fixture edit\n",
      "ios/Infinitary/InfinitaryApp/CardReader.swift": "// fixture edit\n",
    });
    const out = chooser(dir, "affected-phone.ts", ["--base", base, "--head", "HEAD"]);
    expect(out).toContain("\nrun=true\n");
    expect(out).not.toContain("\nparts=\n");
  }, 120_000);

  it("the Android chooser selects no journey part for generated Android files, code included", () => {
    const { dir, base } = scratchRepo({
      "android/app/src/main/res/values/strings.xml": "<!-- fixture edit -->\n",
      "android/app/src/main/assets/cards/CardHost.generated.js": "fixtureCode();\n",
    });
    const out = chooser(dir, "affected-android.ts", ["--base", base, "--affected"]);
    expect(out).toContain("The change reaches no journey part.");
    expect(out).toContain("No emulator job runs.");
  }, 120_000);

  it("the Android chooser still reaches parts for a hand-written Android file in the same change", () => {
    const { dir, base } = scratchRepo({
      "android/app/src/main/res/values/strings.xml": "<!-- fixture edit -->\n",
      "android/app/src/main/kotlin/com/getinfinitary/app/ActivityPane.kt": "// fixture edit\n",
    });
    const out = chooser(dir, "affected-android.ts", ["--base", base, "--affected"]);
    expect(out).toContain("android/app/src/main/kotlin/com/getinfinitary/app/ActivityPane.kt reaches every part.");
  }, 120_000);
});
