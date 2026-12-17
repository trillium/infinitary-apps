import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { withoutSections } from "../scripts/docs-site-languages.ts";
import {
  ENGLISH_ONLY_MESSAGES,
  englishOnlyText,
  parseEnglishOnly,
} from "../scripts/english-only.ts";
import { CATALOG_DIR } from "../scripts/generate-messages.ts";
import { diskTree, englishOnlyLists, type Tree } from "../scripts/refresh-english-only.ts";

/**
 * The fork's English-only lists (scripts/english-only.ts). The captain's words:
 * "for our fork's features - we do not care about other languages other than
 * english, impl a pass for them"; the lists name what only the fork has, are
 * rewritten at each upstream merge, and lose an entry once upstream gains it.
 */

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const DOCS = "docs-site/src/content/docs";

describe("an English-only list's file", () => {
  it("reads one entry a line, leaving out blank lines and comments", () => {
    const text = englishOnlyText(
      ["Only this fork has these."],
      ["settings.md#web-view", "cards-and-decisions.md"],
    );
    expect(text).toBe(
      "# Only this fork has these.\ncards-and-decisions.md\nsettings.md#web-view\n",
    );
    const list = parseEnglishOnly(ENGLISH_ONLY_MESSAGES, `${text}\n`);
    expect([...list.entries]).toEqual(["cards-and-decisions.md", "settings.md#web-view"]);
    expect(list.problems).toEqual([]);
  });

  it("refuses entries out of name order, or one named twice", () => {
    for (const text of ["settingsWebView\ncardsSnooze\n", "cardsSnooze\ncardsSnooze\n"]) {
      expect(parseEnglishOnly(ENGLISH_ONLY_MESSAGES, text).problems).toEqual([
        `${ENGLISH_ONLY_MESSAGES}: keep one entry a line, each once and in name order`,
      ]);
    }
  });
});

describe("the lists' refresh", () => {
  const fork = diskTree(ROOT);

  /** The project's own files as an upstream would have them without the named message, pages and sections. */
  function upstreamWithout(lacks: {
    message: string;
    pages: string[];
    sections: Record<string, string[]>;
  }): Tree {
    return {
      paths: (dir) =>
        fork.paths(dir).filter((path) => !lacks.pages.some((page) => path === `${DOCS}/${page}`)),
      read: (path) => {
        const text = fork.read(path);
        if (path.startsWith(`${CATALOG_DIR}/en/`)) {
          const { [lacks.message]: _, ...rest } = JSON.parse(text) as Record<string, unknown>;
          return JSON.stringify(rest);
        }
        const page = path.slice(DOCS.length + 1);
        return withoutSections(text, new Set(lacks.sections[page] ?? []));
      },
    };
  }

  it("names each message, page and section the fork's English has and upstream's lacks, a section's deeper headings within it", () => {
    const upstream = upstreamWithout({
      message: "fileAdd",
      pages: ["glossary.md", "keyboard.mdx"],
      sections: {
        "integrations.md": ["mcp-servers"],
        "subscriptions-and-quota.md": ["saved-codex-resets"],
      },
    });
    const lists = englishOnlyLists(fork, upstream);
    expect(lists.messages).toEqual(["fileAdd"]);
    // Keyboard is written in every language from the catalog, so it is never one to leave out.
    expect(lists.docs.sort()).toEqual([
      "glossary.md",
      "integrations.md#mcp-servers",
      "subscriptions-and-quota.md#saved-codex-resets",
    ]);
  });

  it("names nothing once upstream has everything the fork has", () => {
    expect(englishOnlyLists(fork, diskTree(ROOT))).toEqual({ messages: [], docs: [] });
  });
});
