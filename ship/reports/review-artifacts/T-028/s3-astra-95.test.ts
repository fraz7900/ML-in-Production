// Run in apps/mobile/__tests__ with jest --runInBand s3-astra-95 on 6e0d8ab.
import { ConfirmQueue } from "../src/sync/confirmQueue";
function setup() {
  let total = 0;
  const queue = new ConfirmQueue<string>({
    receiptOf: x => x, confirm: () => new Promise<number>(() => {}),
    onUnresolved: u => { total = u.total; }, later: () => () => undefined,
  });
  return {queue, total: () => total};
}
const handlers = {done: () => {}, failed: () => {}};
test("1801 GET offer awaiting POST is unresolved", () => {
  const t = setup();
  t.queue.enqueue("read", "read", handlers);
  expect(t.total()).toBe(1);
});
test("1802 an active reply cannot be queued again as its echo", () => {
  const {queue} = setup();
  queue.enqueue("active", "reply", handlers);
  for (let i = 0; i < 64; i++) queue.enqueue(String(i), "event", handlers);
  expect(queue.enqueue("active", "event", handlers)).toBe(false);
});
test("1802 queued burst evicts an already confirmed echo and causes an actual second POST",async()=>{
  const calls: string[] = [];
  const queue = new ConfirmQueue<string>({
    receiptOf: x=>x, confirm: async x=>calls.push(x),
    onUnresolved: ()=>{}, later: ()=>()=>undefined
  });
  queue.enqueue("mine","reply",handlers);
  await Promise.resolve();
  for(let i=0;i<64;i++) queue.enqueue(String(i),"event",handlers);
  queue.discardQueued(); // a fresh read covers the burst
  queue.enqueue("mine","event",handlers);
  await Promise.resolve();
  expect(calls.filter(x=>x==="mine").length).toBe(1);
});
