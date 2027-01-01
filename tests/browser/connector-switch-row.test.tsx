import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { ConnectorSwitchRow } from "../../src/renderer/src/settings/ConnectorSwitchRow";
import { shown } from "./devicesTab";

// Intent: the captain asked that the batch tool pair sit "behind a setting on
// by default" (FORK-1123 live-validation scenario settings-row): the row shows
// on when the read answers on, pressing it asks to turn off, and a home that
// refuses the read shows no row.

function mount(
  read: () => Promise<{ on: boolean }>,
  set: (on: boolean) => Promise<{ on: boolean }>,
) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  root.render(
    <ConnectorSwitchRow
      name="batch"
      title="Let programs read and finish many cards at once"
      note="A note"
      changed={[]}
      read={read}
      set={set}
    />,
  );
  return {
    host,
    close: () => {
      root.unmount();
      host.remove();
    },
  };
}

test("the row shows on, and pressing it asks for off and shows off", async () => {
  const sent: boolean[] = [];
  const { close } = mount(
    () => Promise.resolve({ on: true }),
    (on) => {
      sent.push(on);
      return Promise.resolve({ on });
    },
  );
  try {
    const row = await shown('[data-connector-batch="on"]');
    await userEvent.click(row.querySelector('[role="switch"]') as HTMLElement);
    await shown('[data-connector-batch="off"]');
    expect(sent).toEqual([false]);
  } finally {
    close();
  }
});

test("a press shows at once, and one the home refuses goes back with its reason", async () => {
  let refuse = (_: Error) => {};
  const { host, close } = mount(
    () => Promise.resolve({ on: true }),
    () =>
      new Promise((_, reject) => {
        refuse = reject;
      }),
  );
  try {
    const row = await shown('[data-connector-batch="on"]');
    await userEvent.click(row.querySelector('[role="switch"]') as HTMLElement);
    await shown('[data-connector-batch="off"]');
    refuse(new Error("The first mate's computer is out of reach"));
    await shown('[data-connector-batch="on"]');
    await expect
      .poll(() => host.querySelector('[role="alert"]')?.textContent)
      .toContain("The first mate's computer is out of reach");
  } finally {
    close();
  }
});

test("a home that refuses the read shows no row", async () => {
  let asked = false;
  const { host, close } = mount(
    () => {
      asked = true;
      return Promise.reject(new Error("unknown channel"));
    },
    () => Promise.reject(new Error("unknown channel")),
  );
  try {
    await expect.poll(() => asked).toBe(true);
    await new Promise((frame) => requestAnimationFrame(() => requestAnimationFrame(frame)));
    expect(host.querySelector("[data-connector-batch]")).toBeNull();
  } finally {
    close();
  }
});
