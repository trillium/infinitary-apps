import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { hostEnv } from "@core/hostEnv";
import { expect, it } from "vitest";
import { COMPILED_PATH, compileCatalogs } from "../scripts/generate-messages.ts";
import { scratchDir } from "./helpers/scratchDirs";

const root = resolve(__dirname, "..");

// The checker refuses to write out an inferred type past about a million characters (TS7056),
// which the fork's words on top of upstream's reach. Few messages with long names pass that
// length in a fraction of the real catalog's time.
const long = Object.fromEntries(
  Array.from({ length: 3000 }, (_, at) => [`word${String(at).padStart(196, "0")}`, "Words"]),
);

it("typechecks a table of messages past the length of a type the checker infers", () => {
  const cwd = scratchDir("infinitary-message-table-");
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), text);
  };
  const { output, translations } = compileCatalogs({ en: JSON.stringify(long) });
  write("messages.generated.ts", output);
  for (const [tag, text] of Object.entries(translations))
    write(`translations/${tag}.generated.ts`, text);
  for (const name of ["current.ts", "format.ts", "languages.ts", "translations.ts"])
    copyFileSync(join(root, dirname(COMPILED_PATH), name), join(cwd, name));
  // The control: the same members under an inferred type, so a checker that no longer
  // refuses this length fails the test instead of passing it for nothing.
  write(
    "inferred.ts",
    'import { MESSAGES } from "./messages.generated.ts";\nexport const INFERRED = { ...MESSAGES };\n',
  );
  write(
    "tsconfig.json",
    JSON.stringify({ files: [], references: [{ path: "./tsconfig.words.json" }] }),
  );
  write(
    "tsconfig.words.json",
    JSON.stringify({
      compilerOptions: {
        // A composite project writes declarations, which is where an inferred type is written out.
        composite: true,
        noEmit: true,
        strict: true,
        target: "ES2023",
        lib: ["ES2023", "DOM"],
        module: "ESNext",
        moduleResolution: "Bundler",
        allowImportingTsExtensions: true,
        types: [],
      },
      include: ["**/*.ts"],
    }),
  );
  const { stdout, stderr } = spawnSync(
    process.execPath,
    [join(root, "scripts/typecheck.ts"), "--pretty", "false"],
    { cwd, env: hostEnv({ TSRS_BINARY: undefined }), encoding: "utf8" },
  );
  const errors = [...(stdout + stderr).matchAll(/^(.+)\(\d+,\d+\): error (TS\d+)/gm)];
  expect(errors.map(([, file, code]) => `${file} ${code}`)).toEqual(["inferred.ts TS7056"]);
}, 60_000);
