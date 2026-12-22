import type { Socket } from "node:net";
import { describe, expect, it, vi } from "vitest";
import { connectClient } from "../../../tests/helpers/connectionClient";
import { home } from "../../../tests/helpers/connectionHome";
import { dialHome } from "../devices/dial";

/**
 * SCR-1887: a link backed up by 32 MiB and no way to say what filled it. The cut for being behind
 * names what the home wrote to the device, by kind of frame (docs/connection.md, "Pacing and liveness").
 */
describe("the cut for being behind", () => {
  it("names the largest kinds of frame the home had written to the device", async () => {
    const problems: string[] = [];
    const limit = 64 * 1024;
    const at = await home({ maxBufferedBytes: limit, onProblem: (text) => problems.push(text) });
    const grant = await at.join("view", "Window");
    let socket: Socket | undefined;
    const window = await connectClient(grant, {
      open: async () => {
        const ws = await dialHome(grant);
        socket = (ws as unknown as { _socket: Socket })._socket;
        return ws;
      },
    });
    const pad = "p".repeat(20 * 1024);
    for (let n = 0; n < 3; n++) at.events.emit("inf:event", { type: "firstmate_reply", text: pad });
    await vi.waitFor(() => expect(window.pushes).toHaveLength(3));
    // A window that then reads nothing, as one on a stalled link, so what the home writes piles up.
    socket?.pause();
    for (let n = 0; n < 12; n++)
      at.events.emit("inf:event", { type: "firstmate_reply", text: pad });
    await vi.waitFor(() => expect(problems.join("\n")).toMatch(/as behind/));
    expect(problems.join("\n")).toMatch(
      /cut a view connection .* as behind: .*; written so far: inf:event \d+\.\d MiB in \d+ frames/,
    );
    await window.close().catch(() => {});
  });
});
