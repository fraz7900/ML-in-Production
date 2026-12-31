import re
from pathlib import Path
base=Path('projects/yaarian/infra/server')
guide=base/'RUNBOOK.md'
def slug(s): return re.sub('[^a-z0-9 -]','',s.lower()).replace(' ','-')
links=re.findall(r'\]\(([^)]+)\)',guide.read_text())
for item in links:
    file,_,anchor=item.partition('#')
    dst=(base/file) if file else guide
    assert dst.is_file()
    if anchor:
        headings={slug(m) for m in re.findall('^#+ (.*)$',dst.read_text(),re.M)}
        assert anchor in headings, item
print(len(links),'guide links OK')
assert 'RUNBOOK.md' in (base/'README.md').read_text()
assert '### For the first outside test' in (base/'../../services/backend/README.md').read_text()
