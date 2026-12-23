from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import tempfile,shutil,subprocess
ya=Path("projects/yaarian").resolve()
root=Path(tempfile.mkdtemp(dir="data",prefix="pr198-")).resolve()
(root/'node_modules').symlink_to(ya/'node_modules',target_is_directory=True)
def run(which):
    cwd=root/which
    shutil.copytree(ya/'packages/shared/src',cwd/'src')
    (cwd/'package.json').write_text('{"type":"module"}')
    auth=cwd/'src/auth.ts'
    pre,sep,post=auth.read_text().partition('export const RenewSessionResponse =')
    assert sep and post.count('expiresAt: UtcTimestamp,')==1
    auth.write_text(pre+sep+post.replace('expiresAt: UtcTimestamp,','expiresAt: z.union([UtcTimestamp, z.iso.datetime({ offset: true })]),'))
    if which=='base-case':
        t=cwd/'src/contracts.test.ts'
        before=t.read_text()
        assert before.count(', "2026-12-25T12:00:00+02:00"')==1
        t.write_text(before.replace(', "2026-12-25T12:00:00+02:00"',''))
    result=subprocess.run([ya/'node_modules/.bin/vitest','run','--no-cache'],cwd=cwd,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
    (cwd/'results.txt').write_text(result.stdout)
    return which,result.returncode,result.stdout
with ThreadPoolExecutor(2) as pool:
    results=list(pool.map(run,['base-case','head-case']))
for which,rc,out in results: print(which,rc,out)
assert results[0][1]==0 and results[1][1]==1 and 'renews with the new expiry only' in results[1][2]
