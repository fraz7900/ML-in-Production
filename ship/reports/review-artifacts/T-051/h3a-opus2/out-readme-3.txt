[terminal] server exec -e STAFF_NAME=s1 backend node dist/staff/main.js   -> exit 0, answers left 0
    last screen: Protection off: STAFF_ACCOUNT is not set, so reports about you are not hidden.
    1 open reports   2 in force now   3 Make an invitation code   4 Somebody lost their phone   q leave
    > q

== quiet when all is well: 32 s of nothing
$ server logs --since 2026-12-30T15:05:51Z postgres redis backend   -> exit 0

$ server ps --format '{{.Service}} {{.Status}}'   -> exit 0
    backend Up 3 minutes (healthy)
    postgres Up 8 minutes (healthy)
    redis Up 8 minutes (healthy)

== the server's database password, in the README's order
[terminal] server exec postgres psql -U postgres -c '\password yaarian_server'   -> exit 0, answers left 0
    the prompt shows the password: False | screen: Enter new password for user "yaarian_server":  / Enter it again:
    readyz between the two steps: 200
$ server up -d --wait --pull never   -> exit 0
     Container yaarian-set-rev2-o-postgres-1 Healthy 
     Container yaarian-set-rev2-o-backend-1 Healthy
    readyz: 200
$ server logs postgres | grep -ciE 'scram|password'   -> exit 1
    0

== kill -9 of all three, then started at once
$ docker kill yaarian-set-rev2-o-postgres-1 yaarian-set-rev2-o-redis-1 yaarian-set-rev2-o-backend-1   -> exit 0
    yaarian-set-rev2-o-backend-1
$ docker start yaarian-set-rev2-o-postgres-1 yaarian-set-rev2-o-redis-1 yaarian-set-rev2-o-backend-1   -> exit 0
    yaarian-set-rev2-o-backend-1
    readyz 200 after 1.0 s
$ server ps --format '{{.Service}} {{.Status}}'   -> exit 0
    backend Up 6 seconds (healthy)
    postgres Up 7 seconds (healthy)
    redis Up 7 seconds (healthy)

== F-T-051-846.sh
exit 0  
