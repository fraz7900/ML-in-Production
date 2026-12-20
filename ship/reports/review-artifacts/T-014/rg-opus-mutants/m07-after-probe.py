import sys
p=sys.argv[1]
s=open(p).read()
assert '      if (fresh.state === "accepted" && me === call.callee &&\n        !isAcceptingSession(fresh.accept_session_digest, id, session.tokenHash)) throw new HttpError(403, "not_accepted", true);\n' in s, 'm07-after-probe'
s=s.replace('      if (fresh.state === "accepted" && me === call.callee &&\n        !isAcceptingSession(fresh.accept_session_digest, id, session.tokenHash)) throw new HttpError(403, "not_accepted", true);\n','',1)
assert '      if (room === undefined) throw' in s, 'm07-after-probe'
s=s.replace('      if (room === undefined) throw','      if (fresh.state === "accepted" && me === call.callee &&\n        !isAcceptingSession(fresh.accept_session_digest, id, session.tokenHash)) throw new HttpError(403, "not_accepted", true);\n      if (room === undefined) throw',1)
open(p,'w').write(s)
