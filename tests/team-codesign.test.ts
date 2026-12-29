import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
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
const forkHook = join(repoRoot, "scripts", "sign-fork-mac.mjs");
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
    "req",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-sha256",
    "-nodes",
    "-days",
    "1",
    "-subj",
    "/CN=Infinitary Local Dev",
    "-keyout",
    join(dir, "k.pem"),
    "-out",
    join(dir, "local-codesign.cert.pem"),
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
    existsSync(file)
      ? readFileSync(file, "utf8")
          .trim()
          .split("\n")
          .filter(Boolean)
          .map((l) => JSON.parse(l) as string[])
      : [];
  return {
    dir,
    env,
    node,
    securityCalls: () => lines(securityLog),
    codesignCalls: () => lines(codesignLog),
  };
}

/** The SHA-1 `security find-identity` prints for a certificate file. */
function sha1Of(cer: string) {
  const out = execFileSync(
    "/usr/bin/openssl",
    ["x509", "-inform", "DER", "-in", cer, "-noout", "-fingerprint", "-sha1"],
    { encoding: "utf8" },
  );
  return (/=([0-9A-F:]+)/.exec(out)?.[1] ?? "").replaceAll(":", "");
}

/** A certificate for the pending key with the subject Apple gives a development certificate of `unit`, issued by a CA called `issuer`. */
function issue(
  dir: string,
  unit: string,
  issuer = "Apple Worldwide Developer Relations Certification Authority",
  tag = unit,
) {
  const caKey = join(dir, `ca-${tag}.key`);
  const caCert = join(dir, `ca-${tag}.pem`);
  openssl([
    "req",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-days",
    "1",
    "-subj",
    `/CN=${issuer}`,
    "-keyout",
    caKey,
    "-out",
    caCert,
  ]);
  // Apple issues from the request's public key under its own subject, so rebuild the request with the wanted one.
  const csr = join(dir, `request-${tag}.csr`);
  openssl([
    "req",
    "-new",
    "-key",
    join(dir, "team-codesign.key.pem"),
    "-subj",
    `/OU=${unit}/CN=Apple Development: Test (ABCDE12345)`,
    "-out",
    csr,
  ]);
  const out = join(dir, `issued-${tag}.cer`);
  openssl([
    "x509",
    "-req",
    "-in",
    csr,
    "-CA",
    caCert,
    "-CAkey",
    caKey,
    "-CAcreateserial",
    "-days",
    "1",
    "-outform",
    "DER",
    "-out",
    out,
  ]);
  return out;
}

type Material = ReturnType<typeof material>;
const requestedKey = (m: Material) => m.node(teamScript, ["request"]);
/** Installs `cer` the way a Mac whose keychain holds it with a full chain answers. */
const install = (m: Material, cer: string) =>
  m.node(teamScript, ["install", cer], { INFINITARY_FAKE_TEAM_SHA1: sha1Of(cer) });

describe.skipIf(!onMacOS)("installing the team certificate", () => {
  it("makes a request, then puts the certificate and its key only in the dedicated keychain", () => {
    const m = material();
    const requested = requestedKey(m);
    expect(requested.status).toBe(0);
    expect(requested.stdout.trim().split("\n").pop()).toBe(join(m.dir, "team-codesign.csr"));

    const cer = issue(m.dir, TEAM);
    const installed = install(m, cer);
    expect(installed.stderr).toBe("");
    expect(installed.status).toBe(0);

    const identity = JSON.parse(readFileSync(join(m.dir, "team-identity.json"), "utf8"));
    expect(identity).toMatchObject({
      name: "Apple Development: Test (ABCDE12345)",
      teamId: TEAM,
      sha1: sha1Of(cer).toLowerCase(),
    });
    expect(
      existsSync(join(m.dir, "team-codesign.key.pem")),
      "the raw key is gone once it is in the bundle",
    ).toBe(false);

    const calls = m.securityCalls();
    const keychain = join(m.dir, "infinitary-local.keychain-db");
    const imported = calls.find(
      (c) => c[0] === "import" && c.includes(join(m.dir, "team-codesign.p12")),
    );
    expect(imported, "the team bundle is imported").toBeDefined();
    expect(imported).toContain(keychain);
    expect(imported).toContain("/usr/bin/codesign");
    expect(calls.some((c) => c[0] === "set-key-partition-list" && c.includes(keychain))).toBe(true);
    const keyOps = calls.filter((c) =>
      ["import", "set-key-partition-list", "unlock-keychain", "find-identity"].includes(c[0] ?? ""),
    );
    expect(keyOps.flat(), "no key operation reaches the login keychain").not.toContain(
      LOGIN_KEYCHAIN,
    );
    expect(calls.flat(), "no call asks for a password dialog").not.toContain("-u");
  });

  it("refuses a certificate of another team and leaves the keychain alone", () => {
    const m = material();
    requestedKey(m);
    const result = install(m, issue(m.dir, "Y44V95NP6K"));
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(`team Y44V95NP6K, not ${TEAM}`);
    expect(m.securityCalls().some((c) => c[0] === "import")).toBe(false);
    expect(existsSync(join(m.dir, "team-identity.json"))).toBe(false);
  });

  it("refuses a certificate Apple did not issue", () => {
    const m = material();
    requestedKey(m);
    const result = install(m, issue(m.dir, TEAM, "Somebody Else"));
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("not issued by Apple");
  });

  it("refuses a certificate made for another key", () => {
    const m = material();
    requestedKey(m);
    const cer = issue(m.dir, TEAM);
    rmSync(join(m.dir, "team-codesign.key.pem"));
    openssl(["genrsa", "-out", join(m.dir, "team-codesign.key.pem"), "2048"]);
    const result = install(m, cer);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("not for the pending signing request's key");
  });

  it("refuses a certificate whose chain the Mac cannot build, and records no identity", () => {
    const m = material();
    requestedKey(m);
    // No INFINITARY_FAKE_TEAM_SHA1: the keychain does not list the identity as valid.
    const result = m.node(teamScript, ["install", issue(m.dir, TEAM)]);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("not valid for code signing");
    expect(existsSync(join(m.dir, "team-identity.json"))).toBe(false);
  });

  it("takes a renewal beside the installed certificate and records the new hash", () => {
    const m = material();
    requestedKey(m);
    const first = issue(m.dir, TEAM, undefined, "first");
    expect(install(m, first).status).toBe(0);

    const renewal = requestedKey(m);
    expect(renewal.status, renewal.stderr).toBe(0);
    const second = issue(m.dir, TEAM, undefined, "second");
    expect(install(m, second).status).toBe(0);
    const identity = JSON.parse(readFileSync(join(m.dir, "team-identity.json"), "utf8"));
    expect(identity.sha1).toBe(sha1Of(second).toLowerCase());
    expect(identity.sha1).not.toBe(sha1Of(first).toLowerCase());
  });
});

