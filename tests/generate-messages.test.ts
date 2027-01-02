import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ENGLISH_ONLY_MESSAGES, readEnglishOnly } from "../scripts/english-only";
import {
  CATALOG_DIR,
  catalogLayout,
  compileCatalogs,
  glossaryProblems,
  layoutProblems,
  PHONE_INFO_PLIST,
  PHONE_MESSAGES_PATH,
  readCatalogs,
  readGlossaries,
  sortedGlossary,
} from "../scripts/generate-messages";
import * as knowledgeWords from "../src/panels/knowledge/messages.generated";

// The approved plan (INF-3674, question 5 and "What done looks like"): the
// crewmate that changes the English writes every language's version in the
// same pull request, and `pnpm check` refuses a missing translation or one
// whose placeholders differ from English.
const english = readCatalogs().en ?? "";
const catalog = JSON.parse(english) as Record<string, unknown>;
// The messages only the fork has, which `--check` lets a translation leave out (scripts/english-only.ts).
const forkOnly = readEnglishOnly(ENGLISH_ONLY_MESSAGES);

/** A German catalog translated from the real English one, then changed by `edit`. */
function german(edit: (messages: Record<string, unknown>) => void): string {
  const messages: Record<string, unknown> = {
    ...catalog,
    composerLines: { plural: "count", one: "{count} Zeile", other: "{count} Zeilen" },
    fileAdd: "Dateien hinzufügen",
    fileCancel: "Vorbereitung von {name} abbrechen",
  };
  edit(messages);
  return JSON.stringify(messages);
}

describe("the message compiler", () => {
  it("compiles the project's own catalogs with no problem", () => {
    expect(forkOnly.problems).toEqual([]);
    expect(
      compileCatalogs(
        readCatalogs(),
        readFileSync(PHONE_INFO_PLIST, "utf8"),
        undefined,
        forkOnly.entries,
      ).problems,
    ).toEqual([]);
  });

  // The window loads one language at a time (docs/i18n.md, "One language
  // loaded at a time"): a translation compiles into a module of its own, and
  // the shared module names it without holding its words.
  it("compiles a whole translation into a module of its own", () => {
    const { output, translations, problems } = compileCatalogs({
      en: english,
      de: german(() => {}),
    });
    expect(problems).toEqual([]);
    expect(output).toContain('["en","de","en-XA","ar-XB"]');
    expect(output).not.toContain("Vorbereitung von");
    expect(translations.de).toMatch(/`Vorbereitung von \$\{input\.name\} abbrechen`/);
  });

  it("refuses a translation missing a message, or holding one English does not", () => {
    const { problems } = compileCatalogs({
      en: english,
      de: german((messages) => {
        delete messages.fileAdd;
        messages.fileRemoved = "Entfernt";
      }),
    });
    expect(problems).toEqual([
      expect.stringContaining("de/file.json: fileAdd is missing"),
      expect.stringContaining("de/file.json: fileRemoved is not in the English catalog"),
    ]);
  });

  it("refuses a translation whose placeholders or count differ from English", () => {
    const { problems } = compileCatalogs({
      en: english,
      de: german((messages) => {
        messages.fileCancel = "Vorbereitung von {datei} abbrechen";
        messages.composerLines = { plural: "lines", one: "{lines} Zeile", other: "{lines} Zeilen" };
      }),
    });
    expect(problems).toEqual([
      expect.stringContaining("composerLines: fills {lines} where English fills {count}"),
      expect.stringContaining('composerLines: counts "lines" where English counts "count"'),
      expect.stringContaining("fileCancel: fills {datei} where English fills {name}"),
    ]);
  });

  it("asks each language for its own plural forms: Arabic's six, Japanese's one", () => {
    const { problems } = compileCatalogs({
      en: english,
      ar: JSON.stringify({
        ...catalog,
        composerLines: { plural: "count", one: "سطر {count}", other: "{count} سطر" },
      }),
      ja: JSON.stringify({
        ...catalog,
        composerLines: { plural: "count", one: "{count} 行", other: "{count} 行" },
      }),
    });
    expect(problems).toEqual(
      expect.arrayContaining([
        expect.stringContaining(
          "ar/composer.json: composerLines: ar needs the plural forms few, many, two, zero",
        ),
        expect.stringContaining(
          "ja/composer.json: composerLines: ja never uses the plural forms one",
        ),
      ]),
    );
  });

  // This task's goal: `node scripts/generate-messages.ts --check` passes on
  // every branch, whichever Node runs it. Node 26 (ICU 79.1, CLDR 49) reads
  // Vietnamese as `one` and `other`; the app's Electron reads `other` alone,
  // and the catalog follows the app.
  it("asks Vietnamese for the app's plural forms whatever plural rules the running Node has", () => {
    const resolved = Intl.PluralRules.prototype.resolvedOptions;
    const node26 = vi
      .spyOn(Intl.PluralRules.prototype, "resolvedOptions")
      .mockImplementation(function (this: Intl.PluralRules) {
        const options = resolved.call(this);
        return options.locale === "vi"
          ? { ...options, pluralCategories: ["one", "other"] }
          : options;
      });
    try {
      const vietnamese = JSON.parse(readCatalogs().vi ?? "{}") as Record<string, unknown>;
      expect(
        compileCatalogs(
          { en: english, vi: JSON.stringify(vietnamese) },
          undefined,
          undefined,
          forkOnly.entries,
        ).problems,
      ).toEqual([]);
      const withOne = JSON.stringify({
        ...vietnamese,
        composerLines: { plural: "count", one: "{count} dòng", other: "{count} dòng" },
      });
      expect(
        compileCatalogs({ en: english, vi: withOne }, undefined, undefined, forkOnly.entries)
          .problems,
      ).toEqual([
        expect.stringContaining(
          "vi/composer.json: composerLines: vi never uses the plural forms one; remove them",
        ),
      ]);
    } finally {
      node26.mockRestore();
    }
  });

  // The plural forms come from a table held to the app's runtime, not from the
  // Node running the compiler, so a language the table lacks is refused rather
  // than left with its plural forms unchecked.
  it("refuses a language with no row of plural forms", () => {
    const { problems } = compileCatalogs({ en: english, sv: english });
    expect(problems).toEqual([
      expect.stringContaining("generate-messages.ts: PLURAL_FORMS has no row for sv"),
    ]);
  });

  it("refuses a hand-written pseudo-language and a placeholder that is not one", () => {
    const { problems } = compileCatalogs({
      en: JSON.stringify({ ...catalog, fileAdd: "Add {file name}" }),
      "en-XA": english,
    });
    expect(problems).toEqual([
      expect.stringContaining("en/file.json: fileAdd: {file name} is not a placeholder"),
      expect.stringContaining("messages/en-XA: en-XA is compiled from English; remove the folder"),
    ]);
  });
});

