import sys
p=sys.argv[1]
s=open(p).read()
assert '        !isAcceptingSession(fresh.accept_session_digest, id, session.tokenHash)) throw new HttpError(403, "not_accepted", true);\n' in s, 'm08-code-409-conflict'
s=s.replace('        !isAcceptingSession(fresh.accept_session_digest, id, session.tokenHash)) throw new HttpError(403, "not_accepted", true);\n','        !isAcceptingSession(fresh.accept_session_digest, id, session.tokenHash)) throw new HttpError(409, "conflict", true);\n',1)
open(p,'w').write(s)
