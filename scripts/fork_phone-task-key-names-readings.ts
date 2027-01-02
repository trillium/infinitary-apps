import { displayTaskKey, drawTaskKeysIn, projectNameParts } from "../src/shared/taskKeys.ts";

/**
 * Write task keys with project names on the phone (docs/task-keys.md, "On the phone"): boards of projects with the
 * computer's own name part for each, how it draws each key (`projectNameParts`, `displayTaskKey`) and each key inside
 * words such as a record's Waiting on line (`drawTaskKeysIn`), for the iPhone's
 * and Android's `PhoneTaskKeyNames` to replay, so a phone never names a task the computer's window would not.
 */
export function taskKeyNameReadings() {
  const boards: { projects: { key: string; name: string }[]; keys: string[]; texts: string[] }[] = [
    {
      projects: [
        { key: "HARB", name: "Harbour survey" },
        { key: "LIGH", name: "Lighthouse" },
        { key: "FIS", name: "firstmate-share" },
        { key: "DOCS", name: "docs" },
        { key: "TIDE", name: "  Tide   tables  " },
      ],
      keys: ["HARB-14", "FIS-14", "LIGH-4", "DOCS-3", "TIDE-120", "ZZZ-3", "HARB-14-plan", "harb-14", "HARBO-1", "HARB-", "HARB-1234567890", "HARB-0012"],
      // A computer's wait line, a phone's own Waiting on, keys of no project, and words that only hold a key's letters.
      texts: [
        "Waiting on FIS-10 · wait recorded 3 hours ago",
        "Waiting on HARB-14, LIGH-4",
        "(TIDE-120). DOCS-3; ZZZ-3 and F13-572 stay",
        "xHARB-14 HARB-14x HARB-14-plan _LIGH-4 -DOCS-3 HARB-1234567890",
        "港湾HARB-3は待機中",
      ],
    },
    {
      // Two names that write one part, and a name that is another project's short code: each keeps its short code.
      projects: [
        { key: "TID1", name: "Tide clock" },
        { key: "TID2", name: "tide CLOCK" },
        { key: "LIGH", name: "Lighthouse" },
        { key: "LAMP", name: "ligh" },
        { key: "BUOY", name: "   " },
        { key: "MOOR", name: "" },
      ],
      keys: ["TID1-2", "TID2-9", "LIGH-4", "LAMP-7", "BUOY-1", "MOOR-5"],
      texts: ["Waiting on TID1-2, LAMP-7, LIGH-4 and BUOY-1"],
    },
    {
      // JavaScript's whitespace beyond the space and its lowercase: a tab, no-break, em and ideographic spaces, a
      // byte order mark, a dotted capital I and a Greek capital sigma that ends a word.
      projects: [
        { key: "CHRT", name: "Chart\u00A0room" },
        { key: "WTCH", name: "\u2003Night\twatch\u2003" },
        { key: "KOWN", name: "港湾\u3000測量" },
        { key: "MARK", name: "\uFEFFBuoy\u205Fmarks" },
        { key: "IST", name: "İstanbul port" },
        { key: "ODOS", name: "ΟΔΟΣ ΦΑΡΟΥ" },
      ],
      keys: ["CHRT-1", "WTCH-22", "KOWN-3", "MARK-8", "IST-5", "ODOS-6"],
      texts: ["Waiting on ODOS-6 · KOWN-3 · IST-5"],
    },
  ];
  return boards.map(({ projects, keys, texts }) => {
    const parts = projectNameParts(projects);
    return {
      projects: projects.map((project) => ({ id: `project-${project.key.toLowerCase()}`, ...project })),
      parts: Object.fromEntries(parts),
      drawn: keys.map((key) => ({ key, drawn: displayTaskKey(key, parts) })),
      drawnIn: texts.map((text) => ({ text, drawn: drawTaskKeysIn(text, parts) })),
    };
  });
}
