import os,sys,time
pid=os.fork()
if pid==0:
    time.sleep(15); os._exit(0)
os.setpgid(0,0)
open(sys.argv[1],"w").write(str(pid)+chr(10))
time.sleep(15)