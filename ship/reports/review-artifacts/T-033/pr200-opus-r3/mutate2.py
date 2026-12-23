import subprocess
W='/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-opus/data/fresh4/apps/mobile/'
C='src/session/authController.ts';A='src/api/client.ts';P='App.tsx'
M=[('247a no in-flight guard',C,'    if (this.renewAttempt !== null) return;\n',''),
('247b/221 renewal limit 60 s',C,'const RENEW_TIMEOUT_MS = 10_000;','const RENEW_TIMEOUT_MS = 60_000;'),
('248 second sentence gone',C,'"You are signed out on this phone. The server did not confirm it, so this sign-in may stay valid there until it expires."','"You are signed out on this phone."'),
('221 flag never cleared',C,'this.signOutUnconfirmed = false;','void 0;'),
('221 renew signal dropped',P,'.renewSession(signal)','.renewSession()'),
('221 delete signal dropped',P,'.deleteSession(signal)','.deleteSession()'),
('241 any 2xx',A,'      expectedStatus: 200,\n',''),
('242/222 no race',C,'return await Promise.race([task, timeout]);','return await task;'),
('243 reads the body',A,'      statusOnly: true,\n',''),
('245 no abs',C,'Math.abs(nowMs - this.lastRenewAttemptMs) < RENEW_COOLDOWN_MS','nowMs - this.lastRenewAttemptMs >= 0 && nowMs - this.lastRenewAttemptMs < RENEW_COOLDOWN_MS')]
for n,f,a,b in M:
    o=open(W+f).read(); assert a in o,n
    open(W+f,'w').write(o.replace(a,b))
    try:
        r=subprocess.run(['../../node_modules/.bin/jest','--runInBand','pr200','sessionRenewSignOut','--testPathIgnorePatterns','pr200-r3'],cwd=W,capture_output=True,text=True)
        print(n,'KILLED' if r.returncode else 'SURVIVED',list(dict.fromkeys(l.strip()[:75] for l in r.stderr.splitlines() if l.strip().startswith('●')))[:3],flush=True)
    finally: open(W+f,'w').write(o)
