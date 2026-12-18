/**
 * Writes the fork's English-only lists (scripts/english-only.ts) from the
 * working tree and an upstream commit: each message id the working tree's
 * English catalog has and upstream's lacks; each English docs page upstream
 * lacks; and, on a page both have, each section whose heading upstream's page
 * lacks, less one under a section already named. The fork's upstream merge
 * runs it with the merge's upstream side before its generators
 * (.capabilities/merge/README.md), so an entry upstream gained drops off.
 *
 *   node scripts/refresh-english-only.ts [<upstream commit>]   upstream/main when none is named
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { SOURCE_LANGUAGE, segmentOf } from "../docs-site/languages.ts";
import { GENERATED_PAGES, headingsOf, isWhatsNew } from "./docs-site-languages.ts";
import { ENGLISH_ONLY_DOCS, ENGLISH_ONLY_MESSAGES, englishOnlyText } from "./english-only.ts";
import { CATALOG_DIR } from "./generate-messages.ts";

const DOCS_DIR = "docs-site/src/content/docs";

/** One version of the project's files: the paths of the files under a folder, and a file's text. */
export type Tree = { paths(dir: string): string[]; read(path: string): string };

export function diskTree(root: string): Tree {
  return {
    paths: (dir) =>
      readdirSync(join(root, dir), { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => relative(root, join(entry.parentPath, entry.name)).split(sep).join("/")),
    read: (path) => readFileSync(join(root, path), "utf8"),
  };
}

export function gitTree(root: string, ref: string): Tree {
  const git = (args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  return {
    paths: (dir) => git(["ls-tree", "-r", "-z", "--name-only", ref, "--", `${dir}/`]).split("\0").filter(Boolean),
    read: (path) => git(["cat-file", "blob", `${ref}:${path}`]),
  };
}

function englishIds(tree: Tree): Set<string> {
  const files = tree.paths(`${CATALOG_DIR}/${SOURCE_LANGUAGE}`).filter((path) => path.endsWith(".json"));
  return new Set(files.flatMap((path) => Object.keys(JSON.parse(tree.read(path)) as Record<string, unknown>)));
}

/** The English docs pages by their path in the docs folder, each other language's folder left out. */
function englishPages(tree: Tree): Map<string, string> {
  const languages = new Set(
    tree
      .paths(CATALOG_DIR)
      .map((path) => path.slice(CATALOG_DIR.length + 1).split("/")[0] ?? "")
      .filter((tag) => tag !== SOURCE_LANGUAGE)
      .map(segmentOf),
  );
  const names = tree
    .paths(DOCS_DIR)
    .map((path) => path.slice(DOCS_DIR.length + 1))
    .filter((name) => /\.mdx?$/.test(name) && !languages.has(name.split("/")[0] ?? ""));
  return new Map(names.map((name) => [name, tree.read(`${DOCS_DIR}/${name}`)]));
}

/** What the fork's English has and upstream's lacks: message ids, and docs pages and sections. */
export function englishOnlyLists(fork: Tree, upstream: Tree): { messages: string[]; docs: string[] } {
  const theirIds = englishIds(upstream);
  const messages = [...englishIds(fork)].filter((id) => !theirIds.has(id));
  const theirPages = englishPages(upstream);
  const docs: string[] = [];
  for (const [name, text] of englishPages(fork)) {
    // Keyboard is written in every language from the catalog, and What's new stays English everywhere.
    if (GENERATED_PAGES.has(name) || isWhatsNew(name)) continue;
    const theirs = theirPages.get(name);
    if (theirs === undefined) {
      docs.push(name);
      continue;
    }
    const known = new Set(headingsOf(theirs).map((heading) => heading.id));
    // The level of the section named last while its deeper headings follow, which it already takes; 0 outside one.
    let under = 0;
    for (const heading of headingsOf(text)) {
      if (under !== 0 && heading.level > under) continue;
      under = 0;
      if (known.has(heading.id)) continue;
      docs.push(`${name}#${heading.id}`);
      under = heading.level;
    }
  }
  return { messages, docs };
}

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const ref = process.argv[2] ?? "upstream/main";
  try {
    execFileSync("git", ["rev-parse", "--verify", "-q", `${ref}^{commit}`], { cwd: ROOT, stdio: "ignore" });
  } catch {
    console.error(`${ref} is not a commit here: fetch upstream, or name the upstream commit to compare with`);
    process.exit(1);
  }
  const { messages, docs } = englishOnlyLists(diskTree(ROOT), gitTree(ROOT, ref));
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(ROOT, path)), { recursive: true });
    writeFileSync(join(ROOT, path), text);
  };
  const rewritten = `Rewritten from upstream at each merge by node scripts/refresh-english-only.ts (docs/i18n.md, "Translating").`;
  write(
    ENGLISH_ONLY_MESSAGES,
    englishOnlyText(
      [
        "Message ids only this fork has: a catalog language may leave one out, and then shows its English.",
        rewritten,
        "A change that adds a message only this fork has adds its id here.",
      ],
      messages,
    ),
  );
  write(
    ENGLISH_ONLY_DOCS,
    englishOnlyText(
      [
        "Docs site pages, and sections as page#heading-id, only this fork has: a shipped language may leave one out.",
        rewritten,
        "A change that adds a page or section only this fork has adds it here.",
      ],
      docs,
    ),
  );
  console.log(`${messages.length} message ids in ${ENGLISH_ONLY_MESSAGES}, ${docs.length} pages and sections in ${ENGLISH_ONLY_DOCS}`);
}
