/**
 * T-039 S4.2b: what can be read of a running call: LiveKit's two connections and the microphone track. Read only; what
 * cannot be read is `null`, and a reader that throws or hangs holds nothing up.
 */
import { readSelectedTransport } from "../src/calls/liveKitStats";
import type { CaptureTrack } from "../src/calls/mediaTypes";
import type { Sample } from "./harnessReport";

interface Connection {
  getStats(): Promise<unknown> | undefined;
}
export interface Probed {
  room: { engine?: { pcManager?: { publisher?: Connection; subscriber?: Connection | undefined } | undefined } | undefined } | null;
  track: CaptureTrack | null;
}
type Entry = Record<string, unknown>;

const LIMIT_MS = 2_000;

async function entries(connection: Connection | undefined): Promise<{ report: unknown; list: Entry[] } | null> {
  if (connection === undefined) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const report = await Promise.race([
      connection.getStats(),
      new Promise<undefined>((resolve) => (timer = setTimeout(() => resolve(undefined), LIMIT_MS))),
    ]);
    if (report === undefined) return null;
    const list: Entry[] = [];
    (report as { forEach: (visit: (value: Entry) => void) => void }).forEach((value) => {
      // F-T-039-1264: with an entry that cannot be read, nothing of this connection is known.
      if (typeof value !== "object" || value === null) throw new Error("unreadable");
      list.push(value);
    });
    return { report, list };
  } catch {
    return null; // the error text may name an address
  } finally {
    clearTimeout(timer);
  }
}

/** The sum over ALL entries that fit; null where none has the number. */
function sum(list: Entry[] | undefined, type: string, field: string): number | null {
  const values = (list ?? []).filter((item) => item["type"] === type && (type !== "inbound-rtp" || item["kind"] === "audio")).map((item) => item[field]);
  const numbers = values.filter((value): value is number => typeof value === "number");
  return numbers.length === 0 ? null : numbers.reduce((total, value) => total + value, 0);
}

export async function readSample({ room, track }: Probed): Promise<Sample> {
  const { publisher, subscriber } = room?.engine?.pcManager ?? {};
  const sending = await entries(publisher);
  // Without a connection of its own for receiving, the one connection does both.
  const receiving = subscriber === undefined ? sending : await entries(subscriber);
  const path = (read: { report: unknown } | null) => {
    const selected = read === null ? null : readSelectedTransport(read.report);
    return selected === null ? null : { proto: selected.transport, port: selected.remotePort };
  };
  return {
    up: path(sending),
    down: path(receiving),
    bytesUp: sum(sending?.list, "candidate-pair", "bytesSent"),
    bytesDown: sum(receiving?.list, "candidate-pair", "bytesReceived"),
    energy: sum(receiving?.list, "inbound-rtp", "totalAudioEnergy"),
    mic: track === null ? null : track.live && track.enabled && !track.nativeMuted,
  };
}
