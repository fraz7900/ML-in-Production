from operator_tools import *
doorname=project+'-door'
doorenv=D/'door.env'
override=D/'door-memory.yml'
doorenv.write_text('DOOR_DOMAIN=guide-a.test\nDOOR_SERVER_PORT=27732\nDOOR_BIND=127.0.0.1\nDOOR_HTTP_PORT=27742\nDOOR_HTTPS_PORT=27743\nDOOR_TLS=tls internal\nDOOR_PULL_POLICY=never\n')
override.write_text("""services:
  door:
    volumes: !override
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - type: tmpfs
        target: /data
volumes: !reset {}
""")
def door(*args):
    run(['docker','compose','-p',doorname,'--env-file',str(doorenv),'-f',str(S/'front-door/docker-compose.yml'),'-f',str(override),*args])
def connect():
    door('up','-d','--pull','never')
    time.sleep(2)
    assert '200' in run(['curl','-ksS','--noproxy','*','--resolve','guide-a.test:27743:127.0.0.1','-w',' %{http_code}\n','https://guide-a.test:27743/healthz'])
    print('internal door health 200',flush=True)
def rotate():
    connect()
    door('stop')
    a=signup()
    signup()
    signup()
    path='/v1/discovery?languages=en&limit=1'
    cursor=api('GET',path,200,user=a)['nextCursor']
    assert cursor
    api('GET',path+'&cursor='+cursor,200,user=a)
    for field in ['LIVEKIT_API_KEY','LIVEKIT_API_SECRET','DISCOVERY_CURSOR_SECRET']:
        settings[field]=secret()
        up()
        api('GET',path,200,user=a)
        print(field,'sign-in kept',flush=True)
    for i in range(2):
        api('GET',path+'&cursor='+cursor,400,user=a)
    print('stale cursor twice 400, fresh search 200',flush=True)
    look()
    before=set(calls)
    addresses()
    look()
    assert len(set(calls)-before)==3
    print('new alarm paths received',flush=True)
    for role,key in [('yaarian_server','YAARIAN_DB_PASSWORD'),('postgres','YAARIAN_DB_ADMIN_PASSWORD')]:
        new=secret()
        response=interact(['postgres','psql','-U','postgres','-c','\\password '+role],[('Enter new password',new),('Enter it again',new)])
        assert new not in response
        print('hidden prompts completed',role,flush=True)
        settings[key]=new
    up()
    print('accounts after tmpfs recreation',sql("SELECT count(*) FROM accounts"),flush=True)
    assert 'urgent ok' in look()
    connect()
    # A previously closed door under the literal incident steps.
    door('stop')
    server('stop','backend')
    server('ps','-a')
    server('logs','--since','10m','postgres','redis','backend')
    up()
    connect()
    print('incident command block reopened manually stopped door',flush=True)
    door('stop')
    # Check outcome when check cannot read one table, despite the database being up.
    sql('REVOKE SELECT ON erase_line FROM yaarian_server')
    p=sp.run(compose+['exec','-T','backend','node','dist/safety/erase/main.js','check'],env=serverenv,capture_output=True,text=True,timeout=80)
    assert p.returncode==1 and 'erase_failed' in p.stderr
    assert sql('SELECT 1')=='1'
    ready()
    print('erase_failed, database responds, ready 200',flush=True)
    sql('GRANT SELECT ON erase_line TO yaarian_server')
    erase()
def work():
    assert not run(['docker','ps','-aq','--filter','label=com.docker.compose.project='+doorname])
    try: rotate()
    finally:
        door('down')
        for cmd in [['ps','-aq'],['network','ls','-q'],['volume','ls','-q']]:
            assert not run(['docker',*cmd,'--filter','label=com.docker.compose.project='+doorname])
        print('door gone',flush=True)
trial(work)
