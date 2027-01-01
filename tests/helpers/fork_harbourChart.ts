import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { encodePng } from "../e2e/pictureFixtures";

/** The three legs of the survey, each with a picture of its own. */
export const HARBOUR_LEGS = ["north entrance", "outer buoy", "inner quay"];

/** What the picture of the chart's leg of that number, from 1, is called. */
export const harbourPicture = (number: number) => `Survey of the ${HARBOUR_LEGS[number - 1]}`;

/**
 * A card that is several screens long on a window, an iPhone and an iPad,
 * its three pictures spread down it (docs/screens.md, "How a screen views
 * its card"). `folder` holds the pictures of `task`'s cards, as the host
 * keeps them, and each leg has `depths` lines of soundings.
 */
export function harbourChart(folder: string, task: string, depths = 14) {
  const legs = HARBOUR_LEGS.map((leg, at) => {
    const name = `${task}-${String(at + 1).repeat(32)}.png`;
    writeFileSync(
      join(folder, name),
      encodePng(480, 300, (x, y) => (x + y < 260 + at * 90 ? [30, 150, 190] : [40, 70, 110])),
    );
    const soundings = Array.from(
      { length: depths },
      (_, row) => `<p>Sounding ${row + 1} off the ${leg}: ${7 + ((row * 3 + at) % 5)} metres.</p>`,
    ).join("");
    return `<h3>The ${leg}</h3><figure><img src="app-frame://images/${name}" alt="${harbourPicture(at + 1)}"></figure>${soundings}`;
  });
  return {
    title: "Read the harbour chart",
    body: `<p>The survey of the approach is in.</p>${legs.join("")}`,
    actions: [{ id: "keep", label: "Keep this chart", default: true }],
  };
}
