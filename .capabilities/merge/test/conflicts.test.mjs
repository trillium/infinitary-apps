// Intent: merge-helper spec, step 7 - print the conflicts left as JSON with base, fork and
// upstream text and the .capabilities entry whose paths the file touches.
import assert from "node:assert/strict";
import { test } from "node:test";
import { entriesTouching, entryPaths, parseConflicts } from "../lib/conflicts.mjs";

const file = [
  "const a = 1;",
  "<<<<<<< HEAD",
  "const useWhen = true;",
  "||||||| 7fdd090c22",
  "const old = 1;",
  "=======",
  "const oneAccount = true;",
  ">>>>>>> ca8c765a7c",
  "const b = 2;",
  "<<<<<<< HEAD",
  "x",
  "=======",
  "y",
  ">>>>>>> ca8c765a7c",
].join("\n");

test("each hunk gives its base, fork and upstream text", () => {
  assert.deepEqual(parseConflicts(file), [
    { index: 0, startLine: 2, base: "const old = 1;", fork: "const useWhen = true;", upstream: "const oneAccount = true;" },
    { index: 1, startLine: 10, base: null, fork: "x", upstream: "y" },
  ]);
});

test("an entry touches a file it names, or a folder holding it", () => {
  const index = entryPaths([
    { name: "crew-port-stop-listener-only.md", text: "src/core/pi/piResources.ts (CREWMATE_STOPS_LINE), docs/leftover-programs.md" },
    { name: "interaction-trail.md", text: "- Present in the tree: `src/core/interactionTrail` `docs/interaction-trail.md`" },
  ]);
  assert.deepEqual(entriesTouching("src/core/pi/piResources.ts", index), ["crew-port-stop-listener-only.md"]);
  assert.deepEqual(entriesTouching("src/core/interactionTrail/trail.ts", index), ["interaction-trail.md"]);
  assert.deepEqual(entriesTouching("src/core/pi/session.ts", index), []);
});
