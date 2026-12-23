import subprocess,sys,time
root='/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-opus/data/fresh4/apps/mobile/'
C='src/session/authController.ts';S='src/session/sessionStore.ts';A='src/api/client.ts'
M=[
('control',C,None,None),
('N01 loading never reset',C,'if (this.loading === run) this.loading = null;','void run;'),
('N02 no epoch bump in register',C,'      this.sessionEpoch += 1;\n      this.hooks.opened(session);','      this.hooks.opened(session);'),
('N03 no epoch bump in signOut',C,'    this.sessionEpoch += 1;\n    this.ending =','    this.ending ='),
('N04 no epoch bump in sessionRejected',C,'    this.sessionEpoch += 1;\n    const ending','    const ending'),
('N05 no epoch check after opened',C,'      this.hooks.opened(session);\n      if (this.sessionEpoch !== epoch) return;','      this.hooks.opened(session);'),
('N06 no epoch check in catch',C,'    } catch {\n      if (this.sessionEpoch !== epoch) return;','    } catch {'),
('N07 no epoch check after store.load',C,'      if (this.sessionEpoch !== epoch) return;\n      if (session === null)','      if (session === null)'),
('N08 no liveEpoch bump in save',S,'    this.live = valid;\n    this.liveEpoch += 1;','    this.live = valid;'),
('N09 no liveEpoch bump in clear',S,'      this.live = null;\n      this.liveEpoch += 1;','      this.live = null;'),
('N10 deadline timer not cancelled',C,'  } finally {\n    cancel();\n  }','  } finally {\n    void cancel;\n  }'),
('N11 no late rejection handler',C,'  task.catch(() => undefined);','  void task;'),
('N12 wrote ignored',C,'if (!wrote) return;','void wrote;'),
('N13 cooldown >= 2h',C,'const RENEW_COOLDOWN_MS = 60 * 60 * 1000;','const RENEW_COOLDOWN_MS = 2 * 60 * 60 * 1000;'),
('N14 DELETE timeout treated as confirmed',C,'return result === TIMEOUT;','return false;'),
('N15 statusOnly accepts any 2xx',A,'if (response.status === NO_CONTENT) return undefined as T;\n      throw','if (response.ok) return undefined as T;\n      throw'),
('N16 no liveEpoch check',S,'      if (this.liveEpoch !== epoch) return null;','      void epoch;'),
('N17 no coalescing',C,'    if (this.loading !== null) return this.loading;\n',''),
('N18 deadline does not abort',C,'      abort.abort();\n      resolve(TIMEOUT);','      resolve(TIMEOUT);'),
('N19 notice kept',C,'this.update({ saveStatus: "saved", notice: null });\n            }','this.update({ saveStatus: "saved" });\n            }'),
]
for name,f,a,b in M:
    t=time.time()
    if a:
        o=open(root+f).read(); assert o.count(a)==1,(name,o.count(a)); open(root+f,'w').write(o.replace(a,b))
    try:
        for label,args in (('branch',['pr200','authController','sessionStore','sessionRenewSignOut','sessionLifecycle','sessionBinding','misc.test','apiClient','--testPathIgnorePatterns','pr200-r3']),('r3',['pr200-r3'])):
            r=subprocess.run(['../../node_modules/.bin/jest','--runInBand',*args],cwd=root,capture_output=True,text=True,env={**__import__('os').environ,'RUNS':'250'})
            fails=[l.strip()[:110] for l in r.stderr.splitlines() if l.strip().startswith('●')]
            print(name,'|',label,'KILLED' if r.returncode else 'survived',list(dict.fromkeys(fails))[:3],flush=True)
    finally:
        if a: open(root+f,'w').write(o)
    print('  %.1fs'%(time.time()-t),flush=True)
