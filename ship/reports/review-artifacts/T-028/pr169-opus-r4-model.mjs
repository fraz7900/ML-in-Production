// Round-4 model for PR #169, consent-client-rework.md at 0ff1b390, section 3 taken literally, against the decision order of
// services/backend/src/consent/ordering.ts:93-124, friends.ts:80-92 (404) and friends.ts:235-243 (friend list), era.ts:71-90,
// v3.ts:192-210 (confirm). Exhaustive search over event orders inside the stated budgets. Run: node pr169-opus-r4-model.mjs [run ...], runs are listed at the end
// It is a MODEL: no app code exists. Adapted from pr169-opus-model.mjs (round 1).

const DOC = { clear: "opMatch", checking: "ownPending", on404: "keep", listDeletes: false, hydrateEra: true, sameOp: true, offAborts: true, bad400: "doubt", signout: "sessionFirst", marker: "keptToEnd", retiredBlocks: false };
const R3 = { ...DOC, listDeletes: true, bad400: "none", signout: "sessionLast" }; // the text at a517eaff, as a control
const clone = (v) => JSON.parse(JSON.stringify(v));

// ---------------------------------------------------------------- server
function decide(srv, b) {
  if (!srv.v3 || !srv.act) return { s: 404 };
  if (b.era !== srv.era) return { s: 409, why: "era", era: srv.era };
  const w = srv.w[b.w] ?? [0, 0];
  if (srv.ops.includes(b.w + b.op)) return { s: 409, why: "duplicate", era: srv.era };
  if (b.q <= w[0]) return { s: 409, why: "sequence", era: srv.era };
  srv.w[b.w] = [b.q, w[1]]; srv.ops.push(b.w + b.op);
  if (b.en && (b.base > srv.own || Object.entries(srv.w).some(([id, x]) => id !== b.w && x[1] > b.base))) return { s: 409, why: "unseen", era: srv.era };
  srv.on = b.en; srv.own += 1;
  if (!b.en) srv.w[b.w][1] = srv.own;
  return { s: 200, mine: b.en, own: srv.own, gen: srv.gen, era: srv.era };
}
const barrier = (srv) => { srv.era += 1; srv.on = false; srv.own = 0; srv.w = {}; srv.ops = []; srv.gen += 1; };
const inFriendList = (srv, V) => srv.act && !V.beyond200; // friends.ts:240 filters a.status = 'active'

// ---------------------------------------------------------------- client
const start = (on, bud, known = true) => ({
  srv: { on, own: on ? 1 : 0, gen: 0, era: 1, w: on ? { W0: [1, 0] } : {}, ops: [], v3: true, act: true },
  net: [], rep: [], gets: [], conf: [], dq: [], disk: { e: known ? 1 : null, w: "W0", n: on ? 2 : 1, p: null },
  app: { C: known ? { m: on } : null, era: known ? 1 : null, w: "W0", n: on ? 2 : 1, known: on ? 1 : 0, doubt: null, rs: 0, put: null, qt: null, sw: null, rr: null, hid: false },
  id: 0, sess: true, mark: false, last: null, lastOp: null, landed: true, f: {}, bud,
});
function key(s) {
  const live = new Set(); const add = (t) => { if (t?.op) live.add(t.w + t.op); };
  for (const m of [...s.net, ...s.rep]) add(m.b);
  add(s.app?.put); add(s.app?.qt?.t); add(s.disk?.p); for (const d of s.dq) add(d.p);
  const lean = { ...s, id: 0, srv: { ...s.srv, ops: s.srv.ops.filter((o) => live.has(o)) } };
  const names = new Map();
  return JSON.stringify(lean).replace(/([aoW])(\d+)/g, (x, kind) => { if (!names.has(x)) names.set(x, `${kind}${names.size}`); return names.get(x); });
}
const uid = (s, p) => p + (s.id += 1);
const unsettledOff = (a) => (a.put !== null && !a.put.en) || (a.qt !== null && a.qt.en === false);

