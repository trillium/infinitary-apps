import { describe, expect, it } from "vitest";
import { consentKindsOf, windowOnlyReason } from "./grants";

/** docs/connector.md, "Consents": each consent kind is read from the button's typed effect and flags. */
const none = { allowsMarked: false, validationRow: false, stepCard: false };

describe("which consent a button asks for", () => {
  it.each([
    [{ effect: { kind: "merge", after: "close" } }, none, "merge"],
    [{ effect: { kind: "settle", mode: "discard" } }, none, "discard"],
    [{ effect: { kind: "request_write", ask: "w1" } }, none, "request_write"],
    [{ effect: { kind: "request_write", ask: "w1", integration: "task" } }, none, "integration"],
    [{ effect: { kind: "open", target: "browser" } }, none, "browser"],
    [{ effect: { kind: "open", target: "settings" } }, none, "app"],
    // The move-back card's Stay decides what the app spends.
    [{ effect: { kind: "host", op: "decline-move-back" } }, none, "spend"],
    [{ effect: { kind: "host", op: "keep-sandbox" } }, none, "spend"],
    [{ effect: { kind: "host", op: "leave-sandbox" } }, none, "app"],
    [{ effect: { kind: "host", op: "cloud-to-computer" } }, none, "app"],
    // The captain's ask that each of these be a consent of its own (FORK-696).
    [{ effect: { kind: "host", op: "allow-cost", arg: "t1" } }, none, "spend"],
    [{ effect: { kind: "host", op: "use-saved-reset", arg: "a1" } }, none, "spend"],
    [{ effect: { kind: "host", op: "switch-claude-account", arg: "a1" } }, none, "account"],
    [{ effect: { kind: "host", op: "use-setup-token", arg: "a1" } }, none, "account"],
    [{ effect: { kind: "host", op: "add-plugin", arg: "p1" } }, none, "install"],
    [{ effect: { kind: "host", op: "update-computer", arg: "c1" } }, none, "install"],
    [{ effect: { kind: "host", op: "stop-task", arg: "t1" } }, none, "stop"],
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

  it("leaves an ordinary choice open to any service", () => {
    expect(consentKindsOf({ variant: "primary" }, none)).toEqual([]);
  });

  it("asks for every kind a button carries, so a danger Merge needs both grants", () => {
    expect(
      consentKindsOf({ effect: { kind: "merge", after: "close" }, danger: true } as never, none),
    ).toEqual(["merge", "danger"]);
  });

  it("reads every press on a required-action step card as that kind, a Decline included", () => {
    expect(consentKindsOf({}, { ...none, stepCard: true })).toEqual(["required_action"]);
  });

  // Agreeing sends a project's code to a cloud account from then on, so no consent a program holds covers it.
  it("keeps the yes to a project's code in the cloud for the person's own press", () => {
    expect(windowOnlyReason({ effect: { kind: "host", op: "allow-cloud", arg: "r1|a1" } })).toBe(
      "setting",
    );
  });
});
