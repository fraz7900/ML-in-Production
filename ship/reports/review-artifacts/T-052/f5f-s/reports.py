import json,pathlib,subprocess,sys
d=pathlib.Path(__file__).resolve().parent
old=pathlib.Path("/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/f5e-s")
head="637021c2b494def8f41ff0538d9112523d5ab50e"
base="bc70285ab964994adf1fca5b07679b69b3bb9b79"
assert subprocess.check_output(["git","rev-parse","HEAD"],text=True).strip()==head
assert "208 passed" in (d/"near.log").read_text()
assert "30 passed" in (d/"saved.log").read_text()
assert "17 passed" in (d/"new.log").read_text()
summaries={
"052":"Block warnings, report advice, and deletion behavior remain intact in this delta. The setup deletion question holds the receipt until Keep my account. The storage notice follows the current text across setup, tabs and chat and clears on save. It is a plain Notice on both revisions.",
"054":"No change to request, profile friendship or pending state handling. Focused F5 suites pass. No new issue in these paths.",
"055":"No change to the call and practice gates, or chat landing logic. Focused callLayer, signedInAppCallLayer, signedInAppPractice and p2LandByAnswer pass. The transient banner on chat changes is recorded under T-048.",
"048":"790 fixed. 30 saved cases pass, including the eight failures on base. All 17 new cases pass. Two timing differences in the simulated UI are minor. No repeated speech or lasting stale line observed."
}
for task in sys.argv[1:]:
 name="t"+task+".json"
 prev=json.loads((old/name).read_text())
 assert prev["head"]==base
 findings=prev["findings"]
 for f in findings:
  if f["id"]=="F-T-048-790":
   f.update(status="fixed",evidence="[ordinary mistake] Unchanged 403, failed, held and late403 cases on iOS and Android failed on base and passed at head. A stalled or failed profile no longer prevents the one acknowledgement. The 17 F5f cases also check retention after recovery and setup.",test="data/f5f-s/{wait.test.ts,check.test.ts,remount.ts,saved.log,saved-base.log,new.log}")
  else:
   assert f["status"]=="fixed"
   f["evidence"]+=" Prior finding carried from F5e. No reversal found in this delta."
   f["test"]="data/f5f-s/near.log. F5e evidence archived in f5e-s/"+name+" under "+f["id"]+"."
 if task=="048":findings.extend(json.loads((d/"differences.json").read_text()))
 gates=[f for f in findings if f["status"]!="fixed" and f["class"] in ("new","regression") and f["severity"] in ("MAJOR","BLOCKER")]
 verdict="FAIL" if gates else "PASS"
 result=dict(head=head,verdict=verdict,summary=f"{verdict}. Astra S F5f, {base[:8]}..{head}. "+summaries[task]+" See data/f5f-s/README.md and near.log (208 tests). Simulated app only. No device, native speech, live services or full suite.",findings=findings)
 (d/name).write_text(json.dumps(result,indent=2)+"\n")
 print(name,verdict,len(findings))
