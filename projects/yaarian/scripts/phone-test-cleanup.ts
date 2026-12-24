import { randomBytes } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { Client } from "pg";

import { within, type AdminDbClient } from "./e2e-backend.js";

export { sanitizeText } from "./phone-test-filter.js";

/** How long the phone test waits for one operation of Postgres. */
export const PHONE_DB_TIMEOUT_MS = 10_000;

export const DB_NAME_RE = /^yaarian_e2e_[0-9a-f]{24}$/;
export const DEFAULT_CLEANUP_TIMEOUT_MS = 15_000;

export interface ProcessRecord {
  pid: number;
  startTime: string;
  port: number;
}

export interface UntrackedProcessRecord {
  label: "Backend" | "Metro";
  pid: number;
}

/**
 * "planned": written before the act. "made": written after the phone said yes. "removing" / "closing": written
 * before the undoing. Only "made" is surely this run's and still there; anything else (or nothing, as in a
 * note of an older version) is left to the person.
 */
export interface PhonePortRecord {
  phonePort: number;
  hostPort: number;
  state?: "planned" | "made" | "removing";
}

export interface PhoneNoteRecord {
  fingerprint: string;
  reversePorts: PhonePortRecord[];
  appOpened: boolean;
  appState?: "planned" | "made" | "closing";
}

export interface RunNote {
  version: 1;
  startedAt: string;
  stopped?: boolean;
  runner?: ProcessRecord;
  livekitStarted?: boolean;
  livekitOwner?: string;
  database?: string;
  backend?: ProcessRecord;
  metro?: ProcessRecord;
  untracked?: UntrackedProcessRecord[];
  phoneSalt?: string;
  phones?: PhoneNoteRecord[];
  reversePorts?: number[];
  /** Step 7 has begun: its log readers outlive a run that ends without its clean-up. */
  recording?: boolean;
}

export type ReadRunNoteResult =
  | { status: "missing" }
  | { status: "unreadable"; reason: string }
  | { status: "ok"; note: RunNote };

export interface Leftover {
  label: string;
  command: string;
}

interface CleanupEntry {
  label: string;
  run: CleanupRun;
  leftoverCommand: string;
  timeoutMs: number;
  done: boolean;
}

export type CleanupRun = (expired: () => boolean) => Promise<void>;

/** A step that runs out of time goes on in the background: `expired` tells it to do nothing more. */
function runWithTimeout(run: CleanupRun, timeoutMs: number): Promise<void> {
  // Keep the timer ref'd so Node cannot exit mid-cleanup when a hanging step holds nothing open.
  let timer: NodeJS.Timeout | undefined;
  let expired = false;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      expired = true;
      reject(new Error("cleanup step timed out"));
    }, timeoutMs);
  });
  return Promise.race([Promise.resolve().then(() => run(() => expired)), timeout]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
}

export class CleanupStack {
  private readonly entries: CleanupEntry[] = [];
  private activeRun: Promise<Leftover[]> | null = null;
  private state: "idle" | "running" | "done" = "idle";
  private leftovers: Leftover[] = [];

  push(
    label: string,
    run: CleanupRun,
    leftoverCommand: string,
    timeoutMs: number = DEFAULT_CLEANUP_TIMEOUT_MS,
  ): void {
    if (this.state === "done") {
      throw new Error("CleanupStack has already finished.");
    }
    this.entries.push({ label, run, leftoverCommand, timeoutMs, done: false });
  }

  runAll(): Promise<Leftover[]> {
    if (this.activeRun !== null) return this.activeRun;
    this.state = "running";
    this.activeRun = this.execute();
    return this.activeRun;
  }

  private nextUndone(): CleanupEntry | undefined {
    for (let i = this.entries.length - 1; i >= 0; i--) {
      const entry = this.entries[i]!;
      if (!entry.done) return entry;
    }
    return undefined;
  }

