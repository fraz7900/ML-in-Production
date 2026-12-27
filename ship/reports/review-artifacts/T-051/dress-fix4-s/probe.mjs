import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const {REV, MODE} = process.env;
const change=(s,a,b)=>{if(s.split(a).length!==2)throw Error('drift '+a);return s.replace(a,()=>b)};
export default {test:{testTimeout:15000,hookTimeout:15000},plugins:[{
  name:'dress4s', enforce:'pre', transform(src,id){
    const file=id.split('/services/backend/src/')[1];
    if(!file)return;
    if(file.endsWith('.test.ts')){
      const source=execFileSync('git',['show',REV+':projects/yaarian/services/backend/src/'+file],{encoding:'utf8'});
      const sum=createHash('sha256').update(source).digest('hex').slice(0,12);
      src=source;
      if(MODE==='preaccept'||MODE==='first'){
        const line='client(await startServer(app, 0), upgradeRequest("/v1/test-stuck"), false);';
        const old=REV==='b07e5ae7';
        const wait=old?'within(app, 500, () => held(app))':'pause(500)';
        const check=old?'expect(await '+wait+').toBe(1);':'await '+wait+';';
        src=change(src,line+'\n    '+check,`
          let accepted=0;
          app.server.on("connection",()=>{accepted++;console.error("PROBE connected")});
          ${line}
          const pending=${wait};
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,600);
          console.error("PROBE stalled 600 before accept",accepted);
          const value=await pending;
          console.error("PROBE accepted at sample",accepted);
          ${old?'expect(value).toBe(1);':''}
        `);
      }
      if(MODE==='busy'){
        const start='const two = await park("second", second, kind)';
        src=change(src,start,`
          if(!globalThis.blockedOnce){
            globalThis.blockedOnce=true;
            const other=await suite.pool.connect();
            await other.query("BEGIN");
            await other.query("SELECT pg_advisory_xact_lock(0,0)");
            console.error("PROBE external holder started");
            setTimeout(async()=>{await other.query("ROLLBACK"); other.release(); console.error("PROBE external holder ended");},4200);
          }
          `+start);
        src=change(src,'if (tries === 3','console.error("PROBE half",tries,held,got.replies); if (tries === 3');
      }
      if(MODE==='stall'||MODE==='early'){
        const line='client(await startServer(app, 0), upgradeRequest("/v1/test-stuck"), false);';
        if(MODE==='stall')src=change(src,line,line+`
          setTimeout(()=>{Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,600);console.error("PROBE stalled 600");},200);`);
        const expect='expect(after).toBeGreaterThan(TEST_UPGRADE_LIMIT_MS - 1_000);';
        src=change(src,expect,'console.error("PROBE remaining",after);'+expect);
      }
      return src+'\nconsole.error("TEST '+REV+' '+MODE+' '+file+' '+sum+'");';
    }
    if(file==='app.ts'){
      const owe='latest.set(socket, response);';
      if(MODE==='cut')return change(src,owe,owe+`
        if(!socket.armed){
          socket.armed=true;
          response.once("finish",()=>{console.error("PROBE arm 500",request.url);
            setTimeout(()=>{console.error("PROBE cut 500",socket.destroyed);socket.destroy()},500)});
        }`);
      if(MODE==='early'){
        const timer='socket.setTimeout?.(upgradeLimitMs, () => socket.destroy());';
        return change(src,timer,'socket.setTimeout?.(2200,()=>{console.error("PROBE cut early 2200");socket.destroy()});');
      }
      if(MODE==='stale'){
        // Simulate a server which rejects a new request until asynchronous cleanup
        // of the previous response finishes. Keep the existing pending-answer check.
        const target='app.server.on("request", owe);';
        return change(src,target,target+`
          const cleaning = new WeakSet();
          function stale(req) {
            console.error("PROBE reuse check",req.url,cleaning.has(req.socket));
            if(cleaning.has(req.socket))req.socket.destroy();
          }
          app.server.on("request",(req,res)=>{
            stale(req);
            const s=req.socket;
            res.once("finish",()=>{
              cleaning.add(s);
              console.error("PROBE cleaning",req.url);
              setTimeout(()=>{cleaning.delete(s);console.error("PROBE cleaned",req.url)},150);
            });
          });
          app.server.on("upgrade",stale);`);
      }
    }
    if(file==='talk/end.ts'&&MODE==='exclusive'){
      const lock='await lockPairKeys(db, [two.requester, two.recipient], "shared");';
      return change(src,lock,'console.error("PROBE exclusive");'+lock.replace('"shared"','"exclusive"'));
    }
    if(file==='talk/accept.ts'&&MODE==='nokeys'){
      return change(src,'await lockPairKeys(db, [requester, me], "shared");','console.error("PROBE no keys");');
    }
    if(file==='talk/routes.ts'&&['short','released'].includes(MODE)){
      return change(src,'(db, deliver) => askWithinKeys(db, deliver, ask, services), Math',`
        async (db,deliver)=>{
          const other=await services.pool.connect();
          await other.query("BEGIN");
          await other.query("SELECT pg_advisory_xact_lock(4242,hashtext($1))",[ask.idempotencyKey]);
          setTimeout(()=>{void other.query("ROLLBACK").finally(()=>other.release())},150);
          console.error("PROBE short", (await db.query("SHOW application_name")).rows[0].application_name);
          ${MODE==='released'?`
            await db.query("SELECT pg_advisory_lock(4242,hashtext($1))",[ask.idempotencyKey]);
            console.error("PROBE released",(await db.query("SELECT pg_advisory_unlock(4242,hashtext($1)) AS gone",[ask.idempotencyKey])).rows[0].gone);
          `:`await db.query("SELECT pg_advisory_xact_lock(4242,hashtext($1))",[ask.idempotencyKey]);`}
          return askWithinKeys(db,deliver,ask,services);
        }, Math`);
    }
  }
}]};
