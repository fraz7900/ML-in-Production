/** Rules 0 to 3 of the harness design, section 4: the record, and the long call while people talk. */
import {
  atLeast, callOf, closedByTap, eachPhone, fail, firstTap, join, mayLie, moment, pass, silentBeforeTap, surelyLies, talkEnd, unknown,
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
/** A reading proves something about a moment only if it is at most this far from it. */
const NEAR_MS = 12_000;
/** The reading written after "ended" may only judge a tap this close to the end. */
const LAST_TAP_MS = 5_000;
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
  const connected = new Set(stream.lines.flatMap(({ line }) => (line.k === "phase" && line.p === "connected" ? [line.c] : [])));
  if (connected.size > 2) facts.push(fail(`there were ${connected.size} connected calls, not two`));
  const lostBetween = stream.lines.some(({ line }) =>
    line.k === "phase" && line.why === "lost" && line.c !== null && line.c > calls.main && line.c < calls.block);
  if (lostBetween) facts.push(fail("a call between the two was lost"));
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

/** "Nobody tapped" says something only if both phones' records of the call are whole up to its end. */
const wholeRecords = ({ phones }: Evidence) => phones.length === 2 && phones.every(({ stream, calls }) => {
  const { connected, ended } = callOf(stream, calls.main);
  if (!connected || !ended || stream.disordered || stream.restarted) return false;
  return !stream.gaps.some(({ before }) => before > connected.place && before <= ended.place);
});

/** Each phone's time connected until the first End tap. */
function lasted(evidence: Evidence): Fact[] {
  const tap = firstTap(evidence, "main", "end");
  const times: Span[] = [];
  const facts = eachPhone(evidence, (phone) => {
    const call = callOf(phone.stream, phone.calls.main);
    const { phases, connected, ended } = call;
    const connects = phases.filter(({ line }) => line.p === "connected" || line.p === "connecting");
    if (connected && connects.some(({ place }) => place > connected.place)) return [fail("the call was connected a second time")];
    const closed = closedByTap(call, tap, "end");
    if (closed === "FAIL") return [fail("the connection was lost")];
    const silent = silentBeforeTap(call, tap);
    const age = silent === undefined ? "" : `, and the last reading was ${(silent / 1000).toFixed(1)} s before it`;
    if (closed === "UNKNOWN") return [unknown(`the connection was "lost" at about the End tap${age}`, AGAIN)];
    const end = talkEnd(call, tap, call.liveTap("end"));
    if (!connected || !ended || !end) return [unknown("the start or the end of the call is missing", AGAIN)];
    if (phases.some(({ line }, i) => i > 0 && line.p === phases[i - 1]!.line.p)) return [unknown("the lines of the call are out of order", AGAIN)];
    const time = { from: end.from - connected.line.t, to: end.to - connected.line.t };
    times.push(time);
    const lost = closed ? ', ended as "lost" just after the End tap, as when the server closes the room' : "";
    const says = `connected for ${Math.floor(time.from / 1000)} s of 300${lost}`;
    if (!closed && !BY_TAP.includes(ended.line.why!)) return [fail(`the call ended as "${ended.line.why}", ${says}`)];
    const enough = atLeast(time, PHONE_MS);
    if (enough === "PASS") return [pass(says)];
    if (tap) return [unknown(`End was tapped early or the time is not clear, ${says}`, "wait until both phones show 5:10 before you tap End")];
    if (!wholeRecords(evidence)) return [unknown(`${says}, and it is not known whether End was tapped`, "check the cable and run again")];
    return [fail(`${says}, and nobody tapped End`)];
  });
  const longest = times.length === 2 && times.some((time) => atLeast(time, LONGEST_MS) === "PASS");
  return longest ? facts : [...facts, unknown("neither phone was surely connected for 300 s", "wait until both phones show 5:10")];
}

type Reading = Of<"reading">["line"];
/** The readings of the call itself: the one written after "ended" is from a room that is closing. */
const readingsOf = ({ readings, ended }: Call) => readings.filter(({ place }) => !ended || place < ended.place).map(({ line }) => line);

function transport(readings: Reading[], end: Span, way: "up" | "down"): Fact {
  const known = readings.filter((r) => r[way] !== null);
  const other = known.filter((r) => (r[way]!.proto !== "tcp" || r[way]!.port !== 17_881) && r.t <= end.to);
  const surely = other.filter((r) => r.t <= end.from).length;
  if (surely > 0) return fail(`${surely} readings ${way} were not tcp port 17881`);
  if (other.length > 0) return unknown(`a reading ${way} at about the end was not tcp port 17881`, AGAIN);
  let count = 0;
  let last = -Infinity;
  for (const r of known) {
    if (r.t > end.from || r.t - last < APART_MS) continue;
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
  const all = readingsOf(call);
  const after = call.readings.find(({ place }) => call.ended && place > call.ended.place)?.line;
  const next = (t: number) => all.find((r) => r.t >= t) ?? (after && after.energy !== null && after.t >= t && end.from - t <= LAST_TAP_MS ? after : undefined);
  const near = (r: Reading | undefined, t: number) => r !== undefined && r.energy !== null && Math.abs(r.t - t) <= NEAR_MS;
  /** Grown within the 60 s before the tap, with no unknown value on the way. */
  const grew = (t: number) => {
    const to = next(t) ?? all.filter((r) => r.t <= t).at(-1);
    const base = all.find((r) => r.t >= t - MINUTE_MS);
    if (!near(to, t) || !near(base, t - MINUTE_MS)) return false;
    const between = all.filter((r) => r.t >= base!.t && r.t <= to!.t);
    return between.every((r) => r.energy !== null) && to!.energy! > base!.energy!;
  };
  const good = call.taps("hear").map(({ line }) => line.t).filter((t) => {
    if (t < start || t > end.from) return false;
    const found = next(t);
    return found ? near(found, t) && found.energy! > 0 : grew(t);
  });
  const early = good.some((t) => t <= start + MINUTE_MS);
  const late = good.filter((t) => t >= end.to - MINUTE_MS && t > start + MINUTE_MS).at(-1);
  const taps = early && late !== undefined
    ? pass('a good "I hear" tap in the first and in the last minute')
    : unknown('an "I hear" tap with sound is missing in the first or the last minute', 'tap "I hear the other side" while the other side speaks, in the first and in the last minute');

  const known = all.filter((r) => r.energy !== null);
  const fell = known.some((r, k) => k > 0 && r.energy! < known[k - 1]!.energy!);
  // No growth at all from the first reading of the call to its end, not even perhaps, while bytes arrived.
  const first = call.readings[0]?.line.energy ?? null;
  const last = known.filter((r) => r.t <= end.from).at(-1);
  const down = all.filter((r) => r.t <= end.from && r.bytesDown !== null);
  const silent = first !== null && known.every((r) => r.t > end.to || r.energy === first)
    && last !== undefined && last.t >= end.to - 10_000 && (down.at(-1)?.bytesDown ?? 0) > (down[0]?.bytesDown ?? 0);
  if (!fell && silent) return [taps, fail("sound data arrived, but silence")];
  return [taps, !fell && late !== undefined && grew(late) ? pass("sound was received") : unknown("the received sound is not known to have grown in the last minute", AGAIN)];
}

function microphone(readings: Array<{ r: Reading; sure: boolean }>): Fact {
  if (readings.some(({ r, sure }) => sure && r.mic === false)) return fail("the app said its microphone was off during a call");
  if (readings.length === 0 || readings.some(({ r }) => r.mic !== true)) return unknown("the app did not always know its microphone", AGAIN);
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
    const talking = (of: Call, to: Span | undefined) => (to ? readingsOf(of).filter((r) => mayLie(moment(r.t), moment(-Infinity), to))
      .map((r) => ({ r, sure: surelyLies(moment(r.t), moment(-Infinity), to) })) : []);
    const mic = microphone([...talking(call, end), ...talking(second, stop)]);
    if (!call.connected || !end) return [unknown("the time of the call is not known", AGAIN), mic];
    const start = call.connected.line.t;
    const readings = readingsOf(call);
    return [growth(readings, "bytesUp", start, end), growth(readings, "bytesDown", start, end), ...hearing(call, start, end), mic];
  });
}

export function callRules(evidence: Evidence): RuleResult[] {
  const transports = eachPhone(evidence, (phone) => {
    const call = callOf(phone.stream, phone.calls.main);
    const end = talkEnd(call, firstTap(evidence, "main", "end"), call.liveTap("end"));
    return (["up", "down"] as const).map((way) => transport(readingsOf(call), end ?? moment(Infinity), way));
  });
  return [
    join(0, [...eachPhone(evidence, record), ...sameRecordTwice(evidence)]),
    join(1, lasted(evidence)),
    join(2, transports),
    join(3, sound(evidence)),
  ];
}
