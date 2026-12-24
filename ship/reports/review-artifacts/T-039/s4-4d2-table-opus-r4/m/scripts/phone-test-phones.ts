import { createHash } from "node:crypto";
import { join } from "node:path";

import type { PhonePortRecord } from "./phone-test-cleanup.js";
import { STOP_CMD } from "./phone-test-stop.js";

export const APP_PACKAGE = "com.anonymous.yaarian";
export const APP_LAUNCH_URL =
  "exp+yaarian://expo-development-client/?url=http%3A%2F%2F127.0.0.1%3A8081&disableOnboarding=1";
export const PHONE_PORTS = [3000, 8081, 17880, 17881] as const;
export const MAX_CLOCK_DRIFT_SECONDS = 10;
/** A clock answer slower than this says nothing about the clock. */
const SLOW_ANSWER_MS = 5_000;
/** Toybox is in every Android; its nc since before Android 12. Input stays open until the reply is in. */
const HEALTH_BY_NC =
  "(printf 'GET /health HTTP/1.0\\r\\nHost: 127.0.0.1\\r\\n\\r\\n'; sleep 3) | toybox nc -w 5 -W 5 127.0.0.1 3000";

/** One word for the phone's shell, which reads the arguments of `adb shell` a second time. */
const shellWord = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;

export interface ExecResult {
  ok: boolean;
  stdout: string;
  stderr: string;
  code: number | null;
  interrupted?: boolean;
  /** The limit of the call ran out and it was ended. */
  timedOut?: boolean;
}

/** `limitMs`: a caller that has no use for a late answer may ask for a shorter limit than the general one. */
export type ExecAdb = (adb: string, args: string[], limitMs?: number) => Promise<ExecResult>;

export interface PhoneInfo {
  index: 1 | 2;
  serial: string;
  androidVersion: string;
  apiLevel: string;
  abi: string;
}

export function resolveAdb(
  env: NodeJS.ProcessEnv,
  fileExists: (path: string) => boolean,
  findOnPath: () => string | null,
): string | null {
  const fromPath = findOnPath();
  if (fromPath) return fromPath;
  if (env.ANDROID_HOME) {
    const candidate = join(env.ANDROID_HOME, "platform-tools", "adb");
    if (fileExists(candidate)) return candidate;
  }
  if (env.HOME) {
    const candidate = join(env.HOME, "Android", "Sdk", "platform-tools", "adb");
    if (fileExists(candidate)) return candidate;
  }
  return null;
}

export function phoneFingerprint(salt: string, serial: string): string {
  return createHash("sha256").update(`${salt}${serial}`).digest("hex").slice(0, 16);
}

export function parseAdbDevices(stdout: string): Array<{ serial: string; state: string }> {
  const rows: Array<{ serial: string; state: string }> = [];
  for (const rawLine of stdout.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("List of devices")) continue;
    const match = /^(\S+)\s+(.+)$/.exec(line);
    if (match?.[1] && match[2]) {
      rows.push({ serial: match[1], state: match[2].trim() });
    }
  }
  return rows;
}

function stateProblem(state: string): string | null {
  if (state === "device") return null;
  if (state.includes("unauthorized")) {
    return "A phone is unauthorized. Accept 'Allow USB debugging?' on the phone (step 6).";
  }
  if (state.includes("no permissions")) {
    return "A phone has no permissions. Add the udev rule in WSL and replug it (step 5).";
  }
  if (state.includes("offline")) {
    return "A phone is offline. Replug the USB cable and re-attach it with usbipd.";
  }
  return "A phone is not ready. Replug it and check 'adb devices'.";
}

