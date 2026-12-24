import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { recordCall, type RecordDeps } from "../../projects/yaarian/scripts/phone-recorder.ts";

const EPOCH = 1_766_500_000_000;
const SERIALS = ["SERIAL-ONE", "SERIAL-TWO"];
const UID = 10_234;

/** Time that only moves when the test moves it. */
function virtualTime() {
  let now = 0;
  let waiting: Array<{ at: number; go: () => void }> = [];
  const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((done) => {
    if (signal?.aborted) return done();
    const entry = { at: now + ms, go: () => { signal?.removeEventListener("abort", cut); done(); } };
    const cut = () => { waiting = waiting.filter((other) => other !== entry); done(); };
    signal?.addEventListener("abort", cut, { once: true });
    waiting.push(entry);
  });
  const advance = async (to: number) => {
    for (;;) {
      await new Promise((done) => setImmediate(done));
      const next = waiting.toSorted((a, b) => a.at - b.at)[0];
      if (!next || next.at > to) break;
      waiting = waiting.filter((other) => other !== next);
      now = next.at;
      next.go();
    }
    now = to;
  };
  return { now: () => now, sleep, advance };
}

/** A line the app writes at `at` ms. */
interface Written { at: number; msg: string; uid?: number }
interface Phone { ahead: number; log: Written[]; out: Array<[number, number]>; speaker: boolean; api: string; dumpTakes: (at: number) => number }

const ready = (at: number, n: number): Written => ({ at, msg: `YHARNESS1 ${JSON.stringify({ v: 1, n, t: at + 400, k: "phase", p: "ready", c: null, why: null })}` });
const usual = () => [ready(1_000, 1), ready(30_000, 2), ready(60_000, 3)];

const dumpText = (speaker: boolean) => [
  "- Actual mode = MODE_IN_COMMUNICATION", "Devices of Alice Example, +49 151 2345678",
  `  Active communication device: AudioDeviceAttributes: role:output type:${speaker ? "speaker" : "earpiece"} addr:`,
  "RecordActivityMonitor dump time: 1:00:00", "riid 7; active? true",
  "  session:9 -- source client=VOICE, dev=x -- uid:1 -- patch:2 -- pack:com.anonymous.yaarian -- f -- silenced:false -- e", "", "",
].join("\n");

