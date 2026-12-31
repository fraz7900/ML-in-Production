from pathlib import Path
import shutil
import subprocess
import sys

scratch = Path(__file__).resolve().parent
yaarian = scratch.parents[1] / 'projects/yaarian'
source = yaarian / 'apps/mobile'
copy = scratch / 'apps/mobile'
copy.mkdir(parents=True, exist_ok=True)
for link in [scratch / 'node_modules', copy / 'node_modules']:
    if not link.exists():
        link.symlink_to(yaarian / link.relative_to(scratch), target_is_directory=True)
for directory in ['src', 'test-support', '__tests__']:
    shutil.copytree(source / directory, copy / directory, dirs_exist_ok=True)
for file in ['package.json', 'App.tsx', 'app.json', 'tsconfig.json']:
    shutil.copyfile(source / file, copy / file)
if 'first' in sys.argv:
    for name in ['src/SignedInApp.tsx','src/viewmodel/unfriend.ts','src/screens/ProfileScreen.tsx','src/screens/DiscoveryScreen.tsx','__tests__/unfriend.test.ts']:
        (copy / name).write_bytes(subprocess.check_output(['git','show','b29fe31a9:projects/yaarian/apps/mobile/'+name]))
evidence = Path('/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-027')
for reviewer, name in [('astra','chatReview'),('astra','phoneReview'),('opus','zzProbeO')]:
    file = name+'.test.ts'
    original = (evidence / ('app-r1-'+reviewer) / file).read_text()
    if name == 'phoneReview' and 'old' not in sys.argv:
        original = original.replace('    expect(reads).toBe(1);','    await q.online(); // session read in place of removed second read\n    expect(reads).toBe(1);')
    (copy / '__tests__' / file).write_text(original)
    if name == 'zzProbeO':
        extra = scratch / 'extra.ts'
        if extra.exists():
            harness = original.split('describe("what is said')[0]
            (copy / '__tests__' / 'extra.test.ts').write_text(harness + extra.read_text())
session = scratch / 'session.ts'
if session.exists():
    harness = (copy / '__tests__' / 'unfriend.test.ts').read_text().split('describe("the question"')[0]
    (copy / '__tests__' / 'session.test.ts').write_text(harness + session.read_text())
if 'old' in sys.argv:
    paths = subprocess.check_output(['git','diff','--name-only','2bff42b22','53306a527','--','projects/yaarian/apps/mobile/src'],text=True).splitlines()
    for path in paths:
        target = copy / Path(path).relative_to('projects/yaarian/apps/mobile')
        target.write_bytes(subprocess.check_output(['git','show','2bff42b22:'+path]))

