import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  withoutGeneratedPhoneFiles,
  withoutWordOnlyPhoneFiles,
  wordsEntriesOnly,
} from "../scripts/fork-phone-scope.ts";
import { scratchDir } from "./helpers/scratchDirs.ts";

// The approved plan for FORK-1523, part words-skip-phones, and the captain's answer on review: a generated words file
// whose change edits only its words starts no iPhone part, card code still starts the iPhone check, and generated Android
// files start no journey part. A generator's own script still counts.

// The choosers the scratch repository runs: their working-copy text is read at each test, so an edit to either one
// reaches the test, and a change to either file selects this test file.
const inventoryFiles = ["scripts/affected-phone.ts", "scripts/affected-android.ts", "scripts/fork-phone-scope.ts"];

const ROOT = resolve(import.meta.dirname, "..");
// A chooser reads GitHub's job environment for batch runs and writes its outputs there; a test must not reach either.
const CHOOSER_ENV = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !name.startsWith("GITHUB_") && !name.startsWith("GIT_")),
);
const IDENTITY = ["-c", "user.name=fixture", "-c", "user.email=fixture@example.invalid"];

/** A file's text with one of its words replaced, the way a real message edit reads. */
const reword = (from: string, to: string) => (text: string) => {
  if (!text.includes(from)) throw new Error(`fixture text "${from}" is not in the file`);
  return text.replace(from, to);
};
/** A file's text with a line appended. */
const append = (line: string) => (text: string) => `${text}${line}\n`;

/**
 * A scratch repository holding the working copy's choosers and the files they import, committed as a base; then each
 * named file is rewritten by its transform in a second commit. `edits` maps a project-relative path to its transform.
 */
function scratchRepo(edits: Readonly<Record<string, (text: string) => string>>): { dir: string; base: string } {
  // A chooser runs only when its argument names its real file path, and a temp folder can be a symlink (macOS), so the
  // scratch folder is named by its real path.
  const dir = realpathSync(scratchDir("fork-phone-scope-"));
  for (const part of ["scripts", "tests/helpers", ".github/actions/change-base"]) {
    cpSync(join(ROOT, part), join(dir, part), { recursive: true });
  }
  mkdirSync(join(dir, "src/shared/i18n"), { recursive: true });
  cpSync(join(ROOT, "src/shared/i18n/languages.ts"), join(dir, "src/shared/i18n/languages.ts"));
  for (const path of Object.keys(edits)) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    cpSync(join(ROOT, path), join(dir, path));
  }
  const git = (...args: string[]) =>
    execFileSync("git", [...IDENTITY, ...args], { cwd: dir, encoding: "utf8", env: CHOOSER_ENV }).trim();
  git("init", "-q");
  git("add", "-A");
  git("commit", "-q", "-m", "base");
  const base = git("rev-parse", "HEAD");
  for (const [path, transform] of Object.entries(edits)) {
    writeFileSync(join(dir, path), transform(readFileSync(join(dir, path), "utf8")));
  }
  git("add", "-A");
  git("commit", "-q", "-m", "fixture edit");
  return { dir, base };
}

function chooser(dir: string, script: string, args: string[]): string {
  return execFileSync(process.execPath, [join(dir, "scripts", script), ...args], {
    cwd: dir,
    encoding: "utf8",
    env: CHOOSER_ENV,
  });
}

