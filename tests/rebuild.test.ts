import { spawnSync } from "node:child_process";
import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { UPDATE_CHANNEL_MARKER } from "../src/core/update/updateChannels";
import { DEV_USER_DATA_FOLDER, RELEASE_USER_DATA_FOLDER } from "../src/shared/userDataFolders";
import { scratchDir } from "./helpers/scratchDirs.ts";

const script = resolve("scripts/rebuild.sh");

type Home = { support: string; backups: string; install: string; app: string; root: string };

function home(): Home {
  const root = scratchDir("rebuild-test-");
  const app = join(root, "new", "Infinitary Dev.app");
  mkdirSync(join(app, "Contents"), { recursive: true });
  writeFileSync(join(app, "Contents", "marker"), "new");
  return {
    root,
    support: join(root, "support"),
    backups: join(root, "backups"),
    install: join(root, "apps"),
    app,
  };
}

function write(path: string, text: string) {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, text);
}

function profile(h: Home, folder: string, devices = true) {
  const dir = join(h.support, folder);
  write(join(dir, "accounts", "registry.json"), '{"a":1}');
  write(join(dir, "auth", "auth.json"), "{}");
  if (devices) {
    write(join(dir, "devices", "home-key.pem"), "SECRET-KEY-MATERIAL");
    write(join(dir, "devices", "devices.json"), "[]");
  }
  write(join(dir, "firstmate.db"), "db");
  write(join(dir, "Cache", "junk"), "cache");
  return dir;
}

const HOUR_MS = 60 * 60 * 1000;
const T0 = Date.parse("2026-12-09T09:08:00Z");

function signIn(token: string, refreshToken: string, at: number) {
  return {
    token,
    scopes: ["repo", "workflow", "read:org"],
    login: "octocat",
    createdAt: T0 - 30 * 24 * HOUR_MS,
    refreshToken,
    expiresAt: at + 8 * HOUR_MS,
    refreshExpiresAt: at + 180 * 24 * HOUR_MS,
  };
}

function registry(lastSelectedAt: number) {
  const account = { id: "acct_06c52810", providerId: "xai", label: "xAI", lastSelectedAt };
  return { version: 1, accounts: [account], pins: {} };
}

/** A profile with the records a running app rewrites, in the shapes it writes them. */
function running(h: Home) {
  const dir = profile(h, DEV_USER_DATA_FOLDER);
  write(join(dir, "accounts", "registry.json"), JSON.stringify(registry(T0), null, 2));
  write(join(dir, "devices", "seen.json"), JSON.stringify({ version: 1, seen: { mini0: T0 } }));
  write(
    join(dir, "forges", "github.com", "sign-in.json"),
    JSON.stringify(signIn("ghu_before", "ghr_before", T0)),
  );
  write(join(dir, "forges", "health.log"), "2026-12-09T09:08:00Z github.com signed in\n");
  write(join(dir, "firstmate.db-wal"), "wal");
  write(join(dir, "devices", "builds", "0.8.15", "mac-arm64", "Infinitary.zip"), "zip");
  write(
    join(dir, "integrations", "secrets", "google", "secrets.json"),
    JSON.stringify({ refresh_token: "1//before" }),
  );
  return dir;
}

/** What the app did on its own once opened: picked an account, heard a device, renewed its GitHub sign-in. */
function appWrites(dir: string) {
  const later = T0 + 4 * 60 * 1000;
  write(join(dir, "accounts", "registry.json"), JSON.stringify(registry(later), null, 2));
  write(join(dir, "devices", "seen.json"), JSON.stringify({ version: 1, seen: { mini0: later } }));
  write(
    join(dir, "forges", "github.com", "sign-in.json"),
    JSON.stringify(signIn("ghu_renewed", "ghr_renewed", later)),
  );
  appendFileSync(join(dir, "forges", "health.log"), "2026-12-09T09:12:00Z github.com renewed\n");
}

/** Installs over the profile and returns the snapshot folder the install wrote. */
function installed(h: Home) {
  const r = run(h, ["--profile", "dev", "--app", h.app]);
  expect(r.status, r.stderr + r.stdout).toBe(0);
  return join(h.backups, "dev", readdirSync(join(h.backups, "dev"))[0] ?? "");
}

/** The words bash reads from one printed restore line, quoting undone. */
function words(line: string) {
  const r = spawnSync("bash", ["-c", `printf '%s\\n' ${line}`], { encoding: "utf8" });
  return r.stdout.trimEnd().split("\n");
}

