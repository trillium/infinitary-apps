import type { Socket } from "node:net";
import { describe, expect, it, vi } from "vitest";
import { connectClient } from "../../../tests/helpers/connectionClient";
import { changed, home } from "../../../tests/helpers/connectionHome";
import { dialHome } from "../devices/dial";

/**
 * What the home counts of what it wrote to each device (docs/connection.md, "Pacing and
 * liveness"), from SCR-1887: a link backed up by 32 MiB and no way to say what filled it.
 */
describe("the bytes the home wrote to a device, by kind of frame", () => {
  it("counts each push under its channel and each answer as a result", async () => {
    const at = await home();
    const grant = await at.join("view", "Window");
    const window = await connectClient(grant);
    changed(at.events);
    changed(at.events);
    await vi.waitFor(() => expect(window.pushes).toHaveLength(2));
    // The stand-in core refuses it; a refusal is an answer, and counts as one.
    await window.invoke("inf:app:healthcheck", []).catch(() => {});

    const mine = at.connection.sentBytes().find((sent) => sent.deviceId === grant.deviceId);
    const pushed = Buffer.byteLength(
      JSON.stringify({ t: "push", seq: 1, channel: "inf:models:changed", payload: { ok: true } }),
    );
    expect(mine?.role).toBe("view");
    expect(mine?.kinds["inf:models:changed"]).toEqual({ bytes: 2 * pushed, frames: 2 });
    expect(mine?.kinds["result"]?.frames).toBe(1);
    await window.close();
  });

  it("names the largest kinds when it cuts a device for being behind", async () => {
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
    // A window that reads nothing, as one on a stalled link, so what the home writes piles up.
    socket?.pause();
    const pad = "p".repeat(20 * 1024);
    for (let n = 0; n < 12; n++)
      at.events.emit("inf:event", { type: "firstmate_reply", text: pad });
    await vi.waitFor(() => expect(problems.join("\n")).toMatch(/as behind/));
    expect(problems.join("\n")).toMatch(/cut view .* as behind.*written so far: inf:event /);
    await window.close().catch(() => {});
  });
});
