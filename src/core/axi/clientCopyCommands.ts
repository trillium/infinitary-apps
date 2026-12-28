import { CLIENT_COPY_COMMAND } from "@shared/clientCopy";
import { encode } from "@toon-format/toon";
import { AxiError } from "axi-sdk-js";
import type { ClientCopyAnswer } from "../clientCopy/export";
import type { AxiArguments, TaskAxiCli } from "./cli";
import type { ChannelReply } from "./protocol";

/**
 * `infinitary-client-copy-axi` (docs/axi-commands.md, "The client copy
 * command"; docs/client-copy.md): writes one project's client copy, a
 * read-only page the captain can send a client, into the crewmate's folder.
 */

export type ClientCopyOp = "clientCopy.export";

export type ClientCopyOpInput = {
  "clientCopy.export": { project: string; out: string; title?: string };
};

export type ClientCopyReply = ChannelReply<ClientCopyAnswer>;

export type ClientCopyConnection = {
  call: <Op extends ClientCopyOp>(
    command: string,
    op: Op,
    input: ClientCopyOpInput[Op],
  ) => Promise<ClientCopyReply>;
};

// i18n-exempt: the client copy command's answers are read by a crewmate, in English
const DESCRIPTION =
  "Write one project's client copy: a single read-only HTML page of its tasks, their progress, decisions the crew put to the captain and merged changes. It never carries models, accounts, computers, paths, costs, reports or evidence.";

// i18n-exempt: the client copy command's answers are read by a crewmate, in English
const HELP = [
  `Run \`${CLIENT_COPY_COMMAND} export "<project name>" --out <file>.html [--title "<heading>"]\` to write the page inside your working folder`,
  "Scratch and the personal workspace have no client copy",
];

function output(reply: ClientCopyReply): string {
  if (reply.kind !== "answer")
    throw new AxiError(
      "The answer did not come back in time. Run the same command again to read it.",
      "BUSY",
    );
  const answer = reply.answer;
  if (answer.refused)
    throw new AxiError(
      answer.text ?? "Refused.",
      answer.refused === "invalid" ? "VALIDATION_ERROR" : "REFUSED",
      HELP,
    );
  return `${encode(answer.data ?? {})}\n${encode({ help: HELP.slice(1) })}\n`;
}

function textFlag(args: AxiArguments, flag: string): string | undefined {
  const value = args.flags[flag];
  return typeof value === "string" && value.trim() ? value : undefined;
}

export function clientCopyAxi(
  version: string,
  connect: () => Promise<ClientCopyConnection>,
): TaskAxiCli<ClientCopyConnection> {
  // i18n-exempt: the client copy command's answers are read by a crewmate, in English
  return {
    name: CLIENT_COPY_COMMAND,
    description: DESCRIPTION,
    version,
    connect,
    bare: "what this command is for and how to use it",
    home: async () =>
      `${encode({ command: CLIENT_COPY_COMMAND, purpose: DESCRIPTION })}\n${encode({ help: HELP })}\n`,
    commands: {
      export: {
        usage: 'export "<project name>" --out <file>.html [--title "<heading>"]',
        description:
          "Write the named project's client copy to the file. The page lists every task of the project with a closed decision card, newest first.",
        flags: { "--out": "value", "--title": "value" },
        run: async (args, connection) => {
          const project = args.positional.join(" ").trim();
          if (!project)
            throw new AxiError("Name the project to export.", "VALIDATION_ERROR", HELP.slice(0, 1));
          const out = textFlag(args, "--out");
          if (!out)
            throw new AxiError(
              "Give the file to write with --out.",
              "VALIDATION_ERROR",
              HELP.slice(0, 1),
            );
          const title = textFlag(args, "--title");
          return output(
            await connection.call("export", "clientCopy.export", {
              project,
              out,
              ...(title ? { title } : {}),
            }),
          );
        },
      },
    },
  };
}
