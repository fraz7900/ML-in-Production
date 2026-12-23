import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import { Client } from "pg";

import type { AdminDbClient } from "./e2e-backend.js";

export const DB_NAME_RE = /^yaarian_e2e_[0-9a-f]{24}$/;

export interface ProcessRecord {
  pid: number;
  startTime: string;
  port: number;
}

export interface RunNote {
  version: 1;
  startedAt: string;
  stopped?: boolean;
  livekitStarted?: boolean;
  database?: string;
  backend?: ProcessRecord;
  metro?: ProcessRecord;
  reversePorts?: number[];
}

export interface Leftover {
  label: string;
  command: string;
}

interface CleanupEntry {
  label: string;
  run: () => Promise<void>;
  leftoverCommand: string;
  done: boolean;
}

export class CleanupStack {
  private readonly entries: CleanupEntry[] = [];
  private activeRun: Promise<Leftover[]> | null = null;
  private leftovers: Leftover[] = [];

  push(label: string, run: () => Promise<void>, leftoverCommand: string): void {
    this.entries.push({ label, run, leftoverCommand, done: false });
  }

  runAll(): Promise<Leftover[]> {
    if (this.activeRun !== null) return this.activeRun;
    this.activeRun = this.execute();
    return this.activeRun;
  }

  private async execute(): Promise<Leftover[]> {
    for (let i = this.entries.length - 1; i >= 0; i--) {
      const entry = this.entries[i]!;
      if (entry.done) continue;
      entry.done = true;
      try {
        await entry.run();
      } catch {
        this.leftovers.push({ label: entry.label, command: entry.leftoverCommand });
      }
    }
    return [...this.leftovers];
  }
}

export function readRunNote(notePath: string): RunNote | null {
  if (!existsSync(notePath)) return null;
  try {
    const raw = JSON.parse(readFileSync(notePath, "utf8")) as unknown;
    if (raw === null || typeof raw !== "object" || (raw as { version?: unknown }).version !== 1) {
      return null;
    }
    return raw as RunNote;
  } catch {
    return null;
  }
}

export function writeRunNote(notePath: string, note: RunNote): void {
  mkdirSync(dirname(notePath), { recursive: true });
  writeFileSync(notePath, `${JSON.stringify(note, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  chmodSync(notePath, 0o600);
}

export function readProcessStartTime(pid: number): string | null {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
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
): Promise<void> {
  if (!DB_NAME_RE.test(database)) {
    throw new Error("Refusing to drop database with unexpected name.");
  }
  const admin = createAdminClient("postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/postgres"); // pragma: allowlist secret
  try {
    await admin.connect();
    await admin.query(`DROP DATABASE "${database}"`);
  } finally {
    await admin.end();
  }
}

const JWT_RE = /eyJ[A-Za-z0-9_.-]{10,}/g;
const ACCESS_TOKEN_RE = /access_token=[^\s&"']+/gi;
const IPV4_RE = /(?<!\d)(?:\d{1,3}\.){3}\d{1,3}(?!\d)/g;

export function sanitizeText(text: string, secrets: readonly string[] = []): string {
  let out = text;
  for (const secret of secrets) {
    if (secret.length > 0) {
      out = out.replaceAll(secret, "[redacted]");
    }
  }
  out = out.replace(JWT_RE, "[redacted-token]");
  out = out.replace(ACCESS_TOKEN_RE, "access_token=[redacted]");
  out = out.replace(/\bdevkey\b/gi, "[redacted-key]");
  out = out.replace(/\bsecret\b/gi, "[redacted-key]");
  out = out.replace(/@[a-zA-Z0-9_.-]{3,}/g, "[redacted-handle]");
  out = out.replace(IPV4_RE, (match) => (match === "127.0.0.1" ? match : "[redacted-ip]"));
  return out;
}
