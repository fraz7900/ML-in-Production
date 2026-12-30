// Run with cwd services/backend. Send the last set_config reply late, pass FIN both ways.
import { Client } from "pg";
import { createServer, connect } from "node:net";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";

const url = new URL(process.env.DATABASE_URL);
assert.equal(url.host, "127.0.0.1:5433");
assert.equal(url.pathname, "/yaarian_t051h9a_a2_test");
const holder = new Client(url.href);
const observer = new Client(url.href);
await holder.connect();
await observer.connect();
const sessions = async () => (await observer.query(`SELECT state, wait_event,
  round(extract(epoch FROM clock_timestamp()-xact_start),3) AS age,
  round(extract(epoch FROM clock_timestamp()-query_start),3) AS query_age
  FROM pg_stat_activity WHERE datname=current_database() AND application_name='astra_h9a_delta'`)).rows;
async function probe(delay) {
  const sockets = [];
  const proxy = createServer(client => {
    const db = connect(5433, "127.0.0.1");
    sockets.push(db,client);
    db.on("error",()=>client.destroy());
    client.on("error",()=>db.destroy());
    let configs=0;
    client.on("data",data=>{
      if (data.includes("SELECT set_config")) configs++;
      db.write(data);
    });
    client.on("end",()=>db.end());
    db.on("end",()=>client.end());
    db.on("data",data=>{
      if (configs===2) {
        configs++;
        setTimeout(()=>client.write(data),delay);
      } else client.write(data);
    });
  });
  proxy.listen(0,"127.0.0.1");
  await once(proxy,"listening");
  const target = new URL(url.href);
  target.port = String(proxy.address().port);
  target.searchParams.set("application_name","astra_h9a_delta");
  try {
    await holder.query("BEGIN; LOCK TABLE reports IN ACCESS EXCLUSIVE MODE");
    const args=process.argv[2]==="round1"?["--import","tsx","../../../../data/h9a-astra2/src/staff/round1.ts"]:["dist/staff/waiting.js"];
    const child=spawn(process.execPath,args,{env:{PATH:process.env.PATH,DEPLOY_ENV:"test",DATABASE_URL:target.href}});
    child.stdout.on("data",data=>console.log(String(data)));
    child.stderr.on("data",data=>console.log(String(data)));
    const started=Date.now();
    const result=await once(child,"close");
    console.log({delay,result,elapsed:Date.now()-started,atExit:await sessions()});
    await sleep(300);
    console.log("300 ms after exit",await sessions());
    await sleep(900);
    assert.deepEqual(await sessions(),[]);
  } finally {
    await holder.query("ROLLBACK");
    sockets.forEach(s=>s.destroy());
    proxy.close();
  }
}
try {
  await probe(0);
  await probe(1700);
} finally {
  await holder.end();
  await observer.end();
}
