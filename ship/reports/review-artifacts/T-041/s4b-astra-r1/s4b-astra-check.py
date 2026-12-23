from pathlib import Path
import subprocess, shutil, json, tempfile
base=Path(__file__).resolve().parents[1]
y=base/'projects/yaarian'
backend=y/'services/backend'
tmp=Path(tempfile.mkdtemp(dir=base/'data',prefix='s4b-astra-'))
print(tmp,flush=True)
(tmp/'node_modules').symlink_to(y/'node_modules',target_is_directory=True)
work=tmp/'backend'
src=work/'src'
shutil.copytree(backend/'src',src)
shutil.copytree(backend/'migrations',work/'migrations')
shutil.copyfile(backend/'package.json',work/'package.json')
def run(name,match=None):
    cmd=[str(y/'node_modules/.bin/vitest'),'run','src/'+name+'.test.ts','--maxWorkers=1','--no-file-parallelism']
    if match: cmd+=['-t',match]
    for attempt in range(2):
        result=subprocess.run(cmd,cwd=work,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,timeout=78)
        out=result.stdout
        print(name,match,result.returncode,out[-1800:],flush=True)
        if result.returncode==0 or 'timeout' not in out.lower() and 'timed out' not in out.lower():break
    return result.returncode
for name in ['rooms-kind','rooms-s4-refusal','rooms-s4-recheck','rooms-s4-deadline','rooms-s4','email-confirmed-at','account-created-at-privacy']:
    run(name)
p=src/'rooms-kind.test.ts'
s=p.read_text()
s=s.replace('import { insertJoin,','import { createWorld, insertJoin,')
s=s.replace('const from = lines.length;', 'const from = lines.length;')
s=s.replace('const logged = () =>', '''if(reply.statusCode===403) {
      const {date, ...headers} = reply.headers;
      headerSets.add(JSON.stringify(headers));
    }
    const logged = () =>''')
s=s[:s.rindex('});')]+r'''
  const headerSets = new Set<string>();
  it.each(wrong)("Astra both rejoining %s", async (_name,reason,asker,change)=>{
    const c=await practice();
    for(const who of [c.caller,c.callee]) expect(await join(c,who)).toBe("allowed");
    await change(c);
    for(const who of [c.caller,c.callee]){
      expect(await join(c,who)).toBe("denied");
      if(reason!=="suspended" || who===c[asker]) expect(await ask(c,who)).toEqual(refused(reason));
    }
  });
  it("Astra absent facts and missing switch",async()=>{
    const c=await practice();
    const row=(await sql("SELECT * FROM calls WHERE id=$1",[c.callId])).rows[0];
    for(const stage of ["token","join"] as const){
      expect(await roomDecision({query:async()=>({rows:[]})} as any,services,stage,{call:row,friendship:null,
      accounts:new Map(),now:new Date(),callState:"accepted",requesterIsParticipant:true,sessionAllowed:true,roomCurrent:true})).toEqual({eligible:false,reason:"binding_invalid"});
    }
    await sql("UPDATE call_kind_switches SET kind='practice' WHERE kind='practice'");
    await sql("DELETE FROM call_kind_switches WHERE kind='practice'");
    try {
      expect(await ask(c,c.callee)).toEqual(refused("kind_disabled"));
      expect(await join(c,c.caller)).toBe("denied");
    } finally {await sql("INSERT INTO call_kind_switches(kind,enabled) VALUES ('practice',true)");}
  });
  it("Astra deadline first token and normalised headers",async()=>{
    const c=await practice();
    await sql("UPDATE calls SET created_at=now()-interval '31 minutes', accepted_at=now()-interval '31 minutes', planned_end_at=now()-interval '1 minute' WHERE id=$1",[c.callId]);
    const reply=await ask(c,c.callee);
    console.log("deadline",reply,"403 headers",headerSets);
    expect(reply).toEqual(refused("not_accepted"));
    expect(headerSets.size).toBe(1);
  });
  it.each(["token","join"])("Astra restriction at call row wait %s",async stage=>{
    const c=await practice();
    const event=await arrived(c,c.caller);
    const change=(db:PoolClient)=>db.query("INSERT INTO call_kind_restrictions(account_id,kind) VALUES ($1,'practice')",[c.caller.accountId]);
    if(stage==="token") expect(await whileParked(c,()=>ask(c,c.callee),change)).toEqual(refused("restricted"));
    else expect(await whileParked(c,()=>processInboxEvent(services,event),change)).toBe("denied");
  });
  it("Astra refusal with listed participant",async()=>{
    const c=await practice();
    await enable(false);
    const id=await arrived(c,c.callee);
    const row=(await sql("SELECT identity,participant_sid AS sid FROM livekit_inbox WHERE event_id=$1",[id])).rows[0];
    const removed:string[]=[];
    const media={...stub.media,participants:async()=>removed.length?[]:[row],remove:async(room:string,who:string)=>{removed.push(room,who)}};
    expect(await processInboxEvent({...services,media},id)).toBe("denied");
    expect(removed).toEqual([c.callId,row.identity]);
  });
  it("Astra friend combined reasons and priority",async()=>{
    const w=await createWorld(suite.pool);
    const db=await suite.pool.connect();
    try{
      const call=(await db.query("SELECT * FROM calls WHERE id=$1",[w.id])).rows[0];
      const friendship=(await db.query("SELECT * FROM friendships WHERE id=$1",[w.friendship])).rows[0];
      const accounts=new Map((await db.query("SELECT * FROM accounts WHERE id=ANY($1)",[[w.caller,w.callee]])).rows.map(a=>[a.id,a]));
      await db.query("INSERT INTO blocks(blocker,target) VALUES ($1,$2)",[w.callee,w.caller]);
      friendship.removed_at=new Date();
      for(const stage of ["token","join"] as const){
        const ctx={call,friendship,accounts,now:new Date(),callState:"expired",requesterIsParticipant:false};
        const reason=async()=> (await roomDecision(db,services,stage,ctx as any) as any).reason;
        expect(await reason()).toBe("not_participant");
        ctx.requesterIsParticipant=true;
        expect(await reason()).toBe("not_friends");
        friendship.removed_at=null;
        expect(await reason()).toBe("blocked");
        friendship.removed_at=new Date();
      }
    } finally {db.release();}
  });
});
'''
(src/'astra.test.ts').write_text(s)
run('astra')

