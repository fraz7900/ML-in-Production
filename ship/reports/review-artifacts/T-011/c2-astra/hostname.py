"""Run in scratch projects/yaarian after npm ci. Takes optional captured combined output."""
import json,os,socket,subprocess,sys
if len(sys.argv)==2:
    output=open(sys.argv[1]).read()
else:
    run=subprocess.run(["npm","run","test:e2e"],env=dict(os.environ,COMPOSE_PROFILES="media"),text=True,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
    assert run.returncode==0, "baseline must succeed"
    output=run.stdout
assert "PASS API responses" in output
records=[json.loads(line) for line in output.splitlines() if line.startswith('{"level":')]
print("RTC log records containing a hostname:",sum(bool(r.get("hostname")) for r in records if r.get("name")=="lk-rtc"))
print("RTC records containing the actual device hostname:",sum(r.get("hostname")==socket.gethostname() for r in records if r.get("name")=="lk-rtc"))
assert not any(r.get("hostname") for r in records), "device hostname in test logs"