/** A stand-in for adb, the database, the disk and the clock. */
function rig(over: Partial<Phone>[] = [{}, {}]) {
  const v = virtualTime();
  const phones: Phone[] = over.map((o) => ({ ahead: 0, log: [], out: [], speaker: false, api: "34", dumpTakes: () => 300, ...o }));
  const run = {
    dateTakes: (() => 40) as (phone: number, at: number) => number,
    calls: [] as Array<{ at: number; words: string; phone: number; limitMs: number | undefined }>, writes: [] as string[], said: [] as string[], follows: 0, open: 0,
    since: [] as string[], mappingsGone: new Set<number>(), busy: new Set<number>(), uid: true,
    disk: (() => null) as (at: number) => string | null,
    onCall: (() => {}) as (words: string) => void,
    argv: [] as string[][], deaf: new Set<number>(), portsTake: 0, closes: true, broken: false,
  };
  const gone = (i: number) => phones[i]!.out.some(([from, to]) => v.now() >= from && v.now() < to);
  const ok = (stdout: string) => ({ ok: true, stdout, stderr: "", code: 0 });
  const no = { ok: false, stdout: "", stderr: "adb: device 'SERIAL' not found", code: 1 };
  const execAdb = async (_adb: string, args: string[], limitMs?: number) => {
    const i = SERIALS.indexOf(args[1]!);
    const phone = phones[i]!;
    const words = args.slice(2).join(" ");
    run.calls.push({ at: v.now(), words, phone: i, limitMs });
    run.onCall(words);
    run.open += 1;
    try {
      if (gone(i)) return (await v.sleep(20), no);
      if (words === "shell date +%s.%N") {
        const takes = run.dateTakes(i, v.now());
        if (takes > (limitMs ?? Infinity)) return (await v.sleep(limitMs!), { ...no, stderr: "", timedOut: true });
        await v.sleep(takes / 2);
        const stamp = ((EPOCH + v.now() + phone.ahead) / 1000).toFixed(9);
        await v.sleep(takes / 2);
        return ok(`${stamp}\n`);
      }
      if (words === "get-state") return ok("device\n");
      if (words.startsWith("shell pm list packages -U")) {
        run.argv.push(args);
        return ok(run.uid ? `package:com.anonymous.yaarian uid:${UID}\n` : "");
      }
      if (words === "reverse --list") {
        if (run.portsTake) await v.sleep(run.portsTake);
        return ok(run.mappingsGone.has(i) ? "" : [[3000, 4000], [8081, 8081], [17880, 17880], [17881, 17881]].map(([a, b]) => `usb tcp:${a} tcp:${b}`).join("\n"));
      }
      assert.equal(words, "shell dumpsys audio");
      assert.equal(run.busy.has(i), false, "a second dump of a phone while one is out");
      run.busy.add(i);
      const takes = phone.dumpTakes(v.now());
      await v.sleep(Math.min(takes, 5_000));
      run.busy.delete(i);
      return takes >= 5_000 ? { ...no, stderr: "", timedOut: true } : ok(dumpText(phone.speaker));
    } finally {
      run.open -= 1;
    }
  };
  const calls = () => (v.now() < 20_000 ? [] : [{ state: v.now() < 60_000 ? "accepted" : "ended", created_at: new Date(EPOCH + 20_000), accepted_at: new Date(EPOCH + 22_000) }]);
  const deps: RecordDeps = {
    now: v.now,
    wallMs: () => EPOCH + v.now(),
    sleep: v.sleep,
    commit: () => "abc1234",
    dir: "/records",
    write: (_path, text) => {
      const code = run.disk(v.now());
      if (code) throw Object.assign(new Error(`${code} /home/somebody`), { code });
      run.writes.push(text);
    },
    follow: (_adb, args, onLine) => {
      const i = SERIALS.indexOf(args[1]!);
      const phone = phones[i]!;
      const since = args[args.indexOf("-T") + 1]!;
      run.argv.push(args);
      run.since.push(`${i} ${since}`);
      if (run.broken) throw new Error("no such program");
      // A reader that ends at once, every time.
      if (run.deaf.has(i)) return { done: Promise.resolve(), stop: () => {} };
      run.follows += 1;
      const stop = new AbortController();
      const sent = new Set<Written>();
      const done = (async () => {
        onLine("--------- beginning of main");
        while (!stop.signal.aborted && !gone(i)) {
          for (const line of phone.log) {
            const stamp = EPOCH + line.at + phone.ahead;
            if (sent.has(line) || line.at > v.now() || stamp < Number(since) * 1000) continue;
            sent.add(line);
            onLine(`      ${(stamp / 1000).toFixed(6)} ${line.uid ?? UID}  1234  1250 I ReactNativeJS: ${line.msg}`);
          }
          await v.sleep(100, stop.signal);
        }
        run.follows -= 1;
      })();
      return { done, stop: () => stop.abort() };
    },
    openDatabase: async (database) => {
      assert.equal(database, "yaarian_e2e_1");
      return {
        query: async () => {
          await v.sleep(5);
          const rows = calls();
          // As the database answers a LEFT JOIN: without a call, one row with no state.
          return (rows.length ? rows : [{ state: null }]).map((row) => ({ blocks: v.now() < 90_000 ? 0 : 1, ...row }));
        },
        end: () => (run.closes ? Promise.resolve() : new Promise<void>(() => {})),
      };
    },
  };
  const stop = new AbortController();
  const context = {
    proof: "b" as const, adb: "adb", execAdb, backendBase: new URL("http://127.0.0.1:4000"), signal: stop.signal,
    database: "yaarian_e2e_1" as string | undefined,
    launched: new Map(SERIALS.map((serial) => [serial, -500])),
    phones: phones.map((phone, i) => ({ index: (i + 1) as 1 | 2, serial: SERIALS[i]!, androidVersion: phone.api === "34" ? "14" : "11", apiLevel: phone.api, abi: "arm64-v8a" })),
    say: (line: string) => void run.said.push(line),
  };
  /** Records until `ms`, then presses Ctrl-C. */
  const record = async (ms = 100_000) => {
    let back = false;
    const done = recordCall(context, deps).then(() => { back = true; });
    await v.advance(ms);
    stop.abort();
    await v.advance(ms + 20_000);
    assert.equal(back, true, "the recording did not return after Ctrl-C");
    await done;
    return JSON.parse(run.writes.at(-1) ?? "null");
  };
  return { v, phones, run, deps, context, stop, record };
}


import {writeFileSync} from 'node:fs'
import {showRecord} from '../../projects/yaarian/scripts/phone-show.ts'
for(const by of [-200,200,-1000,1000,-3000,3000]){
 for(const wide of [true,false]){
  const r=rig([{log:[ready(1000,1),ready(10400,2),ready(30000,3)]}])
  r.run.dateTakes=(i,t)=>wide&&t>=20320&&t<30320?Math.min(4900,Math.abs(by)*2+100):40
  Object.defineProperty(r.phones[0],'ahead',{get:()=>r.v.now()>=10330?by:0})
  const rec=await r.record(50000)
  console.log({by,wide,disturbed:rec.disturbed,truth:10.4,at:rec.phones[0].lines[1]?.at})
  if(by===-200&&wide){
   console.log(JSON.stringify(rec.phones[0].clock),showRecord(JSON.stringify(rec))[0])
   writeFileSync(new URL('clock.json',import.meta.url),JSON.stringify(rec))
  }
 }
}
const r=rig([{}])
const exec=r.context.execAdb
r.context.execAdb=async(...args)=>{
 const sent=r.v.now()
 const res=await exec(...args)
 if(args[1].includes('date')&&sent>=10200)res.stdout=String(Number(res.stdout)+1)
 return res
}
console.log('clock stepped at 10.210 during date requested at 10.200 and sampled at 10.220:',(await r.record(15000)).disturbed)
