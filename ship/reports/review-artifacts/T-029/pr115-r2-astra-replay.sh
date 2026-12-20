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
off="select id from own where id=2 for update; delete from consent where id=2;"
for kind in idle revoke echo ring cleanup_get cleanup_join cleanup_report; do
 case $kind in
 idle) hold "select 1;";;
 revoke) hold "$p $off";;
 echo) hold "$p select id from sessions for share;";;
 ring) hold "$p select id from sessions for share; $c";;
 cleanup*) hold "$c";;
 esac
 case $kind in
 cleanup_get) run "$short $p select * from calls; commit";;
 cleanup_join) waiter "select * from inbox for update; $p $c";;
 cleanup_report) run "$short $p insert into reports values(1); commit";;
 esac
 run "$short $third commit; $short $v update accounts set recv=true where id=1; commit"
 if [ "$kind" = revoke ]; then
  run "$short $p select * from messages; insert into messages(sender) values(3); update accounts set recv=false where id=3; rollback; $short $(s 0 1) $(s 0 2) $(s 1 2) commit;"
  timeout existing-row "$p delete from consent where id=2;"
 fi
 release rollback
 if [ "$kind" = cleanup_join ]; then wait "$wp"; fi
 echo "101/111 $kind viewer completed"
done
hold "$p insert into reports values(1);"
run "$short $p $c commit"; release rollback; echo '104 reverse completed'
hold "$(s 0 1) $(s 0 2) $(s 1 2)"
waiter "$third"
run "$short $p commit"; echo '124 unrelated pair completed'; release rollback; wait "$wp"
run "create table accepted(id int);"
hold "$m update requests set pending=false where id=1; insert into accepted values(1);"
waiter "$m update requests set pending=true where id=1 and not exists(select from accepted);"
release commit; wait "$wp"
check 103 "select pending from requests where id=1" f
hold "select id from requests where id=1 for update;"
check 109 "select id from requests order by id for update skip locked" 2
release rollback
# 108 decision after both commits
hold "$p"
run "update accounts set recv=false where id=2; insert into consent values(3)"
echo "select recv and (select count(*)=2 from consent) as eligible into temp t from accounts where id=2; copy t to '/pg/decision';" >&3
release commit; echo "108 eligible=$(cat /pg/decision)"; grep -qx f /pg/decision
# 102 known call, both policies with writer lock
for action in "update calls set state='ended';" "select 1;"; do
 hold "$p $c select * from consent;"
 waiter "$p $off $c $action"
 release commit; wait "$wp"
 check '102 new eligibility' 'select count(*)=2 from consent' f
 run "insert into consent values(2); update calls set state='accepted'"
done
# No writer participation vs missing call at OFF scan
for variant in reader_only absent; do
 if [ "$variant" = absent ]; then
  run "delete from calls"
  hold "$p $off $c update calls set state='ended';"
  run "begin; $p insert into calls select 1,'ringing' where (select count(*)=2 from consent); commit;
  begin; $p $c update calls set state='accepted' where (select count(*)=2 from consent); commit"
 fi
 PGAPPNAME=mint run "begin; $p $c create temp table decision as select state='accepted' and (select count(*)=2 from consent) ok from calls;
 select pg_sleep(.6); copy (select ok and (select count(*)=1 from consent) from decision) to '/pg/$variant'; commit" & mp=$!
 barrier mint "wait_event='PgSleep'"
 if [ "$variant" = absent ]; then release commit; else run "begin; $p $off commit"; fi
 wait "$mp"; echo "102 $variant grant after OFF=$(cat /pg/$variant)"; grep -qx t /pg/$variant
 run "insert into consent values(2)"
done
# 121 original stagger, on P. Account X uses the identical queue.
for delay in 0 .02 .04; do
 (sleep "$delay"; for i in $(seq 1 80); do echo "begin; $p select pg_sleep(.06); commit;"; done | psql -XqAt -v ON_ERROR_STOP=1 >/dev/null) &
done
sleep .5
run "begin; set local lock_timeout='1s'; $m commit"; echo '121 exclusive acquired within 1s'; wait
# 123 legacy and v3
for mode in legacy v3; do
 run "delete from consent"
 key="$p"; if [ "$mode" = legacy ]; then key="$m"; fi
 for id in 2 3; do
  PGAPPNAME=side$id run "begin; $key select * from own where id=$id for update;
  copy (select exists(select from consent where id<>$id)) to '/pg/$mode$id'; select pg_sleep(.8); insert into consent values($id); commit" &
  if [ "$id" = 2 ]; then barrier side2 "wait_event='PgSleep'"; sleep .2; fi
 done
 wait
 echo "123 $mode $(cat /pg/$mode[23])"
 grep -qx f /pg/${mode}2
 if [ "$mode" = legacy ]; then grep -qx t /pg/${mode}3; else grep -qx f /pg/${mode}3; fi
