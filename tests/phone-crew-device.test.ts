// The fork owner's ask: crew iPhone tests kept closing the app on their phone, so keep crew iPhone tests off the app
// they use (docs/ios.md, "The fork's crew variant").
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  captainId,
  type GuardReadings,
  guardDevicectl,
  guardXcodebuild,
  readPhoneBases,
  type TargetSettings,
} from "../scripts/phone-crew-device.ts";

const bases = readPhoneBases();
const ios = "/work/ios/Infinitary";
const project = ["-project", `${ios}/Infinitary.xcodeproj`, "-scheme", "Infinitary"];
const device = ["-destination", "id=00008150-000509C03442401C"];

// What `xcodebuild build-for-testing -showBuildSettings -json` answered for the scheme's three targets, cut to the
// settings the guard reads; the alpha's reading is what a Crew.xcconfig edited to the alpha's ids would build.
const crewSettings: TargetSettings[] = [
  {
    target: "Infinitary",
    buildSettings: {
      PRODUCT_BUNDLE_IDENTIFIER: "com.trillium.infinitary.crew",
      INF_BASE_ID: "com.trillium.infinitary.crew",
    },
  },
  {
    target: "InfinitaryTests",
    buildSettings: {
      PRODUCT_BUNDLE_IDENTIFIER: "com.trillium.infinitary.crew.tests",
      INF_BASE_ID: "com.trillium.infinitary.crew",
    },
  },
  {
    target: "InfinitaryUITests",
    buildSettings: {
      PRODUCT_BUNDLE_IDENTIFIER: "com.trillium.infinitary.crew.uitests",
      INF_BASE_ID: "com.trillium.infinitary.crew",
    },
  },
];
const alphaSettings: TargetSettings[] = [
  {
    target: "Infinitary",
    buildSettings: {
      PRODUCT_BUNDLE_IDENTIFIER: "com.trillium.infinitary",
      INF_BASE_ID: "com.trillium.infinitary",
      INF_SHARED_GROUP: "com.trillium.infinitary.shared",
    },
  },
];

function readings(
  over: Partial<GuardReadings> = {},
): GuardReadings & { settingsAsked: string[][] } {
  const settingsAsked: string[][] = [];
  return {
    settingsAsked,
    settings: (args) => {
      settingsAsked.push(args);
      return crewSettings;
    },
    swiftFiles: () => [],
    plist: () => "{}",
    testRuns: () => [],
    exists: (path) => path === join(ios, "Crew.xcconfig"),
    ...over,
  };
}

describe("which ids are the owner's", () => {
  it("names the App Store app's, the alpha's and the stable's ids and their parts, never the crew build's", () => {
    for (const id of [
      "com.getinfinitary.app",
      "com.getinfinitary.app.uitests.xctrunner",
      "com.trillium.infinitary",
      "com.trillium.infinitary.widget",
      "com.trillium.infinitary.uitests.xctrunner",
      "com.trillium.infinitary.stable",
      "com.trillium.infinitary.stable.notifications",
      "group.com.trillium.infinitary.shared",
      "85PWBA3B59.com.trillium.infinitary",
    ])
      expect(captainId(id, bases), id).toBe(id);
    for (const id of [
      "com.trillium.infinitary.crew",
      "com.trillium.infinitary.crew.widget",
      "com.trillium.infinitary.crew.uitests.xctrunner",
      "85PWBA3B59.com.trillium.infinitary.crew",
      "com.getinfinitary.infinitary.camera",
      "Infinitary.xcodeproj",
    ])
      expect(captainId(id, bases), id).toBeUndefined();
  });
});

