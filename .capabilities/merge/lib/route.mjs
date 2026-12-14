// The hunk router: labels each hunk of the hand files a merge left, writes only the ones the rules and the local model both call safe,
// and hands a work list and a review list to a stronger model. Nothing the local model proposes is written into a file.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readHunks, replaceHunks } from "./hunks.mjs";
import { rulesReasons, writeByRule } from "./threeway.mjs";

/**
 * Label one hunk. The rules and the local model each give an answer; the hunk is safe only when the script can write it by the
 * plain rule, the rules find no reason for judgment and the model says SAFE. Every other hunk lists why.
 */
export async function labelHunk(h, model) {
  if (h.base === null) return { label: "judgment", reasons: ["the markers carry no base section"] };
  const reasons = rulesReasons(h);
  const draft = writeByRule(h);
  if (draft === null) reasons.push("the plain rule cannot write this hunk exactly");
  if (reasons.length > 0) return { label: "judgment", reasons, draft };
  if (!model) return { label: "judgment", reasons: ["the local model is not available to agree"], draft };
  const asked = await model.label(h, draft);
  if (asked.answer !== "safe") return { label: "judgment", reasons: [`the local model said ${asked.answer}${asked.text ? ` (${asked.text})` : ""}`], draft };
  return { label: "safe", reasons: [], draft };
}

/**
 * Routes the given files, which hold diff3 conflict markers. Safe hunks are written unless dryRun; the others keep their markers.
 * A file whose last hunk was written has no markers left and is listed in resolvedFiles for `finish` to stage.
 */
export async function routeFiles({ root, files, model, modelNote = null, propose = true, dryRun = false }) {
  const written = [];
  const workList = [];
  const reviewList = [];
  const resolvedFiles = [];
  for (const file of files) {
    const path = join(root, file);
    const text = readFileSync(path, "utf8");
    const hunks = readHunks(text);
    const resolutions = new Map();
    for (const raw of hunks) {
      const h = { ...raw, file };
      const labeled = await labelHunk(h, model);
      const shown = { file, hunk: h.index, base: h.base, fork: h.fork, upstream: h.upstream };
      if (labeled.label === "safe") {
        resolutions.set(h.index, labeled.draft);
        written.push({ file, hunk: h.index });
        reviewList.push({ ...shown, by: "script", lines: labeled.draft });
        continue;
      }
      const item = { ...shown, reasons: labeled.reasons };
      if (propose && model && !model.failure && h.base !== null) {
        const p = await model.propose(h);
        item.proposal = p;
        // A proposal is shown to the reviewer next to the hunk; the markers stay in the file.
        reviewList.push({ ...shown, by: "local model", lines: p.lines, passesChecks: p.passesChecks, failedChecks: p.failedChecks, tries: p.tries, error: p.error });
      }
      workList.push(item);
    }
    if (resolutions.size > 0 && !dryRun) {
      const next = replaceHunks(text, resolutions);
      writeFileSync(path, next);
      if (resolutions.size === hunks.length) resolvedFiles.push(file);
    }
  }
  return {
    model: model ? model.model : null,
    modelNote: model?.failure ?? modelNote,
    summary: { hunks: written.length + workList.length, written: written.length, workList: workList.length, proposals: reviewList.filter((r) => r.by === "local model").length, resolvedFiles: resolvedFiles.length },
    written,
    resolvedFiles,
    workList,
    reviewList,
  };
}
