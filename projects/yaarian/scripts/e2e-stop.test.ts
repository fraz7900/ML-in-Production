// A stand-in takes the place of the docker command: no container is touched.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { test } from "node:test";

import { runThenStop, stopServer, type Exit } from "./e2e-stop.js";

// A child that does not end on SIGTERM, as a container that hangs while it closes.
async function deaf() {
  const child = spawn(process.execPath, ["-e", "process.on('SIGTERM', () => {}); console.log('up'); setInterval(() => {}, 1000)"],
    { stdio: ["ignore", "pipe", "ignore"] });
  const exited = new Promise<Exit>((resolve) => child.on("exit", (code, signal) => resolve([code, signal])));
  await once(child.stdout, "data");
  return { child, exited };
}

test("a container that does not close is ended by its own name, and only that one", async () => {
  const { child, exited } = await deaf();
  const commands: string[][] = [];
  // Like `docker kill`: the container ends, and with it the client that was attached to it.
  const standIn = (args: string[]) => { commands.push(args); child.kill("SIGKILL"); };
  await stopServer(child, exited, "yaarian_built_abc", standIn, 100);
  assert.deepEqual(commands, [["kill", "yaarian_built_abc"]]);
});

test("a server without a container is killed, and no docker command runs", async () => {
  const { child, exited } = await deaf();
  const commands: string[][] = [];
  assert.deepEqual(await stopServer(child, exited, undefined, (args) => commands.push(args), 100), [null, "SIGKILL"]);
  assert.deepEqual(commands, []);
});

test("the first error stays the one that is thrown", async () => {
  await assert.rejects(runThenStop(async () => { throw new Error("the real reason"); }, async () => [1, null]),
    /the real reason/);
  await assert.rejects(runThenStop(async () => {}, async () => [1, null]), /did not close cleanly/);
  await runThenStop(async () => {}, async () => [0, null]);
});
