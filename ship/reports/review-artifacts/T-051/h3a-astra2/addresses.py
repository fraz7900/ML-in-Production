"""Render only, no network. Use synthetic settings under the review folder."""
import subprocess,json,os,re
from pathlib import Path
s=Path(__file__).resolve().parent
src=Path('projects/yaarian').resolve()
env=s/'cases.env'
fn=(src/'infra/server/README.md').read_text().splitlines()[11].replace('yaarian-server','yaarian-set-rev2-a').replace('<file>',str(env))
text=(src/'infra/server/server.env.example').read_text().replace('<image name and tag>','yaarian-backend:t051-h3a').replace('<random>','a'*64)
shell=dict(os.environ,YAARIAN_PG_PORT='15432',YAARIAN_REDIS_PORT='16379',DATABASE_URL='ignored',REDIS_URL='ignored',YAARIAN_DB_PASSWORD='ignored',COMPOSE_PROJECT_NAME='other')
def check(label,port,password='b'*64):
    filled=text.replace('<another random>',password).replace('=5432','= '+port).replace('=6379','= '+port)
    env.write_text(filled+'\nDATABASE_URL=ignore\nREDIS_URL=ignore\nPGHOST=ignored\nPGPORT=12345\nPGDATABASE=ignored\n')
    r=subprocess.run(['bash','-c',fn+'\nserver config --format json'],cwd=src,env=shell,capture_output=True,text=True)
    if r.returncode: return [label,'Compose refused']
    data=json.loads(r.stdout)['services']
    urls=data['backend']['environment']
    js="""const {Client}=require('pg');const Redis=require('ioredis');
    try{const p=new Client(process.argv[1]);const r=new Redis(process.argv[2],{lazyConnect:true});
    console.log(p.host,p.port,p.database,r.options.host,r.options.port)}catch(e){console.log('invalid URL')}"""
    seen=subprocess.check_output(['node','-e',js,urls['DATABASE_URL'],urls['REDIS_URL']],cwd=src,text=True,env=dict(shell,PGHOST='ignored',PGPORT='12345',PGDATABASE='ignored'))
    return [label,'published',*(str(data[k]['ports'][0].get('published')) for k in ('postgres','redis')),'clients',seen.strip()]
env.touch(mode=0o600)
try:
    rows=[check(x,x) for x in ['28529','028529','020000','0','28529-28532','','65536','+28529','28529/tcp']]
    rows.append(check('non-hex with delimiters','28529','test@127.0.0.1:28538/other#'))
    report='\n'.join(' '.join(row) for row in rows)
    print(report)
    (s/'addresses.txt').write_text(report)
finally:
    env.write_text('')