// INF-4066's direction 1, which the captain started: messages kept in name
// order, one file per area, so two changes adding different messages merge
// without a clash (tests/catalog-merges.test.ts merges two). The check
// refuses any other layout, so every change keeps the order a merge needs.
describe("the catalogs' layout", () => {
  const files = { en: catalogLayout(catalog) };

  it("holds the project's own catalogs and glossaries as the compiler lays them out", () => {
    const real = Object.fromEntries(
      Object.entries(readCatalogs()).map(([tag, text]) => [tag, catalogLayout(JSON.parse(text))]),
    );
    expect(layoutProblems(real)).toEqual([]);
    expect(glossaryProblems(readGlossaries())).toEqual([]);
  });

  // An em space looks like an ordinary one in an editor, so a
  // translator sees the space between two facts as its escape.
  it("writes the space between two facts as an escape, in a catalog and in Android's strings", () => {
    const laid = Object.values(catalogLayout(catalog)).join("");
    expect(laid).toContain('"phoneAskedLabel": "{name}\\u2003{when}"');
    expect(laid).not.toContain("\u2003");
    const { phone } = compileCatalogs({ en: english });
    const android = phone["android/app/src/main/res/values/strings.xml"];
    expect(android).toContain('<string name="phoneAskedLabel">%1$s\\u2003%2$s</string>');
    expect(android).not.toContain("\u2003");
  });

  it("refuses an area file out of name order, a message in another area's file and a file from before the move", () => {
    const { fileAdd, fileCancel, ...rest } = JSON.parse(files.en.file ?? "{}") as Record<
      string,
      unknown
    >;
    const reordered = `${JSON.stringify({ fileCancel, fileAdd, ...rest }, null, 2)}\n`;
    const crowded = `${JSON.stringify({ ...JSON.parse(files.en.composer ?? "{}"), fileAdd }, null, 2)}\n`;
    expect(
      layoutProblems({ en: { ...files.en, file: reordered, composer: crowded } }, [
        `${CATALOG_DIR}/de.json`,
      ]),
    ).toEqual([
      `${CATALOG_DIR}/de.json: each language's catalog is a folder of area files now; run node scripts/move-catalogs.ts`,
      `${CATALOG_DIR}/en/file.json: fileAdd is in another file too; keep it once, in ${CATALOG_DIR}/en/file.json`,
      `${CATALOG_DIR}/en/composer.json: fileAdd belongs in ${CATALOG_DIR}/en/file.json; run node scripts/generate-messages.ts`,
      `${CATALOG_DIR}/en/file.json: keep its messages in name order, as the compiler writes them; run node scripts/generate-messages.ts`,
    ]);
  });

  it("refuses a glossary whose terms are out of name order, and puts them in order", () => {
    const [path, text] = Object.entries(readGlossaries())[0] ?? ["", ""];
    // The Terms rows: every table line after the header and its separator.
    const lines = text.split("\n");
    const rows = lines
      .slice(lines.findIndex((line) => line.startsWith("| ---")) + 1)
      .filter((line) => line.startsWith("|"));
    const appended = `${text.replace(`${rows[0]}\n`, "")}`.replace(
      `${rows.at(-1)}\n`,
      `${rows.at(-1)}\n${rows[0]}\n`,
    );
    expect(glossaryProblems({ [path]: appended })).toEqual([
      `${path}: keep the Terms rows in name order by their English term; run node scripts/generate-messages.ts`,
    ]);
    expect(sortedGlossary(appended)).toBe(text);
  });
});