function shown(s, V) {
  const a = s.app;
  if (a === null || a.hid || a.out) return null; // hidden, or the signing-out spinner
  const own = a.qt !== null || a.put !== null || a.sw !== null || a.rr !== null;
  if (a.C === null && !own) return { checked: null, checking: true };
  const checked = a.qt ? a.qt.en : a.put ? a.put.en : a.sw ? a.sw.m : a.rr ? a.rr.m : a.C.m;
  const old = a.C === null || a.doubt !== null || s.conf.length > 0 || a.put?.st === "retry" || a.sw !== null;
  const checking = V.checking === "ownPending" ? a.C === null || a.doubt !== null || s.conf.length > 0 || own : old;
  return { checked, checking };
}
const journal = (s, p) => s.dq.push({ k: "set", p, w: s.app.w, n: s.app.n, e: s.app.era });
function send(s) {
  const p = s.app.put; p.a = uid(s, "a"); p.st = "fly";
  s.net.push({ a: p.a, b: { w: p.w, op: p.op, q: p.q, en: p.en, base: p.base, era: p.era } });
}
const tuple = (s, en, base) => ({ w: s.app.w, op: uid(s, "o"), q: s.app.n++, en, base, era: s.app.era });

function tap(s, en, V) {
  const a = s.app; s.last = en;
  if (en) {
    s.lastOp = null;
    if (unsettledOff(a)) { a.qt = { en: true, base: a.known }; return; } // held in RAM, the OFF stays stored
    begin(s, { en: true, base: a.known });
    return;
  }
  const t = tuple(s, false, 0); s.lastOp = t.op; s.landed = false; s.f = {}; journal(s, t); // stored at the tap, whatever is in flight
  if (a.put && a.put.st === "fly" && (!a.put.en || !V.offAborts)) { a.qt = { en: false, t }; return; } // one PUT in flight
  a.qt = null; a.put = { ...t, st: "store" }; // aborts an ON: its request may still arrive, its reply is dropped by attemptId
}
function begin(s, { en, base, t }) {
  const a = s.app; a.qt = null; a.sw = null; a.rr = null;
  if (t) { a.put = { ...t, era: a.era, st: "store" }; if (!s.dq.some((d) => d.k === "set" && d.p?.op === t.op)) ready(s); return; }
  const n = tuple(s, en, base); a.put = { ...n, st: "store" }; journal(s, n);
}
function ready(s) { if (s.app.put.era === null) s.app.put.st = "needEra"; else send(s); }
const next = (s) => { if (s.app.qt) begin(s, s.app.qt); };

