"""A copy of look.sh with the proposed repairs of 1100 and 1101, only in this scratch folder, and the test beside it.
Tried and thrown away for 1102: `timeout -s KILL 40`. With uutils (Ubuntu 26.04) the KILL reaches only bash, not the group,
so even helpers that obey TERM stay behind and keep the lock."""
from pathlib import Path

HERE = Path(__file__).resolve().parent
YAARIAN = HERE.parents[1] / 'projects/yaarian'
text = (YAARIAN / 'infra/server/look.sh').read_text()
for old, new in [
    ('if ! exec 9>>"/run/lock/$project-look.lock" || ! flock',  # 1100: opened for reading, so that it can be another user's
     'lock="/run/lock/$project-look.lock"\n[ -e "$lock" ] || : >>"$lock"\nif ! [ -f "$lock" ] || ! exec 9<"$lock" || ! flock'),
    ('[[ ${authority%%/*} != *@* ]] || return 1', '[[ $authority != /* && ${authority%%/*} != *@* ]] || return 1'),  # 1101
]:
    assert text.count(old) == 1, old
    text = text.replace(old, new)
for name in ['infra/server', 'scripts']:
    (HERE / 'repaired' / name).mkdir(parents=True, exist_ok=True)
(HERE / 'repaired/package.json').write_text('{"type":"module"}\n')
(HERE / 'repaired/infra/server/look.sh').write_text(text)
(HERE / 'repaired/scripts/look.test.ts').write_text((YAARIAN / 'scripts/look.test.ts').read_text())
