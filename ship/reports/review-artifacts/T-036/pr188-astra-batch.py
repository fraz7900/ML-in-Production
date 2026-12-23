from pathlib import Path
import json, subprocess, tempfile, os
root=Path.cwd()
work=Path(tempfile.mkdtemp(dir=root/'data',prefix='astra-'))
print(work,flush=True)
y=root/'projects/yaarian'
backend=y/'services/backend'
sandbox=work/'services/backend'
sandbox.parent.mkdir()
(work/'tsconfig.base.json').symlink_to(y/'tsconfig.base.json')
subprocess.run(['cp','-R',backend,sandbox],check=True)
(work/'node_modules').symlink_to(y/'node_modules')
route=sandbox/'src/safety/routes.ts'
mig=sandbox/'migrations/025_report_evidence.sql'
ev=sandbox/'src/report-evidence.test.ts'
mt=sandbox/'src/report-evidence-migration.test.ts'
app=sandbox/'src/app.ts'
original={p:p.read_text() for p in (route,mig,ev,mt,app)}
results=[]
def run(name,test=ev,edits=(),baseline=False,pattern=None):
    for p,src in original.items():
        for path,a,b in edits:
            if path==p:
                assert src.count(a)==1,(name,a)
                src=src.replace(a,b)
        if edits: p.write_text(src)
    log=work/(name+'.log')
    report=work/(name+'.json')
    args=[y/'node_modules/.bin/vitest','run','--no-fsModuleCache','src/'+test.name,'--reporter=default','--reporter=json','--outputFile.json='+str(report)]
    if pattern: args.extend(['-t',pattern])
    with log.open('w') as out:
        rc=subprocess.run(args,cwd=backend if baseline else sandbox,stdout=out,stderr=subprocess.STDOUT,env=dict(os.environ,NO_COLOR='1')).returncode
    data=json.loads(report.read_text()) if report.exists() else {}
    n=data.get('numPassedTests',0)
    f=data.get('numFailedTests',0)
    selected=[r['name'] for r in data.get('testResults',[])]
    valid=n+f>0 and len(selected)==1 and selected[0].endswith('/'+test.name)
    print(name,rc,n,f,'selected' if valid else 'INVALID',flush=True)
    if not valid or (rc and (baseline or not f)): print(log.read_text()[-1200:],flush=True)
    results.append([name,rc,n,f,valid])
    (work/'results.json').write_text(json.dumps(results))
    return valid and rc==0
for t in (ev,mt,Path('call-refs-reports.test.ts'),Path('lock-sites.test.ts')):
    run('head-'+t.stem,t,baseline=True)
probe="""      await pool.query("BEGIN");
      await pool.query(`
        INSERT INTO reports (id, reporter, target, context, category, message_id, created_at, retain_until)
        VALUES ('rpt_own','acct_b','acct_a','chat','other','msg_one',now(),now()+interval '30 days');
        INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES ('acct_c','ev_c','2026-12-16', true);
        INSERT INTO reports (id, reporter, target, context, category, message_id, created_at, retain_until)
        VALUES ('rpt_other','acct_c','acct_b','chat','other','msg_two',now(),now()+interval '30 days');
      `);
      await pool.query(await readFile(new URL(MIGRATION, directory), "utf8"));
      console.log("LOCKS", (await pool.query("SELECT relation::regclass::text,mode FROM pg_locks WHERE pid=pg_backend_pid() AND relation IN ('reports'::regclass,'messages'::regclass) ORDER BY 1,2")).rows);
      console.log("TRIGGERS", (await pool.query("SELECT tgname,tgenabled,pg_get_triggerdef(oid) FROM pg_trigger WHERE tgrelid='reports'::regclass AND NOT tgisinternal")).rows);
      const mismatches = (await pool.query("SELECT id FROM reports WHERE id IN ('rpt_own','rpt_other') AND evidence_text IS NOT NULL ORDER BY id")).rows;
      await pool.query("ROLLBACK");
      expect(mismatches).toEqual([]);
"""
run('legacy',mt,[(mt,'      const before = await rows();',probe+'      const before = await rows();')])
before=original[ev].split('    expect(changed,')[1].split('  });\n\n  // F-T-036-2')[0]
run('vanish',ev,[(ev,"UPDATE messages SET text = 'edited', sent_at = sent_at + interval '1 hour'","UPDATE messages SET id = id || '_moved'"),(ev,'''      expect((await report(reporter, target, { context: "chat", messageId: message.id })).statusCode).toBe(204);
    } finally''','''      const res = await report(reporter, target, { context: "chat", messageId: message.id });
      console.log("missing key",res.statusCode,res.body);
      expect(res.statusCode).toBe(500);
      expect(res.body).toBe('{"error":"internal"}');
      expect(logLines.join("")).not.toContain("seen by the check");
    } finally'''),(ev,'    expect(changed,'+before,'    expect(changed).toBe(true);\n    expect(await evidence(reporter)).toEqual([]);\n')],pattern='keeps what the check')
