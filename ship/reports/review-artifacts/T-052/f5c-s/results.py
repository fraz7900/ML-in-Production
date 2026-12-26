import json,sys
from pathlib import Path
here=Path(__file__).resolve().parent
source=Path("/home/fraz79/projects/paseo-trial-repo/data/reviews")
head="881de50994e081d73cc659ce3747d61458092f6f"
def write(task,summary,rows,additional=[]):
 old={}
 for file in [f"t{task}-f5-astra.json",f"t{task}-f5-opus.json",f"t{task}-f5b-opus.json"]:
  if (source/file).exists():
   for i in json.loads((source/file).read_text())["findings"]: old[i["id"]]=i
 findings=[]
 for ids,line,evidence,test in rows:
  for num in ids.split():
   item=old[f"F-T-{task}-{num}"].copy()
   item.update(line=line,evidence=item["evidence"].split("]")[0]+"] "+evidence,test=test,status="fixed")
   if "__tests__" in item["file"]:item["file"]="projects/yaarian/apps/mobile/__tests__/"+("f5cApp.test.ts" if num=="700" else "f5bApp.test.ts")
   if num=="753":item["title"]="Chat closes under a cover before the waiting thanks can be said (first half only)"
   if num=="700":
    item.update(status="open",line=294,title="The original m11 fault still passes the app tests for report memory")
   findings.append(item)
 if task=="048":
  gap=finding(762,"MINOR","new","ui/ReportPanel.tsx",229,"Covered profile test misses unconditional close and lost sent snapshot","Replacing closeAfterLateThanks with setOpen(false) only in quietLateThanks passes all 37 F5b and F5c tests. The profile probe fails three times with the fault. It loses the changed reason or words from view, and reopening an unchanged form enables a second send. All six controls pass without the fault.","faults.js snapshotSkip, marks.txt, snapshotSkip.log, profile.test.ts, profile.log, profileFault.log")
  gap["file"]="projects/yaarian/apps/mobile/__tests__/f5cApp.test.ts"
  additional.append(gap)
 result=dict(summary=summary.split()[0]+" Astra S, round 2 app delta 2763e844.."+head+". "+summary.split(" ",1)[1]+" Evidence in data/f5c-s/. Simulated React app only. No phone, screen reader, live services, full suite, typecheck or lint rerun.",findings=findings+additional)
 (here/f"t{task}.json").write_text(json.dumps(result,indent=2,ensure_ascii=False)+"\n")
def finding(n,severity,kind,file,line,title,evidence,test):
 return dict(id="F-T-048-"+str(n),severity=severity,**{"class":kind},status="open",file="projects/yaarian/apps/mobile/src/"+file,line=line,title=title,evidence="[ordinary mistake] "+evidence,test=test,decision=None)
task=sys.argv[1]
if task=="054":
 write(task,"PASS. All four scoped points fixed. The incoming line survives send failure. Both directions of acceptance suppress the offer and pending copy on revisit.",[
 ("190",243,"A1 retains the direction to Requests after the lost send, with no offer.","o/p_asked.test.ts A1, log-replay2.txt"),
 ("191",284,"Four R1 directions and held/failed combinations have falseLine=false. M7 confirms the neutral text.","o/p_last.test.ts R1, o/p_more.test.ts M7, log-replay2.txt"),
 ("192",590,"a7 and the equivalent of a11 with the new guard both fail their named tests, each loaded separately without cache.","old_a7.log, old_a11.log, faults.js, marks.txt"),
 ("201",153,"Incoming pending becomes neutral on acceptance. Removing ASKED_YOU_TEXT from that transition fails the regression test.","s/more.test.ts, q1.test.ts P7, log-replay2.txt, missIncoming.log")
 ])