// This task's ask: the app's own panels show their words in the chosen
// language. A panel's frame cannot import the shared catalog, so its words
// are compiled into its own folder and follow the frame's `<html lang>`.
describe("an app panel's own messages", () => {
  afterEach(() => vi.unstubAllGlobals());

  const japanese = JSON.parse(readCatalogs().ja ?? "{}") as Record<string, unknown>;

  it("speak the language the panel's frame opened in", () => {
    vi.stubGlobal("document", { documentElement: { lang: "ja" } });
    expect(knowledgeWords.knowledgePanelTabConcepts()).toBe(japanese.knowledgePanelTabConcepts);
  });

  it("speak English in a frame that names no language", () => {
    vi.stubGlobal("document", { documentElement: { lang: "" } });
    expect(knowledgeWords.knowledgePanelTabConcepts()).toBe(catalog.knowledgePanelTabConcepts);
  });
});

// The approved plan for the phone's languages (INF-3675, piece 2): the phone's
// own words and its three permission prompts move into the catalog. The
// phone's own words compile into the phone alone, and iOS reads the prompts
// in the phone's language from InfoPlist.strings.
describe("the phone's own messages", () => {
  const infoPlist = readFileSync(PHONE_INFO_PLIST, "utf8");

  it("compile into the phone's typed messages and stay out of the desktop's file", () => {
    const { output, phone } = compileCatalogs({ en: english }, infoPlist);
    expect(phone[PHONE_MESSAGES_PATH]).toContain("func `phoneCommonCancel`()");
    expect(output).not.toContain("phoneCommonCancel");
  });

  // The approved plan for opening the first mate in a browser, part 4: a phone's browser shows the
  // iPhone app's screens, in every language.
  it("compile for the window too when its phone layout draws them, in every language", () => {
    const { output, translations } = compileCatalogs(readCatalogs(), infoPlist);
    expect(output).toContain("export function phoneActivityEmpty(): string");
    const without = Object.entries(translations)
      .filter(([, words]) => !words.includes("  phoneActivityEmpty: `"))
      .map(([tag]) => tag);
    expect(Object.keys(translations)).toContain("ja");
    expect(without).toEqual([]);
  });

  it("word each permission prompt in InfoPlist.strings, and refuse an Info.plist that drifted from the catalog", () => {
    const catalogs = readCatalogs();
    const { phone, problems } = compileCatalogs(catalogs, infoPlist, undefined, forkOnly.entries);
    expect(problems).toEqual([]);
    expect(phone["ios/Infinitary/InfinitaryApp/en.lproj/InfoPlist.strings"]).toContain(
      `"NSCameraUsageDescription" = ${JSON.stringify(catalog.phonePromptCamera)};`,
    );
    const drifted = infoPlist.replace(
      String(catalog.phonePromptFaceId),
      "Infinitary uses Face ID.",
    );
    expect(compileCatalogs(catalogs, drifted, undefined, forkOnly.entries).problems).toEqual([
      expect.stringContaining("NSFaceIDUsageDescription must read as"),
    ]);
  });

  // INF-3675 piece 4: the phone ships every catalog language, and iOS offers a
  // language on the app's page in its Settings only when Info.plist lists it.
  it("write every catalog language's string files, and refuse an Info.plist that leaves one out", () => {
    const catalogs = readCatalogs();
    const { phone } = compileCatalogs(catalogs, infoPlist);
    for (const tag of Object.keys(catalogs)) {
      expect(phone[`ios/Infinitary/InfinitaryApp/${tag}.lproj/InfoPlist.strings`]).toBeDefined();
    }
    const missing = infoPlist.replace("<string>ja</string>", "");
    expect(compileCatalogs(catalogs, missing, undefined, forkOnly.entries).problems).toEqual([
      expect.stringContaining("CFBundleLocalizations must list"),
    ]);
  });
});

