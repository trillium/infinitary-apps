import {
  type OtlpBodies,
  otlpAttributes,
  otlpNanos,
  otlpResource,
} from "../usageReport/usageReportFormats";
import type { ToolActivityEvent } from "./toolActivity";

/** The log record's name, as the listener's readers and Sidecar's reader match it. */
export const TOOL_CALL_EVENT = "infinitary.tool.call";

const SCOPE = { name: "infinitary.tool-activity", version: "1" };

/** OTLP's severity numbers: INFO for a call that worked, ERROR for one that did not. */
const SEVERITY_INFO = 9;
const SEVERITY_ERROR = 17;

/**
 * The feed's events as one OTLP/HTTP JSON logs body. The events were
 * redacted and cut when recorded (`recordToolActivity`), so this only names
 * them: `process.command_line`, `tool_name`, `success` and `duration_ms` are
 * the names the listener's 7-day file keeps, and every other attribute
 * (arguments, the returned text, the caller) goes to Sidecar alone, never to
 * a file on disk.
 */
export function toolCallBodies(events: readonly ToolActivityEvent[], computer: string): OtlpBodies {
  if (events.length === 0) return {};
  const logRecords = events.map((event) => ({
    timeUnixNano: otlpNanos(event.at),
    observedTimeUnixNano: otlpNanos(event.at),
    severityNumber: event.outcome === "ok" ? SEVERITY_INFO : SEVERITY_ERROR,
    severityText: event.outcome === "ok" ? "INFO" : "ERROR",
    body: { stringValue: TOOL_CALL_EVENT },
    attributes: otlpAttributes({
      "event.name": TOOL_CALL_EVENT,
      "event.timestamp": new Date(event.at).toISOString(),
      "host.name": computer,
      "infinitary.computer": computer,
      "infinitary.tool.kind": event.kind,
      tool_name: event.tool,
      "process.command_line": event.ran,
      "infinitary.caller": event.caller,
      success: event.outcome === "ok" ? "true" : "false",
      duration_ms: String(event.durationMs),
      "infinitary.tool.args": event.args,
      "infinitary.tool.returned": event.returned,
      "infinitary.tool.omitted": event.argsOmitted + event.returnedOmitted,
      "infinitary.tool.pictures": event.pictures,
    }),
  }));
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
