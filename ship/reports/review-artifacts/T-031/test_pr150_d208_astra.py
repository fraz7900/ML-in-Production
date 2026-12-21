import json
import pytest
from test_restack_verify import restack, verify, evidence

@pytest.mark.parametrize("case,base,failed", [
    ("single", "unrelated/file.txt", None),
    ("child", "src/app/sub/file.txt", "disjoint_areas"),
    ("parent", "src/file.txt", "disjoint_areas"),
    ("sibling", "src/app2/file.txt", None),
    ("gate", "unrelated/file.txt", "originals_valid"),
])
def test_delta(tmp_path, monkeypatch, case, base, failed):
    heads = restack(tmp_path, monkeypatch, pr_file="src/app/x.txt", base_file=base)
    if case == "gate":
        path = tmp_path / "ship/reviews/T-031.1.json"
        record = json.loads(path.read_text())
        assert record["verdict"] == "PASS"
        record["gate"] = "INCONCLUSIVE"
        path.write_text(json.dumps(record))
    print(case)
    assert verify(tmp_path, monkeypatch, heads) == int(bool(failed))
    checks = evidence(tmp_path, heads[1])["checks"]
    assert [k for k,v in checks.items() if not v["passed"]] == ([failed] if failed else [])
    assert len(checks["clean_merge"]["inputs"]["merges"]) == 1
