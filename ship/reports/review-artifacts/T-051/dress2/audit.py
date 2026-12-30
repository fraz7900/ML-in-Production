"""Check every server output line, retaining request counts but no duration buckets."""
from collections import Counter
import json,re
from pathlib import Path
lines=Path("data/dress2/server.log").read_text().splitlines()
counts=Counter()
for n,line in enumerate(lines,1):
    if line in ('files_not_built','files_limit_setting_required'):
        counts[line]+=1
        continue
    obj=json.loads(line)
    if obj=={"commit":"unknown"} or obj=={"error":"erase_late"}:
        counts[line]+=1
        continue
    if 'duration' in obj:
        assert type(obj.pop('duration')) in (float,int),n
    assert set(obj) in (set(['method','route','status']),set(['method','route','status','error'])),n
    assert obj['method'] in ('GET','POST','PUT','DELETE'),n
    assert re.fullmatch(r"unknown|/v1/[a-zA-Z:/-]+",obj['route']),n
    assert obj.get('error') in (None,'unauthorized','invalid_request','conflict','not_found','kind_disabled','suspended','invitation_required'),n
    assert obj['status'] in (200,201,204,400,401,403,404,409),n
    counts[json.dumps(obj,sort_keys=True)]+=1
for group,count in sorted(counts.items()):
    print(count,group)
print("All lines",len(lines))
assert sum(counts.values())==len(lines)
