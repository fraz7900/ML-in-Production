"""Restore only my probe's exact generated loopback fixture to its original zero bytes."""
from pathlib import Path
import re
fixture = Path('/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-051/h9b-astra3/look file')
with fixture.open('r+b') as f:
    data = f.read()
    match = re.fullmatch(rb'YAARIAN_LOOK_PROJECT=yaarian-set-rev9-a3\nYAARIAN_LOOK_PORT=(\d+)\n' +
                         b''.join(b'YAARIAN_LOOK_'+name.upper()+rb'_URL=http://127\.0\.0\.1:\1/'+name+b'\n'
                                  for name in (b'erasing',b'urgent',b'well')),data)
    assert len(data)==225 and match and fixture.stat().st_mtime_ns==1798664273678046231
    f.truncate(0)
print('restored',fixture.stat().st_size)
