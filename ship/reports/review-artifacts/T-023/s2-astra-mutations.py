"""Run from a scratch copy of apps/mobile, with P set to absolute projects/yaarian and git worktree ancestor."""
from pathlib import Path
from subprocess import run,check_output
import os
tests=['clientSync.acceptance','cleanupRecord','sessionScope','behaviour']
def test(name, pattern, files=tests):
    print('GROUP',name,flush=True)
    p=run([os.environ['P']+'/node_modules/.bin/jest','--verbose','--runInBand','--runTestsByPath',*['__tests__/'+x+'.test.ts' for x in files],'-t',pattern])
    print('RESULT',name,p.returncode,flush=True)
def mutate(name,pattern,edits):
    old={}
    try:
        for file,before,after in edits:
            path=Path('src/'+file)
            data=path.read_text()
            old.setdefault(path,data)
            assert before in data,before
            path.write_text(data.replace(before,after,1))
        test(name,pattern)
    finally:
        for path,data in old.items(): path.write_text(data)
test('clean','A5d |A5e |A5f |A6[a-d] |R2-5|cleanup record merge|scope.owned|owned ConsentSync|5 and 6:|consent switch')
store=Path('src/session/sessionStore.ts')
auth=Path('src/session/authController.ts')
old={f:f.read_bytes() for f in [store,auth]}
try:
    for f in old: f.write_bytes(check_output(['git','show','origin/main:projects/yaarian/apps/mobile/'+str(f)]))
    test('main storage and controller with head harness','A5d |A5e |A5f |cleanup record merge|30[123] ',['clientSync.acceptance','cleanupRecord','s2-astra-storage'])
finally:
    for f,data in old.items(): f.write_bytes(data)
scope='sync/sessionScope.ts'
resource='sync/resource.ts'
ui='SignedInApp.tsx'
mutate('no close, no handler, no dedup, no event, wrong tone, stale save','A6a |A6d |R2-5|no view still|5 a 401|storage banner|older session',[
 (scope,'if (existing !== undefined) return existing;', ''),
 (scope,'for (const item of this.objects.values()) item.close();',''),
 ('api/client.ts','getToken: () => token, ...handlers','getToken: () => token'),
 ('viewmodel/consentSync.ts','events?.subscribe','undefined?.subscribe'),
 (ui,'tone={noticeTone}','tone="error"'),
 ('session/authController.ts','if (generation !== this.saveGeneration || this.token() !== sessionToken) return;','')])
mutate('skip drain','A6b |A6c |retrySignOut after',[(scope,'return this.scope?.drain() ?? Promise.resolve();','return Promise.resolve();')])
mutate('skip drain 401 close only','A6d |5 a 401',[(scope,'scope?.close();','')])
mutate('never arm drain timer','A6c ',[(scope,'stop = this.schedule(resolve, SIGN_OUT_DRAIN_MS);','resolve();')])
mutate('do not reuse scope resource','R2-5',[(scope,'if (existing !== undefined) return existing;', '')])
mutate('survival probes','A5d |closing the scope unsubscribes|opened\\(\\) runs|A6c ',[
 ('viewmodel/consentSync.ts','this.unsubscribe?.();',''),
 ('session/authController.ts','this.hooks.opened(session);\n      const generation','const generation'),
 (scope,'SIGN_OUT_DRAIN_MS = 5_000','SIGN_OUT_DRAIN_MS = 50_000')])
