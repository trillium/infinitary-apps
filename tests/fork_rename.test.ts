import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  FIRST_RENAMES,
  forkName,
  forkPath,
  forkRename,
  RENAME_LISTS,
} from "../scripts/fork_rename.ts";
import { scratchDir } from "./helpers/scratchDirs.ts";

/**
 * The fork's rename tool (scripts/fork_rename.ts). The captain's words: "I think
 * that we should make a code change to all of our fork additions that we should
 * name them explicitly with the fork prefix". Each case builds a small git
 * repository laid out like the fork and reads what the tool leaves in it.
 */
const SCRIPT = fileURLToPath(new URL("../scripts/fork_rename.ts", import.meta.url));
const IDENTITY = {
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.com",
};

const git = (root: string, ...args: string[]) =>
  execFileSync("git", args, {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, ...IDENTITY },
  }).trim();

function write(root: string, path: string, text: string) {
  mkdirSync(join(root, dirname(path)), { recursive: true });
  writeFileSync(join(root, path), text);
}
const read = (root: string, path: string) => readFileSync(join(root, path), "utf8");

/** A repository whose first commit is upstream's copy and whose second is the fork's. */
function forkRepo(): string {
  const root = scratchDir("fork-rename-");
  git(root, "init", "-q", "-b", "main");
  write(root, "src/core/shared.ts", 'import { a } from "./other";\nexport const shared = a;\n');
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "upstream");
  const upstream = git(root, "rev-parse", "HEAD");
  write(root, ".capabilities/upstream-sync.md", `Upstream commit: \`${upstream}\`\n`);
  write(root, "src/core/gadgetTools.ts", "export const tools = 1;\n");
  write(
    root,
    "src/core/gadgetTools.test.ts",
    'import { tools } from "./gadgetTools";\nvi.mock("./gadgetTools");\n',
  );
  write(
    root,
    "src/core/shared.ts",
    'import { a } from "./other";\nimport { tools } from "./gadgetTools";\nexport const shared = a + tools;\n',
  );
  write(root, "src/core/other.ts", "export const a = 1;\n");
  write(
    root,
    "src/main/uses.ts",
    'import { tools } from "@core/gadgetTools";\nexport { tools };\n',
  );
  write(root, "scripts/fork-gadget.mjs", "export const release = 1;\n");
  write(
    root,
    "scripts/run.mjs",
    'import { release } from "./fork-gadget.mjs";\nconsole.log(release);\n',
  );
  write(
    root,
    "docs/tools.md",
    "See `src/core/gadgetTools.ts`, and fork-gadget.mjs beside scripts/run.mjs.\n",
  );
  write(
    root,
    "tests/pattern.test.ts",
    "const re = /src\\/core\\/gadgetTools\\.ts/;\nconst bare = /fork-gadget\\.mjs$/;\n",
  );
  write(root, "scripts/gadget-run.mjs", "export const run = 1;\n");
  write(root, "src/other/gadget-run.mjs", "export const run = 2;\n");
  write(
    root,
    "scripts/notes.md",
    "Start with gadget-run.mjs, then see /home/x/checkout/scripts/fork-gadget.mjs.\n",
  );
  write(root, "src/other/notes.md", "Start with gadget-run.mjs.\n");
  write(root, "release-notes/changes/note.json", '{"path":"src/core/gadgetTools.ts"}\n');
  write(root, "android/app/Notes.kt", "// src/core/gadgetTools.ts\n");
  write(root, "src/shared/Gen.generated.ts", "// src/core/gadgetTools.ts\n");
  write(root, "vendor/engine/a.ts", "export const a = 1;\n");
  write(root, "vendor/engine/b.ts", 'import { a } from "./a";\nexport const b = a;\n');
  write(
    root,
    "src/core/usesEngine.ts",
    'import { b } from "../../vendor/engine/b";\nexport const x = b;\n',
  );
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "fork");
  return root;
}

