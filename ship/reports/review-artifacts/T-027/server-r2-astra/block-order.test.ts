import {it,expect} from "vitest";
import {world as main} from "./main-world.js";
import {world as r1} from "./round1-world.js";
import {world as r2} from "./test-s7-world.js";

for(const [name,make] of Object.entries({main,r1,r2})){
  it("closed friend's block journal "+name,async()=>{
    const w=await make(1);
    try{
      const [a,b]=w.everyone;
      await w.profile(a);
      await w.profile(b);
      const id=await w.friends(a,b,"ask_song");
      await w.remove(a);
      expect((await w.eyes.query("SELECT removed_at FROM friendships WHERE id=$1",[id])).rows).toEqual([{removed_at:null}]);
      await w.eyes.query(`CREATE FUNCTION block_fault() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          UPDATE messages SET text='changed' WHERE id=(
            SELECT m.id FROM messages m JOIN friendships f ON m.friendship_id=f.id
            JOIN accounts a ON a.id=NEW.target
            WHERE f.removed_at IS NULL AND a.closed_at IS NOT NULL
            AND f.account_a=least(NEW.blocker,NEW.target) AND f.account_b=greatest(NEW.blocker,NEW.target)
            ORDER BY m.id LIMIT 1);
          RETURN NEW;
        END $$;
        CREATE TRIGGER block_fault AFTER INSERT ON blocks FOR EACH ROW EXECUTE FUNCTION block_fault()`);
      const start=await w.writes.mark();
      try { await w.probe(b,a,id); }
      finally {
        console.log(name,(await w.writes.since(start)).map(row=>row.t+" "+row.op));
      }
      expect((await w.eyes.query("SELECT 1 FROM blocks WHERE blocker=$1 AND target=$2",[b.accountId,a.accountId])).rowCount).toBe(1);
    } finally {await w.close();}
  },60000);
}

