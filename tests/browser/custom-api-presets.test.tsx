import type { CustomApiConnectInput, CustomApiConnectResult } from "@shared/customApi";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { CustomApiForm } from "../../src/renderer/src/accounts/CustomApiForm";
import { fakeBridge } from "./bridge";
import { button, shown } from "./devicesTab";

// FORK-471, part local-server-presets: a preset fills the name, the address, Chat
// Completions and no key, and every line it adds starts Free and kept to Simple
// work only (docs/custom-api.md, "Presets").

const LISTED: CustomApiConnectResult = {
  listed: [{ id: "qwen3-4b", context: 32_768 }],
};

test("the llama.cpp preset fills the form, and the line it adds is sent Free and Simple work only", async () => {
  const bridge = fakeBridge({
    "inf:accounts:custom:profiles": [],
    "inf:accounts:custom:address": {
      destination: "http://localhost:9931/v1",
      network: "local",
    },
    "inf:accounts:custom:connect": () => LISTED,
  });
  Object.defineProperty(window, "infinitary", { configurable: true, value: bridge.api });
  const mount = document.createElement("div");
  document.body.append(mount);
  const root = createRoot(mount);
  try {
    root.render(<CustomApiForm onClose={() => root.render(null)} />);
    await shown(".fm-custom-body");
    await userEvent.click(button(mount, "llama.cpp server"));

    const name = mount.querySelector<HTMLInputElement>("input[id$='-label']");
    const address = mount.querySelector<HTMLInputElement>("input[id$='-address']");
    expect(name?.value).toBe("llama.cpp server");
    expect(address?.value).toBe("http://localhost:9931/v1");
    // The port's other value is said beside the address.
    expect(
      [...mount.querySelectorAll("p.fm-custom-hint")].some((note) =>
        note.textContent?.includes("8080"),
      ),
    ).toBe(true);
    // Plain HTTP still needs its own approval, so nothing was sent yet.
    await expect.poll(() => mount.textContent).toContain("Approve unencrypted HTTP first");
    expect(bridge.requests("inf:accounts:custom:connect")).toEqual([]);

    const approval = [...mount.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].find(
      (box) => box.closest("label")?.textContent?.startsWith("Send over unencrypted HTTP"),
    );
    if (!approval) throw new Error("No HTTP approval in the form");
    await userEvent.click(approval);
    await userEvent.click(button(mount, "Fetch from server"));
    await expect.poll(() => bridge.requests("inf:accounts:custom:connect").length).toBe(1);

    await userEvent.click(button(mount, "Add 1 shown"));
    await userEvent.click(button(mount, "Fetch again"));
    await expect.poll(() => bridge.requests("inf:accounts:custom:connect").length).toBe(2);
    const [sent] = bridge.requests("inf:accounts:custom:connect")[1] as [CustomApiConnectInput];
    expect(sent.protocol).toBe("openai-completions");
    expect(sent.noKey).toBe(true);
    expect(sent.simpleOnlyModels).toEqual(["qwen3-4b"]);
    expect(sent.models[0]?.cost).toEqual({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
  } finally {
    root.unmount();
    mount.remove();
  }
});
