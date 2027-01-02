import { type RepoView, repoViewSchema } from "@shared/repos";
import { rigorSchema } from "@shared/rigor";
import { workOrders } from "@shared/work";
import { expect, it } from "vitest";
import { z } from "zod";
import { connectClient } from "../../../tests/helpers/connectionClient";
import { home } from "../../../tests/helpers/connectionHome";
import type { CoreDispatch } from "../dispatcher";
import { reposFor, revisionFor } from "./projectFileCompatibility";

// The working branch from a repository's own settings file
// (`project-file-working-branch`, the plan for outside request #336): a side
// from before it reads a file's settings and a setting's key as closed sets,
// so it is handed what it can read and nothing it would refuse.

const commit = "c".repeat(40);
/** A repository whose settings.json applied staging, over the app's own release, with a change to develop waiting. */
const harbour: RepoView = repoViewSchema.parse({
  id: "repo-harbour",
  name: "harbour",
  path: "/projects/harbour",
  setupKind: "clone",
  kind: "project",
  origin: "https://github.com/o/harbour.git",
  host: { kind: "github", name: null },
  delivery: "direct-pr",
  autonomy: false,
  rigor: "reviewed",
  runsOn: null,
  workingBranch: "staging",
  fileSettings: {
    commit,
    settings: { rigor: "reviewed", workingBranch: "staging" },
    saved: { scope: null, rigor: "quick", requireChecks: true, workingBranch: "release" },
    pending: { commit: "d".repeat(40), settings: { rigor: "reviewed", workingBranch: "develop" } },
  },
});

/** A file's settings as a side from before the change reads them: three keys, nothing more. */
const olderSettings = z.strictObject({
  scope: z.string().optional(),
  rigor: rigorSchema.optional(),
  requireChecks: z.boolean().optional(),
});
const olderRepo = z.looseObject({
  workingBranch: z.string().optional(),
  fileSettings: z
    .looseObject({
      settings: olderSettings,
      pending: z.looseObject({ commit: z.string(), settings: olderSettings }).optional(),
    })
    .optional(),
});

function setup() {
  return home({
    dispatch: (async (channel) => {
      if (channel === "inf:repos:list") return [harbour];
      if (channel === "inf:repos:configure") return harbour;
      throw new Error("Unexpected request");
    }) as CoreDispatch,
  });
}

it("hands a view without the change a repository it reads, and one with it the whole repository", async () => {
  const grant = await (await setup()).join();
  const older = await connectClient(grant, { changes: [] });
  const current = await connectClient(grant, { changes: ["project-file-working-branch"] });
  expect(olderRepo.safeParse(harbour).success).toBe(false);
  const [listed] = (await older.invoke("inf:repos:list", [])) as unknown[];
  expect(olderRepo.safeParse(listed).success).toBe(true);
  // The branch in effect stays, so the older view's own field shows staging.
  expect(listed).toMatchObject({
    workingBranch: "staging",
    fileSettings: { commit, settings: { rigor: "reviewed" } },
  });
  // The waiting change moves the branch, which that view could not show before its Apply.
  expect((listed as RepoView).fileSettings?.pending).toBeUndefined();
  const configured = await older.invoke("inf:repos:configure", ["repo-harbour", {}]);
  expect(olderRepo.safeParse(configured).success).toBe(true);
  expect(await current.invoke("inf:repos:list", [])).toEqual([harbour]);
  await older.close();
  await current.close();
});

// A placed task's revision answer, with a change setting all four keys as
// docs/project-files.md's own example file does.
const revision = {
  headSha: "e".repeat(40),
  changedFiles: [".infinitary/settings.json"],
  changeLines: {
    base: "f".repeat(40),
    added: 6,
    deleted: 0,
    projectFiles: [{ path: ".infinitary/settings.json", change: "add" }],
    projectSettings: [
      { key: "scope", change: "set", to: "The harbour tide tables and their website." },
      { key: "rigor", change: "set", to: "reviewed" },
      { key: "requireChecks", change: "set", to: true },
      { key: "workingBranch", change: "set", to: "staging" },
    ],
  },
};
/** A setting's change as a home from before the change reads it. */
const olderLines = z.looseObject({
  projectSettings: z
    .array(z.looseObject({ key: z.enum(["scope", "rigor", "requireChecks"]) }))
    .max(3),
});

