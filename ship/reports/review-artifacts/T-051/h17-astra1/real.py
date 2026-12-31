"""Reviewer A. Run at the worktree root with slot b and a tty for server exec."""
from pathlib import Path
from tempfile import NamedTemporaryFile
import os
import re
import secrets
import socket
import subprocess as sp

here = Path(__file__).resolve().parent
src = Path("projects/yaarian/infra/server").resolve()
project = "yaarian-set-rev14-a"
right, wrong = ["h17-rev-a-" + variant for variant in ("right", "wrong")]
extra = []
repo = "yaarian-backend:"
env = {key: os.environ[key] for key in ("PATH", "HOME")}

def docker(*args):
    r = sp.run(["docker", *args], env=env, capture_output=True, text=True, timeout=150)
    if r.returncode:
        raise RuntimeError((args[0], args[1], r.returncode))
    return r.stdout.strip()

def inventory():
    boxes = docker("ps", "-a", "--format", "{{.Names}}").splitlines()
    networks = docker("network", "ls", "--format", "{{.Name}}").splitlines()
    tags = docker("image", "ls", "--format", "{{.Repository}}:{{.Tag}}").splitlines()
    own = [x for x in boxes + networks + tags if x.startswith(project) or x in [repo+right, repo+wrong, *extra]]
    print("containers, networks, tags matching review names", own, flush=True)
    return own

def cleanup():
    own = inventory()
    for service in ["probe", "list", "backend-1", "redis-1", "postgres-1"]:
        name = project + "-" + service
        if name in own:
            print(docker("stop", name))
            if name in inventory():
                print(docker("container", "rm", name))
    network = project + "_default"
    if network in own:
        print(docker("network", "rm", network))
    for tag in own:
        if tag in [project+":live", repo+right, repo+wrong, *extra] or re.fullmatch(project+r":started-[0-9a-f]{12}", tag):
            print("remove test tag", tag)
            docker("image", "rm", tag)
    assert not inventory()

def prepare(settings):
    values = dict(YAARIAN_BACKEND_IMAGE=project+":live", YAARIAN_PG_PORT="27600",
                  YAARIAN_REDIS_PORT="27601", PORT="27602", LIVEKIT_WEBHOOK_PORT="27603", LIVEKIT_API_KEY="tryout")
    for key in ("YAARIAN_DB_ADMIN_PASSWORD", "YAARIAN_DB_PASSWORD", "DISCOVERY_CURSOR_SECRET", "LIVEKIT_API_SECRET"):
        values[key] = secrets.token_hex(32)
    data = (src/"server.env.example").read_text()
    for key, value in values.items():
        data, count = re.subn("^"+key+"=.*$", key+"="+value, data, flags=re.M)
        assert count == 1
    settings.write(data)
    settings.flush()
    env["YAARIAN_SERVER_ENV"] = settings.name
    script = (src/"yaarian.sh").read_text()
    script = script.replace("project=yaarian-server", "project="+project)
    script = script.replace('-f "$dir/docker-compose.yml"', f'-f "{src}/docker-compose.yml" -f "{src}/docker-compose.try.yml"')
    script = script.replace("dk run --rm", "dk run --name "+project+"-probe --rm")
    (here/"yaarian.sh").write_text(script)

def server(*args):
    return docker("compose", "-p", project, "--env-file", settings.name, "-f", str(src/"docker-compose.yml"),
                  "-f", str(src/"docker-compose.try.yml"), *args)

def command(*args, expected=0):
    r = sp.run(["bash", str(here/"yaarian.sh"), settings.name, *args], env=env, capture_output=True,
               text=True, timeout=240)
    output = r.stdout+r.stderr
    print(args, r.returncode, output, flush=True)
    assert r.returncode == expected
    return output

def image_id(tag):
    return docker("image", "inspect", tag, "--format", "{{.Id}}")

def test():
    assert image_id(repo+"t051-h9a").startswith("sha256:fa0942fda75f")
    for case, tag in [("right", right), ("wrong", wrong)]:
        docker("build", "--network", "none", "--pull=false", "-t", repo+tag, str(here/case))
    server("up", "-d", "--wait", "--pull", "never", "postgres", "redis")
    command("deploy", right)
    server("stop", "backend")
    # Reproduce a manual start of a second image carrying a different 048.
    bad = image_id(repo+wrong)
    good = image_id(repo+right)
    mark = project+":started-"+bad[7:19]
    docker("tag", repo+wrong, mark)
    docker("tag", repo+wrong, project+":live")
    server("up", "-d", "--wait", "--pull", "never")
    server("stop", "backend")
    box = project+"-backend-1"
    assert docker("inspect", box, "--format", "{{.Image}} {{.State.Status}}") == bad+" exited"
    assert image_id(project+":live") == bad
    assert "migration_changed: 048_review.sql" in command("deploy", right, expected=1)
    def query(sql):
        return server("exec", "postgres", "psql", "-U", "yaarian_server", "-d", "yaarian", "-Atc", sql)
    compare = "SELECT to_regclass('review_right'),to_regclass('review_wrong')"
    print("actual tables", query(compare))
    assert query(compare) == "review_right|"
    sql = "SELECT filename FROM schema_migrations ORDER BY 1"
    db = query(sql).splitlines()
    files = docker("run", "--name", project+"-list", "--rm", "--pull", "never", "--network", "none",
                   "--entrypoint", "ls", repo+right, "/app/services/backend/migrations").splitlines()
    assert db == sorted(files) and db[-1] == "048_review.sql"
    print("matching files", len(db), db[-1])
    assert image_id(repo+wrong) == bad
    server("stop", "backend")
    server("rm", "-f", "backend")
    listing = docker("image", "ls", project)
    print(listing)
    assert bad[7:19] in listing and image_id(mark) == image_id(project+":live") == bad
    print(docker("rmi", mark))
    print(docker("rmi", project+":live"))
    assert image_id(repo+wrong) == bad
    assert "ready: "+right in command("deploy", right)
    assert "server: "+right in command("status")
    assert "running already" in command("deploy", right)
    assert docker("inspect", box, "--format", "{{.Image}} {{.State.Health.Status}}") == good+" healthy"
    assert image_id(project+":live") == good
    assert query(sql).splitlines() == db and query(compare) == "review_right|"
    print("database and images retained; recovered healthy")

def run(scenario):
    global settings
    assert not inventory()
    for port in range(27600,27604):
        with socket.socket() as s:
            s.bind(("127.0.0.1", port))
    with NamedTemporaryFile(mode="w+", dir=here) as settings:
        prepare(settings)
        try:
            scenario()
        finally:
            cleanup()

if __name__ == "__main__":
    run(test)
