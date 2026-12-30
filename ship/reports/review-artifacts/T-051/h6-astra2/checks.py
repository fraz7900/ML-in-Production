"""Run under review lock from projects/yaarian. Limit Node heap and run sequentially."""
import os
import subprocess
import sys

environment = dict(os.environ, NODE_OPTIONS='--max-old-space-size=768')
results = []
for cmd in [['npm','run','typecheck'],['npm','run','lint'],['bash','-n','infra/server/yaarian.sh']]:
    result = subprocess.run(cmd, env=environment)
    print(cmd,'exit',result.returncode,flush=True)
    results.append(result.returncode)
sys.exit(int(any(results)))
