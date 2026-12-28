import { makeKit } from "./kit.ts";
const {world,sql} = makeKit();
it("counts matches without terminating any session", async ()=>{
 const [holder,one,two]=await Promise.all([world.pool.connect(),world.pool.connect(),world.pool.connect()]);
 const wait=[];
 try {
  await holder.query("BEGIN");
  await holder.query("LOCK TABLE friendships IN ACCESS EXCLUSIVE MODE");
  for(const c of [one,two]){
   await c.query("SET application_name='report_cut_check'");
   wait.push(c.query("SELECT 1 FROM friendships"));
  }
  await vi.waitFor(async()=>{
    const matches=await sql("SELECT pid FROM pg_stat_activity WHERE application_name = $1 AND wait_event_type = 'Lock' AND pid=ANY($2)",["report_cut_check",[one.processID,two.processID]]);
    expect(matches).toHaveLength(2);
    console.log("Matched both session ids",matches);
  });
 } finally {
  await holder.query("ROLLBACK");
  await Promise.all(wait);
  for(const c of [holder,one,two]) c.release();
 }
});