  private async execute(): Promise<Leftover[]> {
    try {
      let entry = this.nextUndone();
      while (entry !== undefined) {
        entry.done = true;
        try {
          await runWithTimeout(entry.run, entry.timeoutMs);
        } catch {
          this.leftovers.push({ label: entry.label, command: entry.leftoverCommand });
        }
        entry = this.nextUndone();
      }
      return [...this.leftovers];
    } finally {
      this.state = "done";
    }
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isValidProcessRecord(value: unknown): value is ProcessRecord {
  if (!isPlainObject(value)) return false;
  return (
    typeof value.pid === "number" && Number.isSafeInteger(value.pid) && value.pid > 0 &&
    typeof value.startTime === "string" && value.startTime.length > 0 &&
    typeof value.port === "number" && Number.isSafeInteger(value.port) && value.port >= 0 && value.port <= 65_535
  );
}

function isValidPort(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1 && value <= 65_535;
}

function isValidPhoneNoteRecord(value: unknown): value is PhoneNoteRecord {
  if (!isPlainObject(value)) return false;
  if (typeof value.fingerprint !== "string" || !/^[0-9a-f]{16}$/.test(value.fingerprint)) return false;
  if (typeof value.appOpened !== "boolean") return false;
  if (!Array.isArray(value.reversePorts)) return false;
  for (let i = 0; i < value.reversePorts.length; i++) {
    const portEntry = value.reversePorts[i];
    if (!isPlainObject(portEntry) || !isValidPort(portEntry.phonePort) || !isValidPort(portEntry.hostPort)) {
      return false;
    }
  }
  return true;
}

function isValidUntrackedRecord(value: unknown): value is UntrackedProcessRecord {
  if (!isPlainObject(value)) return false;
  return (
    (value.label === "Backend" || value.label === "Metro") &&
    typeof value.pid === "number" && Number.isSafeInteger(value.pid) && value.pid > 0
  );
}

function validateRunNote(raw: unknown): ReadRunNoteResult {
  if (!isPlainObject(raw)) return { status: "unreadable", reason: "root" };
  if (raw.version !== 1) return { status: "unreadable", reason: "version" };
  if (typeof raw.startedAt !== "string" || raw.startedAt.length === 0) {
    return { status: "unreadable", reason: "startedAt" };
  }
  if (raw.stopped !== undefined && typeof raw.stopped !== "boolean") {
    return { status: "unreadable", reason: "stopped" };
  }
  if (raw.runner !== undefined && !isValidProcessRecord(raw.runner)) {
    return { status: "unreadable", reason: "runner" };
  }
  if (raw.livekitStarted !== undefined && typeof raw.livekitStarted !== "boolean") {
    return { status: "unreadable", reason: "livekitStarted" };
  }
  if (raw.livekitOwner !== undefined && (typeof raw.livekitOwner !== "string" || !/^[0-9a-f]{32}$/.test(raw.livekitOwner))) {
    return { status: "unreadable", reason: "livekitOwner" };
  }
  if (raw.database !== undefined && (typeof raw.database !== "string" || !DB_NAME_RE.test(raw.database))) {
    return { status: "unreadable", reason: "database" };
  }
  if (raw.backend !== undefined && !isValidProcessRecord(raw.backend)) {
    return { status: "unreadable", reason: "backend" };
  }
  if (raw.metro !== undefined && !isValidProcessRecord(raw.metro)) {
    return { status: "unreadable", reason: "metro" };
  }
  if (raw.untracked !== undefined) {
    if (!Array.isArray(raw.untracked)) {
      return { status: "unreadable", reason: "untracked" };
    }
    for (let i = 0; i < raw.untracked.length; i++) {
      if (!isValidUntrackedRecord(raw.untracked[i])) {
        return { status: "unreadable", reason: "untracked" };
      }
    }
  }
  if (raw.phoneSalt !== undefined && (typeof raw.phoneSalt !== "string" || !/^[0-9a-f]{16,}$/.test(raw.phoneSalt))) {
    return { status: "unreadable", reason: "phoneSalt" };
  }
  if (raw.phones !== undefined) {
    if (!Array.isArray(raw.phones)) {
      return { status: "unreadable", reason: "phones" };
    }
    for (let i = 0; i < raw.phones.length; i++) {
      if (!isValidPhoneNoteRecord(raw.phones[i])) {
        return { status: "unreadable", reason: "phones" };
      }
    }
  }
  if (
    raw.reversePorts !== undefined &&
    (!Array.isArray(raw.reversePorts) || !raw.reversePorts.every(
      (p) => typeof p === "number" && Number.isSafeInteger(p) && p >= 1 && p <= 65_535,
    ))
  ) {
    return { status: "unreadable", reason: "reversePorts" };
  }
  return { status: "ok", note: raw as unknown as RunNote };
}

export function readRunNote(notePath: string): ReadRunNoteResult {
  let text: string;
  try {
    text = readFileSync(notePath, "utf8");
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException)?.code === "ENOENT") {
      return { status: "missing" };
    }
    return { status: "unreadable", reason: "read" };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { status: "unreadable", reason: "json" };
  }
  return validateRunNote(raw);
}

