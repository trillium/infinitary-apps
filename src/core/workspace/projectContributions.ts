import { createHash } from "node:crypto";
import { type Card, FIRSTMATE_CARD_META } from "@shared/cards";
import {
  asksEachChange,
  CONTRIBUTION_WORDS,
  type ContributionDestination,
  type ContributionPick,
  type ContributionProject,
  type ContributionRoute,
  contributesUpstream,
  contributionOriginMatches,
  contributionRouteSchema,
  contributionTransport,
} from "@shared/contributions";
import { taskDecisionCards } from "@shared/decisionCards";
import type { FmEvent } from "@shared/events";
import { FACT_GAP } from "@shared/factGap";
import { forgeOf } from "@shared/forge";
import { englishOf, type Said, said } from "@shared/i18n/said";
import { deliveryForRecord, opensPullRequest, type RepoView } from "@shared/repos";
import { type Forge, ForgeAllowanceSpent, ForgeError, ForgeWriteError } from "../forge";
import { escapeCardText } from "../orchestrator/cardText";
import type { TaskService } from "../tasks/taskService";
import {
  clearManagedOriginPush,
  git,
  preserveWorktreeRemotes,
  REMOTE_TIMEOUT_MS,
  setManagedOriginPush,
  withWorktreeFiles,
} from "./git";
import type { RepoRegistry } from "./repoRegistry";

type HostCard = Omit<Card, "author" | "priority" | "status" | "createdAt">;
const stamp = (route: ContributionRoute) =>
  createHash("sha256").update(JSON.stringify(route)).digest("hex");

const offerCardId = (repoId: string) => `card-project-contribution-${repoId}`;
const askCardId = (taskId: string) => `card-task-contribution-${taskId}`;
/** One way out of both destination cards and of a change's own card. */
const NOT_NOW_LABEL = "Not now";

/**
 * Why a start, a publication or a setup waited: the same sentence for the
 * project's card and for a task's own, since the start cannot say which.
 */
export const CONTRIBUTION_HOLD =
  "The contribution card needs the captain's choice before this task can start, push or publish. Nothing was opened.";

/** Project-owned fork routing, with creation reachable only from an app-authored consent card. */
export class ProjectContributions {
  static ownsOffer(arg: string | undefined): boolean {
    return arg?.startsWith("contribution:") === true;
  }
  private readonly pending = new Map<string, Promise<void>>();
  private readonly choosing = new Map<string, Promise<RepoView>>();
  constructor(
    private readonly options: {
      repos: RepoRegistry;
      tasks?: TaskService;
      broadcastEvent?: (event: FmEvent) => void;
      forgeFor: (repo: RepoView) => Pick<Forge, "contributions" | "defaultBranch">;
      raise: (card: HostCard) => void;
      withdraw?: (id: string, reason: string) => void;
      note: (text: string | Said, outcome: "applied" | "failed") => void;
      /** A later destination change waits for the project's current code tasks. */
      hasWorkingCopy?: (repoId: string) => boolean;
      /** Whether the host still shows the card under this id, for a redraw at start. */
      cardOpen?: (id: string) => boolean;
      /** The record's own Start, so an answered card lets the task it held go. */
      startTask?: (taskId: string) => void;
      /** Later choices and new tasks of the project wait behind this fetch. */
      fetchTimeoutMs?: number;
    },
  ) {}

