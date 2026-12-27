from pathlib import Path
import subprocess as sp,os,time
scratch=Path(__file__).resolve().parent
os.chdir(scratch.parents[1]/"projects/yaarian")
for label,cmd in [('compare','node ../../data/srv5-s/compare.mjs'),('typecheck','npm run typecheck'),('lint','npm run lint'),('diff','git diff --check a047413e HEAD')]:
    start=time.monotonic()
    load=os.getloadavg()
    with (scratch/(label+".log")).open('w') as out:
        r=sp.run(cmd.split(),stdout=out,stderr=sp.STDOUT)
        summary=f"{label} exit {r.returncode} {time.monotonic()-start:.2f}s load {load} -> {os.getloadavg()}"
        print(summary,file=out)
        print(summary,flush=True)
