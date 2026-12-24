/** My own stand-in for adb, database, disk and time around the real recordCall. Time moves only when told. */
import { recordCall, type RecordDeps } from "../../projects/yaarian/scripts/phone-recorder.js";

export const EPOCH = 1_766_500_000_000;
const SERIALS = ["SER1", "SER2"];
const UID = 10_234;

export function virtualTime() {
  let now = 0;
  let waiting: Array<{ at: number; go: () => void }> = [];
  const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((done) => {
    if (signal?.aborted) return done();
    const entry = { at: now + ms, go: () => { signal?.removeEventListener("abort", cut); done(); } };
    const cut = () => { waiting = waiting.filter((other) => other !== entry); done(); };
    signal?.addEventListener("abort", cut, { once: true });
    waiting.push(entry);
  });
  const advance = async (to: number, until: () => boolean = () => false) => {
    while (!until()) {
      await new Promise((done) => setImmediate(done));
      const next = waiting.toSorted((a, b) => a.at - b.at)[0];
      if (!next || next.at > to) break;
      waiting = waiting.filter((other) => other !== next);
      now = Math.max(now, next.at);
      next.go();
    }
    if (!until()) now = Math.max(now, to);
  };
  return { now: () => now, sleep, advance };
}

export interface Written { at: number; line: Record<string, unknown> }
export interface PhoneWorld {
  ahead: (at: number) => number;
  log: Written[];
  /** What `dumpsys audio` says at a moment. */
  sound: (at: number) => { recording: boolean; mode: string; device: string };
  /** How an adb command goes: undefined = usual, a number = takes this long (5000 and more: ended at its limit), "no" = refused. */
  adb: (words: string, at: number) => number | "no" | undefined;
  /** The reader: "ends" at once, "deaf" stays but brings nothing, or usual. */
  reader: (at: number) => "ends" | "deaf" | "usual";
  api: string;
}

export const dumpText = ({ recording, mode, device }: { recording: boolean; mode: string; device: string }) => [
  `- Actual mode = ${mode}`,
  `  Active communication device: AudioDeviceAttributes: role:output type:${device} addr:`,
  "RecordActivityMonitor dump time: 1:00:00", ...(recording ? ["riid 7; active? true",
    "  session:9 -- source client=VOICE, dev=x -- uid:1 -- patch:2 -- pack:com.anonymous.yaarian -- f -- silenced:false -- e"] : []), "", "", "",
].join("\n");

export function rig(over: Partial<PhoneWorld>[] = [{}, {}]) {
  const v = virtualTime();
  const phones: PhoneWorld[] = over.map((o) => ({
    ahead: () => 0, log: [], sound: () => ({ recording: true, mode: "MODE_IN_COMMUNICATION", device: "earpiece" }),
    adb: () => undefined, reader: () => "usual", api: "34", ...o,
  }));
  const run = {
    calls: [] as Array<{ at: number; words: string; limitMs: number }>, writes: [] as string[], said: [] as Array<[number, string]>, follows: 0, most: 0, open: 0,
    calling: (() => []) as (at: number) => Array<Record<string, unknown>>, blocks: (() => 0) as (at: number) => number,
    db: { open: 0, openTakes: 5, queryTakes: 5, endTakes: 5 },
  };
  const execAdb = async (_adb: string, args: string[], limitMs = 60_000) => {
    const i = SERIALS.indexOf(args[1]!);
    const phone = phones[i]!;
    const words = args.slice(2).join(" ");
    run.calls.push({ at: v.now(), words, limitMs });
    run.open += 1;
    try {
      const how = phone.adb(words, v.now());
      if (how === "no") return (await v.sleep(20), { ok: false, stdout: "", stderr: "x", code: 1 });
      if (how !== undefined && how >= limitMs) return (await v.sleep(limitMs), { ok: false, stdout: "", stderr: "", code: 1, timedOut: true });
      const takes = how ?? (words.includes("dumpsys") ? 300 : 40);
      await v.sleep(takes / 2);
      let stdout = "device\n";
      if (words.includes("date")) stdout = `${((EPOCH + v.now() + phone.ahead(v.now())) / 1000).toFixed(9)}\n`;
      if (words.includes("pm list")) stdout = `package:com.anonymous.yaarian uid:${UID}\n`;
      if (words === "reverse --list") stdout = [[3000, 4000], [8081, 8081], [17880, 17880], [17881, 17881]].map(([a, b]) => `usb tcp:${a} tcp:${b}`).join("\n");
      if (words.includes("dumpsys")) stdout = dumpText(phone.sound(v.now()));
      await v.sleep(takes / 2);
      return { ok: true, stdout, stderr: "", code: 0 };
    } finally { run.open -= 1; }
  };
  const deps: RecordDeps = {
    now: v.now, wallMs: () => EPOCH + v.now(), sleep: v.sleep, commit: () => "abc1234", dir: "/records",
    write: (_path, text) => void run.writes.push(text),
    follow: (_adb, args, onLine) => {
      const i = SERIALS.indexOf(args[1]!);
      const phone = phones[i]!;
      const since = Number(args[args.indexOf("-T") + 1]) * 1000;
      if (phone.reader(v.now()) === "ends") return { done: Promise.resolve(), stop: () => {} };
      run.follows += 1;
      run.most = Math.max(run.most, run.follows);
      const stop = new AbortController();
      const sent = new Set<Written>();
      const done = (async () => {
        while (!stop.signal.aborted && phone.reader(v.now()) !== "ends") {
          for (const w of phone.log) {
            const stamp = EPOCH + w.at + phone.ahead(w.at);
            if (sent.has(w) || w.at > v.now() || stamp < since || phone.reader(v.now()) === "deaf") continue;
            sent.add(w);
            onLine(`      ${(stamp / 1000).toFixed(6)} ${UID}  1234  1250 I ReactNativeJS: YHARNESS1 ${JSON.stringify(w.line)}`);
          }
          await v.sleep(50, stop.signal);
        }
        run.follows -= 1;
      })();
      return { done, stop: () => stop.abort() };
    },
    openDatabase: async () => {
      await v.sleep(run.db.openTakes);
      run.db.open += 1;
      return {
        query: async (sql) => (await v.sleep(run.db.queryTakes), sql.includes("blocks") ? [{ n: run.blocks(v.now()) }] : run.calling(v.now())),
        end: async () => { await v.sleep(run.db.endTakes); run.db.open -= 1; },
      };
    },
  };
  const stop = new AbortController();
  const context = {
    proof: "b" as const, adb: "adb", execAdb, backendBase: new URL("http://127.0.0.1:4000"), signal: stop.signal, database: "yaarian_e2e_1" as string | undefined,
    launched: new Map(SERIALS.map((s) => [s, -500])),
    phones: phones.map((p, i) => ({ index: (i + 1) as 1 | 2, serial: SERIALS[i]!, androidVersion: "14", apiLevel: p.api, abi: "x" })),
    say: (line: string) => void run.said.push([v.now(), line]),
  };
  /** Records until `ms`, presses Ctrl-C, and gives the record and how long the way back took. */
  const record = async (ms: number) => {
    let back = false;
    const done = recordCall(context, deps).then(() => { back = true; });
    await v.advance(ms);
    const pressed = v.now();
    const before = run.calls.length;
    stop.abort();
    await v.advance(ms + 60_000, () => back);
    if (!back) return { record: null, took: Infinity, after: run.calls.slice(before) };
    await done;
    return { record: JSON.parse(run.writes.at(-1)!), took: v.now() - pressed, after: run.calls.slice(before) };
  };
  return { v, phones, run, deps, context, stop, record };
}
