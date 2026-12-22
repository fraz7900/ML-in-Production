"""Builds two scratch checks: (1) 1961 margin: 1 s and 2 s of extra delay inside the pause; (2) the plain viewer v3 ON baseline."""
import os
import subprocess

B = '/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-172-review-opus/data/f1941'
for name, rev, ms in (('slow1', 'HEAD', 1000), ('slow2', 'HEAD', 2000), ('oldslow1', 'c455704', 1000)):
    d = f'{B}/{name}'
    os.makedirs(d, exist_ok=True)
    subprocess.run(['tar', '-xf', f'{B}/{rev}.tar', '-C', d, '--strip-components=2'], check=True)
    for link in ('node_modules', 'packages'):
        if not os.path.lexists(f'{d}/{link}'):
            os.symlink(os.readlink(f'{B}/head/{link}'), f'{d}/{link}')
    p = f'{d}/services/backend/src/consent-v3-dispatch-schedules.test.ts'
    s = open(p).read()
    a = "      expect(paused).toBe(true);\n      release();\n      const sent = await fenceFrames(v, frames, before);"
    assert s.count(a) >= 1, name
    s = s.replace(a, f"      await new Promise(r => setTimeout(r, {ms}));\n" + a)
    open(p, 'w').write(s)

BASE = '''
  it("baseline: friend ON first, then the viewer's plain v3 ON (no legacy rise involved)", async () => {
    const w = await world("yaarian.v2");
    expect((await legacy(w.id, w.v, false)).statusCode).toBe(200);
    expect((await legacy(w.id, w.f, true)).statusCode).toBe(200);
    await app.notice.drain();
    await new Promise(r => setTimeout(r, 200));
    const [frames, pushed] = [w.rises().length, sent.length];
    expect((await w.v3(w.v, true)).statusCode).toBe(200);
    await new Promise(r => setTimeout(r, 200));
    await app.notice.drain();
    await new Promise(r => setTimeout(r, 200));
    record("baseline viewer plain v3 ON, v2 socket", { frames: w.rises().slice(frames),
      pushes: sent.slice(pushed).filter(p => p.endsWith(w.v.accountId)).length });
  });
'''
p = f'{B}/lost.test.ts'
s = open(p).read()
mark = '  for (const table of ["pair_notice", "consent_owners"]) {'
if 'baseline:' not in s:
    assert s.count(mark) == 1
    s = s.replace(mark, BASE.lstrip('\n') + '\n' + mark)
    open(p, 'w').write(s)
for v in ('head', 'parent'):
    open(f'{B}/{v}/services/backend/src/f1941-lost.test.ts', 'w').write(s)
print('ok')
