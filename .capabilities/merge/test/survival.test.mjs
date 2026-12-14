// Intent: merge-helper spec, step 6 - the nightly guide's survival check: the fork's added and
// removed lines against the merge base, compared with the result's against upstream; and every
// .capabilities entry's "Present in the tree" anchors. Lines are from the fork's session.ts.
import assert from "node:assert/strict";
import { test } from "node:test";
import { presentAnchors, survival } from "../lib/survival.mjs";

const base = 'import { a } from "./a";\nexport const X = 1;\n';
const forkImport = 'import { roomCutTurn } from "./roomCutTurn";';

test("a line the fork added and the result lacks is lost", () => {
  const ours = `${forkImport}\n${base}`;
  const theirs = `${base}export const Y = 2;\n`;
  const result = `${base}export const Y = 2;\n`;
  assert.deepEqual(survival({ base, ours, theirs, result }), { lost: [forkImport], resurrected: [] });
});

test("a line the fork added and the result keeps is not lost, even re-indented", () => {
  const ours = `${forkImport}\n${base}`;
  const result = `  ${forkImport}\n${base}`;
  assert.deepEqual(survival({ base, ours, theirs: base, result }), { lost: [], resurrected: [] });
});

test("a line the fork removed that the result brings back is resurrected", () => {
  const ours = 'import { a } from "./a";\n';
  assert.deepEqual(survival({ base, ours, theirs: base, result: base }), {
    lost: [],
    resurrected: ["export const X = 1;"],
  });
});

test("a line the fork removed and upstream also removed stays gone", () => {
  assert.deepEqual(survival({ base, ours: 'import { a } from "./a";\n', theirs: 'import { a } from "./a";\n', result: 'import { a } from "./a";\n' }), {
    lost: [],
    resurrected: [],
  });
});

test("present anchors come only from Present in the tree lines", () => {
  const text = [
    "- Absent from the tree: `src/gone.ts`",
    "- Present in the tree: `src/core/pi/roomCutTurn.ts` `docs/screens.md`",
  ].join("\n");
  assert.deepEqual(presentAnchors([{ name: "x.md", text }]), [
    { entry: "x.md", path: "src/core/pi/roomCutTurn.ts" },
    { entry: "x.md", path: "docs/screens.md" },
  ]);
});
