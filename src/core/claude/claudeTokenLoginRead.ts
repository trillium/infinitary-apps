import { forgetPolicyAnswer, readPolicyLogin, type TokenLogin } from "./tokenLogin";

/**
 * Starts the installed Claude client on one token file to learn whose login
 * the token is (docs/claude-client.md, "Which login a token file is"). The
 * token goes to the client on its descriptor and nowhere else; the app sends
 * no request with it. The client keeps its signed policy answer in the
 * token's own folder, which the caller reads after each step.
 */

/** How long the client has to write its policy answer after it starts. */
const POLICY_WAIT_MS = 4000;
const POLICY_POLL_MS = 250;

/** What one client start tells: an email when the SDK's account info names the account. */
export type ClientProbe = (input: {
  token: string;
  configDir: string;
  /** False starts the client with no prompt. True runs one short turn. */
  turn: boolean;
  /**
   * Awaited while the client is still running, after its account info
   * answers: the client writes its policy answer only while it runs.
   */
  hold: () => Promise<unknown>;
}) => Promise<{ email?: string; answered?: true } | undefined>;

export type LoginRead = {
  login?: TokenLogin;
  turn: boolean;
  /**
   * Claude answered: a policy answer arrived or the short turn ended in
   * success. A start that never reached Claude, offline included, is not
   * this token's one check and is made again at the next adoption.
   */
  ran: boolean;
};

export type LoginReadDeps = {
  probe: ClientProbe;
  wait?: (ms: number) => Promise<void>;
  /**
   * When the token file last changed, in milliseconds. A policy answer the
   * client received no later than this belongs to an earlier token, so it is
   * set aside and the client is started to learn this token's.
   */
  fileChangedAt?: number;
  /** False reads only the answer in the folder and starts nothing (a token already checked once). */
  start?: boolean;
};

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function policyWithin(
  configDir: string,
  wait: (ms: number) => Promise<void>,
  since: number | undefined,
): Promise<TokenLogin | undefined> {
  for (let waited = 0; ; waited += POLICY_POLL_MS) {
    const login = readPolicyLogin(configDir, since);
    if (login || waited >= POLICY_WAIT_MS) return login;
    await wait(POLICY_POLL_MS);
  }
}

/**
 * The login a token file signs in as: the signed answer already in its
 * folder, else one client start with no prompt (the SDK's account info, then
 * the answer), else one short turn. `turn` says the short turn ran.
 */
export async function readTokenLogin(
  token: string,
  configDir: string,
  deps: LoginReadDeps,
): Promise<LoginRead> {
  const wait = deps.wait ?? sleep;
  const since = deps.fileChangedAt;
  const kept = readPolicyLogin(configDir, since);
  if (kept) return { login: kept, turn: false, ran: false };
  if (deps.start === false) return { turn: false, ran: false };
  if (since !== undefined) forgetPolicyAnswer(configDir);
  const hold = () => policyWithin(configDir, wait, since);
  const started = await deps.probe({ token, configDir, turn: false, hold }).catch(() => undefined);
  const answered = readPolicyLogin(configDir, since);
  if (answered) {
    return {
      login: started?.email ? { ...answered, email: started.email, source: "sdk" } : answered,
      turn: false,
      ran: true,
    };
  }
  if (started?.email) {
    return { login: { email: started.email, source: "sdk" }, turn: false, ran: true };
  }
  const turned = await deps.probe({ token, configDir, turn: true, hold }).catch(() => undefined);
  const afterTurn = readPolicyLogin(configDir, since);
  if (afterTurn) {
    return {
      login: {
        ...afterTurn,
        ...(turned?.email ? { email: turned.email } : {}),
        source: "turn",
      },
      turn: true,
      ran: true,
    };
  }
  return {
    ...(turned?.email ? { login: { email: turned.email, source: "turn" as const } } : {}),
    turn: true,
    ran: turned?.answered === true,
  };
}
