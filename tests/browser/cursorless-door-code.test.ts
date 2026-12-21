import { expect, test } from "vitest";
import { runCommandServerRequest } from "../../src/renderer/src/commandServer/runRequest";
import { latestPlacement } from "../../src/renderer/src/hats/hatAllocator";
import { command, drawHats, hatOn, installDoorPage, mount, noCommands } from "./cursorlessDoorKit";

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

test("a block that names no bundled language stays plain text, where language scopes find nothing", async () => {
  mount(`<pre class="language-cobol"><code>${FUNCTION}</code></pre>`);
  drawHats();
  expect(latestPlacement()?.editors.code).toEqual([]);
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [takeScope({ type: "namedFunction" }, hatOn("return"))],
    noCommands,
  );
  expect(answer.ran).toBe(false);
  expect(answer.message).toMatch(/function/i);
});

test("take key on a JSON block selects the pair a hat's word is the key of", async () => {
  mount(`<pre data-language="json"><code>{\n  "name": "x",\n  "size": 3\n}</code></pre>`);
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [takeScope({ type: "collectionKey" }, hatOn("size"))],
    noCommands,
  );
  expect(answer).toMatchObject({ ran: true });
  expect(window.getSelection()?.toString()).toContain("size");
});
