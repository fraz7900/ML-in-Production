"""Run from a scratch copy of apps/mobile, with P set to absolute projects/yaarian and git worktree ancestor."""
from pathlib import Path
from subprocess import run,check_output
import os,json
tests=['clientSync.acceptance','cleanupRecord','sessionScope','behaviour']
def test(name, pattern, files=tests):
    print('GROUP',name,flush=True)
    p=run([os.environ['P']+'/node_modules/.bin/jest','--json','--runInBand','--runTestsByPath',*['__tests__/'+x+'.test.ts' for x in files],'-t',pattern],stdout=-1)
    for f in json.loads(p.stdout)['testResults']:
        for a in f['assertionResults']:
            if a['status'] in ['passed','failed']: print(a['status'],a['title'],flush=True)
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
mutate('no close','A6a ',[(scope,'for (const item of this.objects.values()) item.close();','')])
mutate('no handler','A6d |5 a 401',[('api/client.ts','getToken: () => token, ...handlers','getToken: () => token')])
mutate('no bus','no view still',[('viewmodel/consentSync.ts','events?.subscribe','undefined?.subscribe')])
mutate('wrong tone','storage banner',[(ui,'tone={noticeTone}','tone="error"')])
mutate('stale save','older session',[('session/authController.ts','if (generation !== this.saveGeneration || this.token() !== sessionToken) return;','')])
mutate('skip drain','A6b |A6c |retrySignOut after',[(scope,'return this.scope?.drain() ?? Promise.resolve();','return Promise.resolve();')])
mutate('skip drain 401 close only','A6d |5 a 401',[(scope,'scope?.close();','')])
mutate('never arm drain timer','A6c ',[(scope,'stop = this.schedule(resolve, SIGN_OUT_DRAIN_MS);','resolve();')])
mutate('do not reuse scope resource','R2-5',[(scope,'if (existing !== undefined) return existing as T;', '')])
mutate('no unsubscribe','closing the scope unsubscribes',[('viewmodel/consentSync.ts','this.unsubscribe?.();','')])
mutate('no opened','opened.*runs',[('session/authController.ts','this.hooks.opened(session);\n      const generation','const generation')])
mutate('50 second deadline','A6c |A6b |drain waits for every',[(scope,'SIGN_OUT_DRAIN_MS = 5_000','SIGN_OUT_DRAIN_MS = 50_000')])
mutate('erase survivor','1 a non-owning', [('session/sessionStore.ts','endsLiveSession || (await this.sessionKeyHeldBy(cleanup.owners))','true')])
mutate('wildcard owner','2 a record with no owner', [('session/sessionStore.ts','const owners = unique([ending.sessionToken, ...kept]);','const owners = [];')])
mutate('corrupt record ignored','6 a record that does not parse', [('session/sessionStore.ts','if (!parsed.success) return ERASE_STORED_SESSION;', 'if (!parsed.success) return {...ERASE_STORED_SESSION,sessionKey:false};')])