// The captain's words for the fork: "for our fork's features - we do not care
// about other languages other than english, impl a pass for them". A message
// only the fork has may be missing from any translation, which then shows its
// English, and every other message keeps the rule that each language has it.
describe("the fork's English-only messages", () => {
  // A plain message upstream has too, named here as only the fork's, so the
  // cases hold whatever the real list names.
  const listedHere = "fileDropHere";
  const listed = new Set([...forkOnly.entries, listedHere]);

  it("lets a translation leave out every listed message, and still refuses one it does not list", () => {
    const withoutForkWords = german((messages) => {
      for (const id of listed) delete messages[id];
    });
    expect(
      compileCatalogs({ en: english, de: withoutForkWords }, undefined, undefined, listed).problems,
    ).toEqual([]);
    const withoutFileAdd = german((messages) => {
      for (const id of listed) delete messages[id];
      delete messages.fileAdd;
    });
    expect(
      compileCatalogs({ en: english, de: withoutFileAdd }, undefined, undefined, listed).problems,
    ).toEqual([
      expect.stringContaining(
        `de/file.json: fileAdd is missing; translate it in the change that wrote the English, or name it in ${ENGLISH_ONLY_MESSAGES}`,
      ),
    ]);
  });

  it("refuses a listed message the English catalog no longer has", () => {
    const { problems } = compileCatalogs(
      { en: english },
      undefined,
      undefined,
      new Set([...listed, "forkWordsRemoved"]),
    );
    expect(problems).toEqual([
      `${ENGLISH_ONLY_MESSAGES}: forkWordsRemoved is not in the English catalog; remove it`,
    ]);
  });

  it("writes the English catalog's wording of a message into the Kit's English string file", () => {
    const { phone } = compileCatalogs(readCatalogs(), readFileSync(PHONE_INFO_PLIST, "utf8"));
    const strings =
      phone["ios/Infinitary/InfinitaryKit/Sources/InfinitaryKit/Resources/en.lproj/Localizable.strings"] ?? "";
    expect(strings).toContain(`"accountsAntigravityEnded" = "${catalog.accountsAntigravityEnded}";`);
  });

  it("words a listed message a translation leaves out in English in both phones' string files", () => {
    const { phone } = compileCatalogs(
      { en: english, de: german((messages) => delete messages[listedHere]) },
      undefined,
      undefined,
      listed,
    );
    const line = (file: string, id: string) =>
      (phone[file] ?? "").split("\n").find((text) => text.includes(id));
    const ios = (tag: string) =>
      `ios/Infinitary/InfinitaryKit/Sources/InfinitaryKit/Resources/${tag}.lproj/Localizable.strings`;
    expect(line(ios("de"), '"fileDropHere" = ')).toBe('"fileDropHere" = "Drop files to add them";');
    expect(line(ios("de"), '"fileAdd" = ')).toBe('"fileAdd" = "Dateien hinzufügen";');
    const android = (dir: string) => `android/app/src/main/res/${dir}/strings.xml`;
    expect(line(android("values-de"), '<string name="fileDropHere">')).toBe(
      '    <string name="fileDropHere">Drop files to add them</string>',
    );
    expect(line(android("values-de"), '<string name="fileAdd">')).toBe(
      '    <string name="fileAdd">Dateien hinzufügen</string>',
    );
  });
});
