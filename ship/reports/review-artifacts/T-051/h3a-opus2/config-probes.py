"""No containers: which database, Redis, project and image `docker compose config` gives for odd settings files and shells,
through the README's `server` function (a) and without it (b). Prints no secret: only invented values are used."""
import json
import os
import pathlib
import re
import subprocess

HERE = pathlib.Path(__file__).resolve().parent
APP = HERE / "fresh/projects/yaarian"
SET = "infra/server/docker-compose.yml"
EXAMPLE = (APP / "infra/server/server.env.example").read_text()
GOOD = {"YAARIAN_BACKEND_IMAGE": "yaarian-backend:t051-h3a", "YAARIAN_DB_ADMIN_PASSWORD": "adm", "YAARIAN_DB_PASSWORD": "rolepw",
        "YAARIAN_PG_PORT": "15432", "YAARIAN_REDIS_PORT": "16379", "DISCOVERY_CURSOR_SECRET": "d" * 40, "LIVEKIT_API_KEY": "k",
        "LIVEKIT_API_SECRET": "s" * 40}


def settings(changes: dict[str, str], extra: str = "") -> pathlib.Path:
    text = EXAMPLE
    for name, value in {**GOOD, **changes}.items():
        text = re.sub(rf"(?m)^{name}=.*$", lambda _: f"{name}={value}", text)
    file = HERE / "probe.env"
    file.write_text(text + extra)
    return file


def show(label: str, file: pathlib.Path, shell: dict[str, str], clean: bool) -> None:
    command = ["docker", "compose", *(["-p", "yaarian-server"] if clean else []), "--env-file", str(file), "-f", SET,
               "config", "--format", "json"]
    keep = {"PATH": os.environ["PATH"], "HOME": os.environ["HOME"], "YAARIAN_SERVER_ENV": str(file)}
    done = subprocess.run(command, cwd=APP, capture_output=True, text=True, env=keep if clean else {**keep, **shell})
    if done.returncode:
        print(f"{label}: REFUSED {done.stderr.strip()[-160:]}")
        return
    data = json.loads(done.stdout)
    one = data["services"]
    env = one["backend"]["environment"]
    published = [f"{p.get('host_ip')}:{p.get('published')}" for name in ("postgres", "redis") for p in one[name]["ports"]]
    print(f"{label}:\n   project {data['name']}, published {published}\n   DATABASE_URL {env['DATABASE_URL']}  REDIS_URL {env['REDIS_URL']}"
          f"  pg password {one['postgres']['environment']['YAARIAN_DB_PASSWORD']!r}" + (f"\n   says {done.stderr.strip()[:200]}" if done.stderr.strip() else ""))


SHELL = {"YAARIAN_PG_PORT": "5432", "YAARIAN_REDIS_PORT": "6379", "YAARIAN_DB_PASSWORD": "shell", "COMPOSE_PROJECT_NAME": "yaarian",
         "DATABASE_URL": "postgresql://x@127.0.0.1:5432/other"}
show("README function, hostile shell", settings({}), SHELL, True)
show("comment on line 2 of the compose file (no function), hostile shell", settings({}), SHELL, False)
show("DATABASE_URL and REDIS_URL still in the file", settings({}, "DATABASE_URL=postgresql://a:b@127.0.0.1:5432/other\nREDIS_URL=redis://127.0.0.1:6379\n"), {}, True)
show("COMPOSE_PROJECT_NAME and COMPOSE_FILE in the file", settings({}, "COMPOSE_PROJECT_NAME=yaarian\nCOMPOSE_FILE=infra/docker-compose.yml\n"), {}, True)
for value in ("", "0", "15432-15440", "0.0.0.0:15432", "015432", "15432 ", "99999", "'15432'"):
    show(f"YAARIAN_PG_PORT={value!r}", settings({"YAARIAN_PG_PORT": value}), {}, True)
for value in ("ab/cd+ef=", "p@127.0.0.1:5432/other?x=", "p@[::1]:5432/other", "ab%41", "ab$cd", "ab#cd", "ab #cd", "12/34", "'a b'"):
    show(f"YAARIAN_DB_PASSWORD={value!r}", settings({"YAARIAN_DB_PASSWORD": value}), {}, True)
