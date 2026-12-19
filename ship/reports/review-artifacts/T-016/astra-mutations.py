# Run from disposable projects/yaarian/services/backend after test-db isolation.
from pathlib import Path
from tempfile import mkdtemp
from shutil import copytree,copy2
import subprocess
A=Path(__file__).parent.resolve()
B=Path.cwd()
V=B.parents[1]/"node_modules"
def mutate(name,source,edits,tests,pattern):
    d=Path(mkdtemp())/'backend'
    copytree(B/'src',d/'src')
    copytree(B/'migrations',d/'migrations')
    for f in ('package.json','tsconfig.json'):copy2(B/f,d/f)
    (d.parent/'node_modules').symlink_to(V)
    p=d/'src'/source
    s=p.read_text()
    for old,new in edits:
        assert old in s,old
        s=s.replace(old,new,1)
    p.write_text(s)
    with (A/f"astra-mut-{name}.log").open("w") as log:
        r=subprocess.run([V/'.bin/vitest','run',*[f'src/{f}.test.ts' for f in tests],'-t',pattern,'--reporter=verbose'],cwd=d,stdout=log,stderr=subprocess.STDOUT)
        print(name,r.returncode,flush=True)
D='delivery.ts'
M='rooms/media.ts'
mutate("follow",M,[('redirect: "manual"','redirect: "follow"')],['media'],'F-T-016-8')
mutate("presend",M,[('throw failedBeforeSend(error)','throw false')],['media'],'refused first')
mutate("http",M,[('if (!response.ok) {','if (!response.ok) { throw new FirstHopFailure();')],['media'],'answered with')
mutate("deploy",'index.ts',[('if (process.env.DEPLOY_ENV === undefined)','if (false)')],['app'],'F-T-016-6')
mutate("gate",D,[('this.active >= this.limit','false')],['delivery'],'never runs')
fan=('for (const send of [...(this.listeners.get(account) ?? [])]) await send(frame, authorize, ring);','await Promise.all([...(this.listeners.get(account) ?? [])].map(send=>send(frame,authorize,ring)));')
wide=('new Gate(WORKERS)','new Gate(40)')
for n,changes in [('fan',[fan]),('wide',[wide]),('both',[fan,wide])]:
    mutate(n,D,changes,['backend'],'F-T-016-9')
mutate("budget",D,[('this.outstanding.size >= WORKERS','false')],['delivery'],'F-T-016-10')
mutate("early",D,[('controller.abort();','controller.abort(); this.outstanding.delete(account);')],['delivery'],'F-T-016-10')
mutate("grace",D,[('PUSH_ABORT_GRACE_MS = 50','PUSH_ABORT_GRACE_MS = 0')],['delivery'],'rejects-late on timeout')
mutate("abort",D,[('controller.abort();','void 0;')],['delivery'],'repeated standard timeouts')
mutate("state",M,[("SET state = 'ambiguous'","SET state = 'sending'")],['backend'],'held mint-time CreateRoom through block')
mutate("timer",M,[('if (room?.nonce === pending.nonce ||', '''const old = await one(db,"SELECT 1 FROM calls WHERE id=$1 AND latest_token_exp_at+interval '5 seconds'<=clock_timestamp()",[callId]);
      if (old || room?.nonce === pending.nonce ||''')],['backend'],'restart in the middle')
mutate("release",M,[('pending.state === "released"','false')],['backend'],'intermediary 503')
mutate("proof",M,[('room?.nonce === pending.nonce','false')],['backend'],'redirected CreateRoom')
mutate("pending",M,[('if (await pendingProvisioning(db, callId))','if (false)')],['backend'],'held mint-time CreateRoom through block')
mutate("repeat","safety/routes.ts",[('if (!added) return [];',"""if (!added) {await db.query("UPDATE room_provisioning SET state='released' WHERE call_id IN (SELECT id FROM calls WHERE caller=$1 OR callee=$1)",[me]);return [];}""")],['backend'],'held mint-time CreateRoom through block')
