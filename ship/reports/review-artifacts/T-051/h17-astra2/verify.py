"""Run once from projects/yaarian with slot b. No changes to sources."""
import subprocess
import sys

codes=[]
for args in [
    ["bash","-n","infra/server/yaarian.sh"],
    ["npx","--no-install","tsc","--noEmit","-p","scripts/tsconfig.json"],
    ["npx","--no-install","eslint","scripts/server-command.test.ts"],
    ["python3","../../data/h17-review2/probes.py"]
]:
    print("running",*args,flush=True)
    result=subprocess.run(args)
    print("exit",result.returncode,flush=True)
    codes.append(result.returncode)
sys.exit(int(any(codes)))
