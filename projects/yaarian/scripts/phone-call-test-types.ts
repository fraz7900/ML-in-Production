import type { WithBackendOptions } from "./e2e-backend.js";
import type { LiveKitStopDeps } from "./phone-test-guard.js";
import type { ExecAdb, PhoneInfo } from "./phone-test-phones.js";
import type { MetroHandle, StartMetroOptions } from "./phone-test-servers.js";

export type PhoneCallTestOptions =
  | { mode: "stop" }
  | { mode: "show"; file: string }
  | { mode: "run"; proof: "a" | "b"; apkPath: string };

export interface MeasureContext {
  proof: "a" | "b";
  phones: PhoneInfo[];
  backendBase: URL;
  signal: AbortSignal;
  adb: string;
  execAdb: ExecAdb;
  /** The name of the run's own database. */
  database: string | undefined;
  /** When each phone's app was launched, on `performance.now()`. */
  launched: ReadonlyMap<string, number>;
  say: (line: string) => void;
}

export interface PhoneCallTestDeps {
  env: NodeJS.ProcessEnv;
  nowMs: () => number;
  notePath: string;
  /** Names the lock that only one run or --stop holds. Without it, the note's folder names it (tests). */
  lockName?: string;
  /** How long a run waits at its end for adb commands that are still out. */
  adbWaitMs?: number;
  metroLogPath?: string;
  expectedApkSha256: string;
  print: (line: string) => void;
  resolveAdb: () => string | null;
  execAdb: ExecAdb;
  execLiveKit: LiveKitStopDeps["execLiveKit"];
  checkPort: (port: number) => Promise<boolean>;
  runWithBackend: (run: (base: URL) => Promise<void>, opts?: WithBackendOptions) => Promise<void>;
  startMetro: (opts?: StartMetroOptions) => Promise<MetroHandle>;
  readFileSha256: (path: string) => Promise<string>;
  fileExists: (path: string) => boolean;
  readProcessStartTime: (pid: number) => string | null;
  processExists: (pid: number) => boolean;
  killProcess: (pid: number, signal?: NodeJS.Signals) => boolean;
  dropDatabase: (dbName: string) => Promise<void>;
  onSigint: (handler: () => void) => () => void;
  measureStep: (ctx: MeasureContext) => Promise<"not_measured" | "pass" | "fail">;
  sleep?: (ms: number) => Promise<void>;
}
