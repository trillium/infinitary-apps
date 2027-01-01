import { englishOf } from "@shared/i18n/said";
import { AUTOMATIC_COMPUTER } from "@shared/placement";
import { RUNS_ON_THIS_MAC } from "@shared/repos";
import { seatTool } from "../axi/appToolWords";
import { type AdminForce, accountForceOf, adminForceLine } from "../computers/fork_accountAsk";
import { laneWords } from "../computers/fork_laneAsk";
import type { NewTask } from "../connector/newTaskTool";
import { keepProgramPictures } from "../tasks/fork_programPictures";
import type { TaskService } from "../tasks/taskService";
import { type LaunchedLane, launchedLane, launchTaskOn } from "./fork_launchTask";
import type { TaskIntake } from "./intake";
import type { CrewStarts } from "./starts";
import type { TaskMoves } from "./taskMoves";
import type { TaskPlacement } from "./taskPlacement";

/**
 * "Move this started task onto that account, and that model, of the computer
 * it runs on", asked by a connected program (fork; the connector's
 * `move_task`, docs/connector.md, "Moving a started task"). `start_task`
 * refuses started work; this is its other half.
 *
 * The account is checked by the facts every pick reads
 * (`TaskPlacement.accountNamed`), the ask is written on the record as a
 * launch writes it, and the engine's own move then reopens the task: a
 * model move when the model changes (`TaskMoves.requestMove`, whose account
 * pick reads only the asked account), else an account switch
 * (`TaskMoves.switchAccount`). The model's pin is written once the task is
 * on that model, since a pinned task refuses every model move.
 *
 * A refusal changes nothing: a move the engine refuses after the ask was
 * written takes the ask back to what it was.
 */

export type MoveTaskAsk = {
  taskId: string;
  account: string;
  computer: string;
  /** The one model it runs on from here; absent, it keeps the model it runs on. */
  model?: string;
  /** Set when the captain asked this move to go past the account's gates (`admin_force`). */
  adminForce?: AdminForce;
};

export type MoveTaskAnswer =
  | {
      ok: true;
      /** `after_turn`: its crewmate is mid-turn, and the move runs when that turn ends. */
      move: "yes" | "already" | "after_turn";
      /**
       * Its crewmate now: `working` while a turn runs, `held` while something
       * holds its lane (`held_by` names it), else `idle`: no turn runs, as
       * after a move with nothing waiting on its lane.
       */
      agent: "working" | "idle" | "held";
      held_by?: string;
      /** The account as its refusals name it: its name, login and id. */
      account: string;
      computer: string;
      /** The model it runs on now, `provider/id`. */
      model?: string;
      forced?: true;
      lane?: LaunchedLane;
      text: string;
    }
  | { ok: false; refused: string };

export type MoveTaskCrew = {
  tasks: Pick<TaskService, "get" | "atomic" | "updateFields">;
  placement: Pick<TaskPlacement, "resolveRunsOn" | "accountNamed">;
  moves: Pick<TaskMoves, "requestMove" | "runMove" | "switchAccount">;
  /** The account the started task is bound to on its computer, by its key at the home. */
  boundAccount(taskId: string): string | undefined;
  /** When its crewmate's running turn began; null while none runs. */
  turnStartedAt(taskId: string): number | null;
  /** What holds its lane now (`CrewFacts.laneHold`), or undefined. */
  laneHold(taskId: string): { kind: string } | undefined;
  /** Hands its crewmate what waits on its lane, reopening it if need be. */
  deliverLane(taskId: string): void;
};

