import { type ComputerNames, NO_COMPUTERS } from "@shared/linkify";

/**
 * The person's computers whose short names a page in a browser opens in its
 * own browser (docs/web-view.md). The window's card links hand their reader
 * here (src/renderer/src/cards/computerNames.ts), since the page's bridge
 * loads before the window and must answer a press without waiting.
 */
let read: () => ComputerNames = () => NO_COMPUTERS;

export function pageComputerNames(): ComputerNames {
  return read();
}

export function readPageComputerNamesWith(reader: () => ComputerNames): void {
  read = reader;
}
