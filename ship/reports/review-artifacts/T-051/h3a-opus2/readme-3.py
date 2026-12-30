"""The README's terminal commands in a real terminal (a pty with bash), through its own `server` function: the staff
command, and the change of the server's database password. Then quiet logs, a restart, and F-T-051-846.sh."""
import os
import pathlib
import pty
import re
import secrets
import select
import subprocess
import time

HERE = pathlib.Path(__file__).resolve().parent
APP = HERE / "fresh/projects/yaarian"
ENV = HERE / "server.env"
FN = HERE / "server-fn.sh"


def sh(command: str, show: int = 6) -> str:
    done = subprocess.run(["bash", "-c", f"source {FN}; {command}"], cwd=APP, capture_output=True, text=True, timeout=200)
    out = (done.stdout + done.stderr).strip()
    print(f"$ {command}   -> exit {done.returncode}")
    print("\n".join("    " + one[:220] for one in out.splitlines()[-show:]))
    return out


def terminal(command: str, answers: list[tuple[str, str]], seconds: int = 25) -> str:
    """Runs one README line in an interactive bash; answers are typed when their words are on the screen."""
    pid, fd = pty.fork()
    if pid == 0:
        os.chdir(APP)
        os.environ["TERM"] = "xterm-256color"
        os.execvp("bash", ["bash", "-c", f"source {FN}; {command}"])
    out, start, waiting = "", time.time(), list(answers)
    code = None
    while time.time() - start < seconds:
        if select.select([fd], [], [], 0.1)[0]:
            try:
                out += os.read(fd, 65536).decode(errors="replace")
            except OSError:
                break
        if waiting and waiting[0][0] in out[out_from(out, answers, waiting):]:
            time.sleep(0.3)
            os.write(fd, waiting.pop(0)[1].encode())
    pid_done, status = os.waitpid(pid, os.WNOHANG)
    for _ in range(30):
        if pid_done:
            break
        time.sleep(0.2)
        pid_done, status = os.waitpid(pid, os.WNOHANG)
    code = os.waitstatus_to_exitcode(status) if pid_done else "still running"
    print(f"[terminal] {command}   -> exit {code}, answers left {len(waiting)}")
    return out


def out_from(out: str, answers: list, waiting: list) -> int:
    done = len(answers) - len(waiting)
    if done == 0:
        return 0
    return out.rfind(answers[done - 1][0]) + len(answers[done - 1][0])


def readyz() -> str:
    return subprocess.run(["curl", "-s", "-o", "/dev/null", "-w", "%{http_code}", "http://127.0.0.1:13000/readyz"],
                          capture_output=True, text=True).stdout


screen = terminal("server exec -e STAFF_NAME=s1 backend node dist/staff/main.js", [("q leave", "q\r")])
print("    last screen:", re.sub(r"\x1b\[[0-9;?]*[A-Za-z]", "", screen).replace("\r", "").strip()[-420:].replace("\n", "\n    "))

print("\n== quiet when all is well: 32 s of nothing")
since = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
time.sleep(32)
sh(f"server logs --since {since} postgres redis backend")
sh("server ps --format '{{.Service}} {{.Status}}'")

print("\n== the server's database password, in the README's order")
new = secrets.token_hex(32)
screen = terminal("server exec postgres psql -U postgres -c '\\password yaarian_server'",
                  [("Enter new password", new + "\r"), ("Enter it again", new + "\r")])
print("    the prompt shows the password:", new in screen, "| screen:", screen.replace("\r", "").strip().replace("\n", " / "))
print("    readyz between the two steps:", readyz())
text = ENV.read_text()
ENV.write_text(re.sub(r"(?m)^YAARIAN_DB_PASSWORD=.*$", f"YAARIAN_DB_PASSWORD={new}", text))
sh("server up -d --wait --pull never", 2)
print("    readyz:", readyz())
logs = sh("server logs postgres | grep -ciE 'scram|password'", 1)

print("\n== kill -9 of all three, then started at once")
sh("docker kill yaarian-set-rev2-o-postgres-1 yaarian-set-rev2-o-redis-1 yaarian-set-rev2-o-backend-1", 1)
sh("docker start yaarian-set-rev2-o-postgres-1 yaarian-set-rev2-o-redis-1 yaarian-set-rev2-o-backend-1", 1)
for tries in range(60):
    if readyz() == "200":
        break
    time.sleep(0.5)
print("    readyz", readyz(), "after", tries * 0.5, "s")
time.sleep(6)
sh("server ps --format '{{.Service}} {{.Status}}'")

print("\n== F-T-051-846.sh")
done = subprocess.run(["bash", str(HERE / "F-T-051-846.sh")], cwd=APP, capture_output=True, text=True,
                      env={**os.environ, "COMPOSE_PROJECT_NAME": "yaarian-set-rev2-o", "YAARIAN_SERVER_ENV": str(ENV)})
print("exit", done.returncode, done.stdout[-300:], done.stderr[-300:])
