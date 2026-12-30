filled server.env 0o600
=== server up -d --wait
 Network yaarian-set-rev2-o_default Creating 
 Volume yaarian-set-rev2-o_postgres_data Creating 
 Volume yaarian-set-rev2-o_postgres_data Created 
 Network yaarian-set-rev2-o_default Created 
 Container yaarian-set-rev2-o-postgres-1 Creating 
 Container yaarian-set-rev2-o-redis-1 Creating 
 Container yaarian-set-rev2-o-redis-1 Created 
 Container yaarian-set-rev2-o-postgres-1 Created 
 Container yaarian-set-rev2-o-backend-1 Creating 
 Container yaarian-set-rev2-o-backend-1 Created 
 Container yaarian-set-rev2-o-redis-1 Starting 
 Container yaarian-set-rev2-o-postgres-1 Starting 
 Container yaarian-set-rev2-o-redis-1 Started 
 Container yaarian-set-rev2-o-redis-1 Waiting 
 Container yaarian-set-rev2-o-postgres-1 Started 
 Container yaarian-set-rev2-o-postgres-1 Waiting 
 Container yaarian-set-rev2-o-postgres-1 Error dependency postgres failed to start
 Container yaarian-set-rev2-o-backend-1 not started: condition "service_healthy" of service "postgres" not met 
 Container yaarian-set-rev2-o-redis-1 Skipped: condition "service_healthy" of service "redis" not reached: interrupted by the unmet condition "service_healthy" of service "postgres" 
dependency failed to start: container yaarian-set-rev2-o-postgres-1 is unhealthy

real	0m1.629s
user	0m0.073s
sys	0m0.029s
exit 1
=== server ps
backend Created
postgres Restarting (1) Less than a second ago
redis Up 1 second (health: starting)
=== server logs postgres backend
postgres-1  | 
postgres-1  | 
postgres-1  | Success. You can now start the database server using:
postgres-1  | 
postgres-1  |     pg_ctl -D /var/lib/postgresql/data -l logfile start
postgres-1  | 
postgres-1  | initdb: warning: enabling "trust" authentication for local connections
postgres-1  | initdb: hint: You can change this by editing pg_hba.conf or using the option -A, or --auth-local and --auth-host, the next time you run initdb.
postgres-1  | waiting for server to start....2026-12-30 14:57:31.305 UTC [41] LOG:  starting PostgreSQL 16.16 on x86_64-pc-linux-musl, compiled by gcc (Alpine 15.2.0) 15.2.0, 64-bit
postgres-1  | 2026-12-30 14:57:31.307 UTC [41] LOG:  listening on Unix socket "/run/postgresql/.s.PGSQL.5432"
postgres-1  | 2026-12-30 14:57:31.312 UTC [44] LOG:  database system was shut down at 2026-12-30 14:57:30 UTC
postgres-1  | 2026-12-30 14:57:31.317 UTC [41] LOG:  database system is ready to accept connections
postgres-1  |  done
postgres-1  | server started
postgres-1  | 
postgres-1  | /usr/local/bin/docker-entrypoint.sh: running /docker-entrypoint-initdb.d/init-role.sql
postgres-1  | psql: error: /docker-entrypoint-initdb.d/init-role.sql: Permission denied
postgres-1  | 
postgres-1  | PostgreSQL Database directory appears to contain a database; Skipping initialization
postgres-1  | 
postgres-1  | 2026-12-30 14:57:31.856 UTC [1] LOG:  starting PostgreSQL 16.16 on x86_64-pc-linux-musl, compiled by gcc (Alpine 15.2.0) 15.2.0, 64-bit
postgres-1  | 2026-12-30 14:57:31.856 UTC [1] LOG:  listening on IPv4 address "0.0.0.0", port 5432
postgres-1  | 2026-12-30 14:57:31.856 UTC [1] LOG:  listening on IPv6 address "::", port 5432
postgres-1  | 2026-12-30 14:57:31.860 UTC [1] LOG:  listening on Unix socket "/run/postgresql/.s.PGSQL.5432"
postgres-1  | 2026-12-30 14:57:31.865 UTC [28] LOG:  database system was interrupted; last known up at 2026-12-30 14:57:31 UTC
=== README: chmod 644, init-role.sql by hand, up
psql: error: connection to server on socket "/run/postgresql/.s.PGSQL.5432" failed: FATAL:  the database system is starting up
exit 2
 Container yaarian-set-rev2-o-postgres-1 Running 
 Container yaarian-set-rev2-o-redis-1 Running 
 Container yaarian-set-rev2-o-postgres-1 Waiting 
 Container yaarian-set-rev2-o-redis-1 Waiting 
 Container yaarian-set-rev2-o-redis-1 Healthy 
 Container yaarian-set-rev2-o-postgres-1 Error dependency postgres failed to start
 Container yaarian-set-rev2-o-backend-1 not started: condition "service_healthy" of service "postgres" not met 
dependency failed to start: container yaarian-set-rev2-o-postgres-1 is unhealthy

real	2m31.098s
user	0m0.308s
sys	0m0.078s
exit 1
backend Created
postgres Up 2 minutes (unhealthy)
redis Up 2 minutes (healthy)
readyz 000
=== erase check
service "backend" is not running
exit 1
