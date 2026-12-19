import os,shutil,pathlib,subprocess,concurrent.futures
P=pathlib.Path
h=P(os.environ['H'])
src=h/'services/backend'
d=P.cwd()
def run(t):
 name,path,old,new,pattern=t
 root=d/name
 shutil.copytree(src,root,ignore=shutil.ignore_patterns('node_modules'))
 (root/'node_modules').symlink_to(h/'node_modules')
 f=root/'src'/path
 s=f.read_text()
 assert old in s,old
 f.write_text(s.replace(old,new,1))
 with open(d/(name+'.log'),'w') as out:
  rc=subprocess.run([str(h/'node_modules/.bin/vitest'),'run','--reporter=verbose','-t',pattern],cwd=root,stdout=out,stderr=subprocess.STDOUT).returncode
 print(name,rc,flush=True)
m='rooms/media.ts'
v='delivery.ts'
cases=[
 ('redir',m,'redirect: "manual"','redirect: "follow"','F-T-016-8'),
 ('first',m,'failedBeforeSend(error) ?','false ?','maps only a refused'),
 ('amb','calls/routes.ts','await markProvisioningAmbiguous','if (false) await markProvisioningAmbiguous','fences a held mint-time.*block'),
 ('timer',m,'if (room?.nonce === pending.nonce ||','if ((await db.query("SELECT 1 FROM calls WHERE id=$1 AND latest_token_exp_at < now() - interval \'5 seconds\'", [callId])).rowCount || room?.nonce === pending.nonce ||','F-T-016-1'),
 ('fence',m,'if (await pendingProvisioning(db, callId))','if (false)','fences a held mint-time.*block'),
 ('release',m,'|| pending.state === "released"','','keeps an intermediary'),
 ('arrival',m,'room?.nonce === pending.nonce ||','','F-T-016-8: a redirected'),
 ('budget',v,'this.outstanding.size >= WORKERS','false','F-T-016-10'),
 ('settle',v,'controller.abort();','controller.abort(); this.outstanding.delete(account);','F-T-016-10'),
 ('grace',v,'PUSH_ABORT_GRACE_MS = 50','PUSH_ABORT_GRACE_MS = 0','F-T-016-3: a stalled'),
 ('abort',v,'controller.abort();','void 0;','F-T-016-4'),
 ('deploy','index.ts','if (process.env.DEPLOY_ENV === undefined)','if (false)','F-T-016-6'),
 ('gate',v,'this.active >= this.limit','false','never runs more|F-T-016-9'),
 ('alert',m,'if (warn) services.warnRoomCleanup();','if (false) services.warnRoomCleanup();','warning when room cleanup'),
 ('slow','delivery.test.ts','LATE_SETTLE_MS = 20','LATE_SETTLE_MS = 75','F-T-016-3: a stalled'),
]
with concurrent.futures.ThreadPoolExecutor(3) as ex: list(ex.map(run,cases))