  /** Capture one route before work or publication; ordinary projects retain offline starts. */
  async prepareTask(
    taskId: string,
    tasks: TaskService,
    discover = true,
  ): Promise<string | undefined> {
    const record = tasks.get(taskId);
    if (!record?.repoId) return undefined;
    const repo = this.options.repos.get(record.repoId);
    // Just handle it merges only where the sign-in owns the project, and a
    // project added before ownership was kept, delivered local-only, never
    // reaches discovery: a task on it reads ownership once, before its story
    // or merge card. Every other local task makes no host read.
    if (
      discover &&
      taskDecisionCards(record) === "handle" &&
      repo?.origin &&
      repo.kind === "project" &&
      repo.contributionOwned === undefined
    )
      await this.readOwnership(repo);
    // A project that asks on each change asks before a local-only start too: the
    // answer may be Contribute to original, which makes this task a pull request.
    if (
      !opensPullRequest(deliveryForRecord(record, repo?.delivery, repo)) &&
      !asksEachChange(repo?.contribution)
    )
      return undefined;
    await this.finishChoice(record.repoId);
    if (
      (record.delivery?.publicationOrigin !== undefined || record.delivery?.contribution) &&
      (record.worktreeDir || record.branch || record.delivery?.prNumber !== undefined)
    ) {
      await this.repairUnrouted(taskId, tasks);
      return undefined;
    }
    if (!discover && !this.options.repos.get(record.repoId)?.contribution) return undefined;
    await this.discover(record.repoId);
    await this.finishChoice(record.repoId);
    const prepared = tasks.get(taskId);
    if (
      prepared?.delivery?.publicationOrigin !== undefined &&
      (prepared.branch || prepared.worktreeDir || prepared.delivery.prNumber !== undefined)
    )
      return undefined;
    const selected = this.options.repos.get(record.repoId);
    const route = selected?.contribution;
    if (!route || !selected) return undefined;
    // The task's answer to its own card stands while its project still asks:
    // never the project's Ask on each change, which is a question and not a
    // destination. A project that settled on one destination re-reads it here,
    // as it did before this choice existed.
    const own = prepared?.delivery?.contribution;
    if (own && own.destination !== "ask" && asksEachChange(route)) {
      this.options.withdraw?.(askCardId(taskId), "answered");
      return undefined;
    }
    if (route.destination === null || !route.fork) return CONTRIBUTION_HOLD;
    if (asksEachChange(route)) {
      // Only work that has not started asks. A branch already cut from the
      // fork's main would carry the fork's own commits onto the original as a
      // pull request, and an active task has no start left to hold.
      if (prepared?.branch || prepared?.worktreeDir || prepared?.delivery?.prNumber !== undefined)
        return undefined;
      this.askTask(
        selected,
        prepared ?? record,
        route,
        contributionTransport(route.fork, await this.pushAddress(selected)),
      );
      return CONTRIBUTION_HOLD;
    }
    tasks.delivery.recordChangeEvidence(taskId, {
      contribution: route,
      publicationPushOrigin: contributionTransport(route.fork, await this.pushAddress(selected)),
      publicationOrigin: contributionTransport(
        route.destination === "upstream" ? route.upstream : route.fork,
        selected?.origin,
      ),
    });
    return undefined;
  }

  /**
   * Where the fork is pushed: the address the person set on the project's own
   * remote, else the fork's clone address. One reader, so a change and the
   * work after it never disagree.
   */
  private async pushAddress(repo: RepoView): Promise<string | null> {
    const preferred = await git(repo.path, ["config", "--get", "remote.origin.pushurl"]).catch(
      () => "",
    );
    return preferred?.trim() || repo.origin;
  }

  /**
   * Redraw the project's own card where the host still shows it: a build from
   * before Ask on each change drew it without that button, and the person's
   * open question gains it without being asked again. A card that is not open
   * is never raised: the question it asked is answered or gone.
   */
  redrawOffers(): void {
    for (const repo of this.options.repos.list()) {
      if (repo.kind !== "project") continue;
      const route = repo.contribution;
      // A project whose route is settled asks nothing: a card left open under
      // its id is not its destination question.
      if (!route || (route.destination !== null && route.fork)) continue;
      if (this.options.cardOpen?.(offerCardId(repo.id)) === false) continue;
      this.offer(repo);
    }
  }

