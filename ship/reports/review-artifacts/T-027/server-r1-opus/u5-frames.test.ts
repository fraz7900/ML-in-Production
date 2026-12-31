// Reviewer O, T-027: can U5 see a frame at all? One valid frame is sent to the friend by hand, on the v1 socket it listens to.
import { afterAll, beforeAll, expect, it } from "vitest";

import { unfriendWorld, type UnfriendWorld } from "#src/safety/test-unfriend.js";

let w: UnfriendWorld;
beforeAll(async () => { w = await unfriendWorld(); }, 60_000);
afterAll(async () => { await w?.close(); }, 20_000);

it("a frame that is sent arrives on the socket that U5 listens to", async () => {
  const { x, y } = await w.friends();
  const frames: string[] = [];
  const socket = await w.app.injectWS("/v1/events", { headers: { "sec-websocket-protocol": `yaarian.v1, ${y.sessionToken}` } });
  socket.on("message", (data: Buffer) => { frames.push((JSON.parse(data.toString()) as { type: string }).type); });
  await w.people.block(y, x); // the blocker's own frame
  await expect.poll(() => frames, { timeout: 5_000 }).toEqual(["block.applied"]);
  socket.terminate();
});
