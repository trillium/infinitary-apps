import { describe, expect, it } from "vitest";
import {
  withoutGeneratedPhoneFiles,
  withoutWordOnlyPhoneFiles,
  wordsEntriesOnly,
} from "../scripts/fork-phone-scope.ts";

// The approved plan for FORK-1523, part words-skip-phones, and the captain's answer on review: a generated words file
// whose change edits only its words starts no iPhone part, card code still starts the iPhone check, and generated Android
// files start no journey part. A generator's own script still counts. The choosers themselves run in
// tests/fork-phone-scope.integration.test.ts.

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
});
