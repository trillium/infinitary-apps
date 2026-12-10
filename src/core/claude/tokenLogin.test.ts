import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ACCOUNT_A, ACCOUNT_B, policyAnswerFile } from "../../../tests/helpers/policyAnswer";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import {
  loginDisplay,
  nameContradictsLogin,
  POLICY_ANSWER_FILE,
  parsePolicyAnswer,
  readPolicyLogin,
  sameLogin,
  TokenLoginBook,
  withKnownEmail,
} from "./tokenLogin";

/** The plan's words (FORK-65): the login is the client's signed policy answer, named by email or "Claude account" and 8 hex digits. */
describe("the login in a signed policy answer", () => {
  it("reads the account from sub and the organization from aud", () => {
    expect(parsePolicyAnswer(policyAnswerFile(ACCOUNT_A))).toEqual(ACCOUNT_A);
  });

  it("reads none from an answer that is not a signed one", () => {
    expect(parsePolicyAnswer("not json")).toBeUndefined();
    expect(parsePolicyAnswer('{"jws":"one-part"}')).toBeUndefined();
    const noSub = Buffer.from(JSON.stringify({ aud: "org" })).toString("base64url");
    expect(parsePolicyAnswer(JSON.stringify({ jws: `h.${noSub}.s` }))).toBeUndefined();
  });

  it("reads the answer a client kept in the token's folder", () => {
    const folder = scratchDir("token-login-folder-");
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, POLICY_ANSWER_FILE), policyAnswerFile(ACCOUNT_B));
    expect(readPolicyLogin(folder)).toEqual({ ...ACCOUNT_B, source: "policy" });
    expect(readPolicyLogin(join(folder, "missing"))).toBeUndefined();
  });
});

describe("the login in words", () => {
  const login = { ...ACCOUNT_A, source: "policy" as const };

  it("names an account no login file names by 8 hex digits of its id", () => {
    expect(loginDisplay(login, "Claude account")).toBe("Claude account 3b1f2c4d");
  });

  it("names it by email when a login file on the computer names the same account", () => {
    const named = withKnownEmail(login, [
      {
        email: "grace@example.com",
        account: ACCOUNT_A.account,
        organization: ACCOUNT_A.organization,
      },
    ]);
    expect(loginDisplay(named, "Claude account")).toBe("grace@example.com");
  });

  it("does not take the email of another account or organization", () => {
    const known = [
      {
        email: "other@example.com",
        account: ACCOUNT_B.account,
        organization: ACCOUNT_B.organization,
      },
      {
        email: "sameacct@example.com",
        account: ACCOUNT_A.account,
        organization: ACCOUNT_B.organization,
      },
    ];
    expect(withKnownEmail(login, known).email).toBeUndefined();
  });
});

describe("whether two logins are one account", () => {
  it("needs the account and the organization to agree", () => {
    expect(sameLogin(ACCOUNT_A, ACCOUNT_A)).toBe(true);
    expect(sameLogin(ACCOUNT_A, ACCOUNT_B)).toBe(false);
    expect(
      sameLogin(ACCOUNT_A, { account: ACCOUNT_A.account, organization: ACCOUNT_B.organization }),
    ).toBe(false);
  });

  it("falls back to the email, in any letter case, and otherwise cannot say", () => {
    expect(sameLogin({ email: "A@Example.com" }, { email: "a@example.com" })).toBe(true);
    expect(sameLogin({ email: "a@example.com" }, { email: "b@example.com" })).toBe(false);
    expect(sameLogin({ account: "x" }, { email: "b@example.com" })).toBeUndefined();
  });
});

describe("a name that holds a different email", () => {
  it("warns only when the name holds an email and the known one differs", () => {
    expect(nameContradictsLogin("ada@example.com", "grace@example.com")).toBe(true);
    expect(nameContradictsLogin("Ada@Example.com", "ada@example.com")).toBe(false);
    expect(nameContradictsLogin("work laptop", "grace@example.com")).toBe(false);
    expect(nameContradictsLogin("ada@example.com", undefined)).toBe(false);
  });
});

describe("the logins kept by token fingerprint", () => {
  it("returns a login for the same token and none for another", () => {
    const file = join(scratchDir("token-login-book-"), "logins.json");
    const book = new TokenLoginBook(file);
    book.put("sk-ant-oat01-made-up-one", { ...ACCOUNT_A, source: "policy" }, 1);
    expect(new TokenLoginBook(file).get("sk-ant-oat01-made-up-one")?.account).toBe(
      ACCOUNT_A.account,
    );
    expect(book.get("sk-ant-oat01-made-up-two")).toBeUndefined();
  });
});
