/**
 * @jest-environment node
 *
 * T-039 S1: the signaling gate in a REAL release bundle. Metro builds it with the app's own Expo config and
 * `dev: false`, under environment variables that all ask for development, and it then runs in a bare VM. This covers
 * the JavaScript a release ships, not an installed APK. The `dev: true` build is the control: the same harness does
 * connect over `ws://`, so the release refusals come from the build flag.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";

import type { ConnectDeps, SignalingError, connectRoom } from "../src/calls/liveKitSignaling";
import type { AppEnvironment } from "../src/config";

const BUILDER = path.resolve(__dirname, "../test-support/buildReleaseBundle.cjs");
/** Git-ignored folder at the repository root: Metro's file map must not fill the shared /tmp. */
const DATA = path.resolve(__dirname, "../../../../../data");
const BUILD_TIMEOUT_MS = 180_000;
const LOOPBACK = ["ws://127.0.0.1:7880", "ws://localhost:7880", "ws://[::1]:7880", "wss://127.0.0.1:7880", "wss://localhost:7880", "wss://[::1]:7880"];
const OTHER_WS = ["ws://192.168.1.5:7880", "ws://rtc.example.test"];
const ENVIRONMENTS: (AppEnvironment | null)[] = ["development", "test", "staging", "production", null];

interface Probe {
  connectRoom: typeof connectRoom;
  environment: AppEnvironment | null;
  dev: boolean;
}

let scratch = "";

function build(mode: "release" | "dev", appEnv: "development" | "test"): { probe: Probe; context: Record<string, unknown> } {
  const code = execFileSync(process.execPath, [BUILDER, mode], {
    encoding: "utf8",
    timeout: BUILD_TIMEOUT_MS,
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, TMPDIR: scratch, NODE_ENV: "development", BABEL_ENV: "development", __DEV__: "true", EXPO_PUBLIC_APP_ENV: appEnv },
  });
  const context: Record<string, unknown> = { URL, console };
  context.global = context;
  vm.runInNewContext(code, context);
  return { probe: context.releaseProbe as Probe, context };
}

async function attempt(probe: Probe, serverUrl: string, environment: AppEnvironment | null) {
  const connected: string[] = [];
  const deps: ConnectDeps = {
    room: { connect: async (url) => void connected.push(url) },
    serverUrl,
    environment,
    token: "synthetic-room-jwt",
    expiresAtMs: 30_000,
    signal: new AbortController().signal,
    guard: { isInstalled: () => true, protect: () => undefined },
    sdk: { setLogLevel: () => undefined },
    now: () => 0,
  };
  // The error is from the VM's realm, so it is read by its fields, not with instanceof.
  const code = await probe.connectRoom(deps).then(
    () => "connected",
    (error: unknown) => (error as SignalingError).code,
  );
  return { code, connected };
}

beforeAll(() => {
  mkdirSync(DATA, { recursive: true });
  scratch = mkdtempSync(path.join(DATA, "release-bundle-"));
});
afterAll(() => {
  rmSync(scratch, { recursive: true, force: true });
});

describe.each(["development", "test"] as const)("a release bundle built with EXPO_PUBLIC_APP_ENV=%s", (appEnv) => {
  let release: ReturnType<typeof build>;
  beforeAll(() => {
    release = build("release", appEnv);
  }, BUILD_TIMEOUT_MS);

  test("has __DEV__ false and refuses to call itself a development or test build", () => {
    expect(release.probe.dev).toBe(false);
    // Unset would resolve to "production": null shows the variable did reach the bundle and was rejected.
    expect(release.probe.environment).toBeNull();
  });

  test("does reach the SDK for a wss DNS origin (so the refusals below are not the harness failing)", async () => {
    expect(await attempt(release.probe, "wss://rtc.example.test", "production")).toEqual({ code: "connected", connected: ["wss://rtc.example.test"] });
  });

  test.each(ENVIRONMENTS)("refuses every ws and loopback address even when the caller says environment %s", async (environment) => {
    release.context.__DEV__ = true; // the flag was folded at build time: a runtime global changes nothing
    for (const serverUrl of [...LOOPBACK, ...OTHER_WS]) {
      expect(await attempt(release.probe, serverUrl, environment)).toEqual({ code: "insecure_signaling", connected: [] });
    }
  });
});

test(
  "control: the same entry built with dev: true connects over ws:// on loopback",
  async () => {
    const { probe } = build("dev", "development");
    expect([probe.dev, probe.environment]).toEqual([true, "development"]);
    expect(await attempt(probe, "ws://127.0.0.1:7880", probe.environment)).toEqual({ code: "connected", connected: ["ws://127.0.0.1:7880"] });
  },
  BUILD_TIMEOUT_MS,
);
