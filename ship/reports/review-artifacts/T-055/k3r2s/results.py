import json, pathlib, sys
p=pathlib.Path
root=p("/home/fraz79/projects/paseo-trial-repo")
base=root/"data/reviews"
old={}
for stem in ["t053-k3d1-opus","t053-k3d2-opus","t053-k3-astra","t055-b1-opus","t055-b1-astra"]:
 for f in json.loads((base/(stem+"-r1.json")).read_text())["findings"]:
  old[int(f["id"].split("-")[-1])]=f
def result(name,summary,rows):
 out=[]
 for n,status,file,line,evidence,probe,*new in rows:
  if new:
   severity,title=new
   f=dict(id=f"F-T-055-{n}",severity=severity,title=title,decision=None,**{"class":"new"})
   tag="[ordinary mistake]"
  else:
   f=old[n].copy()
   tag=f["evidence"].split("]")[0]+"]"
  f.update(status=status,line=line,evidence=tag+" "+evidence,test=probe)
  if file:f["file"]="projects/yaarian/services/backend/src/staff/"+file+".ts"
  if n in [81,126]:f["file"]="projects/yaarian/services/backend/README.md"
  titles={556:"m wraps ahead of a report that arrived while the last one was displayed",573:"Retrying a failed read loses the previous decision outcome",465:"Shrinking during confirmation permits a decision and a narrow redraw of the handle",574:"An empty first page can have a nonzero total in force",571:"Close and preserve can accept flags the reader never saw",550:"Empty bio inherits the previous decision at the confirmation prompt",548:"Changed notice omits the fact that changed",551:"The tests catch missing expected objects but can miss a missing end comparison",468:"Some report sentences can still change undetected",479:"Quoted constants are checked more closely than the confirmation itself"}
  if n in titles and status=="open":f["title"]=titles[n]
  if n==556:summary+=" Staff and lock-sites 741/741, typecheck clean. Both mutations loaded. The missing width guard failed 465, reverse navigation passed 12/12. Database dropped."
  out.append(f)
 target=p("data")/name
 target.write_text(json.dumps(dict(summary=summary,findings=out),indent=2,ensure_ascii=False)+"\n")
 print(target,[(f["id"],f["status"]) for f in out])
art="ship/reports/review-artifacts/T-053/k3r2s/"
def save(task,names):
 d=root/"ship/reports/review-artifacts"/task/"k3r2s"
 d.mkdir(exist_ok=True)
 for name in names.split():
  (d/name).write_bytes((p("data/k3r2s")/name).read_bytes())

