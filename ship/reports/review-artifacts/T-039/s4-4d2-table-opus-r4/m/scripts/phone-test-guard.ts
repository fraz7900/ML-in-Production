import { createHash } from "node:crypto";
import { createServer } from "node:net";
import { dirname, resolve } from "node:path";

import type { ExecAdb, ExecResult } from "./phone-test-phones.js";

/**
 * One run per lock name; the real program uses one name for the whole computer. A Linux abstract socket is
 * exclusive and vanishes with its process, so there is never a stale lock. Returns the release function,
 * or null if another run holds it. Any other failure is thrown: waiting would not end it.
 */
export function acquireRunGuard(notePath: string, lockName?: string): Promise<(() => Promise<void>) | null> {
  const name = lockName ?? createHash("sha256").update(resolve(dirname(notePath))).digest("hex").slice(0, 32);
  const server = createServer();
  return new Promise((done, fail) => {
    server.once("error", (error: NodeJS.ErrnoException) => (error.code === "EADDRINUSE" ? done(null) : fail(error)));
    server.listen(`\0yaarian-phone-test-${name}`, () => {
      server.unref();
      done(() => new Promise<void>((closed) => server.close(() => closed())));
    });
  });
}

/** Remembers the adb commands that are out: a clean-up can give up on one that still reaches the phone. */
export function trackAdb(exec: ExecAdb) {
  const open = new Map<Promise<ExecResult>, string[]>();
  return {
    exec: ((adb: string, args: string[], limitMs?: number) => {
      const call = exec(adb, args, limitMs);
      open.set(call, args);
      const back = () => void open.delete(call);
      call.then(back, back);
      return call;
    }) satisfies ExecAdb,
    open: () => [...open.values()],
    settled: () => Promise.allSettled([...open.keys()]),
  };
}

/** The lock is kept while a command is out, so that no later run can be hit by it. The wait has an end. */
export async function waitForAdb(
  calls: ReturnType<typeof trackAdb>,
  limitMs: number,
  phoneName: (args: readonly string[]) => string,
  say: (line: string) => void,
): Promise<void> {
  if (calls.open().length === 0) return;
  const names = [...new Set(calls.open().map(phoneName))].join(" and ");
  say(`Waiting for a command to ${names}, at most ${Math.ceil(limitMs / 1000)} s ...`);
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([calls.settled(), new Promise((done) => (timer = setTimeout(done, limitMs)))]);
  clearTimeout(timer);
  for (const args of calls.open()) {
    // The words after "-s <serial>"; of an install not the path of the file.
    const words = args.slice(2, args[2] === "install" ? 3 : undefined).join(" ");
    say(`A command to ${phoneName(args)} has not come back and is perhaps still coming: adb ${words}. Look at that phone before the next test.`);
  }
}

export interface LiveKitStopDeps {
  print: (line: string) => void;
  execLiveKit: (
    cmd: "start" | "stop",
    signal?: AbortSignal,
    owner?: string,
    onNotice?: (line: string) => void,
  ) => Promise<ExecResult>;
  onSigint?: ((handler: () => void) => () => void) | undefined;
}

/** Stops the LiveKit of this run only (by owner token). Ctrl-C ends a wait for a start that is still running. */
export async function stopOwnLiveKit(deps: LiveKitStopDeps, owner?: string): Promise<ExecResult> {
  const abort = new AbortController();
  const off = deps.onSigint?.(() => abort.abort());
  try {
    return await deps.execLiveKit("stop", abort.signal, owner, deps.print);
  } finally {
    off?.();
  }
}

export const BY_HAND_STOP = "bash scripts/phone-test-livekit.sh stop";

/** Something runs that the script did not take for ours; said by the clean-up of a run and by --stop. */
export function notOursLine(res: ExecResult): string | null {
  return /^Nothing of this run .*not recognised/m.test(res.stdout)
    ? `A LiveKit that was not recognised as this run's is running; it was left alone. To stop it by hand: ${BY_HAND_STOP}`
    : null;
}

export function liveKitStoppedLine(res: ExecResult): string {
  return /^Nothing /m.test(res.stdout) ? "stop LiveKit ... nothing of this run was running" : "stop LiveKit ... done";
}
