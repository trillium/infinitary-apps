import { describe, expect, it } from "vitest";
import { consentKindOf } from "./grants";

/** docs/connector.md, "Consents": each consent kind is read from the button's typed effect and flags. */
const none = { allowsMarked: false, validationRow: false };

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
    [{}, { allowsMarked: true, validationRow: false }, "allows"],
    [{}, { allowsMarked: false, validationRow: true }, "validation"],
    [{ danger: true }, none, "danger"],
    [{ variant: "danger" }, none, "danger"],
  ] as const)("reads %j as %s", (action, facts, kind) => {
    expect(consentKindOf(action as never, facts)).toBe(kind);
  });

  it("leaves an ordinary choice and a Not until open to any service", () => {
    expect(consentKindOf({ variant: "primary" }, none)).toBeUndefined();
    expect(
      consentKindOf({ effect: { kind: "open", target: "settings" } } as never, none),
    ).toBeUndefined();
  });
});
