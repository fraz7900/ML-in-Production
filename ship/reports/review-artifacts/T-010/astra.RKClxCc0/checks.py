# Usage: python3 mutations.py HEAD_YAARIAN TEMP_BASE_YAARIAN
from pathlib import Path
import sys,shutil,subprocess
H,B=map(lambda x:Path(x).resolve(),sys.argv[1:])
D=Path(__file__).resolve().parent
auth='src/session/authController.ts'
store='src/session/sessionStore.ts'
graph='test-support/importGraph.ts'
def run(name,file,old,new,test='signOutPersistence'):
    app=B/'apps'/('run2-'+name)
    shutil.copytree(H/'apps/mobile',app,ignore=shutil.ignore_patterns('node_modules'))
    (app/'node_modules').symlink_to(H/'apps/mobile/node_modules',target_is_directory=True)
    path=app/file
    data=path.read_text()
    assert data.count(old)==1,(name,data.count(old))
    path.write_text(data.replace(old,new))
    with (D/('check-'+name+'.log')).open('w') as log:
        p=subprocess.run([B/'node_modules/.bin/jest','--runInBand',test+'.test.ts'],cwd=app,stdout=log,stderr=subprocess.STDOUT)
    result=(D/('check-'+name+'.log')).read_text()
    print(name,p.returncode,[s for s in result.splitlines() if 'Tests:' in s or '  ● ' in s][:3],flush=True)
run('pending',auth,'state: { kind: "signingOut", failed: false }','state: { kind: "signedOut" }')
run('register',auth,'if (this.view.state.kind === "signingOut") return; // never','// never')
run('immediate',auth,'this.update({ state: { kind: "signingOut", failed: false }','await Promise.resolve(); this.update({ state: { kind: "signingOut", failed: false }')
run('retry',auth,'&& state.failed)','&& !state.failed)')
run('intent',store,'await this.storage.setItem(CLEANUP_KEY, JSON.stringify(intent)).catch(() => undefined);','')
run('replay',store,'await this.completePendingCleanup();','')
run('delete',store,'if (sessionKey) await attempt(() => SESSION_KEY);','')
run('chat','src/SignedInApp.tsx','onBlocked={leaveChat}\n        />\n        {banner}\n      </View>','onBlocked={leaveChat}\n        />\n      </View>','sessionLifecycle')
for n,o,r in [('single','specifiers.push(node.moduleSpecifier.text);','if (!node.moduleSpecifier.getText().startsWith("\'")) specifiers.push(node.moduleSpecifier.text);'),('side','ts.isImportDeclaration(node) ||','(ts.isImportDeclaration(node) && node.importClause) ||'),('dynamic','node.expression.kind === ts.SyntaxKind.ImportKeyword ||','')]:
    run(n,graph,o,r,'parkedModules')
for n,s in [('singleApp',"import x from './src/viewmodel/consentSync';"),('sideApp','import "./src/viewmodel/consentSync";'),('dynApp','void import("./src/viewmodel/consentSync");')]:
    run(n,'App.tsx','export interface AppRootProps',s+'\nexport interface AppRootProps','parkedModules')