if task=="052":
 write(task,"PASS. Both MAJOR sequences fixed. Warning follows the known friendship and the extra advice follows the reported message. 700 remains partly open at MINOR because the saved m11 and its description disagree. The three written F5c checks pass.",[
 ("671 662",372,"Both directions, slow or failed revisit, keep both lines through Block. The older concurrent read cannot undo acceptance. Suspension retains it and a fresh sign-in or later empty read removes it.","s/probe.test.ts, o/p_last.test.ts R1, o/p_more.test.ts M7, q1.test.ts P6, log-replay2.txt, none.log"),
 ("672",168,"The attempt map and success set are per message. The timeout restores advice until a late success, retry hides it until failure and a subsequent failure does not erase a success.","s/probe.test.ts, q1.test.ts P8, log-replay2.txt"),
 ("660",419,"Reopening, editing or changing reason on the reported message keeps advice hidden. Other messages and general forms retain it.","o/p_thanks.test.ts T4, q1.test.ts P8, log-replay2.txt"),
 ("661",23,"Each joining line has its own empty mount. The initial-filled mutation fails the Android test.","o/p_thanks.test.ts T5, o/p_more.test.ts M1, log-replay2.txt, b1_filledFromStart.log"),
 ("663 670",504,"The individual equivalents of b2, b4/during, b6, b7, n1 and n3/split all fail the corresponding tests.","marks.txt, f11_reportOnlyWarns.log, m1_noFlying.log, b1_filledFromStart.log, m8_generalNever.log, old_n1.log, old_n3.log"),
 ("700",266,"The three faults as described in F5c are caught independently. However the saved m11_onlyUnseen actually inserts !unseen, which omits unseen successes, the reverse of the written in-time case. That exact fault survives all 65 F5, F5b and F5c tests. P8 then restores advice after late success, and Q2 shows wrong advice in seeds 4 and 45. Require advice to stay absent after Back, delivery and reopen. Production works.","marks.txt, unkeyed.log, onlyLate.log, emptyAtHold.log, faults.js m11_onlyUnseen, m11full.log, q1.test.ts P8, q2.test.ts, log-replay2.txt, control.log")
 ])
if task=="055":
 write(task,"PASS. No delta harm found in calls, practice or landing in chat. Only SafetyPanel and SignedInApp subscribe to onSent. P9 leaves chat and makes two friendship reads at both base and head after late Block. The 11 targeted suites including p2LandByAnswer, callLayer, signedInAppCallLayer and signedInAppPractice passed (218 tests). See near.log, q1.test.ts P9, base.log and log-replay2.txt.",[])
if task=="048":
 write(task,"FAIL. All specified original sequences repaired. F-T-048-760 gates because a failed retry replays an already thanked receipt. The changed draft remains visible but disabled on both revisions. The 753 disposition covers only its first half.",[
 ("741",398,"Both timed out and reopened forms say thanks once. Back does not add another announcement or live line.","s/probe.test.ts, s/more.test.ts, log-replay2.txt"),
 ("742",277,"Two separately presented successful POSTs count 1 then 2. M5 and T3 pass alone after excluding previous tests’ spy counts.","s/probe.test.ts paired, o/p_more.test.ts M5, o/p_thanks.test.ts T3, isolate.log, log-replay2.txt"),
 ("730",89,"T1 and M3 wait for uncover. The line starts empty and only fills on uncover.","o/p_thanks.test.ts T1, o/p_more.test.ts M3, log-replay2.txt"),
 ("731",254,"Leaving via a tab presents the waiting thanks. Moving tabs after presentation does not repeat it.","o/p_thanks.test.ts T2, q5.test.ts, log-replay2.txt, none.log"),
 ("733 740",562,"All four draft mutations fail individually. d4 is the same fallback equality substitution as equal.","old_d1.log, old_d3.log, old_d4.log, old_d7.log, marks.txt"),
 ("750",235,"Q4a on both platforms, with failure or reopen, shows no thanks under the cover and exactly one after both are gone. The profile closes silently. See dual.test.ts for the real Underneath provider, since P2 captures the old cover flag.","q4.test.ts Q4a, q1.test.ts P1 and P2, log-replay2.txt, dual.test.ts, live.log, none.log"),
 ("751",433,"All four Q5 routes count one before and after moving. A fresh mount receives alreadySaid.","q5.test.ts, log-replay2.txt"),
 ("753",436,"P5 announces once after the covered chat disappears. The replacement receipt tests pass on both platforms. Only the first half was assigned.","q1.test.ts P5, log-replay2.txt, none.log")
 ],[
 finding(760,"MAJOR","regression","SignedInApp.tsx",277,"A failed Try again replays the one successful report receipt","F5b 741 and F5c require exactly one thanks per receipt. Report m1, Back, wait 31 s, tap Try again. Return 204 for the original POST, then 500 or timeout for the retry. iOS announcements go 1 to 2 at head versus 1 to 1 at base, with or without words. Android live line fills twice at head and once at base after the failed retry. SafetyOutbox.sendAgain at 468 treats deliveredAfter as a new sent event even on failure. The new fallback gives that event a fresh id and remounts the line. Suppress the duplicate report event on inherited success while preserving two real 204s and Block handling.","orders.test.ts retry ios, orders.log, base.log, live.test.ts, live.log, androidBase.log, marks.txt"),
 finding(761,"MINOR","pre-existing","ui/ReportPanel.tsx",350,"Late receipt disables sending a different draft","Send with words, wait 31 s, change the words and return 204 for the original report. With or without a cover the new words remain but Send report is disabled and no second POST is made. The late snapshot takes latestWords instead of the words sent. Same at base and head.","orders.test.ts changed words, orders.log, base.log")
 ])
