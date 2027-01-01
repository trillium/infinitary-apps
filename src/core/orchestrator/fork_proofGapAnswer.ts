import type { Card } from "@shared/cards";
import { cleanDecided, DECIDED_NOTE_KEY } from "@shared/fork_decided";
import { handleExempt, ownProject } from "@shared/fork_decisionHandle";
import { VALIDATION_GAPS_FIELD } from "@shared/liveValidation";
import type { TaskRecord } from "../storage/taskRecords";
import { StaleValidationDecisionError } from "../tasks/liveValidation";
import type { AutomaticChoiceFacts } from "./automaticChoice";
import type { WakeChoice } from "./captainWakes";
import type { CardInteractionEvidence } from "./cardEvidence";
import { forCrewmate } from "./cardSubmissionValue";
import type { CrewCore } from "./crewCore";
import { SUPERVISOR_STEER } from "./crewRuntime";
import { proofGapChoice, proofGapDecided } from "./fork_proofGapChoice";

/**
 * Just handle it's answer to a proof-gap card (docs/fleet.md, "A proof-gap
 * card"): `proofGapChoice` decides from typed facts alone. The click's own
 * resolution runs as the host and records the gap's acceptance in the same
 * transaction, then the task's timeline keeps a decided entry and no card
 * or note is raised. Returns whether it answered.
 */
export function answerProofGap(
  core: CrewCore,
  card: Card,
  record: TaskRecord,
  cardFacts: AutomaticChoiceFacts,
): boolean {
  if (cardFacts.setting.value !== "handle" || !card.taskId || !card.offerId) return false;
  const tasks = core.options.tasks;
  const repo = record.repoId ? core.options.repos.get(record.repoId) : undefined;
  const delivery = record.delivery;
  const asked = (delivery?.liveValidation?.permissions ?? []).filter(
    (permission) =>
      permission.state === "requested" &&
      permission.decision?.card === card.id &&
      permission.decision.offer === card.offerId,
  );
  const chosen = proofGapChoice(card, cardFacts, {
    ownProject: ownProject(repo) && !handleExempt(record),
    careful: tasks.policiesOf(record)?.rigor.value === "reviewed",
    asked,
  });
  if (!chosen) return false;
  const offer = card.offerId;
  const taskId = card.taskId;
  const answers = chosen.answers.length ? chosen.answers : undefined;
  const context = tasks.capture.decisionContext(taskId);
  const evidence: CardInteractionEvidence = {
    source: "host",
    ...(context ? { context } : { contextGap: "task-missing" }),
  };
  let closedAnswer: ReturnType<typeof core.cards.resolve>;
  try {
    closedAnswer = core.cards.resolve(
      card,
      chosen.action.id,
      chosen.action.id,
      answers,
      "host",
      evidence,
      () => {
        tasks.delivery.decideLiveValidation(taskId, {
          card: card.id,
          offer,
          action: chosen.action.id,
          label: chosen.action.label,
          head: delivery?.validationHead ?? "",
          ticked: answers?.find((answer) => answer.name === VALIDATION_GAPS_FIELD)?.values ?? [],
          by: "host",
        });
        tasks.noteProgress(
          taskId,
          // i18n-exempt: a task-record line the fork writes in English
          `Accepted a proof gap under Just handle it: ${card.title}`,
          "host",
          undefined,
          { [DECIDED_NOTE_KEY]: cleanDecided(proofGapDecided(card, chosen.action)) },
        );
      },
    );
  } catch (error) {
    // A gap that changed since the card was asked rolls the resolution back,
    // so the card stays for the captain's own answer.
    if (error instanceof StaleValidationDecisionError) return false;
    throw error;
  }
  const choice: WakeChoice = {
    id: chosen.action.id,
    label: chosen.action.label,
    ...(answers ? { answers } : {}),
  };
  if (!closedAnswer)
    void core.steer
      .steerInternal(
        taskId,
        {
          facts: {
            kind: "card-choice",
            to: "crewmate",
            card: { title: card.title, id: card.id },
            choice: forCrewmate(choice),
            automatic: { setting: "handle", source: cardFacts.setting.source },
          },
        },
        { ...SUPERVISOR_STEER, cardId: card.id },
      )
      .catch((caught: unknown) => {
        console.warn("[crew] proof-gap answer not delivered:", caught);
      });
  return true;
}
