import base64, hashlib, json, subprocess, tarfile
from pathlib import Path
from datetime import datetime

root = Path("projects/yaarian")
source = Path("/home/fraz79/projects/paseo-trial-repo/data/ws-update")
def unique(pairs):
    d = dict(pairs)
    assert len(d) == len(pairs)
    return d

def lock(ref):
    return json.loads(subprocess.check_output(["git", "show", ref + ":projects/yaarian/package-lock.json"]), object_pairs_hook=unique)

base, head = lock("HEAD^"), lock("HEAD")
def ws(doc):
    return {p:x for p,x in doc["packages"].items() if p.endswith("node_modules/ws") or x.get("name") == "ws" or "registry.npmjs.org/ws/-/" in x.get("resolved", "")}
assert len(ws(head)) == 6 and ws(head).keys() == ws(base).keys()
versions = {"7.5.15":"7.5.16", "8.23.3":"8.23.4"}
for old,new in versions.items():
    contents = []
    for ver, suffix, doc in [(old,"a",base), (new,"b",head)]:
        archive = source / f"ws-{ver}.tgz"
        sri = "sha512-" + base64.b64encode(hashlib.sha512(archive.read_bytes()).digest()).decode()
        paths = [p for p,x in ws(doc).items() if x["version"] == ver]
        assert len(paths) == (5 if ver.startswith("7") else 1)
        for path in paths:
            entry = doc["packages"][path]
            assert entry["integrity"] == sri and entry["resolved"] == "https://registry.npmjs.org/ws/-/" + archive.name
            if suffix == "b":
                assert base["packages"][path]["version"] == old
                for k in ("version","integrity","resolved"):
                    base["packages"][path][k] = entry[k]
        with tarfile.open(archive) as t:
            files = {}
            for m in t:
                assert m.isfile() and m.name.startswith("package/") and ".." not in m.name and m.name not in files
                files[m.name] = (m.mode, t.extractfile(m).read())
        unpacked = source / ("x" + ver[0] + suffix)
        assert {str(p.relative_to(unpacked)):p.read_bytes() for p in unpacked.rglob("*") if p.is_file()} == {p:f[1] for p,f in files.items()}
        if suffix == "b":
            for path in paths:
                for name, (_,data) in files.items():
                    assert (root / path / name.removeprefix("package/")).read_bytes() == data
        pkg = json.loads(files["package/package.json"][1], object_pairs_hook=unique)
        assert pkg["name"] == "ws" and pkg["version"] == ver and pkg["license"] == "MIT"
        assert not any(pkg.get(k) for k in ("dependencies","optionalDependencies","bundledDependencies"))
        assert set(pkg["peerDependencies"]) == {"bufferutil","utf-8-validate"}
        assert all(pkg["peerDependenciesMeta"][k]["optional"] for k in pkg["peerDependencies"])
        assert not set(pkg["scripts"]).intersection(("preinstall","install","postinstall","prepare"))
        assert "package/binding.gyp" not in files
        print(ver,len(files),len(paths),sri,hashlib.sha256(files["package/lib/receiver.js"][1]).hexdigest())
        contents.append(files)
    a,b = contents
    assert a.keys() == b.keys() and all(a[p][0]==b[p][0] for p in a)
    assert {p for p in a if a[p]!=b[p]} == {"package/package.json","package/lib/permessage-deflate.js","package/lib/receiver.js"}
    assert a["package/package.json"][1].replace(old.encode(),new.encode()) == b["package/package.json"][1]
assert base == head
installed = json.loads((root / "node_modules/.package-lock.json").read_bytes())["packages"]
print("registry entries installed",sum(x.get("resolved","").startswith("https://registry.npmjs.org/") for x in installed.values()))
assert set(ws({"packages":installed})) == set(ws(head))
for path, pkg in head["packages"].items():
    for k in ("dependencies","peerDependencies","optionalDependencies","devDependencies"):
        if "ws" in pkg.get(k,{}):
            print(path,k,pkg[k]["ws"])
for t in ["17:26","17:28"]:
    print(datetime.fromisoformat("2027-01-02T03:40:00+00:00") - datetime.fromisoformat("2026-12-18T"+t+":00+00:00"))
