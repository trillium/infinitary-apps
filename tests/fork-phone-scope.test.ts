import { describe, expect, it } from "vitest";
import { withoutGeneratedPhoneFiles } from "../scripts/fork-phone-scope.ts";

// FORK-1523's part words-skip-phones: a change whose phone files are all generated selects no phone part and no
// Android journey part; hand-written phone files alone choose; a generator's own script still counts.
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
});
