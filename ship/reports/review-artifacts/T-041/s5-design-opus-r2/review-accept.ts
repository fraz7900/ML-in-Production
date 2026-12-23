// REVIEW SCRIPT E9: the real CallController at 5c6cf724. The caller withdraws consent while it rings (the ring goes on, D-147), the callee
// taps Accept. What does the callee's screen show for each reply of the server? A virtual clock, no network.
import type { Call } from "@yaarian/shared";

import { ApiError } from "../api/errors";
import { callOverlayModel } from "../viewmodel/callUi";
import { CallController } from "./CallController";

const id = (prefix: string, c: string) => `${prefix}_${c.repeat(22)}`;
const [me, caller, callId] = [id("acct", "a"), id("acct", "b"), id("call", "c")];
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

async function run(code: string) {
  let now = 1_000_000;
  let timers: Array<{ at: number; run: () => void }> = [];
  const call = { id: callId, friendshipId: id("fshp", "d"), caller, callee: me, state: "ringing", createdAt: new Date(now).toISOString(),
    ringExpiresAt: new Date(now + 60_000).toISOString() } as unknown as Call;
  let gets = 0;
  const controller = new CallController({
    selfId: me, now: () => now, acceptEnabled: true, blockPeer: async () => undefined,
    setTimer: (run, delay) => { const t = { at: now + delay, run }; timers.push(t); return () => { timers = timers.filter((x) => x !== t); }; },
    media: { join: () => new Promise(() => undefined) } as never,
    api: { act: () => Promise.reject(new ApiError(code as never, 409)), getCall: async () => { gets += 1; return { call }; },
      createCall: () => new Promise(() => undefined), fetchRoomToken: () => new Promise(() => undefined) } as never,
  });
  controller.handleEvent({ type: "call.ringing", call, v: 1, eventId: id("evt", "e") } as never);
  const shown = () => callOverlayModel(controller.snapshot(), { peerLabel: "Sam", acceptEnabled: true })?.status ?? "(closed)";
  now += 5_000;
  const ringing = controller.snapshot();
  controller.accept(ringing.gen, ringing.callId);
  const log: string[] = [];
  let last = "";
  for (let second = 0; second <= 60; second++) {
    await flush();
    if (shown() !== last) { last = shown(); log.push(`${second} s "${last}"`); }
    now += 1_000;
    for (const t of timers.filter((x) => x.at <= now)) { timers = timers.filter((x) => x !== t); t.run(); }
  }
  process.stdout.write(`409 ${code}: ${log.join(" -> ")} (reads: ${gets})\n`);
}
void (async () => { for (const code of ["no_mutual_consent", "conflict", "not_accepted"]) await run(code); })();
