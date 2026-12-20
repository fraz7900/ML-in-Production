import sys
p=sys.argv[1]
s=open(p).read()
assert '      if (fresh.state === "accepted" && me === call.callee &&\n' in s, 'm02-first-attempt-only'
s=s.replace('      if (fresh.state === "accepted" && me === call.callee &&\n','      if (repair && fresh.state === "accepted" && me === call.callee &&\n',1)
open(p,'w').write(s)
