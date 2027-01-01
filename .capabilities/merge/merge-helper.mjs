#!/usr/bin/env node
// The fork's nightly upstream merge helper. Fork-only tooling: it never goes upstream.
// Usage and the steps it runs are in README.md in this folder.
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mergeCatalog } from "./lib/catalogs.mjs";
import { entriesTouching, entryPaths, hasConflictMarkers, parseConflicts } from "./lib/conflicts.mjs";
import { spliceDoc } from "./lib/docs.mjs";
import { makeGit, run } from "./lib/git.mjs";
import { DEFAULT_HOST, DEFAULT_MODEL, localModel } from "./lib/local.mjs";
import { routeFiles } from "./lib/route.mjs";
import { presentAnchors, survivalAll } from "./lib/survival.mjs";
import { train, trainingCommits } from "./lib/train.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const CATALOG = /^src\/shared\/i18n\/messages\/[^/]+\/[^/]+\.json$/;
const DOCS_ROOT = "docs-site/src/content/docs";
/**
 * Step 3's first command: it rewrites the fork's English-only lists against the merge's upstream side, so the message
 * check the generators run lets a language lack only what the merged fork has and upstream does not.
 */
const ENGLISH_ONLY_REFRESH = "scripts/refresh-english-only.ts";
const ENGLISH_ONLY_LISTS = ".capabilities/english-only";
/** Then the list of upstream's code files the size check leaves alone, rewritten from the merge's upstream side. */
const UPSTREAM_FILES_REFRESH = "scripts/refresh-upstream-files.ts";
const UPSTREAM_FILES_LIST = ".capabilities/upstream-code-files.txt";
/** Then the upstream release the fork's phone builds take their version and Home Screen name from. */
const UPSTREAM_RELEASE_REFRESH = "scripts/refresh-upstream-release.ts";
const UPSTREAM_RELEASE_RECORD = "ios/Infinitary/UpstreamRelease.xcconfig";
/** The generators of step 3, in the order they must run: the phone's strings first, since the rest read them. */
const GENERATORS = [
  ["script", "generate:messages"],
  ["script", "generate:contract"],
  ["command", "node scripts/generate-phone-cards.ts"],
  ["command", "node scripts/generate-phone-settings.ts"],
  ["command", "node scripts/generate-phone-theme.ts"],
  ["command", "node scripts/generate-phone-scene.ts"],
  ["command", "node scripts/generate-phone-conversation.ts"],
  ["command", "node scripts/generate-runbook-parts.ts"],
];

function parseArgs(argv) {
  const opts = { command: argv[0] ?? "run", train: [], out: null, upstream: null };
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--upstream") opts.upstream = argv[++i];
    else if (a === "--fetch") opts.fetch = true;
    else if (a === "--no-train") opts.noTrain = true;
    else if (a === "--no-rerere") opts.noRerere = true;
    else if (a === "--train") opts.train.push(argv[++i]);
    else if (a === "--train-limit") opts.trainLimit = Number(argv[++i]);
    else if (a === "--out") opts.out = argv[++i];
    else if (a === "--result") opts.result = argv[++i];
    else if (a === "--ours") opts.ours = argv[++i];
    else if (a === "--compare") opts.compare = argv[++i];
    else if (a === "--model") opts.model = argv[++i];
    else if (a === "--ollama") opts.ollama = argv[++i];
    else if (a === "--no-model") opts.noModel = true;
    else if (a === "--no-propose") opts.noPropose = true;
    else if (a === "--dry-run") opts.dryRun = true;
    else throw new Error(`unknown argument ${a}`);
  }
  return opts;
}

const log = (m) => process.stderr.write(`${m}\n`);

function requireNode() {
  const major = Number(process.versions.node.split(".")[0]);
  if (major < 24) throw new Error(`Node 24 or newer is needed (this is ${process.versions.node}); the generators need it`);
}

function carriedCommit(root) {
  const text = readFileSync(join(root, ".capabilities/upstream-sync.md"), "utf8");
  const m = /Upstream commit: `([0-9a-f]{40})`/.exec(text);
  if (!m) throw new Error(".capabilities/upstream-sync.md names no upstream commit");
  return m[1];
}

