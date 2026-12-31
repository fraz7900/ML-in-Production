"""F-T-051-1421: real Docker, from the worktree root with lock B and a tty."""
import real
from real import docker, command, server, repo, project, here, image_id
damaged = "h17-rev-a-damaged"
real.extra.append(repo+damaged)

def scenario():
    assert image_id(repo+"t051-h9a").startswith("sha256:fa0942fda75f")
    for case, tag in [("right",real.right),("wrong",real.wrong),("damaged",damaged)]:
        docker("build","--network","none","--pull=false","-t",repo+tag,str(here/case))
    server("up","-d","--wait","--pull","never","postgres","redis")
    # A backend previously started by hand, using its own tag before switching to the version command.
    f = real.settings
    f.seek(0)
    original = f.read()
    def replace_settings(content):
        f.seek(0)
        f.truncate()
        f.write(content)
        f.flush()
    replace_settings(original.replace(project+":live",repo+real.right))
    server("up","-d","--wait","--pull","never","backend")
    server("stop","backend")
    replace_settings(original)
    box = project+"-backend-1"
    assert docker("inspect",box,"--format","{{.Image}} {{.State.Status}}") == image_id(repo+real.right)+" exited"
    # A different, unreadable historical image remains marked.
    mark = project+":started-"+image_id(repo+damaged)[7:19]
    docker("tag",repo+damaged,mark)
    assert "image_not_read: "+damaged in command("deploy",real.wrong,expected=1)
    def query(sql):
        return server("exec","postgres","psql","-U","yaarian_server","-d","yaarian","-Atc",sql)
    db = query("SELECT filename FROM schema_migrations ORDER BY 1").splitlines()
    files = docker("run","--name",project+"-list","--rm","--pull","never","--network","none",
                   "--entrypoint","ls",repo+real.wrong,"/app/services/backend/migrations").splitlines()
    assert sorted(files)==db and db[-1]=="048_review.sql"
    print("matching filename lists",len(db),db[-1])
    print(docker("image","ls",project))
    # Control: remove only the damaged mark. No live tag. A different container protects 048.
    print(docker("rmi",mark))
    assert "migration_changed: 048_review.sql" in command("deploy",real.wrong,expected=1)
    docker("tag",repo+damaged,mark)
    # Restore the same starting state, then README step 3 as written.
    server("stop","backend")
    server("rm","-f","backend")
    print(docker("image","ls",project))
    print(docker("rmi",mark))
    assert "ready: "+real.wrong in command("deploy",real.wrong)
    assert docker("inspect",box,"--format","{{.Image}} {{.State.Health.Status}}")==image_id(repo+real.wrong)+" healthy"
    actual = query("SELECT to_regclass('review_right'),to_regclass('review_wrong')")
    print("tables after step 4",actual)
    assert actual=="review_right|"
    print("Reproduced: a different 048 was accepted while only the original table exists.")

real.run(scenario)