describe("an xcodebuild run", () => {
  it("refuses the alpha's and the stable's overlays", () => {
    for (const overlay of ["Alpha.xcconfig", "Stable.xcconfig"]) {
      const outcome = guardXcodebuild(
        [...project, ...device, "-xcconfig", `${ios}/${overlay}`, "build-for-testing"],
        bases,
        readings(),
        "/work",
      );
      expect(outcome).toEqual({ refused: `-xcconfig ${ios}/${overlay} is not Crew.xcconfig` });
    }
  });

  it("refuses a setting on the command line that names the alpha", () => {
    const outcome = guardXcodebuild(
      [...project, "INF_BASE_ID=com.trillium.infinitary", "build"],
      bases,
      readings(),
      "/work",
    );
    expect(outcome).toEqual({
      refused: "the arguments name com.trillium.infinitary, the owner's own build",
    });
  });

  it("builds with the project's Crew.xcconfig when no overlay is named, after reading its settings", () => {
    const read = readings();
    const given = [
      ...project,
      ...device,
      "-allowProvisioningUpdates",
      "-derivedDataPath",
      "/tmp/dd",
      "CODE_SIGN_STYLE=Automatic",
      "build-for-testing",
    ];
    expect(guardXcodebuild(given, bases, read, "/work")).toEqual({
      args: ["-xcconfig", `${ios}/Crew.xcconfig`, ...given],
    });
    expect(read.settingsAsked).toEqual([
      [
        "build-for-testing",
        "-showBuildSettings",
        "-json",
        ...project,
        ...device,
        "-xcconfig",
        `${ios}/Crew.xcconfig`,
        "CODE_SIGN_STYLE=Automatic",
      ],
    ]);
  });

  it("refuses a Crew.xcconfig whose settings build the alpha", () => {
    const outcome = guardXcodebuild(
      [...project, "-xcconfig", `${ios}/Crew.xcconfig`, "build"],
      bases,
      readings({ settings: () => alphaSettings }),
      "/work",
    );
    expect(outcome).toEqual({
      refused:
        "it would build Infinitary with PRODUCT_BUNDLE_IDENTIFIER com.trillium.infinitary, the owner's own build",
    });
  });

  it("refuses a UI test that opens the alpha by its id", () => {
    // The scratch probe that opened and closed the owner's alpha on their phone named it this way.
    const probe =
      'import XCTest\n\n@MainActor final class VoiceProof: XCTestCase {\n    let app = XCUIApplication(bundleIdentifier: "com.trillium.infinitary")\n}\n';
    const read = readings({
      swiftFiles: (dir) =>
        dir.endsWith("InfinitaryUITests") ? [{ path: `${dir}/VoiceProof.swift`, text: probe }] : [],
    });
    expect(
      guardXcodebuild([...project, ...device, "build-for-testing"], bases, read, "/work"),
    ).toEqual({
      refused: `${ios}/InfinitaryUITests/VoiceProof.swift:4 names com.trillium.infinitary, which a test would open or close`,
    });
  });

  it("refuses a test run built for the alpha, and one whose built test run it cannot find", () => {
    // The ids of the test run an alpha build-for-testing wrote, as plutil reads it.
    const run = "/tmp/dd/Build/Products/Infinitary_iphoneos27.2-arm64.xctestrun";
    const alphaRun = JSON.stringify({
      InfinitaryUITests: {
        TestHostBundleIdentifier: "com.trillium.infinitary.uitests.xctrunner",
        BundleIdentifiersForCrashReportEmphasis: [
          "com.trillium.infinitary",
          "com.trillium.infinitary.notifications",
          "com.trillium.infinitary.uitests",
          "com.trillium.infinitary.widget",
        ],
      },
    });
    const read = readings({ testRuns: () => [run], plist: () => alphaRun });
    expect(
      guardXcodebuild(
        [...project, ...device, "-derivedDataPath", "/tmp/dd", "test-without-building"],
        bases,
        read,
        "/work",
      ),
    ).toEqual({
      refused: `the built test run ${run} names com.trillium.infinitary.uitests.xctrunner: build it again through this guard`,
    });
    expect(
      guardXcodebuild([...project, ...device, "test-without-building"], bases, readings(), "/work"),
    ).toEqual({
      refused:
        "test-without-building names no -xctestrun or -derivedDataPath whose built test run the guard can read",
    });
  });
});

describe("a devicectl run", () => {
  const ids = (app: string) =>
    app.includes("alpha")
      ? ["com.trillium.infinitary", "com.trillium.infinitary.widget"]
      : ["com.trillium.infinitary.crew"];

  it("refuses opening, closing, installing or stopping the owner's builds", () => {
    expect(
      guardDevicectl(
        [
          "device",
          "process",
          "launch",
          "--device",
          "A",
          "--terminate-existing",
          "com.trillium.infinitary",
        ],
        bases,
        "/work",
        ids,
      ),
    ).toEqual({ refused: "the arguments name com.trillium.infinitary, the owner's own build" });
    expect(
      guardDevicectl(
        ["device", "install", "app", "--device", "A", "/tmp/alpha/Infinitary.app"],
        bases,
        "/work",
        ids,
      ),
    ).toEqual({
      refused: "/tmp/alpha/Infinitary.app is com.trillium.infinitary, the owner's own build",
    });
  });

  it("refuses every devicectl command a test run does not need, such as a reboot, which closes every app", () => {
    const uses =
      "a run uses list devices, device info, device install app, device uninstall app, device process launch, device capture, device copy from";
    for (const [args, command] of [
      [["device", "reboot", "--device", "A"], "device reboot"],
      [["--quiet", "-t", "30", "device", "reboot", "--device", "A"], "device reboot"],
      [
        ["device", "process", "terminate", "--device", "A", "--pid", "412"],
        "device process terminate",
      ],
      [["device", "settings", "--device", "A"], "device settings"],
      [["manage", "unpair", "--device", "A"], "manage unpair"],
    ] as const)
      expect(guardDevicectl(args, bases, "/work", ids), command).toEqual({
        refused: `devicectl ${command} is not a command a crew's test run needs, and it may close or change the owner's build: ${uses}`,
      });
  });

  it("lets the crew build be installed, opened and removed, and the phone be read", () => {
    for (const args of [
      ["device", "install", "app", "--device", "A", "/tmp/crew/Infinitary.app"],
      [
        "device",
        "process",
        "launch",
        "--device",
        "A",
        "--terminate-existing",
        "com.trillium.infinitary.crew",
      ],
      [
        "device",
        "uninstall",
        "app",
        "--device",
        "A",
        "com.trillium.infinitary.crew.uitests.xctrunner",
      ],
      ["--json-output", "-", "device", "info", "apps", "--device", "A"],
      ["list", "devices"],
    ])
      expect(guardDevicectl(args, bases, "/work", ids)).toEqual({ args });
  });
});
