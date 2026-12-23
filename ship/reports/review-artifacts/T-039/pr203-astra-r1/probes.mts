import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { syncBuiltinESMExports } from "node:module";
import net from "node:net";
import { test } from "node:test";
import { writeFileSync,statSync,readFileSync } from "node:fs";
import { withBackend } from "../../projects/yaarian/scripts/e2e-backend.ts";
import { CleanupStack, writeRunNote, readRunNote, readProcessStartTime, isSameProcess, sanitizeText, dropIsolatedDatabase } from "../../projects/yaarian/scripts/phone-test-cleanup.ts";
const good = "yaarian_e2e_0123456789abcdef01234567";
const note = new URL("./note.json",import.meta.url).pathname;
test("note and process checks",()=>{
  assert.equal(readRunNote(note+"-absent"),null);
  for(const raw of ["{", '{"version":2}', 'null']){
    writeFileSync(note,raw,{mode:0o644});
    assert.equal(readRunNote(note),null);
  }
  writeFileSync(note,JSON.stringify({version:1,reversePorts:"wrong",livekitStarted:"false",database:[good]}));
  console.log("wrong types read back",readRunNote(note));
  writeRunNote(note,{version:1,startedAt:"now"});
  assert.equal(statSync(note).mode & 511,384);
  const startTime=readFileSync("/proc/self/stat","utf8").split(" ")[21];
  const before=process.title;
  try {process.title="a ) b (read)";
    assert.equal(readProcessStartTime(process.pid),startTime);
    assert.ok(isSameProcess({pid:process.pid,startTime,port:0}));
    assert.ok(!isSameProcess({pid:process.pid,startTime:"0",port:0}));
  } finally {process.title=before;}
  console.log(sanitizeText("port 17881 [fd00::1] /home/example/x Bluetooth Demo headset SERIAL_EXAMPLE @handle 1.2.3.4"));
});
test("drop guard, no force, error propagation and teardown",async()=>{
  const calls=[];
  const admin=(url)=>{const target=new URL(url);assert.equal(target.host,"127.0.0.1:5432");assert.equal(target.pathname,"/postgres");return {
    async connect(){calls.push("connect")},async query(sql){calls.push(sql);throw Error("busy")},async end(){calls.push("end")}
  }};
  await assert.rejects(dropIsolatedDatabase("unexpected",admin),/unexpected/);
  await assert.rejects(dropIsolatedDatabase(good,admin),/busy/);
  assert.deepEqual(calls,["connect",'DROP DATABASE "' +good+'"',"end"]);
  await assert.rejects(dropIsolatedDatabase([good] as any,admin),/busy/);
});
test("hooks, environment, cleanup order",async t=>{
  t.mock.property(process,"env",{TMPDIR:"/example",OTHER:"unrelated"});
  t.mock.method(net,"createServer",()=>Object.assign(new EventEmitter(),{
    listen(){queueMicrotask(()=>this.emit("listening"))},address(){return {port:4000}},close(done){done()}
  }));
  syncBuiltinESMExports();
  t.after(()=>{t.mock.restoreAll(); syncBuiltinESMExports()});
  t.mock.method(globalThis,"fetch",async()=>Response.json({ok:true}));
  for (const fail of ["planned","plannedAsync","create","spawn","started","startedAsync","run","stop","drop","none"]){
    const calls=[]; let db;
    function step(s){calls.push(s); if(fail===s)throw Error(s)}
    const p=withBackend(async()=>step("run"),{
      onDatabasePlanned(name){db=name; step("planned"); if(fail==="plannedAsync")return Promise.reject(Error(fail))},
      createAdminClient(){return {async connect(){step("connect")},async query(sql){if(sql==='CREATE DATABASE "' +db+'"')step("create");else {assert.equal(sql,'DROP DATABASE "' +db+'"');step("drop")}},async end(){step("end")}}},
      spawnImpl(_cmd,args,{env}){
        step("spawn");
        assert.deepEqual(env,{DATABASE_URL:env.DATABASE_URL,REDIS_URL:"redis://127.0.0.1:6379",REDIS_PREFIX:db,TMPDIR:"/example",NODE_ENV:"test",DEPLOY_ENV:"test",PORT:"4000",LIVEKIT_URL:"ws://localhost:7880",WARMUP_MIN_MESSAGES_EACH:"2",WARMUP_MIN_AGE_HOURS:"24",CALL_RING_TIMEOUT_SECONDS:"2"});
        assert.equal(new URL(env.DATABASE_URL).pathname,"/"+db);
        return Object.assign(new EventEmitter(),{pid:1234,signalCode:null,exitCode:null,kill(signal){assert.equal(signal,"SIGTERM");step("stop");this.emit("exit");return true}})
      },
      onProcessStarted(pid){assert.equal(pid,1234);step("started");if(fail==="startedAsync")return Promise.reject(Error(fail))}
    });
    if(fail==="none")await p;else await assert.rejects(p);
    console.log(fail,calls.join(" "));
    const expected="planned connect create spawn started run stop drop end".split(" ");
    if(fail.startsWith("planned"))assert.deepEqual(calls,expected.slice(0,1));
    else if(fail==="create")assert.deepEqual(calls,[...expected.slice(0,3),"end"]);
    else if(fail==="spawn")assert.deepEqual(calls,[...expected.slice(0,4),"drop","end"]);
    else if(fail.startsWith("started"))assert.deepEqual(calls,expected.filter(s=>s!=="run"));
    else if(fail==="stop")assert.deepEqual(calls,expected.filter(s=>s!=="drop"));
    else assert.deepEqual(calls,expected);
  }
});
test("late push during drain",async()=>{
  const stack=new CleanupStack(),order=[];
  const gate=Promise.withResolvers();
  stack.push("first",async()=>{order.push("first")},"first");
  stack.push("waiting",async()=>{order.push("waiting"); await gate.promise},"waiting");
  const p=stack.runAll();
  stack.push("late",async()=>{order.push("late")},"late");
  assert.equal(stack.runAll(),p);
  gate.resolve();
  assert.deepEqual(await p,[]);
  assert.equal(stack.runAll(),p);
  console.log("ran",order);
  assert.ok(order.includes("late"),"accepted cleanup never ran");
});
test("pending stop prevents later cleanup even on second call",async()=>{
  const stack=new CleanupStack(),order=[];
  const gate=Promise.withResolvers();
  stack.push("first",async()=>{order.push("first")},"first");
  stack.push("waiting",async()=>{order.push("waiting");await gate.promise},"waiting");
  const p=stack.runAll();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(stack.runAll(),p);
  assert.deepEqual(order,["waiting"]);
  gate.reject(Error("released"));
  assert.deepEqual(await p,[{label:"waiting",command:"waiting"}]);
  assert.deepEqual(order,["waiting","first"]);
});