  /**
   * One change asks where it goes: the card the first mate's pick and reason
   * default, raised when the task was held before its start.
   */
  private askTask(
    repo: RepoView,
    record: { id: string; title: string },
    route: ContributionRoute,
    pushOrigin: string,
  ) {
    if (!route.fork) return;
    // The fork's push address is kept with the task now, so its answer records
    // it without another read and the person's own remote is never dropped.
    this.options.tasks?.delivery.recordChangeEvidence(record.id, {
      publicationPushOrigin: pushOrigin,
    });
    const pick = this.pickOf(record.id);
    const toUpstream = pick?.destination === "upstream";
    const arg = (action: string) =>
      `contribution:${JSON.stringify({
        repo: repo.id,
        task: record.id,
        action,
        before: stamp(route),
      })}`;
    const action = (id: string, label: string, picked: string, primary: boolean) => ({
      id,
      label,
      ...(primary ? { default: true } : {}),
      effect: { kind: "host" as const, op: "apply-project-change" as const, arg: arg(picked) },
    });
    const pickLabel = toUpstream
      ? CONTRIBUTION_WORDS.contribute
      : CONTRIBUTION_WORDS.keepForkShort();
    const body = [
      `<p>${escapeCardText(
        englishOf(
          said("contributionAskTaskBody", {
            project: repo.name,
            upstream: route.upstream.fullName,
            fork: route.fork.fullName,
          }),
        ),
      )}</p>`,
      ...(pick
        ? [
            `<p>${escapeCardText(englishOf(said("contributionAskTaskPick", { pick: pickLabel })))}</p>`,
            ...(pick.reason?.trim()
              ? [
                  `<p>${escapeCardText(englishOf(said("contributionAskTaskReason", { reason: pick.reason.trim() })))}</p>`,
                ]
              : []),
          ]
        : []),
    ].join("");
    this.options.raise({
      id: askCardId(record.id),
      taskId: record.id,
      title: englishOf(said("contributionAskTaskTitle", { task: record.title })),
      meta: FIRSTMATE_CARD_META,
      body,
      actions: [
        action("task-upstream", CONTRIBUTION_WORDS.contribute, "upstream", toUpstream),
        action("task-fork", CONTRIBUTION_WORDS.keepForkShort(), "fork", !toUpstream),
        {
          id: "task-not-now",
          label: NOT_NOW_LABEL,
          declines: true,
          effect: {
            kind: "host" as const,
            op: "decline-project-change" as const,
            arg: arg("local"),
          },
        },
      ],
    });
  }

  /** The first mate's pick for this task, with its reason, before the card is answered. */
  private pickOf(taskId: string): { destination: ContributionPick; reason?: string } | undefined {
    const pick = this.options.tasks?.get(taskId)?.delivery?.contributionPick;
    return pick && (pick.destination === "upstream" || pick.destination === "fork")
      ? pick
      : undefined;
  }

  /** Read facts on add (both Settings and the first mate), or before publication for older projects. */
  discover(repoId: string): Promise<void> {
    const running = this.pending.get(repoId);
    if (running) return running;
    const run = this.discoverOnce(repoId).finally(() => this.pending.delete(repoId));
    this.pending.set(repoId, run);
    return run;
  }

  private async discoverOnce(repoId: string): Promise<void> {
    const repo = this.options.repos.get(repoId);
    if (!repo?.origin || repo.kind !== "project") return;
    // A project read before ownership was kept reads it once more; an unread one is read below.
    if (repo.contributionOwned === undefined && (repo.contribution || repo.contributionChecked))
      await this.readOwnership(repo);
    if (!repo.contribution && repo.contributionChecked) return;
    if (repo.contribution) {
      if (!repo.contribution.fork && (await this.canPushNow(repo))) this.release(repo);
      else if (repo.contribution.destination === null || !repo.contribution.fork) this.offer(repo);
      else {
        const project =
          repo.contribution.destination === "upstream"
            ? repo.contribution.upstream
            : repo.contribution.fork;
        if (!contributionOriginMatches(project, repo.origin, repo.host?.kind))
          await this.choose(repo.id, repo.contribution.destination);
      }
      return;
    }
    const contributions = this.options.forgeFor(repo).contributions;
    if (!contributions) return;
    const facts = await contributions.inspect();
    this.options.repos.setContributionOwned(repo.id, facts.owned);
    let route: ContributionRoute;
    if (facts.owned && facts.parent) {
      route = { upstream: facts.parent, fork: facts.project, destination: null };
    } else if (facts.canPush === false) {
      route = {
        upstream: facts.project,
        fork: await contributions.findFork(),
        destination: "upstream",
      };
    } else {
      this.options.repos.markContributionChecked(repo.id);
      return;
    }
    this.checkHost(repo, route);
    // Live tasks are recorded against the route being saved: recorded against
    // the unrouted project instead, they would keep the original's push
    // address and no contribution, and their story would need write access upstream.
    await this.preservePrepared(repo, facts.project, route);
    const saved = this.saveRoute(repo.id, route);
    if (route.destination && route.fork) await this.choose(repo.id, route.destination);
    else this.offer(saved);
  }

  /**
   * Keeps the host's word on whether the sign-in owns the repository: Just
   * handle it merges on its own only in the captain's own projects, and no
   * route is saved for a project someone else owns where the sign-in can
   * push. A host that cannot be read leaves it unknown, which reads as not theirs.
   */
  private async readOwnership(repo: RepoView): Promise<void> {
    const facts = await this.options
      .forgeFor(repo)
      .contributions?.inspect()
      .catch(() => undefined);
    if (facts) this.options.repos.setContributionOwned(repo.id, facts.owned);
  }

