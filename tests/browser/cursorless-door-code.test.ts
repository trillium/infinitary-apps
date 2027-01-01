import { expect, test } from "vitest";
import { runCommandServerRequest } from "../../src/renderer/src/commandServer/runRequest";
import { latestPlacement } from "../../src/renderer/src/hats/hatAllocator";
import {
  command,
  drawHats,
  hatOn,
  installDoorPage,
  mount,
  noCommands,
  phraseBegins,
} from "./cursorlessDoorKit";

/**
 * Intent (FORK-25, approved part code-scopes): a block of code in the window
 * is a file in its language, so Cursorless's own language scopes, such as
 * "take funk" and "take key", select what they select in VS Code, with the
 * bundled grammars in a real Chromium layout.
 */

installDoorPage();

function takeScope(scopeType: Record<string, unknown>, hat: ReturnType<typeof hatOn>) {
  return command({
    name: "setSelection",
    target: { ...hat, modifiers: [{ type: "containingScope", scopeType }] },
  });
}

const FUNCTION = "function add(a) {\n  return a + 1;\n}";

test("take funk on a word of a fenced TypeScript block selects the whole function", async () => {
  mount(
    `<p>Prose around it.</p><pre class="language-ts"><code>${FUNCTION}\n\nconst other = 1;</code></pre>`,
  );
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [takeScope({ type: "namedFunction" }, hatOn("return"))],
    noCommands,
  );
  expect(answer).toMatchObject({ ran: true, message: "Done" });
  expect(window.getSelection()?.toString().replaceAll("\n\n", "\n")).toBe(FUNCTION);
});

test("the block is an editor of its own language and the prose stays in the page's", () => {
  mount(
    `<p>Prose around it.</p><pre class="language-py"><code>def add(a):\n    return a + 1</code></pre>`,
  );
  drawHats();
  const editors = latestPlacement()?.editors;
  expect(editors?.code?.map((editor) => editor.document.languageId)).toEqual(["python"]);
  expect(editors?.page?.document.getText()).toBe("Prose around it.");
});

/** Intent (FORK-61 review of FORK-25 part code-scopes, which names diffs): a crewmate's edit diff is a file in its path's language, made of its added and unchanged rows. */
test("an edit diff is an editor of its path's language, and its removed rows stay out of the file", () => {
  mount(
    `<p>Prose around it.</p><div data-crew-diff="" data-language="typescript"><div data-diff="context">function add(a) {</div><div data-diff="removed">  return a;</div><div data-diff="added">  return a + 1;</div><div data-diff="context">}</div></div>`,
  );
  drawHats();
  const editors = latestPlacement()?.editors;
  expect(editors?.code?.map((editor) => editor.document.languageId)).toEqual(["typescript"]);
  expect(editors?.code?.[0]?.document.getText()).toBe("function add(a) {\n  return a + 1;\n}");
  expect(editors?.page?.document.getText()).toContain("return a;");
});

/** Intent (FORK-1411): a block that names no bundled language is a plain-text file of its own, where language scopes find nothing. */
test("a block that names no bundled language is plain text, where language scopes find nothing", async () => {
  mount(`<pre class="language-cobol"><code>${FUNCTION}</code></pre>`);
  drawHats();
  expect(latestPlacement()?.editors.code?.map((editor) => editor.document.languageId)).toEqual([
    "plaintext",
  ]);
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [takeScope({ type: "namedFunction" }, hatOn("return"))],
    noCommands,
  );
  expect(answer.ran).toBe(false);
  expect(answer.message).toMatch(/function/i);
});

/** Intent (FORK-61 review): Talon's command, sent with the phrase's hats while the block is in a card the window's own scan does not read, still finds its language's grammar. */
test("a phrase's take funk loads the language of a hat that sits where the window's own scan no longer reads", async () => {
  const root = mount(`<pre class="language-py"><code>def add(a):\n    return a + 1</code></pre>`);
  const target = hatOn("return");
  const phrase = await phraseBegins();
  root.replaceChildren();
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [{ ...takeScope({ type: "namedFunction" }, target), usePrePhraseSnapshot: true }],
    noCommands,
    phrase,
  );
  expect(answer.message).not.toMatch(/language definition/i);
});

test("take key on a JSON block selects the key a hat's word names, and not its pair", async () => {
  mount(`<pre data-language="json"><code>{\n  "name": "x",\n  "size": 3\n}</code></pre>`);
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [takeScope({ type: "collectionKey" }, hatOn("size"))],
    noCommands,
  );
  expect(answer).toMatchObject({ ran: true });
  expect(window.getSelection()?.toString()).toBe('"size"');
});
