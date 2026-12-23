from pathlib import Path
import subprocess, shutil, tempfile
root=Path(__file__).resolve().parents[1]
y=root/'projects/yaarian'
backend=y/'services/backend'
work=Path(tempfile.mkdtemp(prefix='astra206-',dir=root/'data'))
print(work,flush=True)
(work/'node_modules').symlink_to(y/'node_modules',target_is_directory=True)
def run(path,name):
    print(path.name,name,flush=True)
    p=subprocess.run([str(y/'node_modules/.bin/vitest'),'run','src/'+name+'.test.ts','--maxWorkers=1'],cwd=path,timeout=65)
    print('exit',p.returncode,flush=True)
def old(name):
    return subprocess.check_output(['git','show','0e6d2018:projects/yaarian/services/backend/src/'+name],cwd=root,text=True)
def copy(label):
    d=work/label
    shutil.copytree(backend/'src',d/'src',ignore=shutil.ignore_patterns('*.test.ts'))
    shutil.copytree(backend/'migrations',d/'migrations')
    shutil.copyfile(backend/'package.json',d/'package.json')
    return d
t=(backend/'src/calls-kind.test.ts').read_text()
prefix=t[:t.index('describe("callDeadline')]+t[t.index('describe.skipIf'):t.index('  it(',t.index('describe.skipIf'))]
friend=r"""
  it("friend response bytes, overlapping end and ring expiry",async()=>{
    const [a,b]=await s.users(2), f=await s.callEnabled(a,b), setup=s.role("setup");
    await s.send(setup,"PUT","/v1/me/call-settings",b,{receiveCalls:true,quietHours:null});
    const start=async()=>{
      const r=await s.send(setup,"POST","/v1/calls",a,{friendshipId:f});
      expect(r.statusCode).toBe(201);
      const row=await dbRow(r.json().id);
      const view={id:row.id,friendshipId:f,caller:a.accountId,callee:b.accountId,state:"ringing",createdAt:row.created_at.toISOString(),ringExpiresAt:row.ring_expires_at.toISOString()};
      expect(r.body).toBe(JSON.stringify(Call.parse(view)));
      return view;
    };
    const v=await start();
    const accepted=await act(b,v.id,"accept",viewHeaders);
    expect(accepted.body).toBe(JSON.stringify(CallView.parse({...v,state:"accepted",acceptedByThisSession:true})));
    const results=await Promise.all([act(a,v.id,"end"),act(b,v.id,"end")]);
    for(const r of results) expect(r.body).toBe(JSON.stringify(Call.parse({...v,state:"ended"})));
    expect(await dbRow(v.id)).toMatchObject({state:"ended",ended_at:null,end_kind:null});
    const w=await start();
    await suite.pool.query("UPDATE calls SET created_at=now()-interval '2 minutes',ring_expires_at=now()-interval '1 minute' WHERE id=$1",[w.id]);
    const row=await dbRow(w.id);
    expect((await get(b,w.id)).body).toBe(JSON.stringify(Call.parse({...w,state:"expired",createdAt:row.created_at.toISOString(),ringExpiresAt:row.ring_expires_at.toISOString()})));
    expect((await act(b,w.id,"accept")).json()).toEqual({error:"ring_expired"});
    expect(await dbRow(w.id)).toMatchObject({state:"expired",ended_at:null,end_kind:null});
  });
"""
extra=r"""
  it("open, incomplete practice and normal room provisioning in one sweep",async()=>{
    const [a,b,c,d,e,f]=await s.users(6);
    const op=await seedOpen(suite.pool,a.accountId,b.accountId,{roomReadyAt:new Date()});
    const p=await seedPracticeCall(suite.pool,c.accountId,d.accountId,{roomReadyAt:new Date()});
    const q=await seedPracticeCall(suite.pool,e.accountId,f.accountId);
    await suite.pool.query("UPDATE calls SET planned_end_at=NULL WHERE id=$1",[p.callId]);
    expect((await get(a,op.callId)).statusCode).toBe(404);
    const statuses=[(await get(c,p.callId)).statusCode,(await get(d,p.callId)).statusCode];
    const services={pool:suite.pool,config:suite.config,delivery:noopDelivery,media,warnRoomCleanup:()=>undefined};
    await reconcileAcceptedCalls(services);
    for(const x of [op,p]) expect(await dbRow(x.callId)).toMatchObject({state:"ended",end_kind:"lost"});
    expect((await dbRow(q.callId)).room_ready_at).toBeInstanceOf(Date);
    statuses.push((await act(c,p.callId,"end")).statusCode);
    console.log("null planned GET/GET/end",statuses);
    expect(statuses.every(x=>x<500)).toBe(true);
  });
  it("concurrent practice ends and outsider",async()=>{
    const [a,b,c]=await s.users(3);
    const p=await seedPracticeCall(suite.pool,a.accountId,b.accountId);
    expect((await act(c,p.callId,"end")).statusCode).toBe(404);
    const rs=await Promise.all([act(a,p.callId,"end"),act(b,p.callId,"end")]);
    expect(rs.map(r=>r.statusCode)).toEqual([200,200]);
    expect(rs[0].body).toBe(rs[1].body);
    expect((await dbRow(p.callId)).end_kind).toBe("hangup");
  });
"""
scanner=r"""
import {s0Violations} from './lock-sites.js';
import {s0Violations as before} from './test-prev.js';
it("scanner comparison",()=>{
 const cases=[
   "UPDATE calls SET room_ready_at=NULL,\\t state='ended' WHERE id=$1",
   "UPDATE calls SET room_ready_at=NULL,\\n\\t state='ended' WHERE id=$1",
   "UPDATE calls SET room_ready_at=NULL, state='ended' WHERE id=$1",
   "UPDATE calls SET room_provisioned_once=COALESCE(room_provisioned_once, state='accepted') WHERE id=$1",
   "UPDATE calls SET room_ready_at=NULL,\\\n state='ended' WHERE id=$1"
 ];
 for(const sql of cases){
    const m=new Map([["rooms/media.ts",'async function write(db) { await db.query("'+sql+'"); }']]);
    const n=f=>f(m).filter(x=>x.rule.startsWith("S0-12b")).length;
    console.log("before/head",n(before),n(s0Violations),JSON.stringify(sql));
 }
});
"""
for label in ['base','head']:
    d=copy(label)
    if label=='base':
        for f in ['calls/routes.ts','calls/accept-session.ts','calls/terminal.ts']:
            (d/'src'/f).write_text(old(f))
        body=prefix.replace('deliverRing,','')+friend+'});'
    else:
        # Mimic a row missing a planned end only in this private test schema.
        mig=next((d/'migrations').glob('026*'))
        mig.write_text(mig.read_text().replace(' AND planned_end_at IS NOT NULL',''))
        (d/'src/test-open.ts').write_text((d/'src/test-practice-call.ts').read_text().replace("'practice'","'open'"))
        (d/'src/test-prev.ts').write_text(old('lock-sites.ts'))
        body=prefix+friend+extra+'});\nimport {seedPracticeCall as seedOpen} from "./test-open.js";\n'+scanner
    (d/'src/astra.test.ts').write_text(body)
    run(d,'astra')
for name in ['calls-kind','accept-marker','calls-s3b-1642','one-live-call','join-schedule','lock-sites.one-live-call','calls-warmup-consumer']:
    run(backend,name)