  /**
   * A route without a fork holds every start until the captain answers, so it
   * reads push access again: a sign-in granted push since the add needs no fork.
   * A host that cannot be read keeps the hold the saved route already makes.
   */
  private async canPushNow(repo: RepoView): Promise<boolean> {
    const facts = await this.options
      .forgeFor(repo)
      .contributions?.inspect()
      .catch(() => undefined);
    return facts?.canPush === true && !(facts.owned && facts.parent);
  }

  private release(repo: RepoView): void {
    const updated = this.options.repos.markContributionChecked(repo.id);
    this.options.withdraw?.(offerCardId(repo.id), "push-access-granted");
    this.announce(updated);
  }

  private checkHost(repo: RepoView, raw: ContributionRoute): void {
    const route = contributionRouteSchema.parse(raw);
    if (
      ![route.upstream, route.fork].some(
        (project) => project && contributionOriginMatches(project, repo.origin, repo.host?.kind),
      )
    )
      throw new Error(
        "The project's address changed. Read its contribution settings again before creating or using a fork.",
      );
    for (const project of [route.upstream, route.fork].filter((item) => item !== null)) {
      const where = forgeOf(project.origin);
      const url = new URL(project.origin);
      if (
        url.protocol !== "https:" ||
        url.origin !==
          (repo.origin?.startsWith("https://")
            ? new URL(repo.origin).origin
            : `https://${repo.host?.name}`) ||
        url.username ||
        url.password ||
        where.host !== repo.host?.name ||
        !contributionOriginMatches(project, project.origin, repo.host?.kind)
      )
        throw new Error("The host did not confirm a fork on this project's own host.");
    }
  }

  private offer(repo: RepoView): void {
    const route = repo.contribution;
    if (!route) return;
    const name = escapeCardText(repo.name);
    const choice = route.destination === null;
    const arg = (action: string) =>
      `contribution:${JSON.stringify({ repo: repo.id, action, before: stamp(route) })}`;
    const action = (id: string, label: string, picked: string, primary = false) => ({
      id,
      label,
      ...(primary ? { default: true } : {}),
      effect: { kind: "host" as const, op: "apply-project-change" as const, arg: arg(picked) },
    });
    this.options.raise({
      id: offerCardId(repo.id),
      title: choice
        ? CONTRIBUTION_WORDS.destinationTitle(repo.name)
        : CONTRIBUTION_WORDS.consentTitle(repo.name),
      meta: FIRSTMATE_CARD_META,
      body: choice
        ? `<p>${name} is your fork of <span class="inf-mono">${escapeCardText(route.upstream.fullName)}</span>.</p><p>Contribute to the original project, keep changes in your fork, or ask where each change goes.</p><p>You can change Target project in Settings → Projects later.</p>`
        : route.creationAttempted
          ? `<p>The host has not confirmed your fork of ${name} yet.</p><p>Infinitary will read the result before sending anything else. It will not repeat an uncertain request.</p>`
          : `<p>Your sign-in cannot push to ${name}. Making your fork lets Infinitary contribute changes to its maintainers.</p><p>Infinitary asks once for this project, reuses your fork, and leaves merging to the maintainers.</p>`,
      actions: choice
        ? [
            action("contribute-upstream", CONTRIBUTION_WORDS.contribute, "upstream", true),
            action("keep-fork", CONTRIBUTION_WORDS.keepFork, "fork"),
            action("ask-each-change", CONTRIBUTION_WORDS.askEachChange(), "ask"),
            {
              id: "not-now",
              label: NOT_NOW_LABEL,
              declines: true,
              effect: {
                kind: "host" as const,
                op: "decline-project-change" as const,
                arg: arg("local"),
              },
            },
          ]
        : [
            action(
              "make-fork",
              route.creationAttempted ? "Check for my fork" : CONTRIBUTION_WORDS.makeFork,
              "create",
              true,
            ),
            {
              id: "not-now",
              label: NOT_NOW_LABEL,
              declines: true,
              effect: {
                kind: "host" as const,
                op: "decline-project-change" as const,
                arg: arg("local"),
              },
            },
          ],
    });
  }

