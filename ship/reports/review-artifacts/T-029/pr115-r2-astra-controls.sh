#!/bin/sh
# Reduced READ COMMITTED schedules on an ephemeral, networkless PostgreSQL 16.
# Run with sh. The assertions check observations, including design failures.
set -eu
docker run --rm -i --network none --user 70 --tmpfs /pg:rw,mode=1777 --entrypoint sh postgres:16.16-alpine -s <<'PG'
set -eu
export PGDATA=/pg/data PGHOST=/pg PGDATABASE=postgres
initdb -A trust >/dev/null
pg_ctl -l /pg/log -o "-c listen_addresses='' -k /pg" -w start >/dev/null
q(){ psql -XqAt -v ON_ERROR_STOP=1 -c "$1"; }
run(){ q "$1" >/dev/null; }
check(){ got=$(q "$2" | sed '/^$/d'); echo "$1=$got"; test "$got" = "$3"; }
barrier(){
 for i in $(seq 1 200); do
  if [ "$(q "select count(*) from pg_stat_activity where application_name='$1' and ($2)")" = 1 ]; then return; fi
  sleep .015
 done
 echo "missing barrier $1"; exit 1
}
mkfifo /pg/input
hold(){
 PGAPPNAME=held psql -XqAt -v ON_ERROR_STOP=1 </pg/input >/dev/null & hp=$!
 exec 3>/pg/input
 echo "begin; $1 select 42;" >&3
 barrier held "state='idle in transaction' and query='select 42;'"
}
release(){ echo "$1;" >&3; exec 3>&-; wait "$hp"; }
waiter(){ PGAPPNAME=other run "begin; $1 commit;" & wp=$!; barrier other 'cardinality(pg_blocking_pids(pid))>0'; }
short="begin; set local lock_timeout='150ms';"
timeout(){
 if psql -XqAt -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -c "$short $2 rollback" >/pg/out 2>/pg/error; then echo "$1 unexpectedly succeeded"; exit 1; fi
 grep -q 55P03 /pg/error || { cat /pg/error; exit 1; }
 echo "$1=55P03"
}
run "create table accounts(id int primary key,recv boolean default true);
insert into accounts(id) values(1),(2),(3);
create table friendship(id int primary key,removed bool default false,warmed bool default false,announced bool default false);
insert into friendship(id) values(1);
create table messages(sender int references accounts, fid int references friendship default 1);
create table consent(id int primary key references accounts); insert into consent values(2);
create table own(id int primary key); insert into own values(2),(3);
create table calls(id int primary key, state text); insert into calls values(1,'accepted');
create table call_refs(id int primary key); insert into call_refs values(1);
create table reports(id int references call_refs);
create table requests(id int primary key,pending bool); insert into requests values(1,true),(2,true);
create table sessions(id int); insert into sessions values(1);
create table inbox(id int); insert into inbox values(1);"
s(){ echo "select pg_advisory_xact_lock_shared($1,$2);"; }
x(){ echo "select pg_advisory_xact_lock($1,$2);"; }
a="$(s 0 2) $(s 0 3)"
p="$a $(s 2 3)"
m="$a $(x 2 3)"
third="$(s 0 1) $(s 0 2) $(x 1 2)"
v="$(s 0 1) $(s 0 3) $(s 1 3)"
c="select id from calls for update;"
r="$(x -2 3)"
# Opus 121, 123, 124 baseline controls
for mode in 'key share' 'update'; do
 for delay in 0 .02 .04; do
  (sleep "$delay"; for i in $(seq 1 80); do echo "begin; select id from accounts where id=2 for $mode; select pg_sleep(.06); commit;"; done | psql -XqAt -v ON_ERROR_STOP=1 >/dev/null) &
 done
 sleep .5
 echo "121 $mode"
 psql -XqAt -v ON_ERROR_STOP=1 -c '\timing' -c "begin; set local lock_timeout='3s'; select id from accounts where id=2 for update; rollback"
 wait
 run 'delete from consent'
 for id in 2 3; do
  PGAPPNAME=side$id run "begin; select id from accounts where id in (2,3) order by id for $mode;
   copy (select exists(select from consent where id<>$id)) to '/pg/control$id'; select pg_sleep(.8); insert into consent values($id); commit" &
  if [ "$id" = 2 ]; then barrier side2 "wait_event='PgSleep'"; sleep .2; fi
 done
 wait
 echo "123 $mode $(cat /pg/control[23])"
done
PGAPPNAME=b run "begin; select id from accounts where id in(1,2) order by id for update; select pg_sleep(2); commit" &
barrier b "wait_event='PgSleep'"; sleep .3
timeout 124 "set local lock_timeout='1s'; select id from accounts where id in(2,3) order by id for key share;"
wait
check idle124 "select count(*) from (select id from accounts where id in(2,3) order by id for key share) s" 2
hold "$p"
waiter "$m"
timeout H121 "$p"
release commit; wait "$wp"
# Recheck across the transition, including a real FK and ON CONFLICT.
run "delete from calls; alter table calls add column caller int references accounts; create table blocked(id int primary key)"
hold "select * from accounts order by id for update; insert into blocked values(1); update friendship set removed=true; delete from consent; select * from calls for update;"
waiter "$p insert into calls select 2,'ringing',3 from friendship where not removed and (select count(*)=2 from consent) on conflict do nothing;"
release commit; wait "$wp"
check 'mixed ring after block' "select count(*) from calls,blocked where state='ringing'" 1
# Fully migrated block must wait behind creator and clear both.
run "delete from blocked; delete from calls; update friendship set removed=false; insert into consent values(2),(3)"
hold "$p insert into calls values(3,'ringing',3);"
waiter "$m insert into blocked values(1); update friendship set removed=true; delete from consent; update calls set state='ended' where state in ('accepted','ringing');"
release commit; wait "$wp"
check 'final block' "select state,(select count(*) from consent) from calls" 'ended|0'
# Ordinary unchanged GETs still serialize with one another.
run "update calls set state='accepted'"
hold "$p $c"
timeout 'ordinary call GET' "$p $c"
release rollback
# R serializes commits but does not serialize dispatch. Retried job after crash.
run "update friendship set removed=false; insert into consent values(2),(3); begin; $r update friendship set warmed=true; commit"
check 'retry warm events' "begin; $r update friendship set warmed=true where not warmed returning 1; commit" ''
# Compare authorization with a common stable lock even when the call was absent.
run "delete from calls"
hold "$p $(x -3 -2) delete from consent where id=2; $c"
waiter "$p $(x -3 -2) insert into calls select 4,'ringing',3 where (select count(*)=2 from consent);"
release commit; wait "$wp"
check 'serialized creation' 'select count(*) from calls' 0
# Error while holding xact key, connection stays alive.
PGAPPNAME=err psql -XqAt </pg/input >/dev/null 2>/pg/err & hp=$!
exec 3>/pg/input
echo "begin; $p select 1/0;" >&3
barrier err "state='idle in transaction (aborted)'"
run "$short $m commit"; release rollback; echo 'error released'
pg_ctl -w stop >/dev/null
PG