function disk(s, ok) {
  const d = s.dq.shift(); const a = s.app;
  if (d.k === "clr") {
    const p = s.disk?.p;
    if (p && (d.any || p.op === d.op) && (d.cur === undefined || p.era < d.cur)) s.disk.p = null;
    return;
  }
  if (d.k === "del") { s.disk = null; return; }
  if (ok) { s.disk = { e: d.e, w: d.w, n: d.n, p: d.p }; if (d.p?.op === s.lastOp || d.p?.carry) s.landed = true; }
  else s.f.stor = true;
  if (!a?.put || a.put.st !== "store" || d.p?.op !== a.put.op) return;
  if (ok) ready(s); else if (a.put.en) a.put = null; else fresh(s);
}
function fresh(s) { // write failed or timed out: send in RAM with a fresh writer
  const a = s.app; s.f.stor = true; a.w = uid(s, "W"); a.n = 2;
  a.put = { ...a.put, w: a.w, q: 1 }; ready(s);
}
function eraReset(s, era) {
  const a = s.app; const off = unsettledOff(a);
  a.C = null; a.era = era; a.known = 0; a.w = uid(s, "W"); a.n = 1; a.sw = a.rr = a.qt = null; a.put = null; s.conf = []; a.doubt = a.rs;
  if (off) { const t = { ...tuple(s, false, 0), carry: true }; journal(s, t); a.put = { ...t, st: "store" }; if (s.last === false) s.lastOp = t.op; }
  else s.dq.push({ k: "clr", any: true });
}
function reply(s, { a: attempt, b, r }, V) {
  const a = s.app; if (!a) return;
  const clear = () => s.dq.push({ k: "clr", op: b.op, any: V.clear === "always" });
  if (r.s === 409 && r.why === "era") { // the document handles a stale one too
    if (a.era !== null && r.era > a.era) return eraReset(s, r.era);
    s.dq.push({ k: "clr", op: b.op, cur: a.era }); if (a.put?.a === attempt) a.put = null; return;
  }
  const mine = a.put?.a === attempt;
  if (!mine) { if (V.clear === "always" && r.s === 200) clear(); return; } // old rule: the row said "Clear pending"
  if (r.era !== undefined && r.era !== a.era) return;
  if (r.s === 200) { a.known = Math.max(a.known, r.own); clear(); a.put = null; if (a.qt) return next(s); a.rr = { m: r.mine, at: a.rs }; s.conf.push({ k: "reply", v: r.mine, gen: r.gen, era: r.era }); return; }
  if (r.s === 404) { a.hid = true; if (V.on404 === "delete") { s.dq.push({ k: "del" }); a.put = null; a.qt = null; } else { if (b.en) { a.put = null; s.dq.push({ k: "clr", op: b.op }); if (a.qt && !a.qt.en) next(s); } else a.put.st = "park"; if (a.qt?.en) a.qt = null; } return; }
  if (r.s === 400) { clear(); a.put = null; if (!b.en) { s.f.bad = true; if (V.bad400 === "doubt") a.doubt = a.rs; } return next(s); }
  if (r.why === "duplicate") { clear(); a.put = null; if (a.qt) return next(s); a.sw = { m: b.en ? null : false, at: a.rs }; return; }
  if (r.why === "sequence") { if (a.qt) { a.put = null; return next(s); } a.w = uid(s, "W"); a.n = 1; const t = tuple(s, b.en, b.base); if (!b.en && s.last === false) s.lastOp = t.op; journal(s, t); a.put = { ...t, st: "store" }; return; }
  clear(); a.put = null; a.doubt = a.rs; next(s); // unseen (ON only)
}
function begin2(s, V) { // authController.load: an unfinished cleanup is completed before any session is restored
  if (s.mark) { s.mark = false; s.sess = false; s.disk = null; s.gone = true; s.silent = s.told !== true; return; }
  if (!s.sess) { s.gone = true; s.silent = s.told !== true; s.orphan = s.disk !== null; return; }
  restart(s, V);
}
function restart(s, V) {
  const d = s.disk; s.gets = []; s.conf = [];
  const off = d?.p && !d.p.en ? d.p : null;
  s.app = { C: null, era: V.hydrateEra ? d?.e ?? null : null, w: d?.w ?? uid(s, "W"), n: d?.n ?? 1, known: 0, doubt: null, rs: 0, put: null, qt: null, sw: null, rr: null, hid: false };
  if (off) { s.app.put = { ...off }; if (off.era === null) s.app.put.st = "needEra"; else { s.app.put.st = "retry"; } }
}
function getReply(s, g, V) {
  const a = s.app;
  if (g.o === 404) { a.hid = true; if (V.on404 === "delete") { s.dq.push({ k: "del" }); a.put = null; a.qt = null; } else { if (a.put?.en) { s.dq.push({ k: "clr", op: a.put.op }); a.put = null; } if (a.qt?.en) a.qt = null; } return; }
  a.hid = false;
  if (a.era !== null && g.o.era > a.era) { eraReset(s, g.o.era); }
  else if (a.era !== null && g.o.era < a.era) return;
  if (a.era === null) a.era = g.o.era;
  if (a.put?.st === "needEra") { a.put.era = a.era; journal(s, { w: a.put.w, op: a.put.op, q: a.put.q, en: false, base: 0, era: a.era }); a.put.st = "store"; }
  a.known = Math.max(a.known, g.o.own); s.conf.push({ k: "get", seq: g.seq, v: g.o.on, gen: g.o.gen, era: g.o.era });
}
function confirm(s) {
  const c = s.conf.shift(); const a = s.app; const ok = c.era === s.srv.era && c.gen === s.srv.gen && s.srv.v3 && s.srv.act;
  if (!ok) { a.doubt = Math.max(a.doubt ?? 0, a.rs); return; }
  s.srv.gen += 1; a.C = { m: c.v };
  if (c.k === "reply") { a.rr = null; return; }
  if (a.doubt !== null && c.seq > a.doubt) a.doubt = null;
  if (a.sw && c.seq > a.sw.at) a.sw = null;
  if (a.rr && c.seq > a.rr.at) a.rr = null;
}
function resync(s) { const a = s.app; if (s.block && a.hid) return; if (a.put && ["park", "retry"].includes(a.put.st)) send(s); }

