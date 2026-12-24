import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { recordCall, type RecordDeps } from "../../projects/yaarian/scripts/phone-recorder.js";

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
        query: async (sql) => (await v.sleep(5), sql.includes("blocks") ? [{ n: v.now() < 90_000 ? 0 : 1 }] : calls()),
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

it("1604 foreign noise and replay should not count or announce recovery",async()=>{
 const r=rig([{log:[ready(1500,1),{at:5000,msg:'ordinary text',uid:10999}],out:[[3000,4000]]}])
 const p=(await r.record(8000)).phones[0]
 console.log(p.log,p.lines.length,r.run.said.filter(s=>s.includes('read again')))
 assert.equal(p.log.readers[1].lines,0)
 assert.ok(!r.run.said.some(s=>s.startsWith('Phone 1: its log is read again')))
})
it("1605 Ctrl-C in flight during calls query",async()=>{
 const r=rig([{}])
 const late=[]
 r.deps.openDatabase=async()=>({
   query:async sql=>{
     if(r.stop.signal.aborted) late.push(sql)
     await r.v.sleep(100)
     return sql.includes('blocks')?[{n:0}]:[]
   },end:async()=>{}
 })
 await r.record(50)
 console.log(late)
 assert.deepEqual(late,[])
})
it("1606 Block commits between calls and blocks queries",async()=>{
 const r=rig([{}])
 const at=2050
 r.deps.openDatabase=async()=>({
   query:async sql=>{
     const blocked=r.v.now()>=at
     await r.v.sleep(20)
     return sql.includes('blocks')?[{n:+blocked}]:[{state:blocked?'ended':'accepted'}]
   },end:async()=>{}
 })
 const s=(await r.record(6000)).server
 console.log(JSON.stringify(s))
 assert.ok(!s.changes.some(c=>c.blockStands && c.calls[0].state==='accepted'))
})
it("1607 reports an offline phone with get-state exit zero",async()=>{
 const r=rig([{}])
 const exec=r.context.execAdb
 r.context.execAdb=async(cmd,args,ms)=>args.includes('get-state')?{ok:true,code:0,stdout:'offline\n',stderr:''}:exec(cmd,args,ms)
 r.deps.follow=()=>({done:new Promise(done=>r.stop.signal.addEventListener('abort',done)),stop:()=>{}})
 const p=(await r.record(25000)).phones[0]
 console.log(p.log,r.run.said)
 assert.equal(p.log.readers.length,0)
})
it("1602 suspend inside a dump after End",async()=>{
 const r=rig([{log:[{at:9900,msg:'YHARNESS1 {"v":1,"n":1,"t":10300,"k":"tap","b":"end","c":1}'}]}])
 const elapsed=()=>r.v.now()+(r.v.now()<12100?0:30000)
 r.deps.wallMs=()=>EPOCH+elapsed()
 const exec=r.context.execAdb
 r.context.execAdb=async(cmd,args,ms)=>{
   r.phones[0].ahead=elapsed()-r.v.now()
   const res=await exec(cmd,args,ms)
   if(args.includes('dumpsys') && elapsed()>42000) res.stdout='- Actual mode = MODE_NORMAL\nRecordActivityMonitor dump time: now\n\nnext\n'
   return res
 }
 const result=await r.record(31000)
 const p=result.phones[0]
 const off=p.dumps.find(d=>d.recording==='no')
 console.log({lasted:result.lasted,tap:p.lines[0].at,off})
 assert.ok(!off || off.to>=42 || off.failed)
})
it("1611 the reconnect cursor rounds past the last unseen line",async()=>{
 const r=rig([{log:[{...ready(1999,1),at:1999.65},{...ready(1999,2),at:1999.85}]}])
 const follow=r.deps.follow
 let first=true
 r.deps.follow=(adb,args,cb)=>{
   if(!first)return follow(adb,args,cb)
   first=false
   return {done:r.v.sleep(1100).then(()=>cb('1766500001.999650 10234 123 456 I ReactNativeJS: '+ready(1999,1).msg)),stop:()=>{}}
 }
 const p=(await r.record(6000)).phones[0]
 console.log(r.run.since,p.lines.map(l=>l.line.n))
 assert.equal(p.lines.length,2)
})
