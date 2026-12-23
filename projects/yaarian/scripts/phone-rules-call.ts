/** Rules 0 to 3 of the harness design, section 4: the record, and the long call while people talk. */
import {
  atLeast, callOf, eachPhone, fail, firstTap, join, pass, talkEnd, unknown,
  type Call, type Evidence, type Fact, type Of, type PhoneEvidence, type RuleResult, type Span,
} from "./phone-fact.js";

const PHONE_MS = 298_000;
const LONGEST_MS = 300_000;
const MAX_LOST_LINES = 3;
const KNOWN_NEEDED = 48;
/** A late timer brings two readings close together; only a burst would be counted twice. */
const APART_MS = 1_000;
const WINDOW_MS = 15_000;
/** The phone's timer is a little late now and then; this much is forgiven for PASS only. */
const SLACK_MS = 500;
const MINUTE_MS = 60_000;
const BY_TAP = ["local", "remote"];

const AGAIN = "keep the phone awake, plugged in and on the call screen";

function record({ stream, calls }: PhoneEvidence): Fact[] {
  const start = "start the app once and leave it running to the end";
  const facts: Fact[] = [];
  if (stream.restarted) facts.push(unknown("the app was started anew", start));
  if (stream.disordered) facts.push(unknown("the lines of the phone came out of order", start));
  for (const c of [calls.main, calls.block]) {
    const places = callOf(stream, c).all.map(({ place }) => place);
    if (places.length === 0) continue;
    const [first, last] = [places[0]!, places.at(-1)!];
    const lost = stream.gaps.filter((g) => g.before >= first && g.before <= last + 1).reduce((sum, g) => sum + g.missing, 0);
    if (lost > MAX_LOST_LINES) facts.push(unknown(`${lost} lines of call ${c} were lost`, "check the cable and run again"));
    const stopped = stream.lines.slice(first, last).some(({ line }) => line.k === "phase" && line.p === "stopped");
    if (stopped) facts.push(unknown(`the screen stopped during call ${c}`, "run again, and report it if it repeats"));
  }
  const main = callOf(stream, calls.main);
  const block = callOf(stream, calls.block);
  const inOrder = calls.main < calls.block && main.ended && block.connected && block.connected.place > main.ended.place;
  if (!inOrder) facts.push(unknown("there are not two calls, one after the other", "make the long call, End it, then call again and Block"));
  return facts.length > 0 ? facts : [pass(`the record is whole, ${stream.invalid} invalid lines`)];
}

function sameRecordTwice({ phones: [one, two] }: Evidence): Fact[] {
  const text = (phone: PhoneEvidence) => JSON.stringify(phone.stream.lines.map(({ line }) => line));
  return one && two && text(one) === text(two) ? [unknown("both phones have the very same record", "connect two different phones")] : [];
}

/** Each phone's time connected until the first End tap. */
function lasted(evidence: Evidence): Fact[] {
  const tap = firstTap(evidence, "main", "end");
  const times: Span[] = [];
  const facts = eachPhone(evidence, (phone) => {
    const call = callOf(phone.stream, phone.calls.main);
    const { phases, connected, ended } = call;
    const connects = phases.filter(({ line }) => line.p === "connected" || line.p === "connecting");
    if (connected && connects.some(({ place }) => place > connected.place)) return [fail("the call was connected a second time")];
    if (phases.some(({ line }) => line.why === "lost")) return [fail("the connection was lost")];
    const end = talkEnd(call, tap, call.liveTap("end"));
    if (!connected || !ended || !end) return [unknown("the start or the end of the call is missing", AGAIN)];
    if (phases.some(({ line }, i) => i > 0 && line.p === phases[i - 1]!.line.p)) return [unknown("the lines of the call are out of order", AGAIN)];
    const time = { from: end.from - connected.line.t, to: end.to - connected.line.t };
    times.push(time);
    const says = `connected for ${Math.floor(time.from / 1000)} s of 300`;
    if (!BY_TAP.includes(ended.line.why!)) return [fail(`the call ended as "${ended.line.why}", ${says}`)];
    const enough = atLeast(time, PHONE_MS);
    if (enough === "PASS") return [pass(says)];
    if (tap) return [unknown(`End was tapped early or the time is not clear, ${says}`, "wait until both phones show 5:10 before you tap End")];
    return [fail(`${says}, and nobody tapped End`)];
  });
  const longest = times.length === 2 && times.some((time) => atLeast(time, LONGEST_MS) === "PASS");
  return longest ? facts : [...facts, unknown("neither phone was surely connected for 300 s", "wait until both phones show 5:10")];
}

type Reading = Of<"reading">["line"];

function transport(readings: Reading[], end: number, way: "up" | "down"): Fact {
  const known = readings.filter((r) => r[way] !== null);
  const other = known.filter((r) => r[way]!.proto !== "tcp" || r[way]!.port !== 17_881);
  if (other.length > 0) return fail(`${other.length} readings ${way} were not tcp port 17881`);
  let count = 0;
  let last = -Infinity;
  for (const r of known) {
    if (r.t > end || r.t - last < APART_MS) continue;
    count += 1;
    last = r.t;
  }
  if (count < KNOWN_NEEDED) return unknown(`${count} of 60 readings ${way} are known, ${KNOWN_NEEDED} are needed`, AGAIN);
  return pass(`${count} readings ${way}, all tcp 17881`);
}

