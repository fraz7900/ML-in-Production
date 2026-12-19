"""Adapt the original observe.py markers to the revised send helper and earlier route failure. Run after replay.py."""
from pathlib import Path
runner=Path(__file__).with_name(Path(__file__).name.replace('-observe','-replay'))
exec(runner.read_text().rsplit('failed=[]',1)[0].replace("('AssertionError',","('OBSERVED','AssertionError',"))
src=(archive/'observe.py').read_text()
observations=eval(src.split('for case,marker,statement in ',1)[1].split(']:\n',1)[0]+']')
for case,marker,statement in observations:
    dest=work/case
    source=next(p for p in (base/'data').glob('*/'+case) if p.parent!=work and (p/'scripts').is_dir())
    shutil.copytree(source,dest,symlinks=True)
    path=dest/'scripts/e2e-consent-call.ts'
    if case=='route':marker='for (const suffix of ['
    s=path.read_text()
    assert s.count(marker)==1
    path.write_text(s.replace(marker,statement+'\n    '+marker))
    assert run(case,['node','--import','tsx','scripts/e2e-consent-call.ts'],dest)==1
