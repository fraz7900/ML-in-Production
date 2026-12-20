import sys
p=sys.argv[1]
s=open(p).read()
assert '      if (fresh.state === "accepted" && me === call.callee &&\n' in s, 'm15-ringing-state'
s=s.replace('      if (fresh.state === "accepted" && me === call.callee &&\n','      if (call.state === "accepted" && me === call.callee &&\n',1)
open(p,'w').write(s)
