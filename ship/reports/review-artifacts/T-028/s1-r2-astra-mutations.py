"""Run from repository root after npm ci in projects/yaarian. Clean the printed path using agent-scratch-clean."""
from pathlib import Path
import subprocess,os,shutil,tempfile
root=Path.cwd()
y=root/'projects/yaarian'
(root/'data').mkdir(exist_ok=True)
tmp=Path(tempfile.mkdtemp(dir=root/'data',prefix='s1-mut-'))
print(tmp.relative_to(root),flush=True)
os.environ['TMPDIR']=str(tmp)
(tmp/'node_modules').symlink_to(y/'node_modules')
shutil.copytree(y/'packages/shared/src',tmp/'src')
shutil.copy(y/'packages/shared/package.json',tmp)
import sys
strong = "--strong" in sys.argv
if strong: shutil.copy(Path(__file__.replace("mutations.py","revision.test.ts")),tmp/"src")
cases=[
('control','consent','',''),
('zero','consent','z.int().min(1)','z.int().min(0)'),
('unsafe','consent','z.int().min(1)','z.number().min(1)'),
('coercion','consent','z.int().min(1)','z.coerce.number().int().min(1)'),
('missing consent','consent','revision: ResourceRevision.optional()','revision: ResourceRevision'),
('missing settings','consent','extend({\n  revision: ResourceRevision.optional()','extend({\n  revision: ResourceRevision'),
('consent passthrough','consent','.strictObject({\n    friendshipId: FriendshipId,\n    mine:', '.looseObject({\n    friendshipId: FriendshipId,\n    mine:'),
('settings strip','consent','CallSettingsUpdate = z.strictObject','CallSettingsUpdate = z.object'),
('PUT revision','consent','CallSettingsUpdate = z.strictObject({','CallSettingsUpdate = z.strictObject({ revision: ResourceRevision.optional(),'),
('mutual refine','consent','state.mine || !state.mutual','true'),
('warm refine','consent','state.warmedUp || !state.mine','true'),
('omit revision','consent','...(revision === undefined ? {} : { revision }),',''),
('undefined property','consent','...(revision === undefined ? {} : { revision })','revision'),
('hidden toggle leak','consent','{ revision }),','{ revision: !viewerEnabled && friendEnabled ? revision + 1 : revision }),'),
('settings envelope','signaling','z.strictObject({ ...envelope, type: z.literal("call_settings.updated")','z.object({ ...envelope, type: z.literal("call_settings.updated")'),
('event list','signaling','  "call_settings.updated",',''),
('consent event loses revision','signaling','state: CallConsentState','state: CallConsentState.transform(({ revision, ...s }) => s)'),
('consent event extra key','signaling','z.strictObject({ ...envelope, type: z.literal("consent.updated")','z.object({ ...envelope, type: z.literal("consent.updated")'),
('settings event nested extra','signaling','settings: CallSettingsState','settings: CallSettingsState.strip()'),
('settings event requires revision','signaling','settings: CallSettingsState','settings: CallSettingsState.required()'),
('missing settings payload','signaling','settings: CallSettingsState','settings: CallSettingsState.optional()'),
]
for name,mod,old,new in cases:
    f=tmp/'src'/f'{mod}.ts'
    base=f.read_text()
    assert old in base,name
    f.write_text(base.replace(old,new,1))
    p=subprocess.run(['node_modules/.bin/vitest','run'],cwd=tmp,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
    f.write_text(base)
    if ('229 passed' if strong else '226 passed') in p.stdout and p.returncode==0: result='pass'
    elif 'failed' in p.stdout and ('AssertionError' in p.stdout or 'ZodError' in p.stdout): result='killed'
    else: raise RuntimeError(p.stdout[-1500:])
    print(name,result,flush=True)
