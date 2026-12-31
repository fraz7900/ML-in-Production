from images import *
import pty, select, termios, http.client, http.server, json, uuid, threading
def interact(args,prompts):
    master,slave=pty.openpty()
    termios.tcsetwinsize(slave,(55,145))
    child=sp.Popen(compose+['exec']+args,env=dict(serverenv,TERM='xterm'),stdin=slave,stdout=slave,stderr=slave)
    os.close(slave)
    data=b''
    try:
        for expect,response in prompts:
            chunk=b''
            while expect.encode() not in chunk:
                if not select.select([master],[],[],10)[0]: raise RuntimeError('timeout waiting for '+expect)
                try: chunk+=os.read(master,8192)
                except OSError: raise RuntimeError('terminal ended waiting for '+expect) from None
            data+=chunk
            time.sleep(.08)
            os.write(master,response.encode()+b'\r')
        assert child.wait(timeout=12)==0
    finally:
        os.close(master)
        if child.poll() is None:
            child.terminate()
            child.wait(timeout=8)
    return data.decode(errors='replace')
def staff(prompts):
    return interact(['-e','STAFF_NAME=s1','backend','node','dist/staff/main.js'],prompts)
def api(method,path,expected,body=None,user=None,invitation=None):
    h={'Client-Version':'1.0.0'}
    if user: h['Authorization']='Bearer '+user['sessionToken']
    if invitation: h['Invitation-Code']=invitation
    if body is not None: h['Content-Type']='application/json'
    c=http.client.HTTPConnection('127.0.0.1',27732,timeout=12)
    c.request(method,path,None if body is None else json.dumps(body),h)
    res=c.getresponse()
    result=json.loads(res.read() or b'{}')
    c.close()
    if res.status!=expected: raise RuntimeError(method+' '+str(res.status)+' instead of '+str(expected))
    return result
def signup():
    out=staff([('q leave','3'),('(yes/no)','no'),('Type new to do it','new'),('written it down:',''),('q leave','q')])
    code=re.search(r'Invitation code \(valid \d+ days\):\s*([0-9A-Z -]+)',out)[1].replace('-','').strip().replace(' ','')
    assert len(code)==16
    a=api('POST','/v1/accounts',201,dict(installId=str(uuid.uuid4()),clientVersion='1.0.0',handle='hz'+''.join(chr(97+n%26) for n in uuid.uuid4().bytes[:9]),declaredAdult=True,acceptedTermsVersion='2026-12-16'),invitation=code)
    api('PUT','/v1/me/profile',200,dict(interests=['chess'],languages=['en'],bio='Testing'),a)
    return a
def up():
    save()
    server('up','-d','--wait','--pull','never')
    ready()
def ready():
    out=run(['curl','-s','-w',' %{http_code}\\n','http://127.0.0.1:27732/readyz'])
    print(out.strip(),flush=True)
    assert out.strip()=='{"ok":true} 200'
def sql(statement):
    return server('exec','-T','postgres','psql','-XAtq','-v','ON_ERROR_STOP=1','-U','postgres','-d','yaarian',stdin=statement+'\n').strip()
def erase(action='check',code=0):
    out=server('exec','-T','backend','node','dist/safety/erase/main.js',action,code=code)
    print(action,code,out.strip(),flush=True)
    return out
def waiting(code=0):
    out=server('exec','-T','backend','timeout','-k','2','12','node','dist/staff/waiting.js',code=code)
    print('waiting',code,out.strip(),flush=True)
    return out
calls=[]
class Alarm(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        calls.append(self.path)
        self.send_response(204)
        self.end_headers()
    def log_message(self,*args): pass
def addresses():
    alarms=['WELL','URGENT','ERASING']
    (D/'look.env').write_text('YAARIAN_LOOK_PORT=27732\nYAARIAN_LOOK_PROJECT='+project+'\n'+''.join('YAARIAN_LOOK_'+part+'_URL=http://127.0.0.1:27741/'+secret()+'\n' for part in alarms))
def look():
    p=sp.run(['bash',str(D/'look.sh'),str(D/'look.env')],env=env,text=True,capture_output=True,timeout=48)
    print('look',p.returncode,p.stdout.strip().replace('\n',', '),flush=True)
    return p.stdout
def trial(work):
    preflight([27730,27731,27732,27733,27741,27742,27743])
    (D/'look.sh').write_text((S/'look.sh').read_text().replace('/run/lock',str(D)))
    addresses()
    alarm=http.server.HTTPServer(('127.0.0.1',27741),Alarm)
    threading.Thread(target=alarm.serve_forever,daemon=True).start()
    try:
        settings['YAARIAN_BACKEND_IMAGE']=build('operator')
        up()
        work()
    finally:
        alarm.shutdown()
        alarm.server_close()
        cleanup()
        discard()
