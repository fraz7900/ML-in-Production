import sys
p=sys.argv[1]
s=open(p).read()
assert '        !isAcceptingSession(fresh.accept_session_digest, id, session.tokenHash)) throw new HttpError(403, "not_accepted", true);\n' in s, 'm12-wrong-call-id'
s=s.replace('        !isAcceptingSession(fresh.accept_session_digest, id, session.tokenHash)) throw new HttpError(403, "not_accepted", true);\n','        !isAcceptingSession(fresh.accept_session_digest, call.friendship_id, session.tokenHash)) throw new HttpError(403, "not_accepted", true);\n',1)
open(p,'w').write(s)
