from pathlib import Path
import re,json
scratch=Path(__file__).resolve().parent
y=scratch.parents[1]/'projects/yaarian'
pages=[y/'infra/server/RUNBOOK.md',y/'infra/server/README.md',y/'services/backend/README.md']
links=0
for page in pages:
    for label,url in re.findall(r'\[([^\]]+)\]\(([^)]+)\)',page.read_text()):
        path,_,anchor=url.partition('#')
        dest=(page.parent/path).resolve() if path else page
        assert dest in pages
        sections=re.split(r'(?=^#+ )',dest.read_text(),flags=re.M)[1:]
        if anchor:
            sections=[s for s in sections if re.sub(r'[^\w -]','',s.splitlines()[0].lstrip('# ').lower()).replace(' ','-')==anchor]
        assert sections,(label,url)
        if 'must not count' in label: assert '**An image that must not count**' in sections[0]
        links+=1
print(links,'resolved links')
source=(y/'scripts/server-command.test.ts').read_text()
source=source.replace('../infra/server/yaarian.sh','../../projects/yaarian/infra/server/yaarian.sh').replace('../../../data/h6/','./cases/')
(scratch/'subset.mts').write_text(source)
r=json.loads((scratch/'result.json').read_text())['slices'][0]
for f in r['findings']:
    print(f['id'],(y.parents[1]/f['file']).read_text().splitlines()[f['line']-1][:90])
