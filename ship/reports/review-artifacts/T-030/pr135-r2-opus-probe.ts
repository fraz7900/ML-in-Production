// Scratch probe (round-2 Opus review of PR #135): Admission release paths used by socket authorization.
import { Admission } from "../../projects/yaarian/services/backend/src/admission.js";
import { deadlineAfter } from "../../projects/yaarian/services/backend/src/auth/deadline.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const results: Record<string, unknown> = {};

async function main() {
  const recipient = new Admission(1);
  const global = new Admission(4);
  const nested = (account: string, signal: AbortSignal, ms: number, task: () => Promise<unknown>) => {
    const deadline = deadlineAfter(ms);
    return recipient.run(account, signal, deadline, () => global.run("socket", signal, deadline, task));
  };
  const live = new AbortController();

  // 1. Waiter aborted (socket close) is never counted; slot passes to the next live waiter.
  let releaseHolder!: () => void;
  const holder = nested("A", live.signal, 3000, () => new Promise<void>((r) => { releaseHolder = r; }));
  await sleep(10);
  const closing = new AbortController();
  const aborted = nested("A", closing.signal, 3000, async () => "ran").catch((e) => `rejected:${e.status}`);
  const third = nested("A", live.signal, 3000, async () => "third-ran");
  closing.abort();
  results.abortedWaiter = await aborted;
  releaseHolder();
  await holder;
  results.nextLiveWaiter = await third;

  // 2. Deadline expiry while waiting releases nothing it never held.
  let releaseB!: () => void;
  const holdB = nested("B", live.signal, 3000, () => new Promise<void>((r) => { releaseB = r; }));
  await sleep(10);
  results.deadlineWaiter = await nested("B", live.signal, 50, async () => "ran").catch((e) => `rejected:${e.status}`);
  releaseB();
  await holdB;
  results.afterDeadline = await nested("B", live.signal, 100, async () => "ok");

  // 3. Global saturation by other accounts: A's recipient slot is released when the global wait expires.
  const releases: Array<() => void> = [];
  const others = ["C", "D", "E", "F"].map((a) => nested(a, live.signal, 3000, () => new Promise<void>((r) => releases.push(r))));
  await sleep(10);
  results.globalExpiry = await nested("A", live.signal, 50, async () => "ran").catch((e) => `rejected:${e.status}`);
  releases.forEach((r) => r());
  await Promise.all(others);
  results.recipientFreeAfterGlobalExpiry = await nested("A", live.signal, 100, async () => "ok");

  // 4. One account's waiting job does not hold a global slot: G waits on its recipient slot, H..J still run.
  let releaseG!: () => void;
  const holdG = nested("G", live.signal, 3000, () => new Promise<void>((r) => { releaseG = r; }));
  await sleep(10);
  const waitingG = nested("G", live.signal, 3000, async () => "g2");
  const othersRun = await Promise.all(["H", "I", "J"].map((a) => nested(a, live.signal, 100, async () => a)));
  results.othersWhileGWaits = othersRun;
  releaseG();
  await holdG;
  results.gSecond = await waitingG;

  // 5. Task throwing releases both slots.
  await nested("K", live.signal, 100, async () => { throw new Error("boom"); }).catch(() => undefined);
  results.afterThrow = await nested("K", live.signal, 100, async () => "ok");
  results.internalMapsEmpty = [(recipient as unknown as { accounts: Map<string, unknown> }).accounts.size,
    (global as unknown as { accounts: Map<string, unknown> }).accounts.size];
  console.log(JSON.stringify(results, null, 1));
}
void main();
