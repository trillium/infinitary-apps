import { readPolicyLogin, type TokenLogin } from "./tokenLogin";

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
}) => Promise<{ email?: string } | undefined>;

export type LoginRead = { login?: TokenLogin; turn: boolean };

export type LoginReadDeps = {
  probe: ClientProbe;
  wait?: (ms: number) => Promise<void>;
};

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function policyWithin(
  configDir: string,
  wait: (ms: number) => Promise<void>,
): Promise<TokenLogin | undefined> {
  for (let waited = 0; ; waited += POLICY_POLL_MS) {
    const login = readPolicyLogin(configDir);
    if (login || waited >= POLICY_WAIT_MS) return login;
    await wait(POLICY_POLL_MS);
  }
}

/**
 * The login a token file signs in as: the signed answer already in its
 * folder, else one client start with no prompt (the SDK's account info, then
 * the answer), else one short turn. `turn` says the short turn ran, so the
 * row can say it.
 */
export async function readTokenLogin(
  token: string,
  configDir: string,
  deps: LoginReadDeps,
): Promise<LoginRead> {
  const wait = deps.wait ?? sleep;
  const kept = readPolicyLogin(configDir);
  if (kept) return { login: kept, turn: false };
  const started = await deps.probe({ token, configDir, turn: false }).catch(() => undefined);
  const answered = await policyWithin(configDir, wait);
  if (answered) {
    return {
      login: started?.email ? { ...answered, email: started.email, source: "sdk" } : answered,
      turn: false,
    };
  }
  if (started?.email) return { login: { email: started.email, source: "sdk" }, turn: false };
  const turned = await deps.probe({ token, configDir, turn: true }).catch(() => undefined);
  const afterTurn = await policyWithin(configDir, wait);
  if (afterTurn) {
    return {
      login: {
        ...afterTurn,
        ...(turned?.email ? { email: turned.email } : {}),
        source: "turn",
      },
      turn: true,
    };
  }
  return {
    ...(turned?.email ? { login: { email: turned.email, source: "turn" as const } } : {}),
    turn: true,
  };
}
