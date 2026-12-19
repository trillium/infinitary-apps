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
  // The captain's ask (FORK-663, FORK-696): each kind opens on a grant of its own. Saved grants,
  // the program command and an agent's edit of the file all spell these names, so none may change.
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
      "spend",
      "account",
      "install",
      "stop",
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
