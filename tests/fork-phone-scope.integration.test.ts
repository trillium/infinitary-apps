import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { isPhoneFile } from "../scripts/phone-files.ts";
import { phoneFile } from "./helpers/phoneFiles.ts";
import { scratchDir } from "./helpers/scratchDirs.ts";

// The approved plan for FORK-1523, part words-skip-phones, and the captain's answer on review: a generated words file
// whose change edits only its words starts no iPhone part, card code still starts the iPhone check, and generated Android
// files start no journey part. A generator's own script still counts.

// The choosers the scratch repository runs: their working-copy text is read at each test, so an edit to either one
// reaches the test, and a change to either file selects this test file.
const inventoryFiles = [
  "scripts/affected-phone.ts",
  "scripts/affected-android.ts",
  "scripts/fork-phone-scope.ts",
];

const ROOT = resolve(import.meta.dirname, "..");
// A chooser reads GitHub's job environment for batch runs and writes its outputs there; a test must not reach either.
const CHOOSER_ENV = Object.fromEntries(
  Object.entries(process.env).filter(
    ([name]) => !name.startsWith("GITHUB_") && !name.startsWith("GIT_"),
  ),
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
function scratchRepo(edits: Readonly<Record<string, (text: string) => string>>): {
  dir: string;
  base: string;
} {
  // A chooser runs only when its argument names its real file path, and a temp folder can be a symlink (macOS), so the
  // scratch folder is named by its real path.
  const dir = realpathSync(scratchDir("fork-phone-scope-"));
  for (const part of ["scripts", "tests/helpers", ".github/actions/change-base"]) {
    cpSync(join(ROOT, part), join(dir, part), { recursive: true });
  }
  mkdirSync(join(dir, "src/shared/i18n"), { recursive: true });
  for (const file of ["languages.ts", "direction.ts", "current.ts", "phoneLayoutMessages.ts"])
    cpSync(join(ROOT, "src/shared/i18n", file), join(dir, "src/shared/i18n", file));
  cpSync(join(ROOT, "src/shared/factGap.ts"), join(dir, "src/shared/factGap.ts"));
  for (const path of Object.keys(edits)) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    if (isPhoneFile(path)) writeFileSync(join(dir, path), phoneFile(path));
    else cpSync(join(ROOT, path), join(dir, path));
  }
  const git = (...args: string[]) =>
    execFileSync("git", [...IDENTITY, ...args], {
      cwd: dir,
      encoding: "utf8",
      env: CHOOSER_ENV,
    }).trim();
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
  if (!inventoryFiles.includes(`scripts/${script}`))
    throw new Error(`${script} is not in inventoryFiles`);
  return execFileSync(process.execPath, [join(dir, "scripts", script), ...args], {
    cwd: dir,
    encoding: "utf8",
    env: CHOOSER_ENV,
  });
}

describe("the fork's phone scope choosers", () => {
  it("the phone chooser selects no part when generated words files edit only their words", () => {
    const { dir, base } = scratchRepo({
      "ios/Infinitary/InfinitaryKit/Sources/InfinitaryKit/Resources/en.lproj/Localizable.strings":
        reword(
          "This Antigravity conversation has ended.",
          "This Antigravity conversation has finished.",
        ),
      "ios/Infinitary/InfinitaryApp/CardAssets/CardCatalog.generated.js": reword(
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
    const { dir, base } = scratchRepo({
      "scripts/generate-phone-cards.ts": append("// fixture edit"),
    });
    const out = chooser(dir, "affected-phone.ts", ["--base", base, "--head", "HEAD"]);
    expect(out).toContain("\nrun=true\n");
  }, 120_000);

  it("the phone chooser still selects parts for a hand-written phone file in the same change", () => {
    const { dir, base } = scratchRepo({
      "ios/Infinitary/InfinitaryApp/PhoneCardWords.generated.swift": append("// fixture edit"),
      "ios/Infinitary/InfinitaryApp/CardReader.swift": append("let fixtureEdit = 1"),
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
      "android/app/src/main/kotlin/com/getinfinitary/app/ActivityPane.kt": append(
        "private val fixtureEdit = 1",
      ),
    });
    const out = chooser(dir, "affected-android.ts", ["--base", base, "--affected"]);
    expect(out).toContain(
      "android/app/src/main/kotlin/com/getinfinitary/app/ActivityPane.kt reaches every part.",
    );
  }, 120_000);
});
