"""Run from repository root. Only renders Compose config. No containers."""
import os, subprocess, json
from pathlib import Path
settings=Path('projects/yaarian/infra/server/server.env.example').resolve()
env=dict(os.environ, YAARIAN_SERVER_ENV=str(settings), YAARIAN_BACKEND_IMAGE='yaarian-backend:t051-h3a')
# Simulate a shell where someone followed projects/yaarian/README.md line 10.
env.update(YAARIAN_PG_PORT='15432', YAARIAN_REDIS_PORT='16379')
data=json.loads(subprocess.check_output(['docker','compose','-p','yaarian-set-rev2-a',
    '--env-file',str(settings),'-f','projects/yaarian/infra/server/docker-compose.yml',
    'config','--format','json'],env=env))['services']
for name,url in [('postgres','DATABASE_URL'),('redis','REDIS_URL')]:
    port=data[name]['ports'][0]['published']
    assert '127.0.0.1:'+port in data['backend']['environment'][url], (name,port,'backend URL points elsewhere')
