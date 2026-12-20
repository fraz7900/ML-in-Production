import sys
p=sys.argv[1]
s=open(p).read()
assert '      if (fresh.state === "accepted" && me === call.callee &&\n        !isAcceptingSession(fresh.accept_session_digest, id, session.tokenHash)) throw new HttpError(403, "not_accepted", true);\n' in s, 'm06-after-mapping'
s=s.replace('      if (fresh.state === "accepted" && me === call.callee &&\n        !isAcceptingSession(fresh.accept_session_digest, id, session.tokenHash)) throw new HttpError(403, "not_accepted", true);\n','',1)
assert '      await requireTime();\n      const room' in s, 'm06-after-mapping'
s=s.replace('      await requireTime();\n      const room','      if (fresh.state === "accepted" && me === call.callee &&\n        !isAcceptingSession(fresh.accept_session_digest, id, session.tokenHash)) throw new HttpError(403, "not_accepted", true);\n      await requireTime();\n      const room',1)
open(p,'w').write(s)
