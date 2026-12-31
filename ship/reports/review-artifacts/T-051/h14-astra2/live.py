from versions import *
import datetime, sys
class Log:
    def __init__(self):
        self.file=(D/'observations.txt').open('a')
    def write(self,s):
        self.file.write(s)
        sys.__stdout__.write(s)
    def flush(self):
        self.file.flush()
        sys.__stdout__.flush()
sys.stdout=Log()

def day(mode,wait=False):
    out=run(['bash',str(D/'day.sh'),mode],environment=serverenv,stdin='')
    print(out,flush=True)
    rows=out.splitlines()
    assert 'waiting_for_clock='+str(wait).lower() in rows[0]
    assert 'erasing='+mode in rows
    end=rows.index('result=ok')
    assert rows[end+1]=='0'
    if mode=='off':
        dry=rows[end+2:]
        assert dry[-1]==('1' if wait else '0')
        assert ('after_go_on:' in dry)==wait
        assert ('status=erase_waits_for_clock' in dry[0])==wait
        assert 'due_chats=0 due_messages=0' in dry
        assert any('rows=0' in row for row in dry)
        assert any('accounts=0' in row for row in dry)
        assert all(int(v)==0 for row in dry for v in re.findall(r'\b\w+=(\d+)(?: |$)',row))
    else:
        assert rows[-2:]==['result=ok','0']
        assert 'erasing ok' in look().splitlines()

def first_day(stale):
    assert sql('SELECT count(*) FROM accounts')=='0'
    if stale:
        sql("UPDATE erase_line SET line=now()-interval '96 hours'")
        day('off',True)
        assert 'erasing not ok' in look().splitlines()
        print('STOP, off. Date:',run(['date','-u']),flush=True)
        preview=erase('go-on')
        stamp=datetime.datetime.fromisoformat(re.search('clock=(\\S+)',preview)[1])
        assert abs(stamp.timestamp()-time.time())<10
        assert 'would_move_hours=48.0' in preview
        assert 'status=ok' in erase('go-on --yes')
    day('off')
    settings['ERASING']='all'
    up()
    day('all')

def reports():
    a,b,c=signup(),signup(),signup()
    def report(target):
        api('POST','/v1/reports',204,dict(targetAccountId=target['accountId'],context='profile',category='self_harm',text='Trial'),b)
    report(a)
    settings['STAFF_ACCOUNT']=a['accountId']
    up()
    assert waiting().strip()=='urgent_unopened=0 oldest_hours=none about_reader=1 result=ok'
    assert 'urgent not ok' in look().splitlines()
    staff([('q leave','1'),('Number to open','b'),('q leave','q')])
    assert sql('SELECT count(*) FROM reports WHERE opened_at IS NULL')=='1'
    print('s1 left the report unopened')
    prompts=[('q leave','1'),('Number to open','1'),('b back:','b'),('Number to open','b'),('q leave','q')]
    other=['-e','STAFF_NAME=s2','-e','STAFF_ACCOUNT='+c['accountId'],'backend','node','dist/staff/main.js']
    out=interact(other,prompts)
    assert 'p preserve' in out and 'c close' in out
    assert sql('SELECT count(*) FROM reports WHERE opened_at IS NOT NULL AND closed_at IS NULL')=='1'
    clear='urgent_unopened=0 oldest_hours=none about_reader=0 result=ok'
    assert waiting().strip()==clear
    assert 'urgent ok' in look().splitlines()
    print('s2 opened it. Adding a pair, one for each reader',flush=True)
    report(a)
    report(c)
    waiting(1)
    print('Redis only stopped',flush=True)
    server('stop','redis')
    time.sleep(2)
    waiting(1)
    erase()
    look()
    server('up','-d','--wait','--pull','never')
    ready()
    staff(prompts)
    waiting()
    assert 'urgent not ok' in look().splitlines()

addresses()
alarm=http.server.HTTPServer(('127.0.0.1',27831),Alarm)
threading.Thread(target=alarm.serve_forever,daemon=True).start()
try:
    build('one')
    build('bad')
    start()
    version('status')
    version('deploy','bad',1,'left stopped')
    version('status',expects='server: not running')
    version('deploy','one',expects='ready:')
    version('deploy','bad',1,'not deployed. Back in service: h14-rev2-a-one')
    version('status',expects='ready yes')
    version('deploy','one',expects='is running already')
    print('Ordinary first day')
    first_day(False)
    signup()
    print('Invitation used')
    cleanup()
    settings['ERASING']='off'
    save()
    start()
    version('deploy','one',expects='ready:')
    print('Stale first day')
    first_day(True)
    reports()
finally:
    alarm.shutdown()
    alarm.server_close()
    cleanup()
    for tag in run(['docker','image','ls','--format','{{.Tag}}',project]).splitlines():
        assert re.fullmatch('live|started-[a-f0-9]{12}',tag)
        run(['docker','image','rm',project+':'+tag])
    assert not run(['docker','image','ls','-q',project])
    discard()
