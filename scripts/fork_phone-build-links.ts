import { type ContractDependency, moduleImports } from "./module-imports.ts";

/** One of the phone's scripts, built and never committed, and the test that runs it as the app does. */
const builtFrom = (generator: string, entry: string, reader: string): ContractDependency => ({
  owns: (path, root) => path === generator || path === entry || moduleImports(root, entry).has(path),
  readers: [reader],
});

/** The fork's rows beside `PHONE_BUILD_LINKS`: the hats script, and what the fork adds to the Settings script. */
export const FORK_PHONE_BUILD_LINKS: readonly ContractDependency[] = [
  builtFrom("scripts/generate-phone-hats.ts", "ios/Infinitary/HatsRuntime/hatsEngine.ts", "tests/phone-hats-engine.test.ts"),
  builtFrom("scripts/generate-phone-settings.ts", "ios/Infinitary/SettingsRuntime/settingsWords.ts", "tests/phone-settings-pages.test.ts"),
];
