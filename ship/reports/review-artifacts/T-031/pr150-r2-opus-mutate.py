import shutil, subprocess, sys, pathlib
root = pathlib.Path(sys.argv[1]); src = (root/"scripts/restack_verify.py").read_text()
M = {
 "r1_always": ("same_patches and same_commit_diffs and same_diff and range_unchanged and not dropped_merges,", "True,"),
 "r1_no_commit_diffs": ("same_patches and same_commit_diffs and", "same_patches and"),
 "r1_no_range": ("and range_unchanged and", "and"),
 "r1_no_dropped": ("and not dropped_merges,", ","),
 "r1_no_patchid": ("same_patches and same_commit_diffs", "same_commit_diffs"),
 "r2_always": ("forward and bool(results) and all(entry[\"matches\"] for entry in results),", "True,"),
 "r2_no_forward": ("forward and bool(results)", "bool(results)"),
 "r3_always": ("not overlaps and not protected_paths,", "True,"),
 "r3_no_areas": ("or any(fnmatchcase(path, pattern) for pattern in pr_areas)", ""),
 "r3_no_protected": ("not overlaps and not protected_paths,", "not overlaps,"),
 "r4_always": ("len(runs) < CI_LIMIT\n        and not missing", "True or len(runs) < CI_LIMIT\n        and not missing"),
 "r4_no_status": ("entry[\"status\"] == \"completed\" and ", ""),
 "r5_always": ("        all(\n            role in latest", "        True or all(\n            role in latest"),
 "r5_gate_any": ("latest[role][\"gate\"] in (\"PASS\", None)", "True"),
 "r5_no_anyfail": ("and not any(\"FAIL\" in (entry[\"verdict\"], entry[\"gate\"]) for entry in matching)", ""),
 "r5_no_opus": ("if critical else [\"review-astra-\"]", "if False else [\"review-astra-\"]"),
 "err_narrow": ("except Exception as exc:", "except (OSError, ValueError, KeyError, TypeError, IndexError) as exc:"),
 "val_no_tz": ("if written_at.tzinfo is None:", "if False:"),
}
for name, (a, b) in M.items():
    assert src.count(a) == 1, name
    d = root/f"data/r2opus/mut/{name}"; d.mkdir(parents=True, exist_ok=True)
    shutil.copy(root/"scripts/test_restack_verify.py", d/"test_restack_verify.py")
    (d/"restack_verify.py").write_text(src.replace(a, b))
    r = subprocess.run([sys.executable, "-m", "pytest", "-q", "-x", "-p", "no:cacheprovider", str(d/"test_restack_verify.py")],
                       env={**__import__("os").environ, "PYTHONPATH": str(d)}, capture_output=True, text=True, cwd=root)
    print(f"{name:20} {'KILLED' if r.returncode else 'SURVIVED'}  {r.stdout.strip().splitlines()[-1]}")
