import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PANE_SHAPES, PANE_SWAP_REQUEST } from "@shared/paneShapes";
import { expect, test } from "vitest";

/**
 * Intent (FORK-1320, approved part pane-shapes): a Talon file in `talon/` sends
 * the swap request when a whole phrase is one `user.cursorless_hat_shape`,
 * for the app infinitary with tag `user.cursorless`, and is off while the tag
 * `user.speak_history_active` is on. Its shape ids are the ones the app's panes
 * wear. Talon itself does not run here, so the files are read as the text Talon reads.
 */

const read = (name: string) => readFileSync(join(__dirname, "..", "talon", name), "utf8");

test("the rule matches Infinitary with Cursorless on and steps aside for the speak history overlay", () => {
  const [header, rules] = read("infinitary_pane_shapes.talon").split(/^-$/m);
  const conditions = (header ?? "")
    .split("\n")
    .filter((line) => line.trim() !== "" && !line.startsWith("#"));
  expect(conditions).toEqual([
    "app: infinitary",
    "tag: user.cursorless",
    "and not tag: user.speak_history_active",
  ]);
  const rule = (rules ?? "").split("\n").filter((line) => line.trim() !== "");
  expect(rule).toEqual([
    "^{user.cursorless_hat_shape}$: user.infinitary_swap_pane_hats(user.cursorless_hat_shape)",
  ]);
});

test("the action sends the window's request id for exactly the shapes the panes wear", () => {
  const source = read("infinitary_pane_shapes.py");
  const shapes = /PANE_SHAPES = \(([^)]*)\)/.exec(source)?.[1]?.match(/"([a-z]+)"/g);
  expect(shapes?.map((shape) => shape.replaceAll('"', ""))).toEqual(
    PANE_SHAPES.map((entry) => entry.shape),
  );
  expect(source).toContain(`"${PANE_SWAP_REQUEST}"`);
});
