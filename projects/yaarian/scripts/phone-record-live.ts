/** What the person at the computer is told while a call is recorded (T-039 S4.4d2). It judges nothing. */
import type { Track } from "./phone-record.js";

const STATUS_EVERY_MS = 30_000;
const NO_LINE_AFTER_MS = 30_000;
/** After the call with Block the record holds enough (15 s after each end). */
const AFTER_END_MS = 15_000;
const FAILED_DUMPS_MEAN_GONE = 3;

/** Gives, each time it is asked, the sentences that are new. */
export function liveLines(start: number): (tracks: readonly Track[], now: number) => string[] {
  const said = new Set<string>();
  const gone = new Set<number>();
  let status = start;

  /** About when, on the computer's clock, the phone wrote a line. */
  const when = (track: Track, stamp: number) => {
    const offset = track.samples.at(-1)?.offset;
    return offset ? stamp - (offset.from + offset.to) / 2 : NaN;
  };
  const phase = (track: Track, p: string, c?: number) =>
    track.lines.findLast(({ line }) => line.k === "phase" && line.p === p && (c === undefined || line.c === c));
  const lastCall = (track: Track) => phase(track, "connected")?.line.c ?? null;

  const cable = (track: Track): string[] => {
    const last = track.dumps.at(-1);
    if (!last) return [];
    const { index } = track.phone;
    if (!("failed" in last)) return gone.delete(index) ? [`Phone ${index} answers again.`] : [];
    if (gone.has(index) || (last.times < FAILED_DUMPS_MEAN_GONE && last.failed === "no answer")) return [];
    gone.add(index);
    return [`Phone ${index} does not answer (is the cable out?). The recording goes on.`];
  };

  const once = (key: string, sentence: string): string[] => (said.has(key) ? [] : (said.add(key), [sentence]));

  const inCall = (track: Track, now: number) => {
    const c = lastCall(track);
    if (c === null || phase(track, "ended", c)) return null;
    const readings = track.lines.flatMap(({ stamp, line }) => (line.k === "reading" && line.c === c ? [{ stamp, energy: line.energy }] : []));
    const heard = readings.findLast((r, i) => r.energy !== null && r.energy > (readings[i - 1]?.energy ?? 0));
    const ago = (stamp: number | undefined) => (stamp === undefined ? "never" : `${Math.max(0, Math.round((now - when(track, stamp)) / 1000))} s ago`);
    const seconds = Math.max(0, Math.round((now - when(track, phase(track, "connected", c)!.stamp)) / 1000));
    const length = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
    return { c, says: `phone ${track.phone.index} connected ${length}, sound ${ago(heard?.stamp)}, reading ${ago(readings.at(-1)?.stamp)}` };
  };

  const complete = (tracks: readonly Track[], now: number) => {
    if (!tracks.some((track) => phase(track, "blocked"))) return false;
    return tracks.every((track) => {
      const c = lastCall(track);
      const ended = c === null ? undefined : phase(track, "ended", c);
      return ended !== undefined && now - when(track, ended.stamp) >= AFTER_END_MS;
    });
  };

  return (tracks, now) => {
    const lines = tracks.flatMap(cable);
    if (now - start >= NO_LINE_AFTER_MS) {
      for (const track of tracks.filter((of) => of.lines.length === 0)) {
        const { index } = track.phone;
        lines.push(...once(`unread ${index}`, `Phone ${index}: no line of the app can be read yet. Tap Start on it; if you did, this phone cannot be judged: press Ctrl-C and start again.`));
      }
    }
    if (tracks.every((track) => phase(track, "ready") && lastCall(track) === null)) {
      lines.push(...once("ready", tracks.length === 1 ? "The phone is ready." : "Both phones are ready. Tap Call on one and Accept on the other."));
    }
    const calls = tracks.flatMap((track) => inCall(track, now) ?? []);
    if (calls.length > 0 && now - status >= STATUS_EVERY_MS) {
      status = now;
      lines.push(`Call ${calls[0]!.c}: ${calls.map((call) => call.says).join("; ")}`);
    }
    if (complete(tracks, now)) lines.push(...once("complete", "The recording is complete. Press Ctrl-C."));
    return lines;
  };
}
