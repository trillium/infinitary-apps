import { firstRefusedCharacter, refusedCharacter } from "@shared/terminalStep";
import { commitSchema } from "@shared/workIdentity";

/**
 * The words a step's terminal prints, in the person's language, each read
 * whole: a line the wrapper prints as it is, or a label a value follows.
 */
export type WrapperWords = {
  /** "From your step: <title>" */
  from: string;
  /** "Folder: <folder>" */
  folder?: string;
  /** "At version <version>, with nothing uncommitted" */
  version?: string;
  folderMissing: string;
  /** Followed by the version the folder is at. */
  folderVersion: string;
  folderEdits: string;
  command: string;
  press: string;
  notRun: string;
  /** Followed by the exit status. */
  exited: string;
  close: string;
};

export type WrapperInput = {
  /** The private folder the wrapper writes its result into. */
  dir: string;
  command: string;
  folder?: string;
  version?: string;
  /**
   * The press was the yes (`card-commands-anywhere.md`): no Return is read,
   * the terminal's name goes to `tty` for the password check, and the window
   * closes on exit 0 and stays open for the person otherwise.
   */
  direct?: boolean;
  /** The program that talks to Terminal.app; tests stand in for it. */
  osascript?: string;
  /** The program a clean run in iTerm waits with; tests stand in for it. */
  sleep?: string;
  words: WrapperWords;
};

/**
 * A line a person reads in the terminal, with every character that could
 * move the cursor or reorder text replaced: the words and the step's title
 * come from a catalog and a crewmate, never from the declaration's checks.
 */
export function printable(text: string): string {
  let out = "";
  for (const char of text) {
    out += refusedCharacter(char.codePointAt(0) as number, false) ? "�" : char;
  }
  return out;
}

/**
 * The command, folder and version again, at the moment they are written: a
 * record saved before the declaration's checks, or changed since, opens nothing.
 */
export function refuseUnprintable(
  input: Pick<WrapperInput, "command" | "folder" | "version">,
): void {
  if (firstRefusedCharacter(input.command, true))
    throw new Error("The step's command holds a character a terminal could hide.");
  if (input.folder !== undefined && firstRefusedCharacter(input.folder, false))
    throw new Error("The step's folder holds a character a terminal could hide.");
  if (input.version !== undefined && !commitSchema.safeParse(input.version).success)
    throw new Error("The step's version is not a full commit id.");
}

