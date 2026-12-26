// Test support (T-029 S4): a stateful room stub whose `probe` RPC a test can park. The probe reads the room BEFORE it waits, so a
// parked probe returns the room as it was when it was taken (a late reply from LiveKit), never the state at release time.
import type { Media } from "./rooms/media.js";

export interface ProbeGate { entered: Promise<void>; release: () => void }

export function roomStub() {
  const rooms = new Map<string, { nonce: string; sid: string }>();
  const gates: Array<{ enter: () => void; released: Promise<void> }> = [];
  const releases: Array<() => void> = [];
  let probes = 0;
  // Gates are consumed in order: the n-th armed gate parks the n-th probe that starts after it is armed.
  const armProbe = (): ProbeGate => {
    let enter!: () => void;
    let release!: () => void;
    const entered = new Promise<void>((resolve) => { enter = resolve; });
    const released = new Promise<void>((resolve) => { release = resolve; });
    gates.push({ enter, released });
    releases.push(release);
    return { entered, release };
  };
  const media: Media = {
    probe: async (id) => {
      probes += 1;
      const found = rooms.get(id) ?? null;
      const gate = gates.shift();
      if (gate) { gate.enter(); await gate.released; }
      return found;
    },
    open: async (id, nonce) => { rooms.set(id, { nonce, sid: `RM_${id}` }); return `RM_${id}`; },
    occupied: async () => true,
    close: async (id) => { rooms.delete(id); },
    rooms: async (names) => names.flatMap((name) => {
      const room = rooms.get(name);
      return room ? [{ name, sid: room.sid, metadata: room.nonce }] : [];
    }),
    participants: async () => [],
    remove: async () => undefined,
  };
  return { media, rooms, armProbe, probes: () => probes, releaseAll: () => releases.forEach((release) => release()) };
}