/** Step 1: record the carried upstream commit with an ours merge unless it is already an ancestor. */
function recordCarried(git, root) {
  const carried = carriedCommit(root);
  if (git(["merge-base", "--is-ancestor", carried, "HEAD"]).status === 0) {
    log(`carried ${carried.slice(0, 10)} is already an ancestor`);
    return carried;
  }
  if (git(["cat-file", "-e", `${carried}^{commit}`]).status !== 0) {
    throw new Error(`carried upstream commit ${carried} is not fetched; run with --fetch or git fetch upstream`);
  }
  git.out(["merge", "-s", "ours", "--no-edit", "-m", `chore: record upstream commit ${carried.slice(0, 9)} as carried`, carried]);
  log(`recorded ${carried.slice(0, 10)} with merge -s ours`);
  return carried;
}

function unmerged(git) {
  return git.lines(["diff", "--name-only", "--diff-filter=U"]);
}

// Index stages per unmerged path: 1 base, 2 fork, 3 upstream. A path missing stage 2 or 3 is a delete conflict.
function unmergedStages(git) {
  const stages = new Map();
  for (const line of git.lines(["ls-files", "-u"])) {
    const m = /^\d+ \w+ (\d)\t(.*)$/.exec(line);
    if (m) stages.set(m[2], (stages.get(m[2]) ?? new Set()).add(Number(m[1])));
  }
  return stages;
}

function generatedSet(git, paths) {
  if (paths.length === 0) return new Set();
  const r = git(["check-attr", "linguist-generated", "--stdin", "-z"], { input: `${paths.join("\0")}\0` });
  const parts = r.stdout.split("\0");
  const set = new Set();
  for (let i = 0; i + 2 < parts.length; i += 3) if (parts[i + 2] === "set") set.add(parts[i]);
  return set;
}

function languageFolders(root) {
  const dir = join(root, DOCS_ROOT);
  return existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name) : [];
}

export function classify(path, generated, languages) {
  if (generated.has(path)) return "generated";
  if (CATALOG.test(path)) return "catalog";
  const m = path.startsWith(`${DOCS_ROOT}/`) ? path.slice(DOCS_ROOT.length + 1).split("/") : [];
  if (m.length > 1 && languages.includes(m[0]) && path.endsWith(".md")) return "translated-doc";
  return "hand";
}

function takeUpstream(git, root, path) {
  const theirs = git.show(`:3:${path}`);
  if (theirs === null) {
    git(["rm", "-q", "-f", "--", path]);
    return;
  }
  writeFileSync(join(root, path), theirs);
  git.out(["add", "--", path]);
}

function mergeCatalogs(git, root, paths) {
  const done = [];
  const kept = new Set();
  for (const path of paths) {
    const ours = git.show(`:2:${path}`);
    const theirs = git.show(`:3:${path}`);
    if (ours === null || theirs === null) continue;
    const merged = mergeCatalog(git.show(`:1:${path}`), ours, theirs);
    writeFileSync(join(root, path), merged.text);
    git.out(["add", "--", path]);
    done.push(path);
    for (const key of merged.keptDeleted) kept.add(key);
  }
  return { done, keptDeleted: [...kept].sort() };
}

/**
 * Catalogs git merged without a conflict still lose every key upstream deleted. The fork keeps
 * those keys (see mergeCatalog), so a clean file is merged by key as well; only a file whose
 * result differs is rewritten.
 */
function keepDeletedInCleanCatalogs(git, root, refs, conflicted, kept) {
  const changed = git.lines(["diff", "--name-only", "--diff-filter=M", refs.base, refs.theirs]);
  const rewritten = [];
  for (const path of changed) {
    if (!CATALOG.test(path) || conflicted.has(path)) continue;
    const ours = git.show(`${refs.ours}:${path}`);
    const theirs = git.show(`${refs.theirs}:${path}`);
    if (ours === null || theirs === null) continue;
    const merged = mergeCatalog(git.show(`${refs.base}:${path}`), ours, theirs);
    const full = join(root, path);
    if (existsSync(full) && readFileSync(full, "utf8") === merged.text) continue;
    writeFileSync(full, merged.text);
    git.out(["add", "--", path]);
    rewritten.push(path);
    for (const key of merged.keptDeleted) kept.add(key);
  }
  return rewritten;
}

