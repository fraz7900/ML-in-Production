import subprocess,re,os,json
R="/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-opus"
SRC=R+"/projects/yaarian/apps/mobile/"; DST=R+"/data/pr200/w2/apps/mut2/"
AC="src/session/authController.ts"; SS="src/session/sessionStore.ts"; CR="src/calls/callRuntime.ts"; CL="src/api/client.ts"; APP="App.tsx"
GUARD='''      if (this.saveGeneration !== generation || this.view.state.kind !== "signedIn" || this.view.state.session.sessionToken !== token) {
        return;
      }
'''
LIVE="      if (this.live?.sessionToken !== sessionToken) return false;\n      const updated"
M=[
("M01 load deletes a passed expiry again",[(SS,"if (!session.success) {","if (!session.success || Date.parse(session.data.expiresAt) <= now!.getTime()) {")]),
("M02 no live check in updateExpiry",[(SS,LIVE,"      if (this.live === null) this.live = JSON.parse((await this.storage.getItem(SESSION_KEY)) ?? 'null');\n      if (this.live === null) return false;\n      const updated")]),
("M03 no guard after the renewal reply",[(AC,GUARD,"      if (this.view.state.kind !== \"signedIn\") return;\n")]),
("M04 updateExpiry bypasses the queue",[(SS,"  updateExpiry(sessionToken: string, expiresAt: string): Promise<boolean> {\n    return this.queue.run(async () => {","  updateExpiry(sessionToken: string, expiresAt: string): Promise<boolean> {\n    return (async () => {"),(SS,"      await this.storage.setItem(SESSION_KEY, JSON.stringify(updated));\n      return true;\n    });","      await this.storage.setItem(SESSION_KEY, JSON.stringify(updated));\n      return true;\n    })();")]),
("M05 finish does not wait for act",[(CR,"return pending.length === 0 ? Promise.resolve() : Promise.all(pending).then(() => undefined);","return Promise.resolve();")]),
("M06 local teardown waits for act",[(CR,"      close();\n      return pending.length === 0 ? Promise.resolve() : Promise.all(pending).then(() => undefined);","      return Promise.all(pending).then(() => close());")]),
("M07 DELETE does not wait for the drain",[(AC,'await this.hooks.ending(session, "signOut").catch(() => undefined);','void this.hooks.ending(session, "signOut").catch(() => undefined);')]),
("M08 erase waits for the server",[(AC,"await Promise.allSettled([this.track(this.store.clear(this.ending)), serverSignOut])","await Promise.allSettled([this.track(serverSignOut.then(() => this.store.clear(this.ending))), serverSignOut])")]),
("M09 no DELETE timeout",[(AC,"this.schedule(() => abort.abort(), SIGN_OUT_DELETE_TIMEOUT_MS)","this.schedule(() => undefined, SIGN_OUT_DELETE_TIMEOUT_MS)")]),
("M10 no hourly limit",[(AC,"nowMs - this.lastRenewAttemptMs < RENEW_COOLDOWN_MS","false")]),
("M11 not single flight",[(AC,"if (this.renewAttempt !== null) return;","")]),
("M12 no 31-day rule",[(AC," && remaining <= RENEW_ABOVE_MS","")]),
("M13 backward clock locks renewal",[(AC,"nowMs - this.lastRenewAttemptMs >= 0 && ","")]),
("M14 retry sends DELETE again",[(AC,"await this.eraseStoredSession(null);","await this.eraseStoredSession(this.ending);")]),
("M15 no DELETE sent",[(AC,"await this.sessionApi.deleteSession(session.sessionToken, abort.signal);","")]),
("M16 App.tsx: no foreground trigger",[(APP,"useEffect(() => watchForeground(AppState, () => auth.onForeground()), [auth]);","")]),
("M17 App.tsx: session api not passed",[(APP,", owner, { api: sessionApi });",", owner); void sessionApi;")]),
("M18 renewal sends a JSON body",[(CL,"path: PATHS.sessionRenew,","path: PATHS.sessionRenew, body: {},")]),
("M19 updateExpiry skips the record pin",[(SS,"      this.live = updated;\n      if (this.recordMayRemain) await this.pinOwnerlessRecord();\n","      this.live = updated;\n")]),
("M20 failed expiry write ends the session",[(AC,"this.store.updateExpiry(token, expiresAt).catch(() => undefined)","this.store.updateExpiry(token, expiresAt).catch(() => this.sessionRejected(token))")]),
("M21 a 5xx on renewal ends the session",[(AC,"failure instanceof ApiError && failure.status === 401) {\n        await","failure instanceof ApiError && (failure.status === 401 || failure.status >= 500)) {\n        await")]),
("M22 offline line also on 401",[(AC,"if (failure instanceof ApiError && failure.status === 401) return false;\n      return failure instanceof ApiError && failure.code === \"network\";","return true;")]),
("M23 erase only starts after the drain",[(AC,"    const serverSignOut = draining === null","    if (draining !== null) await this.hooks.ending(draining, \"signOut\");\n    const serverSignOut = draining === null")]),
]
BR=["sessionRenewSignOut","callRuntime.test","callRuntimeFence","misc","sessionStore","unknownFields","authController","sessionLifecycle","signOutPersistence","sessionScope","handleBookSession","apiClient"]
def run(files):
    p=subprocess.run(["node","../../node_modules/jest/bin/jest.js","--cacheDirectory",R+"/data/pr200/jest-cache","--runInBand","--testTimeout=3000"]+["__tests__/"+f for f in files],cwd=DST,capture_output=True,text=True,env={**os.environ,"TMPDIR":R+"/data/pr200/jest-cache"},timeout=400)
    o=p.stderr+p.stdout
    return re.findall(r"^Tests:.*",o,re.M), sorted(set(re.findall(r"^  ● (.*)",o,re.M)))
import sys
M=[m for m in M if m[0][:3] in sys.argv[1:]]
print("BASE probes",run(["pr200-proofs","pr200-approot"]))
for name,edits in M:
    texts={}
    for f,a,b in edits:
        t=texts.get(f,open(SRC+f).read()); assert t.count(a)==1,(name,f,t.count(a)); texts[f]=t.replace(a,b)
    for f,t in texts.items(): open(DST+f,"w").write(t)
    b=([],["not rerun"]); m=run(["pr200-proofs","pr200-approot"])
    for f in texts: open(DST+f,"w").write(open(SRC+f).read())
    print(f"\n{name}\n  branch tests: {'KILLED' if b[1] else 'SURVIVES'} {b[0]} {b[1][:3]}\n  my probes: {'KILLED' if m[1] else 'SURVIVES'} {[x[:60] for x in m[1][:4]]}",flush=True)
