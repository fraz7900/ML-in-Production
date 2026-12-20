import sys
p=sys.argv[1]
s=open(p).read()
assert '&& me === call.callee &&' in s, 'm04-guard-caller-too'
s=s.replace('&& me === call.callee &&','&&',1)
open(p,'w').write(s)
