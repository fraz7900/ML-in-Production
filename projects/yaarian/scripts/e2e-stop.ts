// How e2e-built.ts ends the server it started (F-T-051-2 and 22).
import assert from "node:assert/strict";
import { spawnSync, type ChildProcess } from "node:child_process";

export type Exit = [number | null, NodeJS.Signals | string | null];
export const docker = (args: string[]): void => { spawnSync("docker", args, { stdio: "ignore", timeout: 30_000 }); };

// `container` is the name of the container this run started, or undefined for a server that is our own child. A
// SIGKILL of the docker client would leave the container running, so a container is ended by its own name.
export async function stopServer(server: ChildProcess, exited: Promise<Exit>, container: string | undefined,
  run = docker, graceMs = 8_000): Promise<Exit> {
  server.kill("SIGTERM");
  const end = setTimeout(() => {
    if (container === undefined) server.kill("SIGKILL");
    else run(["kill", container]);
  }, graceMs);
  const giveUp = setTimeout(() => server.kill("SIGKILL"), 2 * graceMs); // the client, if the command did not end it
  const exit = await exited;
  clearTimeout(end);
  clearTimeout(giveUp);
  return exit;
}

// The exit is judged only after the steps passed, so that their error is never replaced by it.
export async function runThenStop(steps: () => Promise<unknown>, stop: () => Promise<Exit>): Promise<void> {
  let exit: Exit;
  try {
    await steps();
  } finally {
    exit = await stop();
  }
  assert.deepEqual(exit, [0, null], "the server did not close cleanly on SIGTERM");
}