  /** The host's own button, not an agent tool or the question's script. */
  async answer(raw: string | undefined): Promise<void> {
    try {
      const ask = JSON.parse(raw?.slice("contribution:".length) ?? "null") as {
        repo: string;
        task?: string;
        action: string;
        before: string;
      } | null;
      if (!ask) return;
      const repo = this.options.repos.get(ask.repo);
      if (!repo?.contribution || stamp(repo.contribution) !== ask.before)
        throw new Error(
          "The project's contribution settings changed. Read them before choosing again.",
        );
      this.checkHost(repo, repo.contribution);
      if (ask.task) {
        this.answerTask(repo, ask.task, ask.action);
        return;
      }
      if (ask.action === "upstream" || ask.action === "fork" || ask.action === "ask") {
        await this.choose(repo.id, ask.action);
        return;
      }
      if (ask.action !== "create") throw new Error("That contribution choice is unavailable.");
      const forge = this.options.forgeFor(repo);
      if (!forge.contributions) throw new Error("This host cannot make a fork.");
      const route = repo.contribution;
      let fork = await forge.contributions.findFork();
      if (!fork && !route.creationAttempted) {
        this.saveRoute(repo.id, { ...route, creationAttempted: true });
        try {
          fork = await forge.contributions.createFork();
        } catch (error) {
          if (
            (error instanceof ForgeWriteError && error.outcome === "failed") ||
            (error instanceof ForgeError && error.beforeSend) ||
            // A rate limit refusal means the host did not attempt the fork.
            error instanceof ForgeAllowanceSpent
          ) {
            const retry = this.saveRoute(repo.id, { ...route, creationAttempted: false });
            this.offer(retry);
          }
          throw error;
        }
      }
      if (!fork)
        throw new Error("The host has not confirmed the fork. No create request was repeated.");
      const next = { ...route, fork };
      this.checkHost(repo, next);
      this.saveRoute(repo.id, next);
      await this.choose(repo.id, "upstream");
    } catch (error) {
      this.options.note(
        `Could not set up contributions: ${error instanceof Error ? error.message : String(error)}`,
        "failed",
      );
    }
  }

  /**
   * Not now on the host's card: the change tasks it holds build as local
   * branches instead of waiting for the captain's choice. The route stays, so
   * a later task asks again.
   */
  decline(raw: string | undefined): void {
    const ask = JSON.parse(raw?.slice("contribution:".length) ?? "null") as {
      repo: string;
      task?: string;
      action: string;
      before: string;
    } | null;
    const repo = ask ? this.options.repos.get(ask.repo) : undefined;
    const tasks = this.options.tasks;
    if (ask?.action !== "local" || !repo?.contribution || !tasks) return;
    if (stamp(repo.contribution) !== ask.before) return;
    // One task's own Not now: it builds here as a local branch, and its route is
    // recorded so this task never asks again. The project's route keeps asking.
    if (ask.task) {
      this.resolveTask(repo, ask.task, "fork", { local: true });
      return;
    }
    // Only a row with a delivery policy can change it: the first mate's decision
    // rows, reviews and folder repairs in the project have none, and updateFields refuses them.
    const held = tasks
      .listLive()
      .filter(
        (record) =>
          record.repoId === repo.id &&
          opensPullRequest(tasks.policiesOf(record)?.delivery.value) &&
          !record.branch &&
          !record.worktreeDir &&
          record.delivery?.prNumber === undefined,
      );
    for (const record of held)
      tasks.updateFields(record.id, { policies: { delivery: "local-only" } }, "captain");
    if (held.length > 0)
      this.options.note(
        said("projectsContributionBuildLocally", { count: held.length, project: repo.name }),
        "applied",
      );
  }

  /**
   * One change's answer: its own route is recorded, never the project's ask
   * value, and the task it held starts as the answer says.
   */
  private answerTask(repo: RepoView, taskId: string, action: string): void {
    if (action !== "upstream" && action !== "fork") return;
    this.resolveTask(repo, taskId, action);
  }

