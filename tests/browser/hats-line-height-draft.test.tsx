import { DEFAULT_HATS, HATS_LINE_HEIGHT_MARK } from "@shared/hats";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { useShellStore } from "../../src/renderer/src/app/store";
import { ComposerField } from "../../src/renderer/src/design/core/ComposerField";
import { HatsOverlay } from "../../src/renderer/src/hats/HatsOverlay";
import { hasFramePages } from "../../src/renderer/src/hats/hatFrames";
import { applyHats, rescanHats, resetHats } from "../../src/renderer/src/hats/hatsState";
import { fakeBridge } from "./bridge";
import { freshHome } from "./freshHome";
import { DRAFT, DRAFT_LINES, draftLinesWithHats } from "./hatsDraft";
import { openSize } from "./window";
import "../../src/renderer/src/design/styles.css";

/**
 * Intent: FORK-910, the captain's "a line height toggle inside Infinitary to
 * make it so that the hats sit outside of the text" (docs/hats.md, "Line
 * height for hats"). A draft box refits to a change of spacing, and with no
 * card's or panel's page to answer, no later read finds the draft where it
 * ends up: the round that changed the spacing is the one that reads it, so
 * the hats it draws are where a fresh read of the window puts them. The
 * window always holds its panels' pages, whose answer reads the window again,
 * so tests/browser/hats-line-height.test.tsx cannot reach this; here the
 * overlay and the box stand alone in the page.
 */

let root: Root | null = null;

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  document.documentElement.removeAttribute(HATS_LINE_HEIGHT_MARK);
});

/**
 * The draft box as the message box sets it (VoiceInput), at the foot of a
 * column as the window holds it, so it grows upward and its words move with
 * each refit.
 */
function Draft() {
  const [value, setValue] = useState(DRAFT);
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        justifyContent: "flex-end",
        width: 640,
        height: 480,
        margin: "40px",
      }}
    >
      <div style={{ display: "flex" }}>
        <ComposerField
          messageField="main-message"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          lineCap={8}
          canSend
          style={{ flex: 1, fontSize: "var(--text-md)", lineHeight: "var(--leading-body)" }}
        />
      </div>
    </div>
  );
}

function draftBox(): HTMLTextAreaElement {
  const box = document.querySelector("textarea");
  if (!box) throw new Error("The page draws no draft box");
  return box;
}

const spaced = () => document.documentElement.hasAttribute(HATS_LINE_HEIGHT_MARK);
const height = () => draftBox().getBoundingClientRect().height;
/** Each hat's word and where the overlay draws it. */
const hatSpots = () =>
  [...document.querySelectorAll<HTMLElement>("[data-hats-overlay] [data-hat]")].map(
    (hat) => `${hat.dataset.hatWord} ${hat.style.left} ${hat.style.top}`,
  );

/** The hats as the last round drew them match a fresh read of the window, and each line of the draft wears one. */
async function hatsOnTheDraft(step: string): Promise<void> {
  // The round's hats reach the page with React's next commit.
  await act(async () => {});
  const drawn = hatSpots();
  await act(() => rescanHats(false));
  expect(drawn, step).toEqual(hatSpots());
  expect(draftLinesWithHats(draftBox())).toBe(DRAFT_LINES);
}

test("with no page to answer, the round that changes the spacing draws a draft's hats where its lines end up, as it turns on, grows with a bigger hat and turns off", async () => {
  // The window's own bridge over a fresh home: a bridge typed by hand lacks
  // each read the message box gains, such as the line enders', and a read
  // that throws while the box first draws is an unhandled error.
  const bridge = fakeBridge(freshHome());
  Object.assign(window, { infinitary: bridge.api });
  await openSize();
  // The faces the spacing measures (hatsLineHeight.ts) are loaded first, as a
  // window that has drawn its words has them, so a face that arrives late
  // moves no word between two reads.
  const tokens = getComputedStyle(document.documentElement);
  for (const face of ["--font-ui", "--font-text", "--font-mono"]) {
    await document.fonts.load(`100px ${tokens.getPropertyValue(face)}`, "Hg");
  }
  await document.fonts.ready;
  resetHats();
  applyHats(DEFAULT_HATS);
  // These checks are of the window's own hat spacing; the pane switch has its own tests (pane-shapes).
  useShellStore.setState({ hatsLineHeight: false, hatsPaneShapes: false });
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () =>
    root?.render(
      <>
        <Draft />
        <HatsOverlay />
      </>,
    ),
  );
  expect(hasFramePages()).toBe(false);
  await expect.poll(() => draftLinesWithHats(draftBox())).toBe(DRAFT_LINES);
  const tight = height();

  // Section: turned on, the box refits and each line's hat sits where the line now is.
  await act(async () => useShellStore.setState({ hatsLineHeight: true }));
  expect(spaced()).toBe(true);
  expect(height()).toBeGreaterThan(tight);
  await hatsOnTheDraft("turned on");

  // Section: a bigger hat spaces the lines further apart, and the hats follow.
  const roomy = height();
  await act(async () => applyHats({ ...DEFAULT_HATS, sizeAdjustment: 100 }));
  expect(height()).toBeGreaterThan(roomy);
  await hatsOnTheDraft("a bigger hat");

  // Section: turned off, the box gives the room back and the hats follow.
  await act(async () => useShellStore.setState({ hatsLineHeight: false }));
  expect(spaced()).toBe(false);
  expect(height()).toBe(tight);
  await hatsOnTheDraft("turned off");
  expect([...new Set(bridge.unanswered)]).toEqual([]);
});
