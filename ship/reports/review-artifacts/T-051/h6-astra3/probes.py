"""Run from projects/yaarian. All generated sources live beside this script."""
from pathlib import Path
from subprocess import run
import sys

scratch = Path(__file__).resolve().parent
original = Path('infra/server/yaarian.sh').resolve()
table = Path('scripts/server-command.test.ts').read_text()
table = table.replace('../../../data/h6/', './').replace('../infra/server/yaarian.sh', original.as_uri())
extra = table.split('describe("yaarian.sh"')[0] + (scratch/'probes.ts').read_text()
(scratch/'extra.test.mts').write_text(extra)
args = ['npx','--no-install','tsx','--test']
print("Additional assertions", flush=True)
print("additional exit",run(args+[str(scratch/'extra.test.mts')]).returncode, flush=True)
# Restrict to the relevant stock test by name for each fault. Run whole table for a survivor.
faults = [
    ('[[ $text != "-- back: yes" ]] || continue','continue','back past .*no.*$'),
    ('why="migration_changed:', 'continue; why="migration_changed:', 'a changed migration that is not applied'),
    ('why="migration_mixed:', 'continue; why="migration_mixed:', 'no mixed line'),
    ('ask_database locked || fail', 'ask_database || fail','a migration that commits while the server stops'),
    ('[[ -z $live ]] || mark "$live"',':','what serves, but :live says another'),
    ('max_restarts=3','max_restarts=4','three restarts of the new one'),
]
for number,(a,b,title) in enumerate(faults,1):
    source=original.read_text()
    assert source.count(a)==1
    mutant=scratch/'mutant.sh'
    mutant.write_text(source.replace(a,b))
    test=scratch/'mutant.test.mts'
    test.write_text(table.replace(original.as_uri(),mutant.as_uri()))
    print('Fault',number,title,flush=True)
    result=run(args+['--test-name-pattern',title,str(test)])
    print('fault exit',result.returncode,flush=True)
    if not result.returncode:
        print('whole table exit',run(args+[str(test)]).returncode,flush=True)
    mutant.write_text(source)
