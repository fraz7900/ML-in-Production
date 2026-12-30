from pathlib import Path
import subprocess, sys
root = Path(__file__).resolve().parent
ya = root.parents[1] / 'projects/yaarian'
source = (ya/'infra/server/yaarian.sh').read_text()
table = (ya/'scripts/server-command.test.ts').read_text()
# Keep the table in the assigned scratch area. Only the paths differ.
test = root/'table.mts'
script = root/'mutant.sh'
table = table.replace('../../../data/h6/', './table-cases/').replace('../infra/server/yaarian.sh','./mutant.sh')
test.write_text(table)
changes = [
('baseline','',''),
('ignore stop check','[[ $c_state == @(none|exited|created|dead) ]]','true'),
('allow no','[[ $line == "-- back: yes" ]]','[[ $line == "-- back:"* ]]'),
('keep pending','  untag pending\n}', '  :\n}'),
('no stop at all','limit=90 compose stop backend >/dev/null || return 1','return 0'),
('no restart limit','((c_restarts < max_restarts))','true'),
('wrong readiness','&& serving && return 0','&& return 0'),
('back skips prior tag','|| tag "$ready" previous\n  untag pending','|| true\n  untag pending'),
('no deploy check','line_of "$files" "$one" >/dev/null ||','true ||'),
]
for number in map(int,sys.argv[1:]):
    title, old, new = changes[number]
    assert not number or source.count(old)==1
    script.write_text(source.replace(old,new))
    try:
        p = subprocess.run([ya/'node_modules/.bin/tsx',test],cwd=ya,capture_output=True,text=True)
        print(number,title,p.returncode,flush=True)
        lines = (p.stdout+p.stderr).splitlines()
        selected = [l for l in lines if '✖' in l or 'not ok' in l or 'tests ' in l or 'fail ' in l]
        print('\n'.join(selected[:12] or lines[-12:]),flush=True)
    finally:
        script.write_text(source)
