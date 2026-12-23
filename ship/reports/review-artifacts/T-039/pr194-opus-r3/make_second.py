"""Second pass: probes against the survivors, saved reproductions against the old source, and the settle() variant."""
import json
import pathlib
import subprocess

from importlib.util import module_from_spec, spec_from_file_location

HERE = pathlib.Path(__file__).resolve().parent
spec = spec_from_file_location("mm", HERE / "make_mutants.py")
mm = module_from_spec(spec)
spec.loader.exec_module(mm)

survivors = ["m02", "m04", "m05", "m06", "m07", "m09", "m12", "m13", "m14", "m17", "m18", "m20", "m21", "m22", "m23", "m25"]
projects = [mm.project(f"probe_{n}", f, [str(HERE / "break.probe.test.ts")]) for n, f in mm.projects if n[:3] in ["m00", *survivors]]

old = HERE / "old_source"
old.mkdir(exist_ok=True)
for name in mm.FILES:
    text = subprocess.run(
        ["git", "show", f"7e33cb3d:projects/yaarian/apps/mobile/src/calls/{name}.ts"], check=True, capture_output=True, text=True, cwd=HERE
    ).stdout
    (old / f"{name}.ts").write_text(mm.absolute(text))
repro = [str(mm.APP / "__tests__" / f"{t}.test.ts") for t in ("pr194AstraR1", "astraOwnership", "astraCoverage")]
projects.append(mm.project("old_source_repro", old, repro))

source = (mm.APP / "__tests__/sdkMediaRoomPublish.test.ts").read_text()
marker = 'await expect(pending).rejects.toThrow("publish_failed");\n    await settle();\n'
assert source.count(marker) == 1
variant = source.replace(marker, 'await expect(pending).rejects.toThrow("publish_failed");\n').replace('"../', f'"{mm.APP}/')
(HERE / "nosettle.variant.test.ts").write_text(variant)
projects.append(mm.project("no_extra_settle", HERE / "mutants/m00_none", [str(HERE / "nosettle.variant.test.ts")]))

(HERE / "second.config.json").write_text(json.dumps({"rootDir": str(mm.APP), "projects": projects}, indent=1))
print(len(projects), "projects")
