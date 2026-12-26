from pathlib import Path
import subprocess as sp,os,json,sys
root=Path.cwd()
here=root/"data/a7u-S"
app=root/"projects/yaarian/apps/mobile"
a="session/authController.ts"
p="screens/ProfileScreen.tsx"
s="screens/DiscoveryScreen.tsx"
w="viewmodel/safetyOutbox.ts"
r="viewmodel/askedRequests.ts"
x="SignedInApp.tsx"
F={}
def fault(k,file,old,new):
 assert (app/"src"/file).read_text().count(old)==1,k
 F[k]=dict(file=file,**{"from":old,"to":new})
fault("refresh",s,"          refreshDue.current = false;\n          void reread()", "          refreshDue.current = false;\n          void Promise.resolve()")
fault("busy",s,"        if (refreshDue.current && !browsing.current && pages.current === 1)","        if (refreshDue.current && pages.current === 1)")
fault("seq",r,"readSeq > (doneAt.get(api)?.get(id) ?? 0)","true")
fault("notify",r,"for (const fn of [...(listeners.get(api) ?? [])]) fn();","return;")
fault("tap",p,"startSendingAsked(api, profile.accountId);","")
fault("fail",p,"finishSendingAsked(api, profile.accountId, false);","")
fault("accepted",p,'if (mineOutgoing?.status === "accepted") {\n          rememberAsked(api, profile.accountId);','if (mineOutgoing?.status === "accepted") {')
fault("flight",r,"!(inFlight.get(api)?.has(id) ?? false)","true")
fault("scope",x,"close: () => clearAskedRequests(api)","close: () => undefined")
fault("sender",p,"!sending && (askedNow || listBlocked)","askedNow || listBlocked")
fault("reset",a,"this.questions = { out: 0 };","")
fault("settle",a,"qs.out -= 1;","this.questions.out -= 1;")
fault("overlap",a,"if (this.questions.out > 0) return;","")
fault("signout",a,"this.endDoubt();\n    this.sessionEpoch += 1;\n    this.ending","this.sessionEpoch += 1;\n    this.ending")
fault("close",w,"this.placeDraft.delete(key);","this.placeDraft.delete(key); this.scopedDrafts.clear();")
fault("panel","ui/ReportPanel.tsx","draftShownAt(target.accountId, place, draftScope)","draftShownAt(target.accountId, place)")
fault("fallback",w,"if (this.draft(accountId) === held.text)","if (true)")
fault("live",x,"<Notice text={reportNotice} live />","<Notice text={reportNotice} />")
fault("thanks",x,"setFormTick((t) => t + 1);","if (outbox.hasOpenForm()) setReportNotice(null); setFormTick((t) => t + 1);")
(here/"faults.js").write_text('module.exports='+json.dumps(F,indent=2))
for k in sys.argv[1:] or F:
 log=here/(k+".log")
 with log.open("w") as out:
  res=sp.run(["../../node_modules/.bin/jest","--config",str(here/"jest.config.js"),"--runInBand","--no-cache","--forceExit","__tests__/(a7u.*|a7sRound2|a7rSearchProfile).test"],stdout=out,stderr=sp.STDOUT,cwd=app,env=dict(os.environ,APPSIDE="1",FAULT=k))
 print(k,res.returncode,"put in" in log.read_text(),flush=True)
