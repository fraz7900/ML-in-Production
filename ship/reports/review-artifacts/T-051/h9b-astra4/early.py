"""From the worktree root under lock b, python3 -B -u data/h9b-review4/early.py.
Use the DEBUG schedule as in the new test, with and without a scheduling
pause before assigning the PID. Inspect the actual calls and wrapper exit.
"""
from pathlib import Path
import importlib.util

here = Path(__file__).resolve().parent
prev = Path('/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-051/h9b-opus3/probe.py')
spec = importlib.util.spec_from_file_location('probe',prev)
probe = importlib.util.module_from_spec(spec)
spec.loader.exec_module(probe)
probe.HERE = here
look = here.parents[1] / 'projects/yaarian/infra/server/look.sh'
failures = []
for timer in ['timeout','gnutimeout']:
    w = probe.World(project='yaarian-set-rev9-astra4',tools=probe.with_timeout(timer))
    try:
        for line in [169,172]:
            for pause in [0,.4]:
                w.service.calls.clear()
                hook = w.dir/'early'
                mark = w.dir/'mark'
                mark.write_text('')
                send = 'if [[ $LINENO == %d ]]; then echo sent > "$HOME/mark"; kill -TERM $$; fi' % line
                delay = 'if [[ $LINENO == 172 ]]; then trap - DEBUG; sleep 0.4; fi' if pause else ':'
                hook.write_text("trap '"+send+"; "+delay+"' DEBUG\n")
                result = w.run(look=look,env={'PATH':str(w.dir)+':/usr/bin:/bin','HOME':str(w.dir),'BASH_ENV':str(hook)})
                assert mark.read_text().strip()=='sent'
                probe.show((timer,line,pause),result,w)
                if result['code']==0 or w.service.calls:
                    failures.append((timer,line,pause))
    finally:
        w.service.http.shutdown()
        w.service.http.server_close()
        w.folder.cleanup()
assert not failures,failures
