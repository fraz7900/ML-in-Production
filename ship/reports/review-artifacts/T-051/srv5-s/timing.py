from run import run,scratch,sp,Path,time,os,sys
# Run each unchanged file separately so each gets a load reading.
files=sorted(s.name[:-8] for s in Path("services/backend/src").glob("lock-sites*.test.ts"))
assert len(files)==17 and "lock-sites" in files
failed=[]
cpu=sorted(os.sched_getaffinity(0))[-3]
print("Logical CPU",cpu,flush=True)
for name in files+["j5a-together"]:
    if run("clean-"+name,[name],cpu=cpu):failed.append(name)
# Share the very same core with three temporary CPU workers.
busy=[]
try:
    for n in range(3):
        busy.append(sp.Popen(["taskset","-c",str(cpu),sys.executable,"-c","import time\nstop=time.monotonic()+150\nwhile time.monotonic()<stop:pass"]))
    time.sleep(1)
    for i in range(1,3):
        assert all(p.poll() is None for p in busy)
        if run("loaded-"+str(i),["j5a-together"],cpu=cpu):failed.append("loaded-"+str(i))
finally:
    for p in busy:
        if p.poll() is None:p.terminate()
    for p in busy:p.wait()
    print("All three load workers ended",flush=True)
print("Failed:",failed,flush=True)
with (scratch/"drop.log").open("w") as log:
    sp.run(["node",str(scratch/"drop.mjs")],stdout=log,stderr=sp.STDOUT,check=True)
print((scratch/"drop.log").read_text())
if failed:sys.exit(1)