describe.skipIf(!onMacOS)("retrying an install", () => {
  it("does not import the identity a second time after a refused chain check", () => {
    const m = material();
    requestedKey(m);
    const cer = issue(m.dir, TEAM);
    expect(m.node(teamScript, ["install", cer]).status, "the chain check refuses").not.toBe(0);
    // The refused attempt left the identity in the keychain; the Mac now has the intermediate.
    const retry = m.node(teamScript, ["install", cer], {
      INFINITARY_FAKE_TEAM_SHA1: sha1Of(cer),
      INFINITARY_FAKE_TEAM_IMPORTED: "1",
    });
    expect(retry.status, retry.stderr).toBe(0);
    expect(m.securityCalls().filter((c) => c[0] === "import")).toHaveLength(1);
    expect(existsSync(join(m.dir, "team-identity.json"))).toBe(true);
  });
});

describe.skipIf(!onMacOS)("the fork's sign hook", () => {
  /** Runs the hook's `sign` on a bundle path and prints how it ended, so a test reads the rejection. */
  const runHook = (m: Material, extra: NodeJS.ProcessEnv = {}, app = "/Applications/Fake.app") =>
    spawnSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `import { sign } from ${JSON.stringify(forkHook)};
        try { await sign({ app: ${JSON.stringify(app)}, platform: "darwin" }); console.log("signed"); } catch (e) { console.log("refused: " + e.message); }`,
      ],
      { cwd: repoRoot, encoding: "utf8", env: { ...m.env, ...extra } },
    );

  it("signs with the installed certificate's hash, the renewed one after a renewal", () => {
    const m = material();
    requestedKey(m);
    const first = issue(m.dir, TEAM, undefined, "first");
    expect(install(m, first).status).toBe(0);
    requestedKey(m);
    const second = issue(m.dir, TEAM, undefined, "second");
    expect(install(m, second).status).toBe(0);

    // osx-sign runs the `codesign` on PATH, so the stand-in goes first there.
    const bin = join(m.dir, "bin");
    mkdirSync(bin);
    symlinkSync(fakeCodesign, join(bin, "codesign"));
    const app = join(m.dir, "Fake.app");
    mkdirSync(join(app, "Contents", "MacOS"), { recursive: true });
    writeFileSync(join(app, "Contents", "Info.plist"), "<plist></plist>");
    writeFileSync(join(app, "Contents", "MacOS", "Fake"), "#!/bin/sh\n", { mode: 0o755 });

    const result = runHook(
      m,
      {
        PATH: `${bin}:${process.env.PATH}`,
        INFINITARY_FAKE_TEAM_SHA1: sha1Of(second),
        INFINITARY_FAKE_TEAM_IMPORTED: "1",
        INFINITARY_FAKE_TEAM_ID: TEAM,
      },
      app,
    );
    expect(result.stdout, result.stderr).toContain("signed");
    const signed = m.codesignCalls().filter((c) => c.includes("--sign"));
    expect(signed.length).toBeGreaterThan(0);
    for (const call of signed) {
      expect(call[call.indexOf("--sign") + 1]).toBe(sha1Of(second).toLowerCase());
    }
  });

  it("re-imports the team bundle when the keychain lost the identity", () => {
    const m = material();
    requestedKey(m);
    const cer = issue(m.dir, TEAM);
    expect(install(m, cer).status).toBe(0);
    const before = m.securityCalls().filter((c) => c[0] === "import").length;

    // The keychain lists no team identity now, as after a rebuild or regeneration.
    const result = runHook(m, { INFINITARY_FAKE_TEAM_SHA1: "" });
    const imports = m.securityCalls().filter((c) => c[0] === "import");
    expect(imports.length, result.stdout + result.stderr).toBe(before + 1);
    expect(imports.at(-1)).toContain(join(m.dir, "team-codesign.p12"));
  });

  it("fails without signing locally when the identity and its bundle are both gone", () => {
    const m = material();
    requestedKey(m);
    expect(install(m, issue(m.dir, TEAM)).status).toBe(0);
    rmSync(join(m.dir, "team-codesign.p12"));
    const importsBefore = m.securityCalls().filter((c) => c[0] === "import").length;

    const result = runHook(m, { INFINITARY_FAKE_TEAM_SHA1: "" });
    expect(result.stdout).toContain(
      "refused: the signing keychain lost Apple Development: Test (ABCDE12345)",
    );
    expect(
      m.securityCalls().filter((c) => c[0] === "import").length,
      "nothing was imported to sign with",
    ).toBe(importsBefore);
  });

  it("rejects a bundle signed by another team", () => {
    const m = material();
    requestedKey(m);
    const cer = issue(m.dir, TEAM);
    expect(install(m, cer).status).toBe(0);
    const identity = JSON.parse(readFileSync(join(m.dir, "team-identity.json"), "utf8"));

    const result = spawnSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `import { assertSignedByTeam } from ${JSON.stringify(teamScript)};
        try { assertSignedByTeam("/Applications/Fake.app", ${JSON.stringify(identity.teamId)}); console.log("accepted"); } catch (e) { console.log("refused: " + e.message); }`,
      ],
      { cwd: repoRoot, encoding: "utf8", env: { ...m.env, INFINITARY_FAKE_TEAM_ID: "Y44V95NP6K" } },
    );
    expect(result.stdout).toContain(
      `refused: /Applications/Fake.app is signed with team Y44V95NP6K, not ${TEAM}`,
    );
  });
});