// ---------------------------------------------------------------- moves
function* moves(s, V) {
  const a = s.app; const B = s.bud;
  if (s.gone) { for (let i = 0; i < s.net.length; i++) { const t = clone(s); decide(t.srv, t.net.splice(i, 1)[0].b); yield ["PUT reaches server", t]; } return; }
  const go = function (name, f, cost) { const t = clone(s); if (cost) t.bud[cost] -= 1; f(t); return [name, t]; };
  if (a) {
    if (B.out > 0 && !a.out) yield go("sign-out tapped", (t) => { t.wasOut = true; const x = t.app; x.out = 1; t.gets = []; t.conf = []; if (x.qt?.en) x.qt = null; if (x.put?.en) x.put = null; next(t); t.bud.get = 0; }, "out");
    if (a.out && V.signout === "sessionLast") yield go("drain ends, everything erased", (t) => { t.told = unsettledOff(t.app); t.gone = true; t.sess = false; t.app = null; t.disk = null; t.dq = []; t.rep = []; });
    if (a.out === 1 && V.signout === "sessionFirst" && !s.hang) yield go("cleanup marker lands", (t) => { t.app.out = 2; t.mark = t.marked = true; });
    if (a.out === 1 && B.hang > 0) yield go("store hangs", (t) => { t.hang = true; }, "hang");
    if (a.out === 2) yield go("session erased", (t) => { t.app.out = 3; t.sess = false; if (V.marker === "deletedWithSession") t.mark = false; });
    if (a.out === 3) yield go("drain ends, journal erased", (t) => { t.tell = unsettledOff(t.app); t.app.out = 4; t.disk = null; t.dq = []; t.rep = []; t.app.put = t.app.qt = null; });
    if (a.out === 4) yield go("marker deleted, signed-out screen", (t) => { t.mark = false; t.told = t.tell; t.gone = true; t.app = null; });
    if (B.tap > 0 && !a.hid && !a.out) {
      yield go("tap OFF", (t) => tap(t, false, V), "tap");
      if (a.C !== null && shown(s, V).checked !== true) yield go("tap ON", (t) => tap(t, true, V), "tap");
    }
    if (s.dq.length) {
      yield go("disk write lands", (t) => disk(t, true));
      if (B.stor > 0 && s.dq[0].k === "set") yield go("disk write fails", (t) => disk(t, false), "stor");
    }
    if (B.slow > 0 && a.put?.st === "store" && !a.put.en) yield go("disk write times out", (t) => { if (!V.sameOp) t.app.put.op = uid(t, "o"); fresh(t); }, "slow");
    if (a.put?.st === "fly" && B.lose > 0) yield go("network loss or 10 s abort", (t) => { t.app.put.st = "retry"; t.app.put.a = null; t.app.doubt = t.app.rs; }, "lose");
    if (a.put && ["retry", "park"].includes(a.put.st)) { if (B.re > 0 && !(V.retiredBlocks && a.hid) && !(a.out && V.signout === "sessionFirst" && a.out < 3)) yield go("resync or retry", resync, "re"); }
    if (B.get > 0) yield go("GET sent", (t) => { t.app.rs += 1; t.gets.push({ seq: t.app.rs, o: null }); }, "get");
    for (let i = 0; i < s.rep.length; i++) yield go("PUT reply arrives", (t) => reply(t, t.rep.splice(i, 1)[0], V));
    for (let i = 0; i < s.gets.length; i++) if (s.gets[i].o !== null) yield go("GET reply arrives", (t) => getReply(t, t.gets.splice(i, 1)[0], V));
    if (s.conf.length) yield go("confirm settles", confirm);
    if (a.hid && B.list > 0) yield go("friend list read", (t) => { if (V.listDeletes && !inFriendList(t.srv, V)) { t.dq.push({ k: "del" }); t.app.put = null; t.app.qt = null; } }, "list");
    if (B.kill > 0) yield go("app killed", (t) => { if (t.last === false && !t.landed && !t.f.stor) t.f.early = true; t.app = null; t.dq = []; t.rep = []; t.gets = []; t.conf = []; }, "kill");
  } else yield go("app starts", (t) => begin2(t, V));
  for (let i = 0; i < s.net.length; i++) {
    yield go("PUT reaches server", (t) => { const m = t.net.splice(i, 1)[0]; const r = decide(t.srv, m.b); if (t.app) t.rep.push({ ...m, r }); });
    if (B.bad > 0) yield go("proxy answers 400", (t) => { const m = t.net.splice(i, 1)[0]; if (!m.b.en) t.f.bad = true; if (t.app) t.rep.push({ ...m, r: { s: 400 } }); }, "bad");
  }
  for (let i = 0; i < s.gets.length; i++) if (s.gets[i].o === null) yield go("GET reaches server", (t) => { t.gets[i].o = t.srv.v3 && t.srv.act ? { on: t.srv.on, own: t.srv.own, gen: t.srv.gen, era: t.srv.era } : 404; });
  if (B.era > 0) yield go("era change", (t) => barrier(t.srv), "era");
  if (B.off > 0 && s.srv.v3) yield go("v3 switched off", (t) => { t.srv.v3 = false; }, "off");
  if (!s.srv.v3) yield go("v3 switched on", (t) => { t.srv.v3 = true; });
  if (B.susp > 0 && s.srv.act) yield go("friend suspended", (t) => { t.srv.act = false; }, "susp");
  if (!s.srv.act) yield go("friend reinstated", (t) => { t.srv.act = true; });
}

