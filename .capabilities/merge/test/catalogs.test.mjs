// Intent: the captain's merge-helper spec, step 4 - "keys either side added stay; a key both
// sides changed takes upstream's value". Keys and strings are from src/shared/i18n/messages/en.
import assert from "node:assert/strict";
import { test } from "node:test";
import { mergeCatalog } from "../lib/catalogs.mjs";

const json = (o) => `${JSON.stringify(o, null, 2)}\n`;
const base = json({
  accountsAntigravityBusy: "This conversation is still working on its current turn.",
  accountsAntigravityEnded: "This Antigravity conversation has ended.",
  accountsAntigravityInstallLink: "Install Antigravity CLI",
});

test("keys either side added stay, in sorted order", () => {
  const ours = json({ ...JSON.parse(base), accountsAardvarkAdd: "Add a condition" });
  const theirs = json({ ...JSON.parse(base), accountsAntigravityLinkFaq: "Google's FAQ" });
  assert.deepEqual(Object.keys(JSON.parse(mergeCatalog(base, ours, theirs).text)), [
    "accountsAardvarkAdd",
    "accountsAntigravityBusy",
    "accountsAntigravityEnded",
    "accountsAntigravityInstallLink",
    "accountsAntigravityLinkFaq",
  ]);
});

test("a key both sides changed takes upstream's value", () => {
  const ours = json({ ...JSON.parse(base), accountsAntigravityEnded: "The fork's wording." });
  const theirs = json({ ...JSON.parse(base), accountsAntigravityEnded: "This conversation has ended." });
  assert.equal(JSON.parse(mergeCatalog(base, ours, theirs).text).accountsAntigravityEnded, "This conversation has ended.");
});

test("a key only the fork changed keeps the fork's value", () => {
  const ours = json({ ...JSON.parse(base), accountsAntigravityBusy: "Still working." });
  assert.equal(JSON.parse(mergeCatalog(base, ours, base).text).accountsAntigravityBusy, "Still working.");
});

test("a key upstream deleted stays and is listed, since the fork's code may still read it", () => {
  const upstreamDeleted = JSON.parse(base);
  delete upstreamDeleted.accountsAntigravityEnded;
  delete upstreamDeleted.accountsAntigravityBusy;
  const ours = json({ ...JSON.parse(base), accountsAntigravityBusy: "Still working." });
  const result = mergeCatalog(base, ours, json(upstreamDeleted));
  assert.deepEqual(JSON.parse(result.text), {
    accountsAntigravityBusy: "Still working.",
    accountsAntigravityEnded: "This Antigravity conversation has ended.",
    accountsAntigravityInstallLink: "Install Antigravity CLI",
  });
  assert.deepEqual(result.keptDeleted, ["accountsAntigravityEnded"]);
});

test("a key the fork deleted goes unless upstream changed it", () => {
  const forkDeleted = JSON.parse(base);
  delete forkDeleted.accountsAntigravityEnded;
  delete forkDeleted.accountsAntigravityBusy;
  const theirs = json({ ...JSON.parse(base), accountsAntigravityBusy: "Busy." });
  const merged = JSON.parse(mergeCatalog(base, json(forkDeleted), theirs).text);
  assert.deepEqual(merged, { accountsAntigravityBusy: "Busy.", accountsAntigravityInstallLink: "Install Antigravity CLI" });
});

test("a plural message only the fork changed keeps the fork's value, and one the fork deleted stays deleted", () => {
  const plural = (one, other) => ({ plural: "count", one, other });
  const pbase = json({ crewCount: plural("{count} crewmate", "{count} crewmates"), gone: plural("a", "b") });
  const ours = JSON.parse(pbase);
  ours.crewCount = plural("{count} agent", "{count} agents");
  delete ours.gone;
  const merged = JSON.parse(mergeCatalog(pbase, json(ours), pbase).text);
  assert.deepEqual(merged, { crewCount: plural("{count} agent", "{count} agents") });
});
