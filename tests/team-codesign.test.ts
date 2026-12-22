import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

/**
 * The fork's Apple-team signing identity (docs/local-code-signing.md, "A fork
 * signed by an Apple team"). Intent, from the captain's words in the task:
 * sign fork builds with a certificate of team 85PWBA3B59 so the Keychain files
 * Secrets' key under `teamid:` and stops refusing it after launcher changes.
 * Every call runs against the stand-in `security` and `codesign`; what macOS
 * does with the grant is proved on ultra, not here.
 */

const repoRoot = join(__dirname, "..");
const teamScript = join(repoRoot, "scripts", "team-codesign.mjs");
const verifyScript = join(repoRoot, "scripts", "verify-local-codesign.mjs");
const fixtures = join(repoRoot, "tests", "fixtures", "local-codesign");
const fakeSecurity = join(fixtures, "security.sh");
const fakeCodesign = join(fixtures, "codesign.sh");
const onMacOS = process.platform === "darwin";
const TEAM = "85PWBA3B59";
const LOGIN_KEYCHAIN = "/Users/test/Library/Keychains/login.keychain-db";

const dirs: string[] = [];
function scratch() {
  const dir = mkdtempSync(join(tmpdir(), "infinitary-team-codesign-"));
  dirs.push(dir);
  return dir;
}
afterAll(() => {
  for (const dir of dirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

const openssl = (args: string[]) =>
  execFileSync("/usr/bin/openssl", args, { stdio: ["ignore", "pipe", "ignore"] });

/** A signing folder the way a first `pnpm package:mac` leaves it, with the stand-in tools. */
function material() {
  const dir = scratch();
  chmodSync(fakeSecurity, 0o755);
  chmodSync(fakeCodesign, 0o755);
  openssl([
    "req", "-x509", "-newkey", "rsa:2048", "-sha256", "-nodes", "-days", "1",
    "-subj", "/CN=Infinitary Local Dev",
    "-keyout", join(dir, "k.pem"), "-out", join(dir, "local-codesign.cert.pem"),
  ]);
  writeFileSync(join(dir, "secret"), "test-secret\n", { mode: 0o600 });
  writeFileSync(join(dir, "local-codesign.p12"), "bundle");
  const securityLog = join(dir, "security.log");
  const codesignLog = join(dir, "codesign.log");
  writeFileSync(join(dir, "verify-count"), "0");
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    INFINITARY_LOCAL_CODESIGN_DIR: dir,
    INFINITARY_SECURITY_BIN: fakeSecurity,
    INFINITARY_CODESIGN_BIN: fakeCodesign,
    INFINITARY_FAKE_SECURITY_LOG: securityLog,
    INFINITARY_FAKE_CODESIGN_LOG: codesignLog,
    INFINITARY_FAKE_VERIFY_COUNT: join(dir, "verify-count"),
    INFINITARY_FAKE_KEYCHAIN: join(dir, "infinitary-local.keychain-db"),
  };
  const node = (script: string, args: string[], extra: NodeJS.ProcessEnv = {}) =>
    spawnSync(process.execPath, [script, ...args], {
      cwd: repoRoot,
      encoding: "utf8",
      env: { ...env, ...extra },
    });
  const lines = (file: string) =>
    existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as string[]) : [];
  return { dir, node, securityCalls: () => lines(securityLog), codesignCalls: () => lines(codesignLog) };
}

describe.skipIf(!onMacOS)("installing the team certificate", () => {
  it("makes a request, then puts the certificate and its key only in the dedicated keychain", () => {
    const m = material();
    const requested = m.node(teamScript, ["request"]);
    expect(requested.status).toBe(0);
    const csr = requested.stdout.trim().split("\n").pop() as string;
    expect(csr).toBe(join(m.dir, "team-codesign.csr"));

    const cer = issue(m.dir, csr, TEAM);
    const installed = m.node(teamScript, ["install", cer]);
    expect(installed.stderr).toBe("");
    expect(installed.status).toBe(0);

    const identity = JSON.parse(readFileSync(join(m.dir, "team-identity.json"), "utf8"));
    expect(identity).toMatchObject({ name: "Apple Development: Test (ABCDE12345)", teamId: TEAM });
    expect(existsSync(join(m.dir, "team-codesign.key.pem")), "the raw key is gone once it is in the bundle").toBe(false);

    const calls = m.securityCalls();
    const keychain = join(m.dir, "infinitary-local.keychain-db");
    const imported = calls.find((c) => c[0] === "import" && c.includes(join(m.dir, "team-codesign.p12")));
    expect(imported, "the team bundle is imported").toBeDefined();
    expect(imported).toContain(keychain);
    expect(imported).toContain("/usr/bin/codesign");
    expect(calls.some((c) => c[0] === "set-key-partition-list" && c.includes(keychain))).toBe(true);
    const keyOps = calls.filter((c) => ["import", "set-key-partition-list", "unlock-keychain", "find-identity"].includes(c[0] ?? ""));
    expect(keyOps.flat(), "no key operation reaches the login keychain").not.toContain(LOGIN_KEYCHAIN);
    expect(calls.flat(), "no call asks for a password dialog").not.toContain("-u");
  });

  it("refuses a certificate of another team and leaves the keychain alone", () => {
    const m = material();
    const csr = m.node(teamScript, ["request"]).stdout.trim().split("\n").pop() as string;
    const cer = issue(m.dir, csr, "Y44V95NP6K");
    const result = m.node(teamScript, ["install", cer]);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(`team Y44V95NP6K, not ${TEAM}`);
    expect(m.securityCalls().some((c) => c[0] === "import")).toBe(false);
    expect(existsSync(join(m.dir, "team-identity.json"))).toBe(false);
  });

  it("refuses a certificate Apple did not issue", () => {
    const m = material();
    const csr = m.node(teamScript, ["request"]).stdout.trim().split("\n").pop() as string;
    const cer = issue(m.dir, csr, TEAM, "Somebody Else");
    const result = m.node(teamScript, ["install", cer]);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("not issued by Apple");
  });

  it("refuses a certificate made for another key", () => {
    const m = material();
    const csr = m.node(teamScript, ["request"]).stdout.trim().split("\n").pop() as string;
    rmSync(csr);
    rmSync(join(m.dir, "team-codesign.key.pem"));
    const other = m.node(teamScript, ["request"]).stdout.trim().split("\n").pop() as string;
    const cer = issue(m.dir, other, TEAM);
    // Replace the pending key by one the certificate was not made for.
    rmSync(join(m.dir, "team-codesign.key.pem"));
    openssl(["genrsa", "-out", join(m.dir, "team-codesign.key.pem"), "2048"]);
    const result = m.node(teamScript, ["install", cer]);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("not for the pending signing request's key");
  });
});

/** A certificate for `request`'s key with the subject Apple gives a development certificate of `unit`. */
function issue(dir: string, _request: string, unit: string, issuer = "Apple Worldwide Developer Relations Certification Authority") {
  const caKey = join(dir, `ca-${unit}.key`);
  const caCert = join(dir, `ca-${unit}.pem`);
  openssl(["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-subj", `/CN=${issuer}`, "-keyout", caKey, "-out", caCert]);
  const csrWithSubject = join(dir, `request-${unit}.csr`);
  // Apple issues from the request's public key under its own subject, so rebuild the request with the wanted one.
  const key = join(dir, "team-codesign.key.pem");
  openssl(["req", "-new", "-key", key, "-subj", `/OU=${unit}/CN=Apple Development: Test (ABCDE12345)`, "-out", csrWithSubject]);
  const out = join(dir, `issued-${unit}.cer`);
  openssl(["x509", "-req", "-in", csrWithSubject, "-CA", caCert, "-CAkey", caKey, "-CAcreateserial", "-days", "1", "-outform", "DER", "-out", out]);
  return out;
}

describe.skipIf(!onMacOS)("verifying a packaged fork app", () => {
  const app = "/Applications/Fake.app";

  it("expects the team requirement and the team identifier once the certificate is installed", () => {
    const m = material();
    writeFileSync(join(m.dir, "designated-requirement.txt"), 'identifier "x" and certificate leaf = H"abc"\n');
    writeFileSync(join(m.dir, "team-identity.json"), JSON.stringify({ name: "Apple Development: Test (ABCDE12345)", teamId: TEAM }));

    const signedByTeam = m.node(verifyScript, ["--packaged", app], { INFINITARY_FAKE_TEAM_ID: TEAM });
    expect(signedByTeam.status).toBe(0);
    const verified = m.codesignCalls().find((c) => c.includes("--verify"));
    expect(verified?.join(" ")).toContain(
      `=identifier "com.getinfinitary.infinitary.dev" and anchor apple generic and certificate leaf[subject.OU] = "${TEAM}"`,
    );

    const signedByAnotherTeam = m.node(verifyScript, ["--packaged", app], { INFINITARY_FAKE_TEAM_ID: "Y44V95NP6K" });
    expect(signedByAnotherTeam.status).toBe(1);
    expect(signedByAnotherTeam.stdout).toContain(`FAIL ${app}`);
  });

  it("keeps expecting the local requirement before a team certificate is installed", () => {
    const m = material();
    writeFileSync(join(m.dir, "designated-requirement.txt"), 'identifier "x" and certificate leaf = H"abc"\n');
    const result = m.node(verifyScript, ["--packaged", app]);
    expect(result.status).toBe(0);
    expect(m.codesignCalls().find((c) => c.includes("--verify"))?.join(" ")).toContain('=identifier "x" and certificate leaf = H"abc"');
  });
});