function spliceDocs(git, root, paths) {
  const done = [];
  const notes = [];
  for (const path of paths) {
    const ours = git.show(`:2:${path}`);
    const theirs = git.show(`:3:${path}`);
    if (ours === null || theirs === null) continue;
    const r = spliceDoc(git.show(`:1:${path}`), ours, theirs);
    writeFileSync(join(root, path), r.text);
    git.out(["add", "--", path]);
    done.push(path);
    for (const n of r.notes) notes.push({ file: path, ...n });
  }
  return { done, notes };
}

function runGenerators(git, root, upstream) {
  // package.json is a hand conflict on a merge like this one, so it may not parse yet: its scripts
  // cannot be named, which is a generator failure that waits for `finish`, not a crash.
  let pkg = null;
  let pkgError = null;
  try {
    pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  } catch (e) {
    pkgError = e.message;
  }
  const env = { PATH: `${join(root, "node_modules/.bin")}:${process.env.PATH}` };
  const failures = [];
  // A fork tree from before the lists has no refresh to run.
  if (existsSync(join(root, ENGLISH_ONLY_REFRESH))) {
    const r = run("node", [ENGLISH_ONLY_REFRESH, upstream], { cwd: root, env });
    if (r.status !== 0) failures.push({ generator: ENGLISH_ONLY_REFRESH, error: (r.stderr || r.stdout).trim().split("\n").slice(-6).join("\n") });
    else git.out(["add", "--", ENGLISH_ONLY_LISTS]);
  }
  if (existsSync(join(root, UPSTREAM_FILES_REFRESH))) {
    const r = run("node", [UPSTREAM_FILES_REFRESH, upstream], { cwd: root, env });
    if (r.status !== 0) failures.push({ generator: UPSTREAM_FILES_REFRESH, error: (r.stderr || r.stdout).trim().split("\n").slice(-6).join("\n") });
    else git.out(["add", "--", UPSTREAM_FILES_LIST]);
  }
  if (existsSync(join(root, UPSTREAM_RELEASE_REFRESH))) {
    const r = run("node", [UPSTREAM_RELEASE_REFRESH, upstream], { cwd: root, env });
    if (r.status !== 0) failures.push({ generator: UPSTREAM_RELEASE_REFRESH, error: (r.stderr || r.stdout).trim().split("\n").slice(-6).join("\n") });
    else git.out(["add", "--", UPSTREAM_RELEASE_RECORD]);
  }
  for (const [kind, what] of GENERATORS) {
    if (kind === "script" && !pkg) {
      failures.push({ generator: what, error: `package.json does not parse yet (${pkgError}): resolve it, then run finish` });
      continue;
    }
    const command = kind === "script" ? pkg.scripts?.[what] : what;
    if (!command) {
      failures.push({ generator: what, error: "no such package script" });
      continue;
    }
    const r = run("sh", ["-c", command], { cwd: root, env });
    if (r.status !== 0) failures.push({ generator: what, error: (r.stderr || r.stdout).trim().split("\n").slice(-6).join("\n") });
  }
  return failures;
}

/** Stamps each translated page once its English page is free of conflict markers. */
function stampDocs(git, root, pages) {
  const ready = [];
  const waiting = [];
  for (const page of pages) {
    const rel = page.slice(DOCS_ROOT.length + 1).split("/").slice(1).join("/");
    const english = join(root, DOCS_ROOT, rel);
    const unresolved = !existsSync(english) || hasConflictMarkers(readFileSync(english, "utf8"));
    (unresolved ? waiting : ready).push(page);
  }
  const failures = [];
  for (const page of ready) {
    const r = run("node", ["scripts/docs-site-languages.ts", "--stamp", page], { cwd: root });
    if (r.status !== 0) failures.push({ file: page, error: r.stderr.trim().split("\n").slice(-4).join("\n") });
    else git.out(["add", "--", page]);
  }
  return { stamped: ready.length - failures.length, waiting, failures };
}

function readEntries(root) {
  const dir = join(root, ".capabilities");
  return readdirSync(dir)
    .filter((f) => f.endsWith(".md") && f !== "README.md" && f !== "upstream-sync.md")
    .map((f) => ({ name: f, text: readFileSync(join(dir, f), "utf8") }));
}

