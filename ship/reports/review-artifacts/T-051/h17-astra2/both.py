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
project = "yaarian-set-rev15-a"
right, wrong = ["h17-rev2-a-" + variant for variant in ("right", "wrong")]
damaged = "h17-rev2-a-damaged"
extra = ["yaarian-backend:"+damaged]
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
    values = dict(YAARIAN_BACKEND_IMAGE=project+":live", YAARIAN_PG_PORT="27640",
                  YAARIAN_REDIS_PORT="27641", PORT="27642", LIVEKIT_WEBHOOK_PORT="27643", LIVEKIT_API_KEY="tryout")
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
    print(args, r.returncode, "\n".join(line for line in output.splitlines() if args[0] != "status" or line.startswith(("server:", "chosen:", "h17-rev2-a-"))), flush=True)
    assert r.returncode == expected
    return output

def image_id(tag):
    return docker("image", "inspect", tag, "--format", "{{.Id}}")

def run(scenario):
    global settings
    assert not inventory()
    for port in range(27640,27644):
        with socket.socket() as s:
            s.bind(("127.0.0.1", port))
    with NamedTemporaryFile(mode="w+", dir=here) as settings:
        prepare(settings)
        try:
            scenario()
        finally:
            cleanup()


def inspect_holders(tag, expected_image):
    # Steps 1 and 2, including the README xargs invocation.
    rows = docker("image","ls","yaarian-backend").splitlines()
    short = image_id(repo+tag)[7:19]
    row = next(line for line in rows if tag in line)
    print(row)
    assert short in row
    print(docker("image","ls",project))
    ids = server("ps","-a","-q","backend")
    info = sp.run(["xargs","-r","docker","inspect","-f","{{slice .Id 0 12}} {{slice .Image 7 19}} {{.State.Status}}"],
                  input=ids,text=True,capture_output=True,env=env,check=True).stdout.strip()
    print(info)
    assert ids == docker("inspect",project+"-backend-1","--format","{{.Id}}")
    assert info == ids[:12]+" "+image_id(repo+expected_image)[7:19]+" exited"
    return short,ids[:12]

def db(sql):
    return server("exec","postgres","psql","-U","yaarian_server","-d","yaarian","-Atc",sql)

def confirm_db():
    result=db("SELECT to_regclass('review_right'),to_regclass('review_wrong')")
    print("stored tables",result)
    assert result=="review_right|"
    rows=db("SELECT filename FROM schema_migrations ORDER BY 1").splitlines()
    assert rows[-1]=="048_review.sql"
    return rows

def healthy():
    assert "running already" in command("deploy",right)
    output=command("status",expected=1)
    assert "server: "+right in output and "healthy yes, ready yes" in output
    assert damaged+": not known: image_not_read" in output
    assert wrong+": refused: migration_changed" in output
    assert image_id(project+":live")==image_id(repo+right)
    assert confirm_db()==before

def both():
    global before
    assert image_id(repo+"t051-h9a").startswith("sha256:fa0942fda75f")
    for tag,case in [(right,"right"),(wrong,"wrong"),(damaged,"damaged")]:
        docker("build","--network","none","--pull=false","-t",repo+tag,str(here/case))
    server("up","-d","--wait","--pull","never","postgres","redis")
    # 1421: manual start by backend name, before switching to the version command.
    settings.seek(0)
    original=settings.read()
    def replace(content):
        settings.seek(0)
        settings.truncate()
        settings.write(content)
        settings.flush()
    replace(original.replace(project+":live",repo+right))
    server("up","-d","--wait","--pull","never","backend")
    server("stop","backend")
    replace(original)
    before=confirm_db()
    files=docker("run","--name",project+"-list","--rm","--pull","never","--network","none",
                 "--entrypoint","ls",repo+wrong,"/app/services/backend/migrations").splitlines()
    assert sorted(files)==before
    print(len(before),"matching filenames")
    mark=project+":started-"+image_id(repo+damaged)[7:19]
    docker("tag",repo+damaged,mark)
    for retry in range(2):
        assert "image_not_read: "+damaged in command("deploy",wrong,expected=1)
    short,box=inspect_holders(damaged,right)
    assert image_id(mark)==image_id(repo+damaged)
    print(docker("rmi",mark))
    for retry in range(2):
        assert "migration_changed: 048_review.sql" in command("deploy",wrong,expected=1)
    assert inspect_holders(damaged,right)[1]==box
    assert confirm_db()==before
    # Settle the conflict using the version that created the actual table.
    assert "ready: "+right in command("deploy",right)
    healthy()

    # Second case: the wrong image was started by hand, then stopped.
    server("stop","backend")
    mark=project+":started-"+image_id(repo+wrong)[7:19]
    docker("tag",repo+wrong,mark)
    docker("tag",repo+wrong,project+":live")
    server("up","-d","--wait","--pull","never","backend")
    server("stop","backend")
    assert "migration_changed: 048_review.sql" in command("deploy",right,expected=1)
    assert confirm_db()==before
    short,box=inspect_holders(wrong,wrong)
    assert image_id(repo+wrong)==image_id(mark)==image_id(project+":live")
    # Step 3 skipped in both cases. Step 4, checking interruptions along the way.
    print(docker("rm",box))
    assert "migration_changed" in command("deploy",right,expected=1)
    print(docker("rmi",mark))
    assert "migration_changed" in command("deploy",right,expected=1)
    print(docker("rmi",project+":live"))
    assert image_id(repo+wrong)[7:19]==short
    assert "ready: "+right in command("deploy",right)
    healthy()

run(both)
