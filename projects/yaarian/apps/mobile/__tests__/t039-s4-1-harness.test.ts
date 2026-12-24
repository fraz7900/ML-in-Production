/** T-039 S4.1: the entry, the harness screens, the origins the phone takes, and `dev/` in a release bundle. */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import * as React from "react";

import { HarnessStart, NEW_RUN_TEXT, randomHandle, START_TEXT, STEP_TEXT, STOP_TEXT } from "../dev/CallHarness";
import { SESSION_ENDED_TEXT } from "../src/session/authController";
import { errorText } from "../src/viewmodel/errorText";
import { canonicalLiveKitOrigin } from "@yaarian/shared";
import { resolveBackendOrigins } from "../src/config";
import { registerBlockers } from "../src/viewmodel/register";
import { reachableFiles } from "../test-support/importGraph";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const APP = path.resolve(__dirname, "..");
const DATA = path.resolve(__dirname, "../../../../../data");
const BUILD_TIMEOUT_MS = 240_000;

test("with the variable set, index.ts still guards first and then registers the harness instead of the app", () => {
  const order: unknown[] = [];
  const Harness = () => null;
  const before = process.env.EXPO_PUBLIC_CALL_HARNESS;
  process.env.EXPO_PUBLIC_CALL_HARNESS = "1";
  jest.isolateModules(() => {
    jest.doMock("@livekit/react-native", () => ({ registerGlobals: () => order.push("globals") }));
    jest.doMock("expo", () => ({ registerRootComponent: (root: unknown) => order.push(root) }));
    jest.doMock("../App", () => ({ __esModule: true, default: () => null }));
    jest.doMock("../dev/CallHarness", () => ({ __esModule: true, default: Harness }));
    jest.doMock("../src/calls/fetchGuard", () => ({ installFetchGuard: () => order.push("guard") }));
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require("../index");
  });
  process.env.EXPO_PUBLIC_CALL_HARNESS = before;
  expect(order).toEqual(["guard", "globals", Harness]);
});

type Found = React.ReactElement<Record<string, unknown>>;
function find(node: unknown, match: (element: Found) => boolean): Found[] {
  if (Array.isArray(node)) return node.flatMap((child) => find(child, match));
  if (!React.isValidElement(node)) return [];
  const element = node as Found;
  return [...(match(element) ? [element] : []), ...Object.values(element.props).flatMap((value) => find(value, match))];
}

test("Start says what it covers, declares the age and the terms once, and sends a nickname that names nobody", () => {
  const onSubmit = jest.fn();
  const tree = HarnessStart({ busy: false, error: null, onSubmit });
  expect(find(tree, (element) => element.props.children === START_TEXT)).toHaveLength(1);
  (find(tree, (element) => element.props.label === "Start")[0]!.props.onPress as () => void)();
  const form = onSubmit.mock.calls[0]![0];
  expect(registerBlockers(form)).toEqual([]);
  expect(form.handle).toMatch(/^Tester[a-z]{10}$/);
  expect(randomHandle(() => 0)).toBe("Testeraaaaaaaaaa");
});

const startSays = (error: string) =>
  find(HarnessStart({ busy: false, error, onSubmit: jest.fn() }), (element) => typeof element.props.text === "string").map((element) => element.props.text);

test("a refused registration says what to do next", () => {
  // A phone that already has an account (409) gets the app's general sentence: only a new database cures it.
  expect(startSays(errorText("conflict"))).toEqual([`${errorText("conflict")} ${NEW_RUN_TEXT}`]);
});

test("F-T-039-1061: the restart is advised only where it helps", () => {
  expect(startSays(SESSION_ENDED_TEXT)).toEqual(["This is a new run. Tap Start."]);
  expect(startSays(errorText("network"))).toEqual([`${errorText("network")} Check the cable and that the command is still running on the computer.`]);
  expect(startSays(errorText("rate_limited"))).toEqual([errorText("rate_limited")]);
});

test("every step and every stop has words of its own", () => {
  for (const words of [...Object.values(STEP_TEXT), ...Object.values(STOP_TEXT)]) expect(words.length).toBeGreaterThan(5);
});

test("the origins of the phone command are accepted in a development build", () => {
  expect(resolveBackendOrigins(undefined, "development")).toEqual({ ok: true, http: "http://127.0.0.1:3000", ws: "ws://127.0.0.1:3000" });
  expect(canonicalLiveKitOrigin("ws://127.0.0.1:17880", { allowLocalDev: true })).toEqual({ origin: "ws://127.0.0.1:17880" });
});

test("nothing in src/ or App.tsx reaches dev/, and dev/ accepts no call", () => {
  const host = {
    fileExists: (file: string) => {
      try {
        readFileSync(file);
        return true;
      } catch {
        return false;
      }
    },
    readFile: (file: string) => readFileSync(file, "utf8"),
  };
  const sources = (readdirSync(path.join(APP, "src"), { recursive: true }) as string[])
    .filter((file) => /\.tsx?$/.test(file))
    .map((file) => path.join(APP, "src", file));
  const reached = [...sources, path.join(APP, "App.tsx")].flatMap((entry) => [...reachableFiles(entry, host)]);
  expect(reached.filter((file) => file.startsWith(path.join(APP, "dev")))).toEqual([]);
  expect([...reachableFiles(path.join(APP, "index.ts"), host)]).toContain(path.join(APP, "dev/CallHarness.tsx"));
  for (const file of readdirSync(path.join(APP, "dev"))) {
    expect(readFileSync(path.join(APP, "dev", file), "utf8")).not.toMatch(/\.accept\(|["']accept-call["']/);
  }
});

describe("the graph Metro builds from the real index.ts, with the harness variable set", () => {
  let scratch = "";
  beforeAll(() => {
    mkdirSync(DATA, { recursive: true });
    scratch = mkdtempSync(path.join(DATA, "s4-1-bundle-"));
  });
  afterAll(() => rmSync(scratch, { recursive: true, force: true }));

  const modules = (mode: "app-release" | "app-dev"): string[] =>
    (
      JSON.parse(
        execFileSync(process.execPath, [path.join(APP, "test-support/buildReleaseBundle.cjs"), mode], {
          encoding: "utf8",
          timeout: BUILD_TIMEOUT_MS,
          maxBuffer: 64 * 1024 * 1024,
          env: { ...process.env, TMPDIR: scratch, NODE_ENV: "development", BABEL_ENV: "development", EXPO_PUBLIC_CALL_HARNESS: "1", EXPO_PUBLIC_APP_ENV: "development" },
        }),
      ) as string[]
    ).map((file) => path.relative(APP, file));

  test("a release holds nothing of dev/; a development build does (the control)", () => {
    const release = modules("app-release");
    expect(release).toContain("App.tsx");
    expect(release.filter((file) => file.startsWith("dev/"))).toEqual([]);
    expect(modules("app-dev")).toEqual(expect.arrayContaining(["dev/CallHarness.tsx", "dev/pairing.ts"]));
  }, BUILD_TIMEOUT_MS * 2);
});
