import type { ClientCopyAnswer, TaskClientCopy } from "../clientCopy/export";
import type { ClientCopyOpInput } from "./clientCopyCommands";
import type { AxiCallMessage } from "./protocol";

/** The client copy command's one operation: the page is written inside the folder the shell was in. */
export async function clientCopyOp(
  clientCopy: TaskClientCopy | undefined,
  message: AxiCallMessage,
  cwd: string,
): Promise<ClientCopyAnswer> {
  // i18n-exempt: the client copy command's answers are read by a crewmate, in English
  if (!clientCopy) return { text: "This task has no client copy command.", refused: "refused" };
  if (message.op !== "clientCopy.export")
    // i18n-exempt: the client copy command's answers are read by a crewmate, in English
    return { text: "The client copy command does not do that.", refused: "invalid" };
  const input = (message.input ?? {}) as Partial<ClientCopyOpInput["clientCopy.export"]>;
  try {
    return await clientCopy.export({
      project: String(input.project ?? ""),
      out: String(input.out ?? ""),
      cwd: cwd || ".",
      ...(typeof input.title === "string" ? { title: input.title } : {}),
    });
  } catch (caught) {
    return {
      text: caught instanceof Error ? caught.message : String(caught),
      refused: "refused",
    };
  }
}
