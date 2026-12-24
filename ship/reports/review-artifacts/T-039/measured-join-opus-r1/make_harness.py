"""Makes harness.mts from the command test's own stand-ins (everything before its first test), for the probes."""
from pathlib import Path

HERE = Path(__file__).resolve().parent
SCRIPTS = HERE.parents[1] / "projects" / "yaarian" / "scripts"
source = (SCRIPTS / "phone-call-test.test.ts").read_text()
head = source[: source.index("beforeEach(")]
head = head.replace('from "./', f'from "{SCRIPTS}/').replace('.js";', '.ts";')
head = head.replace('fileURLToPath(new URL("../", import.meta.url))', f'"{HERE}/world"')
head = head.replace("function createHarness(", "export function createHarness(")
(HERE / "harness.mts").write_text(head)
