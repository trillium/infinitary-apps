import { afterEach, expect, test } from "vitest";
import { isHatsOwnMutation } from "../../src/renderer/src/hats/fork_ownMutation";

/** A mutation record of the given kind, as an observer of the page delivers it. */
function record(type: MutationRecordType, target: Node, added: Node[] = []): MutationRecord {
  return { type, target, addedNodes: added, removedNodes: [] } as unknown as MutationRecord;
}

afterEach(() => {
  document.body.replaceChildren();
});

test("a measuring copy added under the body is the hats' own", () => {
  const mirror = document.createElement("div");
  mirror.setAttribute("data-hats-mirror", "");
  expect(isHatsOwnMutation(record("childList", document.body, [mirror]))).toBe(true);
});

test("another element added under the body is not", () => {
  expect(
    isHatsOwnMutation(record("childList", document.body, [document.createElement("div")])),
  ).toBe(false);
});

// The lost-focus fallback must still hear attribute changes on the body, such as `inert`.
test("an attribute change on the body itself is not, as it adds no nodes", () => {
  expect(isHatsOwnMutation(record("attributes", document.body))).toBe(false);
});

test("a change inside the overlay is the hats' own", () => {
  const overlay = document.createElement("div");
  overlay.setAttribute("data-hats-overlay", "");
  const hat = document.createElement("span");
  overlay.append(hat);
  document.body.append(overlay);
  expect(isHatsOwnMutation(record("attributes", hat))).toBe(true);
});
