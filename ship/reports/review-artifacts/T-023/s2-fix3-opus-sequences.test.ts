// F-T-023-601 / 401 sequence probe (fresh Opus check, fix pass 3). Synthetic storage only.
// After a rejection with unreadable session+cleanup reads and failing deletes, random later events (save, sign-out,
// start over, restart) run under random storage faults. After every step a fault-free restart on a COPY of the disk
// must (R) never restore an ended (rejected / signed-out / started-over) token and (L) restore a session whose save
// resolved and which was not ended since. STORE selects the head store or the bbcf357 copy.
import { SessionStore as HeadStore, type SecretStorage, type StoredSession } from "../../src/session/sessionStore";
import { SessionStore as OldStore } from "./sessionStoreOld";
import { INSTALL_ID } from "../../test-support/fixtures";
import { sessionOf } from "../../test-support/storageFakes";
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));

type Store = InstanceType<typeof HeadStore>;
const SESSION = "yaarian.session", CLEANUP = "yaarian.cleanup";
const NOW = new Date("2026-12-19");
interface Faults { readSession: boolean; readCleanup: number; write: "none" | "session" | "cleanup" | "all"; del: boolean }
const NONE: Faults = { readSession: false, readCleanup: 0, write: "none", del: false };

function disk(seed: Map<string, string>) {
  const data = new Map(seed);
  let f: Faults = NONE;
  let cleanupReadFailures = 0;
  const fail = async (): Promise<never> => { throw new Error("storage unavailable"); };
  const storage: SecretStorage = {
    getItem: async (k) => {
      if (k === SESSION && f.readSession) return fail();
      if (k === CLEANUP && cleanupReadFailures > 0) { cleanupReadFailures -= 1; return fail(); }
      return data.get(k) ?? null;
    },
    setItem: async (k, v) => {
      if (f.write === "all" || (f.write === "session" && k === SESSION) || (f.write === "cleanup" && k === CLEANUP)) return fail();
      data.set(k, v);
    },
    deleteItem: async (k) => (f.del ? fail() : void data.delete(k)),
  };
  return { data, storage, set: (next: Faults) => { f = next; cleanupReadFailures = next.readCleanup; } };
}

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

async function restartView(make: (s: SecretStorage) => Store, data: Map<string, string>): Promise<string | null | "failed"> {
  const copy = disk(data);
  try {
    return (await make(copy.storage).load(NOW))?.sessionToken ?? null;
  } catch {
    return "failed";
  }
}

async function run(make: (s: SecretStorage) => Store, seed: number): Promise<string | null> {
  const r = rng(seed);
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];
  const randomFaults = (): Faults => ({
    readSession: r() < 0.5, readCleanup: pick([0, 0, 1, 2]), write: pick(["none", "none", "session", "cleanup", "all"] as const), del: r() < 0.5,
  });
  const A = sessionOf("A");
  const d = disk(new Map([[SESSION, JSON.stringify(A)], ["yaarian.installId", INSTALL_ID]]));
  let store = make(d.storage);
  let live: StoredSession | null = await store.load(NOW);
  const ended = new Set<string>();
  let durable: string | null = null; // a live session whose save resolved
  // The 601 precondition: rejection with both reads failing and every delete failing.
  d.set({ readSession: true, readCleanup: 2, write: "none", del: true });
  await store.clear(A).catch(() => undefined);
  ended.add(A.sessionToken); live = null;
  const trace: string[] = ["reject A (reads+deletes fail)"];
  const letters = "BCDEFGH";
  let next = 0;
  for (let step = 0; step < 6; step += 1) {
    const ops = live === null ? ["save", "save", "restart", "startOver"] : ["signOut", "signOut", "restart", "startOver"];
    const op = pick(ops);
    // A clear whose record write AND deletes both fail persists nothing (documented best-effort limit): not modelled.
    const raw = randomFaults();
    const faults: Faults = (op === "signOut" || op === "startOver") && raw.del && raw.write !== "none" ? { ...raw, write: "session" } : raw;
    d.set(faults);
    trace.push(`${op} ${JSON.stringify(faults)}`);
    if (op === "save") {
      const s = sessionOf(letters[next++ % letters.length]);
      if (live !== null) ended.add(live.sessionToken); // replaced in memory: treat as ended for R (never restored)
      if (durable !== null && durable !== s.sessionToken) durable = null;
      live = s;
      const ok = await store.save(s).then(() => true, () => false);
      durable = ok ? s.sessionToken : null;
      trace.push(`  save ${s.sessionToken.slice(4, 5)} ${ok ? "ok" : "failed"}`);
    } else if (op === "signOut" && live !== null) {
      ended.add(live.sessionToken);
      await store.clear(live).catch(() => undefined);
      live = null; durable = null;
    } else if (op === "startOver") {
      if (live !== null) ended.add(live.sessionToken);
      if (durable !== null) ended.add(durable);
      await store.clear(null).catch(() => undefined);
      // start over erases whatever is stored: every token that could be on disk is ended
      for (const v of [...d.data.values()]) { try { const t = JSON.parse(v).sessionToken; if (typeof t === "string") ended.add(t); } catch { /* not a session */ } }
      live = null; durable = null;
    } else if (op === "restart") {
      store = make(d.storage);
      const got = await store.load(NOW).catch(() => null);
      live = got; // a restored session is live again (it was not ended, R checks that)
      if (got !== null && ended.has(got.sessionToken)) return `restored ended ${got.sessionToken.slice(4, 5)} | ${trace.join(" ; ")}`;
      durable = got?.sessionToken ?? durable;
      if (got === null && durable !== null) {
        // load failed or returned nothing: the durable session is still on disk unless erased
      }
    }
    d.set(NONE);
    const view = await restartView(make, d.data);
    if (typeof view === "string" && view !== "failed" && ended.has(view)) return `R: restart restores ended ${view.slice(4, 5)} | ${trace.join(" ; ")}`;
    if (durable !== null && view !== durable) return `L: durable ${durable.slice(4, 5)} lost (restart -> ${String(view).slice(0, 6)}) | ${trace.join(" ; ")}`;
  }
  return null;
}

const SEEDS = Number(process.env.PROBE_SEEDS ?? 4000);
for (const [name, make] of [["head", (s: SecretStorage) => new HeadStore(s, () => INSTALL_ID)], ["bbcf357", (s: SecretStorage) => new OldStore(s, () => INSTALL_ID) as unknown as Store]] as const) {
  it(`${name}: no sequence after a faulty rejection restores an ended session or loses a durable one`, async () => {
    const failures: string[] = [];
    for (let seed = 1; seed <= SEEDS && failures.length < 5; seed += 1) {
      const out = await run(make, seed);
      if (out !== null) failures.push(`seed ${seed}: ${out}`);
    }
    expect(failures).toEqual([]);
  });
}
