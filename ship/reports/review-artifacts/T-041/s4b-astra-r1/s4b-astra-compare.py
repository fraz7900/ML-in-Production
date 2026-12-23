from pathlib import Path
import subprocess,shutil,tempfile
base=Path(__file__).resolve().parents[1]
y=base/'projects/yaarian'
backend=y/'services/backend'
tmp=Path(tempfile.mkdtemp(dir=base/'data',prefix='s4b-compare-'))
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
        print(name,match,result.returncode,out[:450],out[-540:] if len(out)>450 else '',flush=True)
        if result.returncode==0 or 'timeout' not in out.lower() and 'timed out' not in out.lower():break
    return result.returncode
def old(file):
    return subprocess.check_output(['git','show','c3dec9ee:projects/yaarian/services/backend/src/'+file],cwd=base,text=True)
p=src/'profiles.ts'
p.write_text(p.read_text().replace('return ProfileCard.parse(row);','return {...ProfileCard.parse(row), testMarker:"1998-03-04"};',1))
(src/'old-profile.test.ts').write_text(old('account-created-at-privacy.test.ts'))
run('old-profile')
run('account-created-at-privacy')
shutil.copyfile(backend/'src/profiles.ts',p)
for file in ('rooms-kind.test.ts','email-confirmed-at.test.ts'):
    (src/file).write_text(old(file))
e=src/'rooms/eligibility.ts'
initial=e.read_text()
e.write_text(initial+'\nconst anotherRead="SELECT a.email_confirmed_at IS NOT NULL FROM accounts a";\n')
run('email-confirmed-at','finds no writer')
e.write_text(initial+'\nconst anotherRead="SELECT a.email_confirmed_at FROM accounts a";\n')
run('email-confirmed-at','finds no writer')
e.write_text(initial.replace('restricted_until > clock_timestamp()','restricted_until IS NOT NULL'))
run('rooms-kind','a restriction that is over')
e.write_text(initial.replace('if (!friendship) return { eligible: false, reason: "not_friends" };',''))
run('rooms-kind','without its friendship')
e.write_text(initial)
rooms=(src/'rooms-kind.test.ts').read_text()
rooms=rooms.replace('const logged = () =>','''if(reply.statusCode===403) {
    const {date,...rest}=reply.headers;
    headers.add(JSON.stringify(rest));
    }
    const logged = () =>''')
rooms=rooms[:rooms.rindex('});')]+r'''
  const headers=new Set<string>();
  it("Astra compare",async()=>{
    for(const by of ["caller","callee"] as const) {
      const c=await practice();
      await sql("UPDATE calls SET created_at=now()-interval '31 minutes', accepted_at=now()-interval '31 minutes', planned_end_at=now()-interval '1 minute' WHERE id=$1",[c.callId]);
      const reply=await ask(c,c[by]);
      const again=await ask(c,c[by]);
      console.log(by,reply.code,again.code);
      expect(reply.status).toBe(403);
      expect(again.status).toBe(403);
    }
    console.log("headers",headers);
    expect(headers.size).toBe(1);
  });
  it.each(["join","token"])("Astra concurrent end %s",async stage=>{
    const c=await practice();
    const event=await arrived(c,c.callee);
    const change=(db:PoolClient)=>db.query("UPDATE calls SET state='ended',ended_at=clock_timestamp(),end_kind='hangup' WHERE id=$1",[c.callId]);
    if(stage==="join") expect(await whileParked(c,()=>processInboxEvent(services,event),change)).toBe("denied");
    else expect(await whileParked(c,()=>ask(c,c.caller),change)).toEqual(refused("not_accepted"));
  });
});
'''
(src/'confirm.test.ts').write_text(rooms)
run('confirm')

