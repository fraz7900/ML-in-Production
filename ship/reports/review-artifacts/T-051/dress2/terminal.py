import os,pty,sys,subprocess,termios,select,re,time
master,slave=pty.openpty()
termios.tcsetwinsize(slave,(50,140))
proc=subprocess.Popen(['node','--env-file='+os.path.abspath(sys.argv[1]),'dist/staff/main.js'],cwd='projects/yaarian/services/backend',env={'PATH':os.environ['PATH'],'STAFF_NAME':'s1'},stdin=slave,stdout=slave,stderr=slave)
os.close(slave)
try:
    for key in sys.argv[2:]:
        data=b''
        deadline=time.monotonic()+8
        while time.monotonic()<deadline:
            if not select.select([master],[],[],0.055 if data else 3)[0]:
                if data and data.endswith(b'G'): break
                continue
            data+=os.read(master,65536)
        page=re.sub(r'\x1b\[[0-9;]*[A-Za-z]','',data.decode()).replace('\r','')
        if not page.strip(): raise RuntimeError('missing prompt')
        print(page,flush=True)
        os.write(master,key.encode()+b'\r')
    assert proc.wait(timeout=6)==0
finally:
    os.close(master)
    if proc.poll() is None:
        proc.terminate()
        proc.wait(timeout=8)
