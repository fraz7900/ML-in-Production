# python3 -I data/s4-4i-opus-r2/hups.py   How many SIGHUPs does a program behind npx get when its window is closed, and when?
import os, pty, select, time
HERE = os.path.join(os.getcwd(), "data/s4-4i-opus-r2")
PROBE = os.path.join(HERE, "hup-probe.ts")
for how in ("cli", "npx"):
    log = os.path.join(HERE, f"hups-{how}-{os.getpid()}.txt")
    env = {k: os.environ[k] for k in ("PATH", "HOME")}
    env.update(TERM="dumb", PS1="$ ", HISTFILE="", HUP_LOG=log, TMPDIR="/".join([".."] * 2) + "/data/s4-4i-opus-r2/t", TSX_DISABLE_CACHE="1")
    pid, fd = pty.fork()
    if pid == 0:
        os.chdir("projects/yaarian")
        os.execvpe("bash", ["bash", "--norc", "--noprofile", "-i"], env)
    line = f"node node_modules/tsx/dist/cli.mjs {PROBE}" if how == "cli" else f"npx --no-install tsx {PROBE}"
    os.write(fd, (line + "\n").encode())
    out, end = "", time.time() + 20
    while "WAITING" not in out and time.time() < end:
        if select.select([fd], [], [], 0.2)[0]: out += os.read(fd, 65536).decode(errors="replace")
    assert "WAITING" in out, out
    os.close(fd)
    os.waitpid(pid, 0)
    time.sleep(3.5)
    print(how, open(log).read().replace("\n", " | "))
