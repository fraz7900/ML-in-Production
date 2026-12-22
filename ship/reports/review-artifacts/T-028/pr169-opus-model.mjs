// Reproductions for the design review of PR #169 (consent-client-rework.md at 7994c13).
// Run from projects/yaarian of a checkout: node --experimental-transform-types <this file>. No install, database or network needed.
// Part 1 is a MODEL: it encodes the document's section 3 rule literally, against the decision order of
// services/backend/src/consent/ordering.ts. Part 2 runs the REAL Admission class from that checkout.
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const line = (name, facts) => console.log(name.padEnd(34), JSON.stringify(facts));

// ---- server: ordering.ts decideOrderedConsent (one owner, no era change) ----
class Server {
  constructor(on, ownVersion = on ? 1 : 0) { this.on = on; this.ownVersion = ownVersion; this.writers = {}; this.ops = new Set(); }
  put({ writer, op, writeSeq, base, enabled }) {
    const w = (this.writers[writer] ??= { high: 0, lastOff: 0 });
    if (this.ops.has(op)) return { status: 409, reason: "duplicate" };
    if (writeSeq <= w.high) return { status: 409, reason: "sequence" };
    w.high = writeSeq; this.ops.add(op);
    const fenced = Object.entries(this.writers).some(([id, x]) => id !== writer && x.lastOff > base);
    if (enabled && (base > this.ownVersion || fenced)) return { status: 409, reason: "unseen" };
    this.on = enabled; this.ownVersion += 1;
    if (!enabled) w.lastOff = this.ownVersion;
    return { status: 200, mine: enabled };
  }
}

// ---- client: section 3 "Shown" and "Sent", literally ----
class Client {
  constructor(C) { this.C = C; this.queuedTap = null; this.activePut = null; this.replyRecord = null; this.doubt = false; this.disk = null; this.seq = 0; this.known = 0; this.sent = []; }
  shown() {
    return {
      checked: this.queuedTap?.enabled ?? this.activePut?.enabled ?? this.replyRecord?.mine ?? this.C?.mine ?? false,
      checking: this.doubt || this.activePut?.retrying === true,
      switchEnabled: this.C?.warmedUp === true,
    };
  }
  flip(enabled) { // "sets queuedTap ... superseding any retrying activePut. When no PUT is in flight: ... persist ... send"
    this.queuedTap = { enabled, base: this.known };
    if (this.activePut?.retrying) this.activePut = null;
    if (this.activePut === null) this.dispatch();
  }
  dispatch() {
    const { enabled, base } = this.queuedTap; this.queuedTap = null;
    const put = { writer: "w1", op: `op${++this.seq}`, writeSeq: this.seq, base, enabled };
    this.disk = put; this.activePut = { ...put, inFlight: true, retrying: false }; this.sent.push(put);
  }
  lost() { this.doubt = true; this.activePut = { ...this.activePut, inFlight: false, retrying: true }; }
  // The document has no transition for reason "duplicate". Baseline R10 settles it with verification, which is used here.
  duplicate() { this.activePut = null; this.disk = null; this.doubt = true; }
}
const C = (mine) => ({ mine, mutual: false, warmedUp: true });

{ // 2101: OFF tapped while the ON is in flight, app killed inside the 2 s hold
  for (const option of ["a: drop ON", "b: replay ON"]) {
    const server = new Server(false); const app = new Client(C(false));
    app.flip(true); server.put(app.sent[0]);   // committed at once, reply held until t+2 s
    app.flip(false);                           // t+0.5 s: only queuedTap, one PUT is in flight
    const disk = app.disk;                     // t+1 s: killed
    if (option.startsWith("b")) server.put(disk);
    line(`2101 kill, Q3(${option})`, { lastTap: "OFF", onDisk: disk.enabled ? "ON" : "OFF", serverFinal: server.on ? "ON" : "OFF" });
  }
}
{ // 2102: lost reply, then the identical retry is answered 409 duplicate
  for (const enabled of [true, false]) {
    const server = new Server(!enabled); const app = new Client(C(!enabled));
    app.flip(enabled); server.put(app.sent[0]); app.lost();
    const answer = server.put(app.sent[0]);
    app.duplicate();
    line(`2102 lost reply, tap ${enabled ? "ON" : "OFF"}`, { answer: answer.reason, shown: app.shown(), server: server.on ? "ON" : "OFF" });
  }
}
{ // 2103: first open, no confirmed value yet (offline, or the first 4 s)
  const server = new Server(true); const app = new Client(null);
  line("2103 first open, C === null", { shown: app.shown(), server: server.on ? "ON" : "OFF" });
}
{ // 2104: persisted OFF, restart, the chat with this friend is not opened: nothing in the document reads the index
  const server = new Server(true); const app = new Client(C(true));
  app.flip(false); app.lost();                 // OFF never reached the server; on disk
  line("2104 restart, chat not opened", { onDisk: "OFF", objectsCreatedAtStart: 0, server: server.on ? "ON" : "OFF" });
  // 2105: sign-out while that OFF waits in backoff: no PUT in flight and no queuedTap, so the drain sends nothing
  const drainSends = (app.activePut.inFlight ? 1 : 0) + (app.queuedTap ? 1 : 0);
  line("2105 sign-out, OFF in backoff", { drainSends, journal: "deleted", server: server.on ? "ON" : "OFF" });
}

// ---- Part 2: real Admission class, DB_VIEWER_SLOTS = 2, each handler held to its own ingress + 2 s ----
const root = pathToFileURL(resolve("services/backend/src") + "/").href;
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.endsWith("/db.js")) return { url: "data:text/javascript,export const POOL_CHECKOUT_TIMEOUT_MS=5000", shortCircuit: true };
    if (specifier.endsWith("/http.js")) return { url: "data:text/javascript,export class HttpError extends Error{constructor(s,c){super(c);this.status=s}}", shortCircuit: true };
    if (specifier.startsWith(".") && specifier.endsWith(".js") && context.parentURL?.startsWith(root)) return next(specifier.replace(/\.js$/, ".ts"), context);
    return next(specifier, context);
  },
});
const { Admission } = await import(root + "admission.ts");
const { deadlineAfter, remainingMs } = await import(root + "auth/deadline.ts");
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
async function burst(starts) {
  const admission = new Admission(2); const t0 = performance.now();
  return Promise.all(starts.map(async (at) => {
    await sleep(at);
    const deadline = deadlineAfter(2_000);
    try {
      const release = await admission.acquire("me", new AbortController().signal, deadline);
      const budgetLeft = Math.round(remainingMs(deadline));
      await sleep(Math.max(0, remainingMs(deadline))); release();
      return `ok, ${budgetLeft} ms left`;
    } catch (error) { return `${error.status} at ${Math.round(performance.now() - t0)} ms`; }
  }));
}
line("2106 GET+confirm, then OFF +50 ms", await burst([0, 0, 50]));
line("2106 four PUTs replayed at once", await burst([0, 0, 0, 0]));
