"""F-T-051-877, Linux. Run beside dist/ with DATABASE_URL for a migrated local test schema."""
import fcntl
import os
import subprocess
from urllib.parse import urlparse

url = urlparse(os.environ["DATABASE_URL"])
assert url.hostname == "127.0.0.1" and url.path.endswith("_test")
reader, writer = os.pipe()
size = fcntl.fcntl(writer, fcntl.F_GETPIPE_SZ)
assert os.write(writer, b"x" * size) == size
try:
    with subprocess.Popen(
        ["node", "dist/staff/waiting.js"], stdout=writer, stderr=subprocess.PIPE,
        env={"DEPLOY_ENV": "test", "DATABASE_URL": os.environ["DATABASE_URL"], "PATH": os.environ["PATH"]},
    ) as child:
        try:
            _, err = child.communicate(timeout=8)
        except subprocess.TimeoutExpired:
            child.terminate()
            child.wait(timeout=3)
            raise AssertionError("stdout backpressure kept the check alive") from None
        assert child.returncode == 2 and len(err.splitlines()) == 1
finally:
    os.close(writer)
    os.close(reader)
