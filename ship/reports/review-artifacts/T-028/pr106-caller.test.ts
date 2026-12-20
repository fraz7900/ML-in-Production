// Replays the generic consentFixPass caller across the proposed offer signature change.
import { RevisionResource } from "../src/sync/revisionResource";

test("1910 removing the receipt argument needs an explicit matching settle in the caller", () => {
  type Value = {mine:boolean; revision:number};
  const writes: boolean[] = [];
  const r = new RevisionResource<Value,{mine:boolean}>({
    read: async () => ({mine:false,revision:2}),
    write: async values => (writes.push(values.mine!), null),
    fields:{mine: v => v.mine}, same:(a,b)=>a.revision===b.revision,
    revision:v=>v.revision, isAmbiguous:()=>false, describe:()=>null,
  });
  r.offer({mine:false,revision:2});
  r.noteReply({mine:true},"newer");
  r.offer({mine:false,revision:3},"newer");
  r.intend("mine",false);
  expect(writes).toEqual([]);
});
