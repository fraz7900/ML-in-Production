// Review only: many phones on one server. Each is the real AuthController and the real event socket; the wiring between
// them is the app's (SignedInApp's effect and App's three props), copied here by hand because a thousand whole apps are slow.
// WIRING=base gives the wiring before A7g, to be run with base.config.js.
import { AuthController } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/session/authController";
import { SessionStore } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/session/sessionStore";
import { connectEvents } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/events/eventSocket";
import { memoryStorage, sessionOf, tokenFor } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/storageFakes";
import { INSTALL_ID } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/fixtures";
import { dice, settle } from "./phone";

export const PHONES = 1000;
const base = process.env.WIRING === "base";
const TOKEN = tokenFor("A");
export async function crowd(seed: number) {
  jest.spyOn(Math, "random").mockImplementation(dice(seed));
  const server = { up: true, lives: Infinity };
  const questions: number[] = []; const tries: number[] = []; const opened: number[] = [];
  const open = new Set<any>();
  let out = 0;
  const phones = await Promise.all(Array.from({ length: PHONES }, async () => {
    const store = new SessionStore(memoryStorage({ "yaarian.installId": INSTALL_ID, "yaarian.session": JSON.stringify(sessionOf("A")) }), () => INSTALL_ID);
    const auth: any = new AuthController(store, async () => Promise.reject(new Error("no")), undefined, undefined, { api: {
      renewSession: async () => ({ expiresAt: new Date(Date.now() + 365 * 86_400_000).toISOString() }), deleteSession: async () => undefined,
      accountStatus: async () => { questions.push(Date.now()); out += 1; await new Promise((r) => setTimeout(r, 50)); out -= 1; if (!server.up) throw new Error("offline"); return { status: "active" }; },
    } as never });
    await auth.load();
    let stood = false; let isOpen = false; let refusals = 0;
    connectEvents({
      url: "wss://api.example.test/v1/events", token: TOKEN, onEvent: () => undefined,
      createSocket: (() => {
        tries.push(Date.now());
        const socket: any = { protocol: "yaarian.v1", close: () => undefined };
        setTimeout(() => {
          if (!server.up) return socket.onclose();
          opened.push(Date.now()); open.add(socket); socket.onopen();
          if (server.lives !== Infinity) setTimeout(() => { if (open.delete(socket)) socket.onclose(); }, server.lives);
        }, 30);
        return socket;
      }) as never,
      onStatus: (status) => {
        if (base) {
          if (status === "closed" && !isOpen && ++refusals === 3) auth.connectionRefused(TOKEN);
          if (status === "open") { refusals = 0; auth.connectionOpened(); auth.onForeground(); }
          if (status === "closed" && isOpen) void auth.checkAccount();
          isOpen = status === "open";
          return;
        }
        // A7i's wiring (SignedInApp.tsx:223-242): `stood` is its `accepted`.
        if (status === "closed") { if (stood) auth.connectionRefused(TOKEN, true); else if (++refusals === 3) auth.connectionRefused(TOKEN, false); stood = false; }
        if (status === "open") { stood = true; auth.connectionAccepted(); }
      },
      ...(base ? {} : { onStood: () => { refusals = 0; auth.connectionOpened(); } }),
    } as never);
    return auth;
  }));
  await settle();
  const pass = async (ms: number, by = 500) => { for (let gone = 0; gone < ms; gone += by) await jest.advanceTimersByTimeAsync(by); await settle(1); };
  /** The server lets go every connection at once. */
  const letGo = () => { const all = [...open]; open.clear(); all.forEach((socket) => socket.onclose()); };
  const peak = (times: number[], from: number, to = Infinity) => {
    const mine = times.filter((at) => at >= from && at < to).sort((a, b) => a - b);
    let most = 0;
    for (let k = 0, j = 0; k < mine.length; k += 1) { while (mine[k]! - mine[j]! >= 1000) j += 1; most = Math.max(most, k - j + 1); }
    return `${mine.length} in all, the busiest second ${most}, from ${mine.length === 0 ? "-" : (mine[0]! - from) / 1000} to ${mine.length === 0 ? "-" : (mine.at(-1)! - from) / 1000} s`;
  };
  return { server, questions, tries, opened, open, phones, pass, letGo, peak, out: () => out };
}