// From any state: everything heals, the app is open and online. Requests the app no longer waits for arrive first, arrive last, or
// never arrive ("drop"). Round 3 had no "drop", so a request that never reached the server could hide a loss.
function settle(state, V, orphansLast) {
  const s = clone(state); if (orphansLast === "drop") s.net = s.net.filter((m) => s.app?.put?.a === m.a && !s.gone); if (!s.gone && !s.app) begin2(s, V); if (s.gone) { for (const m of s.net) decide(s.srv, m.b); return s; } s.srv.v3 = s.srv.act = true; s.app.hid = false; s.app.out = 0;
  const orphan = (m) => m.a !== s.app?.put?.a;
  for (let i = 0; i < 60; i++) {
    if (!s.app) { restart(s, V); continue; }
    if (s.dq.length) { disk(s, true); continue; }
    if (s.rep.length) { reply(s, s.rep.shift(), V); continue; }
    const at = s.net.findIndex((m) => orphan(m) !== (orphansLast === true));
    if (at >= 0) { const m = s.net.splice(at, 1)[0]; s.rep.push({ ...m, r: decide(s.srv, m.b) }); continue; }
    if (s.app.put && ["park", "retry"].includes(s.app.put.st)) { send(s); continue; }
    if (s.app.put?.st === "needEra" || s.app.era === null) { s.app.rs += 1; getReply(s, { seq: s.app.rs, o: { on: s.srv.on, own: s.srv.own, gen: s.srv.gen, era: s.srv.era } }, V); continue; }
    if (s.net.length) { const m = s.net.shift(); s.rep.push({ ...m, r: decide(s.srv, m.b) }); continue; }
    break;
  }
  return s;
}