/** Step 6: every file the fork changed keeps its added lines, and every entry's Present anchors exist. */
function survivalCheck(git, root, refs, resultRev, skip) {
  const paths = git.lines(["diff", "--name-only", "--diff-filter=AM", refs.base, refs.ours]);
  const rev = { base: refs.base, ours: refs.ours, theirs: refs.theirs };
  const read = (which, path) => git.show(`${rev[which]}:${path}`);
  const resultText = (path) => {
    if (resultRev) return git.show(`${resultRev}:${path}`);
    const full = join(root, path);
    return existsSync(full) ? readFileSync(full, "utf8") : null;
  };
  const skipFile = (path) => skip(path) || (!resultRev && existsSync(join(root, path)) && hasConflictMarkers(resultText(path) ?? ""));
  const findings = survivalAll({ paths, read, resultText, skip: skipFile });
  const lostAnchors = presentAnchors(readEntries(root)).filter((a) => {
    if (resultRev) return git(["cat-file", "-e", `${resultRev}:${a.path}`]).status !== 0;
    return !existsSync(join(root, a.path));
  });
  return { findings, lostAnchors };
}

function finishPipeline({ git, root, upstream, resultRev, ours, base, finishing, rerere }) {
  const languages = languageFolders(root);
  const left = resultRev ? [] : unmerged(git);
  const generated = generatedSet(git, left);
  const kinds = new Map(left.map((p) => [p, classify(p, generated, languages)]));
  const steps = { generated: [], catalogs: [], docs: [], docNotes: [], generatorFailures: [], stamp: null };

  const ofKind = (k) => left.filter((p) => kinds.get(p) === k);
  for (const p of ofKind("generated")) {
    takeUpstream(git, root, p);
    steps.generated.push(p);
  }
  const catalogs = mergeCatalogs(git, root, ofKind("catalog"));
  steps.catalogs = catalogs.done;
  const kept = new Set(catalogs.keptDeleted);
  steps.catalogsKeptDeleted = resultRev || finishing ? [] : keepDeletedInCleanCatalogs(git, root, { base, ours, theirs: upstream }, new Set(left), kept);
  steps.keptDeleted = [...kept].sort();
  const docs = spliceDocs(git, root, ofKind("translated-doc"));
  steps.docs = docs.done;
  steps.docNotes = docs.notes;

  const index = entryPaths(readEntries(root));
  const conflicts = [];
  const rerereResolved = [];
  const stages = resultRev ? new Map() : unmergedStages(git);
  // Without markers git also leaves delete conflicts and binary files in the tree, so a missing marker alone settles nothing: a delete conflict lacks a side's stage, a binary file is found by its bytes.
  const rerereLeft = rerere && stages.size > 0 ? new Set(git.lines(["rerere", "remaining"])) : new Set();
  for (const [file, has] of stages) {
    const full = join(root, file);
    const bytes = existsSync(full) ? readFileSync(full) : null;
    const text = bytes ? bytes.toString("utf8") : "";
    const bothSides = has.has(2) && has.has(3);
    // git's own binary test: a NUL in the first 8000 bytes. It leaves the fork's bytes in the tree with no markers, and rerere never lists it.
    const binary = bytes !== null && bytes.subarray(0, 8000).includes(0);
    if (bytes && bothSides && !binary && !hasConflictMarkers(text)) {
      if (rerere && !rerereLeft.has(file)) {
        // rerere wrote a recorded resolution; it is staged here, after the rules above had their turn, and listed for the reviewer.
        git.out(["add", "--", file]);
        rerereResolved.push({ file, capabilities: entriesTouching(file, index) });
        continue;
      }
      if (finishing) {
        // A hand resolution not yet staged; it is the reviewer's own and needs no label.
        git.out(["add", "--", file]);
        continue;
      }
    }
    const hunks = parseConflicts(text);
    conflicts.push({
      file,
      capabilities: entriesTouching(file, index),
      hunks: hunks.length > 0 ? hunks : [{ index: 0, note: "no text hunks: a file added, deleted or renamed on one side" }],
    });
  }
  steps.rerereResolved = rerereResolved;

  if (!resultRev) {
    // Generators always run: a generated file git merged cleanly can still be stale against the merged sources.
    // A generator reads source files a hand conflict may still hold, so with any left its failure waits for `finish`.
    const failures = runGenerators(git, root, upstream);
    if (conflicts.length > 0 && failures.length > 0) {
      steps.generatorsPending = failures;
      log("hand conflicts are left, so a generator could not run: run `finish` once they are resolved");
    } else steps.generatorFailures = failures;
    const changed = git.lines(["diff", "--name-only"]);
    const marked = generatedSet(git, changed);
    for (const p of changed) if (marked.has(p) && !hasConflictMarkers(readFileSync(join(root, p), "utf8"))) git.out(["add", "--", p]);
    // Stamping says a translator re-read the page, so only the pages `run` spliced get it, never every page the merge brought in.
    const statePath = git.out(["rev-parse", "--path-format=absolute", "--git-path", "merge-helper-state.json"]).trim();
    if (!finishing) writeFileSync(statePath, JSON.stringify({ spliced: steps.docs }));
    const toStamp = finishing && existsSync(statePath) ? JSON.parse(readFileSync(statePath, "utf8")).spliced : steps.docs;
    steps.stamp = stampDocs(git, root, toStamp);
  }

  const forkPaths = git.lines(["diff", "--name-only", "--diff-filter=AM", base, ours]);
  const forkGenerated = generatedSet(git, forkPaths);
  // These three kinds have their own merge rules above; .capabilities is fork-only and never merges with upstream.
  // Step 3 rewrites the upstream release record whole, so the lines it replaced are meant to go.
  const skip = (p) =>
    classify(p, forkGenerated, languages) !== "hand" || p.startsWith(".capabilities/") || p === UPSTREAM_RELEASE_RECORD;
  const refs = { base, ours, theirs: upstream };
  const survived = survivalCheck(git, root, refs, resultRev, skip);

  return { steps, survived, conflicts, kinds };
}

