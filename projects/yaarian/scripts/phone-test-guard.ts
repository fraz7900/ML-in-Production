import { createHash } from "node:crypto";
import { createServer } from "node:net";
import { dirname, resolve } from "node:path";

import type { ExecResult } from "./phone-test-phones.js";

/**
 * One run per folder. A Linux abstract socket is exclusive and vanishes with its process, so there is
 * never a stale lock. Returns the release function, or null if another run holds it.
 */
export function acquireRunGuard(notePath: string): Promise<(() => Promise<void>) | null> {
  const folder = createHash("sha256").update(resolve(dirname(notePath))).digest("hex").slice(0, 32);
  const server = createServer();
  return new Promise((done) => {
    server.once("error", () => done(null));
    server.listen(`\0yaarian-phone-test-${folder}`, () => {
      server.unref();
      done(() => new Promise<void>((closed) => server.close(() => closed())));
    });
  });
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
