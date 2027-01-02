import { firstAccountOn, signInServingProject } from "@shared/forgeAccounts";
import type { ForgeSignInStore } from "../forge";
import { type GitRouteHandle, openGitRoute } from "../forge/gitEndpoint/openGitRoute";

import type { AskApp } from "./fork_hostAsks";

/**
 * A crew host's own git endpoint (docs/helper/fork_crew-host.md;
 * `docs/forge.md`, "Crew git through the app"): a shell's route to git is
 * fixed as its client starts, so an endpoint inside the app would end a fetch
 * or push with every start of the app. It is the same endpoint, by the same
 * function, with its keys in the host's own folder.
 *
 * Which accounts there are is read from the home's sign-in files, which the
 * app alone writes. A sign-in's token is not in them, since Secrets keeps it:
 * the app hands it over for one host at a time, and it stays in this process's
 * memory. What a push may move is the app's to say too. Both are remembered as
 * last answered, so git goes on while no app is there.
 */
export async function openHostGit(options: {
  dir: string;
  helper: string;
  packaged: boolean;
  store: ForgeSignInStore;
  gitHosts: () => string[];
  ask: AskApp;
  linked: () => boolean;
  log: (line: string) => void;
}): Promise<GitRouteHandle> {
  const { store, ask, linked, log } = options;
  const answered = new Map<string, unknown>();
  /** The app's answer, or while none is there the one it gave last. */
  const asked = async <T>(key: string, asking: Parameters<typeof ask<"host:git">>[1]) => {
    if (!linked() && answered.has(key)) return answered.get(key) as T;
    const answer = await ask("host:git", asking);
    answered.set(key, answer);
    return answer as T;
  };
  const route: GitRouteHandle = await openGitRoute({
    dir: options.dir,
    helper: options.helper,
    packaged: options.packaged,
    resetHosts: options.gitHosts,
    signIns: {
      routedGitHosts: (hosts = options.gitHosts()) =>
        hosts.filter((host) =>
          store.accounts(host).some((account) => store.readable(account.key) !== undefined),
        ),
      loginsOn: (host) => store.loginsOn(host),
      keyServing: (project) => signInServingProject(project, store.accounts(project.host)),
      keyOn: (host) => firstAccountOn(host, store.accounts(host)),
      gitSignIn: async (key) =>
        (await asked<{ user: string; token: string } | null>(`sign-in ${key}`, {
          read: "sign-in",
          key,
        })) ?? undefined,
      noteGit: log,
      rejected: (host) => {
        for (const key of [...answered.keys()])
          if (key.startsWith("sign-in ")) answered.delete(key);
        void ask("host:note", { note: "rejected", host }).catch(() => undefined);
      },
    },
    onCreated: (task) =>
      void ask("host:note", {
        note: "created",
        task,
        branches: route.endpoint.createdBy(task),
      }).catch(() => undefined),
  });
  route.attach({
    // i18n-exempt: a key of the answers kept in memory, which no person reads
    ownedBranches: (of) => asked<string[]>(`branches ${of}`, { read: "branches", of }),
    workingBranches: (host, repository) =>
      // i18n-exempt: a key of the answers kept in memory, which no person reads
      asked<string[]>(`working ${host} ${repository}`, { read: "working", host, repository }),
    accountFor: async (owner, host, repository) => {
      const of = "taskId" in owner ? owner.taskId : owner.kind;
      // Its kind and task alone: the rest of an owner is this endpoint's own.
      const said = "taskId" in owner ? { kind: "task" as const, taskId: owner.taskId } : owner;
      const account = await asked<{ account?: string } | null>(
        // i18n-exempt: a key of the answers kept in memory, which no person reads
        `account ${of} ${host} ${repository}`,
        {
          read: "account",
          owner: said.kind === "task" ? said : { kind: "fetch" },
          host,
          repository,
        },
      );
      return account ?? undefined;
    },
  });
  return route;
}
