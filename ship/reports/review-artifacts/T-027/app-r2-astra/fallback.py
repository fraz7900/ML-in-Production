from pathlib import Path
import subprocess
mobile=Path(__file__).resolve().parent/'apps/mobile'
profile=mobile/'src/screens/ProfileScreen.tsx'
suite=mobile/'__tests__/f5bApp.test.ts'
saved=profile.read_text()
original=suite.read_text()
def old(path):
    return subprocess.check_output(['git','show','2bff42b22:projects/yaarian/apps/mobile/'+str(path.relative_to(mobile))],text=True)
for revision in ['round1','round2']:
    try:
        before=old(profile) if revision=='round1' else saved
        target='() => isKnownFriend(askedKey, profile.accountId)'
        assert before.count(target)==1
        profile.write_text(before.replace(target,'() => false'))
        suite.write_text(old(suite) if revision=='round1' else original)
        result=subprocess.run(['npm','test','--','--runInBand','--runTestsByPath','__tests__/f5bApp.test.ts','-t','known friend .* revisit'],cwd=mobile,text=True,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,timeout=100)
        print(revision,result.returncode,result.stdout[:1050],result.stdout[-300:])
    finally:
        profile.write_text(saved)
        suite.write_text(original)

