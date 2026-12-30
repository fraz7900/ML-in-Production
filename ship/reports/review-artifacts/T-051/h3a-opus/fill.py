"""Fills in the example as a person would (invented values, own ports), mode 600."""
import os
import pathlib
import re
import secrets

HERE = pathlib.Path(__file__).resolve().parent
text = (HERE.parent.parent / "projects/yaarian/infra/server/server.env.example").read_text()
role = secrets.token_hex(24)
values = {
    "YAARIAN_BACKEND_IMAGE": "yaarian-backend:t051-h3a",
    "YAARIAN_DB_ADMIN_PASSWORD": secrets.token_hex(24),
    "YAARIAN_DB_PASSWORD": role,
    "YAARIAN_PG_PORT": "15432",
    "YAARIAN_REDIS_PORT": "16379",
    "PORT": "13000",
    "LIVEKIT_WEBHOOK_PORT": "13001",
    "DATABASE_URL": f"postgresql://yaarian_server:{role}@127.0.0.1:15432/yaarian",
    "REDIS_URL": "redis://127.0.0.1:16379",
    "DISCOVERY_CURSOR_SECRET": secrets.token_hex(24),
    "LIVEKIT_API_KEY": "review",
    "LIVEKIT_API_SECRET": secrets.token_hex(24),
}
for name, value in values.items():
    text = re.sub(rf"(?m)^{name}=.*$", f"{name}={value}", text)
out = HERE / "server.env"
if not out.exists():
    out.touch(mode=0o600)
    os.chmod(out, 0o600)
    out.write_text(text)
