# Run like s2-astra-mutations.py in a scratch copy.
from pathlib import Path
import subprocess,os
for file,orig,mut,tests in [
 ('api/client.ts','if (response.status === HTTP_UNAUTHORIZED && spec.authenticated !== false && token !== null) this.options.onUnauthorized?.(token);','if (response.status === HTTP_UNAUTHORIZED) throw new ApiError("network",0);','A6d a 401 during|5 a 401'),
 ('session/authController.ts','await this.eraseStoredSession(null);','await this.eraseStoredSession(this.ending);','retrySignOut after'),
 ('session/authController.ts','if (erased.status === "fulfilled")','if (erased.status === "fulfilled" && (await drained) === undefined)','an ending that rejects'),
 ('sync/sessionScope.ts','return generation === this.count && this.phase !== "closed" ? apply() : undefined;', 'return apply();','a guard stops applying')]:
    path=Path('src')/file
    text=path.read_text()
    assert orig in text
    print('mutation',file,orig,'=>',mut,flush=True)
    try:
        path.write_text(text.replace(orig,mut,1))
        print('jest status',subprocess.run([os.environ['P']+'/node_modules/.bin/jest','--runInBand','--testTimeout=12000','clientSync.acceptance.test.ts','sessionScope.test.ts','-t',tests]).returncode,flush=True)
    finally: path.write_text(text)