/** Every 15 s from `start` to the end of the talking must hold two different counts. */
function growth(readings: Reading[], field: "bytesUp" | "bytesDown", start: number, end: Span): Fact {
  const what = field === "bytesUp" ? "sent bytes" : "received bytes";
  const known = readings.filter((r) => r.t <= end.from && r[field] !== null);
  const rises: Array<{ a: number; b: number }> = [];
  let fell = false;
  let same = known[0];
  for (let i = 1; i < known.length; i++) {
    const [a, b] = [known[i - 1]!, known[i]!];
    fell ||= b[field]! < a[field]!;
    if (b[field]! > a[field]!) rises.push({ a: a.t, b: b.t });
    if (b[field] !== a[field]) same = b;
    else if (b.t - same!.t >= WINDOW_MS) return fail(`the ${what} did not grow from second ${same!.s} to ${b.s}`);
  }
  const within = (ms: number) => ms <= WINDOW_MS + SLACK_MS;
  const covered = !fell && rises.length > 0 && within(rises[0]!.b - start) && within(end.to - rises.at(-1)!.a)
    && rises.every((rise, i) => i === 0 || within(rise.b - rises[i - 1]!.a));
  if (covered) return pass(`the ${what} grew in every 15 s, by ${known.length} readings`);
  return unknown(fell ? `the count of ${what} fell` : `the ${what} are not known for every 15 s`, AGAIN);
}

/** The person's "I hear" and the energy of the received sound, which bytes of silence do not raise. */
function hearing(call: Call, start: number, end: Span): Fact[] {
  const known = call.readings.map(({ line }) => line).filter((r) => r.energy !== null);
  const before = (t: number) => known.filter((r) => r.t <= t).at(-1);
  const judged = (t: number) => known.find((r) => r.t >= t) ?? before(t);
  const good = call.taps("hear").map(({ line }) => line.t).filter((t) => {
    if (t < start || t > end.to) return false;
    const next = known.find((r) => r.t >= t);
    if (next) return next.energy! > 0;
    return (before(t)?.energy ?? 0) > (before(t - MINUTE_MS)?.energy ?? 0);
  });
  const early = good.some((t) => t <= start + MINUTE_MS);
  const late = good.filter((t) => t >= end.to - MINUTE_MS && t > start + MINUTE_MS).at(-1);
  const taps = early && late !== undefined
    ? pass('a good "I hear" tap in the first and in the last minute')
    : unknown('an "I hear" tap with sound is missing in the first or the last minute', 'tap "I hear the other side" while the other side speaks, in the first and in the last minute');

  const down = call.readings.map(({ line }) => line).filter((r) => r.t <= end.from && r.bytesDown !== null);
  const heard = known.filter((r) => r.t <= end.from);
  const fell = known.some((r, k) => k > 0 && r.energy! < known[k - 1]!.energy!);
  // No growth at all from the first reading of the call to its end, while bytes arrived.
  const first = call.readings[0]?.line.energy ?? null;
  const last = heard.at(-1);
  const silent = first !== null && last?.energy === first && last.t >= end.to - 10_000 && (down.at(-1)?.bytesDown ?? 0) > (down[0]?.bytesDown ?? 0);
  if (!fell && silent) return [taps, fail("sound data arrived, but silence")];
  const grew = late !== undefined && judged(late)!.energy! > (before(late - MINUTE_MS) ?? known[0]!).energy!;
  return [taps, !fell && grew ? pass("sound was received") : unknown("the received sound is not known to have grown in the last minute", AGAIN)];
}

function microphone(readings: Reading[]): Fact {
  if (readings.some((r) => r.mic === false)) return fail("the app said its microphone was off during a call");
  if (readings.length === 0 || readings.some((r) => r.mic === null)) return unknown("the app did not always know its microphone", AGAIN);
  return pass(`the microphone was on in ${readings.length} readings`);
}

function sound(evidence: Evidence): Fact[] {
  const tap = firstTap(evidence, "main", "end");
  const block = firstTap(evidence, "block", "block");
  return eachPhone(evidence, (phone) => {
    const call = callOf(phone.stream, phone.calls.main);
    const end = talkEnd(call, tap, call.liveTap("end"));
    // The second call counts for the microphone too.
    const second = callOf(phone.stream, phone.calls.block);
    const stop = talkEnd(second, block, second.liveTap("block"));
    const talking = (of: Call, to: Span | undefined) => (to ? of.readings.map(({ line }) => line).filter((r) => r.t <= to.from) : []);
    const mic = microphone([...talking(call, end), ...talking(second, stop)]);
    if (!call.connected || !end) return [unknown("the time of the call is not known", AGAIN), mic];
    const start = call.connected.line.t;
    const readings = call.readings.map(({ line }) => line);
    return [growth(readings, "bytesUp", start, end), growth(readings, "bytesDown", start, end), ...hearing(call, start, end), mic];
  });
}

export function callRules(evidence: Evidence): RuleResult[] {
  const transports = eachPhone(evidence, (phone) => {
    const call = callOf(phone.stream, phone.calls.main);
    const end = talkEnd(call, firstTap(evidence, "main", "end"), call.liveTap("end"));
    const readings = call.readings.map(({ line }) => line);
    return (["up", "down"] as const).map((way) => transport(readings, end?.to ?? Infinity, way));
  });
  return [
    join(0, [...eachPhone(evidence, record), ...sameRecordTwice(evidence)]),
    join(1, lasted(evidence)),
    join(2, transports),
    join(3, sound(evidence)),
  ];
}
