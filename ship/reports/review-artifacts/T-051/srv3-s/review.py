from run import *
def scans():
 os.environ['YAARIAN_LOCK_SCAN_REPORT']='1'
 run('scan'+sys.argv[1],'lock-sites.test.ts -t backend')
def command(name,args):
 with open(base/(name+'.log'),'w') as f:
  result=subprocess.run(args.split(),stdout=f,stderr=f,env=dict(os.environ,YAARIAN_TEST_DATABASE='yaarian_srv3s_test',DEPLOY_ENV='test'))
 print(name,result.returncode,flush=True)
if sys.argv[1]=='cap':
 run('cap','friend-request-answer',EXTRA='friend-request-answer')
 run('capbad','friend-request-answer -t stored',FAULT='since',EXTRA='friend-request-answer')
if sys.argv[1]=='p':
 run('pcap','friend-request-answer lock-sites.c-key lock-sites.talk',EXTRA='friend-request-answer')
 run('since1','friend-request-answer',FAULT='since')
 run('since2','friend-request-answer -t cap',FAULT='since',EXTRA='friend-request-answer')
 scans()
if sys.argv[1]=='f':
 command('typef','npm run typecheck')
 run('f4','src/auth/ staff/codes.test',EXTRA='small-clean')
 for f in ['early','skip','once']:run(f,'small-clean.test',FAULT=f)
 run('once2','small-clean.test -t outage',FAULT='once',EXTRA='small-clean')
 scans()
if sys.argv[1]=='more':
 run('more','small-clean.test',EXTRA='small-clean')
 run('nohook','small-clean.test',FAULT='nohook')
 run('nohook2','small-clean.test -t automatic',EXTRA='small-clean',FAULT='nohook')
if sys.argv[1]=='j':
 command('typej','npm run typecheck')
 command('self','node ../../scripts/check-image.ts')
 for rev,bad in [('HEAD',''),('5973c66e',''),('5973c66e','1')]:
  os.environ.update(REV=rev,BAD=bad)
  command('image'+rev+bad,'node ../../../../data/srv3-s/image.mjs fixture')
 command('stop','node --import tsx ../../../../data/srv3-s/stop.mts healthy slow')
 run('j3d','src/upgrade.test.ts --reporter=verbose',EXTRA='upgrade')
 run('timer','src/upgrade.test.ts -t permitted',FAULT='timer')
 run('cut','src/upgrade.test.ts --reporter=verbose',FAULT='cut',EXTRA='upgrade')
 scans()
if sys.argv[1]=='base':
 command('base','node --import tsx --import ../../../../data/srv3-s/base.mjs ../../../../data/srv3-s/stop.mts healthy')
if sys.argv[1]=='drop':
 command('drop','node --import tsx ../../../../data/srv3-s/drop.mts')

