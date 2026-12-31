from operator_tools import *
def work():
    assert 'erasing=off' in erase()
    assert 'due_chats=0 due_messages=0' in erase('dry-run')
    # Empty server after a long pause
    sql("UPDATE erase_line SET line=now()-interval '96 hours'")
    assert 'waiting_for_clock=true' in erase()
    assert 'after_go_on:' in erase('dry-run',1)
    settings['ERASING']='all'
    up()
    assert 'result=ok' in erase()
    assert 'erasing not ok' in look()
    print(run(['date','-u']))
    erase('go-on')
    sql("UPDATE erase_line SET line=now()-interval '12 hours'")
    erase()
    erase('go-on')
    sql("UPDATE erase_line SET line=now()-interval '48 hours'")
    assert 'erasing ok' in look()
    print('normal empty start',flush=True)
    settings['ERASING']='off'
    up()
    erase()
    erase('dry-run')
    settings['ERASING']='all'
    up()
    erase()
    a,b=signup(),signup()
    api('POST','/v1/reports',204,dict(targetAccountId=a['accountId'],context='profile',category='self_harm',text='Trial'),b)
    assert 'urgent_unopened=1' in waiting(1)
    assert 'urgent not ok' in look()
    settings['STAFF_ACCOUNT']=a['accountId']
    up()
    assert 'about_reader=1 result=ok' in waiting()
    assert 'urgent not ok' in look()
    hidden=staff([('q leave','1'),('b back:','b'),('q leave','q')])
    assert sql("SELECT count(*) FROM reports WHERE opened_at IS NULL")=='1'
    print('reader report still unopened',flush=True)
    del settings['STAFF_ACCOUNT']
    up()
    out=staff([('q leave','1'),('Number to open','1'),('b back:','b'),('Number to open','b'),('q leave','q')])
    for action in ['p preserve','s suspend','x ban','e empty bio','c close']: assert action in out
    assert sql("SELECT count(*) FROM reports WHERE opened_at IS NOT NULL AND closed_at IS NULL")=='1'
    assert 'about_reader=0 result=ok' in waiting()
    assert 'urgent ok' in look()
    print('opened, pending close',flush=True)
    req=api('POST','/v1/friend-requests',201,dict(to=b['accountId'],introPromptId='say_salaam'),a)['id']
    pair=api('POST','/v1/friend-requests/'+req+'/actions',200,dict(requestId=req,action='accept'),b)['friendship']['id']
    api('POST','/v1/friendships/'+pair+'/messages',201,dict(friendshipId=pair,text='trial'),a)
    api('DELETE','/v1/account',200,user=a)
    sql("""BEGIN;
    UPDATE accounts SET created_at=created_at-interval '32 days',closed_at=closed_at-interval '32 days';
    UPDATE friendships SET since=since-interval '32 days';
    UPDATE messages SET sent_at=sent_at-interval '32 days';
    UPDATE friend_requests SET created_at=created_at-interval '32 days',expires_at=expires_at-interval '32 days';
    UPDATE account_erasures SET asked_at=asked_at-interval '32 days',due_at=due_at-interval '32 days',sign_in_kept_until=NULL,sign_in_hash=NULL;
    COMMIT;""")
    assert 'result=late' in erase(code=1)
    assert 'erasing not ok' in look()
    settings['ERASING']='off'
    up()
    assert 'erasing=off' in erase(code=1)
    assert sql("SELECT count(*) FROM messages")=='1'
    print('switched off with backlog',flush=True)
    settings['ERASING']='all'
    up()
    for i in range(45):
        if sql("SELECT count(*) FROM accounts WHERE erased_at IS NOT NULL")=='1': break
        time.sleep(3)
    assert sql("SELECT count(*) FROM messages")=='0'
    assert sql("SELECT count(*) FROM accounts WHERE erased_at IS NOT NULL")=='1'
    assert 'result=ok' in erase()
    logs=server('logs','--since','10m','backend')
    print('log words',re.findall('erase_late|erase_failed|erase_waits_for_clock',logs))
    assert 'erasing ok' in look()
trial(work)
