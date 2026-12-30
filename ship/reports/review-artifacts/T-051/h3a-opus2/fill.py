"""Fills in the settings file that the README's `install -m 600` made (its path is the argument), as a person would.
Every secret comes from the command the README names. Own ports, so that nothing here is disturbed."""
import pathlib
import re
import subprocess
import sys

out = pathlib.Path(sys.argv[1])


def secret() -> str:
    return subprocess.run(["openssl", "rand", "-hex", "32"], capture_output=True, text=True, check=True).stdout.strip()


values = {
    "YAARIAN_BACKEND_IMAGE": "yaarian-backend:t051-h3a",
    "YAARIAN_DB_ADMIN_PASSWORD": secret(),
    "YAARIAN_DB_PASSWORD": secret(),
    "YAARIAN_PG_PORT": "15432",
    "YAARIAN_REDIS_PORT": "16379",
    "PORT": "13000",
    "LIVEKIT_WEBHOOK_PORT": "13001",
    "DISCOVERY_CURSOR_SECRET": secret(),
    "LIVEKIT_API_KEY": "review",
    "LIVEKIT_API_SECRET": secret(),
}
text = out.read_text()
for name, value in values.items():
    text, count = re.subn(rf"(?m)^{name}=.*$", f"{name}={value}", text)
    assert count == 1, name
assert "<" not in "".join(line for line in text.splitlines() if not line.startswith("#")), "a placeholder is left"
out.write_text(text)
print("filled", out.name, oct(out.stat().st_mode & 0o777))
