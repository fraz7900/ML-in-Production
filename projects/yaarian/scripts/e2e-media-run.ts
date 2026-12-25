import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";

import type { CallId } from "@yaarian/shared";

import type { MediaPeer } from "./e2e-media.js";

/** Both join the call's room in the local LiveKit and hear each other, in a child process of its own. */
export async function verifyLiveKitMedia(callId: CallId, peers: readonly [MediaPeer, MediaPeer]): Promise<void> {
  // Keep native SDK output off both test streams. Tokens travel over IPC.
  const child = fork(fileURLToPath(new URL("./e2e-media.ts", import.meta.url)), {
    env: { TMPDIR: process.env.TMPDIR },
    execArgv: ["--import", "tsx"],
    stdio: ["ignore", "ignore", "ignore", "ipc"],
  });
  const exited = once(child, "exit").catch(() => [null]);
  const timer = setTimeout(() => child.kill("SIGKILL"), 30_000);
  child.send({ callId, peers }, (error) => { if (error) child.kill("SIGKILL"); });
  try {
    const [code] = await exited;
    assert(code !== 2, "generated audio did not reach both LiveKit peers");
    assert(code === 0, "LiveKit media verification failed");
  } finally {
    clearTimeout(timer);
  }
}
