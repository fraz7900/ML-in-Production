import sys
p=sys.argv[1]
s=open(p).read()
assert '      if (fresh.state === "accepted" && me === call.callee &&\n        !isAcceptingSession(fresh.accept_session_digest, id, session.tokenHash)) throw new HttpError(403, "not_accepted", true);\n' in s, 'm13-after-cleanupPending'
s=s.replace('      if (fresh.state === "accepted" && me === call.callee &&\n        !isAcceptingSession(fresh.accept_session_digest, id, session.tokenHash)) throw new HttpError(403, "not_accepted", true);\n','',1)
assert '      const warmed = await warmUp' in s, 'm13-after-cleanupPending'
s=s.replace('      const warmed = await warmUp','      if (fresh.state === "accepted" && me === call.callee &&\n        !isAcceptingSession(fresh.accept_session_digest, id, session.tokenHash)) throw new HttpError(403, "not_accepted", true);\n      const warmed = await warmUp',1)
open(p,'w').write(s)
