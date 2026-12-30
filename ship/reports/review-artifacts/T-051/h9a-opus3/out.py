"""The built command with stdout as every kind of thing. Started by host.ts, which sets URL_NONE and URL_SOME. cwd: services/backend."""
import os
import pty
import resource
import socket
import subprocess
import sys
import time

SCRATCH = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/data/h9a-opus3/files"
os.makedirs(SCRATCH, exist_ok=True)
LINES = {
    "none": b"urgent_unopened=0 oldest_hours=none about_reader=0 result=ok\n",
    "some": b"urgent_unopened=1 oldest_hours=1 about_reader=0 result=waiting\n",
}
TRUE_CODE = {"none": 0, "some": 1}
serial = 0


def env(world):
    return dict(PATH=os.environ["PATH"], DEPLOY_ENV="test", DATABASE_URL=os.environ["URL_" + world.upper()])


def new_file(name, content=b""):
    global serial
    serial += 1
    path = f"{SCRATCH}/{serial}-{name}"
    with open(path, "wb") as handle:
        handle.write(content)
    return path


def run(world, stdout, stderr=subprocess.PIPE, limit=None, before=None, close=()):
    def prepare():
        if limit is not None:
            resource.setrlimit(resource.RLIMIT_FSIZE, (limit, limit))
        for fd in close:
            os.close(fd)
    started = time.time()
    done = subprocess.run(["node", "dist/staff/waiting.js"], env=env(world), stdin=subprocess.DEVNULL, stdout=stdout,
                          stderr=stderr, timeout=20, preexec_fn=prepare)
    return done.returncode, done.stderr, round(time.time() - started, 2)


def say(name, world, code, err, took, got):
    whole = got.endswith(LINES[world])
    if code in (0, 1):
        verdict = "ok" if whole and code == TRUE_CODE[world] else "0/1 WITHOUT THE WHOLE LINE"
    else:
        verdict = "2 ALTHOUGH THE WHOLE LINE STANDS THERE" if whole else "ok (2, no whole line)"
    print(f"{name} [{world}]: exit={code} err={err} {took}s tail={got[-70:]} -> {verdict}", flush=True)


def file_case(name, world, flags, content=b"", limit=None, seek=None, same_err=False):
    path = new_file(name.replace(" ", "-"), content)
    fd = os.open(path, flags)
    if seek is not None:
        os.lseek(fd, seek, os.SEEK_SET)
    code, err, took = run(world, fd, fd if same_err else subprocess.PIPE, limit)
    os.close(fd)
    with open(path, "rb") as handle:
        say(name, world, code, err, took, handle.read())


W, A, R = os.O_WRONLY, os.O_WRONLY | os.O_APPEND, os.O_RDONLY
for w in ("none", "some"):
    size = len(LINES[w])
    file_case("file", w, W)
    file_case("file append", w, A, b"earlier\n")
    file_case("file rdwr nonblock", w, os.O_RDWR | os.O_NONBLOCK)
    file_case("file at an offset", w, W, b"12345678", seek=8)
    file_case("room exactly the line", w, W, limit=size)
    file_case("room one byte short", w, W, limit=size - 1)
    file_case("room one byte short append", w, A, b"y" * 1000, limit=1000 + size - 1)
    file_case("room 22", w, W, limit=22)
    file_case("no room", w, W, limit=0)
    file_case("no room append", w, A, b"y" * 1000, limit=1000)
file_case("read-only descriptor", "none", R)
file_case("both streams one file", "none", A, same_err=True)
file_case("both streams one file, room 22", "none", A, limit=22, same_err=True)

# A socket, a terminal, /dev/null, /dev/full, a pipe.
for w in ("none", "some"):
    ours, theirs = socket.socketpair()
    code, err, took = run(w, theirs.fileno())
    theirs.close()
    say("socket", w, code, err, took, ours.recv(500))
    ours.close()
    r, p = os.pipe()
    code, err, took = run(w, p)
    os.close(p)
    say("pipe", w, code, err, took, os.read(r, 500))
    os.close(r)
    master, slave = pty.openpty()
    code, err, took = run(w, slave)
    say("terminal", w, code, err, took, os.read(master, 500).replace(b"\r\n", b"\n"))
    os.close(slave)
    os.close(master)
ours, theirs = socket.socketpair()
ours.close()
say("socket, other end gone", "none", *run("none", theirs.fileno()), b"")
for path in ("/dev/null", "/dev/full"):
    fd = os.open(path, os.O_WRONLY)
    say(path, "none", *run("none", fd), b"")
    os.close(fd)
say("stdout closed", "none", *run("none", None, close=(1,)), b"")
code, _, took = run("none", None, None, close=(1, 2))
say("stdout and stderr closed", "none", code, None, took, b"")

# A real full disk: a tmpfs of one page, in a mount namespace of its own.
if len(sys.argv) > 1 and sys.argv[1] == "disk":
    disk = f"{SCRATCH}/disk"
    os.makedirs(disk, exist_ok=True)
    script = ("mount -t tmpfs -o size=4k tmpfs \"$1\" && head -c 4070 /dev/zero | tr '\\0' z > \"$1/out\" && "
              "node dist/staff/waiting.js >> \"$1/out\"; code=$?; "
              "echo \"exit=$code size=$(stat -c %s \"$1/out\") tail=$(tail -c 40 \"$1/out\")\"")
    done = subprocess.run(["unshare", "-rm", "sh", "-c", script, "sh", disk], env=env("none"), capture_output=True, timeout=20)
    print("full disk, room for 26 bytes:", done.stdout, done.stderr, flush=True)
