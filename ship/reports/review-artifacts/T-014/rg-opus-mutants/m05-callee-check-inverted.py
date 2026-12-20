import sys
p=sys.argv[1]
s=open(p).read()
assert 'me === call.callee' in s, 'm05-callee-check-inverted'
s=s.replace('me === call.callee','me === call.caller',1)
open(p,'w').write(s)
