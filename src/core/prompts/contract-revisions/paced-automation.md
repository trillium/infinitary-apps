# A paced automation

The captain's decision on Infinitary SCR-629: the heartbeat rule may change its own interval, bounded by a floor of 15 minutes and a ceiling of 4 hours, slowing after 3 quiet runs in a row and back to 15 minutes on news, with every change logged.

- The first mate's `automation-edit` line gains `paced`, its one home: only for an every-N-minutes rule and only when the captain asks, `paced true` lets the app set the rule's interval from its runs; each run ends with one line "Found: quiet - ..." when it found nothing that needed the first mate or the captain, or "Found: news - ..." otherwise; every 3 quiet runs in a row double the interval up to 4 hours, and a run that is not quiet puts it back to 15 minutes; `paced false` stops that and keeps the interval as it stands.
- What counts as news stays the first mate's judgment: the host reads only the first word of the run's last Found line, and holds the floor, the ceiling and the ladder itself (`src/core/orchestrator/quietPace.ts`).
- An `automation-edit` refusal names the one case pacing is refused, a rule that does not run every N minutes or comes from a project's files (`PACED_RULE_REFUSAL`).

The words add one sentence of about 80 words to the `automation-edit` line, which is served through the app action catalog.