run('scratch-control',ev,[(route,'// The read','// The read')])
def mutation(name,a,b,path=route,t=ev,pattern=None):
    run(name,t,[(path,a,b)],pattern=pattern)
mutation('text','evidence?.text, evidence?.sent_at','body.text ?? "different", evidence?.sent_at',pattern='stores the exact')
mutation('micros','m.sent_at::text','m.sent_at',pattern='stores the exact')
mutation('reread','evidence?.text, evidence?.sent_at','body.messageId ? (await one(db,"SELECT text FROM messages WHERE id = $1",[body.messageId]))?.text : undefined, evidence?.sent_at',pattern='keeps what the check')
mutation('row-lock','f.account_b = $4','f.account_b = $4 FOR SHARE OF m',pattern='takes no row lock')
mutation('sender','m.sender = $2','$2::text IS NOT NULL',pattern='answers 404')
mutation('pair','f.account_a = $3 AND f.account_b = $4','$3::text IS NOT NULL AND $4::text IS NOT NULL',pattern='answers 404')
mutation('unknown','if (body.messageId && !evidence)','if (false)',pattern='answers 404')
mutation('after-block','f.account_b = $4','f.account_b = $4 AND f.removed_at IS NULL',pattern='blocked the sender')
mutation('without-id','evidence?.text, evidence?.sent_at','evidence?.text ?? "wrong", evidence?.sent_at ?? now',pattern='has no evidence')
mutation('half','(evidence_text IS NULL) = (evidence_sent_at IS NULL) AND ','',mig,ev,'refuses a half')
mutation('orphan',' AND (evidence_text IS NULL OR message_id IS NOT NULL)','',mig,ev,'refuses a half')
mutation('backfill','messages.id = reports.message_id','messages.id = reports.message_id AND NOT reports.preserved',mig,mt)
mutation('old-retention','SET evidence_text','SET retain_until = reports.retain_until + interval \'1 day\', evidence_text',mig,mt)
mutation('new-retention','config.REPORT_RETENTION_DAYS * DAY_MS','(config.REPORT_RETENTION_DAYS + 1) * DAY_MS')
mutation('failure-response','return reply.code(statusCode).send({ error: code });','return reply.code(statusCode).send({ error: String(error) });',app,ev,'INSERT fails')
mutation('failure-log','app.setErrorHandler(async (error: unknown, request, reply) => {','app.setErrorHandler(async (error: unknown, request, reply) => { console.error(error.detail);',app,ev,'INSERT fails')
mutation('failure-object','app.setErrorHandler(async (error: unknown, request, reply) => {','app.setErrorHandler(async (error: unknown, request, reply) => { console.error({detail:error.detail});',app,ev,'INSERT fails')
marker='if (body.messageId && !evidence)'
mutation('success-log',marker,'console.log(evidence?.text); '+marker,pattern='report succeeds')
mutation('success-object',marker,'console.log(evidence); '+marker,pattern='report succeeds')
mutation('header',marker,'if(evidence) reply.header("x-test",evidence.text); '+marker,pattern='report succeeds')
mutation('event',marker,'if(evidence) delivery.event([me], { type:"block.applied", accountId:evidence.text }); '+marker,pattern='report succeeds')
mutation('push',marker,'if(evidence) delivery.standard(me, { text:evidence.text }); '+marker,pattern='report succeeds')
mutation('new-retention-call','config.REPORT_RETENTION_DAYS * DAY_MS','(config.REPORT_RETENTION_DAYS + 1) * DAY_MS',route,Path('call-refs-reports.test.ts'))
mutation('no-keys','await lockPairKeys(db, [me, target], "shared");','',route,Path('call-refs-reports.test.ts'))
mutation('account-lock',marker,'await db.query("SELECT id FROM accounts WHERE id=$1 FOR UPDATE", [me]); '+marker,route,Path('lock-sites.test.ts'))
mutation('shared-keys','await lockPairKeys(db, [me, target], "shared");','await lockPairKeys(db, [me, target], "exclusive");',route,Path('call-refs-reports.test.ts'))
mutation('changed-note','body.category, body.text, body.messageId','body.category, evidence?.text, body.messageId')
mutation('clear-preservation','SET evidence_text','SET preserved = false, evidence_text',mig,mt)
mutation('omit-backfill','messages.id = reports.message_id','messages.id = reports.message_id AND reports.preserved',mig,mt)
mutation('copy-after-read','evidence?.text, evidence?.sent_at','evidence?.text, body.messageId ? (await one(db,"SELECT sent_at::text FROM messages WHERE id = $1",[body.messageId]))?.sent_at : undefined',pattern='keeps what the check')
assert all(r[-1] for r in results)
