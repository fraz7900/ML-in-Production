"""Check the actual image-listing shell fragment with a failed sha256sum."""
import subprocess
import tempfile
from pathlib import Path

here = Path(__file__).resolve().parent
source = (here.parents[1]/'projects/yaarian/infra/server/yaarian.sh').read_text()
script = source.split('cd /app/services/backend/migrations && ')[1].split("') ||")[0]
with tempfile.TemporaryDirectory(dir=here) as folder:
    sql=Path(folder)/'048_new.sql'
    sql.write_text('-- back: yes\nSELECT 42;\n')
    good=subprocess.run(['sh','-c',script],cwd=folder)
    assert good.returncode==0
    failure=subprocess.run(['sh','-c','sha256sum() { return 1; }\n'+script],cwd=folder)
    print('failed checksum, outer status',failure.returncode)
    assert failure.returncode!=0
