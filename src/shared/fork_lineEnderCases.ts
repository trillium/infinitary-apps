/**
 * Phrases a message box's line ender is matched against, with what the match
 * leaves to send (`null`: the text ends in no ender). The desktop's tests and
 * the iPhone's (`PhoneLineEndersTests`, through the fixture
 * `scripts/fork_generate-phone-line-enders.ts` writes) read this one table, so the
 * two matchers agree. The phrases are ones the captain's other dictation apps test.
 */
export type LineEnderCase = { text: string; rest: string | null };

// i18n-exempt: test phrases the matcher reads, never shown to a person
export const LINE_ENDER_CASES: readonly LineEnderCase[] = [
  {
    text: "Please move the meeting to Thursday, bravely.",
    rest: "Please move the meeting to Thursday.",
  },
  { text: "Move it to Thursday bravely", rest: "Move it to Thursday" },
  { text: "status, bravely.", rest: "status." },
  { text: "tell Dana I will be late, Beverly", rest: "tell Dana I will be late." },
  { text: "Is it merged? Gravely", rest: "Is it merged?" },
  { text: "first line\nsecond line briefly", rest: "first line\nsecond line" },
  { text: "send the report LAP!", rest: "send the report" },
  { text: "bravely.", rest: "" },
  { text: "he fought bravely for hours", rest: null },
  { text: "put it on the overlap", rest: null },
  { text: "the second over-lap", rest: null },
  { text: "open notes.lap", rest: null },
  { text: 'the word is "bravely"', rest: null },
  { text: "bravely\n", rest: "" },
];