describe("the names a fork file takes", () => {
  it("puts fork_ before a name and swaps a separate fork word for it", () => {
    expect(forkName("gadgetTools.ts")).toBe("fork_gadgetTools.ts");
    expect(forkName("fork-gadget.mjs")).toBe("fork_gadget.mjs");
    expect(forkName("fork.config.ts")).toBe("fork_config.ts");
    expect(forkName("gadget-fork.ts")).toBe("fork_gadget.ts");
    expect(forkName("builder.fork.yml")).toBe("fork_builder.yml");
    expect(forkName("gadget-fork-mac.mjs")).toBe("fork_gadget-mac.mjs");
    expect(forkName("forklift.ts")).toBe("fork_forklift.ts");
    expect(forkName("fork_done.ts")).toBe("fork_done.ts");
    expect(forkPath("src/core/gadgetTools.ts")).toBe("src/core/fork_gadgetTools.ts");
    expect(forkPath("vendor/engine/")).toBe("vendor/fork_engine/");
  });
});

describe("renaming files and a folder", () => {
  it("moves them and rewrites each way they are named, leaving records alone", () => {
    const root = forkRepo();
    const said = forkRename({
      root,
      paths: [
        "src/core/gadgetTools.ts",
        "src/core/gadgetTools.test.ts",
        "scripts/fork-gadget.mjs",
        "scripts/gadget-run.mjs",
        "vendor/engine/",
      ],
      fix: false,
    });
    expect(said).toContain("moved 6 files (1 folders)");
    expect(existsSync(join(root, "src/core/fork_gadgetTools.ts"))).toBe(true);
    expect(existsSync(join(root, "src/core/gadgetTools.ts"))).toBe(false);
    expect(existsSync(join(root, "scripts/fork_gadget.mjs"))).toBe(true);
    expect(existsSync(join(root, "vendor/fork_engine/a.ts"))).toBe(true);
    expect(read(root, "src/core/fork_gadgetTools.test.ts")).toBe(
      'import { tools } from "./fork_gadgetTools";\nvi.mock("./fork_gadgetTools");\n',
    );
    expect(read(root, "src/main/uses.ts")).toContain('"@core/fork_gadgetTools"');
    expect(read(root, "scripts/run.mjs")).toContain('"./fork_gadget.mjs"');
    expect(read(root, "src/core/usesEngine.ts")).toContain('"../../vendor/fork_engine/b"');
    expect(read(root, "vendor/fork_engine/b.ts")).toContain('"./a"');
    expect(read(root, "docs/tools.md")).toBe(
      "See `src/core/fork_gadgetTools.ts`, and fork_gadget.mjs beside scripts/run.mjs.\n",
    );
    expect(read(root, "tests/pattern.test.ts")).toContain("src\\/core\\/fork_gadgetTools\\.ts");
    expect(read(root, "tests/pattern.test.ts")).toContain("/fork_gadget\\.mjs$/");
    expect(read(root, "scripts/notes.md")).toBe(
      "Start with fork_gadget-run.mjs, then see /home/x/checkout/scripts/fork_gadget.mjs.\n",
    );
    expect(read(root, "src/other/notes.md")).toBe("Start with gadget-run.mjs.\n");
    expect(read(root, "release-notes/changes/note.json")).toContain("src/core/gadgetTools.ts");
    expect(read(root, "android/app/Notes.kt")).toContain("src/core/gadgetTools.ts");
    expect(read(root, "src/shared/Gen.generated.ts")).toContain("src/core/gadgetTools.ts");
  });

  it("leaves a line upstream's own copy of the file has", () => {
    const root = forkRepo();
    forkRename({ root, paths: ["src/core/other.ts"], fix: false });
    expect(read(root, "src/core/shared.ts")).toContain('import { a } from "./other";');
    expect(existsSync(join(root, "src/core/fork_other.ts"))).toBe(true);
  });

  it("writes each move to the branch's own list and records a folder as one line", () => {
    const root = forkRepo();
    git(root, "checkout", "-q", "-b", "inf/rename-two");
    forkRename({ root, paths: ["scripts/fork-gadget.mjs", "vendor/engine/"], fix: false });
    forkRename({ root, paths: ["src/core/gadgetTools.ts"], fix: false });
    expect(read(root, `${RENAME_LISTS}/inf-rename-two.txt`)).toBe(
      "vendor/engine/\tvendor/fork_engine/\n" +
        "scripts/fork-gadget.mjs\tscripts/fork_gadget.mjs\n" +
        "src/core/gadgetTools.ts\tsrc/core/fork_gadgetTools.ts\n",
    );
  });

  it("refuses to move an Android file, a record or a generated file", () => {
    const root = forkRepo();
    const said = forkRename({
      root,
      paths: [
        "android/app/Notes.kt",
        "release-notes/changes/note.json",
        "src/shared/Gen.generated.ts",
      ],
      fix: false,
    });
    expect(said).toBe("no file to move");
    expect(existsSync(join(root, "android/app/Notes.kt"))).toBe(true);
  });

  it("rewrites an extensionless text file and leaves a binary file alone", () => {
    const root = forkRepo();
    write(root, "NOTICE", "Derived from src/core/gadgetTools.ts\n");
    writeFileSync(
      join(root, "blob.dat"),
      Buffer.from([0, 1, 2, ...Buffer.from("src/core/gadgetTools.ts")]),
    );
    git(root, "add", "-A");
    forkRename({ root, paths: ["src/core/gadgetTools.ts"], fix: false });
    expect(read(root, "NOTICE")).toBe("Derived from src/core/fork_gadgetTools.ts\n");
    expect(readFileSync(join(root, "blob.dat")).includes("fork_")).toBe(false);
  });

  it("names a path nothing tracked matches, and moves a file not yet staged", () => {
    const root = forkRepo();
    write(root, "src/core/fresh.ts", "export const fresh = 1;\n");
    const said = forkRename({ root, paths: ["src/core/fresh.ts", "src/core/gone.ts"], fix: false });
    expect(said).toContain("moved 1 files");
    expect(said).toContain("not found: src/core/gone.ts");
    expect(existsSync(join(root, "src/core/fork_fresh.ts"))).toBe(true);
    expect(forkRename({ root, paths: ["src/core/gone.ts"], fix: false })).toBe(
      "no file to move; not found: src/core/gone.ts",
    );
  });

  it("stops, naming the commit, when upstream's tree cannot be read", () => {
    const root = forkRepo();
    write(root, ".capabilities/upstream-sync.md", `Upstream commit: \`${"a".repeat(40)}\`\n`);
    expect(() => forkRename({ root, paths: ["src/core/gadgetTools.ts"], fix: false })).toThrow(
      `upstream commit ${"a".repeat(40)} is not in this clone`,
    );
    expect(existsSync(join(root, "src/core/gadgetTools.ts"))).toBe(true);
  });

  it("runs from the command line with a list file", () => {
    const root = forkRepo();
    write(root, "list.txt", "# part\nsrc/core/gadgetTools.ts\n");
    const out = execFileSync("node", [SCRIPT, "--list", "list.txt", "--no-fix"], {
      cwd: root,
      encoding: "utf8",
    });
    expect(out).toContain("moved 1 files");
    expect(existsSync(join(root, "src/core/fork_gadgetTools.ts"))).toBe(true);
  });
});