  /**
   * The captain's answer to one change. A change kept in the fork follows the
   * project's Delivery; one sent to the original is a pull request even where
   * the project builds locally, so the click sets that task's delivery.
   */
  private resolveTask(
    repo: RepoView,
    taskId: string,
    pick: ContributionPick,
    options: { local?: boolean } = {},
  ): void {
    const tasks = this.options.tasks;
    const route = repo.contribution;
    const record = tasks?.get(taskId);
    if (!tasks || !route?.fork || !record || record.repoId !== repo.id) return;
    const destination = pick === "upstream" ? route.upstream : route.fork;
    const source = contributionTransport(destination, repo.origin);
    tasks.delivery.recordChangeEvidence(taskId, {
      contribution: { ...route, destination: pick },
      publicationOrigin: source,
      publicationPushOrigin:
        record.delivery?.publicationPushOrigin ?? contributionTransport(route.fork, repo.origin),
    });
    const policy = options.local
      ? "local-only"
      : pick === "upstream" && !opensPullRequest(deliveryForRecord(record, repo.delivery))
        ? "direct-pr"
        : undefined;
    if (policy && tasks.policiesOf(record)?.delivery)
      tasks.updateFields(taskId, { policies: { delivery: policy } }, "captain");
    this.options.withdraw?.(askCardId(taskId), "answered");
    this.options.startTask?.(taskId);
  }

  private announce(repo: RepoView): void {
    this.options.broadcastEvent?.({
      type: "repo_configured",
      repoId: repo.id,
      name: repo.name,
      delivery: repo.delivery,
      autonomy: repo.autonomy,
      rigor: repo.rigor,
      description: `${repo.name}${FACT_GAP}contribution settings updated`,
    });
  }

  private saveRoute(
    id: string,
    route: ContributionRoute,
    options: { notify?: boolean; originChanged?: boolean } = {},
  ): RepoView {
    const before = this.options.repos.get(id)?.contribution;
    const visible = (value: ContributionRoute | undefined) =>
      value ? JSON.stringify([value.upstream, value.fork, value.destination]) : undefined;
    const updated = this.options.repos.setContribution(id, route);
    if (
      options.notify !== false &&
      (options.originChanged || visible(before) !== visible(updated.contribution))
    )
      this.announce(updated);
    return updated;
  }

  /**
   * A task started before its project's fork route was read kept the original
   * as its address with no contribution (INF-9146). Once the saved route sends
   * changes upstream through a fork, that task takes the route and pushes to
   * the fork, as a task started on the route would.
   */
  private async repairUnrouted(taskId: string, tasks: TaskService): Promise<void> {
    const record = tasks.get(taskId);
    const repo = record?.repoId ? this.options.repos.get(record.repoId) : undefined;
    const route = repo?.contribution;
    const origin = record?.delivery?.publicationOrigin;
    if (
      !repo ||
      !route?.fork ||
      !contributesUpstream(route) ||
      !origin ||
      record.delivery?.contribution?.fork ||
      record.delivery?.prNumber !== undefined ||
      !contributionOriginMatches(route.upstream, origin, repo.host?.kind)
    )
      return;
    const pushOrigin = contributionTransport(route.fork, await this.pushAddress(repo));
    tasks.delivery.recordChangeEvidence(taskId, {
      contribution: route,
      publicationPushOrigin: pushOrigin,
    });
    if (record.branch && record.worktreeDir && record.worktreeDir !== repo.path)
      await preserveWorktreeRemotes(repo.path, [
        { dir: record.worktreeDir, branch: record.branch, remote: { origin, pushOrigin } },
      ]);
  }

  private async preservePrepared(
    repo: RepoView,
    source?: ContributionProject,
    route: ContributionRoute | undefined = repo.contribution,
  ): Promise<void> {
    source ??= [repo.contribution?.upstream, repo.contribution?.fork].find(
      (project): project is ContributionProject =>
        Boolean(project && contributionOriginMatches(project, repo.origin, repo.host?.kind)),
    );
    if (!source) return;
    const preferredPush = await git(repo.path, ["config", "--get", "remote.origin.pushurl"]).catch(
      () => "",
    );
    // A route read only now was never this project's push address, so its
    // copies take the route's addresses rather than the project's current ones.
    const discovered = route !== repo.contribution && contributesUpstream(route);
    const copies: Parameters<typeof preserveWorktreeRemotes>[1] = [];
    for (const record of this.options.tasks?.listLive() ?? []) {
      if (
        record.repoId !== repo.id ||
        (!record.branch && !record.worktreeDir) ||
        !opensPullRequest(deliveryForRecord(record, repo.delivery, repo))
      )
        continue;
      const copy =
        record.branch && record.worktreeDir && record.worktreeDir !== repo.path
          ? { dir: record.worktreeDir, branch: record.branch }
          : undefined;
      if (record.delivery?.publicationOrigin !== undefined) {
        if (copy) copies.push(copy);
        continue;
      }
      const evidence = {
        publicationPushOrigin: contributionTransport(
          route?.destination === "upstream" && route.fork ? route.fork : source,
          preferredPush || repo.origin,
        ),
        publicationOrigin: contributionTransport(source, repo.origin),
      };
      this.options.tasks?.delivery.recordChangeEvidence(record.id, {
        ...evidence,
        ...(route?.destination ? { contribution: route } : {}),
      });
      if (copy)
        copies.push(
          discovered
            ? {
                ...copy,
                remote: {
                  origin: evidence.publicationOrigin,
                  pushOrigin: evidence.publicationPushOrigin,
                },
              }
            : copy,
        );
    }
    await preserveWorktreeRemotes(repo.path, copies);
  }

