"""Check how old and new U5 react to identical invalid consent probes."""
from pathlib import Path
from subprocess import check_output
folder=Path("projects/yaarian/services/backend/src/safety")
scratch=Path(__file__).resolve().parent/folder
for head,name in [("49bd974f5","prior"),("3b2861dbb","current")]:
    text=check_output(["git","show",f"{head}:{folder}/unfriend-privacy.test.ts"],text=True)
    old='ask("PUT", `/v1${path}/call-consent`, on)'
    assert text.count(old)==1
    new='ask("PUT", `/v1${path}/call-consent`, {...on,extra:true})'
    text=text.replace(old,new).replace("return replies;",'console.log(replies[6],replies.filter(r=>r.startsWith("404 ")).length);return replies;')
    (scratch/f"{name}-u5.test.ts").write_text(text)