export async function moveStartedTaskOn(
  crew: MoveTaskCrew,
  ask: MoveTaskAsk,
): Promise<MoveTaskAnswer> {
  const { tasks, placement, moves } = crew;
  const record = tasks.get(ask.taskId);
  // i18n-exempt: a tool answer served only to a connected program, in English
  if (!record) return { ok: false, refused: `No task ${ask.taskId}. Nothing was moved.` };
  const id = record.id;
  const handle = `${record.key || record.id} "${record.title}"`;
  // i18n-exempt: a tool answer served only to a connected program, in English
  const refuse = (why: string): MoveTaskAnswer => ({
    ok: false,
    refused: `${handle} was not moved: ${why}`,
  });
  // i18n-exempt: a tool answer served only to a connected program, in English
  if (record.kind !== "work" || record.status !== "active")
    return refuse(
      `only started work moves, and it is ${record.status === "open" ? "not started" : record.status}. Nothing changed. For a task not started use start_task with account and computer.`,
    );
  let where: string;
  try {
    where = placement.resolveRunsOn(ask.computer);
  } catch (caught) {
    // i18n-exempt: a tool answer served only to a connected program, in English
    return refuse(
      `${caught instanceof Error ? caught.message : String(caught)} Nothing changed, and no other computer or account was chosen for it.`,
    );
  }
  const runsOn = record.deviceId ?? RUNS_ON_THIS_MAC;
  // i18n-exempt: a tool answer served only to a connected program, in English
  if (where === AUTOMATIC_COMPUTER || where !== runsOn)
    return refuse(
      `an account is one computer's own, and a started task changes account only on the computer it runs on (${runsOn}). Nothing changed. Name that computer; a move to another computer is the first mate's (talk_to_first_mate).`,
    );
  const pinned = record.shape?.model_ask;
  // With no model named it keeps the one it runs on, which the account has to list too.
  const keeps = ask.model ?? pinned ?? record.model ?? undefined;
  const named = placement.accountNamed({
    taskId: id,
    name: ask.account,
    runsOn: where,
    ...(ask.adminForce ? { force: true } : {}),
    ...(keeps !== undefined ? { lane: keeps } : {}),
  });
  if (!named.ok) return { ok: false, refused: named.refused };
  const target = named.lane?.model;
  // i18n-exempt: a tool answer served only to a connected program, in English
  if (pinned && target && target !== pinned)
    return refuse(
      `it is asked to run on one model (${pinned}), so its allowance is never swapped for another. Nothing changed. Name no model to keep it on that one, or have the first mate clear the pin first (${seatTool("update_task")} --account any).`,
    );
  // A spent allowance binds no account at a move, so the task would reopen on none.
  // i18n-exempt: a tool answer served only to a connected program, in English
  if (named.note)
    return refuse(
      `${named.label} cannot take it now. ${named.note} Nothing changed, and no other account, model or computer was chosen for it. It passes once that allowance resets.`,
    );
  /** The model is pinned beside the account only when the caller named one, or it was pinned already. */
  const lane = ask.model !== undefined || pinned ? named.lane : undefined;

  const before = {
    ask: record.shape?.account_ask,
    forced: accountForceOf(record) !== undefined,
  };
  const sameAccount = crew.boundAccount(id) === named.key;
  const sameModel = !target || record.model === target;
  const forcing = named.force && ask.adminForce ? ask.adminForce : undefined;
  const pin = () =>
    tasks.updateFields(
      id,
      {
        accountAsk: {
          ask: named.key,
          // i18n-exempt: the task's timeline line, in the English update_task writes it in
          words: `only ${named.label}`,
          ...(forcing ? { force: adminForceLine(forcing, named.label) } : {}),
        },
      },
      "captain",
    );
  /** Once it runs on the model, the model is pinned beside the account, as a launch pins it. */
  const pinModel = () => {
    if (lane)
      tasks.updateFields(
        id,
        { laneModel: { model: lane.model, words: laneWords(lane) } },
        "captain",
      );
  };
  /** The ask as it stood: clearing it drops the force and the model's pin with it, so each is put back. */
  const unpin = () =>
    tasks.atomic(
      () => {
        // i18n-exempt: the task's timeline line, in the English update_task writes it in
        const words = "as before: its move did not run";
        // i18n-exempt: the task's timeline line, in the English update_task writes it in
        const any = { ask: null, words: `any account, ${words}` };
        tasks.updateFields(id, { accountAsk: any }, "captain");
        if (!before.ask) return;
        // i18n-exempt: the task's timeline line, in the English update_task writes it in
        const was = { ask: before.ask, words: `only ${before.ask}, ${words}` };
        // i18n-exempt: the task's timeline line, in the English update_task writes it in
        const force = before.forced ? { force: `Admin force kept on ${before.ask}, ${words}` } : {};
        // i18n-exempt: the task's timeline line, in the English update_task writes it in
        const model = pinned ? { model: pinned, words: `only ${pinned}, ${words}` } : undefined;
        tasks.updateFields(
          id,
          { accountAsk: { ...was, ...force }, ...(model ? { laneModel: model } : {}) },
          "captain",
        );
      },
      () => {},
    );

  const answer = (move: "yes" | "already" | "after_turn", text: string): MoveTaskAnswer => {
    const now = tasks.get(id);
    const hold = crew.turnStartedAt(id) === null ? crew.laneHold(id) : undefined;
    const on = now?.shape?.model_ask ? launchedLane(named, where) : undefined;
    return {
      ok: true,
      move,
      agent: crew.turnStartedAt(id) !== null ? "working" : hold ? "held" : "idle",
      ...(hold ? { held_by: hold.kind } : {}),
      account: named.label,
      computer: where,
      ...(now?.model ? { model: now.model } : {}),
      ...(accountForceOf(now) !== undefined ? { forced: true as const } : {}),
      ...(on ? { lane: on } : {}),
      text,
    };
  };

  if (sameAccount && sameModel) {
    tasks.atomic(
      () => {
        pin();
        pinModel();
      },
      () => {},
    );
    crew.deliverLane(id);
    // i18n-exempt: a tool answer served only to a connected program, in English
    return answer(
      "already",
      `${handle} already runs on that account${target ? " and model" : ""}. It is asked to stay there now, and what waits on its lane was handed to its crewmate.`,
    );
  }

  pin();
  if (!sameModel && target) {
    const move = { by: "captain" as const, model: target };
    const asked = await moves.requestMove(id, move);
    if (!asked.ok) {
      unpin();
      // i18n-exempt: a tool answer served only to a connected program, in English
      return refuse(`${asked.text} Nothing changed.`);
    }
    // Joins the move the ask began; a turn that began first leaves it waiting on the record.
    await moves.runMove(id, move);
    const now = tasks.get(id);
    // i18n-exempt: a tool answer served only to a connected program, in English
    if (now?.shape?.model_switch)
      return answer(
        "after_turn",
        `${asked.text} It is asked onto that account now; call move_task again once it has moved to pin it to that model.`,
      );
    if (now?.model !== target) {
      unpin();
      // i18n-exempt: a tool answer served only to a connected program, in English
      return refuse(
        "the app could not reopen it on that model; its Activity says why. Nothing changed.",
      );
    }
    // i18n-exempt: a tool answer served only to a connected program, in English
    if (crew.boundAccount(id) !== named.key)
      return refuse(
        `it reopened on ${target}, and that account did not take it; its Activity says why. It is asked onto that account and takes no other.`,
      );
    pinModel();
    return answer("yes", asked.text);
  }

  const switched = await moves.switchAccount(id, named.key, { queueIfBusy: true });
  if (!switched.ok) {
    unpin();
    // i18n-exempt: a tool answer served only to a connected program, in English
    return refuse(`${englishOf(switched.said)} Nothing changed.`);
  }
  // The switch keeps its model, so the pin holds whether it ran now or waits for the turn's end.
  pinModel();
  // i18n-exempt: a tool answer served only to a connected program, in English
  return crew.boundAccount(id) === named.key
    ? answer("yes", englishOf(switched.said))
    : answer("after_turn", `${englishOf(switched.said)} It is asked onto that account now.`);
}

