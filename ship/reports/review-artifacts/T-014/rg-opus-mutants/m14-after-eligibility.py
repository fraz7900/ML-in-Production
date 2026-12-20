import sys
p=sys.argv[1]
s=open(p).read()
assert '      if (fresh.state === "accepted" && me === call.callee &&\n        !isAcceptingSession(fresh.accept_session_digest, id, session.tokenHash)) throw new HttpError(403, "not_accepted", true);\n' in s, 'm14-after-eligibility'
s=s.replace('      if (fresh.state === "accepted" && me === call.callee &&\n        !isAcceptingSession(fresh.accept_session_digest, id, session.tokenHash)) throw new HttpError(403, "not_accepted", true);\n','',1)
assert '      if (!fresh.room_provisioned_once)' in s, 'm14-after-eligibility'
s=s.replace('      if (!fresh.room_provisioned_once)','      if (fresh.state === "accepted" && me === call.callee &&\n        !isAcceptingSession(fresh.accept_session_digest, id, session.tokenHash)) throw new HttpError(403, "not_accepted", true);\n      if (!fresh.room_provisioned_once)',1)
open(p,'w').write(s)
