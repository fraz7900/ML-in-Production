"""Run from worktree root after npm ci --ignore-scripts in projects/yaarian.
Uses only a fresh scratch directory. Clean data/t014-90a with agent-scratch-clean afterwards.
"""
from pathlib import Path
import os, subprocess, tempfile, re
root = Path.cwd()
s = root/'data/t014-90a'
s.mkdir(parents=True, exist_ok=True)
for k,d in dict(TMPDIR='tmp', npm_config_cache='npm',UV_CACHE_DIR='uv',PRE_COMMIT_HOME='precommit').items():
    (s/d).mkdir(exist_ok=True)
    os.environ[k]=str(s/d)
os.environ['NO_COLOR']='1'
base = Path(tempfile.mkdtemp(dir=s))
y = root/'projects/yaarian'
(base/'node_modules').symlink_to(y/'node_modules', target_is_directory=True)
p = base/'packages/shared'
def snapshot(rev):
    files=subprocess.check_output(['git','ls-tree','-r','--name-only',rev,'projects/yaarian/packages/shared','projects/yaarian/tsconfig.base.json'],text=True)
    for f in files.splitlines():
        dst=base/Path(f).relative_to('projects/yaarian')
        dst.parent.mkdir(parents=True,exist_ok=True)
        dst.write_bytes(subprocess.check_output(['git','show',rev+':'+f]))
def check(name):
    proc=subprocess.run([y/'node_modules/.bin/vitest','run','--maxWorkers=1'],cwd=p,capture_output=True,text=True)
    log=proc.stdout+proc.stderr
    (base/(name+'.log')).write_text(log)
    result=re.search(r'\bTests +([^\n]+)',log)
    assert result and (not proc.returncode or 'failed' in result[1]), name
    print(name,result[1],flush=True)
snapshot('4f5e9cd')
check('tests-first')
snapshot('9fc96af')
check('head')
calls=p/'src/calls.ts'
events=p/'src/signaling.ts'
for name,file,old,new in [
 ('state-string',calls,'...callFields, acceptedBy','...callFields, state: z.string(), acceptedBy'),
 ('id-string',calls,'...callFields, acceptedBy','...callFields, id: z.string(), acceptedBy'),
 ('loose',calls,'.strictObject({ ...callFields','.object({ ...callFields'),
 ('coerce',calls,'acceptedByThisSession: z.boolean','acceptedByThisSession: z.coerce.boolean'),
 ('required',calls,'z.boolean().optional()', 'z.boolean()'),
 ('false-any',calls,'call.acceptedByThisSession === undefined','!call.acceptedByThisSession'),
 ('same-party',calls,'  .refine(participantsDiffer, CALLER_CALLEE_MESSAGE)',''),
 ('window',calls,'  .refine(ringWindowIsValid, RING_WINDOW_MESSAGE)',''),
 ('call-action',calls,'action: z.enum','acceptedByThisSession: z.boolean().optional(), action: z.enum'),
 ('header',calls,'HEADER_VALUE = "2"','HEADER_VALUE = "3"'),
 ('accepted-event',events,'type: z.literal(type), callId','type: z.literal(type), acceptedByThisSession: z.boolean().optional(), callId'),
 ('ring-envelope',events,'type: z.literal("call.ringing"), call:', 'type: z.literal("call.ringing"), acceptedByThisSession: z.boolean().optional(), call:'),
 ('v2-envelope',events,'event.extend({ v: v2 })','event.extend({ v: v2, acceptedByThisSession: z.boolean().optional() })'),
]:
    source=file.read_text()
    a,b,c=source.rpartition(old)
    assert b
    file.write_text(a+new+c)
    check(name)
    file.write_text(source)