function run(h: Home, args: string[]) {
  return spawnSync(
    "bash",
    [
      script,
      "--app-support",
      h.support,
      "--backup-root",
      h.backups,
      "--install-dir",
      h.install,
      ...args,
    ],
    { encoding: "utf8" },
  );
}

describe("scripts/rebuild.sh", () => {
  it("snapshots, installs and keeps the old bundle without touching the profile", () => {
    const h = home();
    const dir = profile(h, DEV_USER_DATA_FOLDER);
    mkdirSync(join(h.install, "Infinitary Dev.app", "Contents"), { recursive: true });
    writeFileSync(join(h.install, "Infinitary Dev.app", "Contents", "marker"), "old");

    const r = run(h, ["--profile", "dev", "--app", h.app]);
    expect(r.status, r.stderr + r.stdout).toBe(0);

    const stamps = readdirSync(join(h.backups, "dev"));
    expect(stamps).toHaveLength(1);
    const backup = join(h.backups, "dev", stamps[0] ?? "");
    expect(statSync(backup).mode & 0o777).toBe(0o700);
    expect(readFileSync(join(backup, "config", "devices", "home-key.pem"), "utf8")).toBe(
      "SECRET-KEY-MATERIAL",
    );
    expect(existsSync(join(backup, "config", "Cache"))).toBe(false);
    expect(readFileSync(join(backup, "manifest.sha256"), "utf8")).toContain(
      "  devices/home-key.pem",
    );

    expect(readFileSync(join(h.install, "Infinitary Dev.app", "Contents", "marker"), "utf8")).toBe(
      "new",
    );
    const baks = readdirSync(h.install).filter((n) => n.startsWith("Infinitary Dev.app.bak-"));
    expect(baks).toHaveLength(1);
    expect(readFileSync(join(h.install, baks[0] ?? "", "Contents", "marker"), "utf8")).toBe("old");
    expect(readFileSync(join(dir, "devices", "home-key.pem"), "utf8")).toBe("SECRET-KEY-MATERIAL");
    expect(r.stdout + r.stderr).not.toContain("SECRET-KEY-MATERIAL");
  });

  it("stops loudly and prints the restore command when a config file goes missing", () => {
    const h = home();
    const dir = profile(h, DEV_USER_DATA_FOLDER);
    // An installer hook that removes a device file stands in for whatever wipes a profile.
    const hook = join(h.root, "new", "Infinitary Dev.app");
    expect(existsSync(hook)).toBe(true);
    // The script cannot run a hook, so the loss is made by a replaced `mv` on PATH.
    const bin = join(h.root, "bin");
    mkdirSync(bin);
    const realMv = spawnSync("which", ["mv"], { encoding: "utf8" }).stdout.trim();
    writeFileSync(
      join(bin, "mv"),
      `#!/bin/sh\nrm -f '${join(dir, "devices", "home-key.pem")}'\nexec ${realMv} "$@"\n`,
    );
    chmodSync(join(bin, "mv"), 0o755);

    const r = spawnSync(
      "bash",
      [
        script,
        "--app-support",
        h.support,
        "--backup-root",
        h.backups,
        "--install-dir",
        h.install,
        "--profile",
        "dev",
        "--app",
        h.app,
      ],
      { encoding: "utf8", env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } },
    );
    expect(r.status).toBe(3);
    expect(r.stderr).toContain("MISSING  devices/home-key.pem");
    expect(r.stderr).toContain("ditto");
    expect(r.stderr).toContain(join(h.backups, "dev"));
    expect(r.stderr).not.toContain("SECRET-KEY-MATERIAL");
  });

  it("leaves Singleton entries out of the snapshot and its check", () => {
    const h = home();
    const dir = profile(h, DEV_USER_DATA_FOLDER);
    write(join(dir, "devices", "SingletonLock"), "x");
    write(join(dir, "devices", "SingletonCookie"), "x");
    const r = run(h, ["--profile", "dev", "--app", h.app]);
    expect(r.status, r.stderr + r.stdout).toBe(0);
    const stamp = readdirSync(join(h.backups, "dev"))[0] ?? "";
    const backup = join(h.backups, "dev", stamp);
    expect(existsSync(join(backup, "config", "devices", "SingletonLock"))).toBe(false);
    expect(readFileSync(join(backup, "manifest.sha256"), "utf8")).not.toContain("Singleton");
  });

  it("fails loudly when a file will not copy into the snapshot", () => {
    const h = home();
    const dir = profile(h, DEV_USER_DATA_FOLDER);
    const bin = join(h.root, "bin");
    mkdirSync(bin);
    // A ditto that drops one file stands in for a copy that aborts part way.
    writeFileSync(
      join(bin, "ditto"),
      '#!/bin/sh\ncase "$1" in *home-key.pem) exit 0;; esac\nmkdir -p "$(dirname "$2")"; exec cp -p "$1" "$2"\n',
    );
    chmodSync(join(bin, "ditto"), 0o755);
    const r = spawnSync(
      "bash",
      [
        script,
        "--app-support",
        h.support,
        "--backup-root",
        h.backups,
        "--install-dir",
        h.install,
        "--profile",
        "dev",
        "--app",
        h.app,
      ],
      { encoding: "utf8", env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } },
    );
    expect(r.status, r.stderr).toBe(4);
    expect(r.stderr).toContain("devices/home-key.pem");
    expect(existsSync(h.install)).toBe(false);
    expect(readFileSync(join(dir, "devices", "home-key.pem"), "utf8")).toBe("SECRET-KEY-MATERIAL");
  });

  it("--seed-replace moves the dev folder's own entry into the snapshot and brings the release's", () => {
    const h = home();
    const release = profile(h, RELEASE_USER_DATA_FOLDER);
    write(join(release, "accounts", "registry.json"), '{"release":true}');
    const dev = profile(h, DEV_USER_DATA_FOLDER, false);
    write(join(dev, "accounts", "registry.json"), '{"dev":true}');

    const r = run(h, [
      "--profile",
      "dev",
      "--app",
      h.app,
      "--seed-dev-from-release",
      "--seed-replace",
    ]);
    expect(r.status, r.stderr + r.stdout).toBe(0);
    expect(readFileSync(join(dev, "accounts", "registry.json"), "utf8")).toBe('{"release":true}');
    const stamp = readdirSync(join(h.backups, "dev"))[0] ?? "";
    expect(
      readFileSync(join(h.backups, "dev", stamp, "displaced", "accounts", "registry.json"), "utf8"),
    ).toBe('{"dev":true}');
  });

  it("snapshots a config folder that is a symlink", () => {
    const h = home();
    const dir = profile(h, DEV_USER_DATA_FOLDER);
    const real = join(h.root, "elsewhere");
    write(join(real, "keys.json"), "{}");
    spawnSync("ln", ["-s", real, join(dir, "forges")]);
    const r = run(h, ["--profile", "dev", "--app", h.app]);
    expect(r.status, r.stderr + r.stdout).toBe(0);
    const stamp = readdirSync(join(h.backups, "dev"))[0] ?? "";
    expect(readFileSync(join(h.backups, "dev", stamp, "manifest.sha256"), "utf8")).toContain(
      "forges/keys.json",
    );
    expect(existsSync(join(h.backups, "dev", stamp, "config", "forges", "keys.json"))).toBe(true);
  });

  it("--dry-run writes nothing", () => {
    const h = home();
    profile(h, DEV_USER_DATA_FOLDER);
    const r = run(h, ["--profile", "dev", "--app", h.app, "--dry-run"]);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain("dry run: nothing was written");
    expect(existsSync(h.backups)).toBe(false);
    expect(existsSync(h.install)).toBe(false);
  });

  it("seeds only the folders the dev profile lacks and never overwrites", () => {
    const h = home();
    profile(h, RELEASE_USER_DATA_FOLDER);
    const dev = profile(h, DEV_USER_DATA_FOLDER, false);
    write(join(dev, "accounts", "registry.json"), '{"dev":true}');

    const r = run(h, ["--profile", "dev", "--app", h.app, "--seed-dev-from-release"]);
    expect(r.status, r.stderr + r.stdout).toBe(0);
    expect(readFileSync(join(dev, "devices", "home-key.pem"), "utf8")).toBe("SECRET-KEY-MATERIAL");
    expect(readFileSync(join(dev, "accounts", "registry.json"), "utf8")).toBe('{"dev":true}');
    expect(
      readFileSync(join(h.support, RELEASE_USER_DATA_FOLDER, "devices", "devices.json"), "utf8"),
    ).toBe("[]");
  });

  it("refuses to seed the release profile and to build the release app", () => {
    const h = home();
    expect(run(h, ["--profile", "release", "--app", h.app, "--seed-dev-from-release"]).status).toBe(
      1,
    );
    expect(run(h, ["--profile", "release"]).stderr).toContain("never built here");
  });

  it("--verify after the app ran notes its own writes and offers nothing to put back", () => {
    const h = home();
    const dir = running(h);
    const backup = installed(h);
    appWrites(dir);
    // A clean close drops the WAL, this version's builds replace another's, and
    // Google's lasting key moves from its old file into Secrets.
    rmSync(join(dir, "firstmate.db-wal"));
    rmSync(join(dir, "devices", "builds", "0.8.15"), { recursive: true });
    rmSync(join(dir, "integrations", "secrets"), { recursive: true });

    const r = run(h, ["--profile", "dev", "--verify", backup]);
    expect(r.status, r.stderr + r.stdout).toBe(0);
    for (const rel of [
      "accounts/registry.json",
      "devices/seen.json",
      "forges/github.com/sign-in.json",
      "forges/health.log",
    ])
      expect(r.stdout).toContain(`changed (the app's own writes)  ${rel}`);
    for (const rel of [
      "firstmate.db-wal",
      "devices/builds/0.8.15/mac-arm64/Infinitary.zip",
      "integrations/secrets/google/secrets.json",
    ])
      expect(r.stdout).toContain(`gone (the app removes it itself)  ${rel}`);
    expect(r.stdout + r.stderr).not.toContain("ditto");
  });

  it("--verify stops on a lost or changed setting and puts back only those files", () => {
    const h = home();
    const dir = running(h);
    write(join(dir, UPDATE_CHANNEL_MARKER), '{"schemaVersion":1,"channel":"stable"}\n');
    const backup = installed(h);
    appWrites(dir);
    rmSync(join(dir, "devices", "home-key.pem"));
    write(join(dir, UPDATE_CHANNEL_MARKER), '{"schemaVersion":1,"channel":"alpha"}\n');

    const r = run(h, ["--profile", "dev", "--verify", backup]);
    expect(r.status).toBe(3);
    expect(r.stderr).toContain("MISSING  devices/home-key.pem");
    expect(r.stderr).toContain(`CHANGED  ${UPDATE_CHANNEL_MARKER}`);
    expect(r.stdout).toContain("changed (the app's own writes)  forges/github.com/sign-in.json");
    const putBack = r.stderr
      .split("\n")
      .filter((line) => line.startsWith("  ditto "))
      .map(words);
    expect(putBack).toEqual([
      [
        "ditto",
        join(backup, "config", "devices", "home-key.pem"),
        join(dir, "devices", "home-key.pem"),
      ],
      ["ditto", join(backup, "config", UPDATE_CHANNEL_MARKER), join(dir, UPDATE_CHANNEL_MARKER)],
    ]);
  });

  it("--help prints the whole header", () => {
    const r = run(home(), ["--help"]);
    expect(r.status).toBe(0);
    expect(r.stdout.trimEnd()).toMatch(
      /usage: scripts\/rebuild\.sh[\s\S]*which only copies a folder that is absent from the dev profile\.$/,
    );
  });

  it("refuses while the app holds the profile", () => {
    const h = home();
    const dir = profile(h, DEV_USER_DATA_FOLDER);
    spawnSync("ln", ["-s", `host-${process.pid}`, join(dir, "SingletonLock")]);
    const r = run(h, ["--profile", "dev", "--app", h.app]);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("quit it first");
  });
});

describe("what can reset a profile", () => {
  it("opens the app's own folder for each profile", () => {
    const h = home();
    const dev = run(h, ["--profile", "dev", "--app", h.app, "--dry-run"]).stdout;
    expect(dev).toContain(`(${join(h.support, DEV_USER_DATA_FOLDER)})`);
    const release = run(h, ["--profile", "release", "--app", h.app, "--dry-run"]).stdout;
    expect(release).toContain(`(${join(h.support, RELEASE_USER_DATA_FOLDER)})`);
  });

  it("the Windows uninstaller keeps the person's data", () => {
    const builder = createRequire(
      createRequire(import.meta.url).resolve("electron-builder/package.json"),
    );
    const yaml = builder("js-yaml") as {
      load(text: string): { nsis?: { deleteAppDataOnUninstall?: boolean } };
    };
    const config = yaml.load(readFileSync(resolve("electron-builder.win.yml"), "utf8"));
    expect(config.nsis?.deleteAppDataOnUninstall).toBe(false);
  });
});
