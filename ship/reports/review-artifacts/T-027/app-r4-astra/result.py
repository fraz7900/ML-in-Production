from pathlib import Path
import json

root=Path(__file__).resolve().parent
base="bcc3633a8c4858bb0d69de24da83bdb90e32e82b"
out=[]
for name,head,summary in [
    ("unfriend-app","59219163a87faf9b95a10e84b1f5fd984403a7cf","Failure numbering, remount and recovery tests pass. 434/443 requires the planned profile slice for the actual offer."),
    ("ask-again-app","45facc108faa353f3795fd7eeaa39da76d6babb9","Both parent deltas preserved. Counts and revisit pass. 444 and 384 remain backlog.")]:
    out.append(dict(slice=name,head=head,base=base,verdict="PASS",summary=summary,findings=[]))
def finding(n,title,path,line,test,evidence,decision="Settled.",status="fixed",kind="new",severity="MINOR",part=0):
    out[part]["findings"].append(dict(id=f"F-T-027-{n}",severity=severity,status=status,file="projects/yaarian/apps/mobile/"+path,line=line,title=title,test=test,evidence="[ordinary mistake] "+evidence,decision=decision,**{"class":kind}))
signed="src/SignedInApp.tsx"
chat="src/screens/ChatScreen.tsx"
store="src/viewmodel/unfriend.ts"
test="__tests__/unfriend.test.ts"
for n in [441,433]:
    finding(n,"Cached list falsely confirms removal",signed,250,"delta.test.ts cached list x2 and zzProbe3O.test.ts Q4","After accepting into chat, failing reads and DELETE 503 leave uncertainty. A later list containing the ID removes the confirmation.",kind="regression" if n==441 else "new",severity="MAJOR" if n==441 else "MINOR")
for n in [431,442]:
    finding(n,"Stale history mark on remount",signed,240,"zzProbe3O.test.ts Q2 and delta.test.ts same scope","The first new list permits opening in one tap after refused and unclear removals, also after twelve earlier returns.",kind="regression" if n==442 else "new")
finding(432,"Silent history failure after recovery",chat,84,"zzProbe3O.test.ts Q3 and unfriend.test.ts 432","A 503 displays an error and a good read restores messages.")
for n in [434,443]:
    finding(n,"Profile remembers old friendship after success",store,107,"delta.test.ts revisit and zzProbe3O.test.ts Q5 visited and left","Success clears known friend even after a newer read. On #288 alone revisit is still red because ProfileScreen also remembers the old acceptance as asked at line 151. Both actual revisit probes pass in the planned stack including failed rereads.","Settled in stack. Ship #289 immediately after #288 as planned.",kind="regression")
finding(445,"Unallocated success fixture",test,246,"unfriend.test.ts closes the chat, drops","Both memories receive allocated positive numbers before removal.",kind="regression")
finding(446,"Missing send on recovery",test,593,"unfriend.test.ts 368 and delta.test.ts restored friend","A real tap issues one messages POST.")
finding(447,"Duplicate reads missed", "__tests__/unfriendAskAgain.test.ts",243,"unfriendAskAgain.test.ts 392 and zzProbe3O.test.ts Q5 read once","Counts are two including mount, three after resync.",part=1)
finding(444,"Conflict described as sent","src/screens/ProfileScreen.tsx",269,"delta.test.ts conflict and zzProbe3O.test.ts Q5 refused","Both probes still reproduce a sent line after conflict, late success and failed rereads.","Backlog per D-645 review brief.","accepted",part=1)
finding(384,"Neutral notice beside offer","src/screens/ProfileScreen.tsx",212,"Round 3 review record only","Excluded from this pass.","Backlog per D-644.","accepted","pre-existing",part=1)
if (root/"updates.py").exists():
    exec((root/"updates.py").read_text())
(root/"result.json").write_text(json.dumps(dict(slices=out),indent=2)+"\n")