/**
 * What the connector asks of the crew for a task: `new_task`'s start with the
 * pictures it came with, `start_task`'s launch and `move_task`'s move, wired
 * where the core starts the connector.
 */
export function connectorTaskMoves(
  tasks: TaskService,
  crew: {
    intake: Pick<TaskIntake, "commission">;
    placement: TaskPlacement;
    starts: CrewStarts;
    moves: TaskMoves;
    boundAccount(taskId: string): string | undefined;
    facts: {
      turnStartedAt(taskId: string): number | null;
      laneHold(taskId: string): { kind: string } | undefined;
    };
    watch: { deliverLane(taskId: string): void };
  },
) {
  return {
    startTask: ({ images, ...task }: NewTask) =>
      crew.intake.commission({
        ...task,
        ...(images?.length
          ? { alongside: (taskId) => keepProgramPictures(tasks, taskId, images) }
          : {}),
      }),
    launchTask: (ask: Parameters<typeof launchTaskOn>[1]) =>
      launchTaskOn({ tasks, placement: crew.placement, starts: crew.starts }, ask),
    moveTask: (ask: MoveTaskAsk) =>
      moveStartedTaskOn(
        {
          tasks,
          placement: crew.placement,
          moves: crew.moves,
          boundAccount: (taskId) => crew.boundAccount(taskId),
          turnStartedAt: (taskId) => crew.facts.turnStartedAt(taskId),
          laneHold: (taskId) => crew.facts.laneHold(taskId),
          deliverLane: (taskId) => crew.watch.deliverLane(taskId),
        },
        ask,
      ),
  };
}
