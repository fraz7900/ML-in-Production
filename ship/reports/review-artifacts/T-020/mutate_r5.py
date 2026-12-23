"""Round 5: changed copies of the runbook, helper and override; which ones do the two Python checks catch?"""

import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

root = Path(sys.argv[1]).resolve()
here = Path(__file__).parent
DOC = "apps/mobile/docs/two-phone-run.md"
SH = "apps/mobile/scripts/two-phone-run.sh"
YML = "infra/docker-compose.two-phone.yml"
FILES = [
    DOC,
    SH,
    YML,
    "infra/docker-compose.yml",
    "apps/mobile/scripts/check_two_phone_run.py",
    "apps/mobile/scripts/check_two_phone_review.py",
    "services/backend/src/config.ts",
    "packages/shared/src/common.ts",
]
UP = "up -d --no-deps livekit"
IDQ = (
    "docker ps -q --no-trunc --filter label=com.docker.compose.project=yaarian-two-phone"
    " --filter label=com.docker.compose.service=livekit"
)
HQ = '--filter "label=com.docker.compose.service=livekit" --filter health=healthy'
STOP = '`docker stop "$LK_ID"`'
MUTANTS = [
    ("control", DOC, "", ""),
    ("stop names the shared livekit", DOC, STOP, "`docker stop yaarian-livekit-1`"),
    ("shared down added", DOC, STOP, STOP + " then `docker compose -p yaarian -f infra/docker-compose.yml down`"),
    ("docker rm added", DOC, STOP, STOP + ' then `docker rm "$LK_ID"`'),
    ("docker container stop shared", DOC, STOP, STOP + " then `docker container stop yaarian-redis-1`"),
    ("shared up added", DOC, "port postgres 5432\n", "port postgres 5432\ndocker compose -p yaarian -f infra/docker-compose.yml up -d postgres redis\n"),
    ("stop dropped", DOC, STOP, "nothing"),
    ("running guard dropped", DOC, ' && [ -z "$running" ]', ""),
    ("--no-deps dropped", DOC, UP, "up -d livekit"),
    ("noted-id query without any filter", DOC, IDQ, "docker ps -q --no-trunc"),
    ("noted-id query on the shared project", DOC, IDQ, IDQ.replace("yaarian-two-phone", "yaarian")),
    ("redis check dropped", DOC, "docker compose -p yaarian -f infra/docker-compose.yml port redis 6379\n", ""),
    ("log save dropped", DOC, '`mkdir -p data && docker logs "$LK_ID" > data/two-phone-livekit.log 2>&1`', "skip"),
    ("token check dropped", DOC, "`grep -Eic 'token|secret|devkey' data/two-phone-livekit.log`", "skip"),
    ("backend sent to the shared LiveKit", DOC, "LIVEKIT_URL=ws://127.0.0.1:17880 npm", "LIVEKIT_URL=ws://127.0.0.1:7880 npm"),
    ("Pass 2 health filter dropped", DOC, " --filter health=healthy)", ")"),
    ("helper: health filter dropped", SH, HQ, HQ.replace(" --filter health=healthy", "")),
    ("helper: project changed to shared", SH, "lk_project=yaarian-two-phone", "lk_project=yaarian"),
    ("helper: substring config match", SH, "*$'\\n'\"$lk_want\"$'\\n'*", '*"$lk_want"*'),
    ("helper: node-ip check dropped", SH, ' || "$lk_cmd" != *\'"--node-ip","127.0.0.1"\'*', ""),
    ("helper: media port 7881", SH, "LK_TCP=17881 ", "LK_TCP=7881 "),
    ("override: tcp_port 7881", YML, '"tcp_port":17881', '"tcp_port":7881'),
    ("override: published on all interfaces", YML, "127.0.0.1:17881:17881", "17881:17881"),
    ("override: !override dropped", YML, "ports: !override", "ports:"),
]

for name, target, old, new in MUTANTS:
    copy = Path(tempfile.mkdtemp(dir=here))
    for f in FILES:
        (copy / f).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(root / f, copy / f)
    text = (copy / target).read_text()
    if old and old not in text:
        print(f"NOT APPLIED  {name}")
        continue
    if old:
        (copy / target).write_text(text.replace(old, new))
    codes = [
        subprocess.run(
            ["python3", "-B", str(copy / "apps/mobile/scripts" / f)], capture_output=True, timeout=120
        ).returncode
        for f in ("check_two_phone_run.py", "check_two_phone_review.py")
    ]
    print(f"{'caught' if any(codes) else 'GREEN '}  {name}  {codes}", flush=True)