describe.skipIf(!onMacOS)("verifying a packaged fork app", () => {
  const app = "/Applications/Fake.app";
  const localRequirement = 'identifier "x" and certificate leaf = H"abc"';
  const teamInstalled = (m: Material) => {
    writeFileSync(join(m.dir, "designated-requirement.txt"), `${localRequirement}\n`);
    writeFileSync(
      join(m.dir, "team-identity.json"),
      JSON.stringify({ name: "Apple Development: Test (ABCDE12345)", sha1: "ab", teamId: TEAM }),
    );
  };

  it("expects the team requirement and the team identifier once the certificate is installed", () => {
    const m = material();
    teamInstalled(m);
    // The bundle does not carry the local identity, so only the team can pass it.
    const failLocal = { INFINITARY_FAKE_VERIFY_FAIL_WHEN: "certificate leaf = H" };

    const signedByTeam = m.node(verifyScript, ["--packaged", app], {
      ...failLocal,
      INFINITARY_FAKE_TEAM_ID: TEAM,
    });
    expect(signedByTeam.status).toBe(0);
    const verified = m.codesignCalls().find((c) => c.includes("--verify"));
    expect(verified?.join(" ")).toContain(
      `=identifier "com.getinfinitary.infinitary.dev" and anchor apple generic and certificate leaf[subject.OU] = "${TEAM}"`,
    );

    const signedByAnotherTeam = m.node(verifyScript, ["--packaged", app], {
      ...failLocal,
      INFINITARY_FAKE_TEAM_ID: "Y44V95NP6K",
    });
    expect(signedByAnotherTeam.status).toBe(1);
    expect(signedByAnotherTeam.stdout).toContain(`FAIL ${app}`);
  });

  it("still accepts a bundle signed by this Mac's local certificate, so a switch back installs", () => {
    const m = material();
    teamInstalled(m);
    // The bundle fails the team requirement (the local certificate is no Apple one) and meets the local one.
    const result = m.node(verifyScript, ["--packaged", app], {
      INFINITARY_FAKE_VERIFY_FAIL_WHEN: "anchor apple generic",
    });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(`ok   ${app}`);
  });

  it("keeps expecting the local requirement before a team certificate is installed", () => {
    const m = material();
    writeFileSync(join(m.dir, "designated-requirement.txt"), `${localRequirement}\n`);
    const result = m.node(verifyScript, ["--packaged", app]);
    expect(result.status).toBe(0);
    expect(
      m
        .codesignCalls()
        .find((c) => c.includes("--verify"))
        ?.join(" "),
    ).toContain(`=${localRequirement}`);
  });
});
