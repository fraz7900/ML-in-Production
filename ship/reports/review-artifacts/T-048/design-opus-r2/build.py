"""Writes data/t048-opus-r2/run.sql: the real migrations and the probes in one transaction that is rolled back."""
import pathlib
import subprocess

HERE = pathlib.Path(__file__).resolve().parent
DIR = "projects/yaarian/services/backend/migrations/"


def git(*args: str) -> str:
    return subprocess.run(["git", *args], check=True, capture_output=True, text=True, cwd=HERE).stdout


def names(commit: str) -> list[str]:
    return sorted(git("ls-tree", "--full-tree", "--name-only", commit, DIR).split())


base = {name: "47455062" for name in names("47455062")}
sources = base | {name: "b006ea5a" for name in names("b006ea5a") if name not in base}
parts = ["\\set ON_ERROR_STOP on", "BEGIN;", "CREATE SCHEMA t048_opus_r2;", "SET LOCAL search_path = t048_opus_r2;", "\\o /dev/null"]
parts += [git("show", f"{sources[name]}:{name}") for name in sorted(sources)]
parts += ["\\o", (HERE / "probes.sql").read_text(), "ROLLBACK;",
          "SELECT count(*) AS my_schema_left FROM pg_namespace WHERE nspname = 't048_opus_r2';"]
(HERE / "run.sql").write_text("\n".join(parts) + "\n")
print(len(sources), "migrations")
