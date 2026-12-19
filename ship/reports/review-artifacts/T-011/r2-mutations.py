# Run in projects/yaarian at 4305ce5 after npm run build:shared.
from pathlib import Path
from subprocess import run
from shutil import copytree
import tempfile
cases=[
(1,'token','maxRoomTokenTtlSeconds = 60','maxRoomTokenTtlSeconds = 600'),
(1,'token','ttlSeconds > 0','ttlSeconds >= 0'),
(2,'client','[signalingProtocol, this.session]','[this.session, signalingProtocol]'),
(2,'client','this.socket.protocol === signalingProtocol','Boolean(this.socket.protocol)'),
(3,'privacy','if (start > 0 &&','if (start > 0 || false &&'),
(3,'privacy','if (end < run.length &&','if (end < run.length || false &&'),
(4,'backend','5432/${namespace}','5432/shared'),
(4,'backend','REDIS_PREFIX: namespace','REDIS_PREFIX: "shared"'),
(4,'backend','...isolatedStorage(', '...process.env, ...isolatedStorage('),
(4,'backend','randomBytes(12).toString("hex")','"a".repeat(24)'),
(5,'client','loopback &&','true &&'),
(5,'client','url.origin === this.origin','true'),
(5,'client','redirect: "error"','redirect: "follow"'),
(7,'privacy','"realname",','"unused",'),
(7,'privacy','"devicemodel",','"unused",'),
(7,'privacy','"timezone",','"unused",'),
]
for n,mod,old,new in cases:
    d=Path(tempfile.mkdtemp(dir=Path.cwd(),prefix='guard-'))
    copytree("scripts",d/"scripts")
    file=d/f'scripts/e2e-{mod}.ts'
    s=file.read_text()
    assert s.count(old)==1
    file.write_text(s.replace(old,new))
    p=run(['node','--import','tsx',d/'scripts/e2e-smoke.ts'],capture_output=True,text=True)
    output=p.stdout+p.stderr
    lines=output.split('failing tests:')[0].splitlines()
    failures=[line for line in lines if '✖ F-T-' in line]
    assert p.returncode==1 and len(failures)==1 and f'F-T-011-{n}:' in failures[0] and 'pass 5' in output and 'fail 1' in output,output
    print(old,'->',new,'| exit 1, five passed |',failures[0],flush=True)
