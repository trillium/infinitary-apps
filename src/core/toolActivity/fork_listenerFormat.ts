import {
  type OtlpBodies,
  otlpAttributes,
  otlpNanos,
  otlpResource,
} from "../usageReport/usageReportFormats";
import type { ToolActivityEvent } from "./toolActivity";

/** The log record's name; the listener's Sidecar pipeline and Sidecar's reader key on the fleet_shell.* attributes below, not on it. */
export const TOOL_CALL_EVENT = "infinitary.tool.call";

const SCOPE = { name: "infinitary.tool-activity", version: "1" };

/** OTLP's severity numbers: INFO for a call that worked, ERROR for one that did not. */
const SEVERITY_INFO = 9;
const SEVERITY_ERROR = 17;

/**
 * The feed's events as one OTLP/HTTP JSON logs body. The events were
 * redacted and cut when recorded (`recordToolActivity`), so this only names
 * them: `process.command_line`, `tool_name`, `success` and `duration_ms` are
 * the names the listener's 7-day file keeps. The `fleet_shell.*` names and
 * `process.exit.code` are the ones the listener's Sidecar pipeline filters on
 * (`fleet_shell.call_id`) and Sidecar's reader maps; the returned text goes in
 * `fleet_shell.stdout`, which the file pipeline drops, so it is never on disk.
 * A call another computer sent (`event.computer`) keeps its own computer's name.
 */
export function toolCallBodies(events: readonly ToolActivityEvent[], computer: string): OtlpBodies {
  if (events.length === 0) return {};
  const logRecords = events.map((event) => {
    const where = event.computer ?? computer;
    return {
      timeUnixNano: otlpNanos(event.at),
      observedTimeUnixNano: otlpNanos(event.at),
      severityNumber: event.outcome === "ok" ? SEVERITY_INFO : SEVERITY_ERROR,
      severityText: event.outcome === "ok" ? "INFO" : "ERROR",
      body: { stringValue: TOOL_CALL_EVENT },
      attributes: otlpAttributes({
        "event.name": TOOL_CALL_EVENT,
        "event.timestamp": new Date(event.at).toISOString(),
        "host.name": where,
        "infinitary.computer": where,
        // seq starts again at each start, so the start time of the call joins it.
        "fleet_shell.call_id": `${where}-${event.at}-${event.seq}`,
        "fleet_shell.computer": where,
        "fleet_shell.tool": event.tool,
        "process.exit.code": event.outcome === "ok" ? 0 : 1,
        "fleet_shell.stdout": event.returned,
        "infinitary.tool.kind": event.kind,
        tool_name: event.tool,
        "process.command_line": event.ran,
        "infinitary.caller": event.caller,
        success: event.outcome === "ok" ? "true" : "false",
        duration_ms: String(event.durationMs),
        "infinitary.tool.args": event.args,
        "infinitary.tool.omitted": event.argsOmitted + event.returnedOmitted,
        "infinitary.tool.pictures": event.pictures,
      }),
    };
  });
  return {
    logs: {
      resourceLogs: [
        {
          resource: otlpResource({ "host.name": computer }),
          scopeLogs: [{ scope: SCOPE, logRecords }],
        },
      ],
    },
  };
}
