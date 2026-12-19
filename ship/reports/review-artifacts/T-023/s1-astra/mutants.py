# Run with python3 in an archived, disposable 08d4877 apps/mobile after npm ci and build:shared.
from pathlib import Path
import subprocess
resource = Path("src/sync/resource.ts")
store = Path("src/session/sessionStore.ts")
cases = [
    ("last-only", resource, "this.hints.every((hint) => this.spec.same(hint, reply))", "this.spec.same(this.hints.at(-1)!, reply)"),
    ("ignore-disagreement", resource, "this.hintCut = this.seq;\n    this.emit();", "this.hints = [];\n    this.emit();"),
    ("warning", store, "await this.storage.setItem(SESSION_KEY, JSON.stringify(valid));", 'await this.storage.setItem(SESSION_KEY, JSON.stringify(valid)); throw new Error("simulated warning after write");'),
    ("transient", resource, "this.hintCut = this.seq;\n    this.emit();", """this.hintCut = this.seq;
    const old = this.confirmed;
    if (this.uncertain) this.confirmed = event;
    this.emit();
    this.confirmed = old;"""),
    ("ignore-contrary", resource, "this.confirmed = fresh;", """if (!this.hints.length || this.hints.some(hint => this.spec.same(hint, fresh))) this.confirmed = fresh;"""),
]
for name, path, old, new in cases:
    src = path.read_text()
    assert src.count(old)==1
    try:
        path.write_text(src.replace(old,new))
        for files in [['clientSync.acceptance','consentSync','resource.test','cleanupOwnership','behaviour.test']] + ([['stronger.test']] if name in ('transient','ignore-contrary') and Path('__tests__/stronger.test.ts').exists() else []):
            result = subprocess.run(['../../node_modules/.bin/jest','--runInBand',*files],capture_output=True,text=True)
            print(name,files[0],result.returncode,flush=True)
            print(*[line for line in (result.stdout+result.stderr).splitlines() if '●' in line or line.startswith(('Tests:', '    >','FAIL'))],sep='\n',flush=True)
    finally:
        path.write_text(src)