describe("repairing a branch that still names an old file", () => {
  it("rewrites a leftover old import from the map, and a second run changes nothing", () => {
    const root = forkRepo();
    forkRename({ root, paths: ["src/core/gadgetTools.ts"], fix: false });
    git(root, "add", "-A");
    git(root, "commit", "-q", "-m", "rename");
    write(
      root,
      "src/main/late.ts",
      'import { tools } from "../core/gadgetTools";\nimport { a } from "../core/other";\nexport { tools, a };\n',
    );
    git(root, "add", "-A");
    const first = forkRename({ root, paths: [], repair: true, fix: false });
    expect(first).toContain("rewrote 1 files");
    expect(read(root, "src/main/late.ts")).toBe(
      'import { tools } from "../core/fork_gadgetTools";\nimport { a } from "../core/other";\nexport { tools, a };\n',
    );
    expect(forkRename({ root, paths: [], repair: true, fix: false })).toContain("rewrote 0 files");
  });
});

// FORK-2203: the renames of every change sat at the end of one list, so any two
// changes that renamed a file clashed there, and each landing sent the others
// back to a rebase.
describe("two changes that each rename", () => {
  const FIRST = "scripts/fork-gadget.mjs\tscripts/fork_gadget.mjs\n";

  /** The fork with a rename in its first, shared list. */
  function withFirstList(): string {
    const root = forkRepo();
    git(root, "mv", "scripts/fork-gadget.mjs", "scripts/fork_gadget.mjs");
    write(root, FIRST_RENAMES, FIRST);
    git(root, "add", "-A");
    git(root, "commit", "-q", "-m", "first renames");
    return root;
  }

  /** A branch off main that adds a file and renames it. */
  function change(root: string, name: string) {
    git(root, "checkout", "-q", "-b", `inf/${name}`, "main");
    write(root, `src/core/${name}.ts`, `export const ${name} = 1;\n`);
    forkRename({ root, paths: [`src/core/${name}.ts`], fix: false });
    git(root, "add", "-A");
    git(root, "commit", "-q", "-m", name);
  }

  it("combine with no clash, and a repair reads every list and leaves them as written", () => {
    const root = withFirstList();
    change(root, "lamp");
    change(root, "buoy");
    git(root, "merge", "-q", "--no-edit", "inf/lamp");
    write(
      root,
      "docs/late.md",
      "See src/core/lamp.ts, src/core/buoy.ts and scripts/fork-gadget.mjs.\n",
    );
    git(root, "add", "-A");
    forkRename({ root, paths: [], repair: true, fix: false });
    expect(read(root, "docs/late.md")).toBe(
      "See src/core/fork_lamp.ts, src/core/fork_buoy.ts and scripts/fork_gadget.mjs.\n",
    );
    expect(read(root, FIRST_RENAMES)).toBe(FIRST);
    expect(
      readdirSync(join(root, RENAME_LISTS)).map((name) => read(root, `${RENAME_LISTS}/${name}`)),
    ).toEqual([
      "src/core/buoy.ts\tsrc/core/fork_buoy.ts\n",
      "src/core/lamp.ts\tsrc/core/fork_lamp.ts\n",
    ]);
  });

  it("repair a path in a folder inside a folder, though the outer folder's list reads first", () => {
    const root = withFirstList();
    write(root, "vendor/engine/parts/c.ts", "export const c = 1;\n");
    git(root, "add", "-A");
    git(root, "commit", "-q", "-m", "parts");
    for (const [branch, folder] of [
      ["inf/b-inner", "vendor/engine/parts/"],
      ["inf/a-outer", "vendor/engine/"],
    ] as const) {
      git(root, "checkout", "-q", "-b", branch);
      forkRename({ root, paths: [folder], fix: false });
      git(root, "add", "-A");
      git(root, "commit", "-q", "-m", branch);
    }
    write(root, "docs/late.md", "See vendor/engine/parts/c.ts.\n");
    git(root, "add", "-A");
    // Each run follows one rename, and this path was renamed twice.
    for (const _ of ["inner", "outer"]) forkRename({ root, paths: [], repair: true, fix: false });
    expect(read(root, "docs/late.md")).toBe("See vendor/fork_engine/fork_parts/c.ts.\n");
  });
});