done
run "insert into messages(sender) select i from generate_series(2,3) i, generate_series(1,5)"
warm="warmed or (select count(*)>=5 from messages where sender=2) and (select count(*)>=5 from messages where sender=3)"
check 122 "select warmed, $warm from friendship" 'f|t'
job="begin; $r update friendship set warmed=true where $warm; update friendship set announced=true where not announced and (select count(*)=2 from consent) returning 1; commit;"
check 123 "$job $job" 1
# OFF and ON commit before either job runs.
run "begin; $p $off commit; begin; $p insert into consent values(2); commit"
check 'second rise rows' "$job $job" ''
# Pending response retry on an already accepted request. No state changes.
run "delete from consent where id=3"
for mode in idle revoke; do
 if [ "$mode" = revoke ]; then
  hold "$p $off"
  waiter "$m select pending from requests where id=1 for update;"
  timeout '141 retry bridge' "set local lock_timeout='1s'; $p select * from messages;"
  release commit; wait "$wp"
 else
  run "begin; $m select pending from requests where id=1 for update; commit; $short $p select * from messages; commit"
  echo '141 idle succeeds'
 fi
done
# Mixed S1 block/POST. Block commits after the chat check, before FK KS.
hold "select id from accounts order by id for update; update friendship set removed=true;"
waiter "$p insert into messages(sender) select 3 from friendship where not removed;"
release commit; wait "$wp"
check 'mixed post count' "select count(*) from messages where sender=3" 6
# An old block finds no pending request. A new sender sees no block and waits on FK KS.
run "create table blocks(id int primary key); create table pending(sender int references accounts)"
hold "select id from accounts order by id for update; insert into blocks values(1); delete from pending;"
waiter "$m insert into pending select 3 where not exists(select from blocks);"
release commit; wait "$wp"
check 'pending after block' "select count(*) from pending,blocks" 1
# Expired pending request locked during GET. Compare an idle expiry.
hold "select * from requests where id=2 for update;"
expiry="update requests set pending=false where id in (select id from requests where pending order by id for update skip locked); select pending from requests where id=2;"
check 'list busy' "$expiry" t
release rollback
check 'list idle' "$expiry" f
# Pre-read races the start of cleanup, even if terminal fast path exists.
run "update calls set state='accepted'; select state from calls; update calls set state='ended'"
hold "$c"
waiter "$p $c"
timeout 'gate to membership' "$m"
release rollback; wait "$wp"
# New pair lock + unmigrated join prelock: S3 if T-019 already present.
run "update friendship set removed=false; update calls set state='accepted'; insert into consent values(2)"
hold "select * from inbox for update; select * from accounts order by id for update; $c"
waiter "$m $off $c"
# Legacy OFF already owns P X and needs the call held by the join.
echo "set local deadlock_timeout='50ms'; do \$\$ begin perform pg_advisory_xact_lock_shared(2,3); exception when deadlock_detected then perform set_config('test.cycle','40P01',true); end \$\$; copy (select current_setting('test.cycle',true)) to '/pg/cycle';" >&3
release rollback; wait "$wp"
echo "mixed join=$(cat /pg/cycle)"; grep -qx 40P01 /pg/cycle
# Session vs transaction lifetime, same backend across rollback
hold "select pg_advisory_lock_shared(2,3); rollback; begin;"
timeout 'session leak' "$m"
release rollback
hold "$p rollback; begin;"
run "$short $m commit"; echo 'xact released'; release rollback
# Two waits inside one SQL statement, scaled 12s cap to 600ms, 300ms remaining.
run "create table budget(id int primary key); insert into budget values(1),(2)"
hold "select * from budget where id=1 for update;"
PGAPPNAME=second run "begin; select * from budget where id=2 for update; select pg_sleep(.42); commit" & bp=$!
barrier second "wait_event='PgSleep'"
PGAPPNAME=budget run "begin; set local lock_timeout='300ms'; set local statement_timeout='600ms'; select * from budget order by id for update; commit" & sp=$!
barrier budget "wait_event_type='Lock'"
sleep .20; release rollback; wait "$sp"; wait "$bp"; echo 'two waits exceeded remainder'
pg_ctl -w stop >/dev/null
PG

