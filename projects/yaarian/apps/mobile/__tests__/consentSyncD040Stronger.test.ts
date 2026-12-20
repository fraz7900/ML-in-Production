// T-023 slice 1 fix pass 1 (F-T-023-7): the reviewer probe 7 (s1-astra/stronger.test.ts). It passes at 08d4877
// and must fail for the "transient" and "ignore-contrary" mutants of s1-astra/mutants.py.
// T-028 slice 3b (D-111): the event is an offer that its own POST confirms; the earlier GET or PUT then conflicts.
import { loadedHarness as loaded, state, tick } from "../test-support/receiptHarness";

it.each([true,false])("7 D-040 after an event, ambiguous PUT = %s, the fresh GET disagrees with both hint and cache", async ambiguous=>{
  const t=await loaded(state(false));
  t.sync.flip(true);
  if (ambiguous) {
    t.puts[0]!.answer.reject(new Error("offline"));
    await tick();
  }
  t.hold(); // the event's POST stays pending
  t.event(state(true,true));
  expect(t.sync.getSnapshot()).toMatchObject({server:state(false),checking:true,view:{note:null,canCall:false}});
  if (ambiguous) t.gets[1]!.answer.resolve(state(false));
  else t.puts[0]!.answer.resolve(state(true));
  await tick();
  t.posts[1]!.confirm(); // Y is confirmed first; the earlier GET's or PUT's receipt conflicts
  await tick();
  t.release();
  await tick();
  expect(t.sync.getSnapshot()).toMatchObject({server:state(true,true),checking:true,view:{note:null,canCall:false}});
  const fresh=state(ambiguous);
  t.gets[ambiguous?2:1]!.answer.resolve(fresh);
  await tick();
  expect(t.sync.getSnapshot()).toMatchObject({server:fresh,checking:false,view:{checked:ambiguous,note:null,canCall:false}});
});