describe("the fork's phone scope", () => {
  it("drops every generated phone file for the Android chooser", () => {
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

  it("the phone chooser selects no part when generated words files edit only their words", () => {
    const { dir, base } = scratchRepo({
      "ios/Infinitary/InfinitaryKit/Sources/InfinitaryKit/Resources/en.lproj/Localizable.strings": reword(
        "This Antigravity conversation has ended.",
        "This Antigravity conversation has finished.",
      ),
      "ios/Infinitary/InfinitaryApp/CardAssets/CardHost.generated.js": reword(
        "`This Antigravity conversation has ended.`",
        "`This Antigravity conversation has finished.`",
      ),
    });
    const out = chooser(dir, "affected-phone.ts", ["--base", base, "--head", "HEAD"]);
    expect(out).toContain("\nrun=false\n");
    expect(out).toContain("\nparts=\n");
    expect(out).toContain("\njobs=[]\n");
  }, 120_000);

  it("the phone chooser selects no part when the app's own string table edits only its words", () => {
    const { dir, base } = scratchRepo({
      "ios/Infinitary/InfinitaryApp/en.lproj/Localizable.strings": (text) =>
        text.replace(/" = "[^"]*";/, '" = "Fixture words.";'),
    });
    const out = chooser(dir, "affected-phone.ts", ["--base", base, "--head", "HEAD"]);
    expect(out).toContain("\nrun=false\n");
    expect(out).toContain("\njobs=[]\n");
  }, 120_000);

  it("the phone chooser keeps the iPhone check when a card style rule in the bundle changes", () => {
    const { dir, base } = scratchRepo({
      "ios/Infinitary/InfinitaryApp/CardAssets/CardHost.generated.js": reword(
        "svg { max-width: 100%; height: auto;",
        "svg { max-width: 50%; height: auto;",
      ),
    });
    const out = chooser(dir, "affected-phone.ts", ["--base", base, "--head", "HEAD"]);
    expect(out).toContain("\nrun=true\n");
  }, 120_000);

  it("the phone chooser keeps the iPhone check when a generated bundle's code changes", () => {
    const { dir, base } = scratchRepo({
      "ios/Infinitary/InfinitaryApp/CardAssets/CardHost.generated.js": append("fixtureCode();"),
    });
    const out = chooser(dir, "affected-phone.ts", ["--base", base, "--head", "HEAD"]);
    expect(out).toContain("\nrun=true\n");
  }, 120_000);

  it("the phone chooser still counts a generator's own script", () => {
    const { dir, base } = scratchRepo({ "scripts/generate-phone-cards.ts": append("// fixture edit") });
    const out = chooser(dir, "affected-phone.ts", ["--base", base, "--head", "HEAD"]);
    expect(out).toContain("\nrun=true\n");
  }, 120_000);

  it("the phone chooser still selects parts for a hand-written phone file in the same change", () => {
    const { dir, base } = scratchRepo({
      "ios/Infinitary/InfinitaryApp/PhoneCardWords.generated.swift": append("// fixture edit"),
      "ios/Infinitary/InfinitaryApp/CardReader.swift": append("// fixture edit"),
    });
    const out = chooser(dir, "affected-phone.ts", ["--base", base, "--head", "HEAD"]);
    expect(out).toContain("\nrun=true\n");
    expect(out).not.toContain("\nparts=\n");
  }, 120_000);

  it("the Android chooser selects no journey part for generated Android files, code included", () => {
    const { dir, base } = scratchRepo({
      "android/app/src/main/res/values/strings.xml": append("<!-- fixture edit -->"),
      "android/app/src/main/assets/cards/CardHost.generated.js": append("fixtureCode();"),
    });
    const out = chooser(dir, "affected-android.ts", ["--base", base, "--affected"]);
    expect(out).toContain("The change reaches no journey part.");
    expect(out).toContain("No emulator job runs.");
  }, 120_000);

  it("the Android chooser still reaches parts for a hand-written Android file in the same change", () => {
    const { dir, base } = scratchRepo({
      "android/app/src/main/res/values/strings.xml": append("<!-- fixture edit -->"),
      "android/app/src/main/kotlin/com/getinfinitary/app/ActivityPane.kt": append("// fixture edit"),
    });
    const out = chooser(dir, "affected-android.ts", ["--base", base, "--affected"]);
    expect(out).toContain("android/app/src/main/kotlin/com/getinfinitary/app/ActivityPane.kt reaches every part.");
  }, 120_000);
});