/** A POSIX shell word holding exactly `text`. */
export function shellQuote(text: string): string {
  return `'${text.replaceAll("'", `'\\''`)}'`;
}

/**
 * The wrapper a Mac or Linux terminal runs (`/bin/sh`). Every value is one
 * single-quoted word, so the shell reads the command as data and runs the
 * same variable it printed. The whole script is one function and its call
 * sits on the last line with `exit`, so the shell has read every line before
 * the first one runs and reads none after it. Only an empty line, the
 * person's Return, runs the command (a press that was the yes reads no Return); end of input, other text or a closed
 * window runs nothing. The result goes to `status` in the private folder by
 * a rename, so the app never reads half of it. `pid` and `running` let the
 * app tell a terminal that ended with no word (killed, or its window gone
 * with no hang-up signal) before the command from one that ended while it ran.
 */
export function posixWrapper(input: WrapperInput): string {
  refuseUnprintable(input);
  const direct = input.direct === true;
  const q = shellQuote;
  const w = input.words;
  const line = (name: string, text: string | undefined) =>
    `  ${name}=${q(text === undefined ? "" : printable(text))}`;
  // i18n-exempt: shell code; every word a person reads comes from `words`.
  return [
    "#!/bin/sh",
    "infinitary_step() {",
    `  dir=${q(input.dir)}`,
    `  command=${q(input.command)}`,
    `  folder=${q(input.folder ?? "")}`,
    `  version=${q(input.version ?? "")}`,
    line("w_from", w.from),
    line("w_folder", w.folder),
    line("w_version", w.version),
    line("w_folder_missing", w.folderMissing),
    line("w_folder_version", w.folderVersion),
    line("w_folder_edits", w.folderEdits),
    line("w_command", w.command),
    line("w_press", w.press),
    line("w_not_run", w.notRun),
    line("w_exited", w.exited),
    line("w_close", w.close),
    `  finish() { printf '%s\\n' "$1" > "$dir/status.tmp" && mv -f "$dir/status.tmp" "$dir/status"; }`,
    `  close_prompt() { printf '\\n%s' "$w_close"; IFS= read -r _ || true; }`,
    `  trap 'finish "not-run closed"; exit 129' HUP`,
    `  printf '%s\\n' "$$" > "$dir/pid"`,
    ...(direct
      ? [`  tty > "$dir/tty" 2>/dev/null || :`, `  started=$(date +%s 2>/dev/null) || started=0`]
      : []),
    `  printf '\\n%s\\n' "$w_from"`,
    `  if [ -n "$folder" ]; then`,
    `    printf '%s\\n' "$w_folder"`,
    `    if ! cd "$folder" 2>/dev/null; then printf '%s\\n' "$w_folder_missing"; finish "not-run folder-missing"; close_prompt; return; fi`,
    `    if [ -n "$version" ]; then`,
    `      head=$(git rev-parse HEAD 2>/dev/null) || head=""`,
    `      if [ "$head" != "$version" ]; then printf '%s %s\\n' "$w_folder_version" "$head"; finish "not-run folder-version $head"; close_prompt; return; fi`,
    `      edits=$(git status --porcelain 2>/dev/null) || edits="unreadable"`,
    `      if [ -n "$edits" ]; then printf '%s\\n' "$w_folder_edits"; finish "not-run folder-edits"; close_prompt; return; fi`,
    `      printf '%s\\n' "$w_version"`,
    "    fi",
    "  fi",
    `  printf '\\n%s\\n\\n' "$w_command"`,
    `  printf '%s\\n' "$command"`,
    ...(direct
      ? [`  printf '\\n'`]
      : [
          `  printf '\\n%s ' "$w_press"`,
          `  if ! IFS= read -r answer; then printf '\\n'; finish "not-run closed"; return; fi`,
          `  if [ -n "$answer" ]; then printf '%s\\n' "$w_not_run"; finish "not-run declined"; close_prompt; return; fi`,
        ]),
    // A window closed while the command runs leaves its outcome unknown, never a guess.
    `  trap 'finish unknown; exit 129' HUP`,
    `  : > "$dir/running"`,
    // Terminal.app keeps a finished window open, and keeps a freed tty's name on old windows, so its own window is found while this step is busy in it: the window whose first tab has this tty and is busy.
    ...(direct
      ? [
          `  tty_name=""; if [ -s "$dir/tty" ]; then read -r tty_name < "$dir/tty"; fi`,
          `  win_id=""`,
          `  if [ "$TERM_PROGRAM" = Apple_Terminal ] && [ -n "$tty_name" ]; then`,
          `    win_id=$(${q(input.osascript ?? "/usr/bin/osascript")} -e 'on run argv' -e 'set found to ""' -e 'if application "Terminal" is running then' -e 'tell application "Terminal"' -e 'repeat with w in windows' -e 'try' -e 'if (tty of tab 1 of w) is (item 1 of argv) and (busy of tab 1 of w) then set found to (id of w) as text' -e 'end try' -e 'end repeat' -e 'end tell' -e 'end if' -e 'return found' -e 'end run' "$tty_name" 2>/dev/null) || win_id=""`,
          `  fi`,
        ]
      : []),
    `  shell_path=\${SHELL:-/bin/sh}`,
    `  { "$shell_path" -l -c "$command"; printf '%s\\n' "$?" > "$dir/exit"; } 2>&1 | tee "$dir/output"`,
    `  code=$(cat "$dir/exit" 2>/dev/null) || code=""`,
    `  if [ -z "$code" ]; then finish unknown; else finish "ran $code"; fi`,
    ...(direct
      ? [
          // The result is final once written: a hang-up while the window closes must not turn ran 0 into unknown, and the background osascript inherits this.
          `  trap '' HUP`,
          // A clean exit closes the window found above, by its id and only while it still holds this one tab, about 3 seconds after this shell ends, from a detached process that ignores the hang-up the closing window sends. Terminal sends the event to itself, so no Automation consent is asked.
          `  if [ "$code" = 0 ]; then`,
          `    case "$win_id" in ''|*[!0-9]*) ;; *)`,
          `      /usr/bin/perl -e 'use POSIX qw(setsid); $SIG{HUP}="IGNORE"; exit if fork; setsid; open STDIN,"</dev/null"; open STDOUT,">/dev/null"; open STDERR,">/dev/null"; sleep 3; exec @ARGV' -- ${q(input.osascript ?? "/usr/bin/osascript")} -e 'on run argv' -e 'tell application "Terminal"' -e 'set w to window id ((item 1 of argv) as integer)' -e 'if (count of tabs of w) is 1 then close w' -e 'end tell' -e 'end run' "$win_id" >/dev/null 2>&1 &`,
          `    ;; esac`,
          // iTerm2 keeps the window of a session that ended within 3 seconds of starting and shows its own notice (its shortLivedSessionDuration), so a quick clean run waits out the rest of 4 seconds here; its result is already written.
          `    if [ "$TERM_PROGRAM" = iTerm.app ]; then`,
          `      lived=$(( $(date +%s 2>/dev/null || echo 4) - started ))`,
          `      if [ "$lived" -lt 4 ]; then ${q(input.sleep ?? "/bin/sleep")} $((4 - lived)); fi`,
          `    fi`,
          "    return",
          "  fi",
          `  printf '\\n%s %s\\n' "$w_exited" "$code"`,
          "  close_prompt",
        ]
      : [`  printf '\\n%s %s\\n' "$w_exited" "$code"`, "  close_prompt"]),
    "}",
    "infinitary_step; exit 0",
    "",
  ].join("\n");
}

/**
 * A PowerShell single-quoted string holding exactly `text`: PowerShell ends
 * such a string at any of four quote characters, and a doubled one stands for itself.
 */
export function powershellQuote(text: string): string {
  return `'${text.replace(/['‘’‚‛]/g, (quote) => quote + quote)}'`;
}

