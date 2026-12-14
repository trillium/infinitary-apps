// Intent: merge-helper spec, step 5 - a translated docs page takes upstream's text and the
// fork's own additions are spliced back in. Text is from docs-site/src/content/docs/de/projects.md.
import assert from "node:assert/strict";
import { test } from "node:test";
import { spliceDoc } from "../lib/docs.mjs";

const front = (hash) => `---\ntitle: Projekte\nsource:\n  "#how-changes-reach-your-project":\n    "${hash}"\n---\n`;
const tail = [
  "Ein Projekt, das nur auf diesem Computer liegt, bietet allein **Lokal zusammenführen**.",
  "",
  "Wenn eine Änderung bereit ist, bringt dir ihr Crewmitglied eine Karte zum Zusammenführen.",
  "Die Schaltfläche der Karte sagt, was sie tut.",
  "",
].join("\n");
const forkBlock = [
  "Ist das Projekt dein Fork eines anderen Projekts, bietet **Target project** **Original project**, **My fork** und **Bei jeder Änderung fragen**.",
  "**My fork** behält Änderungen in deinem Fork.",
  "",
].join("\n");

test("a paragraph the fork added lands after the same preceding lines in upstream's page", () => {
  const base = front("5d43118fa2735990") + tail;
  const ours = front("5d43118fa2735990") + tail.replace("Wenn eine", `${forkBlock}\nWenn eine`).replace("\n\n\nWenn", "\n\nWenn");
  const theirs = front("ef0a72ad78e9cadc") + tail.replace("Die Schaltfläche der Karte sagt, was sie tut.", "Die Schaltfläche der Karte sagt, was sie tut, etwa **Pull Request zusammenführen**.");
  const { text, notes } = spliceDoc(base, ours, theirs);
  assert.deepEqual(notes, []);
  assert.equal(
    text,
    front("ef0a72ad78e9cadc") +
      [
        "Ein Projekt, das nur auf diesem Computer liegt, bietet allein **Lokal zusammenführen**.",
        "",
        forkBlock.trimEnd(),
        "",
        "Wenn eine Änderung bereit ist, bringt dir ihr Crewmitglied eine Karte zum Zusammenführen.",
        "Die Schaltfläche der Karte sagt, was sie tut, etwa **Pull Request zusammenführen**.",
        "",
      ].join("\n"),
  );
});

test("a fork insertion whose anchor upstream removed is reported, not guessed", () => {
  const base = front("a") + tail;
  const ours = front("a") + tail.replace("Wenn eine", `${forkBlock}\nWenn eine`);
  const theirs = `${front("b")}Ein ganz neuer Absatz.\n`;
  const { notes } = spliceDoc(base, ours, theirs);
  assert.equal(notes.length, 1);
  assert.equal(notes[0].kind, "fork-insertion-not-found");
});

test("a fork edit whose removed lines repeat on upstream's page is reported, not placed by guess", () => {
  const step = ["Wähle **Speichern**.", "Danach schließt sich das Fenster."];
  const base = `${front("a")}${[...step, "", "Weiter.", "", ...step, ""].join("\n")}`;
  const ours = base.replace("Danach schließt sich das Fenster.", "Danach schließt sich das Fenster **sofort**.");
  const { notes, text } = spliceDoc(base, ours, front("b") + base.slice(front("a").length));
  assert.equal(notes.length, 1);
  assert.equal(notes[0].kind, "fork-edit-ambiguous");
  assert.equal(text.includes("**sofort**"), false);
});
