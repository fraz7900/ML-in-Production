import subprocess
from probe import compare_ready
from run import backend,root

path=backend/"src/app.ts"
original=path.read_bytes()
def source(rev):
    return subprocess.check_output(["git","show",rev+":"+str(path.relative_to(root))],cwd=root)
assert original==source("118a42a4193a3aeaa2e86473b58448aff9ef91bf")
try:
    path.write_bytes(source("b7ad045f8461a63cf2d5a1bc76cc241a73854a31"))
    compare_ready("baseline")
finally:
    path.write_bytes(original)
    assert path.read_bytes()==original
compare_ready("current")
