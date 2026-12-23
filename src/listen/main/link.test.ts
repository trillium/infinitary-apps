import { WINDOW_ASKS } from "@core/viewWindows";
import { CONNECTOR_EVERY_BUTTON } from "@shared/connector";
import { HOME_MOVE_REACH_DEVICES_CHANGE } from "@shared/homeMove";
import { SCREEN_PICTURES } from "@shared/screens";
import { describe, expect, it } from "vitest";
import { LISTEN_CHANGES } from "./link";

// docs/listen.md, "How it is built": Listen answers no ask meant for a window,
// so the main window stays the one asked however late Listen connects.

describe("LISTEN_CHANGES", () => {
  it("leaves out every change an ask is routed by to the newest connection listing it", () => {
    for (const name of [
      WINDOW_ASKS,
      HOME_MOVE_REACH_DEVICES_CHANGE,
      SCREEN_PICTURES,
      CONNECTOR_EVERY_BUTTON,
    ]) {
      expect(LISTEN_CHANGES).not.toContain(name);
    }
    expect(LISTEN_CHANGES.length).toBeGreaterThan(0);
  });
});
