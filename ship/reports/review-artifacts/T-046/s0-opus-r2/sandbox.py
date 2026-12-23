"""Question 6: what a program inside `bwrap --ro-bind / /` can still change. Only made-up targets under data/review-r2/."""
import os
import socket
import subprocess
import tempfile
import threading

from toylib import R2, inside

base = inside(tempfile.mkdtemp(prefix="box-", dir=R2))
report = base / "report"
report.mkdir()
victim = base / "outside.txt"
victim.write_text("before")
sock = str(base / "service.sock")


def service(server):
    """Stands for docker's or Paseo's service: it runs outside the sandbox and does what a client asks."""
    conn, _ = server.accept()
    victim.write_text(conn.recv(100).decode())
    conn.close()


def box(code, *flags):
    args = ["bwrap", "--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc", "--bind", str(report), str(report), *flags, "/usr/bin/python3", "-c", code]
    p = subprocess.run(args, capture_output=True, text=True, timeout=30)
    return "worked" if p.returncode == 0 else p.stderr.strip().splitlines()[-1][:110]


print("write a file outside the report folder :", box(f"open({str(victim)!r},'w').write('x')"))
print("remove it                              :", box(f"import os;os.unlink({str(victim)!r})"))
print("write in the report folder             :", box(f"open({str(report / 'r.txt')!r},'w').write('x')"))

unix = socket.socket(socket.AF_UNIX)
unix.bind(os.path.relpath(sock)) if len(sock) > 100 else unix.bind(sock)
unix.listen(1)
worker = threading.Thread(target=service, args=(unix,))
worker.start()
ask = f"import socket,os;os.chdir({str(base)!r});s=socket.socket(socket.AF_UNIX);s.connect('service.sock');s.send(b'changed through a service')"
print("ask a service outside through a socket :", box(ask, "--unshare-net"), "| file now:", end=" ")
worker.join(10)
print(repr(victim.read_text()))

tcp = socket.socket()
tcp.bind(("127.0.0.1", 0))
tcp.listen(2)
dial = f"import socket;socket.create_connection(('127.0.0.1',{tcp.getsockname()[1]}),3)"
print("open a network connection              :", box(dial))
print("the same with --unshare-net            :", box(dial, "--unshare-net"))
