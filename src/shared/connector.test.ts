import { describe, expect, it } from "vitest";
import { CONSENT_KINDS, connectorServiceViewSchema } from "./connector";
import { connectorThrough, throughName, throughOf } from "./through";

describe("a connected service's mark (docs/connector.md)", () => {
  it("reads back as the service's name, and the command's mark keeps its own", () => {
    expect(throughName(connectorThrough("zapier"))).toBe("zapier");
    expect(throughName("command")).toBe("infinitary-axi");
    expect(throughOf("connector:zapier")).toBe("connector:zapier");
    expect(throughOf("command")).toBe("command");
  });

  it("refuses a mark no name of ours makes", () => {
    expect(throughOf("connector:")).toBeUndefined();
    expect(throughOf("connector:two words")).toBeUndefined();
    expect(throughOf("window")).toBeUndefined();
    expect(throughOf(null)).toBeUndefined();
  });
});

describe("the connected services Settings lists", () => {
  it("keeps one grant per consent kind the captain's card names", () => {
    expect([...CONSENT_KINDS]).toEqual([
      "merge",
      "discard",
      "request_write",
      "allows",
      "validation",
      "required_action",
      "browser",
      "integration",
      "danger",
      "standing",
      "app",
      "secrets",
      "connector",
    ]);
  });

  it("reads a view and refuses an unnamed grant", () => {
    const view = {
      name: "zapier",
      state: "connected",
      paused: false,
      abilities: ["read"],
      grants: ["merge"],
      picks: [],
    };
    expect(connectorServiceViewSchema.parse(view).grants).toEqual(["merge"]);
    expect(() => connectorServiceViewSchema.parse({ ...view, grants: ["delete"] })).toThrow();
  });
});