export async function checkPhones(
  adb: string,
  expectedCount: 1 | 2,
  execAdb: ExecAdb,
  nowMs: () => number,
): Promise<{ phones: PhoneInfo[] } | { error: string }> {
  const listed = await execAdb(adb, ["devices"]);
  if (!listed.ok) {
    return { error: "Could not list connected Android phones." };
  }
  const rows = parseAdbDevices(listed.stdout);
  if (rows.length === 0) {
    return { error: "No phone found. Check the usbipd attach window on Windows (step 4)." };
  }
  for (const row of rows) {
    const problem = stateProblem(row.state);
    if (problem) return { error: problem };
  }
  const word = expectedCount === 1 ? "one" : "two";
  if (rows.length !== expectedCount) {
    return { error: `Expected ${word} connected phone(s) for this proof, found ${rows.length}.` };
  }

  const phones: PhoneInfo[] = [];
  for (let i = 0; i < rows.length; i++) {
    const serial = rows[i]!.serial;
    const index = (i + 1) as 1 | 2;
    const release = await execAdb(adb, ["-s", serial, "shell", "getprop", "ro.build.version.release"]);
    const sdk = await execAdb(adb, ["-s", serial, "shell", "getprop", "ro.build.version.sdk"]);
    const abi = await execAdb(adb, ["-s", serial, "shell", "getprop", "ro.product.cpu.abi"]);
    const asked = nowMs();
    const clock = await execAdb(adb, ["-s", serial, "shell", "date", "+%s"]);
    const answered = nowMs();
    if (!release.ok || !sdk.ok || !abi.ok || !clock.ok) {
      return { error: `Could not read details from phone ${index}. Replug it and try again.` };
    }
    if (answered - asked > SLOW_ANSWER_MS) {
      const took = Math.round((answered - asked) / 1000);
      return { error: `Phone ${index} took ${took} s to answer; that is too slow to compare the time. Replug it and try again.` };
    }
    const phoneSec = Number.parseInt(clock.stdout.trim(), 10);
    const early = Math.floor(asked / 1000) - MAX_CLOCK_DRIFT_SECONDS;
    const late = Math.floor(answered / 1000) + MAX_CLOCK_DRIFT_SECONDS;
    if (!Number.isFinite(phoneSec) || phoneSec < early || phoneSec > late) {
      return { error: `Phone ${index} clock is more than 10 seconds off from this computer.` };
    }
    phones.push({
      index,
      serial,
      androidVersion: release.stdout.trim(),
      apiLevel: sdk.stdout.trim(),
      abi: abi.stdout.trim(),
    });
  }
  return { phones };
}

export function parseReverseMappings(stdout: string): PhonePortRecord[] {
  const mappings: PhonePortRecord[] = [];
  for (const rawLine of stdout.split(/\r?\n/)) {
    const match = /\btcp:(\d+)\s+tcp:(\d+)\b/.exec(rawLine);
    if (match?.[1] && match?.[2]) {
      mappings.push({
        phonePort: Number.parseInt(match[1], 10),
        hostPort: Number.parseInt(match[2], 10),
      });
    }
  }
  return mappings;
}

export async function readReverseMappings(
  adb: string,
  serial: string,
  execAdb: ExecAdb,
): Promise<PhonePortRecord[] | null> {
  const res = await execAdb(adb, ["-s", serial, "reverse", "--list"]);
  if (!res.ok) return null;
  return parseReverseMappings(res.stdout);
}

export function hasReverseMapping(mappings: readonly PhonePortRecord[], phonePort: number, hostPort: number): boolean {
  return mappings.some((m) => m.phonePort === phonePort && m.hostPort === hostPort);
}

export async function listConnectedPhoneSerials(adb: string, execAdb: ExecAdb): Promise<string[] | null> {
  const listed = await execAdb(adb, ["devices"]);
  if (!listed.ok) return null;
  return parseAdbDevices(listed.stdout)
    .filter((row) => row.state === "device")
    .map((row) => row.serial);
}

export async function verifyReversePortsFree(
  adb: string,
  phone: PhoneInfo,
  execAdb: ExecAdb,
): Promise<string | null> {
  const res = await execAdb(adb, ["-s", phone.serial, "reverse", "--list"]);
  if (!res.ok) {
    return `Could not check existing port mappings on phone ${phone.index}.`;
  }
  // A line is "transport phone-side computer-side".
  const taken = res.stdout.split(/\r?\n/).map((line) => line.trim().split(/\s+/).at(-2));
  for (const port of PHONE_PORTS) {
    if (taken.includes(`tcp:${port}`)) {
      return `Port ${port} is already mapped on phone ${phone.index}. If an earlier test left it, run ${STOP_CMD}; otherwise unplug that phone and plug it in again.`;
    }
  }
  return null;
}

export async function addReverseMapping(
  adb: string,
  phone: PhoneInfo,
  phonePort: number,
  hostPort: number,
  execAdb: ExecAdb,
): Promise<"added" | "refused" | "unknown"> {
  const res = await execAdb(adb, [
    "-s",
    phone.serial,
    "reverse",
    "--no-rebind",
    `tcp:${phonePort}`,
    `tcp:${hostPort}`,
  ]);
  if (res.ok) return "added";
  // adbd's answer to --no-rebind for a port that is taken. Any other failure may have mapped it.
  return res.stderr.includes("cannot rebind existing socket") ? "refused" : "unknown";
}