  /** Before Settings changes an address/route or removes a project, release its managed push address. */
  async clearPushAddress(repoId: string): Promise<void> {
    const repo = this.options.repos.get(repoId);
    if (!repo?.contribution) return;
    this.options.repos.refuseLateAddress(repoId);
    await this.preservePrepared(repo);
    await clearManagedOriginPush(repo.path);
  }

  private async finishChoice(repoId: string): Promise<void> {
    let choosing = this.choosing.get(repoId);
    while (choosing) {
      await choosing;
      choosing = this.choosing.get(repoId);
    }
  }

  /** Serialize target writes; a new task waits before reading its branch's route. */
  choose(repoId: string, destination: ContributionDestination, notify = true): Promise<RepoView> {
    const previous = this.choosing.get(repoId);
    const next = previous
      ? previous.catch(() => {}).then(() => this.chooseOnce(repoId, destination, notify))
      : this.chooseOnce(repoId, destination, notify);
    const run = next.finally(() => {
      if (this.choosing.get(repoId) === run) this.choosing.delete(repoId);
    });
    this.choosing.set(repoId, run);
    return run;
  }

  private async chooseOnce(
    repoId: string,
    destination: ContributionDestination,
    notify: boolean,
  ): Promise<RepoView> {
    const repo = this.options.repos.get(repoId);
    const route = repo?.contribution;
    if (!repo || !route?.fork) throw new Error("This project has no confirmed fork to choose.");
    this.checkHost(repo, route);
    const project = destination === "upstream" ? route.upstream : route.fork;
    const same = contributionOriginMatches(project, repo.origin, repo.host?.kind);
    const origin = same && repo.origin ? repo.origin : contributionTransport(project, repo.origin);
    if (!same && route.destination !== null && this.options.hasWorkingCopy?.(repoId))
      throw new Error(
        "Finish the project's current code tasks before changing its target project. Their working copies still use this project's addresses.",
      );
    const branch = same
      ? undefined
      : await this.options.forgeFor({ ...repo, origin }).defaultBranch();
    await this.preservePrepared(repo);
    const preferredPush = await git(repo.path, ["config", "--get", "remote.origin.pushurl"]).catch(
      () => "",
    );
    if (branch) {
      await git(
        repo.path,
        [
          "fetch",
          "--quiet",
          "--no-tags",
          origin,
          `+refs/heads/${branch}:refs/remotes/origin/${branch}`,
        ],
        {
          timeoutMs: this.options.fetchTimeoutMs ?? REMOTE_TIMEOUT_MS,
          env: { GIT_TERMINAL_PROMPT: "0" },
        },
      );
    }
    this.options.repos.refuseLateAddress(repoId);
    await clearManagedOriginPush(repo.path);
    if (destination === "upstream")
      await setManagedOriginPush(
        repo.path,
        contributionTransport(route.fork, preferredPush || origin),
      );
    if (branch) {
      await withWorktreeFiles(repo.path, "set-origin-url", () =>
        git(repo.path, ["remote", "set-url", "origin", origin]),
      );
      await git(repo.path, [
        "symbolic-ref",
        "refs/remotes/origin/HEAD",
        `refs/remotes/origin/${branch}`,
      ]);
    }
    this.options.repos.configure(repo.id, { origin });
    const updated = this.saveRoute(
      repo.id,
      { ...route, destination },
      { notify, originChanged: repo.origin !== origin },
    );
    this.options.note(
      destination === "ask"
        ? said("contributionTargetAsk", { project: repo.name })
        : `New tasks in ${repo.name} now go to ${destination === "upstream" ? "the original project's maintainers" : "your fork"}.`,
      "applied",
    );
    return updated;
  }
}
