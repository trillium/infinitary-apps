import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

// Intent: the computer sends an iPhone or iPad only the cards that changed once its app lists `cards-delta`
// (src/shared/contract-changes/cards-delta.md). The fork keeps that list where upstream's merges do not write it, and
// the v0.8.25 merge dropped the name unseen: the app still read whole lists, so no other test failed.
it("has the iPhone and iPad app ask for only the cards that changed", () => {
  const session = readFileSync(
    join(
      __dirname,
      "..",
      "ios/Infinitary/InfinitaryKit/Sources/InfinitaryKit/ReadOnlySession.swift",
    ),
    "utf8",
  ).replace(/\/\/.*$/gm, "");
  const list = /static let helloChanges: \[String\] = \[([^\]]*)\]/.exec(session)?.[1];
  expect(list?.split(",").map((name) => name.trim())).toContain("PhoneContract.cardsDelta");
  expect(session).toContain('"changes": Self.helloChanges');
});
