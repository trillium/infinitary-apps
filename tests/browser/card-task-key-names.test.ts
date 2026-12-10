import { FRAME_BRIDGE_VERSION } from "@shared/plugins/bridge";
import { frameCsp } from "@shared/plugins/containment";
import { buildFrameDocument } from "@shared/plugins/frameDocument";
import { expect, test } from "vitest";
import { commands } from "vitest/browser";

/**
 * FORK-89's approved plan, the Task keys setting: a card body's keys are
 * drawn with their project's name while the host's `tasks` message says
 * `named`, a key written as that name and a number links as the stored key
 * does (`labels`), and a key already linked is redrawn when the setting turns.
 * The body goes through the real bridge script and frame document in a
 * sandboxed frame, and the test plays the host as a card's mount does.
 */

const BODY = `
  <p id="stored">Done in LIGH-4 and waits on SCR-7.</p>
  <p id="written">See Lighthouse-5, and lighthouse–6 too, but not lighthouse-9.</p>`;

async function mount(name: string, tasks: Record<string, unknown>) {
  const frame = document.createElement("iframe");
  frame.name = name;
  frame.setAttribute("sandbox", "allow-scripts");
  frame.style.cssText = "width:600px;height:400px;border:0";
  addEventListener("message", (event) => {
    if (event.source !== frame.contentWindow) return;
    const data = event.data as { type: string; document?: unknown };
    if (data.type !== "ready") return;
    frame.contentWindow?.postMessage(
      { fm: FRAME_BRIDGE_VERSION, type: "keys", pictures: true, escape: false },
      "*",
    );
    frame.contentWindow?.postMessage({ fm: FRAME_BRIDGE_VERSION, type: "tasks", ...tasks }, "*");
    frame.contentWindow?.postMessage(
      { fm: FRAME_BRIDGE_VERSION, type: "initialize", document: data.document },
      "*",
    );
  });
  frame.srcdoc = buildFrameDocument({
    csp: frameCsp([]),
    theme: "dark",
    style: "body{font:14px sans-serif;color:#ddd;background:#111}",
    html: BODY,
    script: "",
  });
  document.body.replaceChildren(frame);
  return frame;
}

function inFrame<T>(name: string, read: () => T): Promise<T> {
  return commands.evaluateInFrame(name, read.toString()) as Promise<T>;
}

/** Each linked key as drawn: its stored key, its project part's words and the name a reader hears. */
function drawn(name: string) {
  return inFrame(name, () =>
    [...document.querySelectorAll("span[data-inf-key]")].map((key) => ({
      stored: key.getAttribute("data-inf-key"),
      project: key.querySelector('[data-inf-key-part="project"]')?.textContent,
      number: key.querySelector('[data-inf-key-part="number"]')?.textContent,
      heard: key.querySelector("a")?.getAttribute("aria-label"),
    })),
  );
}

const LABELS = { LIGH: "lighthouse", SCR: "scratch" };

test("a named setting draws each linked key's project part as the project's name and links written names", async () => {
  await mount("names-on", {
    keys: ["LIGH-4", "LIGH-5", "LIGH-6"],
    labels: LABELS,
    named: true,
  });
  await expect
    .poll(() => drawn("names-on"))
    .toEqual([
      { stored: "LIGH-4", project: "lighthouse", number: "-4", heard: "lighthouse-4" },
      { stored: "LIGH-5", project: "lighthouse", number: "-5", heard: "lighthouse-5" },
      { stored: "LIGH-6", project: "lighthouse", number: "-6", heard: "lighthouse-6" },
    ]);
  // SCR-7 is no recorded task of the body and lighthouse-9 names none: both stay words.
  expect(await inFrame("names-on", () => document.getElementById("stored")?.textContent)).toBe(
    "Done in lighthouse-4 and waits on SCR-7.",
  );
  expect(await inFrame("names-on", () => document.getElementById("written")?.textContent)).toBe(
    "See lighthouse-5, and lighthouse-6 too, but not lighthouse-9.",
  );
});

test("without named, keys keep their short codes though written names still link", async () => {
  await mount("names-off", { keys: ["LIGH-4", "LIGH-5"], labels: LABELS });
  await expect
    .poll(() => drawn("names-off"))
    .toEqual([
      { stored: "LIGH-4", project: "LIGH", number: "-4", heard: "LIGH-4" },
      { stored: "LIGH-5", project: "LIGH", number: "-5", heard: "LIGH-5" },
    ]);
});

test("turning the setting on redraws a key already linked, and off draws its short code again", async () => {
  const frame = await mount("names-turn", { keys: ["LIGH-4"], labels: LABELS });
  await expect
    .poll(() => drawn("names-turn"))
    .toEqual([{ stored: "LIGH-4", project: "LIGH", number: "-4", heard: "LIGH-4" }]);
  const tell = (message: Record<string, unknown>) =>
    frame.contentWindow?.postMessage(
      { fm: FRAME_BRIDGE_VERSION, type: "tasks", keys: ["LIGH-4"], ...message },
      "*",
    );
  tell({ labels: LABELS, named: true });
  await expect
    .poll(() => drawn("names-turn"))
    .toEqual([{ stored: "LIGH-4", project: "lighthouse", number: "-4", heard: "lighthouse-4" }]);
  tell({ labels: LABELS });
  await expect
    .poll(() => drawn("names-turn"))
    .toEqual([{ stored: "LIGH-4", project: "LIGH", number: "-4", heard: "LIGH-4" }]);
});
