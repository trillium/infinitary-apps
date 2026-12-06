import { describe, expect, it } from "vitest";
import { consentKindsOf, isWindowOnlyButton } from "./grants";

/** docs/connector.md, "Consents": each consent kind is read from the button's typed effect and flags. */
const none = { allowsMarked: false, validationRow: false, stepCard: false };

describe("which consent a button asks for", () => {
  it.each([
    [{ effect: { kind: "merge", after: "close" } }, none, "merge"],
    [{ effect: { kind: "settle", mode: "discard" } }, none, "discard"],
    [{ effect: { kind: "request_write", ask: "w1" } }, none, "request_write"],
    [{ effect: { kind: "request_write", ask: "w1", integration: "task" } }, none, "integration"],
    [{ effect: { kind: "open", target: "browser" } }, none, "browser"],
    [
      { effect: { kind: "host", op: "confirm-required-action", arg: "t:1" } },
      none,
      "required_action",
    ],
    [{}, { ...none, allowsMarked: true }, "allows"],
    [{}, { ...none, validationRow: true }, "validation"],
    [{ danger: true }, none, "danger"],
    [{ variant: "danger" }, none, "danger"],
  ] as const)("reads %j as %s", (action, facts, kind) => {
    expect(consentKindsOf(action as never, facts)).toEqual([kind]);
  });

  it("leaves an ordinary choice and a Not until open to any service", () => {
    expect(consentKindsOf({ variant: "primary" }, none)).toEqual([]);
    expect(consentKindsOf({ effect: { kind: "open", target: "settings" } } as never, none)).toEqual(
      [],
    );
  });

  it("asks for every kind a button carries, so a danger Merge needs both grants", () => {
    expect(
      consentKindsOf({ effect: { kind: "merge", after: "close" }, danger: true } as never, none),
    ).toEqual(["merge", "danger"]);
  });

  it("reads every press on a required-action step card as that kind, a Decline included", () => {
    expect(consentKindsOf({}, { ...none, stepCard: true })).toEqual(["required_action"]);
  });
});

describe("the move-back card's Stay", () => {
  it("is a button only the window presses, since it decides what the app spends", () => {
    expect(
      isWindowOnlyButton({ effect: { kind: "host", op: "decline-move-back" } } as never),
    ).toBe(true);
  });
});