/**
 * The wrapper a Windows PC's PowerShell runs. PowerShell reads a whole
 * script before running any of it. The command goes to a fresh PowerShell of
 * the same kind as one encoded argument, so Windows' argument quoting never
 * touches its text; its elevation, if any, is its own. Windows PowerShell 5.1
 * reads a script with no byte-order mark in the system's code page, and its
 * console and `Tee-Object` speak that page or UTF-16, so the script starts
 * with a UTF-8 mark, the console speaks UTF-8, and each output line is
 * appended as UTF-8 by hand: any other text would show or keep one command
 * and run another.
 * The wrapper writes its pid before showing anything and ends if it cannot: a window that
 * starts after the app stopped waiting must not run a command nobody is waiting for.
 */
export function powershellWrapper(input: WrapperInput): string {
  refuseUnprintable(input);
  const direct = input.direct === true;
  const q = powershellQuote;
  const w = input.words;
  const line = (name: string, text: string | undefined) =>
    `  $${name} = ${q(text === undefined ? "" : printable(text))}`;
  // i18n-exempt: PowerShell code; every word a person reads comes from `words`.
  const lines = [
    "function Invoke-InfinitaryStep {",
    "  [Console]::OutputEncoding = New-Object Text.UTF8Encoding $false",
    `  $dir = ${q(input.dir)}`,
    `  $command = ${q(input.command)}`,
    `  $folder = ${q(input.folder ?? "")}`,
    `  $version = ${q(input.version ?? "")}`,
    line("wFrom", w.from),
    line("wFolder", w.folder),
    line("wVersion", w.version),
    line("wFolderMissing", w.folderMissing),
    line("wFolderVersion", w.folderVersion),
    line("wFolderEdits", w.folderEdits),
    line("wCommand", w.command),
    line("wPress", w.press),
    line("wNotRun", w.notRun),
    line("wExited", w.exited),
    line("wClose", w.close),
    "  function Finish($text) {",
    `    [IO.File]::WriteAllText((Join-Path $dir 'status.tmp'), "$text\`n")`,
    `    Move-Item -LiteralPath (Join-Path $dir 'status.tmp') -Destination (Join-Path $dir 'status') -Force`,
    "  }",
    "  try {",
    `    [IO.File]::WriteAllText((Join-Path $dir 'pid'), "$PID")`,
    "  } catch { return }",
    "  function Close-Prompt { Write-Host ''; Write-Host -NoNewline $wClose; [void][Console]::ReadLine() }",
    "  Write-Host ''",
    "  Write-Host $wFrom",
    "  if ($folder -ne '') {",
    "    Write-Host $wFolder",
    "    if (-not (Test-Path -LiteralPath $folder -PathType Container)) { Write-Host $wFolderMissing; Finish 'not-run folder-missing'; Close-Prompt; return }",
    "    Set-Location -LiteralPath $folder",
    "    if ($version -ne '') {",
    `      $head = "$(& git rev-parse HEAD 2>$null)".Trim()`,
    '      if ($head -ne $version) { Write-Host $wFolderVersion $head; Finish "not-run folder-version $head"; Close-Prompt; return }',
    "      $edits = & git status --porcelain 2>$null",
    "      if ($LASTEXITCODE -ne 0 -or $edits) { Write-Host $wFolderEdits; Finish 'not-run folder-edits'; Close-Prompt; return }",
    "      Write-Host $wVersion",
    "    }",
    "  }",
    "  Write-Host ''",
    "  Write-Host $wCommand",
    "  Write-Host ''",
    "  Write-Host $command",
    "  Write-Host ''",
    ...(direct
      ? []
      : [
          '  Write-Host -NoNewline "$wPress "',
          "  $answer = [Console]::ReadLine()",
          "  if ($null -eq $answer) { Finish 'not-run closed'; return }",
          "  if ($answer -ne '') { Write-Host $wNotRun; Finish 'not-run declined'; Close-Prompt; return }",
        ]),
    "  $output = Join-Path $dir 'output'",
    "  [IO.File]::WriteAllText((Join-Path $dir 'running'), '')",
    "  $encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($command))",
    "  $shell = (Get-Process -Id $PID).Path",
    `  & $shell -NoLogo -EncodedCommand $encoded 2>&1 | ForEach-Object { $line = "$_"; Write-Host $line; [IO.File]::AppendAllText($output, "$line\`n") }`,
    "  $code = $LASTEXITCODE",
    '  Finish "ran $code"',
    ...(direct ? ["  if ($code -eq 0) { return }"] : []),
    "  Write-Host ''",
    "  Write-Host $wExited $code",
    "  Close-Prompt",
    "}",
    "Invoke-InfinitaryStep; exit 0",
    "",
  ];
  return `\uFEFF${lines.join("\r\n")}`;
}

/** What a wrapper's `status` file says, or undefined for text no wrapper writes. */
export function readStatus(
  text: string,
):
  | { status: "ran"; exit: number }
  | { status: "not-run"; reason: string; head?: string }
  | { status: "unknown" }
  | undefined {
  const line = text.replace(/\r?\n$/, "");
  const ran = /^ran (-?\d+)$/.exec(line);
  if (ran) return { status: "ran", exit: Number(ran[1]) };
  const notRun =
    /^not-run (declined|closed|folder-missing|folder-edits|folder-version)(?: ([0-9a-f]{0,64}))?$/.exec(
      line,
    );
  if (notRun)
    return {
      status: "not-run",
      reason: notRun[1] as string,
      ...(notRun[2] ? { head: notRun[2] } : {}),
    };
  if (line === "unknown") return { status: "unknown" };
  return undefined;
}