function compareTo(git, root, commit, languages) {
  const files = git.lines(["diff", "--name-only", "--cached", commit]);
  const generated = generatedSet(git, files);
  const differing = [];
  for (const p of files) {
    const kind = classify(p, generated, languages);
    if (kind === "hand") continue;
    differing.push({ file: p, kind });
  }
  return differing;
}

async function main() {
  requireNode();
  const opts = parseArgs(process.argv.slice(2));
  const root = run("git", ["rev-parse", "--show-toplevel"]).stdout.trim();
  const git = makeGit(root);
  const upstream = opts.upstream ?? "upstream/main";

  if (opts.command === "check") {
    // A result already committed: its first parent is the fork side and its second parent upstream's, unless named.
    if (!opts.result) throw new Error("check needs --result <commit>");
    const ours = opts.ours ?? `${opts.result}^1`;
    const theirs = opts.upstream ?? `${opts.result}^2`;
    const base = git.out(["merge-base", ours, theirs]).trim();
    const r = finishPipeline({ git, root, upstream: theirs, resultRev: opts.result, ours, base });
    return report(opts, r, 0);
  }

  if (opts.command === "route") return routeCommand(opts, git, root);

  if (opts.command === "finish") {
    const base = git.out(["merge-base", "HEAD", "MERGE_HEAD"]).trim();
    const r = finishPipeline({ git, root, upstream: "MERGE_HEAD", resultRev: null, ours: "HEAD", base, finishing: true });
    return report(opts, r, 0);
  }

  if (opts.command !== "run") throw new Error("usage: merge-helper.mjs run|route|finish|check [options] (see README.md)");

  if (git(["rev-parse", "-q", "--verify", "MERGE_HEAD"]).status === 0) {
    throw new Error("a merge is already in progress; use `finish`, or git merge --abort first");
  }
  if (git.out(["status", "--porcelain", "--untracked-files=no"]).trim() !== "") throw new Error("the working tree has uncommitted changes");
  if (opts.fetch) git.out(["fetch", "upstream"]);
  if (git(["rev-parse", "--verify", "-q", `${upstream}^{commit}`]).status !== 0) throw new Error(`no upstream ref ${upstream}; pass --upstream or fetch it`);

  recordCarried(git, root);
  const ours = git.out(["rev-parse", "HEAD"]).trim();
  const base = git.out(["merge-base", ours, upstream]).trim();

  const flags = ["-c", "merge.conflictStyle=diff3"];
  if (!opts.noRerere) {
    git.out(["config", "rerere.enabled", "true"]);
    if (!opts.noTrain) {
      const listed = [...readFileSync(join(HERE, "train-commits.txt"), "utf8").split("\n").filter(Boolean), ...opts.train];
      const t = train({ git, commits: trainingCommits({ git, listed, upstream, limit: opts.trainLimit ?? 10 }), log });
      log(`rerere: learned ${t.learned} merge(s) into ${git.out(["rev-parse", "--path-format=absolute", "--git-path", "rr-cache"]).trim()}`);
    }
  } else flags.push("-c", "rerere.enabled=false");

  const merged = git([...flags, "merge", "--no-commit", "--no-ff", upstream]);
  // git exits nonzero for a merge it stopped, even when rerere then resolved every conflict, so only a merge that left no MERGE_HEAD failed.
  if (merged.status !== 0 && git(["rev-parse", "-q", "--verify", "MERGE_HEAD"]).status !== 0) {
    throw new Error(`merge failed without conflicts: ${merged.stderr.trim()}`);
  }
  const r = finishPipeline({ git, root, upstream, resultRev: null, ours, base, rerere: !opts.noRerere });
  r.rerere = !opts.noRerere;
  if (opts.compare) r.compare = compareTo(git, root, opts.compare, languageFolders(root));
  return report(opts, r, 0);
}

