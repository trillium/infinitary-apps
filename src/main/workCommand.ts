/**
 * Whether the app was started to run work for another computer's Firstmate
 * (docs/helper.md): `<app> work <command> ...`, and the words after `work`
 * when it was. `defaultApp` is Electron's `process.defaultApp`: an
 * unpackaged run is `electron <entry> work ...`, a packaged one
 * `<executable> work ...`. Chromium's own switches may stand before
 * `work`: an AppImage's runtime adds `--no-sandbox` where it cannot make the
 * sandbox, and Linux starts the work mode on Chromium's windowless platform
 * (`--ozone-platform=headless`). Any other start is the app itself.
 */
export function workCommand(argv: readonly string[], defaultApp: boolean): string[] | null {
  const words = commandWords(argv, defaultApp);
  return words?.[0] === "work" ? words.slice(1) : null;
}

/**
 * The words the app was started with, past the executable, the entry of an
 * unpackaged run and Chromium's own switches before them; null with none.
 * The work mode reads `work ...` from them, and the command that starts the
 * app with no window `run ...` (./runCommand.ts).
 */
export function commandWords(argv: readonly string[], defaultApp: boolean): string[] | null {
  let index = 1;
  const switches = () => {
    while (argv[index]?.startsWith("--")) index += 1;
  };
  switches();
  if (defaultApp) {
    index += 1;
    switches();
  }
  return index < argv.length ? argv.slice(index) : null;
}

/**
 * The word after `work` that starts one of a run's helpers as the app's own
 * program, `<app> work child <entry>` (./host/helperProcess.ts, ./workChild.ts).
 * It is a `work` start so that a Mac's launcher runs it from the background
 * file (scripts/mac-app-launcher.m), where macOS never hands it a click.
 */
export const WORK_CHILD = "child";

/**
 * The built entries a helper may run there, each a file beside the main
 * entry. Nothing else loads: anyone on this computer can type the words.
 */
const WORK_CHILD_ENTRIES = ["setAsideProcess", "axiProcess"] as const;

export type WorkChildEntry = (typeof WORK_CHILD_ENTRIES)[number];

/** The helper entry a word names, or undefined for any other word. */
export function workChildEntry(word: string | undefined): WorkChildEntry | undefined {
  return WORK_CHILD_ENTRIES.find((entry) => entry === word);
}

/**
 * The Chromium switches the app was started with, before its command words:
 * an AppImage's `--no-sandbox`, a Linux unit's `--ozone-platform=x11`. A
 * helper started as the app's own program carries them, so it starts where
 * its parent could.
 */
export function leadingSwitches(argv: readonly string[], defaultApp: boolean): string[] {
  const switches: string[] = [];
  let index = 1;
  const take = () => {
    while (argv[index]?.startsWith("--")) switches.push(argv[index++] as string);
  };
  take();
  if (defaultApp) {
    index += 1;
    take();
  }
  return switches;
}

/**
 * The words after the program, and a run from source's checkout folder, that
 * start `entry` as the app's own program: the parent's switches, Chromium's
 * own files in `userDataDir` rather than the parent's folder, then the command.
 */
export function workChildWords(input: {
  switches: readonly string[];
  userDataDir: string;
  entry: WorkChildEntry;
}): string[] {
  return [
    ...input.switches.filter((one) => !one.startsWith("--user-data-dir")),
    `--user-data-dir=${input.userDataDir}`,
    "work",
    WORK_CHILD,
    input.entry,
  ];
}
