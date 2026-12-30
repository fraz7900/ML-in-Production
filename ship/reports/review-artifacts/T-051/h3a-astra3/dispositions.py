from pathlib import Path
import json
s=Path(__file__).resolve().parent
root=Path('/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-051')
old={}
for reviewer in ('opus','astra'):
    report=json.loads((root/('h3a-'+reviewer+'2')/'result.json').read_text())['slices'][0]
    old.update({int(f['id'].split('-')[-1]):f for f in report['findings']})
findings=[]
def carry(n,line,evidence,test):
    f=old[n].copy()
    f.update(status='open' if n in (911,918) else 'closed',line=line,evidence='[ordinary mistake] '+evidence,test=test)
    findings.append(f)
def add(n,line,title,evidence,test,kind='new'):
    findings.append({'id':'F-T-051-'+str(n),'severity':'MINOR','class':kind,'status':'open','file':'projects/yaarian/scripts/try-server-set.ts','line':line,'title':title,'evidence':'[ordinary mistake] '+evidence,'test':test,'decision':None})
carry(907,411,'The new wait precedes the label query on a stop. Four batches of three SIGINTs during two different up commands, offsets 65–152 ms. All 12 exited 1 in 3.1–3.3 s, with no false result, no settings and no labeled resources at exit or five seconds later. A three-second delay cannot guarantee a bound on Docker work.','baseline.py runs F-T-051-907.py, see 907-65.txt, 907-90.txt, 907-115.txt and 907-140.txt')
carry(908,467,'Interrupted a delayed compose version that exits successfully on TERM. No settings or missing-tool claim, exit 1.','tools.py, trap0.txt')
carry(909,28,'The changed recovery sentence now calls for a pause after psql and gives the five-second polling interval before server up. Text only as requested.','git diff b46835277..7ff40494e -- projects/yaarian/infra/server/README.md')
carry(910,2,'The comment directs readers to the README server command and drops the ambient-shell invocation.','git diff b46835277..7ff40494e -- projects/yaarian/infra/server/docker-compose.yml')
carry(911,309,'Granting pg_read_all_data failed the membership check at 309. Logging the generated admin password failed 339 with only a count. Each of four independent 192-bit secrets must match a full 48-hex substring, at most 4N/2^192 accidental matches in expectation for N independent candidate positions. Lines 249 and 367 caught the specified health faults. DEPLOY_ENV=development and missing depends_on stay in the MINOR backlog per brief.','cases.py, observe.py, member.txt, admin-log.txt, socket.txt, accept503.txt, stock.txt')
carry(912,443,'With compose version working and docker version failing the daemon was named, exit 1 and no settings. Removing Docker or script from PATH also stopped before settings.','tools.py, daemon.txt, no-docker.txt, no-script.txt')
carry(917,56,'The new comment limits the claim to existence of the role and database and explicitly excludes password validation.','git diff b46835277..7ff40494e -- projects/yaarian/infra/server/docker-compose.yml')
carry(918,91,'Non-hex passwords in the URL remain in the MINOR backlog per brief. No URL change or new password test in this pass.','Prior h3a-astra2/addresses.py and addresses.txt, delta inspected')
carry(919,467,'SIGINT during the compose version call produced only the stop message after the project line. Exit 1 and no file.','tools.py, early.txt, trap0.txt')
carry(920,421,'Original reproduction passed. With stdout at /dev/full, failed final Docker calls left three containers, one network and private settings. Exit 1 and complete stderr recovery command and folder. The printed command cleared all resources. A separate no-signal run waited for a full stderr pipe to drain and delivered the complete warning.','F-T-051-920.py, cleanup.py, away-full.txt, tools.py, pipe.txt')
carry(921,372,'Removing the TCP host failed line 249. A CMD that returns 0 on 503 failed line 367. With the shipped CMD the executed argv matched inspect, Redis was exited, the probe exited 1, then all three services were healthy and readiness returned 200.','cases.py, observe.py, socket.txt, accept503.txt, during-clean.txt')
add(951,476,'A stop in the last image lookup falsely reports Redis missing','On both b46835277 and 7ff40494e, interrupt a delayed final image inspect. The stopped child is counted as a missing Redis image. Exit 1, settings gone. Return if stopping before printing the image result. Pre-existing relative to this delta.','tools.py, image.txt, image-old.txt','pre-existing')
add(952,372,'A probe that could not execute counts as a failed health check','In a scratch copy, CMD-SHELL accepted any HTTP response. Docker started healthy. With Redis stopped, the try-out dropped the mode and passed the whole shell string as one executable. Compose returned 127, the script reported health check fails and exited 0. The shipped CMD works. Require CMD with the expected exit 1 or run the configured shell mode explicitly and distinguish execution errors.','cases.py shell under the test lock, observe.py, shell.txt, regressions.py')
add(953,437,'Immediate exit on a signal can discard the queued stderr warning','Simulated cleanup loss with SIGINT at final down, /dev/full stdout and a stderr pipe already filled to capacity by the harness. The script exited 1 before the reader drained at eight seconds. Zero warning bytes arrived. Three containers, one network and settings remained until harness recovery. The same slow pipe receives the full warning without a stop. MINOR because both outputs were unavailable at warning time and this requires concurrent interruption and Docker loss. Await the stderr write callback with a bounded grace period before the forced exit.','cases.py stalled-pipe under the test lock, observe.py, stalled-pipe.txt, tools.py, pipe.txt, pipe-stop.txt, regressions.py')
review={'slice':'server-set','head':'7ff40494edd3424e8e780b5ed592c0de3ba48f3d','base':'dc5dab5b1289547c130408b34ffd060fa14b3c1a','verdict':'PASS',
    'summary':'Delta from b46835277. Both MAJOR reproductions passed, nine round-two IDs closed. MINOR backlog 911 and 918 remains. Three MINOR edge cases, including one also present at the previous head. Stock try-out 27/27, typecheck and lint exited 0. Verified four isolated faults and two alternate failure conditions. No full suite, deployment, real daemon shutdown or named-volume run. Evidence relative to data/h3a-astra3.',
    'findings':findings}
assert len(findings)==14
assert all(f['severity']=='MINOR' or f['status']=='closed' for f in findings)
(s/'result.json').write_text(json.dumps({'slices':[review]},indent=2,ensure_ascii=False)+'\n')