export function writeRunNote(notePath: string, note: RunNote): void {
  const valid = validateRunNote(note);
  if (valid.status !== "ok") {
    throw new Error(`Refusing to write invalid run note (${valid.status === "unreadable" ? valid.reason : valid.status}).`);
  }
  const dir = dirname(notePath);
  mkdirSync(dir, { recursive: true });
  const tmpPath = join(dir, `.phone-call-test.${process.pid}.${randomBytes(6).toString("hex")}.tmp`);
  try {
    writeFileSync(tmpPath, `${JSON.stringify(note, null, 2)}\n`, { encoding: "utf8", mode: 0o600, flag: "wx" });
    chmodSync(tmpPath, 0o600);
    renameSync(tmpPath, notePath);
  } catch (error) {
    try {
      unlinkSync(tmpPath);
    } catch {
      // Best-effort cleanup of temp file.
    }
    throw error;
  }
}

/** Writes the closed note; one failed write is tried once more. */
export function writeStoppedNote(notePath: string, startedAt: string, write = writeRunNote): boolean {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      write(notePath, { version: 1, startedAt, stopped: true });
      return true;
    } catch {
      // Tried again once, then reported by the caller.
    }
  }
  return false;
}

export function readProcessStartTime(
  pid: number,
  readStat: (pid: number) => string = (target) => readFileSync(`/proc/${target}/stat`, "utf8"),
): string | null {
  try {
    const stat = readStat(pid);
    const closeParen = stat.lastIndexOf(")");
    if (closeParen === -1) return null;
    const fields = stat.slice(closeParen + 2).trim().split(/\s+/);
    // Field 22 in /proc/<pid>/stat is index 19 after comm (state is index 0).
    return fields[19] ?? null;
  } catch {
    return null;
  }
}

export function isSameProcess(
  record: ProcessRecord,
  readStartTime: (pid: number) => string | null = readProcessStartTime,
): boolean {
  const current = readStartTime(record.pid);
  return current !== null && current === record.startTime;
}

export async function dropIsolatedDatabase(
  database: string,
  createAdminClient: (connectionString: string) => AdminDbClient = (connectionString) =>
    new Client({ connectionString, connectionTimeoutMillis: 2_500 }),
  timeoutMs: number = PHONE_DB_TIMEOUT_MS,
): Promise<void> {
  if (typeof database !== "string" || !DB_NAME_RE.test(database)) {
    throw new Error("Refusing to drop database with unexpected name.");
  }
  const admin = createAdminClient("postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/postgres"); // pragma: allowlist secret
  admin.on?.("error", () => {});
  try {
    await admin.connect();
    await within(admin.query(`DROP DATABASE IF EXISTS "${database}"`), timeoutMs);
  } finally {
    // Closing over a query that hangs can hang too.
    await within(admin.end(), timeoutMs);
  }
}
