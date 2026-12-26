from pathlib import Path
import json,re,subprocess
d=Path("data/f5-s")
art=Path("/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052")
assert subprocess.check_output(["git","rev-parse","HEAD"],text=True).strip()=="2763e844858103471bc875ec55d253e3600b8046"
for name in ["q/empty","q/friends","q/once","q/real","q/o_report","q/o_more","q/o_landing","q/o_profile","o/lift","o/session","o/remount","draft","q/n_profile","q/n_report"]:
    rel=name+".test.ts"
    assert (d/rel).read_bytes()==(art.parent/"T-051"/("a7u-o" if name.startswith("q/n_") else "a7u-s")/rel).read_bytes()
print("14 original probes unchanged")
section=(art/"e6-design.md").read_text().split("## 7. The true sentences")[1].split("## 8.")[0]
parts=re.findall('"([^"]+)"',section)
src=Path("projects/yaarian/apps/mobile/src/viewmodel")
delete=(src/"deletionTexts.ts").read_text()
before=re.findall('^  "(.+)",$',delete,re.M)
after=delete.split("  `")[-1].split("`;")[0].replace("\\n"," ").replace("${dateOf(eraseBy)}","[date]")
block=re.findall('BLOCK_(?:CHAT|REPORT_FIRST)_TEXT = "(.+)";',(src/"block.ts").read_text())
assert " ".join(before)==" ".join(parts[:6])
assert after==parts[6] and " ".join(block)==parts[7]
print("E6 section 7 exact",len(before),after,block)
for task in ["048","052","054","055"]:
    result=json.loads((d/("t"+task+".json")).read_text())
    gate="PASS"
    for f in result["findings"]:
        assert f["id"].startswith("F-T-"+task+"-") and f["decision"] is None and type(f["line"])==int
        assert f["evidence"].startswith(("[missing context]","[ordinary mistake]"))
        assert 1<=f["line"]<=len(Path(f["file"]).read_text().splitlines())
        if f["severity"] in ("MAJOR","BLOCKER") and f["status"]!="fixed" and f["class"] in ("new","regression"):gate="FAIL"
    assert result["summary"].startswith(gate)
    print(task,gate,len(result["findings"]))

