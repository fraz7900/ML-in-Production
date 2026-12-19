# Run in the scratch ef70df6 apps/mobile after npm ci, build:shared and original tests.
from pathlib import Path
import subprocess
d = Path('__tests__')
src = (d/'clientSync.acceptance.test.ts').read_text()
def once(s,a,b):
    assert s.count(a)==1, a
    return s.replace(a,b)
def run(label,code,pattern,expected):
    path = d/('r2-'+label+'.test.ts')
    path.write_text(code)
    print('===',label,'expected exit',expected,flush=True)
    rc=subprocess.run(['../../node_modules/.bin/jest','--runInBand','--verbose','--runTestsByPath',str(path),'-t',pattern]).returncode
    print('exit',rc,flush=True)
    assert rc==expected,label
plain=once(src,'  let failure: unknown = null;', '  return check();\n  let failure: unknown = null;')
run('plain',plain,'.',1)
a8='expect(t.sync.getSnapshot().server?.mine).toBe(false));'
for label,statement,expected in [('error','{throw new TypeError("unrelated")});',1),('pass','expect(true).toBe(true));',1),('fail','expect(true).toBe(false));',0)]:
    run(label,once(src,a8,statement),'A8 ',expected)
run('missingGet',once(src,'t.gets[1]!.reject','t.gets.length = 1; t.gets[1]!.reject'),'A2 an ambiguous',1)
mount='return { friends, screen };'
for label,setup,pattern,expected in [
 ('mountClose','friends.reload(); const sock=mockSockets[0]!; sock.onStatus = s => {if(s==="closed") friends.reload()};','A3[ab] ',1),
 ('listenerOnly','AppState.addEventListener("change", () => {});','A3b ',1),
 ('realActive','AppState.addEventListener("change", s => {if(s==="active") friends.reload()});','A3b ',0),
 ('wrongEvent','AppState.addEventListener("change", () => {}); AppState.addEventListener("focus", () => friends.reload());','A3b ',0),
 ('asyncMount','AppState.addEventListener("change", () => {}); void later().then(() => friends.reload());','A3b ',0),
 ('realOpen','mockSockets[0]!.onStatus = s => { if(s==="open") friends.reload() };','A3a ',0)]:
    run(label,once(plain,mount,setup+' '+mount),pattern,expected)
run('ignoreEvent',once(plain,'t.sync.onEvent(consent(true));','void 0;'),'A8 ',0)
run('property',once(src,a8,'{ throw Object.assign(new Error("unrelated"), {matcherResult: undefined}); });'),'A8 ',0)