export async function removeReverseMapping(
  adb: string,
  phone: PhoneInfo,
  phonePort: number,
  execAdb: ExecAdb,
): Promise<void> {
  const res = await execAdb(adb, ["-s", phone.serial, "reverse", "--remove", `tcp:${phonePort}`]);
  if (!res.ok) {
    throw new Error(`Could not remove port ${phonePort} mapping on phone ${phone.index}.`);
  }
}

/** null when the phone gets a good answer through the mapping, otherwise the sentence for the step. */
export async function checkPhoneHealth(
  adb: string,
  phone: PhoneInfo,
  execAdb: ExecAdb,
): Promise<string | null> {
  const shell = ["-s", phone.serial, "shell"];
  const res = await execAdb(adb, [...shell, "curl", "-fsS", "http://127.0.0.1:3000/health"]);
  if (res.ok) return null;
  // 127: the phone's shell found no curl. Android does not promise one.
  if (res.code !== 127) return `phone ${phone.index} could not reach /health.`;
  const other = await execAdb(adb, [...shell, HEALTH_BY_NC]);
  if (other.ok && /^HTTP\/1\.[01] 200\b/.test(other.stdout)) return null;
  return `phone ${phone.index} has no curl, and /health gave no good answer through toybox nc. Report the phone's model and Android version.`;
}

/** The install has its own limit: the APK has 227 MB and the phone may ask a question. */
export const ADB_INSTALL_TIMEOUT_MS = 5 * 60_000;

export interface PrepareHooks {
  /** Asked before each act on the app; anything but undefined ends the step with that result. */
  before?: () => string | null | undefined;
  say?: (line: string) => void;
}

export async function prepareAppOnPhone(
  adb: string,
  phone: PhoneInfo,
  apkPath: string,
  execAdb: ExecAdb,
  { before = () => undefined, say }: PrepareHooks = {},
): Promise<string | null> {
  // Android 10 hands "current" on untranslated (runListPackages in its source), so up to there the plain list.
  const user = Number(phone.apiLevel) < 30 ? [] : ["--user", "current"];
  const listed = await execAdb(adb, ["-s", phone.serial, "shell", "pm", "list", "packages", ...user, APP_PACKAGE]);
  // The name matches parts of names too, so a whole line has to be ours.
  const rows = listed.stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (!listed.ok || !rows.every((row) => row.startsWith("package:"))) {
    return `Could not check whether the app is installed on phone ${phone.index}. Replug it and try again.`;
  }
  if (!rows.includes(`package:${APP_PACKAGE}`)) {
    const held = before();
    if (held !== undefined) return held;
    say?.(`Installing the app on phone ${phone.index}. This can take some minutes, and the phone may ask you to allow it.`);
    const install = await execAdb(adb, ["-s", phone.serial, "install", apkPath]);
    if (install.timedOut) {
      return `App install on phone ${phone.index} was not done after ${ADB_INSTALL_TIMEOUT_MS / 60_000} minutes. Look at the phone for a question, check the cable and run again.`;
    }
    if (!install.ok) {
      return `App install refused on phone ${phone.index}. Check the APK and ABI.`;
    }
  }
  const heldStop = before();
  if (heldStop !== undefined) return heldStop;
  const stopped = await execAdb(adb, ["-s", phone.serial, "shell", "am", "force-stop", APP_PACKAGE]);
  if (!stopped.ok) {
    return `Could not stop the app before launch on phone ${phone.index}.`;
  }
  const heldStart = before();
  if (heldStart !== undefined) return heldStart;
  const launched = await execAdb(adb, [
    "-s",
    phone.serial,
    "shell",
    "am",
    "start",
    "-a",
    "android.intent.action.VIEW",
    "-d",
    shellWord(APP_LAUNCH_URL),
    APP_PACKAGE,
  ]);
  if (!launched.ok) {
    return `Could not open the harness link on phone ${phone.index}.`;
  }
  // Android 14 exits 0 also when nothing was opened, and only says so.
  if (/^Error/m.test(`${launched.stdout}\n${launched.stderr}`)) {
    return `Android did not open the app on phone ${phone.index}. Another build of ${APP_PACKAGE} may be installed. Look at the app on that phone first: uninstalling it deletes its data on the phone (the sign-in among it). If that is all right, uninstall it there and run again.`;
  }
  return null;
}

export async function forceStopAppOnPhone(
  adb: string,
  phone: PhoneInfo,
  execAdb: ExecAdb,
): Promise<void> {
  const res = await execAdb(adb, ["-s", phone.serial, "shell", "am", "force-stop", APP_PACKAGE]);
  if (!res.ok) {
    throw new Error(`Could not force-stop the app on phone ${phone.index}.`);
  }
}
