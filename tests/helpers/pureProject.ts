import { afterAll, afterEach, expect, vi } from "vitest";

// Shared-code unit and contract/math tests are allowed to reuse module loading, not mutate
// process state. Report changed names only: environment values can be secrets.
// The Claude SDK sets NoDefaultCurrentDirectoryInExePath=1 on import, and crew shells already
// hold that value, so the write would change nothing there and pass locally while failing on
// CI. Clearing it first makes the guard see the write on every computer.
delete process.env.NoDefaultCurrentDirectoryInExePath;
const environment = { ...process.env };
// Vitest's module runner maps each stack to source lines through
// Error.prepareStackTrace. A file that replaces it, as builder-util's
// source-map-support install does, leaves every later file in the worker
// naming compiled lines, in its failures and in the statement census.
const globals = {
  Date,
  dateNow: Date.now,
  random: Math.random,
  setTimeout,
  setInterval,
  prepareStackTrace: Error.prepareStackTrace,
};

function assertNoLeaks() {
  const names = new Set([...Object.keys(environment), ...Object.keys(process.env)]);
  expect([...names].filter((name) => process.env[name] !== environment[name])).toEqual([]);
  expect(globalThis.Date).toBe(globals.Date);
  expect(Date.now).toBe(globals.dateNow);
  expect(Math.random).toBe(globals.random);
  expect(globalThis.setTimeout).toBe(globals.setTimeout);
  expect(globalThis.setInterval).toBe(globals.setInterval);
  expect(
    Error.prepareStackTrace,
    "this file replaced Error.prepareStackTrace for the whole worker: list it in vitest.config.ts's isolatedUnit",
  ).toBe(globals.prepareStackTrace);
}

afterEach(assertNoLeaks);
// Registered before the file hooks, so this also checks mutations in teardown.
afterAll(assertNoLeaks);

// A module mock reaches only the modules its worker has not loaded yet, and a module that loads
// its target while it stands keeps the stand-in for every later file. In a shared module cache,
// whether a mock applies and which file it leaks into depend on which file the worker ran first,
// so a file that mocks a module runs in unit-isolated instead. Vitest hoists vi.mock above the
// file's imports, so the refusal fails the file before it loads anything.
function refuseModuleMock(method: "mock" | "doMock") {
  return (path: unknown): never => {
    throw new Error(
      `vi.${method}(${JSON.stringify(String(path))}) in a project that shares loaded modules (isolate: false): list this test file in vitest.config.ts's isolatedUnit, so it runs in unit-isolated (docs/test-cohorts.md).`,
    );
  };
}
vi.mock = refuseModuleMock("mock");
vi.doMock = refuseModuleMock("doMock");
