import json,pathlib,subprocess
d=pathlib.Path(__file__).resolve().parent
head="bc70285ab964994adf1fca5b07679b69b3bb9b79"
assert subprocess.check_output(["git","rev-parse","HEAD"],text=True).strip()==head
def write(n,msg,items=[],v="PASS"):
 r=dict(head=head,verdict=v,summary=f"{v}. Astra S, 74e78f36..{head}. {msg} See data/f5e-s/. Simulated app only. No device, real speech, live services or full suite.",findings=items)
 (d/f"t{n}.json").write_text(json.dumps(r,indent=2)+"\n")
write("055","No old or new finding. No change to call or practice gates, chat landing or Block handling. The 234 focused tests include callLayer, signedInAppCallLayer, signedInAppPractice and p2LandByAnswer (near.log).")
def fixed(id,line,title,detail,test,level="MAJOR",kind="regression",file="src/viewmodel/safetyOutbox.ts"):
 return dict(id="F-T-"+id,severity=level,status="fixed",file="projects/yaarian/apps/mobile/"+file,line=line,title=title,evidence="[ordinary mistake] "+detail,test=test,decision=None,**{"class":kind})
receipt=fixed("048-780",174,"Waiting receipt lost on same-session rebuild","Both AppRoot rebuild and lifted 403 retain the receipt through the same outbox. The unchanged eight cases show one iOS announcement or one Android live fill with the line visible after retry failure or timeout. The four no-retry cases also pass.","receipt.test.ts, remount.ts, receipt.log, near.log")
observations={
"741":"The 30 s and reopened form cases each thanked once through Back.",
"742":"T3 and the two-acceptance test counted one then two.",
"730":"T1 and the update cover checks deferred until uncover.",
"731":"T2 presented on leaving by tab. Removing tab cleanup failed the committed test.",
"733":"The draft identity tests passed. Neither draft comparison changed.",
"740":"The collapsed-card Close case passed with the identical replacement intact.",
"750":"Late under-cover acknowledgements passed the F5c form cases.",
"751":"Changing chats after presentation did not repeat the announcement.",
"753":"P5 announced once after the covered chat disappeared. First half only.",
"760":"Failed retries kept a single announcement on both platforms.",
"762":"The edited and unchanged covered profile cases passed.",
"671":"R1 retained both warnings on held and failed revisits.",
"662":"R1 blocked once with both warnings in either request direction.",
"672":"P8 tracked the message through failure, retry, late success and another failed send.",
"660":"T4 kept advice on the other message and hid it on the reported one across edits and reopening.",
"661":"T5 and the Android joining-line case passed.",
"663":"The Block and farewell tests passed. Neither component changed.",
"670":"The in-flight and split notice cases passed.",
"700":"P8 and the committed F5d case retained late success across reopening.",
"190":"A1 retained the incoming request after send failure.",
"191":"R1 showed no false pending line on any of four revisits.",
"192":"The failed-send tests passed. The relevant guards are unchanged.",
"201":"The incoming-to-accepted probe and F5b case kept the neutral line."
}
def prior(n):
 items={}
 for v in ["c","d"]:
  f=pathlib.Path("/home/fraz79/projects/paseo-trial-repo/data/reviews")/f"t{n}-f5{v}-astra.json"
  for i in json.loads(f.read_text())["findings"]:
   if i["status"]!="fixed":continue
   i["evidence"]=i["evidence"].split("]")[0]+"] "+observations[i["id"][-3:]]
   i["test"]="data/f5e-s/near.log, old.log, saved.log. Earlier evidence in data/f5"+v+"-s/."
   items[i["id"]]=i
 return list(items.values())
write("054","190, 191, 192 and 201 stay fixed. A1 retains their request on failure. R1 sees the warning without a false pending message in either direction even with held or failed reads. P6 and P7 exercise session and list changes.",prior("054"))
write("052","671 and 662, 672 and 660, 661, 663 and 670, 700 stay fixed. R1, T4, T5, P6 and P8 confirm friend memory, warning and per-message advice through timeout, retry, successful send and later failure.",prior("052"))
profile=fixed("048-790",431,"A failed or stalled profile read suppresses an accepted report's thanks on the uncovered screen","F5e Said and F5c 750 require the app to draw and announce once when the form and cover are gone. Send m1, Back, rebuild AppRoot with the same store or lift suspension. Fail GET /v1/me/profile with 500 or leave it pending. Return 204 for the report while the rebuilt app is listening. Both platforms get unseen=true. Base shows and announces once on the wait screen. Head has id 1 still unsaid, zero announcements or live fills and no visible thanks even 120 simulated seconds later. The error screen is idle and uncovered. Only a successful profile read releases it, which may never happen. Allow the existing banner to present a waiting receipt independently of profile availability and retain the once-only guard across the transition.","data/f5e-s/check.test.ts, remount.ts, check.log, checkbase.log, run.py, marks.txt",file="src/SignedInApp.tsx")
profile["status"]="open"
profile["test"]="data/f5e-s/wait.test.ts, wait.log, waitbase.log, "+profile["test"]
profile["evidence"]+=" The 403 control retries the failed profile and signs out with zero thanks at head versus one on base. Removing only the profile condition fails 12 visibility checks after a fast load. Preserve the banner across that transition."
write("048","780 fixed. All 17 committed F5e cases pass. 790 gates. A report accepted after rebuild is never acknowledged on an uncovered profile error or indefinitely loading screen. Six head failures pass on base. The two overlapping-screen controls fail only on base.",prior("048")+[receipt,profile],"FAIL")