function explore(name, V, starts, cap = CAP) {
  const ids = new Map(); const from = []; const label = []; const src = []; const dst = []; const queue = []; const bad = new Map(); let capped = false;
  const visit = (t, parent, by) => {
    const k = key(t); let n = ids.get(k);
    if (n === undefined) { if (ids.size >= cap) { capped = true; return; } n = ids.size; ids.set(k, n); from.push(parent); label.push(by); queue.push(t); }
    if (parent >= 0) { src.push(parent); dst.push(n); }
  };
  for (const s of starts) visit(s, -1, s.srv.on ? "[server ON]" : "[server OFF]");
  const trace = (n) => { const out = []; for (let c = n; c >= 0; c = from[c]) out.unshift(label[c]); return out; };
  const flag = (kind, n, extra) => { const e = bad.get(kind) ?? { n: 0, trace: null }; e.n += 1; if (!e.trace) e.trace = [...trace(n), extra]; bad.set(kind, e); };
  for (let i = 0; i < queue.length; i++) {
    const s = queue[i]; queue[i] = null;
    const view = shown(s, V);
    if (view && view.checked === false && !view.checking && s.srv.on) flag(s.f.bad ? "FALSE SETTLED OFF after 400" : s.last === true ? "SETTLED OFF SHOWN, SERVER ON (last tap was ON)" : s.f.early ? "FALSE SETTLED OFF after a kill before the first disk write landed" : "FALSE SETTLED OFF", i, "server ON, shown OFF, not checking");
    if (s.last === false) for (const last of ["drop", false, true]) if (settle(s, V, last).srv.on) {
      const healed = settle(s, V, last); const why = healed.silent && !s.f.early && !s.f.stor ? "loss case 1 by a kill during sign-out: USER NOT TOLD" : (s.gone && s.told) || (s.app?.out === 4 && s.tell) ? "listed loss 1 (sign-out, the user is told)" : s.gone && !s.f.early ? "LOST AT SIGN-OUT, USER NOT TOLD" : s.f.early ? "listed loss 3 (killed before the first disk write landed)" : s.f.stor ? "listed loss 4 (storage failure, then kill)" : s.f.bad ? "listed loss 6 (400)" : "LOST, NOT LISTED";
      flag(why, i, "after everything heals: server ON"); break;
    }
    if (s.orphan) flag("JOURNAL LEFT ON THE PHONE after sign-out", i, "no marker and no session: nothing erases it");
    if (s.app && s.wasOut && !s.app.out) flag(s.marked ? "SIGNED-OUT SESSION CAME BACK after the marker landed" : "signed-out session came back (killed before the marker landed, or no marker yet)", i, "signed in again");
    if (s.app?.out && s.hang && s.app.put && ["retry", "store"].includes(s.app.put.st)) flag("STORE HANGS: the drain never starts, the OFF is not sent", i, "waiting for the marker");
    if (V.retiredBlocks && s.app?.out === 3 && s.app.hid && s.app.put?.st === "park" && s.srv.v3 && s.srv.act) flag("DRAIN CANNOT SEND: retired blocks the parked OFF although the server is back", i, "no read may clear retired");
    for (const [by, t] of moves(s, V)) visit(t, i, by);
  }
  // number of complete orders = paths from a start to a state without a next step (the graph has no cycle)
  const size = ids.size; const indeg = new Int32Array(size); const out = new Int32Array(size); const head = new Int32Array(size).fill(-1); const link = new Int32Array(src.length);
  for (let e = 0; e < src.length; e++) { indeg[dst[e]] += 1; out[src[e]] += 1; link[e] = head[src[e]]; head[src[e]] = e; }
  const ways = new Float64Array(size); for (let n = 0; n < size; n++) if (from[n] < 0) ways[n] = 1;
  const ready = []; for (let n = 0; n < size; n++) if (indeg[n] === 0) ready.push(n);
  let done = 0; let orders = 0;
  while (ready.length) { const n = ready.pop(); done += 1; if (out[n] === 0) orders += ways[n]; for (let e = head[n]; e >= 0; e = link[e]) { ways[dst[e]] += ways[n]; if (--indeg[dst[e]] === 0) ready.push(dst[e]); } }
  console.log(`\n${name}\n  ${size} states, ${src.length} steps, ${done === size ? orders.toPrecision(3) + " complete orders" : "cycle: orders not counted"}${capped ? ", CAPPED (not exhaustive)" : ", exhaustive"}, ${Math.round(performance.now() / 1000)} s`);
  if (!bad.size) console.log("  no violation");
  for (const [kind, e] of bad) console.log(`  ${kind}: ${e.n} states\n    shortest: ${e.trace.join(" > ")}`);
}
const b = (o) => ({ tap: 0, stor: 0, slow: 0, lose: 0, get: 0, kill: 0, list: 0, bad: 0, era: 0, off: 0, susp: 0, out: 0, hang: 0, re: 3, ...o });
const CAP = 700_000;
const both = (o) => [start(true, b(o)), start(false, b(o))];

