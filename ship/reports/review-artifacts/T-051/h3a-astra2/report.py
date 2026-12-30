"""Assemble verified evidence from this worktree and preserve round-one IDs."""
from pathlib import Path
import json
s=Path(__file__).resolve().parent
a=Path('/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-051')
prior=[]
for name in ['h3a-opus','h3a-astra']:
    prior.extend(json.loads((a/name/'result.json').read_text())['slices'][0]['findings'])
cases={
831:(32,'signals.py hup-err@1 no-script no-docker, cleanup.py full','PTY closed after readiness and stdout sent to /dev/full separately. Neither retained resources. Missing programs reported before setup.'),
832:(58,'real.py, first-start.sh, second-start.sh','Mode 0600 prevented initialization. Health queries failed with exit 2 and the backend stayed Created even after chmod. The documented manual SQL repair made all three healthy.'),
833:(41,'real.py, leaks.sh, leaks.txt','Test client saw type, syntax, constraint and raised errors. No marker appeared in the three logs.'),
834:(247,'round.py, healthz.txt, pg-norestart.txt, trust.txt, logs-10g.txt','The four original mutations now fail the probe, restart, wrong-password and size checks respectively. Dependency ordering was a timing observation outside those four.'),
835:(12,'config-probes.sh, real.py, config-new.txt','Direct Compose still takes shell values. The README function ignored conflicting project, image, passwords and ports and started the intended services.'),
836:(27,'real.py, config-old.txt, staff.txt, erase.txt, password.txt, rotated.txt','Used the logs, role repair, PTY staff, erase check and hidden password prompts. Rotation and restart passed. Both lists cover the requested items including one instance and loopback.'),
837:(411,'signals.py c-main-up, slow-stop.sh','Ctrl-C during start printed the minute warning and cleaned up.'),
838:(442,'cleanup.py killed, killed.txt','Killed after readiness. The displayed down command removed three containers and one network. Verified the advertised folder and mode 0600.'),
839:(84,'real.py, config-new.txt','Rendered backend pull_policy was never. All starts explicitly used --pull never.'),
846:(29,'F-T-051-846.sh via real.py, 846.txt, leaks.txt','The bound integer conversion failed at the client. No wrong_type_marker in logs. Successful health checks added no log lines over 12 seconds.'),
847:(58,'F-T-051-847-848.py interrupt, interrupt.txt','SIGINT 150 ms after backend stop yielded the stop notice and exit 1. No final success line, containers, network or settings remained.'),
848:(424,'F-T-051-847-848.py missing, missing.txt','With Docker alone on PATH the script reported missing script and made nothing.'),
849:(18,'prepare.py, fresh/ then bash ../F-T-051-849.sh','In an isolated source copy without shared/dist and with linked local dependencies, the original reproduction built shared first and completed all checks, exit 0, project yaarian-set-try-f33dfc30.'),
850:(12,'F-T-051-850.py, addresses.py, real.py','Published and client ports followed each other. Conflicting shell values did not change the README invocation. A non-hex exception is reported separately.'),
851:(250,'round.py, healthz.txt','Replacing /readyz with /healthz failed the configured health check.'),
852:(302,'round.py, limits.txt, logs-10g.txt','The 20mx7 and 10gx5 configurations failed the log limits line.'),
853:(21,'round.py, sampling.txt','Sampling 1 failed the settings check and exposed the committed marker.'),
854:(33,'cleanup.py killed, killed.txt','The first lines identified the command and directory. Ran that command successfully and cleared the private settings.'),
855:(2,'config-probes.sh, config-old.txt, real.py','The unquoted dollar and comment cases still truncate. Instructions now specify openssl rand -hex 32 for each secret and install -m 600 before filling. Verified mode.'),
}
for row in prior:
    n=int(row['id'].split('-')[-1])
    line,test,detail=cases[n]
    row.update(line=line,status='closed',test=test,evidence='[ordinary mistake] '+detail)
def add(n,path,line,title,detail,test,level='MINOR'):
    prior.append(dict(id=f'F-T-051-{n}',severity=level,status='open',file='projects/yaarian/'+path,line=line,title=title,evidence='[ordinary mistake] '+detail,test=test,decision=None,**{'class':'new'}))
compose='infra/server/docker-compose.yml'
script='scripts/try-server-set.ts'
add(917,compose,58,'The database probe does not verify the server password',
    'With only YAARIAN_DB_PASSWORD changed on the retained volume, Postgres was healthy with probe exit 0 while backend restarted with startup_failed and Postgres logged password authentication failed. Loopback inside Postgres is trusted. The specified SELECT works, the overall start fails safely and proper rotation works. Describe the probe as checking role and database presence only, or test authentication from the backend network.',
    'real.py, wrong-password-health.txt, wrong-password.txt, wrong-logs.txt, file-only.txt')
add(918,compose,90,'A non-hex role password can change the URL destination',
    'Config-only test with test@127.0.0.1:28538/other# as the password and 28529 published. The installed pg client selected 28538 and database other. No connection was attempted. The documented hex generator avoids this. Reject non-hex input before starting the database or encode URL components.',
    'addresses.py, addresses.txt')
add(919,script,447,'Interrupting tool detection reports Docker missing',
    'The PTY run c-project and a delayed successful compose version command both produced stopped by SIGINT followed by FAIL needed programs: missing: docker. No resources remained. Return when stopping immediately after awaiting missingTools.',
    'preflight.py, preflight.txt, c-project.txt')
add(920,script,404,'A failed cleanup can leave the whole project without a recovery warning',
    'Round-two brief item 2 requires that nothing stay without a word. With stdout at /dev/full and stderr open, a PATH shim refused Docker only at final cleanup. Both down attempts and both label checks ran. Exit 1 left three containers, a network and mode 0600 settings. stderr was empty. The error handler at line 32 swallows the write error and the only cleanup warning uses console.log. Full stdout alone cleaned up. Docker loss alone printed recovery. Send actionable cleanup failures to stderr if stdout failed, and flush before exit. The harness took down only its own project and cleared the file.',
    'F-T-051-920.py with cleanup.py, away-full.txt, away-full/refused, away.txt, full.txt','MAJOR')
add(921,script,250,'Probe checks accept the wrong transport and success on HTTP 503',
    'Two independent changes each printed all checks ok. Removing -h 127.0.0.1 makes psql use the initialization socket. Returning zero for an HTTP error makes the Docker probe accept 503. The external readiness check still saw 503. The shipped commands are correct. Check the exact Postgres arguments and require the configured backend command to fail during Redis downtime.',
    'round.py socket and failready, socket.txt, failready.txt')
summary=('All 19 round-one IDs closed. One new MAJOR for silent leftovers when stdout is full and Docker becomes unavailable, four new MINOR. '
         'Typecheck, lint, fresh try-out, manual recovery, PTY staff, erase and password rotation passed. See review.md for commands, mutations and limits. '
         'No review containers or networks left. Retained yaarian-set-rev2-a_postgres_data as requested.')
result=dict(slice='server-set',head='b468352773ab29cae69f28fbf9db61eea6ab7621',base='dc5dab5b1289547c130408b34ffd060fa14b3c1a',verdict='FAIL',summary=summary,findings=prior)
assert len({r['id'] for r in prior})==24
assert all(r['evidence'].startswith('[ordinary mistake]') for r in prior)
assert sum(r['status']=='closed' for r in prior)==19
assert [r['id'] for r in prior if r['status']=='open' and r['severity']!='MINOR']==['F-T-051-920']
(s/'result.json').write_text(json.dumps({'slices':[result]},indent=2)+'\n')