it("reads a revision that sets every key, and hands a home without the change the lines it reads", () => {
  const answer = workOrders["inf:working-copy:revision"].response;
  const kept = revisionFor(revision, ["project-file-working-branch"]);
  expect(kept).toEqual(revision);
  expect(answer.safeParse({ ...revision, changedFiles: revision.changedFiles }).success).toBe(true);
  const older = revisionFor(revision, []);
  expect(olderLines.safeParse(older.changeLines).success).toBe(true);
  expect(older.changeLines.projectSettings.map((one) => one.key)).toEqual([
    "scope",
    "rigor",
    "requireChecks",
  ]);
});

// Review of Just handle it: a view from before it reads Decision cards as a closed set of three, so a project or task on `handle` reads as Ask me there.
it("shows Just handle it as Ask me to a view that does not list just-handle-it", () => {
  const on = { ...harbour, decisionCards: "handle" };
  const older = reposFor("inf:repos:list", [on], ["project-file-working-branch"]) as RepoView[];
  expect(older[0]?.decisionCards).toBe("ask");
  expect(
    reposFor("inf:repos:list", [on], ["project-file-working-branch", "just-handle-it"]),
  ).toEqual([on]);
  const detail = { id: "t", decisionCards: { value: "handle", source: "task" } };
  expect(reposFor("inf:tasks:detail", detail, [])).toEqual({
    id: "t",
    decisionCards: { value: "ask", source: "task" },
  });
  expect(reposFor("inf:tasks:detail", detail, ["just-handle-it"])).toEqual(detail);
  // The iPhone's hello never lists the change, yet it reads the value as text.
  expect(reposFor("inf:repos:list", [on], ["project-file-working-branch"], true)).toEqual([on]);
  expect(reposFor("inf:tasks:detail", detail, [], true)).toEqual(detail);
});

// Review of Just handle it: the iPhone's hello never lists the change, but it reads the value as text.
it("shows a project on Just handle it as Ask me to an older desktop and as itself to the iPhone", async () => {
  const on = { ...harbour, decisionCards: "handle" as const };
  const at = await home({
    dispatch: (async (channel) => {
      if (channel === "inf:repos:list") return [on];
      throw new Error("Unexpected request");
    }) as CoreDispatch,
  });
  const grant = await at.join();
  const older = await connectClient(grant, { changes: [] });
  const phone = await connectClient(grant, { system: { system: "ios" }, changes: [] });
  const current = await connectClient(grant, { changes: ["just-handle-it"] });
  expect(((await older.invoke("inf:repos:list", [])) as RepoView[])[0]?.decisionCards).toBe("ask");
  expect(((await phone.invoke("inf:repos:list", [])) as RepoView[])[0]?.decisionCards).toBe(
    "handle",
  );
  expect(((await current.invoke("inf:repos:list", [])) as RepoView[])[0]?.decisionCards).toBe(
    "handle",
  );
  await older.close();
  await phone.close();
  await current.close();
});

// INF-24121's approved plan: "older windows, phones and computers go on reading it safely". A view
// from before Runs on named a cloud sandbox knows that place as one of Runs in (`runs-on-cloud.md`).
it("shows an older view a project's cloud sandbox in Runs in, and lets its next choice there leave the cloud", async () => {
  let tides: RepoView = repoViewSchema.parse({ ...harbour, runsOn: "cloud", runsIn: null });
  const connected = await home({
    dispatch: (async (channel: string, args: readonly unknown[]) => {
      if (channel === "inf:repos:list") return [tides];
      if (channel === "inf:devices:runs-on") tides = { ...tides, runsOn: args[1] as string | null };
      if (channel === "inf:repos:configure") tides = { ...tides, ...(args[1] as object) };
      return tides;
    }) as CoreDispatch,
  });
  const grant = await connected.join();
  const older = await connectClient(grant, { changes: ["project-file-working-branch"] });
  const current = await connectClient(grant, {
    changes: ["project-file-working-branch", "runs-on-cloud"],
  });
  expect(await older.invoke("inf:repos:list", [])).toMatchObject([
    { runsOn: null, runsIn: "cloud" },
  ]);
  expect(await current.invoke("inf:repos:list", [])).toMatchObject([
    { runsOn: "cloud", runsIn: null },
  ]);
  // A view that names the change keeps the two choices apart, and an older one's other edits move nothing.
  await current.invoke("inf:repos:configure", [tides.id, { runsIn: "docker" }]);
  await older.invoke("inf:repos:configure", [tides.id, { mergeNotes: false }]);
  expect(tides).toMatchObject({ runsOn: "cloud", runsIn: "docker" });
  await older.invoke("inf:repos:configure", [tides.id, { runsIn: "podman" }]);
  expect(tides).toMatchObject({ runsOn: null, runsIn: "podman" });
  await older.close();
  await current.close();
});
