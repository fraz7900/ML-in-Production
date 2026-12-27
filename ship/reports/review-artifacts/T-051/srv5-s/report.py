from pathlib import Path
import re
d=Path(__file__).parent
out=[]
def row(log):
    raw=log.read_text()
    first=raw.splitlines()[0]
    match=re.search(r'exit=(\d+) reached=(\d+) ([\d.]+)s load ([\d.]+) -> ([\d.]+)',first)
    rc,markers,wall,start,end=match.groups()
    counts=re.search(r'Tests  (.*)',first)
    observed=counts[1].replace('|','/') if counts else "see log"
    case_ms=[int(x) for x in re.findall(r"^ [✓×] .*? (\d+)ms$",raw,re.M)]
    if log.stem.startswith(("clean-","loaded-","retry-")):
        assert markers=="0" and case_ms
        out.append(f"| {log.stem} | {observed} | {wall} | {max(case_ms)} | {start} → {end} |")
    else:
        assert int(markers)>0
        out.append(f"| {log.stem} | {markers} | {observed} | {wall} | {start} → {end} |")
out+=["## Clean runs", "", "Each row is a separate Vitest process pinned to logical CPU 13. Load is the host's one-minute average at start and end. Wall time includes process startup. Case durations include hooks. The two loaded runs shared that CPU with three busy processes started and stopped by timing.py.", "", "| Log | Tests | Wall s | Slowest case ms | Load |","|---|---|---:|---:|---|"]
clean=sorted(d.glob("clean-*.log"))+sorted(d.glob("retry-*.log"))+sorted(d.glob("loaded-*.log"))
for log in clean:row(log)
out+=["","## Differential and static checks","","| Log | Exit | Wall s | Load |","|---|---:|---:|---|"]
for name in ["compare","typecheck","lint","diff"]:
    line=(d/(name+".log")).read_text().splitlines()[-1]
    m=re.search(r'exit (\d+) ([\d.]+)s load \(([\d.]+),.* -> \(([\d.]+),',line)
    rc,wall,start,end=m.groups()
    assert rc=="0"
    out.append(f"| {name} | {rc} | {wall} | {float(start):.2f} → {float(end):.2f} |")
out+=["","## Faults and controls","","Each process loads one in-memory variant. Markers count executions at the changed statement. Skips come from the case filter. Red cases are expected for planted failures. The repeat-head and second-close runs are the unexpected passes in F-T-051-685. The hang-head observer deliberately asserts that Redis has disconnected after recording its status and closing remaining resources.","","| Log | Markers | Tests | Wall s | Load |","|---|---:|---|---:|---|"]
for log in sorted(d.glob("*.log")):
    if ' reached=' in log.read_text().splitlines()[0] and log not in clean:row(log)
(d/"runs.md").write_text("\n".join(out)+"\n")
