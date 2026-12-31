from common import *
preflight([*range(27730,27741),27744])
migrations=D/'build/services/backend/migrations'
if not migrations.exists(): migrations.symlink_to(B/'migrations',target_is_directory=True)
try:
    start()
    # Use scratch-only test copies, both assigned ports explicit and an inherited third held throughout.
    src=(B/'src/app.test.ts').read_text()
    fixture=src[:src.index('describe("buildApp"')]+src[src.index('describe.skipIf'):src.index('  it("591:')]+src[src.index('  it.each(["PORT"'):src.index('  it("still prints only startup_failed')]+'});\n'
    fixture=fixture.replace('from "./','from "' + str(B/'src')+'/').replace('fileURLToPath(new URL("..", import.meta.url))',repr(str(B)))
    fixture=fixture.replace('function listenOnFreePort()', 'let next=27734;\nfunction listenOnFreePort()').replace('server.listen(0,','server.listen(next++,')
    if not (D/'node_modules').exists(): (D/'node_modules').symlink_to(Y/'node_modules',target_is_directory=True)
    vitest=[str(Y/'node_modules/.bin/vitest'),'run','--root',str(D),'--maxWorkers=1','--testTimeout=25000','--reporter=verbose']
    db='postgresql://postgres:'+settings['YAARIAN_DB_ADMIN_PASSWORD']+'@127.0.0.1:27730/postgres'
    testenv=dict(env,YAARIAN_TEST_DATABASE='yaarian_h14_a_test',DATABASE_URL=db,REDIS_URL='redis://127.0.0.1:27731',DEPLOY_ENV='test',LIVEKIT_WEBHOOK_PORT='27740',PORT='27740',NODE_OPTIONS='--max-old-space-size=512')
    with socket.socket() as held:
        held.bind(('127.0.0.1',27740))
        held.listen()
        for case in ['control','released','inherited']:
            data=fixture
            if case!='control':
                data=data.replace('[name]: String(portOf(blocker))','[name]: name === "PORT" ? port : webhookPort')
            if case=='inherited':
                data=data.replace('LIVEKIT_WEBHOOK_PORT: webhookPort,','').replace('PORT: port,','')
            (D/'collision.test.ts').write_text(data)
            p=sp.run(vitest+['collision.test.ts'],env=testenv,cwd=B,text=True,capture_output=True,timeout=70)
            out=re.sub(r'\x1b\[[0-9;]*m','',p.stdout+p.stderr)
            print(case,p.returncode,flush=True)
            for line in out.splitlines():
                if re.search('prints only port_in_use|Tests  |Test Files|expected null|Cannot find|No test files|Error:|failed to load',line) and not re.search('://|password|token',line,re.I):
                    print(line[:190],flush=True)
            assert p.returncode==(1 if case=='released' else 0)
            if case=='released': assert '2 failed' in out and ('expected null' in out or 'expected +0' in out)
        # Built entry point with the webhook off and its configured port taken.
        appenv=dict(testenv,PORT='27744',LIVEKIT_WEBHOOK_ENABLED='false',DATABASE_URL=db.removesuffix('/postgres')+'/yaarian_h14_a_test')
        proc=sp.Popen(['node',str(D/'build/services/backend/dist/index.js')],env=appenv,cwd=B,stdout=sp.PIPE,stderr=sp.PIPE)
        try:
            import http.client
            for _ in range(50):
                if proc.poll() is not None: raise RuntimeError('disabled webhook startup failed')
                try:
                    conn=http.client.HTTPConnection('127.0.0.1',27744,timeout=2)
                    conn.request('GET','/readyz')
                    assert conn.getresponse().status==200
                    conn.close()
                    print('disabled webhook, configured port occupied, ready 200')
                    break
                except ConnectionRefusedError: time.sleep(.1)
            else: raise RuntimeError('no answer')
        finally:
            if proc.poll() is None: proc.terminate()
            proc.wait(timeout=10)
finally:
    cleanup()
