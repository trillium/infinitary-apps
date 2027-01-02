import type { Appearance, ShellPreferences } from "@shared/preferences";
import { expect, test } from "vitest";
import { cdp, page, server, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { answerStack, bodyDrawn, inCardBody, inShown, showCard, stageAtRest } from "./stack";
import { openWindow } from "./window";

// The card-maximize journey's promise, "its reading place intact": Maximize keeps the part being read in view.
// A part only partly in view above the card's top edge must not become that place when two columns and the side thread open,
// and a part that stands whole in view must stay in view even when Maximize lands it at the foot of a column.

const TITLE = "Compare the two release plans";
const PARTS = 60;
const BODY =
  `<p>I recommend the second plan: it keeps billing and login in one release.</p>` +
  `<fieldset><legend>Which plan should ship?</legend>` +
  `<label><input type="radio" name="plan" value="one"> Ship Tuesday</label>` +
  `<label><input type="radio" name="plan" value="two"> Wait a week</label>` +
  `<label><input type="radio" name="plan" value="else" data-inf-write-in> Something else</label></fieldset>` +
  Array.from(
    { length: PARTS },
    (_, n) =>
      `<p data-part="${n + 1}">Part ${n + 1}. The first plan ships the login fix on Tuesday, and the second waits a week for the billing review so both land together.</p>`,
  ).join("");

const body = () => inShown("[data-card-body]");
const away = () => document.documentElement.hasAttribute("data-card-bars-away");

const LOG: string[] = [];
let t0 = 0;
const say = (w: string) => LOG.push(`${Math.round(performance.now() - t0)} ${w}`);
function trace(): void {
  const real = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop") as PropertyDescriptor;
  Object.defineProperty(Element.prototype, "scrollTop", {
    configurable: true,
    get() { return real.get?.call(this); },
    set(v: number) {
      const was = real.get?.call(this);
      real.set?.call(this, v);
      if (this instanceof HTMLElement && this.matches("[data-card-body]"))
        say(`write ${was} -> ${v} = ${real.get?.call(this)} by ${(new Error().stack ?? "").split("\n").slice(2, 5).map((l) => l.trim().replace(/\(.*\/([^/?]+)\?[^:]*(:\d+).*/, "$1$2")).join(" < ")}`);
    },
  });
  window.addEventListener("message", (e) => {
    const d = e.data?.payload ?? e.data;
    if (JSON.stringify(e.data ?? "").includes("magazine-place")) say(`message ${JSON.stringify(e.data).slice(0, 160)} ${typeof d}`);
  }, true);
}
let last = "";
function watch(): void {
  const b = body();
  const f = b?.querySelector("iframe");
  if (b && f) {
    const now = `top ${b.scrollTop} body ${b.clientWidth}x${b.clientHeight}/${b.scrollHeight} pad ${getComputedStyle(b).paddingRight} frame ${f.clientWidth}x${f.clientHeight} cols ${b.querySelector("[data-magazine-columns]") !== null} lead ${b.querySelector<HTMLElement>("[data-card-lead]")?.offsetHeight} away ${document.documentElement.hasAttribute("data-card-bars-away")}`;
    if (now !== last) say(now);
    last = now;
  }
  requestAnimationFrame(watch);
}


test("a part that starts in view stays in view when Maximize turns two columns on", {
  timeout: 240000,
}, async () => {
  const home = subscribed(await seededHome({ title: TITLE, body: BODY }));
  const bridge = fakeBridge(home);
  answerStack(bridge, home);
  const read = home["inf:settings:appearance:get"] as Appearance;
  const appearance: Appearance = { ...read, defaultCardSize: "usual" };
  const prefs = home["inf:shell:preferences"] as ShellPreferences;
  bridge.answer("inf:settings:appearance:get", () => appearance);
  bridge.answer("inf:shell:preferences", () => ({ ...prefs, appearance }));
  bridge.answer("inf:window:control", { maximized: false });
  await page.viewport(1280, 820);
  if (import.meta.env.VITE_LIKE === "main") {
    const sheet = document.createElement("style");
    sheet.textContent = "[data-card-body]:has([data-magazine-columns]) { padding-inline-end: calc(140px - var(--bar-room)) !important }";
    document.head.append(sheet);
  }
  await openWindow(bridge);
  await showCard(TITLE);
  await bodyDrawn(TITLE);
  await stageAtRest();
  trace();
  watch();
  await (cdp() as unknown as { send: (m: string, p: object) => Promise<unknown> }).send("Emulation.setCPUThrottlingRate", { rate: Number(import.meta.env.VITE_RATE ?? 1) });

  const frame = () => inShown("[data-card-body] iframe") as HTMLIFrameElement;
  const usualWidth = Math.round(frame().getBoundingClientRect().width);
  const edge = () => body().getBoundingClientRect().top - frame().getBoundingClientRect().top;
  const partBounds = (part: number) =>
    inCardBody(
      TITLE,
      (n) => {
        const rect = (
          document.querySelector(`[data-part="${n}"]`) as Element
        ).getBoundingClientRect();
        return { top: rect.top, bottom: rect.bottom };
      },
      part,
    );
  // Leave only the last 6 px of part 8 above the body's edge, so part 9 is the first part that starts in view.
  const eighth = await partBounds(8);
  body().scrollTop +=
    frame().getBoundingClientRect().top + eighth.bottom - (body().getBoundingClientRect().top + 6);
  await new Promise((done) => setTimeout(done, 300));
  expect((await partBounds(8)).bottom).toBeGreaterThan(edge());
  const reading = await inCardBody(
    TITLE,
    (top) =>
      Number(
        [...document.querySelectorAll<HTMLElement>("[data-part]")].find(
          (part) => part.getBoundingClientRect().top >= top - 1,
        )?.dataset.part ?? 0,
      ),
    edge(),
  );
  expect(reading).toBe(9);

  const startsInView = async (part: number) => {
    const scroller = body();
    const pageElement = scroller.querySelector("iframe");
    if (!pageElement) return false;
    const top = scroller.getBoundingClientRect().top - pageElement.getBoundingClientRect().top;
    const at = (await partBounds(part)).top;
    return at >= top - 1 && at <= top + scroller.clientHeight;
  };
  await userEvent.click(inShown("[data-card-size-toggle]"));
  await stageAtRest();
  await expect
    .poll(
      () => inCardBody(TITLE, () => document.documentElement.getAttribute("data-inf-columns")),
      {
        timeout: 15_000,
      },
    )
    .toBe("");
  await expect.poll(() => startsInView(reading), { timeout: 5000 }).toBe(true);
  expect(away()).toBe(false);

  say("-- restore pressed");
  // Restore, then scroll so part 8 stands whole at the top of the card: it must stay in view when
  // Maximize turns two columns on, even where it lands at the foot of the left column.
  await userEvent.click(inShown("[data-card-size-toggle]"));
  await stageAtRest();
  await expect
    .poll(() => inCardBody(TITLE, () => document.documentElement.getAttribute("data-inf-columns")))
    .toBeNull();
  say("-- restored, columns off");
  const eighthTop = (await partBounds(8)).top;
  body().scrollTop += eighthTop - (edge() + 4);
  await new Promise((done) => setTimeout(done, 300));
  expect((await partBounds(8)).top).toBeGreaterThan(edge());
  say(`-- part 8 at ${(await partBounds(8)).top - edge()} under the edge; maximize pressed`);
  await userEvent.click(inShown("[data-card-size-toggle]"));
  await stageAtRest();
  await expect
    .poll(
      () => inCardBody(TITLE, () => document.documentElement.getAttribute("data-inf-columns")),
      { timeout: 15_000 },
    )
    .toBe("");
  say("-- columns on");
  await new Promise((done) => setTimeout(done, 5000));
  const held = await startsInView(8);
  const near = await inCardBody(TITLE, () => [...document.querySelectorAll<HTMLElement>("[data-part]")].map((part) => [Number(part.dataset.part), Math.round(part.getBoundingClientRect().top), Math.round(part.getBoundingClientRect().left)]).slice(0, 30));
  say(`-- in view ${held}, edge ${edge()}, body ${body().clientHeight}, parts ${JSON.stringify(near)}`);
  await server.commands.writeFile("./zz-trace.txt", LOG.map((line) => line.replace(/http:[^ ]*\/([^/ ?]+)(\?[^: ]*)?:/g, "$1:")).join("\n"));
  expect(held).toBe(true);
});
