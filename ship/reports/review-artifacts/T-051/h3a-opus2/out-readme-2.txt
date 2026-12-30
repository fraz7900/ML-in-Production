=== before
backend Created
postgres Up 4 minutes (unhealthy)
redis Up 4 minutes (healthy)
postgres-1  | 2026-12-30 15:01:38.907 UTC [382] FATAL:  role "yaarian_server" does not exist
postgres-1  | 2026-12-30 15:01:43.941 UTC [389] FATAL:  role "yaarian_server" does not exist
postgres-1  | 2026-12-30 15:01:49.001 UTC [396] FATAL:  role "yaarian_server" does not exist
postgres-1  | 2026-12-30 15:01:54.049 UTC [403] FATAL:  role "yaarian_server" does not exist
=== the README's command
CREATE ROLE
CREATE DATABASE
exit 0
=== then server up -d --wait, at once
 Container yaarian-set-rev2-o-redis-1 Running 
 Container yaarian-set-rev2-o-postgres-1 Running 
 Container yaarian-set-rev2-o-postgres-1 Waiting 
 Container yaarian-set-rev2-o-redis-1 Waiting 
 Container yaarian-set-rev2-o-redis-1 Healthy 
 Container yaarian-set-rev2-o-postgres-1 Error dependency postgres failed to start
 Container yaarian-set-rev2-o-backend-1 not started: condition "service_healthy" of service "postgres" not met 
dependency failed to start: container yaarian-set-rev2-o-postgres-1 is unhealthy

real	0m0.149s
user	0m0.086s
sys	0m0.042s
exit 1
backend Created
postgres Up 4 minutes (unhealthy)
redis Up 4 minutes (healthy)
=== the same once more, 8 s later
 Container yaarian-set-rev2-o-redis-1 Running 
 Container yaarian-set-rev2-o-postgres-1 Running 
 Container yaarian-set-rev2-o-postgres-1 Waiting 
 Container yaarian-set-rev2-o-redis-1 Waiting 
 Container yaarian-set-rev2-o-redis-1 Healthy 
 Container yaarian-set-rev2-o-postgres-1 Healthy 
 Container yaarian-set-rev2-o-backend-1 Starting 
 Container yaarian-set-rev2-o-backend-1 Started 
 Container yaarian-set-rev2-o-backend-1 Waiting 
 Container yaarian-set-rev2-o-postgres-1 Waiting 
 Container yaarian-set-rev2-o-redis-1 Waiting 
 Container yaarian-set-rev2-o-postgres-1 Healthy 
 Container yaarian-set-rev2-o-redis-1 Healthy 
 Container yaarian-set-rev2-o-backend-1 Healthy 

real	0m5.777s
user	0m0.102s
sys	0m0.046s
exit 0
backend Up 5 seconds (healthy)
postgres Up 4 minutes (healthy)
redis Up 4 minutes (healthy)
readyz 200
=== erase check
clock=2026-12-30T15:02:11.936Z line=2026-12-28T15:02:07.095Z would_move_hours=0.0 due=0 late=0 old_hashes=0 waiting_for_clock=false oldest_hours=none
erasing=off
kind=requests due=0 late=0 oldest_hours=none
kind=consents due=0 late=0 oldest_hours=none
kind=calls due=0 late=0 waiting_for_room=0 oldest_hours=none
kind=profiles due=0 oldest_hours=none
kind=friendships due=0
kind=accounts due=0 late=0 oldest_hours=none
result=ok
exit 0
=== role done, database missing: the other half of a cut-off start
drop exit 0
postgres-1  | 2026-12-30 15:02:12.331 UTC [26] LOG:  checkpoint complete: wrote 13 buffers (0.1%); 0 WAL file(s) added, 0 removed, 0 recycled; write=0.003 s, sync=0.006 s, total=0.019 s; sync files=11, longest=0.003 s, average=0.001 s; distance=5801 kB, estimate=5801 kB; lsn=0/1AB3548, redo lsn=0/1AB3510
postgres-1  | 2026-12-30 15:02:14.247 UTC [451] FATAL:  database "yaarian" does not exist
psql:/docker-entrypoint-initdb.d/init-role.sql:3: ERROR:  role "yaarian_server" already exists
CREATE DATABASE
exit 0
 Container yaarian-set-rev2-o-redis-1 Healthy 
 Container yaarian-set-rev2-o-backend-1 Healthy 
exit 0
readyz 200
