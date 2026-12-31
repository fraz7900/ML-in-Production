from pathlib import Path
import subprocess as sp
import io, tarfile

here = Path(__file__).resolve().parent
backend = here.parents[1] / 'projects/yaarian/services/backend'
base = 'yaarian-backend:t051-h9a'
label = 'org.opencontainers.image.revision'
a = 'bcc3633a8c4858bb0d69de24da83bdb90e32e82b'
assert sp.check_output(['git','rev-parse','HEAD']).decode().strip() == a
for tag in ['main7-a','main7-b']:
    assert not sp.check_output(['docker','image','ls','-q','yaarian-backend:'+tag]).strip()
archive = sp.check_output(['docker','run','--rm','--pull','never','--network','none',
    '--read-only','--entrypoint','tar',base,'-C','/app/services/backend','-cf','-','migrations'])
with tarfile.open(fileobj=io.BytesIO(archive)) as t:
    old = {m.name:t.extractfile(m).read() for m in t if m.isfile()}
new = {str(p.relative_to(backend)):p.read_bytes() for p in (backend/'migrations').rglob('*') if p.is_file()}
print('Base and main migrations',len(old),len(new),'equal',old==new,flush=True)
recipe = 'FROM '+base+'\nCOPY dist /app/services/backend/dist\n'
if old != new:
    recipe += 'COPY migrations /app/services/backend/migrations\n'
file = here/'Dockerfile'
file.write_text(recipe)
for suffix,rev in [('a',a),('b','b'*40)]:
    image = 'yaarian-backend:main7-'+suffix
    sp.run(['docker','build','--network','none','--pull=false','--label',label+'='+rev,
            '-f',file,'-t',image,backend],check=True)
    got = sp.check_output(['docker','image','inspect','-f','{{index .Config.Labels "'+label+'"}}',image])
    assert got.decode().strip()==rev
    print(image,rev,flush=True)
