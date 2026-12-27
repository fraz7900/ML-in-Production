from pathlib import Path
import json,re,os
os.chdir(Path(__file__).resolve().parent)
assert len(json.loads(Path('findings.json').read_text())['findings'])==2
def log(name):return Path(name+'.log').read_text()
for mode,failed in [('control',0),('reject',4),('string',2),('stall',4)]:
    out=log(mode)
    assert out.count('SECOND '+mode)==4 and out.count('DB DONE')==4 and out.count('PROXY DONE')==2
    assert out.count(' × src/')==failed
assert '25 passed' in log('both')
assert all('rc=0' in log(n).splitlines()[0] for n in ['create','drop','lint','typecheck'])
rows=['run\tload1_before\tload1_after\tlong_us\tten_short_us\tratio\told_wall_ms\texit']
for name in [f'{m}{i}' for m in ('plain','busy') for i in range(10)]+['window','shown','restored','compare-old','compare-oldshown','compare-shown','compare-restored']:
    out=log(name)
    rc,x,y=re.search(r'rc=(\d+) load.*?=\(([\d.]+),.*? -> \(([\d.]+),',out).groups()
    assert 'LOADED ' in out
    assert rc=={'window':'1','compare-oldshown':'124'}.get(name,'0')
    match=re.search(r'RATIO ([\d.]+) (\d+) (\d+)',out)
    wall=re.search(r'WALL ([\d.]+)',out)
    ratio,big,small=match.groups() if match else ('','','')
    if match: assert abs(float(ratio)-10*int(big)/int(small))<1e-6
    rows.append('\t'.join([name,x,y,big,small,ratio,wall[1] if wall else '',rc]))
Path('timings.tsv').write_text('\n'.join(rows)+'\n')
print('\n'.join(rows))