/** The hunk router, after `run`: it writes the hunks the rules and the local model both call safe and lists the rest. */
async function routeCommand(opts, git, root) {
  if (git(["rev-parse", "-q", "--verify", "MERGE_HEAD"]).status !== 0) throw new Error("route needs a merge in progress; run `run` first");
  const languages = languageFolders(root);
  const candidates = unmerged(git).filter((p) => classify(p, generatedSet(git, [p]), languages) === "hand" && !p.startsWith(".capabilities/"));
  const files = candidates.filter((p) => existsSync(join(root, p)) && hasConflictMarkers(readFileSync(join(root, p), "utf8")));
  let model = null;
  let modelNote = null;
  if (opts.noModel) modelNote = "--no-model: no hunk can be called safe, so none is written";
  else {
    const client = localModel({ host: opts.ollama ?? DEFAULT_HOST, model: opts.model ?? DEFAULT_MODEL });
    modelNote = await client.available();
    if (modelNote === null) model = client;
    else log(`route: ${modelNote}; every hunk goes to the work list`);
  }
  const r = await routeFiles({ root, files, model, modelNote, propose: !opts.noPropose, dryRun: opts.dryRun });
  r.dryRun = Boolean(opts.dryRun);
  const text = `${JSON.stringify(r, null, 2)}\n`;
  if (opts.out) writeFileSync(opts.out, text);
  process.stdout.write(text);
  log(`route: ${r.summary.written} written, ${r.summary.workList} left, ${r.summary.proposals} proposed`);
}

function report(opts, r, code) {
  const out = {
    summary: {
      generatedTakenFromUpstream: r.steps.generated.length,
      catalogsMergedByKey: r.steps.catalogs.length,
      catalogKeysUpstreamDeletedAndKept: r.steps.keptDeleted,
      cleanCatalogsKeptDeletedKeys: r.steps.catalogsKeptDeleted ?? [],
      translatedDocsSpliced: r.steps.docs.length,
      docsStamped: r.steps.stamp?.stamped ?? 0,
      docsWaitingOnEnglish: r.steps.stamp?.waiting ?? [],
      handFiles: r.conflicts.length,
      handFilesRerereResolved: r.steps.rerereResolved ?? [],
      generatorFailures: r.steps.generatorFailures,
      generatorsPendingOnHandFiles: (r.steps.generatorsPending ?? []).map((f) => f.generator),
      docSpliceNotes: r.steps.docNotes,
      lostForkLines: r.survived.findings,
      lostAnchors: r.survived.lostAnchors,
      comparison: r.compare ?? undefined,
    },
    conflicts: r.conflicts,
  };
  const text = `${JSON.stringify(out, null, 2)}\n`;
  if (opts.out) writeFileSync(opts.out, text);
  process.stdout.write(text);
  for (const f of r.survived.findings) log(`${f.kind}: ${f.file}\n  ${f.lines.join("\n  ")}`);
  for (const a of r.survived.lostAnchors) log(`anchor missing: ${a.path} (named by ${a.entry})`);
  const bad = r.survived.findings.length > 0 || r.survived.lostAnchors.length > 0 || r.steps.generatorFailures.length > 0 || r.steps.docNotes.length > 0 || (r.steps.stamp?.failures.length ?? 0) > 0;
  process.exitCode = bad ? 1 : code;
}

try {
  await main();
} catch (e) {
  log(`merge-helper: ${e.message}`);
  process.exitCode = 2;
}
