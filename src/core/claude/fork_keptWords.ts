import { CLAUDE_SEAT_TOOL_PREFIX } from "../storage/sessionReader";

/**
 * The words a kept conversation's crewmate reads
 * (`fork_keptConversation.ts`): the note on its next prompt, and what a tool
 * its client recorded says first when the build no longer serves it under
 * that name. They are served to the crewmate's model in English and never
 * shown to a person.
 */

/** What moved between the guidance a crewmate knows and the build's, by tool name. */
export type KeptChange = {
  from: string | undefined;
  to: string | undefined;
  /** Tools both have whose words differ. */
  reworded: string[];
  /** Tools the build serves that the crewmate was never told of. */
  added: string[];
  /** Tools the crewmate knew that the build no longer serves. */
  gone: string[];
};

const listed = (names: readonly string[]) =>
  names.map((name) => `${CLAUDE_SEAT_TOOL_PREFIX}${name}`).join(", ");

/** The note's first words: the update, by its builds when both are named. */
export function keptNoteOpening(from: string | undefined, to: string | undefined): string {
  // i18n-exempt: served to the crewmate's model in English, never shown to a person
  const builds = from && to ? ` from build ${from} to build ${to}` : "";
  // i18n-exempt: served to the crewmate's model in English, never shown to a person
  return `The app was updated${builds} since your last turn, and your conversation was kept`;
}

/** The note's line for tools the build no longer serves under the names the crewmate knew. */
export function keptNoteGone(names: readonly string[]): string {
  // i18n-exempt: served to the crewmate's model in English, never shown to a person
  return `Tools this build no longer serves under these names: ${listed(names)}. A call of one still answers, and says what to use in its place.`;
}

/**
 * The note a kept conversation's next prompt carries, once. `guidance` is
 * where the build's whole crewmate guidance is saved, absent for a session
 * that reads no file outside its working copy.
 */
export function keptNoteText(change: KeptChange, guidance: string | undefined): string {
  // i18n-exempt: served to the crewmate's model in English, never shown to a person
  return [
    `${keptNoteOpening(change.from, change.to)}: you go on here, with everything above still in it.`,
    "The instructions at the start of this conversation are the earlier build's, and the app cannot replace them in a kept conversation.",
    guidance
      ? `This build's whole crewmate guidance is saved at ${guidance}. Read it before you go on, and where it differs from what you were told at the start, follow it.`
      : "This build's guidance may differ from them in places; your next conversation starts on it.",
    ...(change.reworded.length > 0
      ? [
          `Tools whose descriptions changed in this build, though you still see the earlier words: ${listed(change.reworded)}. A call the tool refuses says what it takes now.`,
        ]
      : []),
    ...(change.gone.length > 0 ? [keptNoteGone(change.gone)] : []),
    ...(change.added.length > 0
      ? [
          `Tools this build added, which a kept conversation is not given: ${listed(change.added)}. They come with your next conversation.`,
        ]
      : []),
    "The app's commands in your shell are this build's: read a command's --help before you rely on a flag you used before.",
  ].join("\n");
}

/** What a recorded tool says first when the build serves it under another name. */
export function renamedToolWords(successor: string): string {
  // i18n-exempt: served to the crewmate's model in English, never shown to a person
  return `This build names this tool ${CLAUDE_SEAT_TOOL_PREFIX}${successor}; your conversation was kept across the update, so the name you called still answers.`;
}

/** What a recorded tool says first when the build serves it as a command in the crewmate's shell. */
export function commandToolWords(command: string): string {
  // i18n-exempt: served to the crewmate's model in English, never shown to a person
  return `In this build this tool is the command \`${command}\` in your shell; your conversation was kept across the update, so the tool still answers, and its command's --help says what it takes.`;
}

/**
 * What a recorded tool answers when the build has nothing to run in its
 * place: `row` is its entry in `REPLACED_TOOLS`, when it has one.
 */
export function removedToolWords(
  name: string,
  row: { to: string } | { use: string } | undefined,
): string {
  // i18n-exempt: served to the crewmate's model in English, never shown to a person
  const instead = !row
    ? "This build's guidance says what serves in its place."
    : "use" in row
      ? row.use
      : `Its place was taken by ${CLAUDE_SEAT_TOOL_PREFIX}${row.to}, which a kept conversation is not given: it comes with your next conversation.`;
  // i18n-exempt: served to the crewmate's model in English, never shown to a person
  return `This build no longer has the tool ${CLAUDE_SEAT_TOOL_PREFIX}${name}, and nothing was done. ${instead}`;
}

/** What a recorded tool with nothing to run is described as, to a client that lists it. */
// i18n-exempt: served to the crewmate's model in English, never shown to a person
export const REMOVED_TOOL_DESCRIPTION =
  "A tool an earlier build of the app served; a call says what to use now.";
