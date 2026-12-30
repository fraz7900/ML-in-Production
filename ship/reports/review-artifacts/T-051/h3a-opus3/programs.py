"""The needed programs: a PATH of its own with only chosen programs, stdout and stderr apart (both pipes), no container.
Prints exit code, both outputs, and whether a settings file or anything of the project is left."""
import os
import pathlib
import re
import shutil
import subprocess

HERE = pathlib.Path(__file__).resolve().parent
APP = HERE.parent.parent / "projects/yaarian"
NODE = shutil.which("node")
CASES = {
    "all-there-no-image": (("docker", "script"), {}, "yaarian-backend:not-here"),
    "docker-missing": (("script",), {}, "yaarian-backend:t051-h3a"),
    "script-missing": (("docker",), {}, "yaarian-backend:t051-h3a"),
    "daemon-away": (("docker", "script"), {"DOCKER_HOST": "unix:///nonexistent/docker.sock"}, "yaarian-backend:t051-h3a"),
    "all-missing": ((), {}, "yaarian-backend:t051-h3a"),
}
for name, (programs, env, image) in CASES.items():
    tree = HERE / "programs" / name / "projects/yaarian"
    shutil.copytree(APP / "infra/server", tree / "infra/server", dirs_exist_ok=True)
    (tree / "scripts").mkdir(exist_ok=True)
    (tree / "bin").mkdir(exist_ok=True)
    shutil.copy(APP / "scripts/try-server-set.ts", tree / "scripts/try-server-set.ts")
    (tree / "package.json").write_text('{"type":"module"}\n')
    for program in programs:
        if not (tree / "bin" / program).exists():
            (tree / "bin" / program).symlink_to(shutil.which(program))
    done = subprocess.run([NODE, "scripts/try-server-set.ts", image], cwd=tree, capture_output=True, text=True,
                          env={"PATH": str(tree / "bin"), "HOME": os.environ["HOME"], **env})
    project = re.search(r"yaarian-set-try-[0-9a-f]{8}", done.stdout).group(0)
    label = f"label=com.docker.compose.project={project}"
    left = [subprocess.run(["docker", *what, "-q", "--filter", label], capture_output=True, text=True).stdout.strip()
            for what in (["ps", "-a"], ["network", "ls"])]
    files = [str(one.relative_to(tree.parent.parent)) for one in (tree.parent.parent / "data").glob("**/*")]
    print(f"== {name}: exit {done.returncode}; left {left}; files {files}\n--- stdout\n{done.stdout}--- stderr\n{done.stderr}")
