import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { focusedElementType } from "./focusedElementType";

/** Intent: FORK-860 part 1: in an input box other than a message box, "bring" and the like hand back to Talon to type, behind a setting that ships on; a secret box never takes typed words. */

class FakeElement {
  closest(_selector: string): unknown {
    return null;
  }
}
class FakeBox extends FakeElement {
  type = "text";
  constructor(private readonly attributes: string[] = []) {
    super();
  }
  hasAttribute(name: string) {
    return this.attributes.includes(name);
  }
}
class FakeTextArea extends FakeBox {}
class FakeInput extends FakeBox {
  constructor(type: string) {
    super();
    this.type = type;
  }
}
class FakeFrame extends FakeElement {
  closest(selector: string) {
    return selector.includes("data-card-body") ? this : null;
  }
}
class FakePage extends FakeElement {
  constructor(private readonly held: boolean) {
    super();
  }
  closest(selector: string) {
    return this.held && selector.includes("data-browser-page") ? this : null;
  }
}

describe("the focus the engine is told", () => {
  beforeEach(() => {
    vi.stubGlobal("HTMLTextAreaElement", FakeTextArea);
    vi.stubGlobal("HTMLInputElement", FakeInput);
    vi.stubGlobal("HTMLIFrameElement", FakeFrame);
    vi.stubGlobal("Element", FakeElement);
  });
  afterEach(() => vi.unstubAllGlobals());

  const ask = (element: unknown, on = true) => focusedElementType(element as Element | null, on);

  it("leaves the message box to the engine's own edits", () => {
    expect(ask(new FakeTextArea(["data-composer-field"]))).toBe("textEditor");
  });

  it.each([
    ["a card's find box", new FakeInput("search")],
    ["a one-line text box", new FakeInput("text")],
    ["a note box", new FakeTextArea()],
    ["a card's frame", new FakeFrame()],
  ])("hands %s back to Talon", (_name, element) => {
    expect(ask(element)).toBe("other");
  });

  it("hands focus inside the task browser's page to Talon and not focus outside it", () => {
    expect(ask(new FakePage(true))).toBe("other");
    expect(ask(new FakePage(false))).toBe("textEditor");
  });

  it("never hands a password box to Talon", () => {
    expect(ask(new FakeInput("password"))).toBe("textEditor");
  });

  it("has nowhere to type when a checkbox or the page has focus", () => {
    expect(ask(new FakeInput("checkbox"))).toBe("textEditor");
    expect(ask(null)).toBe("textEditor");
  });

  it("reports nothing with the setting off, as before it existed", () => {
    expect(ask(new FakeInput("search"), false)).toBeUndefined();
  });
});
