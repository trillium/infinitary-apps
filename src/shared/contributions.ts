import { z } from "zod";
import { forgeOf } from "./forge";
import { changeRequestHost } from "./forgeKinds";
import { englishOf, said } from "./i18n/said";

/** Host identities, never credentials, for a project's contribution route. */
export const contributionProjectSchema = z.strictObject({
  id: z.number().int().positive(),
  fullName: z.string().min(1),
  origin: z.string().url(),
});
export type ContributionProject = z.infer<typeof contributionProjectSchema>;

/** GitHub and Bitbucket project paths are case-insensitive; GitLab keeps the host's path spelling. */
export function contributionOriginMatches(
  project: Pick<ContributionProject, "fullName" | "origin">,
  origin: string | null | undefined,
  kind: string | undefined,
): boolean {
  const where = forgeOf(origin);
  if (where.host !== forgeOf(project.origin).host) return false;
  const name = `${where.owner}/${where.name}`;
  return changeRequestHost(kind)?.foldsNames
    ? name.toLowerCase() === project.fullName.toLowerCase()
    : name === project.fullName;
}
/** Reuse the person's Git transport for another repository on the same host. */
export function contributionTransport(
  project: ContributionProject,
  reference: string | null | undefined,
): string {
  if (!reference || forgeOf(reference).host !== forgeOf(project.origin).host)
    reference = project.origin;
  const same = contributionOriginMatches(project, reference, forgeOf(project.origin).kind);
  if (reference.includes("://")) {
    const url = new URL(reference);
    if (url.protocol === "https:" || url.protocol === "http:") url.username = "";
    url.password = "";
    url.search = "";
    url.hash = "";
    if (!same) url.pathname = `/${project.fullName}${url.pathname.endsWith(".git") ? ".git" : ""}`;
    return url.toString();
  }
  if (same) return reference;
  const colon = reference.indexOf(":");
  return colon >= 0
    ? `${reference.slice(0, colon + 1)}${project.fullName}${reference.endsWith(".git") ? ".git" : ""}`
    : project.origin;
}

export const CONTRIBUTION_MERGE_REFUSAL =
  "This contribution waits for the project's maintainers. Infinitary cannot merge it or mark their queue.";

/**
 * Where a project's changes go: to the original project, inside the person's
 * fork, or (ask) each change asks before its task starts. The saved value is
 * read strictly, so a build from before Ask on each change refuses the project
 * rather than reading its changes as one of the two older choices.
 */
export const contributionDestinationSchema = z.enum(["upstream", "fork", "ask"]);
export type ContributionDestination = z.infer<typeof contributionDestinationSchema>;
/** The two a single change can choose; Ask on each change is never a task's own route. */
export type ContributionPick = Exclude<ContributionDestination, "ask">;
export const contributionRouteSchema = z.strictObject({
  upstream: contributionProjectSchema,
  fork: contributionProjectSchema.nullable(),
  /** An imported owned fork waits for the person's choice, never a host guess. */
  destination: contributionDestinationSchema.nullable(),
  /** Written before a create request; an uncertain request is never sent twice. */
  creationAttempted: z.boolean().optional(),
});
export type ContributionRoute = z.infer<typeof contributionRouteSchema>;
export const contributionStateSchema = z.strictObject({
  number: z.number().int().positive(),
  state: z.enum(["open", "merged", "closed"]),
  updatedAt: z.string().optional(),
});
export type ContributionState = z.infer<typeof contributionStateSchema>;

/** Whom a contribution's own commits credit, at the version they were read. */
export type ContributionCredit = {
  head: string;
  /** Own commits whose author or committer address links to no person (`creditable`). */
  uncredited: number;
  /** Those addresses, lowercased, each once, in the order the oldest commit shows them. */
  addresses: string[];
};

export function waitingForMaintainers(
  delivery:
    | {
        contribution?: ContributionRoute;
        contributionState?: ContributionState;
        prNumber?: number;
      }
    | null
    | undefined,
): boolean {
  return (
    contributesUpstream(delivery?.contribution) &&
    delivery?.contributionState?.state === "open" &&
    delivery.contributionState.number === delivery.prNumber
  );
}

export const CONTRIBUTION_WORDS = {
  target: "Target project",
  upstream: "Original project",
  fork: "My fork",
  description:
    "Choose whether changes contribute to the original project, stay in your fork, or ask where each change goes.",
  waiting: "Waiting for the maintainers",
  merged: "The maintainers merged this contribution",
  closed: "The maintainers closed this contribution without merging",
  makeFork: "Make my fork",
  contribute: "Contribute to original",
  keepFork: "Keep changes in my fork",
  /** The same choice in the cards' shorter words; the window names it in its own language. */
  keepForkShort: () => englishOf(said("contributionKeepShort")),
  consentTitle: (name: string) => `Make your fork of ${name}?`,
  destinationTitle: (name: string) => `Where should ${name}'s changes go?`,
  /** The third choice in the cards' words, as their siblings are; the window reads the catalog itself. */
  askEachChange: () => englishOf(said("contributionAskEachChange")),
} as const;

export function contributesUpstream(route: ContributionRoute | null | undefined): boolean {
  return route?.destination === "upstream" && route.fork !== null;
}

/** A project whose every change asks whether it goes to the original or stays in the fork. */
export function asksEachChange(route: ContributionRoute | null | undefined): boolean {
  return route?.destination === "ask" && route.fork !== null;
}

/** The source address and optional fork push address already prepared for this task. */
export function preparedPublicationRemote(
  record:
    | { delivery?: { publicationOrigin?: string; publicationPushOrigin?: string } | null }
    | undefined,
): { origin: string; pushOrigin?: string } | undefined {
  const origin = record?.delivery?.publicationOrigin;
  if (!origin) return undefined;
  return { origin, pushOrigin: record.delivery?.publicationPushOrigin };
}
