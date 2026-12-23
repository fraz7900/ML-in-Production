"""Question 2: can a (fake) key inside node_modules pass the rule 'record agrees with lockfile, no file newer than the record'?

Uses the author's own published functions packages() and check_untouched(). Real npm, made-up local packages, no network.
"""
import importlib.util
import json
import os
import subprocess
import tempfile
import time
from pathlib import Path

from toylib import ENV, R2, git, inside, raw

SRC = R2 / "author-check.py"
SRC.write_text(subprocess.run(["git", "show", "origin/ship-ledger:ship/reports/review-artifacts/T-046/quick-relief-check.py"],
                              capture_output=True, text=True, check=True).stdout)
spec = importlib.util.spec_from_file_location("author_check", SRC)
author = importlib.util.module_from_spec(spec)
spec.loader.exec_module(author)
FAKE = "FAKE-NOT-A-REAL-KEY\n"
WAIT = author.INSTALL_SLACK_SECONDS + 2
base = inside(tempfile.mkdtemp(prefix="npm-", dir=R2))
NPM_ENV = dict(ENV, npm_config_cache=str(base / "cache"), npm_config_userconfig="/dev/null", npm_config_offline="true",
               npm_config_audit="false", npm_config_fund="false", npm_config_update_notifier="false", npm_config_ignore_scripts="true")
NPM = subprocess.run(["bash", "-c", "command -v npm"], capture_output=True, text=True).stdout.strip()
NPM_ENV["PATH"] = f"{Path(NPM).parent}:{ENV['PATH']}"


def npm(where, *args):
    inside(where)
    p = subprocess.run(["npm", *args], cwd=where, env=NPM_ENV, capture_output=True, text=True)
    if p.returncode:
        raise RuntimeError(p.stderr[-600:])


def tarball(name):
    src = base / "src" / name
    src.mkdir(parents=True)
    (src / "package.json").write_text(json.dumps({"name": name, "version": "1.0.0"}))
    (src / "index.js").write_text("module.exports=1\n")
    npm(src, "pack", "--pack-destination", str(base))
    return f"{name}-1.0.0.tgz"


def project(label, first):
    app = base / label
    app.mkdir()
    raw(["git", "init", "-q", "-b", "main", str(app)])
    (app / ".gitignore").write_text("node_modules/\n")
    (app / "package.json").write_text(json.dumps({"name": label, "version": "1.0.0", "private": True}))
    npm(app, "install", f"../{first}")
    npm(app, "ci")
    git(app, "add", "-A")
    git(app, "commit", "-qm", "lock")
    return app


def verdict(app):
    nm = app / "node_modules"
    hidden = nm / ".package-lock.json"
    committed = json.loads(git(app, "show", "HEAD:package-lock.json").stdout)["packages"]
    wanted = {k: (v.get("version"), v.get("integrity"), bool(v.get("link"))) for k, v in committed.items() if "node_modules/" in k}
    clean = git(app, "status", "--porcelain").stdout.strip() == ""
    agrees = all(wanted.get(k) == v for k, v in author.packages(str(hidden)).items()) and set(wanted) == set(author.packages(str(hidden)))
    try:
        author.check_untouched(str(nm), os.lstat(hidden).st_mtime)
        dates = "no file newer"
    except author.Refused as exc:
        dates = f"refused: {exc}"
    keys = sorted(str(p.relative_to(nm)) for p in nm.rglob("*") if p.name in (".env", "server.key", "id_rsa"))
    ok = clean and agrees and dates == "no file newer"
    return f"{'ACCEPTED' if ok else 'refused '} git clean={clean} record agrees both ways={agrees} dates={dates} | fake keys present: {keys}"


a, b = tarball("pkg-a"), tarball("pkg-b")

app = project("control-added-key", a)
time.sleep(WAIT)
(app / "node_modules/pkg-a/.env").write_text(FAKE)
print("control, key added after the install     :", verdict(app))

for label, args in (("install-again", ["install"]), ("install-new-package", ["install", "--save-exact", f"../{b}"])):
    app = project(label, a)
    time.sleep(WAIT)
    (app / "node_modules/pkg-a/.env").write_text(FAKE)
    (app / "node_modules/server.key").write_text(FAKE)
    time.sleep(WAIT)
    npm(app, *args)
    git(app, "add", "-A")
    git(app, "commit", "-q", "--allow-empty", "-m", "after")
    print(f"key, then npm {' '.join(args)[:22]:<26} :", verdict(app))

keys = base / "my-keys"
keys.mkdir()
(keys / "id_rsa").write_text(FAKE)
time.sleep(WAIT)
app = project("moved-folder", a)
time.sleep(WAIT)
os.rename(keys, app / "node_modules/pkg-a/my-keys")
print("folder with an old key moved in          :", verdict(app))
print("scratch:", base.name)