const F = { tap: 1, off: 1, list: 1, kill: 1, get: 1 }; const G = { tap: 1, susp: 1, list: 1, kill: 1, get: 1 }; const S = { tap: 2, out: 1, lose: 1, kill: 1 };
const RUNS = {
  // controls
  c1: () => explore("control 2121 (a reply always clears the disk)", { ...DOC, clear: "always", offAborts: false }, both({ tap: 2, kill: 1 })),
  c2: () => explore("control 2122 (old checking formula)", { ...DOC, checking: "old" }, both({ tap: 2 })),
  c3: () => explore("control 2123 (text at a517eaff, suspended friend)", R3, both(G)),
  c5: () => explore("control 2123 (text at a517eaff, beyond 200)", { ...R3, beyond200: true }, both(F)),
  r3a: () => explore("text at a517eaff, A again with lost requests", R3, both({ tap: 3, lose: 1, kill: 1 })),
  r3c: () => explore("text at a517eaff, C again with lost requests", R3, both({ tap: 2, era: 1, kill: 1, get: 1 })),
  r3e: () => explore("text at a517eaff, E again with lost requests", R3, both({ tap: 2, stor: 1, slow: 1, kill: 1, lose: 1 })),
  c6: () => explore("control 2145 (text at a517eaff, sign-out)", R3, both({ tap: 1, out: 1, lose: 1, kill: 1 })),
  // the document at 0ff1b390
  a: () => explore("A 3 taps, one loss, one kill", DOC, both({ tap: 3, lose: 1, kill: 1 })),
  b: () => explore("B 2 taps, one loss, 2 reads with confirms", DOC, both({ tap: 2, lose: 1, get: 2 })),
  c: () => explore("C 2 taps, era change, kill, 1 read", DOC, both({ tap: 2, era: 1, kill: 1, get: 1 })),
  d: () => explore("D first open (no value, no era), 2 taps, 2 reads, kill", DOC, [start(true, b({ tap: 2, get: 2, kill: 1 }), false)]),
  e: () => explore("E storage fails and is slow, 2 taps, kill, one loss", DOC, both({ tap: 2, stor: 1, slow: 1, kill: 1, lose: 1 })),
  f: () => explore("F v3 off and on, friend list, kill, 1 read", DOC, both(F)),
  f2: () => explore("F2 as F, friendship beyond the first 200", { ...DOC, beyond200: true }, both(F)),
  f3: () => explore("F3 v3 off and on, 2 taps, 1 read, no kill", { ...DOC, beyond200: true }, both({ tap: 2, off: 1, list: 1, get: 1 })),
  g: () => explore("G friend suspended and reinstated, friend list, kill, 1 read", DOC, both(G)),
  h: () => explore("H one 400, 2 taps, 1 read", DOC, both({ tap: 2, bad: 1, get: 1 })),
  s: () => explore("S sign-out step by step, 2 taps, one loss, kill at any step", DOC, both(S)),
  // other readings of the new lines
  s2: () => explore("S' marker deleted together with the session, as applyCleanup does today", { ...DOC, marker: "deletedWithSession" }, both({ tap: 1, out: 1, lose: 1, kill: 1 })),
  s4: () => explore("S4 retired also blocks a parked OFF (line 127), v3 off and on, sign-out", { ...DOC, retiredBlocks: true }, both({ tap: 1, out: 1, off: 1 })),
  s3: () => explore("S'' the store hangs at sign-out", DOC, both({ tap: 1, out: 1, lose: 1, hang: 1 })),
};
for (const name of process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(RUNS)) RUNS[name]();
